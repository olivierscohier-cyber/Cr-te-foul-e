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
  ) => void;
  triggerStumble?: () => void;
  triggerVictory?: (distanceKm: number, totalDistanceKm: number) => boolean;
  getAnimState?: () => 'walk' | 'jog' | 'stumble' | 'victory';
  updatePose: (phase: number, walking: boolean, slope: number, boostActive: boolean, hydroActive: boolean) => void;
  dispose: () => void;
}

export function createBibTexture(bibText: string, accentHex = '#d9532f'): THREE.CanvasTexture {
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
  const shTex = new THREE.CanvasTexture(shCanvas);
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

  const updatePose = (phase: number, walking: boolean, slope: number, boostActive: boolean, hydroActive: boolean) => {
    const stride = walking ? 0.42 : 1.0;
    const s = Math.sin(phase);
    const c = Math.cos(phase);

    // Pelvis vertical bounce & subtle sway
    hipsPivot.position.y = 0.90 + Math.abs(c) * 0.065 * stride;
    hipsPivot.rotation.y = s * 0.12 * stride;
    hipsPivot.rotation.z = -s * 0.04 * stride;

    // Pronounced athletic torso forward lean in climbs and subtle braking lean-back in descents
    const slopeLean = slope >= 0 ? -slope * 0.30 : -slope * 0.24;
    torsoPivot.rotation.x = THREE.MathUtils.clamp(-(0.11 * stride + 0.03) + slopeLean, -0.44, 0.22);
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
      ponytailPivot.rotation.z = s * 0.28 * stride;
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
  let activeState: 'walk' | 'jog' | 'stumble' | 'victory' = 'jog';

  const triggerStumble = () => {
    if (victoryUnlocked) return;
    stumbleTimer = 0.85;
    activeState = 'stumble';
  };

  const triggerVictory = (distanceKm: number, totalDistanceKm: number): boolean => {
    if (!(totalDistanceKm > 0 && distanceKm >= totalDistanceKm)) return false;
    victoryUnlocked = true;
    stumbleTimer = 0;
    activeState = 'victory';
    if (victoryAction) {
      victoryAction.reset();
      victoryAction.enabled = true;
      victoryAction.setEffectiveTimeScale(1);
      victoryAction.setEffectiveWeight(1);
      victoryAction.play();
    }
    return true;
  };

  const updateAnimation = (
    dt: number,
    speedKmh: number,
    walking: boolean,
    slope: number,
    boostActive: boolean,
    hydroActive: boolean,
  ) => {
    animTime += dt;
    if (stumbleTimer > 0) stumbleTimer = Math.max(0, stumbleTimer - dt);

    if (victoryUnlocked) {
      activeState = 'victory';
      const blendLerp = Math.min(1, dt * 10.0);
      if (victoryAction) {
        if (!victoryAction.isRunning()) victoryAction.play();
        victoryAction.enabled = true;
        victoryAction.setEffectiveWeight(THREE.MathUtils.lerp(victoryAction.getEffectiveWeight(), 1.0, blendLerp));
        if (runAction) runAction.setEffectiveWeight(THREE.MathUtils.lerp(runAction.getEffectiveWeight(), 0, blendLerp));
        if (walkAction) walkAction.setEffectiveWeight(THREE.MathUtils.lerp(walkAction.getEffectiveWeight(), 0, blendLerp));
      } else {
        // Gentle celebratory slow-down pose when fallback mannequin has no victory clip
        if (runAction) runAction.setEffectiveTimeScale(0.35);
        if (walkAction) walkAction.setEffectiveTimeScale(0.35);
      }
      modelHolder.rotation.x = 0;
      mixer.update(dt);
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

    // Cross-blend Walk <-> Run smoothly based on the 6.5 km/h threshold
    const runTarget = shouldWalk ? 0.0 : 1.0;
    const blendLerp = Math.min(1, dt * 8.5);
    if (runAction && walkAction) {
      const wRun = THREE.MathUtils.lerp(runAction.getEffectiveWeight(), runTarget, blendLerp);
      runAction.setEffectiveWeight(wRun);
      walkAction.setEffectiveWeight(1.0 - wRun);
      // Sync animation playback speed (timeScale) directly to actual speed in km/h!
      runAction.timeScale = THREE.MathUtils.clamp(speedKmh / 11.4, 0.62, 1.85);
      walkAction.timeScale = THREE.MathUtils.clamp(speedKmh / 5.4, 0.55, 1.45);
    } else if (runAction) {
      runAction.timeScale = THREE.MathUtils.clamp(speedKmh / 11.4, 0.5, 1.9);
    }

    // Pronounced torso lean forward on climbs (-X) and subtle braking lean-back on descents (+X)
    const stumblePitch = isStumbling ? Math.sin((stumbleTimer / 0.85) * Math.PI) * 0.30 : 0;
    const targetSlopePitch = slope >= 0 ? -slope * 0.26 : -slope * 0.19;
    modelHolder.rotation.x = THREE.MathUtils.clamp(targetSlopePitch, -0.28, 0.21) - stumblePitch;

    mixer.update(dt);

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
  const updatePose = (_phase: number, walking: boolean, slope: number, boostActive: boolean, hydroActive: boolean) => {
    updateAnimation(0, walking ? 5.5 : 11.5, walking, slope, boostActive, hydroActive);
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
    triggerStumble,
    triggerVictory,
    getAnimState: () => activeState,
    updatePose,
    dispose,
  };
}
