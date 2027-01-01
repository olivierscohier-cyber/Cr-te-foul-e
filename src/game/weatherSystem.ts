import * as THREE from 'three';
import type { RaceBiome, WeatherMode, WeatherMood } from './types';

export interface WeatherBlendState {
  mood: WeatherMood;
  label: string;
  shortLabel: string;
  mistWeight: number; // 0..1
  sunWeight: number; // 0..1
  rainWeight: number; // 0..1
  altitudeNorm: number; // 0..1 normalized climb progress
  fogDensity: number;
  fogColorHex: number;
  skyTintHex: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  sunColorHex: number;
  sunIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  fillColorHex: number;
  fillIntensity: number;
  exposure: number;
  envIntensity: number;
  skyTurbidity: number;
  skyRayleigh: number;
  skyMieCoefficient: number;
  skyMieDirectionalG: number;
  skyCloudCoverage: number;
  showSunDisc: number;
  sunHaloOpacity: number;
  sunHaloScale: number;
  canopyGoboOpacity: number;
  trailWetness: number; // 0..1 (drives roughness reduction & specular reflection boost)
}

export interface RainSlipRiskInput {
  rainIntensity: number; // 0..1
  speedKmh: number;
  slope: number; // -1 (steep descent) to +1 (steep climb)
  curveAbs: number; // |segment.curve| (0..1.2)
  lateralSpeedAbs: number; // |playerVx| or |bot lateral speed| (0..2.2)
  shoeBonus?: number; // 0..1.5 equipment grip bonus
  resistanceStat?: number; // 1..20 runner stat
}

export interface PathFrameSample {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  rz: number;
  yaw: number;
}

const WEATHER_LABELS: Record<WeatherMood, { label: string; shortLabel: string }> = {
  misty_morning: { label: 'Matin brumeux', shortLabel: 'Brume' },
  forest_sun: { label: 'Plein soleil', shortLabel: 'Soleil' },
  trail_rain: { label: 'Averse de trail', shortLabel: 'Averse' },
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function blendHex3(c1: number, w1: number, c2: number, w2: number, c3: number, w3: number): number {
  const r1 = (c1 >> 16) & 0xff;
  const g1 = (c1 >> 8) & 0xff;
  const b1 = c1 & 0xff;

  const r2 = (c2 >> 16) & 0xff;
  const g2 = (c2 >> 8) & 0xff;
  const b2 = c2 & 0xff;

  const r3 = (c3 >> 16) & 0xff;
  const g3 = (c3 >> 8) & 0xff;
  const b3 = c3 & 0xff;

  const r = Math.round(clamp01((r1 * w1 + r2 * w2 + r3 * w3) / 255) * 255);
  const g = Math.round(clamp01((g1 * w1 + g2 * w2 + g3 * w3) / 255) * 255);
  const b = Math.round(clamp01((b1 * w1 + b2 * w2 + b3 * w3) / 255) * 255);
  return (r << 16) | (g << 8) | b;
}

/**
 * Pure, deterministic atmosphere evaluator that evolves organically over the kilometers:
 *   0% -> 28%  : Matin brumeux (golden grazing light + dense valley mist clearing with altitude)
 *  28% -> 38%  : Smooth crossfade -> Plein soleil en forêt
 *  38% -> 62%  : Plein soleil en forêt (dappled foliage shadows + glowing sun halo)
 *  62% -> 72%  : Smooth crossfade -> Averse de trail
 *  72% -> 100% : Averse de trail (wind-slanted rain + darkened sky + glossy wet trail)
 *
 * When `overrideMode` is set to a specific mood, returns 100% of that mood immediately.
 */
export function evaluateWeatherState(
  progress: number,
  altitudeM: number,
  baseAltitudeM: number,
  elevationGainM: number,
  biome: RaceBiome,
  overrideMode: WeatherMode = 'auto',
): WeatherBlendState {
  const p = clamp01(progress);
  const altSpan = Math.max(45, elevationGainM * 0.72);
  const altitudeNorm = clamp01((altitudeM - baseAltitudeM) / altSpan);

  let mistWeight = 0;
  let sunWeight = 0;
  let rainWeight = 0;

  if (overrideMode === 'misty_morning') {
    mistWeight = 1;
  } else if (overrideMode === 'forest_sun') {
    sunWeight = 1;
  } else if (overrideMode === 'trail_rain') {
    rainWeight = 1;
  } else {
    const toSun = smoothstep(0.26, 0.38, p);
    const toRain = smoothstep(0.60, 0.72, p);
    mistWeight = 1 - toSun;
    sunWeight = toSun * (1 - toRain);
    rainWeight = toRain;
  }

  // Normalize weights defensively
  const sum = Math.max(1e-5, mistWeight + sunWeight + rainWeight);
  mistWeight /= sum;
  sunWeight /= sum;
  rainWeight /= sum;

  let mood: WeatherMood = 'misty_morning';
  if (rainWeight >= sunWeight && rainWeight >= mistWeight) mood = 'trail_rain';
  else if (sunWeight >= mistWeight) mood = 'forest_sun';

  // Misty morning fog: clean crisp aerial haze in low valleys that clears cleanly as the runner climbs
  // (keeps >3x valley-to-summit density drop while eliminating flat greyish washout)
  const biomeMistBoost =
    biome === 'desert' ? 0.62 : biome === 'forest' ? 1.12 : biome === 'alpine' ? 0.85 : biome === 'coastal' ? 0.68 : 1.0;
  const valleyFog = 0.0034 * biomeMistBoost;
  const summitFog = 0.0010 * biomeMistBoost;
  const mistFogDensity = lerp(valleyFog, summitFog, Math.pow(altitudeNorm, 0.75));
  const sunFogDensity =
    biome === 'desert' ? 0.00095 : biome === 'alpine' ? 0.00105 : biome === 'coastal' ? 0.0009 : 0.00135;
  const rainFogDensity = 0.0072;
  const fogDensity =
    mistFogDensity * mistWeight + sunFogDensity * sunWeight + rainFogDensity * rainWeight;

  // Color palettes for each realistic trail atmosphere (vivid alpine/coastal/desert sky perspective, zero dull grey haze)
  const mistFogHex =
    biome === 'desert' ? 0xf2d7a8 : biome === 'alpine' ? 0xc0daf4 : biome === 'coastal' ? 0xbae0f8 : 0xd6e2dc;
  const sunFogHex =
    biome === 'desert' ? 0xecd0a2 : biome === 'alpine' ? 0xaed2f4 : biome === 'coastal' ? 0xa8d6f6 : 0xb8d4e8;
  const rainFogHex = biome === 'desert' ? 0xa98c68 : 0x465564;
  const fogColorHex = blendHex3(mistFogHex, mistWeight, sunFogHex, sunWeight, rainFogHex, rainWeight);

  const skyTintHex = blendHex3(
    biome === 'desert' ? 0xefd7b0 : 0xd4e6f8,
    mistWeight,
    biome === 'desert' ? 0x9fd8ec : 0xa8d4f8,
    sunWeight,
    0x3b4957,
    rainWeight,
  );

  // Warm raking directional sun angled diagonally across the trail so trees, rocks & runners cast crisp long shadows
  const baseAzimuth =
    biome === 'desert' ? 128 : biome === 'alpine' ? 142 : biome === 'coastal' ? 132 : biome === 'forest' ? 146 : 138;
  const sunElevationDeg =
    (biome === 'desert' ? 20.0 : biome === 'coastal' ? 17.5 : 14.0) * mistWeight +
    (biome === 'desert' ? 30.0 : biome === 'coastal' ? 25.0 : 21.5) * sunWeight +
    18.0 * rainWeight;
  const sunAzimuthDeg = (baseAzimuth - 6) * mistWeight + baseAzimuth * sunWeight + (baseAzimuth + 8) * rainWeight;

  const sunColorHex = blendHex3(
    biome === 'desert' ? 0xffc66e : 0xffc97e,
    mistWeight,
    biome === 'desert' ? 0xffe9b5 : 0xfff1ce,
    sunWeight,
    0x8ea3b6,
    rainWeight,
  );
  const sunIntensity = (biome === 'desert' ? 3.95 : 3.70) * mistWeight + (biome === 'desert' ? 4.35 : 4.15) * sunWeight + 1.15 * rainWeight;

  const hemiSkyHex = blendHex3(0xcfe4fc, mistWeight, 0xb8deff, sunWeight, 0x5c7084, rainWeight);
  const hemiGroundHex = blendHex3(
    biome === 'desert' ? 0xa67c46 : biome === 'coastal' ? 0x74644b : 0x4a3e2a,
    mistWeight,
    biome === 'desert' ? 0xb48448 : biome === 'coastal' ? 0x5e6e4e : 0x2f4624,
    sunWeight,
    0x20282e,
    rainWeight,
  );
  const hemiIntensity = 0.72 * mistWeight + 0.78 * sunWeight + 0.62 * rainWeight;

  const fillColorHex = blendHex3(0xa8cef2, mistWeight, 0x84b8e8, sunWeight, 0x62778c, rainWeight);
  const fillIntensity = 0.34 * mistWeight + 0.40 * sunWeight + 0.36 * rainWeight;

  // Vibrant ACESFilmic exposure with strong sun-vs-rain dynamic range
  const exposure = 0.98 * mistWeight + 1.04 * sunWeight + 0.68 * rainWeight;
  // Lower IBL intensity during rain so wet trail reflects a moody stormy sky instead of bright white morning glare
  const envIntensity = 0.44 * mistWeight + 0.48 * sunWeight + 0.32 * rainWeight;

  // Physical Sky addon uniforms (turbidity folded into mieCoefficient to avoid Three.js deprecation warning)
  const skyTurbidity = 3.8 * mistWeight + 2.2 * sunWeight + 11.5 * rainWeight;
  const skyRayleigh = 1.65 * mistWeight + 1.45 * sunWeight + 0.35 * rainWeight;
  const skyMieCoefficient = 0.0075 * mistWeight + 0.004 * sunWeight + 0.022 * rainWeight;
  const skyMieDirectionalG = 0.82 * mistWeight + 0.78 * sunWeight + 0.65 * rainWeight;
  const skyCloudCoverage = (biome === 'desert' ? 0.12 : 0.28) * mistWeight + (biome === 'desert' ? 0.08 : 0.22) * sunWeight + 0.95 * rainWeight;
  const showSunDisc = rainWeight > 0.55 ? 0 : 1;

  // Soft sun halo peaks in Plein soleil, gentle warm glow in Matin brumeux, hidden in Averse
  const sunHaloOpacity = clamp01(0.52 * mistWeight + 0.98 * sunWeight);
  const sunHaloScale = 140 * mistWeight + 185 * sunWeight + 90 * rainWeight;

  // Dappled foliage shadow gobo peaks in Plein soleil en forêt
  const biomeCanopyBoost =
    biome === 'desert' ? 0.0 : biome === 'forest' ? 1.18 : biome === 'alpine' ? 0.62 : biome === 'coastal' ? 0.55 : 0.95;
  const canopyGoboOpacity = clamp01((0.14 * mistWeight + 0.56 * sunWeight) * biomeCanopyBoost);

  // Trail wetness ramps smoothly during rain (reduces surface roughness for wet glossy reflections)
  const trailWetness = clamp01(rainWeight * 1.05);

  return {
    mood,
    label: WEATHER_LABELS[mood].label,
    shortLabel: WEATHER_LABELS[mood].shortLabel,
    mistWeight,
    sunWeight,
    rainWeight,
    altitudeNorm,
    fogDensity,
    fogColorHex,
    skyTintHex,
    sunElevationDeg,
    sunAzimuthDeg,
    sunColorHex,
    sunIntensity,
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity,
    fillColorHex,
    fillIntensity,
    exposure,
    envIntensity,
    skyTurbidity,
    skyRayleigh,
    skyMieCoefficient,
    skyMieDirectionalG,
    skyCloudCoverage,
    showSunDisc,
    sunHaloOpacity,
    sunHaloScale,
    canopyGoboOpacity,
    trailWetness,
  };
}

/**
 * Pure gameplay hazard calculation:
 * During rain (`rainIntensity >= 0.25`), slightly increases the probability per second
 * of slipping/stumbling (`triggerStumble`) when the runner takes a sharp turn or a fast descent too fast.
 *
 * Returns a probability rate in `[0, 0.24]` per second (applied as `1 - Math.exp(-rate * dt)`).
 */
export function computeRainSlipRiskPerSec(input: RainSlipRiskInput): number {
  const rain = clamp01(input.rainIntensity);
  if (rain < 0.25 || input.speedKmh < 10.2) return 0;

  const rainFactor = (rain - 0.25) / 0.75; // 0..1

  // 1. Fast cornering / aggressive steering hazard on wet trail
  const speedCurveExcess = clamp01((input.speedKmh - 10.5) / 6.5);
  const roadCurveExcess = clamp01((input.curveAbs - 0.26) / 0.65);
  const steerCarveExcess = clamp01((input.lateralSpeedAbs - 1.15) / 1.0);
  const turnHazard = speedCurveExcess * Math.max(roadCurveExcess, steerCarveExcess * 0.9);

  // 2. Fast downhill descent hazard on slick ground
  const descentExcess = input.slope < -0.2 ? clamp01((-input.slope - 0.2) / 0.65) : 0;
  const speedDescentExcess = clamp01((input.speedKmh - 11.8) / 5.5);
  const descentHazard = descentExcess * speedDescentExcess;

  const rawHazard = Math.max(turnHazard, descentHazard) + Math.min(turnHazard, descentHazard) * 0.45;
  if (rawHazard <= 0.001) return 0;

  // Better trail shoes & higher resistance reduce wet-ground slip risk
  const shoeGrip = clamp01((input.shoeBonus ?? 0) / 1.4);
  const resGrip = clamp01(((input.resistanceStat ?? 8) - 4) / 16);
  const gripMitigation = 1 - shoeGrip * 0.28 - resGrip * 0.18;

  // Subtle, fair rate: noticeable when pushing hard downhill or carving corners in rain, never spammy
  const rate = rainFactor * rawHazard * 0.26 * Math.max(0.48, gripMitigation);
  return Math.max(0, Math.min(0.24, rate));
}

/**
 * Computes wet-adjusted PBR roughness, metalness, envMapIntensity, and albedo darken factor
 * for trail surfaces so rain visibly turns dry matte dirt/asphalt into slick, glossy reflective ground.
 */
export function computeWetTrailMaterialParams(
  baseRoughness: number,
  baseMetalness: number,
  baseEnvIntensity: number,
  wetness: number,
  isMud = false,
): { roughness: number; metalness: number; envMapIntensity: number; darkenFactor: number } {
  const w = clamp01(wetness);
  // Water is a dielectric: drop trail roughness strongly for glossy wet sheen, keep metalness near 0,
  // darken wet albedo realistically, and elevate specular env reflections without white blowout.
  const targetRoughness = isMud ? 0.18 : Math.min(baseRoughness, 0.26 + Math.max(0, baseRoughness - 0.85) * 0.5);
  const roughness = lerp(baseRoughness, Math.max(0.18, targetRoughness), w);
  const metalness = lerp(baseMetalness, isMud ? 0.06 : 0.04, w);
  const envMapIntensity = lerp(baseEnvIntensity, isMud ? 1.55 : 1.38, w);
  const darkenFactor = lerp(1.0, isMud ? 0.68 : 0.72, w);
  return { roughness, metalness, envMapIntensity, darkenFactor };
}

function createSunHaloTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soft wide atmospheric sun corona
  const outerGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.5);
  outerGrad.addColorStop(0.0, 'rgba(255, 253, 240, 1.0)');
  outerGrad.addColorStop(0.12, 'rgba(255, 240, 198, 0.88)');
  outerGrad.addColorStop(0.28, 'rgba(255, 214, 145, 0.44)');
  outerGrad.addColorStop(0.55, 'rgba(255, 195, 118, 0.14)');
  outerGrad.addColorStop(0.82, 'rgba(255, 185, 110, 0.03)');
  outerGrad.addColorStop(1.0, 'rgba(255, 185, 110, 0.0)');
  ctx.fillStyle = outerGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle soft radial sun rays
  ctx.save();
  ctx.translate(cx, cy);
  const rayCount = 12;
  for (let i = 0; i < rayCount; i++) {
    ctx.rotate((Math.PI * 2) / rayCount);
    const rayGrad = ctx.createLinearGradient(0, 0, size * 0.46, 0);
    rayGrad.addColorStop(0.0, 'rgba(255, 248, 220, 0.24)');
    rayGrad.addColorStop(0.45, 'rgba(255, 224, 165, 0.07)');
    rayGrad.addColorStop(1.0, 'rgba(255, 224, 165, 0.0)');
    ctx.fillStyle = rayGrad;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.lineTo(size * 0.46, -14);
    ctx.lineTo(size * 0.46, 14);
    ctx.lineTo(0, 3);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFoliageGoboTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  // Transparent background = sunlit ground; dark forest-green blurred clusters = dappled leaf shadows
  ctx.clearRect(0, 0, size, size);

  let s = 918273;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  // Draw seamless tileable dappled foliage canopy clusters (wrapped across edges)
  for (let i = 0; i < 68; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 24 + rand() * 54;
    const ry = 18 + rand() * 44;
    const rot = rand() * Math.PI;
    const alpha = 0.24 + rand() * 0.34;

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = cx + ox * size;
        const py = cy + oy * size;
        if (px + rx < -10 || px - rx > size + 10 || py + ry < -10 || py - ry > size + 10) continue;

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        const grad = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
        grad.addColorStop(0.0, `rgba(18, 34, 22, ${alpha.toFixed(3)})`);
        grad.addColorStop(0.62, `rgba(22, 38, 24, ${(alpha * 0.62).toFixed(3)})`);
        grad.addColorStop(1.0, 'rgba(22, 38, 24, 0)');
        ctx.fillStyle = grad;
        ctx.scale(1, ry / rx);
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // Carve crisp sunlit bokeh openings through the canopy for classic dappled forest light
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 42; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 10 + rand() * 24;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = cx + ox * size;
        const py = cy + oy * size;
        if (px + r < -4 || px - r > size + 4 || py + r < -4 || py - r > size + 4) continue;
        const grad = ctx.createRadialGradient(px, py, 1, px, py, r);
        grad.addColorStop(0, 'rgba(0,0,0,0.92)');
        grad.addColorStop(0.65, 'rgba(0,0,0,0.45)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Lightweight 3D weather effects controller (mobile 60 FPS, zero per-frame allocations):
 *  1. Soft glowing sun halo Sprite aligned with the sun direction
 *  2. Ground-hugging dappled foliage shadow gobo ribbon conformed to the 3D trail elevation/curves
 *  3. Wind-slanted recycled rain streaks (`THREE.LineSegments`, 420 streaks)
 *  4. Subtle storm cloud overcast veil when raining
 */
export class WeatherEffectsController {
  readonly group = new THREE.Group();

  private sunHaloSprite: THREE.Sprite;
  private sunHaloMat: THREE.SpriteMaterial;
  private sunHaloTex: THREE.CanvasTexture | null;

  private goboMesh: THREE.Mesh;
  private goboGeom: THREE.BufferGeometry;
  private goboMat: THREE.MeshBasicMaterial;
  private goboTex: THREE.CanvasTexture | null;
  private readonly goboRows = 16;
  private readonly goboHalfWidth = 9.5;
  private readonly goboStepDistM = 3.2;

  private rainLines: THREE.LineSegments;
  private rainGeom: THREE.BufferGeometry;
  private rainMat: THREE.LineBasicMaterial;
  private readonly rainCount: number;
  private readonly rainX: Float32Array;
  private readonly rainY: Float32Array;
  private readonly rainZ: Float32Array;
  private readonly rainSpeed: Float32Array;
  private readonly rainLen: Float32Array;
  private readonly rainPositions: Float32Array;
  private readonly rainPosAttr: THREE.BufferAttribute;

  // Storm cloud ceiling canopy so rain looks unmistakably overcast even overhead
  private stormDome: THREE.Mesh;
  private stormDomeGeom: THREE.SphereGeometry;
  private stormDomeMat: THREE.MeshBasicMaterial;

  private breezeTime = 0;

  constructor(rainStreakCount = 420) {
    this.group.name = 'DynamicWeatherGroup';
    this.rainCount = rainStreakCount;

    // 1. Soft glowing sun halo sprite
    this.sunHaloTex = createSunHaloTexture();
    this.sunHaloMat = new THREE.SpriteMaterial({
      map: this.sunHaloTex,
      color: 0xfff3d4,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.sunHaloSprite = new THREE.Sprite(this.sunHaloMat);
    this.sunHaloSprite.name = 'SunHaloSprite';
    this.sunHaloSprite.frustumCulled = false;
    this.sunHaloSprite.scale.set(145, 145, 1);
    this.group.add(this.sunHaloSprite);

    // 2. Trail-conformed dappled foliage shadow gobo mesh (2 columns x (goboRows + 1) rows = 34 vertices)
    const vertsPerRow = 3; // left edge, center, right edge
    const totalVerts = vertsPerRow * (this.goboRows + 1);
    const goboPos = new Float32Array(totalVerts * 3);
    const goboUv = new Float32Array(totalVerts * 2);
    const indices: number[] = [];
    for (let r = 0; r < this.goboRows; r++) {
      for (let c = 0; c < vertsPerRow - 1; c++) {
        const a = r * vertsPerRow + c;
        const b = a + 1;
        const d = (r + 1) * vertsPerRow + c;
        const e = d + 1;
        indices.push(a, d, b, b, d, e);
      }
    }
    this.goboGeom = new THREE.BufferGeometry();
    this.goboGeom.setAttribute('position', new THREE.BufferAttribute(goboPos, 3));
    this.goboGeom.setAttribute('uv', new THREE.BufferAttribute(goboUv, 2));
    this.goboGeom.setIndex(indices);

    this.goboTex = createFoliageGoboTexture();
    this.goboMat = new THREE.MeshBasicMaterial({
      map: this.goboTex,
      color: 0x16291a,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    this.goboMesh = new THREE.Mesh(this.goboGeom, this.goboMat);
    this.goboMesh.name = 'ForestFoliageGobo';
    this.goboMesh.frustumCulled = false;
    this.goboMesh.renderOrder = 2;
    this.group.add(this.goboMesh);

    // 3. Wind-slanted recycled rain streaks (THREE.LineSegments, single draw call)
    this.rainX = new Float32Array(this.rainCount);
    this.rainY = new Float32Array(this.rainCount);
    this.rainZ = new Float32Array(this.rainCount);
    this.rainSpeed = new Float32Array(this.rainCount);
    this.rainLen = new Float32Array(this.rainCount);
    this.rainPositions = new Float32Array(this.rainCount * 6);

    let s = 44771;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < this.rainCount; i++) {
      this.rainX[i] = (rand() - 0.5) * 26;
      this.rainY[i] = rand() * 17;
      this.rainZ[i] = (rand() - 0.5) * 34;
      this.rainSpeed[i] = 20 + rand() * 9;
      this.rainLen[i] = 0.85 + rand() * 0.65;
    }
    this.rainGeom = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(this.rainPositions, 3);
    this.rainPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.rainGeom.setAttribute('position', this.rainPosAttr);

    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xd6e6f5,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeom, this.rainMat);
    this.rainLines.name = 'TrailRainStreaks';
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.group.add(this.rainLines);

    // 4. Overcast storm sky dome veil (blends smoothly over the physical sky during rain)
    this.stormDomeGeom = new THREE.SphereGeometry(860, 18, 12);
    this.stormDomeMat = new THREE.MeshBasicMaterial({
      color: 0x3b4957,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.stormDome = new THREE.Mesh(this.stormDomeGeom, this.stormDomeMat);
    this.stormDome.name = 'StormOvercastDome';
    this.stormDome.visible = false;
    this.group.add(this.stormDome);
  }

  update(
    dt: number,
    state: WeatherBlendState,
    sunDir: THREE.Vector3,
    playerPos: THREE.Vector3,
    progress: number,
    totalCourseLengthM: number,
    sampleAtProgress: (p: number) => PathFrameSample,
  ) {
    this.breezeTime += dt;

    // 1. Update soft glowing sun halo positioned along the physical sun vector
    const haloVis = state.sunHaloOpacity > 0.02;
    this.sunHaloSprite.visible = haloVis;
    if (haloVis) {
      this.sunHaloSprite.position.set(
        playerPos.x + sunDir.x * 380,
        playerPos.y + Math.max(12, sunDir.y * 380),
        playerPos.z + sunDir.z * 380,
      );
      const pulse = 1 + Math.sin(this.breezeTime * 1.4) * 0.025;
      const sc = state.sunHaloScale * pulse;
      this.sunHaloSprite.scale.set(sc, sc, 1);
      this.sunHaloMat.opacity = state.sunHaloOpacity;
      this.sunHaloMat.color.setHex(state.sunWeight > state.mistWeight ? 0xfff5da : 0xffd28e);
    }

    // 2. Update ground-hugging dappled foliage shadow gobo ribbon along the 3D trail
    const goboVis = state.canopyGoboOpacity > 0.02;
    this.goboMesh.visible = goboVis;
    if (goboVis) {
      this.goboMat.opacity = state.canopyGoboOpacity;
      const posAttr = this.goboGeom.getAttribute('position') as THREE.BufferAttribute;
      const uvAttr = this.goboGeom.getAttribute('uv') as THREE.BufferAttribute;
      const baseWorldDist = progress * totalCourseLengthM;
      const swayU = Math.sin(this.breezeTime * 1.15) * 0.045;
      const swayV = Math.cos(this.breezeTime * 0.85) * 0.03;

      for (let r = 0; r <= this.goboRows; r++) {
        const localAheadM = (r - 2) * this.goboStepDistM; // spans -6.4m behind to +44.8m ahead
        const sampleDistM = baseWorldDist + localAheadM;
        const sampleP = Math.max(0, Math.min(1, sampleDistM / Math.max(10, totalCourseLengthM)));
        const s = sampleAtProgress(sampleP);

        // Edge alpha fade is handled smoothly; UVs stay world-anchored so leaf shadows never slide!
        const worldV = sampleDistM / 11.5 + swayV;

        for (let c = 0; c < 3; c++) {
          const latFrac = c - 1; // -1, 0, +1
          const latM = latFrac * this.goboHalfWidth;
          const idx = r * 3 + c;
          posAttr.setXYZ(
            idx,
            s.x + s.rx * latM,
            s.y + 0.06,
            s.z + s.rz * latM,
          );
          uvAttr.setXY(idx, latFrac * 0.85 + 0.5 + swayU, worldV);
        }
      }
      posAttr.needsUpdate = true;
      uvAttr.needsUpdate = true;
    }

    // 3. Update wind-slanted rain streaks around the runner
    const rainVis = state.rainWeight > 0.03;
    this.rainLines.visible = rainVis;
    if (rainVis) {
      this.rainMat.opacity = Math.min(0.72, state.rainWeight * 0.68);
      const pSample = sampleAtProgress(progress);
      this.rainLines.position.set(
        playerPos.x + pSample.tx * 7,
        playerPos.y - 0.5,
        playerPos.z + pSample.tz * 7,
      );

      // Slanted crosswind vector (rain blown diagonally across the trail)
      const windX = -5.6 - Math.sin(this.breezeTime * 1.6) * 1.2;
      const windZ = 2.4;
      const pos = this.rainPositions;

      for (let i = 0; i < this.rainCount; i++) {
        const sp = this.rainSpeed[i];
        let x = this.rainX[i] + windX * dt;
        let y = this.rainY[i] - sp * dt;
        let z = this.rainZ[i] + windZ * dt;

        if (y < 0) {
          y += 17;
          x = ((x + 13) % 26 + 26) % 26 - 13;
          z = ((z + 17) % 34 + 34) % 34 - 17;
        }
        if (x < -13) x += 26;
        else if (x > 13) x -= 26;
        if (z < -17) z += 34;
        else if (z > 17) z -= 34;

        this.rainX[i] = x;
        this.rainY[i] = y;
        this.rainZ[i] = z;

        const len = this.rainLen[i];
        const invSp = len / sp;
        const base = i * 6;
        pos[base] = x;
        pos[base + 1] = y;
        pos[base + 2] = z;
        pos[base + 3] = x - windX * invSp;
        pos[base + 4] = y + len;
        pos[base + 5] = z - windZ * invSp;
      }
      this.rainPosAttr.needsUpdate = true;
    }

    // 4. Darkened overcast storm dome veil during rain
    const stormVis = state.rainWeight > 0.04;
    this.stormDome.visible = stormVis;
    if (stormVis) {
      this.stormDome.position.copy(playerPos);
      this.stormDomeMat.opacity = state.rainWeight * 0.68;
      this.stormDomeMat.color.setHex(state.skyTintHex);
    }
  }

  getRainStreakCount(): number {
    return this.rainCount;
  }

  dispose() {
    this.sunHaloMat.dispose();
    this.sunHaloTex?.dispose();
    this.goboGeom.dispose();
    this.goboMat.dispose();
    this.goboTex?.dispose();
    this.rainGeom.dispose();
    this.rainMat.dispose();
    this.stormDomeGeom.dispose();
    this.stormDomeMat.dispose();
  }
}
