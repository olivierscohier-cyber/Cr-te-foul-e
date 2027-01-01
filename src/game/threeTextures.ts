import * as THREE from 'three';
import type { RaceBiome, TerrainType } from './types';
import { applyTrailSurfaceShader, applyTriplanarRockShader } from './terrainShaders';

/** High-resolution procedural PBR ground texture size (1024x1024) for crisp pebbles, fissures, roots & soil grain. */
export const GROUND_TEXTURE_RESOLUTION = 1024;

export interface BiomeGroundProfile {
  biome: RaceBiome;
  resolution: number;
  baseSoilHex: string;
  warmMottleRgba: string;
  darkMottleRgba: string;
  shoulderTintRgba: string;
  centerTrackRgba: string;
  gritColors: string[];
  pebbleColors: string[];
  pebbleCount: number;
  fissureCount: number;
  rootCount: number;
  pineNeedleCount: number;
  mossClusterCount: number;
  mossRgbaA: string;
  mossRgbaB: string;
  snowSpeckCount: number;
  bumpScale: number;
  baseRoughness: number;
  stoneRoughnessHex: string;
  soilRoughnessHex: string;
  rockPaletteHex: { base: string; toneOffsetR: number; toneOffsetG: number; toneOffsetB: number };
}

/**
 * Pure biome-adaptive PBR surface specification so every race displays authentic micro-detail:
 * - forest  : dark damp soil, dense fallen pine needles, exposed woody roots, emerald moss
 * - coastal : white/ochre limestone rocky path, pale Provençal dust, Mediterranean garrigue edges
 * - alpine  : rugged steep grey granite scree/talus, deep rock cracks, altitude snow flecks
 * - village : warm sunlit country dirt/gravel singletrack with grassy verges
 */
export function getBiomeGroundProfile(biome: RaceBiome): BiomeGroundProfile {
  if (biome === 'desert') {
    return {
      biome: 'desert',
      resolution: GROUND_TEXTURE_RESOLUTION,
      baseSoilHex: '#d5a464',
      warmMottleRgba: 'rgba(232,182,112,0.40)',
      darkMottleRgba: 'rgba(168,112,56,0.34)',
      shoulderTintRgba: 'rgba(176,138,78,0.36)',
      centerTrackRgba: 'rgba(242,204,142,0.45)',
      gritColors: ['#e8c084', '#c58d4d', '#dfb272', '#a8703b', '#f2d39c'],
      pebbleColors: ['#cfa168', '#b8834d', '#e3bd87', '#9c6c3e', '#d6ae77', '#865b35'],
      pebbleCount: 1380,
      fissureCount: 52,
      rootCount: 0,
      pineNeedleCount: 0,
      mossClusterCount: 28,
      mossRgbaA: 'rgba(142,134,76,0.34)',
      mossRgbaB: 'rgba(164,148,88,0.28)',
      snowSpeckCount: 0,
      bumpScale: 0.29,
      baseRoughness: 0.96,
      stoneRoughnessHex: '#969696',
      soilRoughnessHex: '#f0f0f0',
      rockPaletteHex: { base: '#c98b52', toneOffsetR: 34, toneOffsetG: 14, toneOffsetB: -12 },
    };
  }
  if (biome === 'coastal') {
    return {
      biome: 'coastal',
      resolution: GROUND_TEXTURE_RESOLUTION,
      baseSoilHex: '#c8b28e',
      warmMottleRgba: 'rgba(218,195,152,0.34)',
      darkMottleRgba: 'rgba(150,122,82,0.30)',
      shoulderTintRgba: 'rgba(104,114,72,0.34)',
      centerTrackRgba: 'rgba(232,218,190,0.42)',
      gritColors: ['#e8decb', '#b89b6e', '#d6c6a6', '#9a8058', '#f2ece0'],
      pebbleColors: ['#ebe5da', '#dfd6c5', '#c8bba4', '#f4f0e8', '#b5a48a', '#968772'],
      pebbleCount: 1450,
      fissureCount: 44,
      rootCount: 3,
      pineNeedleCount: 520,
      mossClusterCount: 150,
      mossRgbaA: 'rgba(98,112,68,0.42)',
      mossRgbaB: 'rgba(124,132,84,0.38)',
      snowSpeckCount: 0,
      bumpScale: 0.30,
      baseRoughness: 0.94,
      stoneRoughnessHex: '#929292',
      soilRoughnessHex: '#ebebeb',
      rockPaletteHex: { base: '#d4ccbe', toneOffsetR: 26, toneOffsetG: 20, toneOffsetB: 10 },
    };
  }
  if (biome === 'alpine') {
    return {
      biome: 'alpine',
      resolution: GROUND_TEXTURE_RESOLUTION,
      baseSoilHex: '#7d6a54',
      warmMottleRgba: 'rgba(156,128,96,0.34)',
      darkMottleRgba: 'rgba(72,58,44,0.38)',
      shoulderTintRgba: 'rgba(66,94,46,0.36)',
      centerTrackRgba: 'rgba(166,142,110,0.36)',
      gritColors: ['#57493a', '#9c8b76', '#7a6c5a', '#bab5ac', '#46413b'],
      pebbleColors: ['#96938d', '#b4b0a8', '#686560', '#d0cdc6', '#7e786e', '#524e48'],
      pebbleCount: 1650,
      fissureCount: 58,
      rootCount: 2,
      pineNeedleCount: 180,
      mossClusterCount: 95,
      mossRgbaA: 'rgba(72,94,54,0.36)',
      mossRgbaB: 'rgba(88,108,64,0.30)',
      snowSpeckCount: 380,
      bumpScale: 0.31,
      baseRoughness: 0.92,
      stoneRoughnessHex: '#868686',
      soilRoughnessHex: '#e4e4e4',
      rockPaletteHex: { base: '#76787a', toneOffsetR: 2, toneOffsetG: 2, toneOffsetB: 4 },
    };
  }
  if (biome === 'village') {
    return {
      biome: 'village',
      resolution: GROUND_TEXTURE_RESOLUTION,
      baseSoilHex: '#7d6245',
      warmMottleRgba: 'rgba(154,122,82,0.32)',
      darkMottleRgba: 'rgba(84,62,38,0.30)',
      shoulderTintRgba: 'rgba(66,102,42,0.40)',
      centerTrackRgba: 'rgba(164,132,92,0.36)',
      gritColors: ['#5f472e', '#997a54', '#745b3e', '#b09168', '#4c3824'],
      pebbleColors: ['#9d9486', '#b4aa9a', '#7c7468', '#c8bfb0', '#877d70'],
      pebbleCount: 1050,
      fissureCount: 26,
      rootCount: 5,
      pineNeedleCount: 680,
      mossClusterCount: 220,
      mossRgbaA: 'rgba(62,98,38,0.50)',
      mossRgbaB: 'rgba(84,120,48,0.42)',
      snowSpeckCount: 0,
      bumpScale: 0.25,
      baseRoughness: 0.95,
      stoneRoughnessHex: '#9a9a9a',
      soilRoughnessHex: '#eaeaea',
      rockPaletteHex: { base: '#8c867c', toneOffsetR: 8, toneOffsetG: 4, toneOffsetB: -4 },
    };
  }
  // 'forest' (Sous-bois / Forêt): dark damp soil, dense pine needles, exposed roots & rich moss
  return {
    biome: 'forest',
    resolution: GROUND_TEXTURE_RESOLUTION,
    baseSoilHex: '#4b3520',
    warmMottleRgba: 'rgba(104,72,40,0.32)',
    darkMottleRgba: 'rgba(38,24,12,0.42)',
    shoulderTintRgba: 'rgba(38,68,26,0.44)',
    centerTrackRgba: 'rgba(124,88,52,0.34)',
    gritColors: ['#312011', '#65482c', '#442f1b', '#7a5837', '#26180c'],
    pebbleColors: ['#7b7469', '#948b7e', '#5a544c', '#aba294', '#696055', '#464039'],
    pebbleCount: 1180,
    fissureCount: 38,
    rootCount: 12,
    pineNeedleCount: 3200,
    mossClusterCount: 310,
    mossRgbaA: 'rgba(46,82,28,0.58)',
    mossRgbaB: 'rgba(68,104,38,0.48)',
    snowSpeckCount: 0,
    bumpScale: 0.29,
    baseRoughness: 0.94,
    stoneRoughnessHex: '#6c6c6c',
    soilRoughnessHex: '#dcdcdc',
    rockPaletteHex: { base: '#79756d', toneOffsetR: 4, toneOffsetG: 2, toneOffsetB: -4 },
  };
}

export interface ProceduralTextureSet {
  biome: RaceBiome;
  terrainMaterials: Record<TerrainType, THREE.MeshStandardMaterial>;
  mudMaterial: THREE.MeshStandardMaterial;
  riverMaterial: THREE.MeshStandardMaterial;
  riverTexture: THREE.CanvasTexture;
  trailAlbedo: THREE.CanvasTexture;
  trailBump: THREE.CanvasTexture;
  trailRoughness: THREE.CanvasTexture;
  valleyMaterial: THREE.MeshStandardMaterial;
  snowValleyMaterial: THREE.MeshStandardMaterial;
  barkMaterial: THREE.MeshStandardMaterial;
  woodMaterial: THREE.MeshStandardMaterial;
  chaletWoodMaterial: THREE.MeshStandardMaterial;
  stoneMaterial: THREE.MeshStandardMaterial;
  rockMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function makeSeededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeColorTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function finalizeDataTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function drawNoiseDots(
  ctx: CanvasRenderingContext2D,
  size: number,
  rand: () => number,
  count: number,
  colors: string[],
  minR: number,
  maxR: number,
) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const x = rand() * size;
    const y = rand() * size;
    const r = minR + rand() * (maxR - minR);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Procedural 1024x1024 Canvas 2D generator producing seamless biome-adaptive trail PBR maps:
 * - albedo (SRGBColorSpace)
 * - bumpMap (NoColorSpace, pronounced micro-relief for pebbles, cracks, roots, needles)
 * - roughnessMap (NoColorSpace, strong contrast between damp/polished stones vs matte dust/moss)
 */
export function generateTrailGroundTextures(
  maxAniso: number,
  biome: RaceBiome = 'forest',
): {
  albedoCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const profile = getBiomeGroundProfile(biome);
  const S = profile.resolution; // 1024x1024
  const biomeSeed =
    biome === 'coastal' ? 202591 : biome === 'alpine' ? 202577 : biome === 'village' ? 202533 : 202501;
  const r = makeSeededRand(biomeSeed);

  const [albedoCanvas, col] = createCanvas(S);
  const [bumpCanvas, bum] = createCanvas(S);
  const [roughnessCanvas, rgh] = createCanvas(S);

  // 1. Base soil tone, neutral bump midpoint, matte base roughness
  col.fillStyle = profile.baseSoilHex;
  col.fillRect(0, 0, S, S);
  bum.fillStyle = '#7c7c7c';
  bum.fillRect(0, 0, S, S);
  rgh.fillStyle = profile.soilRoughnessHex;
  rgh.fillRect(0, 0, S, S);

  // 2. Organic multi-scale soil blotches (damp pockets have lower roughness so grazing light glints subtly)
  for (let i = 0; i < 110; i++) {
    const cx = r() * S;
    const cy = r() * S;
    const rad = 42 + r() * 128;
    const warm = r() < 0.52;
    const g = col.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
    g.addColorStop(0, warm ? profile.warmMottleRgba : profile.darkMottleRgba);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    col.fillStyle = g;
    col.beginPath();
    col.arc(cx, cy, rad, 0, Math.PI * 2);
    col.fill();

    const bg = bum.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
    bg.addColorStop(0, warm ? 'rgba(162,162,162,0.24)' : 'rgba(84,84,84,0.28)');
    bg.addColorStop(1, 'rgba(124,124,124,0)');
    bum.fillStyle = bg;
    bum.beginPath();
    bum.arc(cx, cy, rad, 0, Math.PI * 2);
    bum.fill();

    if (!warm && biome === 'forest') {
      // Damp humus patch -> noticeably lower roughness for subtle wet soil sheen
      const rg = rgh.createRadialGradient(cx, cy, rad * 0.12, cx, cy, rad);
      rg.addColorStop(0, 'rgba(115,115,115,0.58)');
      rg.addColorStop(1, 'rgba(220,220,220,0)');
      rgh.fillStyle = rg;
      rgh.beginPath();
      rgh.arc(cx, cy, rad, 0, Math.PI * 2);
      rgh.fill();
    }
  }

  // 3. Beaten singletrack wear corridor vs. mossy/garrigue trail verges
  const centerTrack = col.createLinearGradient(0, 0, S, 0);
  centerTrack.addColorStop(0, profile.shoulderTintRgba);
  centerTrack.addColorStop(0.16, 'rgba(0,0,0,0)');
  centerTrack.addColorStop(0.32, profile.centerTrackRgba);
  centerTrack.addColorStop(0.5, profile.centerTrackRgba);
  centerTrack.addColorStop(0.68, profile.centerTrackRgba);
  centerTrack.addColorStop(0.84, 'rgba(0,0,0,0)');
  centerTrack.addColorStop(1, profile.shoulderTintRgba);
  col.fillStyle = centerTrack;
  col.fillRect(0, 0, S, S);

  // 4. High-frequency soil grit across all 1024x1024 pixels (albedo + bump + micro-roughness)
  drawNoiseDots(col, S, r, 11500, profile.gritColors, 0.9, 3.2);
  drawNoiseDots(bum, S, r, 10500, ['#3d3d3d', '#b4b4b4', '#606060', '#d0d0d0'], 0.9, 3.0);
  drawNoiseDots(rgh, S, r, 6000, ['#b8b8b8', '#f2f2f2', '#9e9e9e', '#e4e4e4'], 1.1, 3.4);

  // 5. Sharp soil cracks / erosion fissures (dark deep grooves in bump + dark crevice shadow in albedo)
  col.lineCap = 'round';
  bum.lineCap = 'round';
  for (let f = 0; f < profile.fissureCount; f++) {
    let fx = r() * S;
    let fy = r() * S;
    const steps = 4 + Math.floor(r() * 5);
    const baseAng = (r() - 0.5) * Math.PI;
    const w = 1.4 + r() * 2.4;

    col.strokeStyle = biome === 'coastal' ? 'rgba(92,72,44,0.48)' : 'rgba(18,12,8,0.52)';
    col.lineWidth = w;
    bum.strokeStyle = '#1d1d1d';
    bum.lineWidth = w + 1.4;
    rgh.strokeStyle = '#ffffff';
    rgh.lineWidth = w + 1.0;

    col.beginPath();
    bum.beginPath();
    rgh.beginPath();
    col.moveTo(fx, fy);
    bum.moveTo(fx, fy);
    rgh.moveTo(fx, fy);
    for (let st = 0; st < steps; st++) {
      const ang = baseAng + (r() - 0.5) * 0.95;
      const segLen = 14 + r() * 26;
      fx += Math.cos(ang) * segLen;
      fy += Math.sin(ang) * segLen;
      col.lineTo(fx, fy);
      bum.lineTo(fx, fy);
      rgh.lineTo(fx, fy);
    }
    col.stroke();
    bum.stroke();
    rgh.stroke();
  }

  // 6. Angular & rounded trail pebbles/limestone cobbles/scree chips with crisp bump + glossy/worn roughness
  for (let i = 0; i < profile.pebbleCount; i++) {
    const px = r() * S;
    const py = r() * S;
    const isLargeSlab = (biome === 'coastal' || biome === 'alpine') && r() < 0.12;
    const rx = isLargeSlab ? 9 + r() * 18 : 2.2 + r() * 7.8;
    const ry = isLargeSlab ? 7 + r() * 13 : 1.8 + r() * 6.0;
    const rot = r() * Math.PI;
    const sides = biome === 'alpine' || biome === 'coastal' ? 5 + Math.floor(r() * 3) : 0;

    const traceStone = (ctx: CanvasRenderingContext2D, ox: number, oy: number, sc: number) => {
      ctx.beginPath();
      if (sides > 0) {
        for (let v = 0; v < sides; v++) {
          const a = rot + (v / sides) * Math.PI * 2;
          const jitter = 0.78 + (((i * 17 + v * 31) % 10) / 10) * 0.36;
          const vx = px + ox + Math.cos(a) * rx * sc * jitter;
          const vy = py + oy + Math.sin(a) * ry * sc * jitter;
          if (v === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      } else {
        ctx.ellipse(px + ox, py + oy, rx * sc, ry * sc, rot, 0, Math.PI * 2);
      }
    };

    // Ambient occlusion recess shadow around stone base
    col.fillStyle = biome === 'coastal' ? 'rgba(84,66,42,0.38)' : 'rgba(18,12,7,0.48)';
    traceStone(col, 1.5, 1.7, 1.08);
    col.fill();

    // Stone body
    col.fillStyle = profile.pebbleColors[Math.floor(r() * profile.pebbleColors.length)];
    traceStone(col, 0, 0, 1.0);
    col.fill();

    // Sun-kissed micro facet highlight
    col.fillStyle = biome === 'coastal' ? 'rgba(255,252,244,0.36)' : 'rgba(238,232,220,0.24)';
    traceStone(col, -rx * 0.18, -ry * 0.18, 0.48);
    col.fill();

    // High-contrast raised bump so raking light catches every stone edge!
    bum.fillStyle = isLargeSlab ? '#f8f8f8' : r() < 0.5 ? '#dedede' : '#f2f2f2';
    traceStone(bum, 0, 0, 1.0);
    bum.fill();
    bum.strokeStyle = '#303030';
    bum.lineWidth = isLargeSlab ? 2.2 : 1.1;
    bum.stroke();

    // Stones catch specular sunlight more than surrounding loose dirt
    rgh.fillStyle = profile.stoneRoughnessHex;
    traceStone(rgh, 0, 0, 0.96);
    rgh.fill();
  }

  // 7. Moss / garrigue scrub clusters concentrated along left & right borders
  for (let i = 0; i < profile.mossClusterCount; i++) {
    const side = r() < 0.5 ? 0 : 1;
    const mx = side === 0 ? r() * 195 : S - r() * 195;
    const my = r() * S;
    const mr = 7 + r() * 26;
    col.fillStyle = r() < 0.5 ? profile.mossRgbaA : profile.mossRgbaB;
    col.beginPath();
    col.arc(mx, my, mr, 0, Math.PI * 2);
    col.fill();
    bum.fillStyle = 'rgba(176,176,176,0.38)';
    bum.beginPath();
    bum.arc(mx, my, mr * 0.85, 0, Math.PI * 2);
    bum.fill();
    rgh.fillStyle = 'rgba(248,248,248,0.65)';
    rgh.beginPath();
    rgh.arc(mx, my, mr * 0.9, 0, Math.PI * 2);
    rgh.fill();
  }

  // 8. Winding exposed tree roots emerging from edges (especially prominent in forest sous-bois)
  for (let k = 0; k < profile.rootCount; k++) {
    const fromLeft = k % 2 === 0;
    const ry = ((k + 0.5) / Math.max(1, profile.rootCount)) * S + (r() - 0.5) * 65;
    const startX = fromLeft ? -14 : S + 14;
    const reach = (biome === 'forest' ? 185 : 130) + r() * 210;
    const endX = fromLeft ? reach : S - reach;
    const endY = ry + (r() - 0.5) * 140;
    const ctrlX = (startX + endX) * 0.5 + (r() - 0.5) * 75;
    const ctrlY = (ry + endY) * 0.5 + (r() - 0.5) * 75;
    const thick = 4.6 + r() * 5.2;

    // Root ground shadow
    col.strokeStyle = 'rgba(20,11,5,0.58)';
    col.lineWidth = thick + 3.2;
    col.beginPath();
    col.moveTo(startX, ry + 2.2);
    col.quadraticCurveTo(ctrlX, ctrlY + 2.2, endX, endY + 2.2);
    col.stroke();

    // Main woody bark root body
    col.strokeStyle = '#53351d';
    col.lineWidth = thick;
    col.beginPath();
    col.moveTo(startX, ry);
    col.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    col.stroke();

    // Worn lighter top ridge where trail shoes scuff the root
    col.strokeStyle = '#8b633f';
    col.lineWidth = thick * 0.38;
    col.beginPath();
    col.moveTo(startX, ry - 0.8);
    col.quadraticCurveTo(ctrlX, ctrlY - 0.8, endX, endY - 0.8);
    col.stroke();

    // Strong raised bump + polished worn-wood roughness on top of root
    bum.strokeStyle = '#f0f0f0';
    bum.lineWidth = thick + 1.8;
    bum.beginPath();
    bum.moveTo(startX, ry);
    bum.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    bum.stroke();

    rgh.strokeStyle = '#909090';
    rgh.lineWidth = thick * 0.85;
    rgh.beginPath();
    rgh.moveTo(startX, ry);
    rgh.quadraticCurveTo(ctrlX, ctrlY, endX, endY);
    rgh.stroke();
  }

  // 9. Fallen pine needles (dense copper/russet blanket in forest, sparse Aleppo pine needles in coastal)
  const needleCols =
    biome === 'coastal'
      ? ['#c49d5e', '#a88248', '#d4b274', '#8e6d3e']
      : ['#b87c42', '#945d2c', '#cc9052', '#754922', '#a87440', '#d8a164'];
  for (let i = 0; i < profile.pineNeedleCount; i++) {
    const nx = r() * S;
    const ny = r() * S;
    const ang = r() * Math.PI * 2;
    const len = 8 + r() * 19;
    const ex = nx + Math.cos(ang) * len;
    const ey = ny + Math.sin(ang) * len;

    col.strokeStyle = needleCols[Math.floor(r() * needleCols.length)];
    col.lineWidth = 1.4 + r() * 1.1;
    col.beginPath();
    col.moveTo(nx, ny);
    col.lineTo(ex, ey);
    col.stroke();

    bum.strokeStyle = 'rgba(225,225,225,0.52)';
    bum.lineWidth = 1.5;
    bum.beginPath();
    bum.moveTo(nx, ny);
    bum.lineTo(ex, ey);
    bum.stroke();
  }

  // 10. High-altitude frost/névé snow flecks in alpine scree pockets
  if (profile.snowSpeckCount > 0) {
    for (let i = 0; i < profile.snowSpeckCount; i++) {
      const side = r() < 0.5 ? 0 : 1;
      const sx = side === 0 ? r() * 230 : S - r() * 230;
      const sy = r() * S;
      const sr = 2.5 + r() * 10;
      col.fillStyle = 'rgba(235,244,252,0.58)';
      col.beginPath();
      col.arc(sx, sy, sr, 0, Math.PI * 2);
      col.fill();
      rgh.fillStyle = 'rgba(138,138,138,0.65)';
      rgh.beginPath();
      rgh.arc(sx, sy, sr, 0, Math.PI * 2);
      rgh.fill();
    }
  }

  const albedo = finalizeColorTex(albedoCanvas, 1, 10, maxAniso);
  const bump = finalizeDataTex(bumpCanvas, 1, 10, maxAniso);
  const roughness = finalizeDataTex(roughnessCanvas, 1, 10, maxAniso);
  return { albedoCanvas, bumpCanvas, roughnessCanvas, albedo, bump, roughness };
}

export function createProceduralTextureSet(
  renderer: THREE.WebGLRenderer,
  biome: RaceBiome = 'forest',
): ProceduralTextureSet {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const profile = getBiomeGroundProfile(biome);
  const disposables: (THREE.Texture | THREE.Material)[] = [];

  const registerTex = (t: THREE.CanvasTexture) => {
    disposables.push(t);
    return t;
  };
  const registerMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // --- 1. ROUTE (1024x1024 weathered mountain/coastal asphalt + gravel shoulders + roughnessMap) ---
  const [rtColC, rtCol] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [rtBumC, rtBum] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [rtRghC, rtRgh] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  {
    const S = GROUND_TEXTURE_RESOLUTION;
    const r = makeSeededRand(biome === 'coastal' ? 109 : 101);
    rtCol.fillStyle = biome === 'coastal' ? '#51565b' : '#393f46';
    rtCol.fillRect(0, 0, S, S);
    rtBum.fillStyle = '#808080';
    rtBum.fillRect(0, 0, S, S);
    rtRgh.fillStyle = '#dadada';
    rtRgh.fillRect(0, 0, S, S);

    // Subtle tire wear ruts (smoother polished aggregate -> lower roughness)
    rtCol.fillStyle = 'rgba(20,24,28,0.26)';
    rtCol.fillRect(S * 0.16, 0, S * 0.18, S);
    rtCol.fillRect(S * 0.66, 0, S * 0.18, S);
    rtRgh.fillStyle = '#a4a4a4';
    rtRgh.fillRect(S * 0.16, 0, S * 0.18, S);
    rtRgh.fillRect(S * 0.66, 0, S * 0.18, S);

    drawNoiseDots(
      rtCol,
      S,
      r,
      11000,
      biome === 'coastal'
        ? ['#3f4449', '#64696e', '#7c8080', '#2e3236']
        : ['#282d33', '#495159', '#5e656d', '#1f2429'],
      1.0,
      3.5,
    );
    drawNoiseDots(rtBum, S, r, 9200, ['#464646', '#bcbcbc', '#6d6d6d', '#d4d4d4'], 0.9, 3.0);
    drawNoiseDots(rtRgh, S, r, 4800, ['#989898', '#ececec', '#c2c2c2'], 1.0, 3.2);

    // Realistic weathered hairline tar & frost cracks across the macadam
    rtCol.strokeStyle = 'rgba(18,20,23,0.58)';
    rtBum.strokeStyle = '#1c1c1c';
    for (let c = 0; c < 24; c++) {
      let cx = r() * S;
      let cy = r() * S;
      rtCol.lineWidth = 1.8 + r() * 1.1;
      rtBum.lineWidth = 2.8;
      rtCol.beginPath();
      rtBum.beginPath();
      rtCol.moveTo(cx, cy);
      rtBum.moveTo(cx, cy);
      for (let k = 0; k < 5; k++) {
        cx += (r() - 0.5) * 74;
        cy += 24 + r() * 50;
        rtCol.lineTo(cx, cy);
        rtBum.lineTo(cx, cy);
      }
      rtCol.stroke();
      rtBum.stroke();
    }

    // Subtle aggregate grit speckles (discreet dashed road centerline is rendered once in world-space road shader!)
    drawNoiseDots(rtCol, S, r, 1400, ['#7f858b', '#939799', '#25292e'], 0.8, 2.0);
  }
  const routeMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rtColC, 1, 20, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(rtBumC, 1, 20, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(rtRghC, 1, 20, maxAniso)),
      bumpScale: 0.08,
      roughness: 0.90,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 2. FORÊT / PRIMARY BIOME TRAIL (1024x1024 biome-adaptive albedo + bumpMap + roughnessMap) ---
  const trailGround = generateTrailGroundTextures(maxAniso, biome);
  registerTex(trailGround.albedo);
  registerTex(trailGround.bump);
  registerTex(trailGround.roughness);
  const forestMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: trailGround.albedo,
      bumpMap: trailGround.bump,
      roughnessMap: trailGround.roughness,
      bumpScale: profile.bumpScale,
      roughness: profile.baseRoughness,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  // --- 3. ROCHE (1024x1024 biome-adaptive fractured granite OR white/ochre Calanques limestone) ---
  const [rcColC, rcCol] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [rcBumC, rcBum] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [rcRghC, rcRgh] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  {
    const S = GROUND_TEXTURE_RESOLUTION;
    const r = makeSeededRand(biome === 'coastal' ? 319 : 303);
    const rp = profile.rockPaletteHex;
    rcCol.fillStyle = rp.base;
    rcCol.fillRect(0, 0, S, S);
    rcBum.fillStyle = '#5c5c5c';
    rcBum.fillRect(0, 0, S, S);
    rcRgh.fillStyle = '#e6e6e6';
    rcRgh.fillRect(0, 0, S, S);

    // Fractured rock slabs & embedded cobbles
    const slabCount = biome === 'coastal' ? 340 : 280;
    for (let i = 0; i < slabCount; i++) {
      const cx = r() * S;
      const cy = r() * S;
      const rw = 18 + r() * 58;
      const rh = 14 + r() * 44;
      const baseLum = biome === 'coastal' ? 168 + Math.floor(r() * 62) : 88 + Math.floor(r() * 88);
      const cr = Math.min(255, Math.max(0, baseLum + rp.toneOffsetR));
      const cg = Math.min(255, Math.max(0, baseLum + rp.toneOffsetG));
      const cb = Math.min(255, Math.max(0, baseLum + rp.toneOffsetB));
      const bumpVal = 128 + Math.floor(r() * 116);
      const roughVal = 104 + Math.floor(r() * 80);

      rcCol.fillStyle = `rgb(${cr},${cg},${cb})`;
      rcBum.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
      rcRgh.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;

      rcCol.beginPath();
      rcBum.beginPath();
      rcRgh.beginPath();
      const verts = 5 + Math.floor(r() * 3);
      for (let v = 0; v < verts; v++) {
        const a = (v / verts) * Math.PI * 2 + (r() - 0.5) * 0.42;
        const rr = 0.7 + r() * 0.38;
        const vx = cx + Math.cos(a) * rw * rr;
        const vy = cy + Math.sin(a) * rh * rr;
        if (v === 0) {
          rcCol.moveTo(vx, vy);
          rcBum.moveTo(vx, vy);
          rcRgh.moveTo(vx, vy);
        } else {
          rcCol.lineTo(vx, vy);
          rcBum.lineTo(vx, vy);
          rcRgh.lineTo(vx, vy);
        }
      }
      rcCol.closePath();
      rcCol.fill();
      rcCol.strokeStyle = biome === 'coastal' ? 'rgba(128,104,70,0.52)' : 'rgba(34,32,28,0.62)';
      rcCol.lineWidth = 2.6;
      rcCol.stroke();

      rcBum.closePath();
      rcBum.fill();
      rcBum.strokeStyle = '#181818';
      rcBum.lineWidth = 3.2;
      rcBum.stroke();

      rcRgh.closePath();
      rcRgh.fill();
    }

    // Fine scree grit & dusty crevices between slabs
    drawNoiseDots(
      rcCol,
      S,
      r,
      7800,
      biome === 'coastal'
        ? ['#f5f0e6', '#cbb68e', '#dfd5c2', '#a88c60']
        : ['#d8d2c8', '#484540', '#a8a298', '#68645e'],
      1.0,
      3.4,
    );
    drawNoiseDots(rcBum, S, r, 6200, ['#383838', '#dcdcdc', '#727272'], 0.9, 3.0);
  }
  const rockLaneMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rcColC, 1, 18, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(rcBumC, 1, 18, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(rcRghC, 1, 18, maxAniso)),
      bumpScale: 0.30,
      roughness: 0.91,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 4. NEIGE (512x512 wind-rippled alpine snowpack + crystalline specular roughnessMap) ---
  const [snColC, snCol] = createCanvas(512);
  const [snBumC, snBum] = createCanvas(512);
  const [snRghC, snRgh] = createCanvas(512);
  {
    const S = 512;
    const r = makeSeededRand(404);
    snCol.fillStyle = '#ebf3f9';
    snCol.fillRect(0, 0, S, S);
    snBum.fillStyle = '#909090';
    snBum.fillRect(0, 0, S, S);
    snRgh.fillStyle = '#b4b4b4';
    snRgh.fillRect(0, 0, S, S);

    const trackG = snCol.createLinearGradient(144, 0, 368, 0);
    trackG.addColorStop(0, 'rgba(160,194,222,0)');
    trackG.addColorStop(0.25, 'rgba(148,186,218,0.52)');
    trackG.addColorStop(0.5, 'rgba(205,224,238,0.18)');
    trackG.addColorStop(0.75, 'rgba(148,186,218,0.52)');
    trackG.addColorStop(1, 'rgba(160,194,222,0)');
    snCol.fillStyle = trackG;
    snCol.fillRect(144, 0, 224, S);

    // Wind-carved sastrugi ripples
    for (let y = 0; y < S; y += 22) {
      const cx = 256 + (r() - 0.5) * 160;
      const rw = 100 + r() * 68;
      snCol.fillStyle = 'rgba(180,208,232,0.26)';
      snCol.beginPath();
      snCol.ellipse(cx, y, rw, 8, 0, 0, Math.PI * 2);
      snCol.fill();
      snBum.fillStyle = 'rgba(56,56,56,0.42)';
      snBum.beginPath();
      snBum.ellipse(cx, y, rw, 8, 0, 0, Math.PI * 2);
      snBum.fill();
    }
    drawNoiseDots(snCol, S, r, 3200, ['#ffffff', '#dce9f4', '#f7fbff'], 0.9, 2.6);
    drawNoiseDots(snRgh, S, r, 2400, ['#484848', '#d2d2d2', '#707070'], 0.8, 2.2);
  }
  const snowMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(snColC, 1, 18, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(snBumC, 1, 18, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(snRghC, 1, 18, maxAniso)),
      bumpScale: 0.16,
      roughness: 0.64,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 5. MONTÉE (1024x1024 rugged uphill trail soil/scree + timber water-bars + gravel bump/roughness) ---
  const [moColC, moCol] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [moBumC, moBum] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [moRghC, moRgh] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  {
    const S = GROUND_TEXTURE_RESOLUTION;
    const r = makeSeededRand(biome === 'coastal' ? 519 : 505);
    moCol.fillStyle =
      biome === 'coastal' ? '#c6a574' : biome === 'alpine' ? '#7b6856' : '#8b5734';
    moCol.fillRect(0, 0, S, S);
    moBum.fillStyle = '#7e7e7e';
    moBum.fillRect(0, 0, S, S);
    moRgh.fillStyle = '#e6e6e6';
    moRgh.fillRect(0, 0, S, S);

    drawNoiseDots(
      moCol,
      S,
      r,
      9600,
      biome === 'coastal'
        ? ['#e6d6b8', '#a88452', '#d2b788', '#8f6e40', '#f0e8d8']
        : ['#693f22', '#a87046', '#5a351c', '#bc8458', '#7d7468'],
      1.1,
      4.2,
    );
    drawNoiseDots(moBum, S, r, 8600, ['#404040', '#c8c8c8', '#6a6a6a', '#e2e2e2'], 1.1, 4.0);
    drawNoiseDots(moRgh, S, r, 5200, ['#8e8e8e', '#efefef', '#b0b0b0'], 1.2, 3.8);

    // Embedded grip stones on steep climbs
    for (let i = 0; i < 620; i++) {
      const px = r() * S;
      const py = r() * S;
      const rx = 3 + r() * 9;
      const ry = 2.4 + r() * 7;
      moCol.fillStyle = biome === 'coastal' ? '#ece5d6' : '#8a8278';
      moCol.beginPath();
      moCol.ellipse(px, py, rx, ry, r() * Math.PI, 0, Math.PI * 2);
      moCol.fill();
      moBum.fillStyle = '#f0f0f0';
      moBum.beginPath();
      moBum.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      moBum.fill();
      moRgh.fillStyle = '#828282';
      moRgh.beginPath();
      moRgh.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      moRgh.fill();
    }

    // Organic staggered natural stone/timber erosion stepping ledges (no harsh straight stripes)
    for (const yy of [S * 0.28, S * 0.76]) {
      for (let st = 0; st < 7; st++) {
        const sx = S * (0.08 + st * 0.13) + (r() - 0.5) * 26;
        const sy = yy + (r() - 0.5) * 22;
        const sw = 38 + r() * 34;
        const sh = 14 + r() * 12;
        const rot = (r() - 0.5) * 0.22;
        moCol.fillStyle = biome === 'coastal' ? '#c9bfa8' : '#5e4430';
        moCol.beginPath();
        moCol.ellipse(sx, sy, sw, sh, rot, 0, Math.PI * 2);
        moCol.fill();
        moCol.fillStyle = biome === 'coastal' ? '#e5ddd0' : '#7a5a40';
        moCol.beginPath();
        moCol.ellipse(sx - 2, sy - 3, sw * 0.78, sh * 0.52, rot, 0, Math.PI * 2);
        moCol.fill();
        moBum.fillStyle = '#efefef';
        moBum.beginPath();
        moBum.ellipse(sx, sy, sw, sh, rot, 0, Math.PI * 2);
        moBum.fill();
        moRgh.fillStyle = '#9c9c9c';
        moRgh.beginPath();
        moRgh.ellipse(sx, sy, sw, sh, rot, 0, Math.PI * 2);
        moRgh.fill();
      }
    }
  }
  const climbMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(moColC, 1, 16, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(moBumC, 1, 16, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(moRghC, 1, 16, maxAniso)),
      bumpScale: 0.28,
      roughness: 0.94,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  // --- 6. DESCENTE (1024x1024 eroded scree gravel + runoff gullies + rough pebble relief) ---
  const [deColC, deCol] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [deBumC, deBum] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [deRghC, deRgh] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  {
    const S = GROUND_TEXTURE_RESOLUTION;
    const r = makeSeededRand(biome === 'coastal' ? 619 : 606);
    deCol.fillStyle = biome === 'coastal' ? '#baa685' : '#586972';
    deCol.fillRect(0, 0, S, S);
    deBum.fillStyle = '#7e7e7e';
    deBum.fillRect(0, 0, S, S);
    deRgh.fillStyle = '#e2e2e2';
    deRgh.fillRect(0, 0, S, S);

    // Longitudinal rainwater runoff gullies
    deCol.fillStyle = biome === 'coastal' ? 'rgba(132,108,74,0.34)' : 'rgba(28,40,46,0.34)';
    deCol.fillRect(S * 0.16, 0, S * 0.08, S);
    deCol.fillRect(S * 0.75, 0, S * 0.09, S);
    deBum.fillStyle = '#363636';
    deBum.fillRect(S * 0.16, 0, S * 0.08, S);
    deBum.fillRect(S * 0.75, 0, S * 0.09, S);

    drawNoiseDots(
      deCol,
      S,
      r,
      9800,
      biome === 'desert'
        ? ['#e6ba78', '#b87c42', '#d4a05e', '#945f32', '#f2cf96']
        : biome === 'coastal'
          ? ['#e6dcc8', '#a08762', '#cbb792', '#826b4c', '#f2ece0']
          : ['#3b4d56', '#768f9c', '#98aeb8', '#2d3d45', '#7e7a72'],
      1.0,
      4.0,
    );
    drawNoiseDots(deBum, S, r, 8600, ['#3e3e3e', '#d6d6d6', '#666666'], 1.0, 3.8);
    drawNoiseDots(deRgh, S, r, 5200, ['#848484', '#eeeeee', '#b2b2b2'], 1.0, 3.6);
  }
  const descentMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(deColC, 1, 16, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(deBumC, 1, 16, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(deRghC, 1, 16, maxAniso)),
      bumpScale: 0.27,
      roughness: 0.91,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 7. PLAINE (1024x1024 sunlit meadow or golden Saharan desert reg singletrack + bump/roughness) ---
  const [plColC, plCol] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [plBumC, plBum] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [plRghC, plRgh] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  {
    const S = GROUND_TEXTURE_RESOLUTION;
    const r = makeSeededRand(biome === 'desert' ? 727 : 707);
    plCol.fillStyle = biome === 'desert' ? '#d49f5c' : biome === 'coastal' ? '#7b8749' : '#587b35';
    plCol.fillRect(0, 0, S, S);
    plBum.fillStyle = '#808080';
    plBum.fillRect(0, 0, S, S);
    plRgh.fillStyle = '#ededed';
    plRgh.fillRect(0, 0, S, S);

    const pathG = plCol.createLinearGradient(S * 0.22, 0, S * 0.78, 0);
    if (biome === 'desert') {
      pathG.addColorStop(0, 'rgba(228,184,116,0)');
      pathG.addColorStop(0.26, 'rgba(234,192,126,0.9)');
      pathG.addColorStop(0.74, 'rgba(234,192,126,0.9)');
      pathG.addColorStop(1, 'rgba(228,184,116,0)');
    } else {
      pathG.addColorStop(0, 'rgba(154,126,82,0)');
      pathG.addColorStop(0.26, 'rgba(154,126,82,0.88)');
      pathG.addColorStop(0.74, 'rgba(154,126,82,0.88)');
      pathG.addColorStop(1, 'rgba(154,126,82,0)');
    }
    plCol.fillStyle = pathG;
    plCol.fillRect(S * 0.22, 0, S * 0.56, S);

    drawNoiseDots(
      plCol,
      S,
      r,
      8400,
      biome === 'desert'
        ? ['#ba8346', '#e0b372', '#f0cf98', '#9f6c39', '#cca064']
        : ['#436226', '#729747', '#89ad59', '#8c7448', '#b09464'],
      1.1,
      4.0,
    );
    drawNoiseDots(plBum, S, r, 7200, ['#484848', '#cccccc', '#747474'], 1.0, 3.8);
    drawNoiseDots(plRgh, S, r, 4600, ['#a2a2a2', '#f4f4f4', '#cbcbcb'], 1.1, 3.6);

    // Meadow wildflowers along grass shoulders (omitted in arid Saharan desert)
    if (biome !== 'desert') {
      for (let i = 0; i < 120; i++) {
        const dx = r() < 0.5 ? r() * (S * 0.24) : S * 0.76 + r() * (S * 0.24);
        const dy = r() * S;
        plCol.fillStyle = r() < 0.55 ? '#fef08a' : '#ffffff';
        plCol.beginPath();
        plCol.arc(dx, dy, 3.2 + r() * 2.0, 0, Math.PI * 2);
        plCol.fill();
      }
    }
  }
  const plainMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(plColC, 1, 16, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(plBumC, 1, 16, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(plRghC, 1, 16, maxAniso)),
      bumpScale: 0.22,
      roughness: 0.94,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  // --- 8. WET MUD (512x512 organic alpha-feathered dark espresso mud puddle) ---
  const [muColC, muCol] = createCanvas(512);
  {
    const S = 512;
    const r = makeSeededRand(808);
    muCol.clearRect(0, 0, S, S);
    const lobes = [
      { x: 256, y: 256, rx: 180, ry: 136 },
      { x: 168, y: 224, rx: 112, ry: 84 },
      { x: 340, y: 280, rx: 116, ry: 88 },
      { x: 232, y: 324, rx: 108, ry: 72 },
      { x: 288, y: 184, rx: 96, ry: 68 },
    ];
    for (const lb of lobes) {
      const grad = muCol.createRadialGradient(lb.x, lb.y, lb.ry * 0.15, lb.x, lb.y, Math.max(lb.rx, lb.ry));
      grad.addColorStop(0, 'rgba(38,22,10,0.96)');
      grad.addColorStop(0.68, 'rgba(62,38,20,0.88)');
      grad.addColorStop(0.88, 'rgba(84,54,30,0.44)');
      grad.addColorStop(1, 'rgba(84,54,30,0)');
      muCol.fillStyle = grad;
      muCol.beginPath();
      muCol.ellipse(lb.x, lb.y, lb.rx, lb.ry, 0, 0, Math.PI * 2);
      muCol.fill();
    }
    for (let i = 0; i < 680; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * 156;
      const x = 256 + Math.cos(ang) * rad * 1.1;
      const y = 256 + Math.sin(ang) * rad * 0.85;
      muCol.fillStyle = r() < 0.5 ? 'rgba(24,12,5,0.58)' : 'rgba(94,62,36,0.44)';
      muCol.beginPath();
      muCol.arc(x, y, 2.2 + r() * 5.8, 0, Math.PI * 2);
      muCol.fill();
    }
  }
  const mudMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(muColC, 1, 1, maxAniso)),
      transparent: true,
      depthWrite: false,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  // --- 9. ANIMATED FLOWING ALPINE RIVER ---
  const [wvColC, wvCol] = createCanvas(256);
  {
    const r = makeSeededRand(909);
    const wg = wvCol.createLinearGradient(0, 0, 256, 0);
    wg.addColorStop(0, '#236482');
    wg.addColorStop(0.5, '#3b9dbf');
    wg.addColorStop(1, '#1e5874');
    wvCol.fillStyle = wg;
    wvCol.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 110; i++) {
      const y = r() * 256;
      const x = r() * 256;
      wvCol.fillStyle = r() < 0.45 ? 'rgba(225,248,255,0.48)' : 'rgba(20,70,94,0.40)';
      wvCol.beginPath();
      wvCol.ellipse(x, y, 16 + r() * 34, 2.5 + r() * 3, 0, 0, Math.PI * 2);
      wvCol.fill();
    }
  }
  const riverTexture = registerTex(finalizeColorTex(wvColC, 2, 1, maxAniso));
  const riverMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: riverTexture,
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.18,
      envMapIntensity: 1.0,
      transparent: true,
      opacity: 0.88,
    }),
  );

  // --- 10. VALLEY GRASS / MOSS / SCREE / LIMESTONE (1024x1024 albedo + bump + roughness driven by slope vertexColors) ---
  const [vgColC, vgCol] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [vgBumC, vgBum] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [vgRghC, vgRgh] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  {
    const S = GROUND_TEXTURE_RESOLUTION;
    const r = makeSeededRand(1010);
    vgCol.fillStyle = '#c8c8c0';
    vgCol.fillRect(0, 0, S, S);
    vgBum.fillStyle = '#808080';
    vgBum.fillRect(0, 0, S, S);
    vgRgh.fillStyle = '#e8e8e8';
    vgRgh.fillRect(0, 0, S, S);
    drawNoiseDots(vgCol, S, r, 10500, ['#9c9c92', '#e0e0d6', '#86867c', '#f0f0e8', '#b2b2a8'], 1.6, 6.4);
    drawNoiseDots(vgBum, S, r, 9200, ['#484848', '#c8c8c8', '#707070', '#e0e0e0'], 1.4, 5.6);
    drawNoiseDots(vgRgh, S, r, 5000, ['#b6b6b6', '#f4f4f4', '#d2d2d2'], 1.6, 5.2);
    for (let i = 0; i < 1400; i++) {
      const x = r() * S;
      const y = r() * S;
      const ang = r() * Math.PI * 2;
      const len = 7 + r() * 14;
      vgCol.strokeStyle = r() < 0.5 ? 'rgba(84,84,76,0.40)' : 'rgba(234,234,224,0.34)';
      vgCol.lineWidth = 1.6;
      vgCol.beginPath();
      vgCol.moveTo(x, y);
      vgCol.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      vgCol.stroke();
    }
  }
  const valleyMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(vgColC, 6, 18, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(vgBumC, 6, 18, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(vgRghC, 6, 18, maxAniso)),
      bumpScale: 0.28,
      roughness: 0.96,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  const [svColC, svCol] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [svBumC, svBum] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  const [svRghC, svRgh] = createCanvas(GROUND_TEXTURE_RESOLUTION);
  {
    const S = GROUND_TEXTURE_RESOLUTION;
    const r = makeSeededRand(1111);
    svCol.fillStyle = '#d4d8dc';
    svCol.fillRect(0, 0, S, S);
    svBum.fillStyle = '#808080';
    svBum.fillRect(0, 0, S, S);
    svRgh.fillStyle = '#d8d8d8';
    svRgh.fillRect(0, 0, S, S);
    drawNoiseDots(svCol, S, r, 9600, ['#f2f5f7', '#a6aeb4', '#868d94', '#e4eaef'], 1.6, 6.2);
    drawNoiseDots(svBum, S, r, 8600, ['#484848', '#d4d4d4', '#727272'], 1.4, 5.4);
    drawNoiseDots(svRgh, S, r, 4800, ['#989898', '#ececec', '#c2c2c2'], 1.5, 5.0);
  }
  const snowValleyMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(svColC, 5, 16, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(svBumC, 5, 16, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(svRghC, 5, 16, maxAniso)),
      bumpScale: 0.28,
      roughness: 0.88,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 11. DEEP FISSURED BARK (512x512 albedo + bumpMap + roughnessMap) ---
  const [bkC, bk] = createCanvas(512);
  const [bkBC, bkB] = createCanvas(512);
  {
    const r = makeSeededRand(biome === 'coastal' ? 1219 : 1212);
    bk.fillStyle = biome === 'coastal' ? '#6b4731' : '#4a3322';
    bk.fillRect(0, 0, 512, 512);
    bkB.fillStyle = '#808080';
    bkB.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 6) {
      const dark = r() < 0.45;
      bk.fillStyle = dark
        ? biome === 'coastal'
          ? '#462b1c'
          : '#2c1c10'
        : biome === 'coastal'
          ? '#8a5d42'
          : '#684a32';
      const w = 3 + r() * 5;
      bk.fillRect(x, 0, w, 512);
      bkB.fillStyle = dark ? '#2d2d2d' : '#d2d2d2';
      bkB.fillRect(x, 0, w, 512);
    }
    drawNoiseDots(bk, 512, r, 1400, ['#2a1a0e', '#7a593d', '#543a26'], 1.2, 3.6);
    drawNoiseDots(bkB, 512, r, 1400, ['#444444', '#c8c8c8'], 1.2, 3.2);
  }
  const barkMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(bkC, 1, 2, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(bkBC, 1, 2, maxAniso)),
      bumpScale: 0.14,
      roughness: 0.95,
      metalness: 0.0,
    }),
  );

  // --- 12. WEATHERED ALPINE TIMBER (512x512 planks/beams for arches, fences & footbridges) ---
  const [wdC, wd] = createCanvas(512);
  const [wdBC, wdB] = createCanvas(512);
  {
    const r = makeSeededRand(1313);
    wd.fillStyle = '#795434';
    wd.fillRect(0, 0, 512, 512);
    wdB.fillStyle = '#888888';
    wdB.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 48) {
      const shade = 92 + Math.floor(r() * 44);
      wd.fillStyle = `rgb(${shade + 26},${shade - 2},${shade - 30})`;
      wd.fillRect(0, y + 2, 512, 44);
      // Grain lines along timber length
      for (let g = 0; g < 18; g++) {
        const gy = y + 4 + r() * 40;
        wd.fillStyle = r() < 0.5 ? 'rgba(46,28,14,0.28)' : 'rgba(186,142,96,0.22)';
        wd.fillRect(0, gy, 512, 1.5 + r() * 1.8);
        wdB.fillStyle = r() < 0.5 ? '#5c5c5c' : '#bcbcbc';
        wdB.fillRect(0, gy, 512, 1.5);
      }
      // Plank seam
      wd.fillStyle = '#2d1b0e';
      wd.fillRect(0, y, 512, 3);
      wdB.fillStyle = '#1e1e1e';
      wdB.fillRect(0, y, 512, 3);
    }
  }
  const woodMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(wdC, 1, 2, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(wdBC, 1, 2, maxAniso)),
      bumpScale: 0.12,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );

  const chaletWoodMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(wdC, 2, 1, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(wdBC, 2, 1, maxAniso)),
      bumpScale: 0.1,
      color: 0xb98256,
      roughness: 0.86,
      metalness: 0.0,
    }),
  );

  const stoneMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rcColC, 2, 1, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(rcBumC, 2, 1, maxAniso)),
      bumpScale: 0.14,
      color: biome === 'coastal' ? 0xe8e0d2 : 0xb7b0a5,
      roughness: 0.92,
      metalness: 0.02,
    }),
  );

  const rockMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rcColC, 1, 1, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(rcBumC, 1, 1, maxAniso)),
      roughnessMap: registerTex(finalizeDataTex(rcRghC, 1, 1, maxAniso)),
      bumpScale: 0.20,
      color: biome === 'coastal' ? 0xf2ece0 : 0xeae7e2,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.36,
    }),
  );

  // Apply world-space triplanar mapping to boulders & road-edge stonework (zero UV stretching!)
  applyTriplanarRockShader(stoneMaterial, 0.52);
  applyTriplanarRockShader(rockMaterial, 0.44);

  const terrainMaterials: Record<TerrainType, THREE.MeshStandardMaterial> = {
    route: routeMat,
    foret: forestMat,
    roche: rockLaneMat,
    neige: snowMat,
    montee: climbMat,
    descente: descentMat,
    plaine: plainMat,
  };

  // Inject world-space Perlin organic surface blending, edge grass encroachment,
  // discreet road-only centerline, and smooth road <-> natural trail transitions
  for (const [terrainKey, mat] of Object.entries(terrainMaterials) as [
    TerrainType,
    THREE.MeshStandardMaterial,
  ][]) {
    applyTrailSurfaceShader(mat, { terrain: terrainKey, biome });
  }

  return {
    biome,
    terrainMaterials,
    mudMaterial,
    riverMaterial,
    riverTexture,
    trailAlbedo: trailGround.albedo,
    trailBump: trailGround.bump,
    trailRoughness: trailGround.roughness,
    valleyMaterial,
    snowValleyMaterial,
    barkMaterial,
    woodMaterial,
    chaletWoodMaterial,
    stoneMaterial,
    rockMaterial,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
