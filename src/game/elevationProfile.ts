import type { RaceBiome, RaceDefinition, RaceSegment } from './types';

export const ELEVATION_STEP_M = 5;

export type ElevationSectionKind = 'flat' | 'false_flat' | 'steep_climb' | 'descent';

export interface ElevationSection {
  startM: number;
  endM: number;
  kind: ElevationSectionKind;
  targetGradePct: number;
}

export interface GradeChangeMarker {
  distanceM: number;
  progress: number;
  gradePct: number;
  label: string;
  kind: 'climb' | 'descent';
}

export interface CourseElevationProfile {
  raceId: string;
  stepM: number;
  totalDistanceM: number;
  baseAltitudeM: number;
  targetGainM: number;
  targetLossM: number;
  /** Calibrated altitudes sampled every 5 meters along the full race distance. */
  elevationPoints: number[];
  /** Cumulative positive elevation gain (D+) at each 5-meter point. */
  cumulativeGainPoints: number[];
  /** Local slope percentage (%) at each 5-meter point. */
  gradePoints: number[];
  actualGainM: number;
  actualLossM: number;
  minAltitudeM: number;
  maxAltitudeM: number;
  sections: ElevationSection[];
  gradeMarkers: GradeChangeMarker[];
}

export interface ElevationSample {
  altitudeM: number;
  gradePct: number;
  slopeNorm: number; // -1..+1 normalized for physics/lean
  cumulativeGainM: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function makeRaceSeededRand(raceId: string): () => number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < raceId.length; i++) {
    hash ^= raceId.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return () => {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    return hash / 4294967296;
  };
}

/**
 * Generates a realistic, calibrated elevation profile sampled every 5 meters across the full race distance.
 * Alternates distinct flat (0-2%), false-flat (3-6%), steep climb (10-18%), and descent (5-15%) sections
 * joined by smoothstep curves, and calibrates amplitudes so total D+ and D- match the race targets exactly.
 */
export function buildCourseElevationProfile(race: RaceDefinition): CourseElevationProfile {
  const stepM = ELEVATION_STEP_M;
  const totalDistanceM = Math.max(500, Math.round(race.distanceKm * 1000));
  const numIntervals = Math.max(20, Math.round(totalDistanceM / stepM));
  const pointCount = numIntervals + 1;
  const rand = makeRaceSeededRand(race.id);

  // Determine natural number of climb/descent cycles based on race distance
  const cycleCount =
    race.distanceKm >= 100 ? 6
      : race.distanceKm >= 40 ? 5
        : race.distanceKm >= 18 ? 4
          : race.distanceKm >= 10 ? 3
            : 2;

  // Allocate distance shares proportionally to D+/km so steep climbs stay genuinely steep (10-18%)
  // even on shorter village races with smaller D+, surrounded by real flat 0-2% stretches!
  const avgGainPct = (race.elevationGainM / totalDistanceM) * 100;
  const avgLossPct = (race.elevationLossM / totalDistanceM) * 100;

  let climbShare = race.elevationGainM > 0 ? clamp(avgGainPct / 8.8, 0.14, 0.44) : 0;
  let descentShare = race.elevationLossM > 0 ? clamp(avgLossPct / 8.2, 0.14, 0.44) : 0;
  const activeTotal = climbShare + descentShare;
  if (activeTotal > 0.86) {
    const scale = 0.86 / activeTotal;
    climbShare *= scale;
    descentShare *= scale;
  }
  const flatShare = Math.max(0.14, 1 - climbShare - descentShare);

  // Build ordered blueprint of varied sections:
  // start flat -> [false_flat -> steep_climb -> flat/crest -> descent -> flat] x cycleCount
  interface RawSectionSpec {
    kind: ElevationSectionKind;
    weight: number;
    targetGradePct: number;
  }
  const specs: RawSectionSpec[] = [];

  // Short grounded start flat (0% to 1.5%)
  const startFlatWeight = Math.min(0.06, flatShare * 0.28);
  specs.push({
    kind: 'flat',
    weight: startFlatWeight,
    targetGradePct: 0.2 + rand() * 1.1,
  });

  const remFlat = Math.max(0.04, flatShare - startFlatWeight);
  const perCycleClimb = climbShare / cycleCount;
  const perCycleDescent = descentShare / cycleCount;
  const perCycleFlat = remFlat / cycleCount;

  for (let c = 0; c < cycleCount; c++) {
    const variation = 0.84 + rand() * 0.34;
    if (perCycleClimb > 0) {
      // Split each climb into a false-flat lead-in (3-6%) + a punchy steep climb (10-18%)
      const falseFlatW = perCycleClimb * (0.42 + rand() * 0.14) * variation;
      const steepW = perCycleClimb * (0.58 - rand() * 0.14) * variation;
      specs.push({
        kind: 'false_flat',
        weight: Math.max(0.015, falseFlatW),
        targetGradePct: 3.2 + rand() * 2.6, // 3% to 5.8%
      });
      specs.push({
        kind: 'steep_climb',
        weight: Math.max(0.018, steepW),
        targetGradePct: 10.5 + rand() * 7.2, // 10.5% to 17.7%
      });
    }

    // Brief ridge plateau / summit flat before dropping into the descent (0% to 2%)
    specs.push({
      kind: 'flat',
      weight: Math.max(0.014, perCycleFlat * (0.36 + rand() * 0.14)),
      targetGradePct: (rand() - 0.3) * 1.6, // -0.5% to +1.1%
    });

    if (perCycleDescent > 0) {
      // Alternate moderate & steeper descents (-5% to -15%)
      const descGrade = -(5.5 + rand() * 9.2);
      specs.push({
        kind: 'descent',
        weight: Math.max(0.02, perCycleDescent * variation),
        targetGradePct: descGrade,
      });
    }

    // Valley floor flat stretch (0% to 2%)
    specs.push({
      kind: 'flat',
      weight: Math.max(0.016, perCycleFlat * (0.64 - rand() * 0.14)),
      targetGradePct: rand() * 1.8,
    });
  }

  // Normalize weights to span exact 0 .. totalDistanceM
  const totalWeight = specs.reduce((acc, s) => acc + s.weight, 0) || 1;
  const sections: ElevationSection[] = [];
  let cursorM = 0;
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const lenM =
      i === specs.length - 1
        ? Math.max(stepM, totalDistanceM - cursorM)
        : Math.max(stepM * 3, (sp.weight / totalWeight) * totalDistanceM);
    const endM = i === specs.length - 1 ? totalDistanceM : Math.min(totalDistanceM, cursorM + lenM);
    sections.push({
      startM: cursorM,
      endM,
      kind: sp.kind,
      targetGradePct: sp.targetGradePct,
    });
    cursorM = endM;
  }

  // Sample smooth grade at every 5m interval using smoothstep blending across section transitions
  const rawDeltas = new Float64Array(numIntervals);
  let secIdx = 0;
  for (let i = 0; i < numIntervals; i++) {
    const distM = (i + 0.5) * stepM;
    while (secIdx < sections.length - 1 && distM > sections[secIdx].endM) {
      secIdx++;
    }
    const cur = sections[secIdx];
    const secLen = Math.max(stepM, cur.endM - cur.startM);
    const blendDist = Math.min(secLen * 0.34, Math.max(stepM * 3, totalDistanceM * 0.018));

    let grade = cur.targetGradePct;
    const distFromStart = distM - cur.startM;
    const distToEnd = cur.endM - distM;

    if (secIdx > 0 && distFromStart < blendDist) {
      const prev = sections[secIdx - 1];
      const w = smoothstep(0, blendDist, distFromStart);
      grade = prev.targetGradePct * (1 - w) * 0.5 + cur.targetGradePct * (0.5 + 0.5 * w);
    } else if (secIdx < sections.length - 1 && distToEnd < blendDist) {
      const next = sections[secIdx + 1];
      const w = smoothstep(0, blendDist, distToEnd);
      grade = next.targetGradePct * (1 - w) * 0.5 + cur.targetGradePct * (0.5 + 0.5 * w);
    }

    // Subtle organic trail micro-undulation (keeps flat sections within 0-2%)
    const micro = Math.sin(distM * 0.014 + i * 0.03) * 0.35;
    const rawGrade = grade + micro;
    rawDeltas[i] = (rawGrade / 100) * stepM;
  }

  // Calibrate positive & negative elevation sums to match race D+ and D- EXACTLY
  let rawGain = 0;
  let rawLoss = 0;
  for (let i = 0; i < numIntervals; i++) {
    if (rawDeltas[i] > 0) rawGain += rawDeltas[i];
    else if (rawDeltas[i] < 0) rawLoss += -rawDeltas[i];
  }

  const gainScale = rawGain > 1e-6 ? race.elevationGainM / rawGain : 0;
  const lossScale = rawLoss > 1e-6 ? race.elevationLossM / rawLoss : 0;

  const elevationPoints = new Array<number>(pointCount);
  const cumulativeGainPoints = new Array<number>(pointCount);
  const gradePoints = new Array<number>(pointCount);

  elevationPoints[0] = race.baseAltitudeM;
  cumulativeGainPoints[0] = 0;
  gradePoints[0] = 0;

  let actualGainM = 0;
  let actualLossM = 0;
  let minAltitudeM = race.baseAltitudeM;
  let maxAltitudeM = race.baseAltitudeM;

  for (let i = 0; i < numIntervals; i++) {
    const rawD = rawDeltas[i];
    const scaledD = rawD >= 0 ? rawD * gainScale : rawD * lossScale;
    const nextAlt = elevationPoints[i] + scaledD;
    elevationPoints[i + 1] = nextAlt;

    if (scaledD > 0) actualGainM += scaledD;
    else if (scaledD < 0) actualLossM += -scaledD;

    cumulativeGainPoints[i + 1] = actualGainM;
    const pct = (scaledD / stepM) * 100;
    gradePoints[i + 1] = clamp(Math.round(pct * 10) / 10, -24, 26);

    if (nextAlt < minAltitudeM) minAltitudeM = nextAlt;
    if (nextAlt > maxAltitudeM) maxAltitudeM = nextAlt;
  }
  gradePoints[0] = gradePoints[1] ?? 0;

  // Detect major slope transitions for discrete roadside trail grade signposts (+12%, -9%, etc.)
  const gradeMarkers: GradeChangeMarker[] = [];
  const minGapM = Math.max(120, totalDistanceM * 0.085);
  let lastMarkerM = -minGapM;

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s];
    if (sec.kind !== 'steep_climb' && sec.kind !== 'descent' && sec.kind !== 'false_flat') {
      continue;
    }
    const markerDist = sec.startM + Math.min(stepM * 4, (sec.endM - sec.startM) * 0.18);
    if (markerDist < totalDistanceM * 0.035 || markerDist > totalDistanceM * 0.94) continue;
    if (markerDist - lastMarkerM < minGapM) continue;

    // Sample the calibrated peak/representative grade inside this section
    const midStartIdx = Math.max(1, Math.floor((sec.startM + (sec.endM - sec.startM) * 0.25) / stepM));
    const midEndIdx = Math.min(pointCount - 1, Math.floor((sec.startM + (sec.endM - sec.startM) * 0.75) / stepM));
    let repGrade = 0;
    for (let k = midStartIdx; k <= midEndIdx; k++) {
      if (Math.abs(gradePoints[k]) > Math.abs(repGrade)) {
        repGrade = gradePoints[k];
      }
    }
    const rounded = Math.round(repGrade);
    if (Math.abs(rounded) < 5) continue;

    const kind: 'climb' | 'descent' = rounded >= 0 ? 'climb' : 'descent';
    gradeMarkers.push({
      distanceM: markerDist,
      progress: clamp(markerDist / totalDistanceM, 0, 1),
      gradePct: rounded,
      label: rounded >= 0 ? `+${rounded}%` : `${rounded}%`,
      kind,
    });
    lastMarkerM = markerDist;
  }

  return {
    raceId: race.id,
    stepM,
    totalDistanceM,
    baseAltitudeM: race.baseAltitudeM,
    targetGainM: race.elevationGainM,
    targetLossM: race.elevationLossM,
    elevationPoints,
    cumulativeGainPoints,
    gradePoints,
    actualGainM,
    actualLossM,
    minAltitudeM,
    maxAltitudeM,
    sections,
    gradeMarkers,
  };
}

/**
 * Smooth cubic Catmull-Rom elevation interpolation at any distance (in meters) along the course.
 */
export function sampleElevationAtDistance(
  profile: CourseElevationProfile,
  distanceM: number,
): ElevationSample {
  const pts = profile.elevationPoints;
  const n = pts.length;
  if (n === 0) {
    return { altitudeM: profile.baseAltitudeM, gradePct: 0, slopeNorm: 0, cumulativeGainM: 0 };
  }
  const d = clamp(distanceM, 0, profile.totalDistanceM);
  const fIdx = d / profile.stepM;
  const i1 = clamp(Math.floor(fIdx), 0, n - 1);
  const i2 = clamp(i1 + 1, 0, n - 1);
  const i0 = clamp(i1 - 1, 0, n - 1);
  const i3 = clamp(i1 + 2, 0, n - 1);
  const t = clamp(fIdx - i1, 0, 1);

  const altitudeM = i1 === i2 ? pts[i1] : catmullRom(pts[i0], pts[i1], pts[i2], pts[i3], t);

  // Compute exact analytical local slope over a 5m centered window for smooth grade %
  const dPrev = Math.max(0, d - profile.stepM * 0.5);
  const dNext = Math.min(profile.totalDistanceM, d + profile.stepM * 0.5);
  const span = Math.max(0.5, dNext - dPrev);
  const sampleLinear = (dist: number) => {
    const fi = dist / profile.stepM;
    const a = clamp(Math.floor(fi), 0, n - 1);
    const b = clamp(a + 1, 0, n - 1);
    return pts[a] + (pts[b] - pts[a]) * clamp(fi - a, 0, 1);
  };
  const gradePct = clamp(((sampleLinear(dNext) - sampleLinear(dPrev)) / span) * 100, -24, 26);
  const slopeNorm = clamp(gradePct / 15, -1, 1);

  const gPts = profile.cumulativeGainPoints;
  const cumulativeGainM = gPts[i1] + ((gPts[i2] ?? gPts[i1]) - gPts[i1]) * t;

  return {
    altitudeM,
    gradePct,
    slopeNorm,
    cumulativeGainM,
  };
}

export function sampleElevationAtProgress(
  profile: CourseElevationProfile,
  progress: number,
): ElevationSample {
  return sampleElevationAtDistance(profile, clamp(progress, 0, 1) * profile.totalDistanceM);
}

/**
 * Pure flanking valley height offset outside the flat trail corridor (`absLatM > trailHalfW`).
 * Returns exact 0 inside the trail corridor so the path, obstacles, and runner feet match 1:1.
 */
export function computeValleyBankOffset(
  side: -1 | 1,
  segFloatIdx: number,
  distOutsideTrailM: number,
  biome: RaceBiome,
  hasRiver: boolean,
): number {
  if (distOutsideTrailM <= 0) return 0;
  // Smooth C1 embankment rise starting flush with the trail shoulder
  const tEdge = smoothstep(0, 6.5, distOutsideTrailM);
  const wave =
    Math.sin(segFloatIdx * 0.16 + (distOutsideTrailM / 18) * 1.15 + side) * 2.9 +
    Math.cos(segFloatIdx * 0.075 + side * 1.9 + (distOutsideTrailM / 18) * 0.5) * 4.2;
  const bankAmp = biome === 'alpine' ? 8.2 : biome === 'forest' ? 6.4 : 3.8;
  const bank = Math.pow(distOutsideTrailM / 24, 1.44) * bankAmp;
  const riverDip = hasRiver ? -2.4 * tEdge : 0;
  const waveScale = clamp(distOutsideTrailM / 98, 0, 1);
  return (bank + wave * waveScale) * tEdge + riverDip;
}

export interface PathXZSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
}

/**
 * Unified 3D world height query `getTerrainHeight(x, z)`:
 * Projects world `(x, z)` onto the nearest trail centerline spline point, interpolates
 * exact calibrated altitude from `profile.elevationPoints`, and adds the seamless flanking
 * valley embankment height when `(x, z)` lies outside the trail corridor.
 *
 * Guarantees zero height mismatch between terrain mesh, trail ribbon, trees, obstacles, and runner feet.
 */
export function evaluateTerrainHeightAtXZ(
  x: number,
  z: number,
  pathSamples: readonly PathXZSample[],
  profile: CourseElevationProfile,
  altScale: number,
  trailHalfWidth: number,
  biome: RaceBiome,
  segments: readonly RaceSegment[],
): number {
  const n = pathSamples.length;
  if (n === 0) return 0;

  // 1. Find nearest path sample (fast stride coarse pass + local fine search)
  const coarseStep = n > 60 ? 6 : 1;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < n; i += coarseStep) {
    const p = pathSamples[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  const fineStart = Math.max(0, bestIdx - coarseStep - 1);
  const fineEnd = Math.min(n - 1, bestIdx + coarseStep + 1);
  for (let i = fineStart; i <= fineEnd; i++) {
    const p = pathSamples[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }

  // 2. Project continuously onto the adjacent segment to get exact fractional index & lateral offset
  let segFloat = bestIdx;
  let latM = 0;
  const p = pathSamples[bestIdx];
  const dx = x - p.x;
  const dz = z - p.z;
  const alongDot = dx * p.tx + dz * p.tz;

  if (alongDot >= 0 && bestIdx < n - 1) {
    const pNext = pathSamples[bestIdx + 1];
    const sx = pNext.x - p.x;
    const sz = pNext.z - p.z;
    const sLenSq = sx * sx + sz * sz || 1;
    const frac = clamp((dx * sx + dz * sz) / sLenSq, 0, 1);
    segFloat = bestIdx + frac;
    const cx = p.x + sx * frac;
    const cz = p.z + sz * frac;
    const rx = p.rx + (pNext.rx - p.rx) * frac;
    const rz = p.rz + (pNext.rz - p.rz) * frac;
    latM = (x - cx) * rx + (z - cz) * rz;
  } else if (alongDot < 0 && bestIdx > 0) {
    const pPrev = pathSamples[bestIdx - 1];
    const sx = p.x - pPrev.x;
    const sz = p.z - pPrev.z;
    const sLenSq = sx * sx + sz * sz || 1;
    const frac = clamp(((x - pPrev.x) * sx + (z - pPrev.z) * sz) / sLenSq, 0, 1);
    segFloat = bestIdx - 1 + frac;
    const cx = pPrev.x + sx * frac;
    const cz = pPrev.z + sz * frac;
    const rx = pPrev.rx + (p.rx - pPrev.rx) * frac;
    const rz = pPrev.rz + (p.rz - pPrev.rz) * frac;
    latM = (x - cx) * rx + (z - cz) * rz;
  } else {
    latM = dx * p.rx + dz * p.rz;
  }

  const prog = clamp(segFloat / Math.max(1, n - 1), 0, 1);
  const sample = sampleElevationAtProgress(profile, prog);
  const trailY = (sample.altitudeM - profile.baseAltitudeM) * altScale;

  const absLat = Math.abs(latM);
  if (absLat <= trailHalfWidth) {
    return trailY;
  }

  const distOutside = absLat - trailHalfWidth;
  const side: -1 | 1 = latM >= 0 ? 1 : -1;
  const segIdx = clamp(Math.round(segFloat), 0, Math.max(0, segments.length - 1));
  const hasRiver = Boolean(segments[segIdx]?.hasRiver);
  return trailY + computeValleyBankOffset(side, segFloat, distOutside, biome, hasRiver);
}

/**
 * Pure camera framing helper driven by live ahead slope %:
 *  - Steep climb (> 0%): lowers camera height & tilts pitch upward to frame the rising trail ahead
 *  - Descent (< 0%): elevates camera & pitches downward to unveil the plunging trail below
 */
export function computeSlopeCameraAdjustment(gradePct: number): {
  heightOffset: number;
  lookYOffset: number;
} {
  const g = clamp(gradePct, -20, 20);
  if (Math.abs(g) < 1e-6) {
    return { heightOffset: 0, lookYOffset: 0 };
  }
  if (g > 0) {
    const t = clamp(g / 15, 0, 1);
    return {
      heightOffset: -t * 0.72,
      lookYOffset: t * 1.45,
    };
  }
  const t = clamp(-g / 14, 0, 1);
  return {
    heightOffset: t * 0.98,
    lookYOffset: -t * 1.25,
  };
}
