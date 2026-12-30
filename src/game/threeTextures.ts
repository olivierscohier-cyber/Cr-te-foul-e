import * as THREE from 'three';
import type { TerrainType } from './types';

export interface ProceduralTextureSet {
  terrainMaterials: Record<TerrainType, THREE.MeshStandardMaterial>;
  mudMaterial: THREE.MeshStandardMaterial;
  riverMaterial: THREE.MeshStandardMaterial;
  riverTexture: THREE.CanvasTexture;
  trailAlbedo: THREE.CanvasTexture;
  trailBump: THREE.CanvasTexture;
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

function createCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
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
 * Procedural 512x512 Canvas 2D generator producing seamless trail soil albedo
 * and bumpMap with layered earth grain, pebbles/gravel, compacted tracks,
 * roots, moss flecks, and dense fallen pine needles.
 */
export function generateTrailGroundTextures(maxAniso: number): {
  albedoCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const S = 512;
  const r = makeSeededRand(202501);
  const [albedoCanvas, col] = createCanvas(S);
  const [bumpCanvas, bum] = createCanvas(S);

  // Base warm beaten forest humus soil
  col.fillStyle = '#5c432b';
  col.fillRect(0, 0, S, S);
  bum.fillStyle = '#7e7e7e';
  bum.fillRect(0, 0, S, S);

  // Subtle soft soil tone mottling (tile-friendly organic blotches)
  for (let i = 0; i < 65; i++) {
    const cx = r() * S;
    const cy = r() * S;
    const rad = 28 + r() * 68;
    const warm = r() < 0.55;
    const g = col.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
    g.addColorStop(0, warm ? 'rgba(112,78,46,0.30)' : 'rgba(54,36,20,0.34)');
    g.addColorStop(1, 'rgba(92,67,43,0)');
    col.fillStyle = g;
    col.beginPath();
    col.arc(cx, cy, rad, 0, Math.PI * 2);
    col.fill();

    const bg = bum.createRadialGradient(cx, cy, rad * 0.1, cx, cy, rad);
    bg.addColorStop(0, warm ? 'rgba(155,155,155,0.22)' : 'rgba(90,90,90,0.26)');
    bg.addColorStop(1, 'rgba(126,126,126,0)');
    bum.fillStyle = bg;
    bum.beginPath();
    bum.arc(cx, cy, rad, 0, Math.PI * 2);
    bum.fill();
  }

  // Subtle compacted earth center wear tracks (beaten singletrack corridor)
  const centerTrack = col.createLinearGradient(0, 0, S, 0);
  centerTrack.addColorStop(0, 'rgba(42,66,30,0.36)');
  centerTrack.addColorStop(0.14, 'rgba(58,76,34,0.14)');
  centerTrack.addColorStop(0.28, 'rgba(126,90,56,0.26)');
  centerTrack.addColorStop(0.5, 'rgba(138,100,64,0.34)');
  centerTrack.addColorStop(0.72, 'rgba(126,90,56,0.26)');
  centerTrack.addColorStop(0.86, 'rgba(58,76,34,0.14)');
  centerTrack.addColorStop(1, 'rgba(42,66,30,0.36)');
  col.fillStyle = centerTrack;
  col.fillRect(0, 0, S, S);

  // Fine earth micro-grain (high-frequency soil grit)
  drawNoiseDots(col, S, r, 4600, ['#3e2b19', '#6e5034', '#4d3722', '#7d5c3b', '#332415'], 0.8, 2.4);
  drawNoiseDots(bum, S, r, 4200, ['#4a4a4a', '#a8a8a8', '#686868', '#c0c0c0'], 0.8, 2.2);

  // Scattered rounded & angular trail gravel / pebbles with matching bump relief
  const pebbleColors = ['#7b7469', '#948b7e', '#5a544c', '#aba294', '#696055', '#464039'];
  for (let i = 0; i < 480; i++) {
    const px = r() * S;
    const py = r() * S;
    const rx = 1.6 + r() * 4.8;
    const ry = 1.3 + r() * 3.8;
    const rot = r() * Math.PI;
    // Slight shadow offset
    col.fillStyle = 'rgba(22,14,8,0.42)';
    col.beginPath();
    col.ellipse(px + 1.0, py + 1.1, rx * 1.05, ry * 1.05, rot, 0, Math.PI * 2);
    col.fill();
    // Pebble body
    col.fillStyle = pebbleColors[Math.floor(r() * pebbleColors.length)];
    col.beginPath();
    col.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
    col.fill();
    // Tiny top highlight
    col.fillStyle = 'rgba(235,228,214,0.22)';
    col.beginPath();
    col.ellipse(px - rx * 0.25, py - ry * 0.25, rx * 0.45, ry * 0.38, rot, 0, Math.PI * 2);
    col.fill();
    // Matching raised bump
    bum.fillStyle = r() < 0.5 ? '#d8d8d8' : '#ececec';
    bum.beginPath();
    bum.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
    bum.fill();
  }

  // Mossy clusters concentrated toward left & right shoulders
  for (let i = 0; i < 160; i++) {
    const side = r() < 0.5 ? 0 : 1;
    const mx = side === 0 ? r() * 98 : S - r() * 98;
    const my = r() * S;
    const mr = 4 + r() * 14;
    col.fillStyle = r() < 0.5 ? 'rgba(54,84,34,0.52)' : 'rgba(72,102,42,0.45)';
    col.beginPath();
    col.arc(mx, my, mr, 0, Math.PI * 2);
    col.fill();
    bum.fillStyle = 'rgba(165,165,165,0.35)';
    bum.beginPath();
    bum.arc(mx, my, mr * 0.85, 0, Math.PI * 2);
    bum.fill();
  }

  // Natural winding short woody roots emerging organically from trail edges (no horizontal striping)
  for (let k = 0; k < 5; k++) {
    const fromLeft = k % 2 === 0;
    const ry = 40 + k * 96 + (r() - 0.5) * 44;
    const startX = fromLeft ? -10 : S + 10;
    const endX = fromLeft ? 95 + r() * 115 : S - (95 + r() * 115);
    const endY = ry + (r() - 0.5) * 85;
    const thick = 2.6 + r() * 2.4;
    col.strokeStyle = 'rgba(28,16,8,0.52)';
    col.lineWidth = thick + 1.8;
    col.lineCap = 'round';
    col.beginPath();
    col.moveTo(startX, ry + 1.2);
    col.quadraticCurveTo((startX + endX) * 0.5 + (r() - 0.5) * 40, (ry + endY) * 0.5 + (r() - 0.5) * 40, endX, endY + 1.2);
    col.stroke();

    col.strokeStyle = '#533721';
    col.lineWidth = thick;
    col.beginPath();
    col.moveTo(startX, ry);
    col.quadraticCurveTo((startX + endX) * 0.5 + (r() - 0.5) * 40, (ry + endY) * 0.5 + (r() - 0.5) * 40, endX, endY);
    col.stroke();

    bum.strokeStyle = '#d4d4d4';
    bum.lineWidth = thick + 1.2;
    bum.beginPath();
    bum.moveTo(startX, ry);
    bum.quadraticCurveTo((startX + endX) * 0.5 + (r() - 0.5) * 40, (ry + endY) * 0.5 + (r() - 0.5) * 40, endX, endY);
    bum.stroke();
  }

  // Dense scattered fallen pine needles (copper, russet, dry golden-brown)
  col.lineCap = 'round';
  bum.lineCap = 'round';
  const needleCols = ['#b87c42', '#945d2c', '#cc9052', '#754922', '#a87440'];
  for (let i = 0; i < 1200; i++) {
    const nx = r() * S;
    const ny = r() * S;
    const ang = r() * Math.PI * 2;
    const len = 5 + r() * 11;
    const ex = nx + Math.cos(ang) * len;
    const ey = ny + Math.sin(ang) * len;
    col.strokeStyle = needleCols[Math.floor(r() * needleCols.length)];
    col.lineWidth = 1.0 + r() * 0.85;
    col.beginPath();
    col.moveTo(nx, ny);
    col.lineTo(ex, ey);
    col.stroke();

    bum.strokeStyle = 'rgba(215,215,215,0.45)';
    bum.lineWidth = 1.1;
    bum.beginPath();
    bum.moveTo(nx, ny);
    bum.lineTo(ex, ey);
    bum.stroke();
  }

  const albedo = finalizeColorTex(albedoCanvas, 1, 11, maxAniso);
  const bump = finalizeDataTex(bumpCanvas, 1, 11, maxAniso);
  return { albedoCanvas, bumpCanvas, albedo, bump };
}

export function createProceduralTextureSet(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const disposables: (THREE.Texture | THREE.Material)[] = [];

  const registerTex = (t: THREE.CanvasTexture) => {
    disposables.push(t);
    return t;
  };
  const registerMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // --- 1. ROUTE (granite asphalt + wear tracks + crisp dashed center line) ---
  const [rtColC, rtCol] = createCanvas(256);
  const [rtBumC, rtBum] = createCanvas(256);
  {
    const r = makeSeededRand(101);
    rtCol.fillStyle = '#474e56';
    rtCol.fillRect(0, 0, 256, 256);
    rtBum.fillStyle = '#808080';
    rtBum.fillRect(0, 0, 256, 256);
    // Subtle dark wheel wear ruts
    rtCol.fillStyle = 'rgba(26,30,35,0.28)';
    rtCol.fillRect(46, 0, 44, 256);
    rtCol.fillRect(166, 0, 44, 256);
    drawNoiseDots(rtCol, 256, r, 2600, ['#343a40', '#58616a', '#6b727a', '#2b3036'], 0.8, 2.2);
    drawNoiseDots(rtBum, 256, r, 2200, ['#5e5e5e', '#9e9e9e', '#747474', '#b5b5b5'], 0.7, 2.0);
    // Subtle white road dashed markings
    rtCol.fillStyle = 'rgba(241,245,249,0.85)';
    rtCol.fillRect(122, 22, 12, 86);
    rtCol.fillRect(122, 150, 12, 86);
    // Edge weathering
    rtCol.fillStyle = 'rgba(130,126,112,0.18)';
    rtCol.fillRect(0, 0, 14, 256);
    rtCol.fillRect(242, 0, 14, 256);
  }
  const routeMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rtColC, 1, 22, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(rtBumC, 1, 22, maxAniso)),
      bumpScale: 0.04,
      roughness: 0.88,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 2. FORÊT (512x512 procedural humus, gravel/pebbles, roots, moss & fallen pine needles) ---
  const trailGround = generateTrailGroundTextures(maxAniso);
  registerTex(trailGround.albedo);
  registerTex(trailGround.bump);
  const forestMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: trailGround.albedo,
      bumpMap: trailGround.bump,
      bumpScale: 0.16,
      roughness: 0.96,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  // --- 3. ROCHE (fractured alpine granite slabs, cobbles & quartz grain) ---
  const [rcColC, rcCol] = createCanvas(256);
  const [rcBumC, rcBum] = createCanvas(256);
  {
    const r = makeSeededRand(303);
    rcCol.fillStyle = '#7c7770';
    rcCol.fillRect(0, 0, 256, 256);
    rcBum.fillStyle = '#757575';
    rcBum.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 85; i++) {
      const cx = r() * 256;
      const cy = r() * 256;
      const rw = 10 + r() * 24;
      const rh = 8 + r() * 18;
      const tone = 92 + Math.floor(r() * 82);
      rcCol.fillStyle = `rgb(${tone + 4},${tone},${tone - 6})`;
      rcBum.fillStyle = `rgb(${120 + Math.floor(r() * 110)},${120 + Math.floor(r() * 110)},${120 + Math.floor(r() * 110)})`;
      rcCol.beginPath();
      rcBum.beginPath();
      for (let v = 0; v < 6; v++) {
        const a = (v / 6) * Math.PI * 2 + (r() - 0.5) * 0.4;
        const rr = 0.72 + r() * 0.35;
        const vx = cx + Math.cos(a) * rw * rr;
        const vy = cy + Math.sin(a) * rh * rr;
        if (v === 0) {
          rcCol.moveTo(vx, vy);
          rcBum.moveTo(vx, vy);
        } else {
          rcCol.lineTo(vx, vy);
          rcBum.lineTo(vx, vy);
        }
      }
      rcCol.closePath();
      rcCol.fill();
      rcCol.strokeStyle = 'rgba(42,38,34,0.55)';
      rcCol.lineWidth = 1.6;
      rcCol.stroke();
      rcBum.closePath();
      rcBum.fill();
      rcBum.strokeStyle = '#252525';
      rcBum.lineWidth = 2;
      rcBum.stroke();
    }
    drawNoiseDots(rcCol, 256, r, 1400, ['#d8d2c8', '#524e48', '#a8a298'], 0.7, 1.8);
  }
  const rockLaneMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rcColC, 1, 20, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(rcBumC, 1, 20, maxAniso)),
      bumpScale: 0.16,
      roughness: 0.92,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 4. NEIGE (crisp wind-rippled snowpack + blue compacted tracks + frost glint) ---
  const [snColC, snCol] = createCanvas(256);
  const [snBumC, snBum] = createCanvas(256);
  {
    const r = makeSeededRand(404);
    snCol.fillStyle = '#ebf3f9';
    snCol.fillRect(0, 0, 256, 256);
    snBum.fillStyle = '#909090';
    snBum.fillRect(0, 0, 256, 256);
    // Cool blue compacted foot tracks
    const trackG = snCol.createLinearGradient(72, 0, 184, 0);
    trackG.addColorStop(0, 'rgba(160,194,222,0)');
    trackG.addColorStop(0.25, 'rgba(155,190,220,0.48)');
    trackG.addColorStop(0.5, 'rgba(205,224,238,0.18)');
    trackG.addColorStop(0.75, 'rgba(155,190,220,0.48)');
    trackG.addColorStop(1, 'rgba(160,194,222,0)');
    snCol.fillStyle = trackG;
    snCol.fillRect(72, 0, 112, 256);
    // Wind-carved sastrugi ripples
    for (let y = 0; y < 256; y += 16) {
      snCol.fillStyle = 'rgba(182,208,230,0.22)';
      snCol.beginPath();
      snCol.ellipse(128 + (r() - 0.5) * 80, y, 60 + r() * 30, 5, 0, 0, Math.PI * 2);
      snCol.fill();
      snBum.fillStyle = 'rgba(60,60,60,0.35)';
      snBum.beginPath();
      snBum.ellipse(128 + (r() - 0.5) * 80, y, 60 + r() * 30, 5, 0, 0, Math.PI * 2);
      snBum.fill();
    }
    // Crisp frost sparkles
    drawNoiseDots(snCol, 256, r, 1200, ['#ffffff', '#dce9f4', '#f7fbff'], 0.8, 2.2);
  }
  const snowMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(snColC, 1, 20, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(snBumC, 1, 20, maxAniso)),
      bumpScale: 0.09,
      roughness: 0.62,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 5. MONTÉE (warm terracotta trail soil + timber water-bars + gravel grit) ---
  const [moColC, moCol] = createCanvas(256);
  const [moBumC, moBum] = createCanvas(256);
  {
    const r = makeSeededRand(505);
    moCol.fillStyle = '#9a613b';
    moCol.fillRect(0, 0, 256, 256);
    moBum.fillStyle = '#808080';
    moBum.fillRect(0, 0, 256, 256);
    drawNoiseDots(moCol, 256, r, 2000, ['#7c4928', '#b5784d', '#6e4022', '#c88e60'], 0.9, 3.0);
    drawNoiseDots(moBum, 256, r, 1600, ['#555', '#aaa', '#777'], 0.9, 2.8);
    // Horizontal timber climb bars
    for (const yy of [64, 192]) {
      moCol.fillStyle = '#4e311d';
      moCol.fillRect(10, yy, 236, 12);
      moCol.fillStyle = '#754d30';
      moCol.fillRect(10, yy - 2, 236, 4);
      moBum.fillStyle = '#e8e8e8';
      moBum.fillRect(10, yy, 236, 12);
    }
    // Subtle light painted uphill chevron
    moCol.strokeStyle = 'rgba(255,235,204,0.48)';
    moCol.lineWidth = 7;
    moCol.lineCap = 'round';
    moCol.lineJoin = 'round';
    moCol.beginPath();
    moCol.moveTo(84, 152);
    moCol.lineTo(128, 106);
    moCol.lineTo(172, 152);
    moCol.stroke();
  }
  const climbMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(moColC, 1, 20, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(moBumC, 1, 20, maxAniso)),
      bumpScale: 0.16,
      roughness: 0.95,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  // --- 6. DESCENTE (cool slate gravel scree + runoff gullies) ---
  const [deColC, deCol] = createCanvas(256);
  const [deBumC, deBum] = createCanvas(256);
  {
    const r = makeSeededRand(606);
    deCol.fillStyle = '#536f7d';
    deCol.fillRect(0, 0, 256, 256);
    deBum.fillStyle = '#808080';
    deBum.fillRect(0, 0, 256, 256);
    // Longitudinal scree erosion lines
    deCol.fillStyle = 'rgba(32,48,56,0.28)';
    deCol.fillRect(42, 0, 22, 256);
    deCol.fillRect(190, 0, 24, 256);
    drawNoiseDots(deCol, 256, r, 2200, ['#3b515c', '#7191a1', '#95b2c0', '#2d404a'], 0.8, 2.8);
    drawNoiseDots(deBum, 256, r, 1600, ['#555', '#bbb'], 0.8, 2.5);
    // Subtle downward arrow chevron
    deCol.strokeStyle = 'rgba(218,244,255,0.48)';
    deCol.lineWidth = 7;
    deCol.lineCap = 'round';
    deCol.lineJoin = 'round';
    deCol.beginPath();
    deCol.moveTo(84, 102);
    deCol.lineTo(128, 150);
    deCol.lineTo(172, 102);
    deCol.stroke();
  }
  const descentMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(deColC, 1, 20, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(deBumC, 1, 20, maxAniso)),
      bumpScale: 0.14,
      roughness: 0.91,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // --- 7. PLAINE (sunlit alpine grass meadow with golden dirt singletrack) ---
  const [plColC, plCol] = createCanvas(256);
  const [plBumC, plBum] = createCanvas(256);
  {
    const r = makeSeededRand(707);
    plCol.fillStyle = '#5e8039';
    plCol.fillRect(0, 0, 256, 256);
    plBum.fillStyle = '#808080';
    plBum.fillRect(0, 0, 256, 256);
    // Worn sandy-earth center footpath
    const pathG = plCol.createLinearGradient(64, 0, 192, 0);
    pathG.addColorStop(0, 'rgba(154,132,88,0)');
    pathG.addColorStop(0.28, 'rgba(154,132,88,0.82)');
    pathG.addColorStop(0.72, 'rgba(154,132,88,0.82)');
    pathG.addColorStop(1, 'rgba(154,132,88,0)');
    plCol.fillStyle = pathG;
    plCol.fillRect(64, 0, 128, 256);
    drawNoiseDots(plCol, 256, r, 1800, ['#48662a', '#789c4d', '#8eb05d', '#8d794f'], 0.9, 2.8);
    drawNoiseDots(plBum, 256, r, 1400, ['#555', '#aaa'], 0.8, 2.6);
    // Tiny white/yellow alpine meadow daisies on outer grass
    for (let i = 0; i < 24; i++) {
      const dx = r() < 0.5 ? r() * 68 : 188 + r() * 68;
      const dy = r() * 256;
      plCol.fillStyle = r() < 0.65 ? '#fef9c3' : '#ffffff';
      plCol.beginPath();
      plCol.arc(dx, dy, 2.1, 0, Math.PI * 2);
      plCol.fill();
    }
  }
  const plainMat = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(plColC, 1, 20, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(plBumC, 1, 20, maxAniso)),
      bumpScale: 0.1,
      roughness: 0.94,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  // --- 8. WET MUD (organic alpha-feathered dark espresso mud puddle) ---
  const [muColC, muCol] = createCanvas(256);
  const [muRghC, muRgh] = createCanvas(256);
  {
    const r = makeSeededRand(808);
    muCol.clearRect(0, 0, 256, 256);
    muRgh.fillStyle = '#c8c8c8';
    muRgh.fillRect(0, 0, 256, 256);

    // Multi-lobed organic mud patch silhouette
    const lobes = [
      { x: 128, y: 128, rx: 90, ry: 68 },
      { x: 84, y: 112, rx: 56, ry: 42 },
      { x: 170, y: 140, rx: 58, ry: 44 },
      { x: 116, y: 162, rx: 54, ry: 36 },
      { x: 144, y: 92, rx: 48, ry: 34 },
    ];
    for (const lb of lobes) {
      const grad = muCol.createRadialGradient(lb.x, lb.y, lb.ry * 0.15, lb.x, lb.y, Math.max(lb.rx, lb.ry));
      grad.addColorStop(0, 'rgba(42,24,12,0.96)');
      grad.addColorStop(0.68, 'rgba(66,40,22,0.88)');
      grad.addColorStop(0.88, 'rgba(84,54,30,0.45)');
      grad.addColorStop(1, 'rgba(84,54,30,0)');
      muCol.fillStyle = grad;
      muCol.beginPath();
      muCol.ellipse(lb.x, lb.y, lb.rx, lb.ry, 0, 0, Math.PI * 2);
      muCol.fill();
    }
    // Grit & dark wet sheen speckles strictly inside the mud footprint
    for (let i = 0; i < 320; i++) {
      const ang = r() * Math.PI * 2;
      const rad = Math.sqrt(r()) * 78;
      const x = 128 + Math.cos(ang) * rad * 1.1;
      const y = 128 + Math.sin(ang) * rad * 0.85;
      muCol.fillStyle = r() < 0.5 ? 'rgba(26,14,6,0.55)' : 'rgba(94,62,36,0.42)';
      muCol.beginPath();
      muCol.arc(x, y, 1.8 + r() * 4.2, 0, Math.PI * 2);
      muCol.fill();
    }
    // Uniform rich dark wet-mud finish (no artificial bright oval sheen from overhead sky)
  }
  const mudMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(muColC, 1, 1, maxAniso)),
      transparent: true,
      depthWrite: false,
      roughness: 0.97,
      metalness: 0.0,
      envMapIntensity: 0.0,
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
    wg.addColorStop(0, '#2a6f8f');
    wg.addColorStop(0.5, '#3fa0bf');
    wg.addColorStop(1, '#235e7a');
    wvCol.fillStyle = wg;
    wvCol.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 95; i++) {
      const y = r() * 256;
      const x = r() * 256;
      wvCol.fillStyle = r() < 0.45 ? 'rgba(225,248,255,0.45)' : 'rgba(22,74,98,0.38)';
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

  // --- 10. VALLEY GRASS / MOSS / SCREE (512x512 albedo + bumpMap driven by slope vertexColors) ---
  const [vgColC, vgCol] = createCanvas(512);
  const [vgBumC, vgBum] = createCanvas(512);
  {
    const r = makeSeededRand(1010);
    vgCol.fillStyle = '#c8c8c0';
    vgCol.fillRect(0, 0, 512, 512);
    vgBum.fillStyle = '#808080';
    vgBum.fillRect(0, 0, 512, 512);
    // Neutral luminance grain so slope vertexColors control exact grass/moss/rock hue cleanly!
    drawNoiseDots(vgCol, 512, r, 4800, ['#a2a298', '#deded4', '#8e8e84', '#ecece4', '#b4b4aa'], 1.4, 5.2);
    drawNoiseDots(vgBum, 512, r, 4200, ['#555555', '#bbbbbb', '#777777', '#d8d8d8'], 1.2, 4.4);
    for (let i = 0; i < 650; i++) {
      const x = r() * 512;
      const y = r() * 512;
      const ang = r() * Math.PI * 2;
      const len = 5 + r() * 10;
      vgCol.strokeStyle = r() < 0.5 ? 'rgba(92,92,84,0.38)' : 'rgba(232,232,222,0.32)';
      vgCol.lineWidth = 1.2;
      vgCol.beginPath();
      vgCol.moveTo(x, y);
      vgCol.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      vgCol.stroke();
    }
  }
  const valleyMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(vgColC, 6, 20, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(vgBumC, 6, 20, maxAniso)),
      bumpScale: 0.22,
      roughness: 0.96,
      metalness: 0.0,
      vertexColors: true,
    }),
  );

  const [svColC, svCol] = createCanvas(512);
  const [svBumC, svBum] = createCanvas(512);
  {
    const r = makeSeededRand(1111);
    svCol.fillStyle = '#d4d8dc';
    svCol.fillRect(0, 0, 512, 512);
    svBum.fillStyle = '#808080';
    svBum.fillRect(0, 0, 512, 512);
    drawNoiseDots(svCol, 512, r, 4200, ['#f2f5f7', '#a6aeb4', '#8e959c', '#e4eaef'], 1.4, 5.2);
    drawNoiseDots(svBum, 512, r, 3800, ['#555555', '#cccccc', '#777777'], 1.2, 4.4);
  }
  const snowValleyMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(svColC, 5, 18, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(svBumC, 5, 18, maxAniso)),
      bumpScale: 0.22,
      roughness: 0.88,
      metalness: 0.02,
      vertexColors: true,
    }),
  );

  // Bark
  const [bkC, bk] = createCanvas(128);
  {
    const r = makeSeededRand(1212);
    bk.fillStyle = '#4c3422';
    bk.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 4) {
      bk.fillStyle = r() < 0.5 ? '#362214' : '#65452e';
      bk.fillRect(x, 0, 2 + r() * 2, 128);
    }
  }
  const barkMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(bkC, 1, 2, maxAniso)),
      roughness: 0.96,
      metalness: 0.0,
    }),
  );

  // Footbridge timber planks
  const [wdC, wd] = createCanvas(128);
  {
    const r = makeSeededRand(1313);
    wd.fillStyle = '#7e5838';
    wd.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      const shade = 100 + Math.floor(r() * 40);
      wd.fillStyle = `rgb(${shade + 24},${shade - 6},${shade - 32})`;
      wd.fillRect(0, y + 1, 128, 14);
      wd.fillStyle = '#332011';
      wd.fillRect(0, y, 128, 2);
    }
  }
  const woodMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(wdC, 1, 2, maxAniso)),
      roughness: 0.88,
      metalness: 0.0,
    }),
  );

  const chaletWoodMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(wdC, 2, 1, maxAniso)),
      color: 0xb98256,
      roughness: 0.86,
      metalness: 0.0,
    }),
  );

  const stoneMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rcColC, 2, 1, maxAniso)),
      color: 0xb7b0a5,
      roughness: 0.93,
      metalness: 0.02,
    }),
  );

  const rockMaterial = registerMat(
    new THREE.MeshStandardMaterial({
      map: registerTex(finalizeColorTex(rcColC, 1, 1, maxAniso)),
      bumpMap: registerTex(finalizeDataTex(rcBumC, 1, 1, maxAniso)),
      bumpScale: 0.08,
      color: 0xeae7e2,
      roughness: 0.89,
      metalness: 0.02,
      envMapIntensity: 0.34,
    }),
  );

  return {
    terrainMaterials: {
      route: routeMat,
      foret: forestMat,
      roche: rockLaneMat,
      neige: snowMat,
      montee: climbMat,
      descente: descentMat,
      plaine: plainMat,
    },
    mudMaterial,
    riverMaterial,
    riverTexture,
    trailAlbedo: trailGround.albedo,
    trailBump: trailGround.bump,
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
