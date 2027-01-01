import * as THREE from 'three';
import type { RaceBiome } from './types';
import { applyGPUWindToMaterial, type FoliageWindConfig, type WindUniforms } from './vegetationWind';

export const FOLIAGE_ALPHA_TEST = 0.5;
export const FOLIAGE_TEXTURE_SIZE = 512;

export interface FoliageAssetPack {
  spruceTexture: THREE.CanvasTexture;
  medPineTexture: THREE.CanvasTexture;
  broadleafTexture: THREE.CanvasTexture;
  grassTexture: THREE.CanvasTexture;
  fernTexture: THREE.CanvasTexture;
  shrubTexture: THREE.CanvasTexture;
  dispose: () => void;
}

function makeSeededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createOffscreenCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  return [c, ctx];
}

function finalizeAlphaTexture(canvas: HTMLCanvasElement, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a 512x512 RGBA alpha-cutout alpine spruce silhouette card with woody branches,
 * layered drooping boughs, deep shaded interior needles, and sunlit emerald outer tips.
 */
function generateSpruceCardCanvas(biome: RaceBiome): HTMLCanvasElement {
  const S = FOLIAGE_TEXTURE_SIZE;
  const [canvas, ctx] = createOffscreenCanvas(S);
  const r = makeSeededRand(biome === 'alpine' ? 5101 : 5119);

  // Central dark bark trunk core fading upward
  const trunkGrad = ctx.createLinearGradient(S * 0.48, S, S * 0.52, S * 0.14);
  trunkGrad.addColorStop(0, '#3e2718');
  trunkGrad.addColorStop(1, '#2a1c12');
  ctx.fillStyle = trunkGrad;
  ctx.beginPath();
  ctx.moveTo(S * 0.478, S * 0.99);
  ctx.lineTo(S * 0.522, S * 0.99);
  ctx.lineTo(S * 0.506, S * 0.10);
  ctx.lineTo(S * 0.494, S * 0.10);
  ctx.closePath();
  ctx.fill();

  const deepNeedles = biome === 'alpine' ? ['#0b1c12', '#102619', '#142f1e'] : ['#0b1e10', '#102916', '#16351c'];
  const midNeedles = biome === 'alpine' ? ['#173824', '#1d442b', '#245233'] : ['#193c1e', '#204a25', '#27582c'];
  const tipNeedles = biome === 'alpine' ? ['#2d5e3c', '#376c45', '#44794e'] : ['#2f6132', '#3a703a', '#498044'];

  // 14 tiered whorls of drooping irregular conifer branches from bottom up to spire tip
  const rows = 15;
  for (let row = 0; row < rows; row++) {
    const t = row / (rows - 1); // 0 bottom .. 1 top tip
    const yBase = S * (0.91 - t * 0.82);
    const maxSpan = S * (0.44 * Math.pow(1 - t * 0.92, 0.82) + 0.035);

    for (const side of [-1, 1] as const) {
      const span = maxSpan * (0.84 + r() * 0.30);
      const droop = (1 - t) * (16 + r() * 18) - t * 10;
      const endX = S * 0.5 + side * span;
      const endY = yBase + droop;

      // Woody inner branch rib
      ctx.strokeStyle = '#332215';
      ctx.lineWidth = Math.max(1.5, (1 - t) * 5.2);
      ctx.beginPath();
      ctx.moveTo(S * 0.5, yBase - 4);
      ctx.quadraticCurveTo(S * 0.5 + side * span * 0.5, yBase + droop * 0.35, endX, endY);
      ctx.stroke();

      // Cluster of overlapping pine needle tufts along the bough (back dark shadow -> mid -> sunlit tip)
      const tufts = Math.max(4, Math.round(13 * (1 - t * 0.65)));
      for (let k = 0; k < tufts; k++) {
        const frac = k / Math.max(1, tufts - 1);
        const bx = S * 0.5 + side * span * frac + (r() - 0.5) * 14;
        const by = yBase + droop * frac * frac + (r() - 0.5) * 12;
        const needles = 14 + Math.floor((1 - t) * 12);

        for (let n = 0; n < needles; n++) {
          const ang =
            (side > 0 ? 0.25 : Math.PI - 0.25) +
            (r() - 0.5) * 2.15 +
            (frac > 0.7 ? 0 : 0.22 * side);
          const len = (11 + r() * 17) * (1.15 - t * 0.48);
          const isOuter = frac > 0.55 || n > needles * 0.62;
          const isDeep = frac < 0.32 && n < needles * 0.45;
          const palette = isDeep ? deepNeedles : isOuter ? tipNeedles : midNeedles;
          ctx.strokeStyle = palette[Math.floor(r() * palette.length)];
          ctx.lineWidth = 2.2 + r() * 2.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(ang) * len, by + Math.sin(ang) * len);
          ctx.stroke();
        }
      }
    }

    // Center-front branch tuft overlapping the trunk for realistic 3D depth
    const centerTufts = Math.max(6, Math.round(16 * (1 - t * 0.55)));
    for (let c = 0; c < centerTufts; c++) {
      const cx = S * 0.5 + (r() - 0.5) * maxSpan * 0.72;
      const cy = yBase + (r() - 0.5) * 18;
      const ang = Math.PI * 0.5 + (r() - 0.5) * 2.4;
      const len = 10 + r() * 15;
      ctx.strokeStyle =
        r() < 0.38
          ? deepNeedles[Math.floor(r() * deepNeedles.length)]
          : r() < 0.78
            ? midNeedles[Math.floor(r() * midNeedles.length)]
            : tipNeedles[Math.floor(r() * tipNeedles.length)];
      ctx.lineWidth = 2.4 + r() * 2.6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      ctx.stroke();
    }
  }

  // Crisp pointed spire leader at the very apex
  for (let tip = 0; tip < 18; tip++) {
    const ty = S * (0.04 + tip * 0.0055);
    const spread = 4 + tip * 1.4;
    ctx.strokeStyle = tip < 8 ? tipNeedles[1] : midNeedles[1];
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(S * 0.5, ty);
    ctx.lineTo(S * 0.5 + (tip % 2 === 0 ? spread : -spread), ty + 11);
    ctx.stroke();
  }

  return canvas;
}

/**
 * Generates a 512x512 RGBA alpha-cutout Mediterranean Umbrella Pine (Pin Parasol) canopy bough card
 * with sun-warmed olive-emerald needle tufts and airy coastal branch gaps.
 */
function generateMedPineCardCanvas(): HTMLCanvasElement {
  const S = FOLIAGE_TEXTURE_SIZE;
  const [canvas, ctx] = createOffscreenCanvas(S);
  const r = makeSeededRand(5207);

  // Forked woody reddish-brown canopy limbs reaching into the umbrella dome
  const limbs = [
    [S * 0.5, S * 0.94, S * 0.24, S * 0.42],
    [S * 0.5, S * 0.94, S * 0.76, S * 0.42],
    [S * 0.5, S * 0.94, S * 0.50, S * 0.30],
    [S * 0.38, S * 0.68, S * 0.16, S * 0.48],
    [S * 0.62, S * 0.68, S * 0.84, S * 0.48],
  ];
  ctx.strokeStyle = '#5e3c28';
  ctx.lineCap = 'round';
  for (const [x0, y0, x1, y1] of limbs) {
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 + 16, x1, y1);
    ctx.stroke();
  }

  const deepCols = ['#1b3720', '#234427', '#294c2c'];
  const midCols = ['#335d32', '#3f6d38', '#4a7a3e'];
  const sunCols = ['#5d8f46', '#72a352', '#82b15d'];

  // Dense parasol dome clusters concentrated in the upper 62% of the card
  for (let cl = 0; cl < 96; cl++) {
    const u = (r() - 0.5) * 2; // -1..1
    const archY = 0.24 + u * u * 0.22 + (r() - 0.5) * 0.18;
    const cx = S * (0.5 + u * 0.41);
    const cy = S * archY;
    const rad = 22 + r() * 34;

    const needles = 22;
    for (let n = 0; n < needles; n++) {
      const ang = r() * Math.PI * 2;
      const d = r() * rad * 0.65;
      const len = 12 + r() * 16;
      const nx = cx + Math.cos(ang) * d;
      const ny = cy + Math.sin(ang) * d * 0.72;
      const isTop = ny < S * 0.36;
      const isBottom = ny > S * 0.48;
      const pal = isBottom ? deepCols : isTop ? sunCols : midCols;
      ctx.strokeStyle = pal[Math.floor(r() * pal.length)];
      ctx.lineWidth = 2.6 + r() * 2.4;
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx + Math.cos(ang) * len, ny + Math.sin(ang) * len * 0.8);
      ctx.stroke();
    }
  }

  return canvas;
}

/**
 * Generates a 512x512 RGBA alpha-cutout deciduous broadleaf canopy card (oak/beech/birch)
 * with organic branching boughs and hundreds of individually shaded leaves.
 */
function generateBroadleafCardCanvas(biome: RaceBiome): HTMLCanvasElement {
  const S = FOLIAGE_TEXTURE_SIZE;
  const [canvas, ctx] = createOffscreenCanvas(S);
  const r = makeSeededRand(biome === 'village' ? 5309 : 5323);

  // Branching skeleton
  ctx.strokeStyle = '#3d2a1c';
  ctx.lineCap = 'round';
  const branches = [
    [S * 0.5, S * 0.96, S * 0.5, S * 0.28, 12],
    [S * 0.5, S * 0.72, S * 0.22, S * 0.42, 7],
    [S * 0.5, S * 0.68, S * 0.78, S * 0.38, 7],
    [S * 0.5, S * 0.52, S * 0.28, S * 0.22, 5],
    [S * 0.5, S * 0.48, S * 0.72, S * 0.20, 5],
  ];
  for (const [x0, y0, x1, y1, lw] of branches) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  const deepLeaves = ['#163014', '#1d3c19', '#23461d'];
  const midLeaves = ['#2d5922', '#386828', '#43752e'];
  const sunLeaves = ['#548935', '#679b3e', '#78aa48'];

  // Layered leaf clusters (back shadow pass -> mid pass -> sunlit highlight pass)
  for (let pass = 0; pass < 3; pass++) {
    const pal = pass === 0 ? deepLeaves : pass === 1 ? midLeaves : sunLeaves;
    const count = pass === 0 ? 340 : pass === 1 ? 380 : 240;
    for (let i = 0; i < count; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * S * (pass === 2 ? 0.34 : 0.39);
      const lx = S * 0.5 + Math.cos(ang) * rad * 1.05;
      const ly = S * (pass === 2 ? 0.36 : 0.44) + Math.sin(ang) * rad * 0.88;
      if (ly > S * 0.84) continue;
      const leafW = 7 + r() * 10;
      const leafH = 4.5 + r() * 6.5;
      const rot = r() * Math.PI;
      ctx.fillStyle = pal[Math.floor(r() * pal.length)];
      ctx.beginPath();
      ctx.ellipse(lx, ly, leafW, leafH, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return canvas;
}

/**
 * Generates a 512x512 RGBA alpha-cutout wild grass tuft with dozens of tapered curved blades,
 * shaded root bases, sunlit tips, and subtle alpine/meadow wildflower seed heads.
 */
function generateGrassTuftCardCanvas(biome: RaceBiome): HTMLCanvasElement {
  const S = FOLIAGE_TEXTURE_SIZE;
  const [canvas, ctx] = createOffscreenCanvas(S);
  const r = makeSeededRand(biome === 'coastal' ? 5411 : 5401);

  const bladeCount = 58;
  for (let i = 0; i < bladeCount; i++) {
    const baseX = S * (0.12 + r() * 0.76);
    const height = S * (0.42 + r() * 0.52);
    const bend = (baseX - S * 0.5) * (0.42 + r() * 0.55) + (r() - 0.5) * 90;
    const w = 5.5 + r() * 6.5;

    const grad = ctx.createLinearGradient(baseX, S, baseX + bend, S - height);
    if (biome === 'desert') {
      grad.addColorStop(0, '#6a5330');
      grad.addColorStop(0.55, r() < 0.5 ? '#a58c4d' : '#c09c5a');
      grad.addColorStop(1, '#dfc47c');
    } else if (biome === 'coastal') {
      grad.addColorStop(0, '#3a4622');
      grad.addColorStop(0.55, r() < 0.45 ? '#758242' : '#969254');
      grad.addColorStop(1, '#c9be74');
    } else if (biome === 'forest') {
      grad.addColorStop(0, '#1c3816');
      grad.addColorStop(0.55, '#3b6a28');
      grad.addColorStop(1, '#6fa03e');
    } else {
      grad.addColorStop(0, '#27481c');
      grad.addColorStop(0.55, '#4b7e2f');
      grad.addColorStop(1, '#84b448');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - w, S);
    ctx.quadraticCurveTo(baseX + bend * 0.38 - w * 0.45, S - height * 0.52, baseX + bend, S - height);
    ctx.quadraticCurveTo(baseX + bend * 0.38 + w * 0.45, S - height * 0.52, baseX + w, S);
    ctx.closePath();
    ctx.fill();

    // Occasional golden grass seed plume or wildflower blossom at tall blade tips
    if (i % 9 === 0) {
      const tipX = baseX + bend;
      const tipY = S - height;
      ctx.fillStyle =
        biome === 'coastal'
          ? r() < 0.5
            ? '#eadc8c'
            : '#c69ce6'
          : r() < 0.55
            ? '#f6d64e'
            : r() < 0.8
              ? '#fafaf2'
              : '#9a84e8';
      ctx.beginPath();
      ctx.ellipse(tipX, tipY, 7 + r() * 5, 5 + r() * 4, r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return canvas;
}

/**
 * Generates a 512x512 RGBA alpha-cutout woodland fern frond with central stem & crisp pinnate leaflets.
 */
function generateFernFrondCardCanvas(): HTMLCanvasElement {
  const S = FOLIAGE_TEXTURE_SIZE;
  const [canvas, ctx] = createOffscreenCanvas(S);
  const r = makeSeededRand(5503);

  // Central rachis stem
  ctx.strokeStyle = '#335c20';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(S * 0.5, S * 0.98);
  ctx.lineTo(S * 0.5, S * 0.06);
  ctx.stroke();

  // 18 pairs of serrated pinnate pinnae tapering smoothly from base to tip
  const pairs = 18;
  for (let p = 0; p < pairs; p++) {
    const t = p / (pairs - 1); // 0 bottom .. 1 tip
    const py = S * (0.90 - t * 0.82);
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96);
    const span = S * (0.04 + env * 0.42);
    const leafletW = Math.max(4, 14 * (1 - t * 0.52));

    for (const side of [-1, 1] as const) {
      const grad = ctx.createLinearGradient(S * 0.5, py, S * 0.5 + side * span, py - 18);
      grad.addColorStop(0, '#224919');
      grad.addColorStop(0.6, '#3f7b29');
      grad.addColorStop(1, '#6ba63b');
      ctx.fillStyle = grad;

      // Individual sub-leaflets along the pinna for realistic serrated edge
      const subCount = Math.max(3, Math.round(span / 22));
      for (let s = 0; s < subCount; s++) {
        const sf = s / Math.max(1, subCount - 1);
        const sx = S * 0.5 + side * span * (0.14 + sf * 0.86);
        const sy = py - sf * 16 + (r() - 0.5) * 3;
        const lw = leafletW * (1 - sf * 0.45);
        ctx.beginPath();
        ctx.ellipse(sx, sy, lw * 1.15, lw * 0.52, side * -0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return canvas;
}

/**
 * Generates a 512x512 RGBA alpha-cutout leafy trailside bush / Mediterranean garrigue shrub card
 * (completely replacing low-poly icosahedron bush blobs!).
 */
function generateShrubCardCanvas(biome: RaceBiome): HTMLCanvasElement {
  const S = FOLIAGE_TEXTURE_SIZE;
  const [canvas, ctx] = createOffscreenCanvas(S);
  const r = makeSeededRand(biome === 'coastal' ? 5617 : 5603);

  // Woody stems fanning up from the root base
  ctx.strokeStyle = biome === 'coastal' ? '#5c4b3a' : '#3a2819';
  ctx.lineCap = 'round';
  for (let b = 0; b < 9; b++) {
    const spread = (b / 8 - 0.5) * S * 0.78;
    ctx.lineWidth = 4.5 + r() * 3.5;
    ctx.beginPath();
    ctx.moveTo(S * 0.5 + spread * 0.18, S * 0.99);
    ctx.quadraticCurveTo(S * 0.5 + spread * 0.58, S * 0.62, S * 0.5 + spread, S * (0.24 + r() * 0.25));
    ctx.stroke();
  }

  const deepCols =
    biome === 'desert'
      ? ['#575032', '#685e3a', '#746640']
      : biome === 'coastal'
        ? ['#36482b', '#445736', '#4e613e']
        : biome === 'alpine'
          ? ['#1e3f21', '#284f29', '#315c31']
          : ['#1b3c19', '#244c20', '#2e5c27'];
  const midCols =
    biome === 'desert'
      ? ['#847b4a', '#968955', '#a3915d']
      : biome === 'coastal'
        ? ['#5d7247', '#6c8052', '#7a8e5f']
        : biome === 'alpine'
          ? ['#3b6e32', '#4a803c', '#578d44']
          : ['#376b29', '#457e32', '#528f3a'];
  const hiCols =
    biome === 'desert'
      ? ['#b4a46a', '#c4b178', '#d2be85']
      : biome === 'coastal'
        ? ['#8ea270', '#a3b384', '#b4be90']
        : biome === 'alpine'
          ? ['#6aa348', '#80b654', '#94c462']
          : ['#67a442', '#7db64e', '#92c45c'];

  for (let pass = 0; pass < 3; pass++) {
    const pal = pass === 0 ? deepCols : pass === 1 ? midCols : hiCols;
    const count = pass === 0 ? 280 : pass === 1 ? 320 : 190;
    for (let i = 0; i < count; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * S * 0.42;
      const lx = S * 0.5 + Math.cos(ang) * rad * 1.08;
      const ly = S * (pass === 2 ? 0.48 : 0.58) + Math.sin(ang) * rad * 0.78;
      if (ly < S * 0.08 || ly > S * 0.97) continue;
      const rw = biome === 'coastal' ? 5 + r() * 7 : 7 + r() * 9;
      const rh = biome === 'coastal' ? 3.5 + r() * 5 : 4.5 + r() * 6;
      ctx.fillStyle = pal[Math.floor(r() * pal.length)];
      ctx.beginPath();
      ctx.ellipse(lx, ly, rw, rh, r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle wild blossoms on bushes (lavender/yellow on coastal garrigue, alpine rose/yellow in mountains)
  const bloomCols =
    biome === 'coastal' ? ['#b892e6', '#f2d96b', '#f8f5ec'] : ['#f6d44c', '#e88fb2', '#ffffff'];
  for (let bl = 0; bl < 24; bl++) {
    const bx = S * (0.20 + r() * 0.60);
    const by = S * (0.22 + r() * 0.48);
    ctx.fillStyle = bloomCols[bl % bloomCols.length];
    ctx.beginPath();
    ctx.arc(bx, by, 4.5 + r() * 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

/** Creates the complete procedural high-res alpha-cutout foliage texture suite for a race biome. */
export function createFoliageAssetPack(
  renderer: THREE.WebGLRenderer,
  biome: RaceBiome,
): FoliageAssetPack {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const spruceTexture = finalizeAlphaTexture(generateSpruceCardCanvas(biome), maxAniso);
  const medPineTexture = finalizeAlphaTexture(generateMedPineCardCanvas(), maxAniso);
  const broadleafTexture = finalizeAlphaTexture(generateBroadleafCardCanvas(biome), maxAniso);
  const grassTexture = finalizeAlphaTexture(generateGrassTuftCardCanvas(biome), maxAniso);
  const fernTexture = finalizeAlphaTexture(generateFernFrondCardCanvas(), maxAniso);
  const shrubTexture = finalizeAlphaTexture(generateShrubCardCanvas(biome), maxAniso);

  return {
    spruceTexture,
    medPineTexture,
    broadleafTexture,
    grassTexture,
    fernTexture,
    shrubTexture,
    dispose: () => {
      spruceTexture.dispose();
      medPineTexture.dispose();
      broadleafTexture.dispose();
      grassTexture.dispose();
      fernTexture.dispose();
      shrubTexture.dispose();
    },
  };
}

/** Merges an array of indexed or non-indexed BufferGeometries (position + normal + uv) into 1 geometry. */
function mergeCardGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vOffset = 0;

  for (const g of parts) {
    const pAttr = g.getAttribute('position') as THREE.BufferAttribute;
    const nAttr = g.getAttribute('normal') as THREE.BufferAttribute;
    const uAttr = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < pAttr.count; i++) {
      pos.push(pAttr.getX(i), pAttr.getY(i), pAttr.getZ(i));
      norm.push(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i));
      uv.push(uAttr.getX(i), uAttr.getY(i));
    }
    const gIdx = g.getIndex();
    if (gIdx) {
      for (let i = 0; i < gIdx.count; i++) {
        idx.push(gIdx.getX(i) + vOffset);
      }
    } else {
      for (let i = 0; i < pAttr.count; i++) {
        idx.push(i + vOffset);
      }
    }
    vOffset += pAttr.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  merged.setIndex(idx);
  return merged;
}

/**
 * Realistic Alpine Spruce crossed-card foliage crown (zero geometric cones!).
 * Combines 3 vertical crossed silhouette cards (0°/60°/120°) + 3 subtle tilted bough whorl cards
 * so the tree looks rich, volumetric, and leafy from every angle including overhead and grazing views.
 */
export function buildSpruceCanopyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // 2 crossed full-height vertical silhouette core cards (0° and 90°) for continuous vertical spire shape
  for (let i = 0; i < 2; i++) {
    const card = new THREE.PlaneGeometry(4.6, 8.6, 1, 4);
    card.translate(0, 5.2, 0);
    card.rotateY(i * (Math.PI * 0.5) + 0.12);
    parts.push(card);
  }
  // 3 stacked tiers of outward-drooping angled bough cards (bottom -> mid -> upper crown)
  const tiers = [
    { y: 2.95, w: 4.9, h: 3.1, count: 4, tilt: 0.68, yawOff: 0.22 },
    { y: 5.15, w: 3.9, h: 2.7, count: 4, tilt: 0.58, yawOff: 0.61 },
    { y: 7.05, w: 2.7, h: 2.2, count: 3, tilt: 0.48, yawOff: 0.35 },
  ];
  for (const tier of tiers) {
    for (let k = 0; k < tier.count; k++) {
      const ang = (k / tier.count) * Math.PI * 2 + tier.yawOff;
      const bough = new THREE.PlaneGeometry(tier.w, tier.h, 1, 2);
      const uvAttr = bough.getAttribute('uv') as THREE.BufferAttribute;
      for (let v = 0; v < uvAttr.count; v++) {
        uvAttr.setY(v, 0.08 + uvAttr.getY(v) * 0.60);
      }
      bough.rotateX(-tier.tilt);
      bough.translate(0, 0, tier.w * 0.22);
      bough.rotateY(ang);
      bough.translate(0, tier.y, 0);
      parts.push(bough);
    }
  }
  return mergeCardGeometries(parts);
}

/**
 * Realistic Mediterranean Umbrella Pine (Pin Parasol) crossed-card canopy crown.
 * Combines 4 crossed vertical umbrella planes + 2 gently domed overhead canopy planes.
 */
export function buildMedPineCanopyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const card = new THREE.PlaneGeometry(6.8, 4.4, 2, 2);
    card.translate(0.22, 5.35, 0.08);
    card.rotateY((i / 4) * Math.PI);
    parts.push(card);
  }
  // Broad horizontal-tilted umbrella cap cards for overhead fullness
  for (let j = 0; j < 2; j++) {
    const cap = new THREE.PlaneGeometry(6.2, 5.4, 2, 2);
    const p = cap.getAttribute('position') as THREE.BufferAttribute;
    for (let v = 0; v < p.count; v++) {
      const r = Math.hypot(p.getX(v), p.getY(v)) / 3.4;
      p.setZ(v, (1 - Math.min(1, r * r)) * 0.72);
    }
    cap.computeVertexNormals();
    cap.rotateX(-Math.PI / 2 + (j === 0 ? 0.14 : -0.14));
    cap.rotateY(j * 1.1);
    cap.translate(0.22, 5.75 + j * 0.35, 0.08);
    parts.push(cap);
  }
  return mergeCardGeometries(parts);
}

/**
 * Realistic Broadleaf Deciduous Tree crossed-card crown (oak/beech/birch).
 */
export function buildBroadleafCanopyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const card = new THREE.PlaneGeometry(6.2, 6.4, 1, 3);
    card.translate(0, 5.25, 0);
    card.rotateY((i / 4) * Math.PI + (i % 2 === 0 ? 0.06 : -0.06));
    parts.push(card);
  }
  for (let j = 0; j < 2; j++) {
    const tilt = new THREE.PlaneGeometry(5.2, 5.2, 1, 2);
    tilt.rotateX(-Math.PI / 2 + (j === 0 ? 0.38 : -0.38));
    tilt.rotateY(j * 1.45 + 0.35);
    tilt.translate(0, 5.65 + j * 0.45, 0);
    parts.push(tilt);
  }
  return mergeCardGeometries(parts);
}

/**
 * Crossed 3-card wild grass tuft geometry (alphaTest: 0.5) anchored strictly at y = 0.
 */
export function buildGrassClumpGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const card = new THREE.PlaneGeometry(0.92, 0.78, 1, 3);
    card.translate(0, 0.39, 0);
    card.rotateY((i / 3) * Math.PI + 0.14);
    parts.push(card);
  }
  return mergeCardGeometries(parts);
}

/**
 * Arching 6-frond woodland fern rosette geometry (alphaTest: 0.5) anchored at y = 0.
 */
export function buildFernRosetteGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const fronds = 6;
  for (let f = 0; f < fronds; f++) {
    const ang = (f / fronds) * Math.PI * 2 + (f % 2) * 0.18;
    const card = new THREE.PlaneGeometry(0.62, 1.08, 1, 4);
    const p = card.getAttribute('position') as THREE.BufferAttribute;
    for (let v = 0; v < p.count; v++) {
      const y01 = (p.getY(v) + 0.54) / 1.08; // 0 root .. 1 tip
      // Arch outward and droop softly at the tip like a real fern frond
      const reach = y01 * 0.92;
      const elev = Math.sin(y01 * Math.PI * 0.78) * 0.52 + 0.02;
      p.setXYZ(v, p.getX(v), elev, reach);
    }
    card.computeVertexNormals();
    card.rotateY(ang);
    parts.push(card);
  }
  return mergeCardGeometries(parts);
}

/**
 * Crossed 4-card leafy trailside bush / garrigue shrub geometry (alphaTest: 0.5) anchored at y = 0.
 */
export function buildShrubCardsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const card = new THREE.PlaneGeometry(1.52, 1.24, 1, 2);
    card.translate(0, 0.60, 0);
    card.rotateX((i % 2 === 0 ? 1 : -1) * 0.12);
    card.rotateY((i / 4) * Math.PI);
    parts.push(card);
  }
  return mergeCardGeometries(parts);
}

/**
 * Creates a custom alpha-cutout depth material so crossed-card InstancedMesh trees & shrubs
 * cast authentic dappled leafy/needle shadows instead of solid rectangular card silhouettes.
 */
export function createAlphaCutoutDepthMaterial(
  map: THREE.Texture,
  windUniforms?: WindUniforms,
  windCfg?: FoliageWindConfig,
): THREE.MeshDepthMaterial {
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map,
    alphaTest: FOLIAGE_ALPHA_TEST,
  });
  if (windUniforms && windCfg) {
    applyGPUWindToMaterial(depthMat as unknown as THREE.MeshStandardMaterial, windUniforms, windCfg);
  }
  return depthMat;
}

/**
 * Builds a double-sided curved teardrop beach flag sail with distinct +Z front and -Z back faces
 * (separated by +/-0.008m, rendered with FrontSide) where BOTH faces map U from viewer-left (0)
 * to viewer-right (1). Supports `curveSide = 1` (left trail edge, mast at x=0 curving toward +X)
 * and `curveSide = -1` (right trail edge, mast at x=0 curving toward -X) so text NEVER mirrors!
 */
export function buildDoubleSidedBeachFlagGeometry(curveSide: 1 | -1): THREE.BufferGeometry {
  const segsX = 5;
  const segsY = 12;
  const cols = segsX + 1;
  const rows = segsY + 1;

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const evalSurface = (uMast: number, t: number): [number, number, number] => {
    const widthProfile = Math.sin(Math.pow(t, 0.65) * Math.PI * 0.94);
    const mastCurveX = t > 0.55 ? Math.pow((t - 0.55) / 0.45, 2) * 0.44 : t * 0.05;
    const xAbs = mastCurveX + uMast * 0.82 * Math.max(0.18, widthProfile);
    const x = curveSide * xAbs;
    const y = 0.52 + t * 2.62 - uMast * Math.pow(t, 3) * 0.22;
    const zWave = Math.sin(t * Math.PI) * uMast * 0.06;
    return [x, y, zWave];
  };

  // Face 0: Front (+Z normal, viewed by approaching runner looking along -Z)
  // Screen-left is smaller X, screen-right is larger X -> uTex increases with +X!
  for (let iy = 0; iy < rows; iy++) {
    const t = iy / segsY;
    for (let ix = 0; ix < cols; ix++) {
      const f = ix / segsX; // 0 = screen-left (-X), 1 = screen-right (+X)
      const uMast = curveSide === 1 ? f : 1 - f;
      const [x, y, z] = evalSurface(uMast, t);
      pos.push(x, y, z + 0.008);
      uv.push(f, t);
    }
  }
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      // Counter-clockwise when viewed from +Z -> normal points +Z
      idx.push(a, b, d, a, d, c);
    }
  }

  // Face 1: Back (-Z normal, viewed when looking back from -Z toward +Z)
  // Screen-left is larger +X, screen-right is smaller -X -> uTex = 1 - f!
  const backOffset = rows * cols;
  for (let iy = 0; iy < rows; iy++) {
    const t = iy / segsY;
    for (let ix = 0; ix < cols; ix++) {
      const f = ix / segsX; // 0 = -X, 1 = +X
      const uMast = curveSide === 1 ? f : 1 - f;
      const [x, y, z] = evalSurface(uMast, t);
      pos.push(x, y, z - 0.008);
      uv.push(1 - f, t);
    }
  }
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = backOffset + iy * cols + ix;
      const b = a + 1;
      const c = backOffset + (iy + 1) * cols + ix;
      const d = c + 1;
      // Reversed winding -> normal points -Z
      idx.push(a, d, b, a, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setIndex(idx);
  geom.computeVertexNormals();
  return geom;
}
