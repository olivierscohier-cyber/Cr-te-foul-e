import type { RaceBiome, RaceDefinition, RaceSegment } from './types';

export const ELEVATION_STEP_M = 5;

/** Natural landscape & trail extension beyond the finish arch (meters) to eliminate horizon cliff drop-offs. */
export const POST_FINISH_EXTENSION_M = 420;

/** Slight visual exaggeration factor applied ONLY on the 3D terrain mesh & path height. */
export const VISUAL_SLOPE_SCALE = 1.35;

export type ElevationSectionKind =
  | 'flat'
  | 'false_flat'
  | 'steep_climb'
  | 'steep_wall'
  | 'descent'
  | 'steep_descent';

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
  severity?: 'normal' | 'extreme';
}

export interface CourseElevationProfile {
  raceId: string;
  stepM: number;
  totalDistanceM: number;
  /** Index inside `elevationPoints` corresponding exactly to the finish line (`totalDistanceM`). */
  finishPointIndex: number;
  /** Additional post-finish landscape extension in meters (>= 400m) for a natural horizon. */
  postFinishExtensionM: number;
  /** Total distance covered by `elevationPoints` (`totalDistanceM + postFinishExtensionM`). */
  extendedDistanceM: number;
  baseAltitudeM: number;
  targetGainM: number;
  targetLossM: number;
  /** Calibrated altitudes sampled every 5 meters along the full race distance + 420m post-finish runout. */
  elevationPoints: number[];
  /** Cumulative positive elevation gain (D+) at each 5-meter point (frozen at target D+ past finish). */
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
 * Combines rolling stretches (0-6%), sustained climbs & descents, plus punctual steep "walls" (+15% to +25%
 * over 50-150m) and steep technical descents (-12% to -22%), joined by smoothstep transitions and calibrated
 * so the exact sum of positive gains equals D+ and negative losses equals D-.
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

  const avgGainPct = (race.elevationGainM / totalDistanceM) * 100;
  const avgLossPct = (race.elevationLossM / totalDistanceM) * 100;
  const isPureVertical = avgGainPct >= 14 && avgLossPct <= 2;

  let climbShare = isPureVertical
    ? 0.86
    : race.elevationGainM > 0
      ? clamp(avgGainPct / 9.2, 0.14, 0.44)
      : 0;
  let descentShare = isPureVertical
    ? race.elevationLossM > 0
      ? 0.04
      : 0
    : race.elevationLossM > 0
      ? clamp(avgLossPct / 8.6, 0.14, 0.44)
      : 0;
  const activeTotal = climbShare + descentShare;
  if (!isPureVertical && activeTotal > 0.86) {
    const scale = 0.86 / activeTotal;
    climbShare *= scale;
    descentShare *= scale;
  }
  const flatShare = Math.max(isPureVertical ? 0.08 : 0.14, 1 - climbShare - descentShare);

  // Build ordered blueprint of varied sections with punctual 50-150m steep walls (+15%..+25%)
  // and technical descents (-12%..-22%) alternating with rolling 0-6% stretches.
  interface RawSectionSpec {
    kind: ElevationSectionKind;
    fixedLenM?: number;
    weight: number;
    targetGradePct: number;
  }
  const specs: RawSectionSpec[] = [];

  // Short grounded start flat (0% to 1.5%)
  const startFlatWeight = Math.min(isPureVertical ? 0.03 : 0.06, flatShare * 0.28);
  specs.push({
    kind: 'flat',
    weight: startFlatWeight,
    targetGradePct: 0.2 + rand() * 1.1,
  });

  const remFlat = Math.max(0.04, flatShare - startFlatWeight);
  const perCycleClimb = climbShare / cycleCount;
  const perCycleDescent = descentShare / cycleCount;
  const perCycleFlat = remFlat / cycleCount;

  // Decide how many punctual walls & steep technical descents fit cleanly within the race's D+/D- budget
  const wallBudgetCount =
    race.elevationGainM >= 45
      ? Math.min(cycleCount, Math.max(1, Math.floor(race.elevationGainM / 45)))
      : 0;
  const steepDescBudgetCount =
    race.elevationLossM >= 45
      ? Math.min(cycleCount, Math.max(1, Math.floor(race.elevationLossM / 45)))
      : 0;

  for (let c = 0; c < cycleCount; c++) {
    const variation = 0.84 + rand() * 0.34;
    if (perCycleClimb > 0) {
      const hasWall = c < wallBudgetCount;
      // Rolling false-flat lead-in (2.5% to 5.8%, or steeper sustained climb on pure Vertical Kilometer)
      const falseFlatW = perCycleClimb * (isPureVertical ? 0.24 : 0.44 + rand() * 0.12) * variation;
      const steepW = perCycleClimb * (isPureVertical ? 0.76 : 0.56 - rand() * 0.12) * variation;
      specs.push({
        kind: 'false_flat',
        weight: Math.max(0.015, falseFlatW),
        targetGradePct: isPureVertical ? 14.0 + rand() * 3.5 : 2.8 + rand() * 3.0,
      });
      specs.push({
        kind: 'steep_climb',
        weight: Math.max(0.018, steepW * (hasWall ? 0.72 : 1.0)),
        targetGradePct: isPureVertical ? 20.5 + rand() * 4.0 : 9.5 + rand() * 5.0,
      });
      if (hasWall) {
        // Punctual trail wall ("coup de cul / mur"): 50m to 150m at +15% to +25%
        const wallLenM =
          Math.round((50 + rand() * (race.elevationGainM >= 350 ? 100 : 45)) / stepM) * stepM;
        const clampedWallLenM = clamp(wallLenM, 50, 150);
        const wallGrade = isPureVertical
          ? 24.0 + rand() * 3.0
          : race.elevationGainM >= 350
            ? 16.5 + rand() * 8.2 // +16.5% to +24.7%
            : 15.6 + rand() * 5.4; // +15.6% to +21.0% on milder courses
        specs.push({
          kind: 'steep_wall',
          fixedLenM: clampedWallLenM,
          weight: 0,
          targetGradePct: wallGrade,
        });
      }
    }

    // Brief ridge plateau / rolling crest before dropping into the descent (0% to 2%)
    specs.push({
      kind: 'flat',
      weight: Math.max(0.014, perCycleFlat * (0.36 + rand() * 0.14)),
      targetGradePct: (rand() - 0.3) * 1.6,
    });

    if (perCycleDescent > 0) {
      const hasSteepDesc = c < steepDescBudgetCount;
      // Technical steep plunge (-12% to -22%) paired with a runnable descent (-5% to -10%)
      if (hasSteepDesc) {
        const descLenM =
          Math.round((65 + rand() * (race.elevationLossM >= 350 ? 105 : 50)) / stepM) * stepM;
        const clampedDescLenM = clamp(descLenM, 60, 170);
        const steepDescGrade =
          race.elevationLossM >= 350
            ? -(13.5 + rand() * 8.2) // -13.5% to -21.7%
            : -(12.6 + rand() * 5.2); // -12.6% to -17.8%
        specs.push({
          kind: 'steep_descent',
          fixedLenM: clampedDescLenM,
          weight: 0,
          targetGradePct: steepDescGrade,
        });
      }
      specs.push({
        kind: 'descent',
        weight: Math.max(0.018, perCycleDescent * variation * (hasSteepDesc ? 0.72 : 1.0)),
        targetGradePct: -(5.2 + rand() * 5.2), // -5.2% to -10.4%
      });
    }

    // Valley floor rolling stretch (0% to 2.5%)
    specs.push({
      kind: 'flat',
      weight: Math.max(0.016, perCycleFlat * (0.64 - rand() * 0.14)),
      targetGradePct: rand() * 2.1,
    });
  }

  // Reserve exact distances for fixed-length punctual walls / technical descents,
  // and distribute remaining distance proportionally across weighted sections.
  let totalFixedM = specs.reduce((acc, s) => acc + (s.fixedLenM ?? 0), 0);
  const maxFixedBudgetM = totalDistanceM * 0.28;
  const fixedScale = totalFixedM > maxFixedBudgetM ? maxFixedBudgetM / totalFixedM : 1;
  totalFixedM *= fixedScale;

  const remainingDistM = Math.max(stepM * 10, totalDistanceM - totalFixedM);
  const totalWeight = specs.reduce((acc, s) => acc + s.weight, 0) || 1;

  const sections: ElevationSection[] = [];
  let cursorM = 0;
  for (let i = 0; i < specs.length; i++) {
    const sp = specs[i];
    const desiredLenM =
      sp.fixedLenM !== undefined
        ? Math.max(50, Math.round((sp.fixedLenM * fixedScale) / stepM) * stepM)
        : Math.max(stepM * 3, (sp.weight / totalWeight) * remainingDistM);
    const endM =
      i === specs.length - 1
        ? totalDistanceM
        : Math.min(totalDistanceM - stepM * (specs.length - 1 - i), cursorM + desiredLenM);
    sections.push({
      startM: cursorM,
      endM: Math.max(cursorM + stepM, endM),
      kind: sp.kind,
      targetGradePct: sp.targetGradePct,
    });
    cursorM = sections[sections.length - 1].endM;
  }
  if (sections.length > 0) {
    sections[sections.length - 1].endM = totalDistanceM;
  }

  // Sample smooth grade at every 5m interval using smoothstep blending across section transitions,
  // keeping sharp, unmistakable profiles on punctual steep walls & technical descents.
  const rawDeltas = new Float64Array(numIntervals);
  const intervalKinds: ElevationSectionKind[] = new Array(numIntervals);
  let secIdx = 0;
  for (let i = 0; i < numIntervals; i++) {
    const distM = (i + 0.5) * stepM;
    while (secIdx < sections.length - 1 && distM > sections[secIdx].endM) {
      secIdx++;
    }
    const cur = sections[secIdx];
    intervalKinds[i] = cur.kind;
    const secLen = Math.max(stepM, cur.endM - cur.startM);
    const isExtreme = cur.kind === 'steep_wall' || cur.kind === 'steep_descent';
    const blendDist = isExtreme
      ? Math.min(secLen * 0.22, stepM * 4)
      : Math.min(secLen * 0.34, Math.max(stepM * 3, totalDistanceM * 0.018));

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

    // Subtle organic trail micro-undulation
    const micro = Math.sin(distM * 0.014 + i * 0.03) * (isExtreme ? 0.55 : 0.35);
    const rawGrade = grade + micro;
    rawDeltas[i] = (rawGrade / 100) * stepM;
  }

  // Two-bucket exact D+ and D- calibration:
  // Preserves authentic +15%..+25% walls and -12%..-22% descents while guaranteeing
  // the exact sum of positive gains equals target D+ and losses equals target D-.
  let wallRawGain = 0;
  let otherRawGain = 0;
  let steepDescRawLoss = 0;
  let otherRawLoss = 0;

  for (let i = 0; i < numIntervals; i++) {
    const d = rawDeltas[i];
    if (d > 0) {
      if (intervalKinds[i] === 'steep_wall') wallRawGain += d;
      else otherRawGain += d;
    } else if (d < 0) {
      if (intervalKinds[i] === 'steep_descent') steepDescRawLoss += -d;
      else otherRawLoss += -d;
    }
  }

  let wallGainScale = 1.0;
  let otherGainScale = 1.0;
  if (race.elevationGainM <= 0) {
    wallGainScale = 0;
    otherGainScale = 0;
  } else if (wallRawGain > 0 && otherRawGain > 1e-6) {
    // Allow walls to keep their true +15%..+25% grade as long as they take <= 62% of total D+
    const maxWallGain = race.elevationGainM * 0.62;
    if (wallRawGain > maxWallGain) {
      wallGainScale = maxWallGain / wallRawGain;
    }
    const remainingGain = Math.max(0, race.elevationGainM - wallRawGain * wallGainScale);
    otherGainScale = remainingGain / otherRawGain;
    // Prevent non-wall climbs from accidentally exceeding wall grades on ultra-steep courses
    if (otherGainScale > 1.75) {
      const uniform = race.elevationGainM / (wallRawGain + otherRawGain);
      wallGainScale = uniform;
      otherGainScale = uniform;
    }
  } else {
    const totalRaw = wallRawGain + otherRawGain;
    const uniform = totalRaw > 1e-6 ? race.elevationGainM / totalRaw : 0;
    wallGainScale = uniform;
    otherGainScale = uniform;
  }

  let steepDescLossScale = 1.0;
  let otherLossScale = 1.0;
  if (race.elevationLossM <= 0) {
    steepDescLossScale = 0;
    otherLossScale = 0;
  } else if (steepDescRawLoss > 0 && otherRawLoss > 1e-6) {
    const maxSteepDescLoss = race.elevationLossM * 0.62;
    if (steepDescRawLoss > maxSteepDescLoss) {
      steepDescLossScale = maxSteepDescLoss / steepDescRawLoss;
    }
    const remainingLoss = Math.max(0, race.elevationLossM - steepDescRawLoss * steepDescLossScale);
    otherLossScale = remainingLoss / otherRawLoss;
    if (otherLossScale > 1.75) {
      const uniform = race.elevationLossM / (steepDescRawLoss + otherRawLoss);
      steepDescLossScale = uniform;
      otherLossScale = uniform;
    }
  } else {
    const totalRaw = steepDescRawLoss + otherRawLoss;
    const uniform = totalRaw > 1e-6 ? race.elevationLossM / totalRaw : 0;
    steepDescLossScale = uniform;
    otherLossScale = uniform;
  }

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
    let scaledD = 0;
    if (rawD > 0) {
      scaledD = rawD * (intervalKinds[i] === 'steep_wall' ? wallGainScale : otherGainScale);
    } else if (rawD < 0) {
      scaledD = rawD * (intervalKinds[i] === 'steep_descent' ? steepDescLossScale : otherLossScale);
    }
    const nextAlt = elevationPoints[i] + scaledD;
    elevationPoints[i + 1] = nextAlt;

    if (scaledD > 0) actualGainM += scaledD;
    else if (scaledD < 0) actualLossM += -scaledD;

    cumulativeGainPoints[i + 1] = actualGainM;
    const pct = (scaledD / stepM) * 100;
    gradePoints[i + 1] = clamp(Math.round(pct * 10) / 10, -26, 28);

    if (nextAlt < minAltitudeM) minAltitudeM = nextAlt;
    if (nextAlt > maxAltitudeM) maxAltitudeM = nextAlt;
  }
  gradePoints[0] = gradePoints[1] ?? 0;

  // Detect major slope transitions for roadside trail grade signposts (+21%, -18%, +12%, -9%, etc.),
  // prioritizing steep walls and technical descents so players always get advance warning!
  const gradeMarkers: GradeChangeMarker[] = [];
  const minGapM = Math.max(95, totalDistanceM * 0.065);
  let lastMarkerM = -minGapM;

  for (let s = 0; s < sections.length; s++) {
    const sec = sections[s];
    const isExtremeSection = sec.kind === 'steep_wall' || sec.kind === 'steep_descent';
    if (
      !isExtremeSection &&
      sec.kind !== 'steep_climb' &&
      sec.kind !== 'descent' &&
      sec.kind !== 'false_flat'
    ) {
      continue;
    }
    const markerDist = sec.startM + Math.min(stepM * 3, (sec.endM - sec.startM) * 0.15);
    if (markerDist < totalDistanceM * 0.025 || markerDist > totalDistanceM * 0.95) continue;
    // Allow extreme wall/descent warning signs even closer after a milder marker
    const effectiveGap = isExtremeSection ? Math.max(60, minGapM * 0.45) : minGapM;
    if (markerDist - lastMarkerM < effectiveGap) continue;

    // Sample peak calibrated grade inside this section
    const midStartIdx = Math.max(1, Math.floor((sec.startM + (sec.endM - sec.startM) * 0.2) / stepM));
    const midEndIdx = Math.min(pointCount - 1, Math.ceil((sec.startM + (sec.endM - sec.startM) * 0.8) / stepM));
    let repGrade = 0;
    for (let k = midStartIdx; k <= midEndIdx; k++) {
      if (Math.abs(gradePoints[k]) > Math.abs(repGrade)) {
        repGrade = gradePoints[k];
      }
    }
    const rounded = Math.round(repGrade);
    if (Math.abs(rounded) < 5) continue;

    const kind: 'climb' | 'descent' = rounded >= 0 ? 'climb' : 'descent';
    const severity: 'normal' | 'extreme' =
      rounded >= 14 || rounded <= -11 ? 'extreme' : 'normal';
    gradeMarkers.push({
      distanceM: markerDist,
      progress: clamp(markerDist / totalDistanceM, 0, 1),
      gradePct: rounded,
      label: rounded >= 0 ? `+${rounded}%` : `${rounded}%`,
      kind,
      severity,
    });
    lastMarkerM = markerDist;
  }

  // Extend elevationPoints +420m beyond the finish line with a gentle natural valley slope / plateau
  // so terrain mesh, trail ribbon, and trees continue seamlessly to the horizon with zero cliff drop-off.
  const finishPointIndex = numIntervals;
  const postFinishExtensionM = POST_FINISH_EXTENSION_M;
  const extraIntervals = Math.round(postFinishExtensionM / stepM);
  const extendedDistanceM = totalDistanceM + extraIntervals * stepM;
  const finishGradePct = clamp(gradePoints[finishPointIndex] ?? 0, -14, 14);
  const postFinishTargetGrade =
    race.biome === 'alpine'
      ? 0.6
      : race.biome === 'forest'
        ? -0.4
        : race.biome === 'coastal'
          ? -0.35
          : 0.15;

  for (let e = 0; e < extraIntervals; e++) {
    const distPastM = (e + 0.5) * stepM;
    const relaxT = smoothstep(0, 75, distPastM);
    const gentleUndulation = Math.sin(distPastM * 0.018) * 0.9 + Math.cos(distPastM * 0.008) * 0.65;
    const gradePct = clamp(
      finishGradePct * (1 - relaxT) + (postFinishTargetGrade + gentleUndulation) * relaxT,
      -3.2,
      3.2,
    );
    const deltaAlt = (gradePct / 100) * stepM;
    const prevAlt = elevationPoints[finishPointIndex + e];
    elevationPoints.push(prevAlt + deltaAlt);
    cumulativeGainPoints.push(actualGainM);
    gradePoints.push(Math.round(gradePct * 10) / 10);
  }

  return {
    raceId: race.id,
    stepM,
    totalDistanceM,
    finishPointIndex,
    postFinishExtensionM: extraIntervals * stepM,
    extendedDistanceM,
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
  const maxDistM = profile.extendedDistanceM ?? profile.totalDistanceM;
  const d = clamp(distanceM, 0, maxDistM);
  const fIdx = d / profile.stepM;
  const i1 = clamp(Math.floor(fIdx), 0, n - 1);
  const i2 = clamp(i1 + 1, 0, n - 1);
  const i0 = clamp(i1 - 1, 0, n - 1);
  const i3 = clamp(i1 + 2, 0, n - 1);
  const t = clamp(fIdx - i1, 0, 1);

  const altitudeM = i1 === i2 ? pts[i1] : catmullRom(pts[i0], pts[i1], pts[i2], pts[i3], t);

  // Compute exact analytical local slope over a 5m centered window for smooth grade %
  const dPrev = Math.max(0, d - profile.stepM * 0.5);
  const dNext = Math.min(maxDistM, d + profile.stepM * 0.5);
  const span = Math.max(0.5, dNext - dPrev);
  const sampleLinear = (dist: number) => {
    const fi = dist / profile.stepM;
    const a = clamp(Math.floor(fi), 0, n - 1);
    const b = clamp(a + 1, 0, n - 1);
    return pts[a] + (pts[b] - pts[a]) * clamp(fi - a, 0, 1);
  };
  const gradePct = clamp(((sampleLinear(dNext) - sampleLinear(dPrev)) / span) * 100, -26, 28);
  const slopeNorm = clamp(gradePct / 15, -1.6, 1.6);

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
  const maxProg = (profile.extendedDistanceM ?? profile.totalDistanceM) / Math.max(1, profile.totalDistanceM);
  return sampleElevationAtDistance(profile, clamp(progress, 0, maxProg) * profile.totalDistanceM);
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
  const bankAmp =
    biome === 'alpine' ? 8.2 : biome === 'forest' ? 6.4 : biome === 'coastal' ? 7.4 : 3.8;
  // On coastal/Calanques trails, the left flank drops dramatically toward the turquoise Mediterranean sea
  // while the right flank rises as a sunlit white limestone cliffside!
  if (biome === 'coastal' && side === -1) {
    const seaDrop = -Math.pow(distOutsideTrailM / 18, 1.32) * 7.8;
    const cliffLedge = Math.sin(segFloatIdx * 0.14 + distOutsideTrailM * 0.08) * 1.4 * clamp(distOutsideTrailM / 45, 0, 1);
    return (seaDrop + cliffLedge) * tEdge;
  }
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
  finishSampleIdx?: number,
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

  // Map segment index seamlessly onto [0 .. totalDistanceM] for race segments AND [totalDistanceM .. extendedDistanceM] past finish
  const fIdx = finishSampleIdx !== undefined && finishSampleIdx > 0 ? finishSampleIdx : Math.max(1, n - 1);
  let sampleDistM: number;
  if (segFloat <= fIdx) {
    sampleDistM = (segFloat / fIdx) * profile.totalDistanceM;
  } else {
    const extraSegs = Math.max(1, n - 1 - fIdx);
    const pastFrac = clamp((segFloat - fIdx) / extraSegs, 0, 1);
    sampleDistM = profile.totalDistanceM + pastFrac * (profile.postFinishExtensionM ?? 0);
  }
  const sample = sampleElevationAtDistance(profile, sampleDistM);
  const trailY = (sample.altitudeM - profile.baseAltitudeM) * altScale;

  const absLat = Math.abs(latM);
  if (absLat <= trailHalfWidth) {
    return trailY;
  }

  const distOutside = absLat - trailHalfWidth;
  const side: -1 | 1 = latM >= 0 ? 1 : -1;
  const segIdx = clamp(Math.round(segFloat), 0, Math.max(0, segments.length - 1));
  const hasRiver = segFloat <= fIdx && Boolean(segments[segIdx]?.hasRiver);
  return trailY + computeValleyBankOffset(side, segFloat, distOutside, biome, hasRiver);
}

/**
 * Pure camera framing helper driven by live ahead slope %:
 *  - Steep climb (> 0%): lowers camera height, pulls slightly closer to showcase the towering wall ahead, and pitches up
 *  - Steep descent (< 0%): elevates camera & pitches downward to unveil the plunging trail below
 */
export function computeSlopeCameraAdjustment(gradePct: number): {
  heightOffset: number;
  lookYOffset: number;
  distOffset: number;
} {
  const g = clamp(gradePct, -25, 25);
  if (Math.abs(g) < 1e-6) {
    return { heightOffset: 0, lookYOffset: 0, distOffset: 0 };
  }
  if (g > 0) {
    const t = clamp(g / 16, 0, 1.35);
    const wallExtra = clamp((g - 12) / 12, 0, 1);
    return {
      heightOffset: -Math.min(1.08, t * 0.78 + wallExtra * 0.24),
      lookYOffset: Math.min(2.35, t * 1.55 + wallExtra * 0.65),
      distOffset: -Math.min(1.35, t * 0.55 + wallExtra * 0.75), // Pull camera slightly closer on steep walls
    };
  }
  const t = clamp(-g / 15, 0, 1.35);
  return {
    heightOffset: Math.min(1.38, t * 1.05),
    lookYOffset: -Math.min(1.85, t * 1.35),
    distOffset: Math.min(0.45, t * 0.28),
  };
}

/**
 * Pure downhill speed-sensation camera helper:
 *  - In steep descents (gradePct < -6%) at high speed, widens FOV smoothly (+0..+8.5°)
 *    and computes a footstep-linked vertical/lateral impact shake amplitude.
 */
export function computeDownhillCameraJuice(
  gradePct: number,
  speedKmh: number,
): {
  fovDelta: number;
  strideShakeAmp: number;
} {
  if (gradePct >= -6 || speedKmh <= 11.0) {
    return { fovDelta: 0, strideShakeAmp: 0 };
  }
  const steepFactor = clamp((-gradePct - 6) / 14, 0, 1);
  const speedFactor = clamp((speedKmh - 11.0) / 9.0, 0, 1.2);
  const intensity = clamp(steepFactor * speedFactor, 0, 1.15);
  return {
    fovDelta: Math.min(8.5, intensity * 7.6),
    strideShakeAmp: Math.min(0.085, intensity * 0.068),
  };
}

/**
 * Pure unobstructed lower-third chase camera framing calculator.
 * Keeps the runner clearly visible in the lower-central third of the screen
 * (between the player's left and right thumbs, safely below the compact top HUD
 * and safely above the bottom edge) across flat terrain, steep +22% walls,
 * and steep -20% descents.
 */
export function computeChaseCameraFraming(params: {
  gradePct: number;
  isPanorama: boolean;
  playerY: number;
  aheadTrailY: number;
  slopeTangentY: number;
}): {
  backDist: number;
  camHeight: number;
  aheadDist: number;
  lookY: number;
} {
  const { gradePct, isPanorama, playerY, aheadTrailY, slopeTangentY } = params;
  const slopeAdj = computeSlopeCameraAdjustment(gradePct);

  // Pull slightly closer on steep climbs while maintaining full body visibility
  const backDist = Math.max(
    5.4,
    (isPanorama ? 9.6 : 6.75) + slopeAdj.distOffset * (isPanorama ? 0.5 : 0.72),
  );
  // Camera height gently lowers on walls (showing the towering climb) and rises on descents
  const baseHeight = isPanorama ? 4.35 : 2.55;
  const camHeight = Math.max(
    isPanorama ? 3.2 : 1.95,
    baseHeight + slopeAdj.heightOffset * (isPanorama ? 0.65 : 0.52),
  );
  const aheadDist = isPanorama ? 16.5 : 11.2;

  // Target lookAt height:
  // On flat ground, looking slightly above the runner's head (~playerY + 1.85m at 11.2m ahead)
  // frames the runner cleanly in the lower-central third (~60-83% down from top of screen)
  // with huge forward trail & mountain visibility above.
  const camLocalY = playerY + camHeight - slopeTangentY * 0.55;
  const rawLookY =
    aheadTrailY +
    (isPanorama ? 1.85 : 1.75) +
    slopeAdj.lookYOffset * (isPanorama ? 0.45 : 0.34);

  // Enforce vertical pitch bounds relative to the runner's waist (playerY + 0.95)
  // so steep +22% climbs never clip the runner's feet below the bottom edge
  // and steep -20% descents never push the runner's head behind the compact top HUD.
  const totalHoriz = backDist + aheadDist;
  const waistY = playerY + 0.95;
  // Angle from camera to waist
  const waistSlope = (waistY - camLocalY) / backDist;
  // Desired camera axis slope sits above waistSlope by [0.16 .. 0.27] rad-slope (~9°..15° above waist),
  // which reliably places waist at NDC y ∈ [-0.48, -0.26] (lower-central third!).
  const minLookY = camLocalY + (waistSlope + (isPanorama ? 0.14 : 0.17)) * totalHoriz;
  const maxLookY = camLocalY + (waistSlope + (isPanorama ? 0.25 : 0.275)) * totalHoriz;
  const lookY = clamp(rawLookY, minLookY, maxLookY);

  return {
    backDist,
    camHeight,
    aheadDist,
    lookY,
  };
}


