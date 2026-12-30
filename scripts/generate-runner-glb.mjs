import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

// Minimal polyfill for GLTFExporter binary mode in Node.js
if (typeof globalThis.FileReader === 'undefined') {
  class NodeFileReader {
    result = null;
    onloadend = null;
    onerror = null;
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          if (typeof this.onloadend === 'function') this.onloadend({ target: this });
        })
        .catch((err) => {
          if (typeof this.onerror === 'function') this.onerror(err);
        });
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          if (typeof this.onloadend === 'function') this.onloadend({ target: this });
        })
        .catch((err) => {
          if (typeof this.onerror === 'function') this.onerror(err);
        });
    }
  }
  globalThis.FileReader = NodeFileReader;
}

const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');

/**
 * Helper to create a smooth anatomical tubular loft along cross-sectional rings.
 * Each ring defines { y, rx, rz, ox?, oz?, tiltX?, boneA, boneB, weightB }.
 * Uses shared ring vertices so shading is velvety smooth across joints (zero seams!).
 */
function buildSkinnedLoft(rings, radialSegs, boneIds, attachDir = null) {
  const positions = [];
  const uvs = [];
  const skinIndices = [];
  const skinWeights = [];
  const indices = [];

  for (let ri = 0; ri < rings.length; ri++) {
    const r = rings[ri];
    const vCoord = ri / Math.max(1, rings.length - 1);
    const ox = r.ox ?? 0;
    const oz = r.oz ?? 0;
    const wB = Math.max(0, Math.min(1, r.weightB ?? 0));
    const wA = 1 - wB;
    const bA = boneIds[r.boneA];
    const bB = boneIds[r.boneB ?? r.boneA];

    for (let si = 0; si <= radialSegs; si++) {
      const u = si / radialSegs;
      const ang = u * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      let x = ox + ca * r.rx;
      let y = r.y;
      let z = oz + sa * r.rz;

      if (r.bulgeFn) {
        const d = r.bulgeFn(ang);
        x += d.dx ?? 0;
        y += d.dy ?? 0;
        z += d.dz ?? 0;
      }

      positions.push(x, y, z);
      uvs.push(u, vCoord);
      skinIndices.push(bA, bB, 0, 0);
      skinWeights.push(wA, wB, 0, 0);
    }
  }

  const stride = radialSegs + 1;
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let si = 0; si < radialSegs; si++) {
      const a = ri * stride + si;
      const b = a + 1;
      const c = (ri + 1) * stride + si;
      const d = c + 1;
      // Outward winding (+cos, 0, +sin) when viewed from outside (+Y up)
      indices.push(a, c, b, b, c, d);
    }
  }

  // Optional caps at bottom (-Y) & top (+Y)
  if (attachDir === 'both' || attachDir === 'bottom') {
    const r0 = rings[0];
    const centerIdx = positions.length / 3;
    positions.push(r0.ox ?? 0, r0.y, r0.oz ?? 0);
    uvs.push(0.5, 0);
    skinIndices.push(boneIds[r0.boneA], boneIds[r0.boneB ?? r0.boneA], 0, 0);
    skinWeights.push(1 - (r0.weightB ?? 0), r0.weightB ?? 0, 0, 0);
    for (let si = 0; si < radialSegs; si++) {
      indices.push(centerIdx, si, si + 1);
    }
  }
  if (attachDir === 'both' || attachDir === 'top') {
    const lastR = rings[rings.length - 1];
    const base = (rings.length - 1) * stride;
    const centerIdx = positions.length / 3;
    positions.push(lastR.ox ?? 0, lastR.y, lastR.oz ?? 0);
    uvs.push(0.5, 1);
    skinIndices.push(boneIds[lastR.boneA], boneIds[lastR.boneB ?? lastR.boneA], 0, 0);
    skinWeights.push(1 - (lastR.weightB ?? 0), lastR.weightB ?? 0, 0, 0);
    for (let si = 0; si < radialSegs; si++) {
      indices.push(centerIdx, base + si + 1, base + si);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Merge multiple skinned BufferGeometries sharing the exact same attribute layout.
 */
function mergeSkinnedGeoms(geoms) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geoms) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : 0;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const si = new Uint16Array(totalVerts * 4);
  const sw = new Float32Array(totalVerts * 4);
  const idx = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of geoms) {
    const count = g.attributes.position.count;
    pos.set(g.attributes.position.array, vOff * 3);
    norm.set(g.attributes.normal.array, vOff * 3);
    uv.set(g.attributes.uv.array, vOff * 2);
    si.set(g.attributes.skinIndex.array, vOff * 4);
    sw.set(g.attributes.skinWeight.array, vOff * 4);
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k++) idx[iOff + k] = ix[k] + vOff;
    vOff += count;
    iOff += ix.length;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  merged.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  return merged;
}

/**
 * Convert a rigid BufferGeometry (box, sphere, lathe, etc.) to a single-bone skinned geometry.
 */
function rigidToSkinned(geom, boneIndex, matrix = null) {
  const g = geom.index ? geom.clone() : geom.clone();
  if (!g.index) {
    const count = g.attributes.position.count;
    const arr = Array.from({ length: count }, (_, i) => i);
    g.setIndex(arr);
  }
  if (matrix) g.applyMatrix4(matrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  const si = new Uint16Array(count * 4);
  const sw = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    si[i * 4] = boneIndex;
    sw[i * 4] = 1;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}

// =========================================================================
// 1. Build 16-Bone Athletic Humanoid Skeleton (facing -Z, height ~1.76m)
// =========================================================================
const bones = [];
const boneIds = {};
function makeBone(name, x, y, z, parent = null) {
  const b = new THREE.Bone();
  b.name = name;
  b.position.set(x, y, z);
  if (parent) parent.add(b);
  boneIds[name] = bones.length;
  bones.push(b);
  return b;
}

const hips = makeBone('Hips', 0, 0.94, 0);
const spine = makeBone('Spine', 0, 0.10, 0, hips);
const chest = makeBone('Chest', 0, 0.24, -0.01, spine);
const neck = makeBone('Neck', 0, 0.21, -0.01, chest);
const head = makeBone('Head', 0, 0.10, -0.01, neck);

const leftShoulder = makeBone('LeftShoulder', -0.20, 0.16, 0.0, chest);
const leftForeArm = makeBone('LeftForeArm', -0.025, -0.27, 0.0, leftShoulder);
const leftHand = makeBone('LeftHand', -0.01, -0.24, -0.015, leftForeArm);

const rightShoulder = makeBone('RightShoulder', 0.20, 0.16, 0.0, chest);
const rightForeArm = makeBone('RightForeArm', 0.025, -0.27, 0.0, rightShoulder);
const rightHand = makeBone('RightHand', 0.01, -0.24, -0.015, rightForeArm);

const leftUpLeg = makeBone('LeftUpLeg', -0.098, -0.04, 0.0, hips);
const leftLeg = makeBone('LeftLeg', 0, -0.43, 0.0, leftUpLeg);
const leftFoot = makeBone('LeftFoot', 0, -0.40, 0.0, leftLeg);

const rightUpLeg = makeBone('RightUpLeg', 0.098, -0.04, 0.0, hips);
const rightLeg = makeBone('RightLeg', 0, -0.43, 0.0, rightUpLeg);
const rightFoot = makeBone('RightFoot', 0, -0.40, 0.0, rightLeg);

const root = new THREE.Group();
root.name = 'TrailRunner';
root.add(hips);
root.updateMatrixWorld(true);

const skeleton = new THREE.Skeleton(bones);

// Helper to get world position of a bone in bind pose
const bWorld = (name) => {
  const v = new THREE.Vector3();
  bones[boneIds[name]].getWorldPosition(v);
  return v;
};

// =========================================================================
// 2. Sculpted Continuous Smooth-Weighted Meshes by Material Group
// =========================================================================
const skinParts = [];
const jerseyParts = [];
const shortsParts = [];
const sockParts = [];
const shoeUpperParts = [];
const shoeFoamParts = [];
const shoeSoleParts = [];
const hairParts = [];
const packParts = [];
const accentParts = [];

// --- SKIN: Head, Ears, Neck ---
const chestWorld = bWorld('Chest');
const neckW = bWorld('Neck');
const headW = bWorld('Head');
skinParts.push(
  buildSkinnedLoft(
    [
      { y: chestWorld.y + 0.14, rx: 0.074, rz: 0.070, boneA: 'Chest', boneB: 'Neck', weightB: 0.45 },
      { y: neckW.y, rx: 0.056, rz: 0.054, boneA: 'Neck', boneB: 'Head', weightB: 0.25 },
      { y: headW.y - 0.02, rx: 0.054, rz: 0.054, boneA: 'Neck', boneB: 'Head', weightB: 0.72 },
      { y: headW.y + 0.04, rx: 0.076, rz: 0.088, oz: -0.015, boneA: 'Head' },
    ],
    12,
    boneIds,
  ),
);
// Cranium & sculpted jaw/face
{
  const hg = new THREE.SphereGeometry(0.112, 18, 16);
  const pos = hg.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Elongate vertically, subtly taper chin forward-down
    y *= 1.12;
    if (y < 0) {
      const t = Math.min(1, -y / 0.12);
      x *= 1 - t * 0.22;
      if (z < 0) z *= 1 + t * 0.06;
    }
    pos.setXYZ(i, x, y, z);
  }
  hg.computeVertexNormals();
  const hm = new THREE.Matrix4().makeTranslation(headW.x, headW.y + 0.10, headW.z - 0.005);
  skinParts.push(rigidToSkinned(hg, boneIds.Head, hm));
  // Subtle ears
  for (const s of [-1, 1]) {
    const ear = new THREE.SphereGeometry(0.024, 8, 8);
    const em = new THREE.Matrix4()
      .makeTranslation(headW.x + s * 0.110, headW.y + 0.095, headW.z + 0.008)
      .scale(new THREE.Vector3(0.55, 1.15, 0.78));
    skinParts.push(rigidToSkinned(ear, boneIds.Head, em));
  }
}

// --- HAIR: Sculpted Hair Cap + Athletic Ponytail (toggled per runner in engine if desired) ---
{
  const hairG = new THREE.SphereGeometry(0.118, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  hairG.scale(1.01, 1.13, 1.04);
  const hm = new THREE.Matrix4()
    .makeTranslation(headW.x, headW.y + 0.112, headW.z + 0.006)
    .multiply(new THREE.Matrix4().makeRotationX(0.28));
  hairParts.push(rigidToSkinned(hairG, boneIds.Head, hm));
  // Back hair nape volume
  const napeG = new THREE.SphereGeometry(0.092, 14, 10);
  const nm = new THREE.Matrix4()
    .makeTranslation(headW.x, headW.y + 0.065, headW.z + 0.056)
    .scale(new THREE.Vector3(0.95, 0.92, 0.68));
  hairParts.push(rigidToSkinned(napeG, boneIds.Head, nm));
}

// --- JERSEY: Continuous Smooth Athletic Fitted Torso & Raglan Sleeves ---
const hipsW = bWorld('Hips');
const spineW = bWorld('Spine');
const chestW = bWorld('Chest');
jerseyParts.push(
  buildSkinnedLoft(
    [
      { y: hipsW.y + 0.04, rx: 0.146, rz: 0.105, boneA: 'Hips', boneB: 'Spine', weightB: 0.45 },
      { y: spineW.y + 0.02, rx: 0.148, rz: 0.106, boneA: 'Spine', boneB: 'Chest', weightB: 0.15 },
      { y: spineW.y + 0.13, rx: 0.165, rz: 0.116, boneA: 'Spine', boneB: 'Chest', weightB: 0.55 },
      { y: chestW.y + 0.02, rx: 0.192, rz: 0.128, boneA: 'Chest' },
      { y: chestW.y + 0.12, rx: 0.212, rz: 0.122, boneA: 'Chest' },
      { y: chestW.y + 0.195, rx: 0.165, rz: 0.098, boneA: 'Chest', boneB: 'Neck', weightB: 0.18 },
      { y: chestW.y + 0.215, rx: 0.082, rz: 0.072, boneA: 'Chest', boneB: 'Neck', weightB: 0.4 },
    ],
    18,
    boneIds,
    'both',
  ),
);
// Subtle shoulder sleeve caps blended smoothly onto LeftShoulder / RightShoulder
for (const side of [-1, 1]) {
  const shName = side < 0 ? 'LeftShoulder' : 'RightShoulder';
  const shW = bWorld(shName);
  jerseyParts.push(
    buildSkinnedLoft(
      [
        { y: shW.y - 0.125, rx: 0.056, rz: 0.056, ox: shW.x + side * 0.015, oz: shW.z, boneA: shName },
        { y: shW.y - 0.085, rx: 0.062, rz: 0.061, ox: shW.x + side * 0.010, oz: shW.z, boneA: shName },
        { y: shW.y - 0.035, rx: 0.067, rz: 0.066, ox: shW.x + side * 0.004, oz: shW.z, boneA: shName, boneB: 'Chest', weightB: 0.15 },
        { y: shW.y + 0.015, rx: 0.066, rz: 0.064, ox: shW.x - side * 0.010, oz: shW.z, boneA: shName, boneB: 'Chest', weightB: 0.45 },
        { y: shW.y + 0.042, rx: 0.046, rz: 0.046, ox: shW.x - side * 0.028, oz: shW.z, boneA: 'Chest' },
      ],
      16,
      boneIds,
      'top',
    ),
  );
}

// --- CONTINUOUS SMOOTH-SKINNED ARMS (Shoulder -> Dense Elbow Blend -> Forearm -> Wrist -> Hand) ---
for (const side of [-1, 1]) {
  const shName = side < 0 ? 'LeftShoulder' : 'RightShoulder';
  const elName = side < 0 ? 'LeftForeArm' : 'RightForeArm';
  const haName = side < 0 ? 'LeftHand' : 'RightHand';
  const shW = bWorld(shName);
  const elW = bWorld(elName);
  const haW = bWorld(haName);
  const lerpX = (y) => {
    if (y >= elW.y) {
      const t = (y - elW.y) / Math.max(0.001, shW.y - elW.y);
      return THREE.MathUtils.lerp(elW.x, shW.x, t);
    }
    const t = (elW.y - y) / Math.max(0.001, elW.y - haW.y);
    return THREE.MathUtils.lerp(elW.x, haW.x, t);
  };
  skinParts.push(
    buildSkinnedLoft(
      [
        { y: haW.y - 0.042, rx: 0.022, rz: 0.028, ox: haW.x, oz: haW.z - 0.012, boneA: haName },
        { y: haW.y - 0.005, rx: 0.029, rz: 0.036, ox: haW.x, oz: haW.z - 0.006, boneA: haName },
        { y: haW.y + 0.038, rx: 0.030, rz: 0.032, ox: haW.x, oz: haW.z, boneA: elName, boneB: haName, weightB: 0.32 },
        { y: elW.y - 0.12, rx: 0.043, rz: 0.043, ox: lerpX(elW.y - 0.12), oz: elW.z, boneA: elName },
        { y: elW.y - 0.06, rx: 0.046, rz: 0.045, ox: lerpX(elW.y - 0.06), oz: elW.z, boneA: shName, boneB: elName, weightB: 0.90 },
        { y: elW.y - 0.025, rx: 0.044, rz: 0.044, ox: lerpX(elW.y - 0.025), oz: elW.z, boneA: shName, boneB: elName, weightB: 0.72 },
        { y: elW.y, rx: 0.044, rz: 0.043, ox: elW.x, oz: elW.z, boneA: shName, boneB: elName, weightB: 0.50 },
        { y: elW.y + 0.028, rx: 0.045, rz: 0.045, ox: lerpX(elW.y + 0.028), oz: elW.z, boneA: shName, boneB: elName, weightB: 0.28 },
        { y: elW.y + 0.065, rx: 0.049, rz: 0.049, ox: lerpX(elW.y + 0.065), oz: shW.z, boneA: shName, boneB: elName, weightB: 0.10 },
        { y: elW.y + 0.14, rx: 0.052, rz: 0.053, ox: lerpX(elW.y + 0.14), oz: shW.z, boneA: shName },
        { y: shW.y - 0.06, rx: 0.054, rz: 0.054, ox: shW.x + side * 0.006, oz: shW.z, boneA: shName },
      ],
      16,
      boneIds,
      'bottom',
    ),
  );
}

// --- SHORTS: Rounded Continuous Pelvis + Tailored Athletic Thigh Cuffs ---
shortsParts.push(
  buildSkinnedLoft(
    [
      { y: hipsW.y - 0.092, rx: 0.158, rz: 0.110, boneA: 'Hips' },
      { y: hipsW.y - 0.050, rx: 0.172, rz: 0.122, boneA: 'Hips' },
      { y: hipsW.y + 0.005, rx: 0.168, rz: 0.118, boneA: 'Hips' },
      { y: hipsW.y + 0.058, rx: 0.150, rz: 0.108, boneA: 'Hips', boneB: 'Spine', weightB: 0.25 },
    ],
    20,
    boneIds,
    'both',
  ),
);
for (const side of [-1, 1]) {
  const ulName = side < 0 ? 'LeftUpLeg' : 'RightUpLeg';
  const ulW = bWorld(ulName);
  shortsParts.push(
    buildSkinnedLoft(
      [
        { y: ulW.y - 0.205, rx: 0.088, rz: 0.088, ox: ulW.x, oz: 0, boneA: ulName },
        { y: ulW.y - 0.14, rx: 0.096, rz: 0.096, ox: ulW.x, oz: 0, boneA: ulName },
        { y: ulW.y - 0.06, rx: 0.102, rz: 0.100, ox: ulW.x * 0.96, oz: 0, boneA: 'Hips', boneB: ulName, weightB: 0.78 },
        { y: ulW.y + 0.015, rx: 0.098, rz: 0.098, ox: ulW.x * 0.90, oz: 0, boneA: 'Hips', boneB: ulName, weightB: 0.45 },
      ],
      16,
      boneIds,
    ),
  );
}

// --- CONTINUOUS SMOOTH-SKINNED LEGS (Upper Quad -> Dense Knee Blend -> Sculpted Calf -> Ankle) ---
for (const side of [-1, 1]) {
  const ulName = side < 0 ? 'LeftUpLeg' : 'RightUpLeg';
  const lgName = side < 0 ? 'LeftLeg' : 'RightLeg';
  const ftName = side < 0 ? 'LeftFoot' : 'RightFoot';
  const ulW = bWorld(ulName);
  const lgW = bWorld(lgName);
  const ftW = bWorld(ftName);

  skinParts.push(
    buildSkinnedLoft(
      [
        { y: ftW.y + 0.08, rx: 0.041, rz: 0.043, ox: ulW.x, oz: 0, boneA: lgName, boneB: ftName, weightB: 0.2 },
        { y: ftW.y + 0.19, rx: 0.058, rz: 0.062, ox: ulW.x, oz: 0.010, boneA: lgName },
        { y: ftW.y + 0.29, rx: 0.070, rz: 0.073, ox: ulW.x, oz: 0.012, boneA: lgName },
        { y: lgW.y - 0.07, rx: 0.065, rz: 0.066, ox: ulW.x, oz: 0.005, boneA: lgName },
        { y: lgW.y - 0.028, rx: 0.062, rz: 0.063, ox: ulW.x, oz: 0.000, boneA: ulName, boneB: lgName, weightB: 0.80 },
        { y: lgW.y, rx: 0.061, rz: 0.062, ox: ulW.x, oz: -0.004, boneA: ulName, boneB: lgName, weightB: 0.50 },
        { y: lgW.y + 0.028, rx: 0.064, rz: 0.065, ox: ulW.x, oz: -0.006, boneA: ulName, boneB: lgName, weightB: 0.22 },
        { y: lgW.y + 0.08, rx: 0.071, rz: 0.073, ox: ulW.x, oz: -0.004, boneA: ulName },
        { y: lgW.y + 0.16, rx: 0.079, rz: 0.081, ox: ulW.x, oz: -0.002, boneA: ulName },
        { y: ulW.y - 0.16, rx: 0.086, rz: 0.087, ox: ulW.x, oz: 0, boneA: ulName },
      ],
      16,
      boneIds,
    ),
  );

  // Athletic crew sock
  sockParts.push(
    buildSkinnedLoft(
      [
        { y: ftW.y + 0.005, rx: 0.042, rz: 0.046, ox: ulW.x, oz: 0, boneA: ftName },
        { y: ftW.y + 0.065, rx: 0.044, rz: 0.047, ox: ulW.x, oz: 0, boneA: lgName, boneB: ftName, weightB: 0.35 },
        { y: ftW.y + 0.12, rx: 0.048, rz: 0.050, ox: ulW.x, oz: 0.002, boneA: lgName },
      ],
      14,
      boneIds,
      'both',
    ),
  );

  // Sculpted Trail-Running Shoe (rounded toe box facing -Z, rockered heel, EVA midsole, lugged sole)
  const buildShoeLayer = (wScale, h, yCenter, zShift, extraLen = 1.0) => {
    const sg = new THREE.SphereGeometry(0.062, 14, 10);
    const sp = sg.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      let x = sp.getX(i) * wScale;
      let y = sp.getY(i) * h;
      let z = sp.getZ(i) * 2.15 * extraLen;
      // Flatten underside and subtly rocket toe (-Z) up!
      if (y < 0) y *= 0.35;
      if (z < -0.05) {
        y += (-z - 0.05) * 0.22;
        x *= 0.88;
      }
      if (z > 0.04) x *= 0.84;
      sp.setXYZ(i, x, y, z);
    }
    sg.computeVertexNormals();
    const sm = new THREE.Matrix4().makeTranslation(ulW.x, yCenter, zShift);
    return rigidToSkinned(sg, boneIds[ftName], sm);
  };

  shoeSoleParts.push(buildShoeLayer(1.06, 0.34, ftW.y - 0.048, -0.046, 1.05));
  shoeFoamParts.push(buildShoeLayer(1.02, 0.42, ftW.y - 0.032, -0.046, 1.03));
  shoeUpperParts.push(buildShoeLayer(0.92, 0.88, ftW.y - 0.004, -0.042, 0.96));
}

// --- HYDRATION VEST / PACK (Contoured trail vest attached cleanly to Chest) ---
{
  const packG = new THREE.BoxGeometry(0.25, 0.32, 0.09, 4, 4, 2);
  const pp = packG.attributes.position;
  for (let i = 0; i < pp.count; i++) {
    let x = pp.getX(i);
    let y = pp.getY(i);
    let z = pp.getZ(i);
    const nx = x / 0.125;
    const ny = y / 0.16;
    const bulge = Math.max(0, 1 - (nx * nx * 0.55 + ny * ny * 0.35));
    z *= 0.58 + bulge * 0.58;
    // Narrow upper shoulders like an ergonomic trail vest
    if (y > 0.04) x *= 1 - ((y - 0.04) / 0.12) * 0.22;
    pp.setXYZ(i, x, y, z);
  }
  packG.computeVertexNormals();
  const pm = new THREE.Matrix4().makeTranslation(0, chestW.y + 0.03, 0.145);
  packParts.push(rigidToSkinned(packG, boneIds.Chest, pm));

  // Shoulder straps curving over collarbones
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.105, chestW.y - 0.12, 0.115),
      new THREE.Vector3(s * 0.11, chestW.y + 0.15, 0.095),
      new THREE.Vector3(s * 0.105, chestW.y + 0.215, -0.015),
      new THREE.Vector3(s * 0.098, chestW.y + 0.02, -0.115),
    ]);
    const stG = new THREE.TubeGeometry(curve, 12, 0.019, 6, false);
    packParts.push(rigidToSkinned(stG, boneIds.Chest));
  }

  // Twin vertical + horizontal reflective trail safety trims on pack rear (+Z facing chase camera)
  const refH = new THREE.BoxGeometry(0.155, 0.016, 0.012);
  accentParts.push(rigidToSkinned(refH, boneIds.Chest, new THREE.Matrix4().makeTranslation(0, chestW.y - 0.068, 0.188)));
  for (const s of [-1, 1]) {
    const refV = new THREE.BoxGeometry(0.014, 0.14, 0.012);
    accentParts.push(
      rigidToSkinned(refV, boneIds.Chest, new THREE.Matrix4().makeTranslation(s * 0.066, chestW.y + 0.02, 0.185)),
    );
  }
}

// =========================================================================
// 3. Assemble Multi-Material SkinnedMeshes
// =========================================================================
function addSkinned(name, geoms, colorHex, roughness, metalness = 0.0) {
  const mat = new THREE.MeshStandardMaterial({
    name: `${name}Mat`,
    color: colorHex,
    roughness,
    metalness,
  });
  const mesh = new THREE.SkinnedMesh(mergeSkinnedGeoms(geoms), mat);
  mesh.name = name;
  mesh.bind(skeleton);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
  return mesh;
}

addSkinned('Skin', skinParts, 0xe4b393, 0.56, 0.0);
addSkinned('Jersey', jerseyParts, 0xd9532f, 0.84, 0.0);
addSkinned('Shorts', shortsParts, 0x1a2228, 0.86, 0.0);
addSkinned('Socks', sockParts, 0xf1f5f9, 0.92, 0.0);
addSkinned('Shoes', shoeUpperParts, 0xd9532f, 0.62, 0.05);
addSkinned('ShoeFoam', shoeFoamParts, 0xf8fafc, 0.78, 0.0);
addSkinned('ShoeSole', shoeSoleParts, 0x181e24, 0.94, 0.02);
addSkinned('Hair', hairParts, 0x2e1f16, 0.72, 0.02);
addSkinned('Pack', packParts, 0x1e2830, 0.76, 0.06);
addSkinned('Accent', accentParts, 0xe2e8f0, 0.25, 0.78);

// =========================================================================
// 4. Biomechanical Keyframed AnimationClips (Run, Walk, Idle)
// =========================================================================
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'XYZ');
function quatVals(angles) {
  const out = [];
  for (const [rx, ry, rz] of angles) {
    e.set(rx, ry, rz, 'XYZ');
    q.setFromEuler(e);
    out.push(q.x, q.y, q.z, q.w);
  }
  return out;
}

// Helper to build a seamless looping clip
function makeLocomotionClip(name, duration, samples, cfg) {
  const times = [];
  const hipsPos = [];
  const hipsRot = [];
  const spineRot = [];
  const chestRot = [];
  const neckRot = [];
  const headRot = [];
  const lUpRot = [];
  const lKneeRot = [];
  const lFootRot = [];
  const rUpRot = [];
  const rKneeRot = [];
  const rFootRot = [];
  const lShRot = [];
  const lElRot = [];
  const rShRot = [];
  const rElRot = [];

  for (let i = 0; i <= samples; i++) {
    const f = i / samples;
    const t = f * duration;
    const ph = f * Math.PI * 2;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    times.push(t);

    // Double-frequency vertical CG bounce (lowest at mid-stance, highest in flight!)
    const hy = cfg.hipBaseY + Math.cos(ph * 2 - 0.35) * cfg.bounceAmp;
    const hx = s * cfg.latSway;
    hipsPos.push(hx, hy, 0);

    // Pelvic twist & slight hip drop
    hipsRot.push([0.02, -s * cfg.hipTwist, s * cfg.hipDrop]);

    // Athletic forward lean & counter-rotating shoulders
    spineRot.push([-cfg.lean * 0.55, s * cfg.torsoTwist * 0.6, -s * cfg.hipDrop * 0.6]);
    chestRot.push([-cfg.lean * 0.45, s * cfg.torsoTwist * 0.8, 0]);
    neckRot.push([cfg.lean * 0.45, -s * cfg.torsoTwist * 0.5, 0]);
    headRot.push([cfg.lean * 0.45 + Math.cos(ph * 2) * 0.02, 0, 0]);

    // Legs (facing -Z: negative X rotates thigh FORWARD, positive X bends knee BACK!)
    const lHip = -s * cfg.legSwing - cfg.hipOffset;
    const rHip = s * cfg.legSwing - cfg.hipOffset;
    lUpRot.push([lHip, 0, 0]);
    rUpRot.push([rHip, 0, 0]);

    // Realistic asymmetric knee flexion: high heel kick during swing, softer landing bend
    const lSwing = Math.max(0, s);
    const lContact = Math.max(0, -c) * 0.28;
    const rSwing = Math.max(0, -s);
    const rContact = Math.max(0, c) * 0.28;
    lKneeRot.push([cfg.kneeBase + lSwing * cfg.kneeSwing + lContact * cfg.kneeSwing * 0.45, 0, 0]);
    rKneeRot.push([cfg.kneeBase + rSwing * cfg.kneeSwing + rContact * cfg.kneeSwing * 0.45, 0, 0]);

    // Ankle plantarflexion on push-off & dorsiflexion before strike
    lFootRot.push([s * cfg.ankleSwing - 0.04, 0, 0]);
    rFootRot.push([-s * cfg.ankleSwing - 0.04, 0, 0]);

    // Opposite athletic arm drive with dynamic elbow pump
    lShRot.push([s * cfg.armSwing, 0.06, -0.09]);
    rShRot.push([-s * cfg.armSwing, -0.06, 0.09]);
    lElRot.push([-(cfg.elbowBase + Math.max(0, -s) * cfg.elbowPump), 0, 0.14]);
    rElRot.push([-(cfg.elbowBase + Math.max(0, s) * cfg.elbowPump), 0, -0.14]);
  }

  return new THREE.AnimationClip(name, duration, [
    new THREE.VectorKeyframeTrack('Hips.position', times, hipsPos),
    new THREE.QuaternionKeyframeTrack('Hips.quaternion', times, quatVals(hipsRot)),
    new THREE.QuaternionKeyframeTrack('Spine.quaternion', times, quatVals(spineRot)),
    new THREE.QuaternionKeyframeTrack('Chest.quaternion', times, quatVals(chestRot)),
    new THREE.QuaternionKeyframeTrack('Neck.quaternion', times, quatVals(neckRot)),
    new THREE.QuaternionKeyframeTrack('Head.quaternion', times, quatVals(headRot)),
    new THREE.QuaternionKeyframeTrack('LeftUpLeg.quaternion', times, quatVals(lUpRot)),
    new THREE.QuaternionKeyframeTrack('LeftLeg.quaternion', times, quatVals(lKneeRot)),
    new THREE.QuaternionKeyframeTrack('LeftFoot.quaternion', times, quatVals(lFootRot)),
    new THREE.QuaternionKeyframeTrack('RightUpLeg.quaternion', times, quatVals(rUpRot)),
    new THREE.QuaternionKeyframeTrack('RightLeg.quaternion', times, quatVals(rKneeRot)),
    new THREE.QuaternionKeyframeTrack('RightFoot.quaternion', times, quatVals(rFootRot)),
    new THREE.QuaternionKeyframeTrack('LeftShoulder.quaternion', times, quatVals(lShRot)),
    new THREE.QuaternionKeyframeTrack('LeftForeArm.quaternion', times, quatVals(lElRot)),
    new THREE.QuaternionKeyframeTrack('RightShoulder.quaternion', times, quatVals(rShRot)),
    new THREE.QuaternionKeyframeTrack('RightForeArm.quaternion', times, quatVals(rElRot)),
  ]);
}

const runClip = makeLocomotionClip('Run', 0.68, 24, {
  hipBaseY: 0.925,
  bounceAmp: 0.044,
  latSway: 0.016,
  hipTwist: 0.16,
  hipDrop: 0.065,
  torsoTwist: 0.18,
  lean: 0.21,
  legSwing: 0.72,
  hipOffset: 0.08,
  kneeBase: 0.14,
  kneeSwing: 1.32,
  ankleSwing: 0.36,
  armSwing: 0.68,
  elbowBase: 1.38,
  elbowPump: 0.38,
});

const walkClip = makeLocomotionClip('Walk', 1.08, 20, {
  hipBaseY: 0.935,
  bounceAmp: 0.018,
  latSway: 0.022,
  hipTwist: 0.09,
  hipDrop: 0.045,
  torsoTwist: 0.09,
  lean: 0.06,
  legSwing: 0.38,
  hipOffset: 0.02,
  kneeBase: 0.06,
  kneeSwing: 0.62,
  ankleSwing: 0.22,
  armSwing: 0.34,
  elbowBase: 0.56,
  elbowPump: 0.22,
});

const idleClip = makeLocomotionClip('Idle', 2.0, 12, {
  hipBaseY: 0.94,
  bounceAmp: 0.005,
  latSway: 0.003,
  hipTwist: 0.01,
  hipDrop: 0.01,
  torsoTwist: 0.01,
  lean: 0.02,
  legSwing: 0.0,
  hipOffset: 0.0,
  kneeBase: 0.04,
  kneeSwing: 0.0,
  ankleSwing: 0.0,
  armSwing: 0.02,
  elbowBase: 0.24,
  elbowPump: 0.02,
});

// =========================================================================
// 5. Export Binary glTF 2.0 (.glb) to /public/models/runner.glb
// =========================================================================
const exporter = new GLTFExporter();
const outDir = path.resolve(process.cwd(), 'public/models');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'runner.glb');

exporter.parse(
  root,
  (result) => {
    if (result instanceof ArrayBuffer) {
      const buf = Buffer.from(result);
      fs.writeFileSync(outPath, buf);
      console.log(`Generated ${outPath} (${(buf.byteLength / 1024).toFixed(1)} KB), bones=${bones.length}, clips=3`);
    } else {
      throw new Error('Expected binary ArrayBuffer from GLTFExporter');
    }
  },
  (err) => {
    console.error('GLTF export failed:', err);
    process.exit(1);
  },
  { binary: true, animations: [runClip, walkClip, idleClip] },
);
