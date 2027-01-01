import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  CROSSFADE_DURATION_SEC,
  createBibTexture,
  type Runner3DOptions,
  type Runner3DRig,
} from './threeRunner';

export { CROSSFADE_DURATION_SEC };
export type GLBAnimRole = 'jog' | 'walk' | 'stumble' | 'victory';
export type RunnerAnimState = 'idle' | 'walk' | 'jog' | 'stumble' | 'victory';
export type GLBGender = 'male' | 'female';

const ALL_ROLES: readonly GLBAnimRole[] = ['jog', 'walk', 'stumble', 'victory'];
const LOCOMOTION_ROLES: readonly ('jog' | 'walk' | 'stumble')[] = ['jog', 'walk', 'stumble'];
const ALL_GENDERS: readonly GLBGender[] = ['male', 'female'];

export interface GLBLoadedAsset {
  role: GLBAnimRole;
  gender: GLBGender;
  fileName: string;
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
  hasSkinnedMesh: boolean;
}

export interface GLBGenderPackStatus {
  gender: GLBGender;
  hasModel: boolean;
  loadedRoles: GLBAnimRole[];
  files: Partial<Record<GLBAnimRole, string>>;
  count: number;
  baseRole: GLBAnimRole | null;
  baseFileName: string | null;
  targetHeightM: number;
  rawHeightM: number;
  rawMinY: number;
  modelScale: number;
  modelOffsetY: number;
}

export interface GLBPackStatus {
  hasCustomModels: boolean;
  loadedRoles: GLBAnimRole[];
  files: Partial<Record<GLBAnimRole, string>>;
  count: number;
  baseRole: GLBAnimRole | null;
  packs: Record<GLBGender, GLBGenderPackStatus>;
}

export interface GLBUploadButtonOptions {
  onLoaded?: (status: GLBPackStatus) => void;
  onLoading?: (loading: boolean) => void;
  onError?: (message: string) => void;
  onFilesSelected?: (files: File[]) => void;
}

interface GLBGenderPackState {
  gender: GLBGender;
  assets: Partial<Record<GLBAnimRole, GLBLoadedAsset>>;
  clips: Partial<Record<GLBAnimRole, THREE.AnimationClip>>;
  baseScene: THREE.Object3D | null;
  baseRole: GLBAnimRole | null;
  baseFileName: string | null;
  rawHeightM: number;
  rawMinY: number;
  modelScale: number;
  modelOffsetY: number;
  modelYawFix: number;
}

export const WALK_TO_JOG_SPEED_KMH = 6.5;

export const BUNDLED_GLB_MODEL_FILES = [
  'Jog Forward_male.glb',
  'Walking_male.glb',
  'Jogging Stumble_male.glb',
  'Victory_male.glb',
  'Jog Forward_female.glb',
  'Walking_female.glb',
  'Jogging Stumble_female.glb',
  'Victory_female.glb',
] as const;

/**
 * Builds a Capacitor- & Vite-safe relative URL for a bundled `.glb` file (e.g. `./models/Jog%20Forward_male.glb`).
 */
export function buildBundledModelUrl(fileName: string, baseDir = './models'): string {
  const cleanBase = baseDir.replace(/\/+$/, '');
  return `${cleanBase}/${encodeURIComponent(fileName)}`;
}

/**
 * Verifies binary GLB magic bytes ("glTF" = 0x46546C67) so HTML SPA fallback responses
 * for not-yet-present preview files are safely ignored without parser errors.
 */
export function isValidGLBBuffer(buffer: ArrayBuffer): boolean {
  if (!buffer || buffer.byteLength < 12) return false;
  const view = new DataView(buffer);
  return view.getUint32(0, true) === 0x46546c67;
}

export interface GLBPreloadState {
  loading: boolean;
  completed: boolean;
  attemptedCount: number;
  loadedCount: number;
  totalCount: number;
}
export const TARGET_HEIGHT_BY_GENDER: Record<GLBGender, number> = {
  male: 1.78,
  female: 1.68,
};
const STUMBLE_DEFAULT_DURATION_S = 1.15;

let sharedShadowTex: THREE.CanvasTexture | null = null;
function getSharedShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (sharedShadowTex) return sharedShadowTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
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
 * Detects `_female` vs `_male` gender suffix in a filename or clip name.
 * Checks `_female` strictly BEFORE `_male` so `"_female"` can never misclassify as `"male"`.
 * Returns `null` for un-suffixed legacy filenames (e.g. `Jog Forward.glb`).
 */
export function classifyGLBGender(rawName: string): GLBGender | null {
  const n = (rawName || '').toLowerCase();
  if (/(?:^|[\s._-])(?:female|femme|woman|girl)(?:[\s._-]|\.(?:glb|gltf)$|$)/i.test(n)) {
    return 'female';
  }
  if (/(?:^|[\s._-])(?:male|homme|man|boy)(?:[\s._-]|\.(?:glb|gltf)$|$)/i.test(n)) {
    return 'male';
  }
  return null;
}

/**
 * Strictly classifies a clip name or file name by explicit keyword:
 * - victory / win -> 'victory' (checked first so Victory NEVER leaks into locomotion)
 * - stumble -> 'stumble' (checked before jog so 'Jogging Stumble' maps to 'stumble')
 * - walk -> 'walk'
 * - jog / run -> 'jog'
 */
export function classifyClipNameStrict(rawName: string): GLBAnimRole | null {
  const n = (rawName || '').toLowerCase();
  if (/(?:victory|victoire|triumph|celebrat|\bwin\b|winner|win[_-]|[_-]win)/.test(n)) return 'victory';
  if (/stumble|trip|fall|chute|trebuch/.test(n)) return 'stumble';
  if (/walk|marche/.test(n)) return 'walk';
  if (/jog|run|sprint|course|forward/.test(n)) return 'jog';
  return null;
}

/**
 * Classifies an uploaded `.glb` file by filename (matching Jog Forward_male.glb, Walking_female.glb,
 * Jogging Stumble_male.glb, Victory_female.glb, un-suffixed legacy files, plus French synonyms).
 */
export function classifyGLBFileName(fileName: string): GLBAnimRole | null {
  return classifyClipNameStrict(fileName);
}

function classifyByClips(clips: THREE.AnimationClip[]): GLBAnimRole | null {
  const detected = new Set<GLBAnimRole>();
  for (const clip of clips) {
    const guessed = classifyClipNameStrict(clip.name);
    if (guessed) detected.add(guessed);
  }
  if (detected.has('jog')) return 'jog';
  if (detected.has('walk')) return 'walk';
  if (detected.has('stumble')) return 'stumble';
  if (detected.has('victory')) return 'victory';
  return null;
}

/**
 * Safely selects the best valid AnimationClip from a glTF asset using strict keyword rules
 * and optional strict gender isolation:
 * - Never selects a clip explicitly tagged with the opposite gender (`_male` vs `_female`).
 * - When `preferredRole === 'victory'`: ONLY returns a clip strictly matching victory/win
 *   (or an unnamed single Mixamo clip if `allowUnnamedFallback` is true for a file named Victory_*.glb).
 * - When `preferredRole` is `'jog' | 'walk' | 'stumble'` (or omitted): STRICTLY EXCLUDES any
 *   clip matching victory/win so Victory can NEVER play during locomotion!
 */
export function selectValidAnimationClip(
  clips: THREE.AnimationClip[],
  preferredRole?: GLBAnimRole,
  options: { allowUnnamedFallback?: boolean; expectedGender?: GLBGender } = {},
): THREE.AnimationClip | null {
  if (!clips || clips.length === 0) return null;
  const allowUnnamedFallback = options.allowUnnamedFallback ?? true;
  const expectedGender = options.expectedGender;

  // Strict gender isolation: reject any clip explicitly tagged for the opposite gender
  const genderCompatible = expectedGender
    ? clips.filter((c) => {
        const g = classifyGLBGender(c.name);
        return g === null || g === expectedGender;
      })
    : clips;

  if (genderCompatible.length === 0) return null;

  const animated = genderCompatible.filter((c) => c.tracks.length > 0 && c.duration > 0.01);
  if (animated.length === 0) {
    const nonVictoryRaw = genderCompatible.filter((c) => classifyClipNameStrict(c.name) !== 'victory');
    if (preferredRole === 'victory') {
      return genderCompatible.find((c) => classifyClipNameStrict(c.name) === 'victory' && c.tracks.length > 0) ?? null;
    }
    return nonVictoryRaw.find((c) => c.tracks.length > 0) ?? null;
  }

  // 1. Exact strict keyword match on clip.name ALWAYS wins (preferring matching gender tag if present)
  if (preferredRole) {
    const exactGenderAndRole = expectedGender
      ? animated.find(
          (c) => classifyClipNameStrict(c.name) === preferredRole && classifyGLBGender(c.name) === expectedGender,
        )
      : undefined;
    if (exactGenderAndRole) return exactGenderAndRole;

    const strictMatch = animated.find((c) => classifyClipNameStrict(c.name) === preferredRole);
    if (strictMatch) return strictMatch;
  }

  // 2. For 'victory', NEVER borrow a locomotion clip; only accept an unnamed Mixamo clip if file itself was Victory*.glb
  if (preferredRole === 'victory') {
    if (!allowUnnamedFallback) return null;
    const unnamedVictoryCandidates = animated.filter((c) => {
      const role = classifyClipNameStrict(c.name);
      return role === null && !/\b(idle|t[\s_-]?pose|bind|static|rest)\b/i.test(c.name);
    });
    return unnamedVictoryCandidates[0] ?? null;
  }

  // 3. For locomotion roles ('jog' | 'walk' | 'stumble'), STRICTLY FORBID victory/win clips
  const nonVictory = animated.filter((c) => classifyClipNameStrict(c.name) !== 'victory');
  if (nonVictory.length === 0) return null;

  if (!allowUnnamedFallback) return null;

  const compatible = nonVictory.filter((c) => {
    const role = classifyClipNameStrict(c.name);
    if (preferredRole && role !== null && role !== preferredRole) return false;
    return !/\b(idle|t[\s_-]?pose|bind|static|rest)\b/i.test(c.name);
  });

  const pool =
    compatible.length > 0
      ? compatible
      : nonVictory.filter((c) => !/\b(idle|t[\s_-]?pose|bind|static|rest)\b/i.test(c.name));
  const finalPool = pool.length > 0 ? pool : nonVictory;

  let best = finalPool[0];
  for (let i = 1; i < finalPool.length; i++) {
    if (finalPool[i].tracks.length > best.tracks.length) {
      best = finalPool[i];
    }
  }
  return best;
}

function hasMixamoRig(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if (found) return;
    if (/mixamorig/i.test(obj.name)) found = true;
  });
  return found;
}

function sceneHasSkinnedMesh(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if (found) return;
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) found = true;
  });
  return found;
}

export function canonicalBoneKey(rawName: string): string {
  const leaf = rawName.split('/').pop() ?? rawName;
  return leaf
    .replace(/\.\d+$/, '')
    .replace(/^(?:mixamorig\d*|armature|bip\d+|cc_base|valvebiped)[:_.-]*/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

export function sanitizeSceneNodeNames(root: THREE.Object3D): void {
  const usedNames = new Set<string>();
  root.traverse((obj) => {
    if (!obj.name) return;
    let clean = THREE.PropertyBinding.sanitizeNodeName(obj.name);
    if (!clean) clean = obj.name.replace(/[^a-zA-Z0-9_]/g, '_');
    if (usedNames.has(clean)) {
      let suffix = 1;
      while (usedNames.has(`${clean}_${suffix}`)) suffix++;
      clean = `${clean}_${suffix}`;
    }
    usedNames.add(clean);
    obj.name = clean;
  });
}

function splitTrackName(trackName: string): { nodeName: string; propertyPath: string } | null {
  const bonesBracket = trackName.match(/^\.bones\[([^\]]+)\](\..+)$/);
  if (bonesBracket) {
    return { nodeName: bonesBracket[1], propertyPath: bonesBracket[2] };
  }

  const knownProps = ['.quaternion', '.position', '.scale', '.morphTargetInfluences'];
  for (const prop of knownProps) {
    if (trackName.endsWith(prop)) {
      const nodePart = trackName.slice(0, trackName.length - prop.length);
      if (nodePart.length > 0) {
        return { nodeName: nodePart, propertyPath: prop };
      }
    }
  }

  const lastDot = trackName.lastIndexOf('.');
  if (lastDot <= 0) return null;
  return {
    nodeName: trackName.slice(0, lastDot),
    propertyPath: trackName.slice(lastDot),
  };
}

function sanitizeLocomotionClip(source: THREE.AnimationClip, name: string): THREE.AnimationClip {
  const clip = source.clone();
  clip.name = name;
  const newTracks: THREE.KeyframeTrack[] = [];

  for (const track of clip.tracks) {
    const split = splitTrackName(track.name);
    const isRootPos =
      track instanceof THREE.VectorKeyframeTrack &&
      split?.propertyPath === '.position' &&
      /(hips|pelvis|root|armature)/i.test(split.nodeName);

    if (isRootPos) {
      const vals = Float32Array.from(track.values);
      if (vals.length >= 6) {
        const baseX = vals[0];
        const baseZ = vals[2];
        let minY = vals[1];
        let maxY = vals[1];
        let minZ = vals[2];
        let maxZ = vals[2];
        for (let i = 0; i < vals.length; i += 3) {
          if (vals[i + 1] < minY) minY = vals[i + 1];
          if (vals[i + 1] > maxY) maxY = vals[i + 1];
          if (vals[i + 2] < minZ) minZ = vals[i + 2];
          if (vals[i + 2] > maxZ) maxZ = vals[i + 2];
        }
        const spanY = maxY - minY;
        const spanZ = maxZ - minZ;
        const forwardIsY = spanY > Math.max(0.25, spanZ * 2.5);
        const baseY = vals[1];

        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = baseX;
          if (forwardIsY) {
            vals[i + 1] = baseY;
          } else {
            vals[i + 2] = baseZ;
          }
        }
      }
      newTracks.push(new THREE.VectorKeyframeTrack(track.name, Float32Array.from(track.times), vals));
    } else {
      newTracks.push(track);
    }
  }

  return new THREE.AnimationClip(name, Math.max(0.1, clip.duration), newTracks);
}

export function alignClipTrackNames(
  clip: THREE.AnimationClip,
  modelRoot: THREE.Object3D,
): { clip: THREE.AnimationClip; matchedTracks: number; totalTracks: number } {
  const exactNames = new Set<string>();
  const sanitizedMap = new Map<string, string>();
  const canonicalBoneMap = new Map<string, string>();
  const canonicalAnyMap = new Map<string, string>();

  modelRoot.traverse((obj) => {
    if (!obj.name) return;
    exactNames.add(obj.name);
    sanitizedMap.set(THREE.PropertyBinding.sanitizeNodeName(obj.name), obj.name);
    const key = canonicalBoneKey(obj.name);
    if (key) {
      if ((obj as THREE.Bone).isBone && !canonicalBoneMap.has(key)) {
        canonicalBoneMap.set(key, obj.name);
      }
      if (!canonicalAnyMap.has(key)) {
        canonicalAnyMap.set(key, obj.name);
      }
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const skel = (obj as THREE.SkinnedMesh).skeleton;
      for (const bone of skel?.bones ?? []) {
        if (!bone?.name) continue;
        exactNames.add(bone.name);
        sanitizedMap.set(THREE.PropertyBinding.sanitizeNodeName(bone.name), bone.name);
        const bKey = canonicalBoneKey(bone.name);
        if (bKey && !canonicalBoneMap.has(bKey)) {
          canonicalBoneMap.set(bKey, bone.name);
        }
      }
    }
  });

  const tracks: THREE.KeyframeTrack[] = [];
  let matchedTracks = 0;

  for (const track of clip.tracks) {
    const split = splitTrackName(track.name);
    if (!split) {
      tracks.push(track);
      continue;
    }

    const { nodeName, propertyPath } = split;
    const sanitizedTarget = THREE.PropertyBinding.sanitizeNodeName(nodeName);
    const canonicalTarget = canonicalBoneKey(nodeName);

    let resolvedNode: string | null = null;
    if (exactNames.has(nodeName)) {
      resolvedNode = nodeName;
    } else if (sanitizedMap.has(sanitizedTarget)) {
      resolvedNode = sanitizedMap.get(sanitizedTarget)!;
    } else if (canonicalBoneMap.has(canonicalTarget)) {
      resolvedNode = canonicalBoneMap.get(canonicalTarget)!;
    } else if (canonicalAnyMap.has(canonicalTarget)) {
      resolvedNode = canonicalAnyMap.get(canonicalTarget)!;
    }

    if (resolvedNode) {
      matchedTracks++;
      const cloned = track.clone();
      cloned.name = `${resolvedNode}${propertyPath}`;
      tracks.push(cloned);
    } else {
      tracks.push(track);
    }
  }

  return {
    clip: new THREE.AnimationClip(clip.name, clip.duration, tracks),
    matchedTracks,
    totalTracks: clip.tracks.length,
  };
}

function findUpperBackBone(modelRoot: THREE.Object3D): THREE.Object3D | null {
  const priority = ['spine2', 'upperchest', 'chest', 'spine1', 'spine', 'torso', 'hips'];
  const byKey = new Map<string, THREE.Object3D>();
  modelRoot.traverse((obj) => {
    if (!obj.name) return;
    const key = canonicalBoneKey(obj.name);
    if (key && !byKey.has(key)) {
      byKey.set(key, obj);
    }
  });
  for (const k of priority) {
    const hit = byKey.get(k);
    if (hit) return hit;
  }
  return null;
}

function styleClonedRunnerMaterials(
  model: THREE.Object3D,
  opts: Runner3DOptions,
  castShadow: boolean,
  localMaterials: THREE.Material[],
): void {
  const jerseyColor = new THREE.Color(opts.jerseyColor);
  const shortsColor = new THREE.Color(opts.shortsColor);
  const shoeColor = new THREE.Color(opts.shoeAccent);
  const skinColor = new THREE.Color(opts.skinColor);
  const hairColor = new THREE.Color(opts.hairColor);
  const white = new THREE.Color(0xffffff);

  model.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;

    const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedMats = srcMats.map((src) => {
      const cloned = (src ? src.clone() : new THREE.MeshStandardMaterial()) as THREE.MeshStandardMaterial;
      localMaterials.push(cloned);

      if (cloned.isMeshStandardMaterial || (cloned as unknown as THREE.MeshPhongMaterial).color) {
        const label = `${mesh.name || ''} ${cloned.name || ''}`.toLowerCase();
        const isSkin = /(skin|face|head|hand|ear|body_skin|flesh)/.test(label);
        const isHair = /(hair|lash|brow|beard|mustache)/.test(label);
        const isEyeTeeth = /(eye|cornea|pupil|teeth|tongue|mouth|nail)/.test(label);
        const isShorts = /(short|pant|trouser|jean|bottom|tight|legging|pelvis)/.test(label);
        const isShoe = /(shoe|boot|sneaker|footwear|sole|sock)/.test(label);
        const isJoint = /(joint|skeleton|accent|strap|buckle|belt)/.test(label);
        const isExplicitJersey = /(jersey|shirt|top|torso|vest|jacket|hoodie|sweater|tshirt|tee|cloth|outfit|surface)/.test(label);

        if (isEyeTeeth) {
          // Keep eyes/teeth natural
        } else if (isHair) {
          if (!cloned.map) cloned.color.copy(hairColor);
          else cloned.color.copy(white).lerp(hairColor, 0.35);
        } else if (isSkin) {
          if (!cloned.map) cloned.color.copy(skinColor);
          else cloned.color.copy(white).lerp(skinColor, 0.16);
        } else if (isShorts) {
          if (!cloned.map) cloned.color.copy(shortsColor);
          else cloned.color.copy(white).lerp(shortsColor, 0.65);
        } else if (isShoe) {
          if (!cloned.map) cloned.color.copy(shoeColor);
          else cloned.color.copy(white).lerp(shoeColor, 0.65);
        } else if (isJoint) {
          cloned.color.copy(shortsColor);
        } else {
          if (!cloned.map) {
            cloned.color.copy(jerseyColor);
          } else {
            cloned.color.copy(white).lerp(jerseyColor, isExplicitJersey ? 0.82 : 0.66);
          }
        }

        if (cloned.isMeshStandardMaterial) {
          cloned.roughness = Math.max(0.38, Math.min(0.92, cloned.roughness ?? 0.74));
        }
        cloned.needsUpdate = true;
      }

      return cloned;
    });

    mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
  });
}

function createEmptyGenderPack(gender: GLBGender): GLBGenderPackState {
  return {
    gender,
    assets: {},
    clips: {},
    baseScene: null,
    baseRole: null,
    baseFileName: null,
    rawHeightM: TARGET_HEIGHT_BY_GENDER[gender],
    rawMinY: 0,
    modelScale: 1,
    modelOffsetY: 0,
    modelYawFix: 0,
  };
}

/**
 * Formats a compact user-facing status badge for the top `.glb` button (e.g. `H:4 F:4` or `4 .glb`).
 */
export function formatGLBStatusBadge(status: GLBPackStatus): string {
  if (!status.hasCustomModels) return '3D';
  const m = status.packs.male;
  const f = status.packs.female;
  if (m.hasModel && f.hasModel) {
    return `H:${m.count} F:${f.count}`;
  }
  if (f.hasModel) {
    return `F:${f.count}`;
  }
  return `${status.count} .glb`;
}

/**
 * Formats a concise French confirmation toast summarizing loaded `_male` and `_female` packs.
 */
export function formatGLBLoadedToast(status: GLBPackStatus, inRace = false): string {
  const m = status.packs.male;
  const f = status.packs.female;
  const suffix = inRace ? ' — coureurs mis à jour' : ' prêts pour la course';
  if (m.hasModel && f.hasModel) {
    return `Packs 3D actifs : Homme (${m.count}/4) · Femme (${f.count}/4)${suffix}`;
  }
  if (f.hasModel) {
    return `Pack Femme (${f.count}/4 .glb)${suffix}`;
  }
  if (m.hasModel) {
    return `Pack Homme (${m.count}/4 .glb)${suffix}`;
  }
  return `${status.count} animation${status.count > 1 ? 's' : ''} .glb${suffix}`;
}

/**
 * Manages user-uploaded custom `.glb` runner assets with 2 strictly isolated gender packs:
 * - `male`: `Jog Forward_male.glb`, `Walking_male.glb`, `Jogging Stumble_male.glb`, `Victory_male.glb`
 * - `female`: `Jog Forward_female.glb`, `Walking_female.glb`, `Jogging Stumble_female.glb`, `Victory_female.glb`
 * Each gender pack owns its own primary mesh (preferring `Jog Forward_<gender>.glb`),
 * its own independent `Box3` ground alignment (`y = 0`), and its own strictly isolated animation clips.
 */
export class GLBRunnerManager {
  private loader = new GLTFLoader();
  private packs: Record<GLBGender, GLBGenderPackState> = {
    male: createEmptyGenderPack('male'),
    female: createEmptyGenderPack('female'),
  };
  private listeners = new Set<(status: GLBPackStatus) => void>();
  private preloadListeners = new Set<(state: GLBPreloadState) => void>();
  private preloadPromise: Promise<GLBPackStatus> | null = null;
  private preloadState: GLBPreloadState = {
    loading: false,
    completed: false,
    attemptedCount: 0,
    loadedCount: 0,
    totalCount: BUNDLED_GLB_MODEL_FILES.length,
  };

  private buildPackStatus(gender: GLBGender): GLBGenderPackStatus {
    const pack = this.packs[gender];
    const loadedRoles: GLBAnimRole[] = [];
    const files: Partial<Record<GLBAnimRole, string>> = {};
    ALL_ROLES.forEach((role) => {
      const a = pack.assets[role];
      if (a) {
        loadedRoles.push(role);
        files[role] = a.fileName;
      } else if (pack.clips[role] && pack.baseRole) {
        loadedRoles.push(role);
        files[role] = pack.assets[pack.baseRole]?.fileName ?? role;
      }
    });
    return {
      gender,
      hasModel: pack.baseScene !== null,
      loadedRoles,
      files,
      count: loadedRoles.length,
      baseRole: pack.baseRole,
      baseFileName: pack.baseFileName,
      targetHeightM: TARGET_HEIGHT_BY_GENDER[gender],
      rawHeightM: pack.rawHeightM,
      rawMinY: pack.rawMinY,
      modelScale: pack.modelScale,
      modelOffsetY: pack.modelOffsetY,
    };
  }

  getStatus(): GLBPackStatus {
    const maleStatus = this.buildPackStatus('male');
    const femaleStatus = this.buildPackStatus('female');
    const primaryStatus = maleStatus.hasModel ? maleStatus : femaleStatus;
    const unionRoles = ALL_ROLES.filter(
      (r) => maleStatus.loadedRoles.includes(r) || femaleStatus.loadedRoles.includes(r),
    );
    const mergedFiles: Partial<Record<GLBAnimRole, string>> = {
      ...femaleStatus.files,
      ...maleStatus.files,
    };
    return {
      hasCustomModels: maleStatus.hasModel || femaleStatus.hasModel,
      loadedRoles: unionRoles,
      files: mergedFiles,
      count: maleStatus.count + femaleStatus.count,
      baseRole: primaryStatus.baseRole,
      packs: {
        male: maleStatus,
        female: femaleStatus,
      },
    };
  }

  hasCustomModels(): boolean {
    return this.packs.male.baseScene !== null || this.packs.female.baseScene !== null;
  }

  hasGenderPack(gender: GLBGender): boolean {
    return this.packs[gender].baseScene !== null;
  }

  /** Exposes currently bound clip map for a gender pack (defaults to the first loaded pack). */
  getBoundClips(gender?: GLBGender): Partial<Record<GLBAnimRole, THREE.AnimationClip>> {
    const g = gender ?? (this.packs.male.baseScene ? 'male' : 'female');
    return { ...this.packs[g].clips };
  }

  /** Exposes independent Box3 ground metrics for diagnostics and unit tests. */
  getGroundMetrics(gender: GLBGender): {
    hasModel: boolean;
    baseFileName: string | null;
    rawMinY: number;
    rawHeightM: number;
    targetHeightM: number;
    modelScale: number;
    modelOffsetY: number;
  } {
    const p = this.packs[gender];
    return {
      hasModel: p.baseScene !== null,
      baseFileName: p.baseFileName,
      rawMinY: p.rawMinY,
      rawHeightM: p.rawHeightM,
      targetHeightM: TARGET_HEIGHT_BY_GENDER[gender],
      modelScale: p.modelScale,
      modelOffsetY: p.modelOffsetY,
    };
  }

  /**
   * Directly registers parsed scene+clips into `male` and `female` dictionaries
   * by automatic filename suffix detection (`_male` / `_female`).
   * Un-suffixed legacy files default to the `male` pack so single-pack uploads remain compatible.
   */
  registerLoadedScenes(
    entries: { fileName: string; scene: THREE.Object3D; animations: THREE.AnimationClip[] }[],
  ): GLBPackStatus {
    const touchedGenders = new Set<GLBGender>();

    const parsed = entries.map((entry) => {
      const genderFromFile = classifyGLBGender(entry.fileName);
      const genderFromClip =
        entry.animations.map((c) => classifyGLBGender(c.name)).find((g): g is GLBGender => g !== null) ?? null;
      const gender: GLBGender = genderFromFile ?? genderFromClip ?? 'male';

      const roleFromFile = classifyGLBFileName(entry.fileName);
      const roleFromClips = classifyByClips(entry.animations);
      const role = roleFromFile ?? roleFromClips;

      return { ...entry, gender, role };
    });

    // Assign remaining unclassified files into unused LOCOMOTION slots within THEIR OWN gender dictionary only
    for (const gender of ALL_GENDERS) {
      const genderEntries = parsed.filter((e) => e.gender === gender);
      for (const entry of genderEntries) {
        if (entry.role) continue;
        const freeSlot = LOCOMOTION_ROLES.find(
          (r) => !genderEntries.some((p) => p.role === r) && !this.packs[gender].assets[r],
        );
        entry.role = freeSlot ?? 'jog';
      }
    }

    for (const entry of parsed) {
      const role = entry.role!;
      const gender = entry.gender;
      touchedGenders.add(gender);
      this.packs[gender].assets[role] = {
        role,
        gender,
        fileName: entry.fileName,
        scene: entry.scene,
        clips: entry.animations,
        hasSkinnedMesh: sceneHasSkinnedMesh(entry.scene),
      };
    }

    for (const gender of touchedGenders) {
      this.rebuildGenderPack(gender);
    }

    this.emitChange();
    return this.getStatus();
  }

  onChange(cb: (status: GLBPackStatus) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emitChange() {
    const status = this.getStatus();
    for (const cb of this.listeners) cb(status);
  }

  private loadGLBFile(file: File): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }> {
    const blobUrl = URL.createObjectURL(file);
    return new Promise((resolve, reject) => {
      this.loader.load(
        blobUrl,
        (gltf) => {
          URL.revokeObjectURL(blobUrl);
          const animations = gltf.animations ?? [];
          const gender = classifyGLBGender(file.name) ?? 'male';
          console.log(
            `[GLBRunnerManager:${gender}] Chargé "${file.name}" : ${animations.length} animation(s) trouvée(s)`,
            animations.map((c) => {
              const kw = classifyClipNameStrict(c.name);
              return `"${c.name || '(sans nom)'}" -> mot-clé: ${kw ?? 'aucun'} (${c.tracks.length} pistes, ${c.duration.toFixed(2)}s)`;
            }),
          );
          resolve({
            scene: gltf.scene,
            animations,
          });
        },
        undefined,
        (err) => {
          URL.revokeObjectURL(blobUrl);
          reject(err);
        },
      );
    });
  }

  /**
   * Loads up to 8 gendered `.glb` files (`Jog Forward_male.glb`, `Walking_male.glb`,
   * `Jogging Stumble_male.glb`, `Victory_male.glb`, and their `_female` counterparts),
   * or incremental / legacy single-pack `.glb` uploads.
   */
  async loadFromFiles(fileInput: FileList | File[]): Promise<GLBPackStatus> {
    const files = Array.from(fileInput).filter((f) => /\.(glb|gltf)$/i.test(f.name));
    if (files.length === 0) {
      throw new Error('Aucun fichier .glb ou .gltf sélectionné.');
    }

    const loaded: { fileName: string; scene: THREE.Object3D; animations: THREE.AnimationClip[] }[] = [];
    for (const file of files) {
      const gltf = await this.loadGLBFile(file);
      loaded.push({ fileName: file.name, scene: gltf.scene, animations: gltf.animations });
    }

    return this.registerLoadedScenes(loaded);
  }

  getPreloadState(): GLBPreloadState {
    return { ...this.preloadState };
  }

  onPreloadProgress(cb: (state: GLBPreloadState) => void): () => void {
    this.preloadListeners.add(cb);
    return () => {
      this.preloadListeners.delete(cb);
    };
  }

  private emitPreloadProgress() {
    const snap = this.getPreloadState();
    for (const cb of this.preloadListeners) cb(snap);
  }

  private parseGLBBuffer(
    fileName: string,
    buffer: ArrayBuffer,
  ): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }> {
    return new Promise((resolve, reject) => {
      this.loader.parse(
        buffer,
        '',
        (gltf) => {
          const animations = gltf.animations ?? [];
          const gender = classifyGLBGender(fileName) ?? 'male';
          console.log(
            `[GLBRunnerManager:${gender}] Préchargé "${fileName}" : ${animations.length} animation(s) trouvée(s)`,
          );
          resolve({
            scene: gltf.scene,
            animations,
          });
        },
        (err) => reject(err),
      );
    });
  }

  /**
   * Automatically preloads all 8 bundled `.glb` runner assets from `./models/` at startup
   * (e.g. `./models/Jog Forward_male.glb`, ..., `./models/Victory_female.glb`).
   * Missing files or SPA HTML fallback responses are silently skipped so the procedural
   * mannequin remains active as a zero-error fallback in previews and partial builds.
   */
  preloadBundledModels(
    baseDir = './models',
    options?: {
      fetchImpl?: typeof fetch;
      parseImpl?: (
        fileName: string,
        buffer: ArrayBuffer,
      ) => Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }>;
      force?: boolean;
    },
  ): Promise<GLBPackStatus> {
    if (this.preloadPromise && !options?.force) {
      return this.preloadPromise;
    }

    const fetchFn = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const parseFn = options?.parseImpl ?? ((fn: string, buf: ArrayBuffer) => this.parseGLBBuffer(fn, buf));

    this.preloadState = {
      loading: true,
      completed: false,
      attemptedCount: 0,
      loadedCount: 0,
      totalCount: BUNDLED_GLB_MODEL_FILES.length,
    };
    this.emitPreloadProgress();

    const run = async (): Promise<GLBPackStatus> => {
      if (!fetchFn) {
        this.preloadState = {
          loading: false,
          completed: true,
          attemptedCount: BUNDLED_GLB_MODEL_FILES.length,
          loadedCount: 0,
          totalCount: BUNDLED_GLB_MODEL_FILES.length,
        };
        this.emitPreloadProgress();
        return this.getStatus();
      }

      const loadedEntries: {
        fileName: string;
        scene: THREE.Object3D;
        animations: THREE.AnimationClip[];
      }[] = [];

      await Promise.all(
        BUNDLED_GLB_MODEL_FILES.map(async (fileName) => {
          const url = buildBundledModelUrl(fileName, baseDir);
          try {
            const res = await fetchFn(url);
            if (!res.ok) return;
            const contentType = res.headers?.get?.('content-type') ?? '';
            if (/text\/html|application\/xhtml/i.test(contentType)) return;
            const buffer = await res.arrayBuffer();
            if (!isValidGLBBuffer(buffer)) return;
            const parsed = await parseFn(fileName, buffer);
            loadedEntries.push({
              fileName,
              scene: parsed.scene,
              animations: parsed.animations,
            });
            this.preloadState.loadedCount += 1;
          } catch {
            // Silently fall back to procedural mannequin when a .glb asset is absent
          } finally {
            this.preloadState.attemptedCount += 1;
            this.emitPreloadProgress();
          }
        }),
      );

      if (loadedEntries.length > 0) {
        this.registerLoadedScenes(loadedEntries);
      }

      this.preloadState.loading = false;
      this.preloadState.completed = true;
      this.emitPreloadProgress();
      return this.getStatus();
    };

    this.preloadPromise = run();
    return this.preloadPromise;
  }

  /**
   * Rebuilds a single gender pack (`male` OR `female`) in complete isolation:
   * 1. Selects `Jog Forward_<gender>.glb` (`assets.jog`) as primary 3D base mesh (fallback: walk -> stumble -> victory).
   * 2. Computes `THREE.Box3` height & `min.y` strictly for THIS gender's mesh so feet rest at exact `y = 0`.
   * 3. Binds ONLY clips from THIS gender's dictionary (`packs[gender].assets`) to THIS gender's skeleton.
   */
  private rebuildGenderPack(gender: GLBGender) {
    const pack = this.packs[gender];

    // Prefer Jog Forward_<gender>.glb explicitly as base mesh (then walk -> stumble -> victory)
    const ordered: (GLBLoadedAsset | undefined)[] = [
      pack.assets.jog,
      pack.assets.walk,
      pack.assets.stumble,
      pack.assets.victory,
    ];
    const primary =
      (pack.assets.jog?.hasSkinnedMesh ? pack.assets.jog : undefined) ??
      ordered.find((a) => a?.hasSkinnedMesh) ??
      pack.assets.jog ??
      ordered.find(Boolean) ??
      null;

    if (!primary) {
      pack.baseScene = null;
      pack.baseRole = null;
      pack.baseFileName = null;
      pack.clips = {};
      return;
    }

    const isMixamo = hasMixamoRig(primary.scene);
    sanitizeSceneNodeNames(primary.scene);

    pack.baseScene = primary.scene;
    pack.baseRole = primary.role;
    pack.baseFileName = primary.fileName;

    // Compute independent Box3 strictly for this gender model so feet land at exact y = 0 on the trail
    primary.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(primary.scene);
    const size = new THREE.Vector3();
    box.getSize(size);
    const rawHeight = Math.max(0.01, size.y);
    const targetHeight = TARGET_HEIGHT_BY_GENDER[gender];
    pack.rawHeightM = rawHeight;
    pack.rawMinY = box.min.y;
    pack.modelScale = targetHeight / rawHeight;
    pack.modelOffsetY = -box.min.y * pack.modelScale;
    pack.modelYawFix = isMixamo ? Math.PI : 0;

    console.log(
      `[GLBRunnerManager:${gender}] Modèle de base "${primary.fileName}" : Box3 minY=${box.min.y.toFixed(3)}, hauteur=${rawHeight.toFixed(3)} -> scale=${pack.modelScale.toFixed(3)}, offsetY=${pack.modelOffsetY.toFixed(3)} (pieds à y=0)`,
    );

    // STRICT ISOLATION: only scan assets inside `pack.assets` (never touch the opposite gender!)
    const genderAssets = ALL_ROLES.map((r) => pack.assets[r]).filter((a): a is GLBLoadedAsset => Boolean(a));
    const nextClips: Partial<Record<GLBAnimRole, THREE.AnimationClip>> = {};

    ALL_ROLES.forEach((role) => {
      let chosenClip: THREE.AnimationClip | null = null;
      let sourceFile = '';

      const dedicatedAsset = pack.assets[role];
      const searchOrder = dedicatedAsset
        ? [dedicatedAsset, ...genderAssets.filter((a) => a !== dedicatedAsset)]
        : genderAssets;

      // Priority 1: Strict keyword match on exact `clip.name` within THIS gender pack
      for (const asset of searchOrder) {
        const strictHit = selectValidAnimationClip(asset.clips, role, {
          allowUnnamedFallback: false,
          expectedGender: gender,
        });
        if (strictHit && classifyClipNameStrict(strictHit.name) === role) {
          chosenClip = strictHit;
          sourceFile = asset.fileName;
          break;
        }
      }

      // Priority 2: Dedicated file named for this role + gender (e.g., `Jog Forward_female.glb` with Mixamo `mixamo.com`)
      if (!chosenClip && dedicatedAsset) {
        const fallbackHit = selectValidAnimationClip(dedicatedAsset.clips, role, {
          allowUnnamedFallback: true,
          expectedGender: gender,
        });
        if (fallbackHit) {
          chosenClip = fallbackHit;
          sourceFile = dedicatedAsset.fileName;
        }
      }

      if (!chosenClip) {
        if (dedicatedAsset) {
          console.log(
            `[GLBRunnerManager:${gender}] Aucun clip valide pour "${role}" dans "${dedicatedAsset.fileName}".`,
          );
        }
        return;
      }

      const clipName = `${role}_${gender}`;
      const sanitized = sanitizeLocomotionClip(chosenClip, clipName);
      const aligned = alignClipTrackNames(sanitized, primary.scene);
      nextClips[role] = aligned.clip;
      console.log(
        `[GLBRunnerManager:${gender}] Association stricte "${clipName}" <- "${sourceFile}" : clip "${chosenClip.name || clipName}" (${aligned.matchedTracks}/${aligned.totalTracks} pistes liées, durée ${aligned.clip.duration.toFixed(2)}s)`,
      );
    });

    pack.clips = nextClips;
  }

  /**
   * Instantiates an independent animated runner rig using the matching gender pack (`male` or `female`).
   * - Never mixes `_male` animations onto `_female` models or vice versa.
   * - Uses the selected gender's independent `Box3` ground alignment so feet sit at exact `y = 0`.
   * - Clones skeleton via `SkeletonUtils.clone()` and clones every material independently.
   * - Applies unique outfit colors, height variation (`0.95..1.05`), build variation, and dorsal bib kit.
   * - Strictly forbids playing Victory during the race (only unlocks when `distance >= raceTotalDistance`).
   */
  createRunnerRig(opts: Runner3DOptions, castShadow: boolean): Runner3DRig {
    const requestedGender: GLBGender = opts.gender ?? (opts.longHair ? 'female' : 'male');
    const resolvedGender: GLBGender | null = this.packs[requestedGender].baseScene
      ? requestedGender
      : this.packs[requestedGender === 'female' ? 'male' : 'female'].baseScene
        ? requestedGender === 'female'
          ? 'male'
          : 'female'
        : null;

    if (!resolvedGender) {
      throw new Error('GLBRunnerManager has no custom models loaded yet.');
    }

    const pack = this.packs[resolvedGender];
    const baseScene = pack.baseScene!;
    const targetHeightM = TARGET_HEIGHT_BY_GENDER[resolvedGender];

    const root = new THREE.Group();
    const heightScale = THREE.MathUtils.clamp(opts.buildScale ?? 1.0, 0.95, 1.05);
    const widthScale = THREE.MathUtils.clamp(opts.buildWidthScale ?? 1.0, 0.90, 1.10);
    const depthScale = THREE.MathUtils.clamp(opts.buildDepthScale ?? 1.0, 0.90, 1.10);
    root.scale.set(heightScale * widthScale, heightScale, heightScale * depthScale);

    const localMaterials: THREE.Material[] = [];
    const localGeoms: THREE.BufferGeometry[] = [];
    const localTextures: THREE.Texture[] = [];

    // Wrap cloned model so any baked root scale/position on the glTF scene is preserved
    // and normalized cleanly onto exact y = 0 for this gender's Box3
    const model = SkeletonUtils.clone(baseScene);
    const modelWrapper = new THREE.Group();
    modelWrapper.name = `RunnerModel_${resolvedGender}`;
    modelWrapper.add(model);
    modelWrapper.scale.setScalar(pack.modelScale);
    modelWrapper.position.y = pack.modelOffsetY;
    modelWrapper.rotation.y = pack.modelYawFix;
    modelWrapper.updateMatrixWorld(true);

    const holder = new THREE.Group();
    holder.add(modelWrapper);
    root.add(holder);

    // Clone every material independently and apply unique athletic outfit palette
    styleClonedRunnerMaterials(model, opts, castShadow, localMaterials);

    // Grounded soft contact shadow (at y = 0.02 so it stays strictly above y = 0)
    const shadowGeom = new THREE.CircleGeometry(0.46, 16);
    localGeoms.push(shadowGeom);
    const shadowMat = new THREE.MeshStandardMaterial({
      map: getSharedShadowTexture(),
      roughness: 1.0,
      metalness: 0.0,
      envMapIntensity: 0.0,
      transparent: true,
      depthWrite: false,
    });
    localMaterials.push(shadowMat);
    const shadowDisc = new THREE.Mesh(shadowGeom, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.02;
    root.add(shadowDisc);

    // Boost / hydration aura ring for player
    let auraRing: THREE.Mesh | null = null;
    if (opts.isPlayer) {
      const auraGeom = new THREE.RingGeometry(0.42, 0.52, 28);
      localGeoms.push(auraGeom);
      const auraMat = new THREE.MeshStandardMaterial({
        color: 0xf4a261,
        emissive: 0xf4a261,
        emissiveIntensity: 1.1,
        roughness: 0.6,
        metalness: 0.0,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      localMaterials.push(auraMat);
      auraRing = new THREE.Mesh(auraGeom, auraMat);
      auraRing.rotation.x = -Math.PI / 2;
      auraRing.position.y = 0.04;
      root.add(auraRing);
    }

    // Configure AnimationMixer strictly from THIS gender pack's clips (NEVER mixed across genders!)
    const mixer = new THREE.AnimationMixer(model);
    const locomotionFallback = pack.clips.jog ?? pack.clips.walk ?? pack.clips.stumble ?? null;

    const jogClip = pack.clips.jog ?? locomotionFallback;
    const walkClip = pack.clips.walk ?? locomotionFallback;
    const stumbleClip = pack.clips.stumble ?? null;
    const victoryClip = pack.clips.victory ?? null;

    const actions = {
      jog: jogClip ? mixer.clipAction(jogClip) : null,
      walk: walkClip && walkClip !== jogClip ? mixer.clipAction(walkClip) : null,
      stumble: stumbleClip ? mixer.clipAction(stumbleClip) : null,
      victory: victoryClip ? mixer.clipAction(victoryClip) : null,
    };

    const phaseOffset = opts.initialPhaseOffset ?? Math.random();

    if (actions.jog) {
      actions.jog.reset();
      actions.jog.setLoop(THREE.LoopRepeat, Infinity);
      actions.jog.enabled = true;
      actions.jog.setEffectiveWeight(1);
      actions.jog.setEffectiveTimeScale(1);
      actions.jog.time = phaseOffset * Math.max(0.05, jogClip?.duration ?? 0.7);
      actions.jog.play();
    }
    if (actions.walk) {
      actions.walk.setLoop(THREE.LoopRepeat, Infinity);
      actions.walk.enabled = true;
      actions.walk.setEffectiveWeight(0);
      actions.walk.setEffectiveTimeScale(1);
      actions.walk.time = phaseOffset * Math.max(0.05, walkClip?.duration ?? 1.0);
      actions.walk.play();
    }
    if (actions.stumble) {
      actions.stumble.setLoop(THREE.LoopOnce, 1);
      actions.stumble.clampWhenFinished = true;
      actions.stumble.enabled = true;
      actions.stumble.setEffectiveWeight(0);
    }
    if (actions.victory) {
      actions.victory.setLoop(THREE.LoopRepeat, Infinity);
      actions.victory.enabled = false;
      actions.victory.setEffectiveWeight(0);
      actions.victory.stop();
    }

    // Evaluate mixer immediately so skeleton bones exit T-pose right upon creation
    mixer.update(0.016);

    // High-visibility numbered Dorsal Race Bib + Colored Dorsal Band scaled to gender height
    const dorsalKit = new THREE.Group();
    dorsalKit.name = 'RunnerDorsalKit';
    const backZ = resolvedGender === 'female' ? 0.155 : 0.168;
    const restDorsalPos = new THREE.Vector3(0, targetHeightM * 0.70, backZ);
    dorsalKit.position.copy(restDorsalPos);

    const bandGeom = new THREE.BoxGeometry(0.32, 0.05, 0.03);
    localGeoms.push(bandGeom);
    const bandMat = new THREE.MeshStandardMaterial({
      color: opts.jerseyColor,
      emissive: opts.jerseyColor,
      emissiveIntensity: 0.16,
      roughness: 0.52,
      metalness: 0.05,
    });
    localMaterials.push(bandMat);
    const bandMesh = new THREE.Mesh(bandGeom, bandMat);
    bandMesh.position.set(0, 0.112, -0.006);
    bandMesh.castShadow = castShadow;
    dorsalKit.add(bandMesh);

    const bibFrameGeom = new THREE.BoxGeometry(0.246, 0.16, 0.012);
    localGeoms.push(bibFrameGeom);
    const bibFrameMat = new THREE.MeshStandardMaterial({
      color: opts.jerseyColor,
      roughness: 0.62,
      metalness: 0.04,
    });
    localMaterials.push(bibFrameMat);
    const bibFrame = new THREE.Mesh(bibFrameGeom, bibFrameMat);
    bibFrame.position.set(0, -0.025, 0);
    dorsalKit.add(bibFrame);

    const bibPlaneGeom = new THREE.PlaneGeometry(0.23, 0.146);
    localGeoms.push(bibPlaneGeom);
    const bibTex = typeof document !== 'undefined' ? createBibTexture(opts.bibText, opts.jerseyColor) : null;
    if (bibTex) localTextures.push(bibTex);
    const bibMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: bibTex,
      roughness: 0.65,
      metalness: 0.0,
    });
    localMaterials.push(bibMat);
    const bibPlane = new THREE.Mesh(bibPlaneGeom, bibMat);
    bibPlane.position.set(0, -0.025, 0.008);
    dorsalKit.add(bibPlane);

    holder.add(dorsalKit);

    const spineBone = findUpperBackBone(model);
    const restSpineLocal = new THREE.Vector3();
    const curSpineLocal = new THREE.Vector3();
    const spineDelta = new THREE.Vector3();
    let hasSpineRef = false;
    if (spineBone) {
      holder.updateMatrixWorld(true);
      spineBone.getWorldPosition(restSpineLocal);
      holder.worldToLocal(restSpineLocal);
      hasSpineRef = true;
    }

    let activeState: RunnerAnimState = 'jog';
    let currentAction: THREE.AnimationAction | null = actions.jog ?? actions.walk ?? null;
    let stumbleTimer = 0;
    let hasWon = false;
    const stumbleDuration = stumbleClip ? Math.min(2.2, Math.max(1.5, stumbleClip.duration)) : 1.5;
    let animTime = phaseOffset;
    let smoothedCurveLean = 0;
    const crossFadeSec = 0.35;
    const baseHolderPosY = holder.position.y;
    let idlePaused = false;

    const transitionAction = (
      nextAction: THREE.AnimationAction | null,
      duration = crossFadeSec,
      warp = true,
      forceReset = false,
    ) => {
      if (!nextAction) return;
      if (nextAction === currentAction && !forceReset) {
        if (!nextAction.isRunning()) nextAction.play();
        nextAction.enabled = true;
        return;
      }
      if (forceReset || !nextAction.isRunning()) {
        nextAction.reset();
      }
      nextAction.enabled = true;
      nextAction.setEffectiveWeight(1.0);
      nextAction.play();
      if (currentAction && currentAction !== nextAction) {
        nextAction.crossFadeFrom(currentAction, duration, warp);
      }
      currentAction = nextAction;
    };

    const triggerStumble = () => {
      if (hasWon) return;
      stumbleTimer = stumbleDuration;
      activeState = 'stumble';
      if (actions.stumble) {
        actions.stumble.setEffectiveTimeScale(1.0);
        transitionAction(actions.stumble, crossFadeSec * 0.7, false, true);
      }
    };

    const setHasWon = (won: boolean) => {
      hasWon = won;
      if (won) {
        stumbleTimer = 0;
        activeState = 'victory';
        if (actions.stumble && currentAction !== actions.stumble) {
          actions.stumble.setEffectiveWeight(0);
          actions.stumble.stop();
        }
        if (actions.victory) {
          actions.victory.setLoop(THREE.LoopRepeat, Infinity);
          actions.victory.setEffectiveTimeScale(1.0);
          transitionAction(actions.victory, crossFadeSec, false, true);
        } else {
          if (actions.jog) {
            actions.jog.setEffectiveWeight(0);
            actions.jog.stop();
          }
          if (actions.walk) {
            actions.walk.setEffectiveWeight(0);
            actions.walk.stop();
          }
        }
      }
    };

    const triggerVictory = (distanceKm: number, totalDistanceKm: number, rank = 1): boolean => {
      if (!(totalDistanceKm > 0 && distanceKm >= totalDistanceKm && rank === 1)) {
        return false;
      }
      setHasWon(true);
      return true;
    };

    const syncDorsalKitToSpine = () => {
      if (!spineBone || !hasSpineRef) return;
      holder.updateMatrixWorld(true);
      spineBone.getWorldPosition(curSpineLocal);
      holder.worldToLocal(curSpineLocal);
      spineDelta.copy(curSpineLocal).sub(restSpineLocal);
      spineDelta.x = THREE.MathUtils.clamp(spineDelta.x, -0.22, 0.22);
      spineDelta.y = THREE.MathUtils.clamp(spineDelta.y, -0.28, 0.28);
      spineDelta.z = THREE.MathUtils.clamp(spineDelta.z, -0.22, 0.22);
      dorsalKit.position.copy(restDorsalPos).add(spineDelta);
    };

    const updateIdle = (_dt: number, elapsedSec: number) => {
      activeState = 'idle';
      idlePaused = true;
      const idleAction = actions.walk ?? actions.jog;
      if (idleAction) {
        if (actions.jog && actions.jog !== idleAction) {
          actions.jog.setEffectiveWeight(0);
          actions.jog.paused = true;
        }
        if (actions.walk && actions.walk !== idleAction) {
          actions.walk.setEffectiveWeight(0);
          actions.walk.paused = true;
        }
        idleAction.enabled = true;
        idleAction.setEffectiveWeight(1);
        idleAction.paused = true;
        idleAction.time = 0;
        if (!idleAction.isRunning()) idleAction.play();
        currentAction = idleAction;
      }
      if (actions.victory) {
        actions.victory.setEffectiveWeight(0);
        actions.victory.enabled = false;
        if (actions.victory.isRunning()) actions.victory.stop();
      }
      // Sample exact frame 0 pose without advancing locomotion cycle
      mixer.update(0);
      syncDorsalKitToSpine();

      // Subtle living breathing / anticipation sway on the starting grid
      const phase = elapsedSec + phaseOffset * 6.28;
      const breath = Math.sin(phase * 2.1);
      const microSway = Math.sin(phase * 1.15);
      holder.position.y = baseHolderPosY + breath * 0.008;
      holder.rotation.x = -0.018 + breath * 0.012;
      holder.rotation.z = microSway * 0.016;

      if (auraRing) {
        const mat = auraRing.material as THREE.MeshStandardMaterial;
        mat.opacity = 0;
        auraRing.visible = false;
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
      if (idlePaused) {
        idlePaused = false;
        holder.position.y = baseHolderPosY;
        if (actions.jog) {
          actions.jog.paused = false;
          actions.jog.time = phaseOffset * Math.max(0.05, jogClip?.duration ?? 0.7);
        }
        if (actions.walk) {
          actions.walk.paused = false;
          actions.walk.time = phaseOffset * Math.max(0.05, walkClip?.duration ?? 1.0);
        }
      }
      animTime += safeDt;

      if (hasWon) {
        // Strictly lock Victory animation once won: NEVER return to walk or jog, keep mixer advancing!
        activeState = 'victory';
        if (actions.victory) {
          actions.victory.setLoop(THREE.LoopRepeat, Infinity);
          if (currentAction !== actions.victory) {
            transitionAction(actions.victory, crossFadeSec, false, true);
          }
          if (!actions.victory.isRunning()) actions.victory.play();
          actions.victory.enabled = true;
          actions.victory.setEffectiveTimeScale(1.0);
        } else {
          if (actions.jog) actions.jog.setEffectiveTimeScale(0.35);
          if (actions.walk) actions.walk.setEffectiveTimeScale(0.35);
        }
        if (auraRing) {
          const mat = auraRing.material as THREE.MeshStandardMaterial;
          mat.color.setHex(0xfbbf24);
          mat.emissive.setHex(0xfbbf24);
          mat.opacity = 0.72 + Math.sin(animTime * 6.0) * 0.18;
          auraRing.visible = true;
        }
        holder.rotation.x = 0;
        smoothedCurveLean *= safeDt > 0 ? Math.exp(-8 * safeDt) : 0;
        holder.rotation.z = smoothedCurveLean;
        mixer.update(safeDt);
        syncDorsalKitToSpine();
        return;
      }

      if (actions.victory) {
        actions.victory.setEffectiveWeight(0);
        actions.victory.enabled = false;
        if (actions.victory.isRunning()) actions.victory.stop();
      }

      if (stumbleTimer > 0) {
        stumbleTimer = Math.max(0, stumbleTimer - safeDt);
      }

      const isStumbling = stumbleTimer > 0;
      const shouldWalk = !isStumbling && (walking || speedKmh < WALK_TO_JOG_SPEED_KMH);
      activeState = isStumbling ? 'stumble' : shouldWalk ? 'walk' : 'jog';

      if (actions.jog) {
        actions.jog.setEffectiveTimeScale(THREE.MathUtils.clamp(speedKmh / 11.4, 0.62, 1.9));
      }
      if (actions.walk) {
        actions.walk.setEffectiveTimeScale(THREE.MathUtils.clamp(speedKmh / 5.2, 0.55, 1.52));
      }

      // Smooth 0.35s crossFadeFrom transitions across jog <-> walk <-> stumble
      const desiredAction =
        isStumbling && actions.stumble
          ? actions.stumble
          : shouldWalk
            ? (actions.walk ?? actions.jog)
            : (actions.jog ?? actions.walk);
      if (desiredAction && desiredAction !== currentAction) {
        transitionAction(desiredAction, crossFadeSec, !isStumbling, false);
      }

      const fallbackStumblePitch =
        isStumbling && !actions.stumble ? Math.sin((stumbleTimer / stumbleDuration) * Math.PI) * 0.28 : 0;
      // Distinct forward power-hiking lean when climbing steep walls (like pushing hands on thighs)
      const powerHikeExtra = shouldWalk && slope > 0.55 ? -Math.min(0.18, (slope - 0.55) * 0.22) : 0;
      const targetSlopePitch =
        slope >= 0 ? -slope * 0.27 + powerHikeExtra : -slope * 0.19;
      holder.rotation.x = THREE.MathUtils.clamp(targetSlopePitch, -0.44, 0.22) - fallbackStumblePitch;

      // Subtle, athletic lateral body roll into trail curves and steering shifts
      const leanAlpha = safeDt > 0 ? 1 - Math.exp(-8.5 * safeDt) : 1;
      smoothedCurveLean += (THREE.MathUtils.clamp(curveLean, -0.18, 0.18) - smoothedCurveLean) * leanAlpha;
      holder.rotation.z = smoothedCurveLean;

      mixer.update(safeDt);
      syncDorsalKitToSpine();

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

    const emptyGroup = new THREE.Group();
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
      gender: resolvedGender,
      update: (delta: number, speedKmh: number) => updateAnimation(delta, speedKmh),
      updateAnimation,
      updateIdle,
      triggerStumble,
      triggerVictory,
      setHasWon,
      getHasWon: () => hasWon,
      getAnimState: () => activeState,
      updatePose: (_phase, walking, slope, boostActive, hydroActive, curveLean = 0) => {
        updateAnimation(0, walking ? 5.2 : 11.5, walking, slope, boostActive, hydroActive, curveLean);
      },
      dispose: () => {
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
        for (const gm of localGeoms) gm.dispose();
        for (const m of localMaterials) m.dispose();
        for (const t of localTextures) t.dispose();
      },
    };
  }

  clear() {
    this.packs = {
      male: createEmptyGenderPack('male'),
      female: createEmptyGenderPack('female'),
    };
    this.preloadPromise = null;
    this.preloadState = {
      loading: false,
      completed: false,
      attemptedCount: 0,
      loadedCount: 0,
      totalCount: BUNDLED_GLB_MODEL_FILES.length,
    };
    this.emitChange();
  }
}

/** Shared singleton so uploaded .glb models persist across races within the session. */
export const sharedGLBRunnerManager = new GLBRunnerManager();

/**
 * Connects a top UI button to a hidden multi-file `.glb` picker supporting up to 8 gendered files
 * (`Jog Forward_male.glb`, `Walking_male.glb`, `Jogging Stumble_male.glb`, `Victory_male.glb`,
 * and their `_female` counterparts).
 */
export function setupGLBUploadButton(
  button: HTMLButtonElement | HTMLElement,
  manager: GLBRunnerManager = sharedGLBRunnerManager,
  options: GLBUploadButtonOptions = {},
): () => void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.glb,.gltf,model/gltf-binary,model/gltf+json';
  input.multiple = true;
  input.style.display = 'none';
  input.dataset.testid = 'glb-file-input';
  document.body.appendChild(input);

  const onClick = () => {
    input.value = '';
    input.click();
  };

  const onChange = async () => {
    const files = input.files ? Array.from(input.files) : [];
    if (files.length === 0) return;
    options.onFilesSelected?.(files);
    options.onLoading?.(true);
    try {
      const status = await manager.loadFromFiles(files);
      options.onLoaded?.(status);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossible de charger le fichier .glb.';
      options.onError?.(msg);
    } finally {
      options.onLoading?.(false);
    }
  };

  button.addEventListener('click', onClick);
  input.addEventListener('change', onChange);

  return () => {
    button.removeEventListener('click', onClick);
    input.removeEventListener('change', onChange);
    if (input.parentNode) input.parentNode.removeChild(input);
  };
}
