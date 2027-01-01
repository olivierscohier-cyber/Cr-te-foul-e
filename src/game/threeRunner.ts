import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export interface RunnerGLTFTemplate {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

export interface Runner3DOptions {
  jerseyColor: string;
  shortsColor: string;
  skinColor: string;
  hairColor: string;
  shoeAccent: string;
  packColor?: string;
  bibText: string;
  isPlayer: boolean;
  longHair: boolean;
  gender?: 'male' | 'female';
  hatColor?: string | null;
  hasPack: boolean;
  isVestPack?: boolean;
  hasHeadphones?: boolean;
  hasWatch?: boolean;
  buildScale?: number;
  buildWidthScale?: number;
  buildDepthScale?: number;
  initialPhaseOffset?: number;
}

export const CROSSFADE_DURATION_SEC = 0.35;

export interface Runner3DRig {
  root: THREE.Group;
  hipsPivot: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  ponytailPivot: THREE.Group | null;
  leftThigh: THREE.Group;
  leftKnee: THREE.Group;
  rightThigh: THREE.Group;
  rightKnee: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  auraRing: THREE.Mesh | null;
  isGltf?: boolean;
  gender?: 'male' | 'female';
  update?: (delta: number, speedKmh: number) => void;
  updateAnimation?: (
    dt: number,
    speedKmh: number,
    walking: boolean,
    slope: number,
    boostActive: boolean,
    hydroActive: boolean,
    curveLean?: number,
  ) => void;
  updateIdle?: (dt: number, elapsedSec: number) => void;
  triggerStumble?: () => void;
  triggerVictory?: (distanceKm: number, totalDistanceKm: number, rank?: number) => boolean;
  setHasWon?: (won: boolean) => void;
  getHasWon?: () => boolean;
  getAnimState?: () => 'idle' | 'walk' | 'jog' | 'stumble' | 'victory';
  updatePose: (
    phase: number,
    walking: boolean,
    slope: number,
    boostActive: boolean,
    hydroActive: boolean,
    curveLean?: number,
  ) => void;
  dispose: () => void;
}

export function createBibTexture(bibText: string, accentHex = '#d9532f'): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 160);
  // Colored top and bottom sponsor/team bands matching runner's unique palette
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 256, 38);
  ctx.fillRect(0, 142, 256, 18);
  // High-contrast label text on header band
  const col = new THREE.Color(accentHex);
  const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
  ctx.fillStyle = lum > 0.62 ? '#11171a' : '#ffffff';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CRÊTE & FOULÉE', 128, 19);
  // Crisp large race bib number
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(bibText, 128, 92);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 154);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Pre-build shared sculpted anatomical limb geometries so 40+ runners run effortlessly at 60fps
let sharedGeoms: {
  thigh: THREE.LatheGeometry;
  calf: THREE.LatheGeometry;
  torso: THREE.LatheGeometry;
  upperArm: THREE.CapsuleGeometry;
  foreArm: THREE.CapsuleGeometry;
  shoeBody: THREE.BoxGeometry;
  shoeSole: THREE.BoxGeometry;
  sock: THREE.CylinderGeometry;
  head: THREE.SphereGeometry;
  hairCap: THREE.SphereGeometry;
  ponytail: THREE.LatheGeometry;
  shadowDisc: THREE.CircleGeometry;
} | null = null;

function getSharedGeoms() {
  if (sharedGeoms) return sharedGeoms;

  // Sculpted quad thigh profile (narrow at knee y=-0.42, fuller near hip y=0)
  const thighPts = [
    new THREE.Vector2(0.056, -0.42),
    new THREE.Vector2(0.072, -0.32),
    new THREE.Vector2(0.088, -0.18),
    new THREE.Vector2(0.095, -0.05),
    new THREE.Vector2(0.082, 0.02),
  ];
  // Sculpted calf muscle tapering gracefully into Achilles & ankle
  const calfPts = [
    new THREE.Vector2(0.036, -0.40),
    new THREE.Vector2(0.044, -0.30),
    new THREE.Vector2(0.068, -0.18),
    new THREE.Vector2(0.066, -0.08),
    new THREE.Vector2(0.054, 0.0),
  ];
  // Athletic tapered torso (waist at y=0, chest/shoulders at y=0.52)
  const torsoPts = [
    new THREE.Vector2(0.13, 0.0),
    new THREE.Vector2(0.14, 0.14),
    new THREE.Vector2(0.165, 0.30),
    new THREE.Vector2(0.19, 0.44),
    new THREE.Vector2(0.15, 0.52),
    new THREE.Vector2(0.06, 0.54),
  ];
  // Tapered ponytail
  const ponyPts = [
    new THREE.Vector2(0.008, -0.26),
    new THREE.Vector2(0.036, -0.18),
    new THREE.Vector2(0.045, -0.08),
    new THREE.Vector2(0.030, 0.0),
  ];

  sharedGeoms = {
    thigh: new THREE.LatheGeometry(thighPts, 10),
    calf: new THREE.LatheGeometry(calfPts, 10),
    torso: new THREE.LatheGeometry(torsoPts, 12),
    upperArm: new THREE.CapsuleGeometry(0.046, 0.19, 4, 8),
    foreArm: new THREE.CapsuleGeometry(0.036, 0.18, 4, 8),
    shoeBody: new THREE.BoxGeometry(0.105, 0.068, 0.24),
    shoeSole: new THREE.BoxGeometry(0.112, 0.026, 0.255),
    sock: new THREE.CylinderGeometry(0.044, 0.039, 0.095, 10),
    head: new THREE.SphereGeometry(0.118, 14, 12),
    hairCap: new THREE.SphereGeometry(0.123, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    ponytail: new THREE.LatheGeometry(ponyPts, 8),
    shadowDisc: new THREE.CircleGeometry(0.46, 16),
  };
  return sharedGeoms;
}

export function createRunner3D(opts: Runner3DOptions, castShadow: boolean): Runner3DRig {
  const g = getSharedGeoms();
  const root = new THREE.Group();
  const scale = opts.buildScale ?? 1.0;
  const widthScale = opts.buildWidthScale ?? 1.0;
  const depthScale = opts.buildDepthScale ?? 1.0;
  root.scale.set(scale * widthScale, scale, scale * depthScale);

  const localMaterials: THREE.Material[] = [];
  const localGeoms: THREE.BufferGeometry[] = [];
  const localTextures: THREE.Texture[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMaterials.push(m);
    return m;
  };
  const trackGeom = <T extends THREE.BufferGeometry>(gm: T): T => {
    localGeoms.push(gm);
    return gm;
  };

  // Distinct PBR roughness/metalness contrast across skin, athletic fabric, EVA foam, rubber sole, and metal trim
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.skinColor, roughness: 0.56, metalness: 0.0 }));
  const jerseyMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.jerseyColor, roughness: 0.84, metalness: 0.0 }));
  const shortsMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.shortsColor, roughness: 0.86, metalness: 0.0 }));
  const sockMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.92, metalness: 0.0 }));
  const shoeUpperMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.shoeAccent, roughness: 0.64, metalness: 0.04 }));
  const shoeFoamMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.78, metalness: 0.0 }));
  const shoeSoleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.94, metalness: 0.02 }));
  const hairMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.hairColor, roughness: 0.7, metalness: 0.02 }));
  const packMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.isPlayer ? 0x1b262e : 0x2c3740, roughness: 0.78, metalness: 0.04 }));
  const reflectMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.24, metalness: 0.72 }));

  const addShadow = (mesh: THREE.Mesh) => {
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  };

  // Soft contact shadow grounded at y = 0.02 with smooth radial fade
  let shTex: THREE.Texture;
  if (typeof document !== 'undefined') {
    const shCanvas = document.createElement('canvas');
    shCanvas.width = 64;
    shCanvas.height = 64;
    const shCtx = shCanvas.getContext('2d')!;
    const shGrad = shCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    shGrad.addColorStop(0, 'rgba(11,18,21,0.48)');
    shGrad.addColorStop(0.55, 'rgba(11,18,21,0.22)');
    shGrad.addColorStop(1, 'rgba(11,18,21,0)');
    shCtx.fillStyle = shGrad;
    shCtx.fillRect(0, 0, 64, 64);
    shTex = new THREE.CanvasTexture(shCanvas);
  } else {
    shTex = new THREE.DataTexture(new Uint8Array([11, 18, 21, 120]), 1, 1);
    shTex.needsUpdate = true;
  }
  localTextures.push(shTex);

  const shadowMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: shTex,
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.0,
      transparent: true,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(g.shadowDisc, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  // Boost / hydration ground aura ring on player
  let auraRing: THREE.Mesh | null = null;
  if (opts.isPlayer) {
    const auraGeom = trackGeom(new THREE.RingGeometry(0.42, 0.52, 28));
    const auraMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4a261,
        emissive: 0xf4a261,
        emissiveIntensity: 1.1,
        roughness: 0.6,
        metalness: 0.0,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    auraRing = new THREE.Mesh(auraGeom, auraMat);
    auraRing.rotation.x = -Math.PI / 2;
    auraRing.position.y = 0.04;
    root.add(auraRing);
  }

  // Hips / Pelvis pivot (center height ~0.92m above ground)
  const hipsPivot = new THREE.Group();
  hipsPivot.position.y = 0.92;
  root.add(hipsPivot);

  const pelvisMesh = addShadow(new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.155, 0.145, 0.18, 12)), shortsMat));
  pelvisMesh.scale.set(1.12, 1, 0.8);
  pelvisMesh.position.y = -0.02;
  hipsPivot.add(pelvisMesh);

  // Helper to build a sculpted articulated leg
  const buildLeg = (side: -1 | 1) => {
    const thighPivot = new THREE.Group();
    thighPivot.position.set(side * 0.105, -0.04, 0);
    hipsPivot.add(thighPivot);

    // Shorts leg cuff
    const shortLeg = addShadow(new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.095, 0.092, 0.21, 10)), shortsMat));
    shortLeg.position.y = -0.09;
    thighPivot.add(shortLeg);

    // Reflective side hem trim
    const trim = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.012, 0.05, 0.02)), reflectMat);
    trim.position.set(side * 0.092, -0.17, 0.03);
    thighPivot.add(trim);

    const thighMesh = addShadow(new THREE.Mesh(g.thigh, skinMat));
    thighPivot.add(thighMesh);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.42, 0);
    thighPivot.add(kneePivot);

    const calfMesh = addShadow(new THREE.Mesh(g.calf, skinMat));
    kneePivot.add(calfMesh);

    const sockMesh = addShadow(new THREE.Mesh(g.sock, sockMat));
    sockMesh.position.y = -0.37;
    kneePivot.add(sockMesh);

    // Trail running shoe facing forward (-Z)
    const shoeGroup = new THREE.Group();
    shoeGroup.position.set(0, -0.43, -0.045);
    kneePivot.add(shoeGroup);

    const midsole = addShadow(new THREE.Mesh(g.shoeBody, shoeFoamMat));
    midsole.position.y = 0.008;
    shoeGroup.add(midsole);

    const upper = addShadow(new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.098, 0.058, 0.18)), shoeUpperMat));
    upper.position.set(0, 0.034, -0.015);
    shoeGroup.add(upper);

    const outsole = addShadow(new THREE.Mesh(g.shoeSole, shoeSoleMat));
    outsole.position.y = -0.024;
    shoeGroup.add(outsole);

    return { thighPivot, kneePivot };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Torso pivot
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.05;
  hipsPivot.add(torsoPivot);

  const torsoMesh = addShadow(new THREE.Mesh(g.torso, jerseyMat));
  torsoMesh.scale.set(1.12, 1, 0.72);
  torsoPivot.add(torsoMesh);

  // Athletic crew collar
  const collar = new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.072, 0.014, 6, 14)), shortsMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.52;
  torsoPivot.add(collar);

  // Hydration Vest / Pack OR Race Bib
  if (opts.hasPack) {
    const packW = opts.isVestPack ? 0.28 : 0.22;
    const packH = opts.isVestPack ? 0.34 : 0.26;
    const packD = opts.isVestPack ? 0.11 : 0.09;
    const packMesh = addShadow(
      new THREE.Mesh(trackGeom(new THREE.BoxGeometry(packW, packH, packD)), packMat),
    );
    packMesh.position.set(0, 0.30, 0.16);
    torsoPivot.add(packMesh);

    // Reflective safety strip across rear of pack
    const strip = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(packW * 0.65, 0.022, 0.012)), reflectMat);
    strip.position.set(0, 0.20, 0.16 + packD * 0.52);
    torsoPivot.add(strip);

    // Shoulder straps curving over collarbone
    const strapMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161d22, roughness: 0.75 }));
    for (const s of [-1, 1] as const) {
      const strapCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.10, 0.18, 0.13),
        new THREE.Vector3(s * 0.105, 0.45, 0.10),
        new THREE.Vector3(s * 0.105, 0.50, -0.02),
        new THREE.Vector3(s * 0.10, 0.32, -0.12),
      ]);
      const strapMesh = addShadow(new THREE.Mesh(trackGeom(new THREE.TubeGeometry(strapCurve, 10, 0.02, 6, false)), strapMat));
      torsoPivot.add(strapMesh);
    }

    // Blue hydration drinking hose over right shoulder
    const hoseMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.1 }));
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.06, 0.44, 0.17),
      new THREE.Vector3(0.14, 0.51, 0.10),
      new THREE.Vector3(0.15, 0.46, -0.05),
    ]);
    const hoseMesh = new THREE.Mesh(trackGeom(new THREE.TubeGeometry(hoseCurve, 10, 0.011, 6, false)), hoseMat);
    torsoPivot.add(hoseMesh);

    const bibTex = createBibTexture(opts.bibText, opts.jerseyColor);
    localTextures.push(bibTex);
    const bibMat = trackMat(new THREE.MeshStandardMaterial({ map: bibTex, roughness: 0.68 }));
    const bibMesh = new THREE.Mesh(trackGeom(new THREE.PlaneGeometry(0.21, 0.135)), bibMat);
    bibMesh.position.set(0, 0.30, 0.16 + packD * 0.52 + 0.008);
    torsoPivot.add(bibMesh);
  } else {
    // Crisp printed race bib on lower back (facing camera +Z)
    const bibTex = createBibTexture(opts.bibText, opts.jerseyColor);
    localTextures.push(bibTex);
    const bibMat = trackMat(new THREE.MeshStandardMaterial({ map: bibTex, roughness: 0.68 }));
    const bibMesh = new THREE.Mesh(trackGeom(new THREE.PlaneGeometry(0.22, 0.14)), bibMat);
    bibMesh.position.set(0, 0.27, 0.142);
    torsoPivot.add(bibMesh);
  }

  // Arms
  const buildArm = (side: -1 | 1) => {
    const shPivot = new THREE.Group();
    shPivot.position.set(side * 0.22, 0.44, 0);
    torsoPivot.add(shPivot);

    // Jersey sleeve
    const sleeve = addShadow(new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.056, 0.052, 0.13, 10)), jerseyMat));
    sleeve.position.set(side * 0.015, -0.04, 0);
    sleeve.rotation.z = side * 0.18;
    shPivot.add(sleeve);

    const upper = addShadow(new THREE.Mesh(g.upperArm, skinMat));
    upper.position.set(side * 0.025, -0.14, 0);
    upper.rotation.z = side * 0.12;
    shPivot.add(upper);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(side * 0.04, -0.27, 0);
    shPivot.add(elbowPivot);

    const fore = addShadow(new THREE.Mesh(g.foreArm, skinMat));
    fore.position.set(0, -0.11, -0.04);
    fore.rotation.x = 0.35;
    elbowPivot.add(fore);

    const hand = addShadow(new THREE.Mesh(trackGeom(new THREE.SphereGeometry(0.042, 8, 8)), skinMat));
    hand.position.set(0, -0.21, -0.09);
    elbowPivot.add(hand);

    // GPS Watch on left wrist (with metallic bezel + bright altimeter face)
    if (opts.hasWatch && side === -1) {
      const bezelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c2126, roughness: 0.22, metalness: 0.85 }));
      const screenMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x0ea5e9,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.9,
          roughness: 0.2,
          metalness: 0.1,
        }),
      );
      const strap = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.044, 0.044, 0.028, 10)), bezelMat);
      strap.position.set(0, -0.175, -0.072);
      strap.rotation.x = 0.35;
      elbowPivot.add(strap);
      const face = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.036, 0.012, 0.038)), screenMat);
      face.position.set(-0.028, -0.175, -0.072);
      face.rotation.z = Math.PI / 2;
      elbowPivot.add(face);
    }

    return { shPivot, elbowPivot };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Head & Neck
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.56, 0);
  torsoPivot.add(headPivot);

  const neck = addShadow(new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.052, 0.058, 0.11, 10)), skinMat));
  neck.position.y = 0.04;
  headPivot.add(neck);

  const headMesh = addShadow(new THREE.Mesh(g.head, skinMat));
  headMesh.position.y = 0.16;
  headPivot.add(headMesh);

  // Ears
  for (const s of [-1, 1] as const) {
    const ear = new THREE.Mesh(trackGeom(new THREE.SphereGeometry(0.026, 6, 6)), skinMat);
    ear.scale.set(0.6, 1.1, 0.8);
    ear.position.set(s * 0.116, 0.155, 0);
    headPivot.add(ear);
  }

  // Hair or Trail Cap
  if (opts.hatColor) {
    const capMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.hatColor, roughness: 0.78 }));
    const cap = addShadow(new THREE.Mesh(g.hairCap, capMat));
    cap.position.y = 0.172;
    headPivot.add(cap);
    // Forward cap visor (-Z)
    const brim = addShadow(new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.19, 0.016, 0.13)), capMat));
    brim.position.set(0, 0.18, -0.145);
    brim.rotation.x = 0.12;
    headPivot.add(brim);
  } else {
    const hair = addShadow(new THREE.Mesh(g.hairCap, hairMat));
    hair.position.set(0, 0.17, 0.008);
    hair.rotation.x = 0.25;
    headPivot.add(hair);
  }

  // Animated swinging ponytail for female / long-hair runners
  let ponytailPivot: THREE.Group | null = null;
  if (opts.longHair) {
    ponytailPivot = new THREE.Group();
    ponytailPivot.position.set(0, 0.145, 0.118);
    headPivot.add(ponytailPivot);

    const tieMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.isPlayer ? 0xd9532f : 0xf1f5f9, roughness: 0.5 }));
    const tie = new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.032, 0.01, 6, 12)), tieMat);
    ponytailPivot.add(tie);

    const tail = addShadow(new THREE.Mesh(g.ponytail, hairMat));
    tail.rotation.x = -0.35;
    ponytailPivot.add(tail);
  }

  // Over-ear Trail Audio headphones
  if (opts.hasHeadphones) {
    const bandMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161b20, roughness: 0.32, metalness: 0.45 }));
    const cupMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd9532f, roughness: 0.35, metalness: 0.25 }));
    const band = new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.128, 0.013, 6, 18, Math.PI)), bandMat);
    band.position.y = 0.168;
    headPivot.add(band);
    for (const s of [-1, 1] as const) {
      const cup = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.044, 0.044, 0.036, 12)), cupMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(s * 0.132, 0.162, 0);
      headPivot.add(cup);
    }
  }

  // Full state machine on procedural fallback mannequin so obstacle stumble & Victory work identically without .glb!
  let hasWon = false;
  let stumbleTimer = 0;
  const STUMBLE_ANIM_DURATION = 1.5;
  let victoryTime = 0;
  let internalPhase = opts.initialPhaseOffset ?? 0;
  let activeState: 'idle' | 'walk' | 'jog' | 'stumble' | 'victory' = 'jog';

  const triggerStumble = () => {
    if (hasWon) return;
    stumbleTimer = STUMBLE_ANIM_DURATION;
    activeState = 'stumble';
  };

  const setHasWon = (won: boolean) => {
    hasWon = won;
    if (won) {
      stumbleTimer = 0;
      activeState = 'victory';
    }
  };

  const triggerVictory = (distanceKm: number, totalDistanceKm: number, rank = 1): boolean => {
    if (!(totalDistanceKm > 0 && distanceKm >= totalDistanceKm && rank === 1)) {
      return false;
    }
    hasWon = true;
    stumbleTimer = 0;
    activeState = 'victory';
    return true;
  };

  const applyProceduralVictoryPose = (t: number) => {
    const bounce = Math.abs(Math.sin(t * 4.4));
    const sway = Math.sin(t * 2.6);
    const armPump = Math.sin(t * 5.2);

    // Joyful celebratory hops & proud upright chest
    hipsPivot.position.y = 0.92 + bounce * 0.14;
    hipsPivot.rotation.y = sway * 0.24;
    hipsPivot.rotation.z = sway * 0.06;
    torsoPivot.rotation.x = 0.08 + bounce * 0.06;
    torsoPivot.rotation.y = -sway * 0.16;
    torsoPivot.rotation.z = sway * 0.05;

    // Celebratory bent-knee hop legs
    leftLeg.thighPivot.rotation.x = -bounce * 0.34;
    rightLeg.thighPivot.rotation.x = -bounce * 0.22;
    leftLeg.kneePivot.rotation.x = 0.12 + bounce * 0.45;
    rightLeg.kneePivot.rotation.x = 0.12 + bounce * 0.35;

    // Both arms raised high overhead in triumphant V-cheer, pumping fists!
    leftArm.shPivot.rotation.x = -2.65 - armPump * 0.22;
    rightArm.shPivot.rotation.x = -2.65 + armPump * 0.22;
    leftArm.shPivot.rotation.z = -0.34;
    rightArm.shPivot.rotation.z = 0.34;
    leftArm.elbowPivot.rotation.x = -0.35 - Math.max(0, armPump) * 0.25;
    rightArm.elbowPivot.rotation.x = -0.35 - Math.max(0, -armPump) * 0.25;

    headPivot.rotation.x = -0.14 - bounce * 0.08;
    if (ponytailPivot) {
      ponytailPivot.rotation.z = sway * 0.42;
      ponytailPivot.rotation.x = 0.25 + bounce * 0.32;
    }

    if (auraRing) {
      const mat = auraRing.material as THREE.MeshStandardMaterial;
      mat.color.setHex(0xfbbf24);
      mat.emissive.setHex(0xfbbf24);
      mat.opacity = 0.72 + Math.sin(t * 6.0) * 0.18;
      auraRing.visible = true;
    }
  };

  const applyProceduralStumblePose = (phase: number, remaining: number) => {
    const u = 1 - Math.max(0, Math.min(1, remaining / STUMBLE_ANIM_DURATION));
    // Sharp initial forward lurch/imbalance tapering smoothly back to balance
    const lurch = Math.sin(Math.min(1, u * 1.15) * Math.PI);
    const wobble = Math.sin(u * Math.PI * 3.2) * (1 - u);
    const s = Math.sin(phase);

    // Drop hips & lurch torso sharply forward with off-balance twist
    hipsPivot.position.y = 0.90 - lurch * 0.22 + Math.abs(Math.cos(phase)) * 0.04;
    hipsPivot.rotation.y = wobble * 0.32;
    hipsPivot.rotation.z = wobble * 0.18;

    torsoPivot.rotation.x = -0.18 - lurch * 0.62;
    torsoPivot.rotation.y = -wobble * 0.36;
    torsoPivot.rotation.z = wobble * 0.24;

    // Staggered awkward catching steps
    leftLeg.thighPivot.rotation.x = s * 0.55 - lurch * 0.38;
    rightLeg.thighPivot.rotation.x = -s * 0.45 + lurch * 0.22;
    leftLeg.kneePivot.rotation.x = 0.35 + lurch * 0.72;
    rightLeg.kneePivot.rotation.x = 0.28 + lurch * 0.55;

    // Arms flailing outward & forward to catch balance!
    leftArm.shPivot.rotation.x = -0.75 - lurch * 0.85 + wobble * 0.4;
    rightArm.shPivot.rotation.x = -0.55 - lurch * 0.95 - wobble * 0.4;
    leftArm.shPivot.rotation.z = -0.55 * lurch;
    rightArm.shPivot.rotation.z = 0.55 * lurch;
    leftArm.elbowPivot.rotation.x = -0.45 - lurch * 0.35;
    rightArm.elbowPivot.rotation.x = -0.45 - lurch * 0.35;

    headPivot.rotation.x = 0.36 * lurch;
    if (ponytailPivot) {
      ponytailPivot.rotation.z = wobble * 0.55;
      ponytailPivot.rotation.x = 0.42 * lurch;
    }
  };

  let smoothedCurveLean = 0;

  const updatePose = (
    phase: number,
    walking: boolean,
    slope: number,
    boostActive: boolean,
    hydroActive: boolean,
    curveLean = 0,
  ) => {
    // Strictly lock Victory pose when hasWon === true (never return to walk or jog!)
    if (hasWon) {
      activeState = 'victory';
      applyProceduralVictoryPose(victoryTime);
      return;
    }

    if (stumbleTimer > 0) {
      activeState = 'stumble';
      applyProceduralStumblePose(phase, stumbleTimer);
      return;
    }

    activeState = walking ? 'walk' : 'jog';
    const stride = walking ? 0.42 : 1.0;
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    const clampedLean = THREE.MathUtils.clamp(curveLean, -0.18, 0.18);

    // Reset lateral arm angles and apply natural athletic lateral body lean into trail curves
    torsoPivot.rotation.z = clampedLean * 0.72;
    leftArm.shPivot.rotation.z = 0;
    rightArm.shPivot.rotation.z = 0;

    // Pelvis vertical bounce & subtle sway + curve lean roll
    hipsPivot.position.y = 0.90 + Math.abs(c) * 0.065 * stride;
    hipsPivot.rotation.y = s * 0.12 * stride;
    hipsPivot.rotation.z = -s * 0.04 * stride + clampedLean * 0.35;

    // Pronounced athletic torso forward lean in climbs (extra deep power-hike lean on steep walls)
    const powerHikeExtra = walking && slope > 0.55 ? -Math.min(0.20, (slope - 0.55) * 0.25) : 0;
    const slopeLean = slope >= 0 ? -slope * 0.32 + powerHikeExtra : -slope * 0.24;
    torsoPivot.rotation.x = THREE.MathUtils.clamp(-(0.11 * stride + 0.03) + slopeLean, -0.58, 0.24);
    torsoPivot.rotation.y = -s * 0.16 * stride;

    // Leg swing (facing -Z, so negative X rotation swings thigh forward)
    leftLeg.thighPivot.rotation.x = s * 0.68 * stride;
    rightLeg.thighPivot.rotation.x = -s * 0.68 * stride;

    // Realistic knee bend when leg lifts behind
    leftLeg.kneePivot.rotation.x = Math.max(0.08, -s * 0.95 * stride + 0.15 * stride);
    rightLeg.kneePivot.rotation.x = Math.max(0.08, s * 0.95 * stride + 0.15 * stride);

    // Opposite arm drive
    leftArm.shPivot.rotation.x = -s * 0.65 * stride;
    rightArm.shPivot.rotation.x = s * 0.65 * stride;
    leftArm.elbowPivot.rotation.x = -0.82 - Math.max(0, -s) * 0.35 * stride;
    rightArm.elbowPivot.rotation.x = -0.82 - Math.max(0, s) * 0.35 * stride;

    // Slight ponytail sway
    if (ponytailPivot) {
      ponytailPivot.rotation.z = s * 0.28 * stride - clampedLean * 0.45;
      ponytailPivot.rotation.x = 0.18 + Math.abs(s) * 0.22 * stride;
    }

    // Head stabilizes looking up the trail on climbs and down the trail on descents
    headPivot.rotation.x = THREE.MathUtils.clamp(0.11 * stride + slope * 0.18, -0.24, 0.30);

    // Player aura ring for boost / hydration
    if (auraRing) {
      const mat = auraRing.material as THREE.MeshStandardMaterial;
      if (boostActive) {
        mat.color.setHex(0xf4a261);
        mat.emissive.setHex(0xf4a261);
        mat.opacity = 0.65 + Math.sin(phase * 1.4) * 0.15;
        auraRing.visible = true;
      } else if (hydroActive) {
        mat.color.setHex(0x38bdf8);
        mat.emissive.setHex(0x38bdf8);
        mat.opacity = 0.55 + Math.sin(phase * 1.2) * 0.15;
        auraRing.visible = true;
      } else {
        mat.opacity = 0;
        auraRing.visible = false;
      }
    }
  };

  const updateAnimation = (
    dt: number,
    speedKmh: number,
    walking = false,
    slope = 0,
    boostActive = false,
    hydroActive = false,
    curveLean = 0,
  ) => {
    const safeDt = Math.max(0, dt);
    if (hasWon) {
      victoryTime += safeDt;
      activeState = 'victory';
      smoothedCurveLean = 0;
      applyProceduralVictoryPose(victoryTime);
      return;
    }
    if (stumbleTimer > 0) {
      stumbleTimer = Math.max(0, stumbleTimer - safeDt);
    }
    const leanAlpha = safeDt > 0 ? 1 - Math.exp(-8.5 * safeDt) : 1;
    smoothedCurveLean += (THREE.MathUtils.clamp(curveLean, -0.18, 0.18) - smoothedCurveLean) * leanAlpha;
    if (speedKmh <= 0.35 && stumbleTimer <= 0) {
      // Calm post-finish standing recovery breathing pose (non-winner)
      victoryTime += safeDt;
      const breath = Math.sin(victoryTime * 2.8);
      hipsPivot.position.y = 0.91 + breath * 0.012;
      hipsPivot.rotation.set(0, 0, 0);
      torsoPivot.rotation.set(-0.08 + breath * 0.02, 0, 0);
      leftLeg.thighPivot.rotation.x = 0.06;
      rightLeg.thighPivot.rotation.x = -0.06;
      leftLeg.kneePivot.rotation.x = 0.12;
      rightLeg.kneePivot.rotation.x = 0.12;
      leftArm.shPivot.rotation.set(-0.18, 0, -0.14);
      rightArm.shPivot.rotation.set(-0.18, 0, 0.14);
      leftArm.elbowPivot.rotation.x = -0.55;
      rightArm.elbowPivot.rotation.x = -0.55;
      headPivot.rotation.x = 0.06;
      activeState = 'walk';
      return;
    }
    internalPhase += safeDt * Math.max(0.5, speedKmh) * 1.12;
    const isWalking = walking || speedKmh < 6.5;
    updatePose(internalPhase, isWalking, slope, boostActive, hydroActive, smoothedCurveLean);
  };

  const updateIdle = (_dt: number, elapsedSec: number) => {
    const phase = elapsedSec + (opts.initialPhaseOffset ?? 0) * 6.28;
    const breath = Math.sin(phase * 2.1);
    const microSway = Math.sin(phase * 1.05);
    const headLook = Math.sin(phase * 0.72 + 0.9) * (opts.isPlayer ? 0.06 : 0.17);

    hipsPivot.position.y = 0.91 + breath * 0.009;
    hipsPivot.rotation.set(0, microSway * 0.035, microSway * 0.016);
    torsoPivot.rotation.set(-0.07 + breath * 0.018, -microSway * 0.025 + headLook * 0.25, 0);

    leftLeg.thighPivot.rotation.x = 0.04;
    rightLeg.thighPivot.rotation.x = -0.05;
    leftLeg.kneePivot.rotation.x = 0.08;
    rightLeg.kneePivot.rotation.x = 0.09;

    leftArm.shPivot.rotation.set(-0.16 + breath * 0.025, 0, -0.14);
    rightArm.shPivot.rotation.set(-0.16 - breath * 0.02, 0, 0.14);
    leftArm.elbowPivot.rotation.x = -0.48;
    rightArm.elbowPivot.rotation.x = -0.48;

    headPivot.rotation.x = 0.03 + breath * 0.015;
    headPivot.rotation.y = headLook;
    if (ponytailPivot) {
      ponytailPivot.rotation.z = microSway * 0.06;
      ponytailPivot.rotation.x = 0.16;
    }
    if (auraRing) {
      const mat = auraRing.material as THREE.MeshStandardMaterial;
      mat.opacity = 0;
      auraRing.visible = false;
    }
    activeState = 'idle';
  };

  const dispose = () => {
    for (const gm of localGeoms) gm.dispose();
    for (const m of localMaterials) m.dispose();
    for (const t of localTextures) t.dispose();
  };

  return {
    root,
    hipsPivot,
    torsoPivot,
    headPivot,
    ponytailPivot,
    leftThigh: leftLeg.thighPivot,
    leftKnee: leftLeg.kneePivot,
    rightThigh: rightLeg.thighPivot,
    rightKnee: rightLeg.kneePivot,
    leftShoulder: leftArm.shPivot,
    leftElbow: leftArm.elbowPivot,
    rightShoulder: rightArm.shPivot,
    rightElbow: rightArm.elbowPivot,
    auraRing,
    isGltf: false,
    update: (delta: number, speedKmh: number) =>
      updateAnimation(delta, speedKmh, speedKmh < 6.5, 0, false, false),
    updateAnimation,
    updateIdle,
    triggerStumble,
    triggerVictory,
    setHasWon,
    getHasWon: () => hasWon,
    getAnimState: () => activeState,
    updatePose,
    dispose,
  };
}

// =========================================================================
// GLTFLoader + SkeletonUtils + AnimationMixer Runner System
// =========================================================================
THREE.Cache.enabled = true;
const gltfLoader = new GLTFLoader();
let cachedTemplatePromise: Promise<RunnerGLTFTemplate> | null = null;
let sharedShadowTex: THREE.CanvasTexture | null = null;

function getSharedShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTex) return sharedShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(11,18,21,0.52)');
  grad.addColorStop(0.55, 'rgba(11,18,21,0.22)');
  grad.addColorStop(1, 'rgba(11,18,21,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  sharedShadowTex = new THREE.CanvasTexture(c);
  return sharedShadowTex;
}

/**
 * Loads the rigged athletic trail runner glTF asset (`/models/runner.glb`) once and caches it.
 * Falls back gracefully by rejecting if unavailable so the engine keeps running smoothly.
 */
export function loadRunnerGLTFTemplate(modelUrl = '/models/runner.glb'): Promise<RunnerGLTFTemplate> {
  if (cachedTemplatePromise) return cachedTemplatePromise;
  cachedTemplatePromise = new Promise<RunnerGLTFTemplate>((resolve, reject) => {
    gltfLoader.load(
      modelUrl,
      (gltf) => {
        resolve({
          scene: gltf.scene,
          animations: gltf.animations ?? [],
        });
      },
      undefined,
      (err) => {
        cachedTemplatePromise = null;
        reject(err);
      },
    );
  });
  return cachedTemplatePromise;
}

/**
 * Instantiates an independent animated glTF runner using SkeletonUtils.clone + AnimationMixer.
 * Customizes jersey/shorts/skin/hair/shoes/pack colors and attaches race gear directly to skeleton bones.
 */
export function createGltfRunner3D(
  template: RunnerGLTFTemplate,
  opts: Runner3DOptions,
  castShadow: boolean,
): Runner3DRig {
  const g = getSharedGeoms();
  const root = new THREE.Group();
  const scale = opts.buildScale ?? 1.0;
  const widthScale = opts.buildWidthScale ?? 1.0;
  const depthScale = opts.buildDepthScale ?? 1.0;
  root.scale.set(scale * widthScale, scale, scale * depthScale);

  const localMaterials: THREE.Material[] = [];
  const localGeoms: THREE.BufferGeometry[] = [];
  const localTextures: THREE.Texture[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    localMaterials.push(m);
    return m;
  };
  const trackGeom = <T extends THREE.BufferGeometry>(gm: T): T => {
    localGeoms.push(gm);
    return gm;
  };

  // Clone full rigged SkinnedMesh hierarchy with independent Skeleton bindings
  const model = SkeletonUtils.clone(template.scene);
  const modelHolder = new THREE.Group();
  modelHolder.add(model);
  root.add(modelHolder);

  // Recolor named sub-meshes so every competitor stands out clearly in the peloton
  const packColor = opts.packColor ?? (opts.isPlayer ? '#1b262e' : '#2d3942');
  model.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // SkinnedMesh bounding spheres don't follow animated bones unless updated

    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const cloned = (srcMat ? srcMat.clone() : new THREE.MeshStandardMaterial()) as THREE.MeshStandardMaterial;
    trackMat(cloned);

    switch (mesh.name) {
      case 'Jersey':
        cloned.color.set(opts.jerseyColor);
        cloned.roughness = 0.82;
        cloned.metalness = 0.0;
        break;
      case 'Shorts':
        cloned.color.set(opts.shortsColor);
        cloned.roughness = 0.86;
        cloned.metalness = 0.0;
        break;
      case 'Skin':
        cloned.color.set(opts.skinColor);
        cloned.roughness = 0.56;
        cloned.metalness = 0.0;
        break;
      case 'Hair':
        cloned.color.set(opts.hairColor);
        cloned.roughness = 0.72;
        cloned.metalness = 0.02;
        mesh.visible = !opts.hatColor;
        break;
      case 'Shoes':
        cloned.color.set(opts.shoeAccent);
        cloned.roughness = 0.62;
        cloned.metalness = 0.05;
        break;
      case 'ShoeFoam':
        cloned.color.set('#f8fafc');
        cloned.roughness = 0.78;
        cloned.metalness = 0.0;
        break;
      case 'ShoeSole':
        cloned.color.set('#181e24');
        cloned.roughness = 0.94;
        cloned.metalness = 0.02;
        break;
      case 'Pack':
        cloned.color.set(packColor);
        cloned.roughness = 0.76;
        cloned.metalness = 0.05;
        mesh.visible = opts.hasPack;
        break;
      case 'Accent':
        cloned.color.set('#e2e8f0');
        cloned.roughness = 0.24;
        cloned.metalness = 0.74;
        mesh.visible = opts.hasPack;
        break;
      default:
        break;
    }
    mesh.material = cloned;
  });

  // Lookup key bones to mount custom equipment (cap, ponytail, headphones, bib, hydration hose, GPS watch)
  const findBone = (name: string): THREE.Object3D | null => model.getObjectByName(name) ?? null;
  const headBone = findBone('Head');
  const chestBone = findBone('Chest');
  const leftForeArmBone = findBone('LeftForeArm');

  // Hair cap / Trail Cap / Ponytail / Headphones on Head bone
  if (headBone) {
    if (opts.hatColor) {
      const capMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.hatColor, roughness: 0.78, metalness: 0.0 }));
      const cap = new THREE.Mesh(g.hairCap, capMat);
      cap.position.set(0, 0.115, 0.0);
      cap.scale.set(1.02, 1.06, 1.05);
      cap.castShadow = castShadow;
      headBone.add(cap);

      const brim = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.185, 0.015, 0.13)), capMat);
      brim.position.set(0, 0.125, -0.14);
      brim.rotation.x = 0.12;
      brim.castShadow = castShadow;
      headBone.add(brim);
    }

    if (opts.longHair) {
      const hairMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.hairColor, roughness: 0.7, metalness: 0.02 }));
      const tieMat = trackMat(
        new THREE.MeshStandardMaterial({ color: opts.isPlayer ? '#d9532f' : '#f1f5f9', roughness: 0.5 }),
      );
      const ponyGroup = new THREE.Group();
      ponyGroup.position.set(0, 0.088, 0.118);
      headBone.add(ponyGroup);

      const tie = new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.030, 0.009, 6, 12)), tieMat);
      ponyGroup.add(tie);

      const tail = new THREE.Mesh(g.ponytail, hairMat);
      tail.rotation.x = -0.34;
      tail.castShadow = castShadow;
      ponyGroup.add(tail);
    }

    if (opts.hasHeadphones) {
      const bandMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161b20, roughness: 0.32, metalness: 0.45 }));
      const cupMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd9532f, roughness: 0.35, metalness: 0.25 }));
      const band = new THREE.Mesh(trackGeom(new THREE.TorusGeometry(0.124, 0.013, 6, 18, Math.PI)), bandMat);
      band.position.y = 0.118;
      headBone.add(band);
      for (const s of [-1, 1] as const) {
        const cup = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.042, 0.042, 0.034, 12)), cupMat);
        cup.rotation.z = Math.PI / 2;
        cup.position.set(s * 0.128, 0.112, 0);
        headBone.add(cup);
      }
    }
  }

  // Hydration hose + printed Race Bib mounted on Chest bone (always visible on back)
  if (chestBone) {
    if (opts.hasPack) {
      const hoseMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.1 }));
      const hoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.06, 0.15, 0.17),
        new THREE.Vector3(0.135, 0.22, 0.09),
        new THREE.Vector3(0.14, 0.18, -0.05),
      ]);
      const hose = new THREE.Mesh(trackGeom(new THREE.TubeGeometry(hoseCurve, 10, 0.011, 6, false)), hoseMat);
      chestBone.add(hose);
    }
    const bibTex = createBibTexture(opts.bibText, opts.jerseyColor);
    localTextures.push(bibTex);
    const bibMat = trackMat(new THREE.MeshStandardMaterial({ map: bibTex, roughness: 0.68, metalness: 0.0 }));
    const bibMesh = new THREE.Mesh(trackGeom(new THREE.PlaneGeometry(0.22, 0.14)), bibMat);
    bibMesh.position.set(0, opts.hasPack ? -0.03 : 0.0, opts.hasPack ? 0.215 : 0.138);
    chestBone.add(bibMesh);
  }

  // GPS Watch on LeftForeArm bone
  if (opts.hasWatch && leftForeArmBone) {
    const bezelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c2126, roughness: 0.22, metalness: 0.85 }));
    const screenMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.9,
        roughness: 0.2,
        metalness: 0.1,
      }),
    );
    const strap = new THREE.Mesh(trackGeom(new THREE.CylinderGeometry(0.036, 0.036, 0.028, 10)), bezelMat);
    strap.position.set(-0.008, -0.195, -0.01);
    leftForeArmBone.add(strap);
    const face = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.034, 0.012, 0.034)), screenMat);
    face.position.set(-0.036, -0.195, -0.01);
    face.rotation.z = Math.PI / 2;
    leftForeArmBone.add(face);
  }

  // Soft contact shadow grounded under shoes
  const shadowMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: getSharedShadowTexture(),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.0,
      transparent: true,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(g.shadowDisc, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  // Boost / hydration ground aura ring on player
  let auraRing: THREE.Mesh | null = null;
  if (opts.isPlayer) {
    const auraGeom = trackGeom(new THREE.RingGeometry(0.42, 0.52, 28));
    const auraMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4a261,
        emissive: 0xf4a261,
        emissiveIntensity: 1.1,
        roughness: 0.6,
        metalness: 0.0,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    auraRing = new THREE.Mesh(auraGeom, auraMat);
    auraRing.rotation.x = -Math.PI / 2;
    auraRing.position.y = 0.04;
    root.add(auraRing);
  }

  // Setup AnimationMixer with strict keyword filtering (never leak Victory/Win into locomotion)
  const mixer = new THREE.AnimationMixer(model);
  const validClips = template.animations.filter((c) => c.tracks.length > 0 && c.duration > 0.01);
  const isVictoryClip = (c: THREE.AnimationClip) => /victory|win|victoire|celebrat|triumph/i.test(c.name);
  const locomotionClips = validClips.filter((c) => !isVictoryClip(c));
  const runClip =
    locomotionClips.find((c) => /jog|run|sprint|course/i.test(c.name)) ??
    THREE.AnimationClip.findByName(locomotionClips, 'Run') ??
    locomotionClips[0] ??
    null;
  const walkClip =
    locomotionClips.find((c) => /walk|marche/i.test(c.name)) ??
    THREE.AnimationClip.findByName(locomotionClips, 'Walk') ??
    null;
  const victoryClip = validClips.find((c) => isVictoryClip(c)) ?? null;

  const runAction = runClip ? mixer.clipAction(runClip) : null;
  const walkAction = walkClip ? mixer.clipAction(walkClip) : null;
  const victoryAction = victoryClip ? mixer.clipAction(victoryClip) : null;

  if (runAction) {
    runAction.reset();
    runAction.setLoop(THREE.LoopRepeat, Infinity);
    runAction.enabled = true;
    runAction.setEffectiveWeight(1);
    runAction.setEffectiveTimeScale(1);
    runAction.time = (opts.initialPhaseOffset ?? 0) * (runClip?.duration ?? 0.68);
    runAction.play();
  }
  if (walkAction) {
    walkAction.reset();
    walkAction.setLoop(THREE.LoopRepeat, Infinity);
    walkAction.enabled = true;
    walkAction.setEffectiveWeight(0);
    walkAction.setEffectiveTimeScale(1);
    walkAction.time = (opts.initialPhaseOffset ?? 0) * (walkClip?.duration ?? 1.08);
    walkAction.play();
  }
  if (victoryAction) {
    victoryAction.setLoop(THREE.LoopRepeat, Infinity);
    victoryAction.enabled = false;
    victoryAction.setEffectiveWeight(0);
    victoryAction.stop();
  }

  // Evaluate initial pose immediately so frame 0 exits T-pose before the race even starts
  mixer.update(0.016);

  let animTime = opts.initialPhaseOffset ?? 0;
  let stumbleTimer = 0;
  let victoryUnlocked = false;
  let activeState: 'idle' | 'walk' | 'jog' | 'stumble' | 'victory' = 'jog';
  let currentAction: THREE.AnimationAction | null = runAction ?? walkAction ?? null;
  let smoothedCurveLean = 0;

  const crossFadeTo = (nextAction: THREE.AnimationAction | null, duration = CROSSFADE_DURATION_SEC) => {
    if (!nextAction || nextAction === currentAction) return;
    nextAction.enabled = true;
    nextAction.setEffectiveWeight(1);
    if (!nextAction.isRunning()) {
      nextAction.reset();
      nextAction.play();
    }
    if (currentAction) {
      nextAction.crossFadeFrom(currentAction, duration, true);
    }
    currentAction = nextAction;
  };

  const triggerStumble = () => {
    if (victoryUnlocked) return;
    stumbleTimer = 1.5;
    activeState = 'stumble';
  };

  const setHasWon = (won: boolean) => {
    victoryUnlocked = won;
    if (won) {
      stumbleTimer = 0;
      activeState = 'victory';
      if (victoryAction) {
        victoryAction.reset();
        victoryAction.setLoop(THREE.LoopRepeat, Infinity);
        victoryAction.enabled = true;
        victoryAction.setEffectiveTimeScale(1);
        victoryAction.setEffectiveWeight(1);
        victoryAction.play();
        if (currentAction && currentAction !== victoryAction) {
          victoryAction.crossFadeFrom(currentAction, CROSSFADE_DURATION_SEC, false);
        }
        currentAction = victoryAction;
      }
    }
  };

  const triggerVictory = (distanceKm: number, totalDistanceKm: number, rank = 1): boolean => {
    if (!(totalDistanceKm > 0 && distanceKm >= totalDistanceKm && rank === 1)) return false;
    setHasWon(true);
    return true;
  };

  const baseHolderPosY = modelHolder.position.y;
  let idlePaused = false;

  const updateIdle = (_dt: number, elapsedSec: number) => {
    activeState = 'idle';
    idlePaused = true;
    const idleAction = walkAction ?? runAction;
    if (idleAction) {
      if (currentAction && currentAction !== idleAction) {
        currentAction.setEffectiveWeight(0);
        currentAction.paused = true;
      }
      idleAction.enabled = true;
      idleAction.setEffectiveWeight(1);
      idleAction.paused = true;
      idleAction.time = 0;
      currentAction = idleAction;
    }
    if (victoryAction) {
      victoryAction.setEffectiveWeight(0);
      victoryAction.enabled = false;
      if (victoryAction.isRunning()) victoryAction.stop();
    }
    mixer.update(0);
    const phase = elapsedSec + (opts.initialPhaseOffset ?? 0) * 6.28;
    const breath = Math.sin(phase * 2.1);
    const microSway = Math.sin(phase * 1.1);
    modelHolder.position.y = baseHolderPosY + breath * 0.008;
    modelHolder.rotation.x = -0.02 + breath * 0.012;
    modelHolder.rotation.z = microSway * 0.015;
    if (auraRing) {
      const mat = auraRing.material as THREE.MeshStandardMaterial;
      mat.opacity = 0;
      auraRing.visible = false;
    }
  };

  const updateAnimation = (
    dt: number,
    speedKmh: number,
    walking: boolean,
    slope: number,
    boostActive: boolean,
    hydroActive: boolean,
    curveLean = 0,
  ) => {
    const safeDt = Math.max(0, dt);
    if (idlePaused) {
      idlePaused = false;
      modelHolder.position.y = baseHolderPosY;
      if (runAction) runAction.paused = false;
      if (walkAction) walkAction.paused = false;
    }
    animTime += safeDt;
    if (stumbleTimer > 0) stumbleTimer = Math.max(0, stumbleTimer - safeDt);

    if (victoryUnlocked) {
      activeState = 'victory';
      if (victoryAction) {
        if (currentAction !== victoryAction) {
          crossFadeTo(victoryAction, CROSSFADE_DURATION_SEC);
        }
        if (!victoryAction.isRunning()) victoryAction.play();
        victoryAction.enabled = true;
      } else {
        if (runAction) runAction.setEffectiveTimeScale(0.35);
        if (walkAction) walkAction.setEffectiveTimeScale(0.35);
      }
      modelHolder.rotation.x = 0;
      modelHolder.rotation.z *= safeDt > 0 ? Math.exp(-8 * safeDt) : 0;
      mixer.update(safeDt);
      return;
    }

    // Strictly forbid Victory during the race even at 0 km/h or 1st place
    if (victoryAction) {
      victoryAction.setEffectiveWeight(0);
      victoryAction.enabled = false;
      if (victoryAction.isRunning()) victoryAction.stop();
    }

    const isStumbling = stumbleTimer > 0;
    const shouldWalk = !isStumbling && (walking || speedKmh < 6.5);
    activeState = isStumbling ? 'stumble' : shouldWalk ? 'walk' : 'jog';

    // Smooth 0.35s crossFadeFrom between Walk <-> Run
    const desiredAction = shouldWalk ? (walkAction ?? runAction) : (runAction ?? walkAction);
    if (desiredAction && desiredAction !== currentAction) {
      crossFadeTo(desiredAction, CROSSFADE_DURATION_SEC);
    }
    if (runAction) {
      runAction.timeScale = THREE.MathUtils.clamp(speedKmh / 11.4, 0.62, 1.85);
    }
    if (walkAction) {
      walkAction.timeScale = THREE.MathUtils.clamp(speedKmh / 5.4, 0.55, 1.45);
    }

    // Pronounced torso lean forward on climbs (extra deep during uphill power-hiking) and natural lateral curve lean
    const stumblePitch = isStumbling ? Math.sin((stumbleTimer / 1.5) * Math.PI) * 0.30 : 0;
    const powerHikeExtra = shouldWalk && slope > 0.55 ? -Math.min(0.18, (slope - 0.55) * 0.22) : 0;
    const targetSlopePitch = slope >= 0 ? -slope * 0.27 + powerHikeExtra : -slope * 0.19;
    modelHolder.rotation.x = THREE.MathUtils.clamp(targetSlopePitch, -0.44, 0.22) - stumblePitch;

    const leanAlpha = safeDt > 0 ? 1 - Math.exp(-8.5 * safeDt) : 1;
    smoothedCurveLean += (THREE.MathUtils.clamp(curveLean, -0.18, 0.18) - smoothedCurveLean) * leanAlpha;
    modelHolder.rotation.z = smoothedCurveLean;

    mixer.update(safeDt);

    if (auraRing) {
      const mat = auraRing.material as THREE.MeshStandardMaterial;
      if (boostActive) {
        mat.color.setHex(0xf4a261);
        mat.emissive.setHex(0xf4a261);
        mat.opacity = 0.65 + Math.sin(animTime * 9.0) * 0.15;
        auraRing.visible = true;
      } else if (hydroActive) {
        mat.color.setHex(0x38bdf8);
        mat.emissive.setHex(0x38bdf8);
        mat.opacity = 0.55 + Math.sin(animTime * 7.5) * 0.15;
        auraRing.visible = true;
      } else {
        mat.opacity = 0;
        auraRing.visible = false;
      }
    }
  };

  // Fallback stub in case anything calls updatePose directly
  const updatePose = (
    _phase: number,
    walking: boolean,
    slope: number,
    boostActive: boolean,
    hydroActive: boolean,
    curveLean = 0,
  ) => {
    updateAnimation(0, walking ? 5.5 : 11.5, walking, slope, boostActive, hydroActive, curveLean);
  };

  const emptyGroup = new THREE.Group();
  const dispose = () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    for (const gm of localGeoms) gm.dispose();
    for (const m of localMaterials) m.dispose();
    for (const t of localTextures) t.dispose();
  };

  return {
    root,
    hipsPivot: emptyGroup,
    torsoPivot: emptyGroup,
    headPivot: emptyGroup,
    ponytailPivot: null,
    leftThigh: emptyGroup,
    leftKnee: emptyGroup,
    rightThigh: emptyGroup,
    rightKnee: emptyGroup,
    leftShoulder: emptyGroup,
    leftElbow: emptyGroup,
    rightShoulder: emptyGroup,
    rightElbow: emptyGroup,
    auraRing,
    isGltf: true,
    update: (delta: number, speedKmh: number) =>
      updateAnimation(delta, speedKmh, speedKmh < 6.5, 0, false, false),
    updateAnimation,
    updateIdle,
    triggerStumble,
    triggerVictory,
    setHasWon,
    getHasWon: () => victoryUnlocked,
    getAnimState: () => activeState,
    updatePose,
    dispose,
  };
}
