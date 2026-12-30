import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Runner3DOptions, Runner3DRig } from './threeRunner';

export type GLBAnimRole = 'jog' | 'walk' | 'stumble';
export type RunnerAnimState = 'walk' | 'jog' | 'stumble';

export interface GLBLoadedAsset {
  role: GLBAnimRole;
  fileName: string;
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

export interface GLBPackStatus {
  hasCustomModels: boolean;
  loadedRoles: GLBAnimRole[];
  files: Partial<Record<GLBAnimRole, string>>;
  count: number;
  baseRole: GLBAnimRole | null;
}

export interface GLBUploadButtonOptions {
  onLoaded?: (status: GLBPackStatus) => void;
  onLoading?: (loading: boolean) => void;
  onError?: (message: string) => void;
  onFilesSelected?: (files: File[]) => void;
}

export const WALK_TO_JOG_SPEED_KMH = 6.5;
const TARGET_RUNNER_HEIGHT_M = 1.76;
const STUMBLE_DEFAULT_DURATION_S = 1.15;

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
 * Classifies an uploaded `.glb` file by filename (matching Jog Forward.glb, Walking.glb, Jogging Stumble.glb,
 * plus common English/French synonyms). Falls back to clip-name inspection when needed.
 */
export function classifyGLBFileName(fileName: string): GLBAnimRole | null {
  const n = fileName.toLowerCase();
  if (/stumble|trip|fall|chute|trebuch/.test(n)) return 'stumble';
  if (/walk|marche/.test(n)) return 'walk';
  if (/jog|run|forward|sprint|course/.test(n)) return 'jog';
  return null;
}

function classifyByClips(clips: THREE.AnimationClip[]): GLBAnimRole | null {
  for (const clip of clips) {
    const guessed = classifyGLBFileName(clip.name);
    if (guessed) return guessed;
  }
  return null;
}

function hasMixamoRig(root: THREE.Object3D): boolean {
  let found = false;
  root.traverse((obj) => {
    if (found) return;
    if (/mixamorig/i.test(obj.name)) found = true;
  });
  return found;
}

/**
 * Strips horizontal root-motion (X/Z translation on Hips/Root tracks) while preserving vertical bounce (Y),
 * so Mixamo/custom locomotion clips loop seamlessly in-place synchronized with the race physics engine.
 */
function sanitizeLocomotionClip(source: THREE.AnimationClip, name: string): THREE.AnimationClip {
  const clip = source.clone();
  clip.name = name;
  const newTracks: THREE.KeyframeTrack[] = [];

  for (const track of clip.tracks) {
    const lower = track.name.toLowerCase();
    const isRootPos =
      track instanceof THREE.VectorKeyframeTrack &&
      lower.endsWith('.position') &&
      /(hips|pelvis|root|armature|mixamorig:?hips)/.test(lower);

    if (isRootPos) {
      const vals = Float32Array.from(track.values);
      if (vals.length >= 3) {
        const baseX = vals[0];
        const baseZ = vals[2];
        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = baseX;
          vals[i + 2] = baseZ;
        }
      }
      newTracks.push(new THREE.VectorKeyframeTrack(track.name, Float32Array.from(track.times), vals));
    } else {
      newTracks.push(track);
    }
  }

  return new THREE.AnimationClip(name, Math.max(0.1, clip.duration), newTracks);
}

/**
 * Retargets bone track prefixes (e.g. `mixamorig:Hips` vs `mixamorigHips`) when animation clips come
 * from separate uploaded GLBs that use slightly different node naming.
 */
function alignClipTrackNames(clip: THREE.AnimationClip, modelRoot: THREE.Object3D): THREE.AnimationClip {
  const nodeNames = new Set<string>();
  const strippedMap = new Map<string, string>();
  modelRoot.traverse((obj) => {
    if (!obj.name) return;
    nodeNames.add(obj.name);
    strippedMap.set(obj.name.replace(/^mixamorig:?/i, ''), obj.name);
  });

  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of clip.tracks) {
    const dotIdx = track.name.indexOf('.');
    if (dotIdx <= 0) {
      tracks.push(track);
      continue;
    }
    const targetNode = track.name.slice(0, dotIdx);
    const propPath = track.name.slice(dotIdx);
    if (nodeNames.has(targetNode)) {
      tracks.push(track);
      continue;
    }
    const mapped = strippedMap.get(targetNode.replace(/^mixamorig:?/i, ''));
    if (mapped) {
      const cloned = track.clone();
      cloned.name = `${mapped}${propPath}`;
      tracks.push(cloned);
    } else {
      tracks.push(track);
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/**
 * Manages user-uploaded custom `.glb` runner assets (`Jog Forward.glb`, `Walking.glb`, `Jogging Stumble.glb`).
 * Keeps the default mannequin fallback active at startup until the user imports their models.
 */
export class GLBRunnerManager {
  private loader = new GLTFLoader();
  private assets: Partial<Record<GLBAnimRole, GLBLoadedAsset>> = {};
  private clips: Partial<Record<GLBAnimRole, THREE.AnimationClip>> = {};
  private baseScene: THREE.Object3D | null = null;
  private baseRole: GLBAnimRole | null = null;
  private modelScale = 1;
  private modelOffsetY = 0;
  private modelYawFix = 0;
  private listeners = new Set<(status: GLBPackStatus) => void>();

  getStatus(): GLBPackStatus {
    const loadedRoles: GLBAnimRole[] = [];
    const files: Partial<Record<GLBAnimRole, string>> = {};
    (['jog', 'walk', 'stumble'] as const).forEach((role) => {
      const a = this.assets[role];
      if (a) {
        loadedRoles.push(role);
        files[role] = a.fileName;
      }
    });
    return {
      hasCustomModels: this.baseScene !== null,
      loadedRoles,
      files,
      count: loadedRoles.length,
      baseRole: this.baseRole,
    };
  }

  hasCustomModels(): boolean {
    return this.baseScene !== null;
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
          resolve({
            scene: gltf.scene,
            animations: gltf.animations ?? [],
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
   * Loads up to 3 `.glb` files selected by the user (`Jog Forward.glb`, `Walking.glb`, `Jogging Stumble.glb`).
   * Incremental uploads are merged cleanly so selecting files one-by-one or all together both work.
   */
  async loadFromFiles(fileInput: FileList | File[]): Promise<GLBPackStatus> {
    const files = Array.from(fileInput).filter((f) => /\.(glb|gltf)$/i.test(f.name));
    if (files.length === 0) {
      throw new Error('Aucun fichier .glb ou .gltf sélectionné.');
    }

    const parsed: { file: File; gltf: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }; role: GLBAnimRole | null }[] = [];
    for (const file of files) {
      const gltf = await this.loadGLBFile(file);
      const role = classifyGLBFileName(file.name) ?? classifyByClips(gltf.animations);
      parsed.push({ file, gltf, role });
    }

    // Assign any remaining unclassified files into unused role slots in standard order
    const fallbackOrder: GLBAnimRole[] = ['jog', 'walk', 'stumble'];
    for (const entry of parsed) {
      if (entry.role) continue;
      const freeSlot = fallbackOrder.find((r) => !parsed.some((p) => p.role === r) && !this.assets[r]);
      entry.role = freeSlot ?? 'jog';
    }

    for (const entry of parsed) {
      const role = entry.role!;
      this.assets[role] = {
        role,
        fileName: entry.file.name,
        scene: entry.gltf.scene,
        clips: entry.gltf.animations,
      };
    }

    this.rebuildBaseRigAndClips();
    this.emitChange();
    return this.getStatus();
  }

  private rebuildBaseRigAndClips() {
    // Prefer Jog Forward as primary rigged character mesh; fall back to Walking or Stumble
    const primary = this.assets.jog ?? this.assets.walk ?? this.assets.stumble ?? null;
    if (!primary) {
      this.baseScene = null;
      this.baseRole = null;
      return;
    }

    this.baseScene = primary.scene;
    this.baseRole = primary.role;

    // Normalize scale & grounding to match Crête & Foulée trail scale (~1.76m, feet at y=0)
    const box = new THREE.Box3().setFromObject(primary.scene);
    const size = new THREE.Vector3();
    box.getSize(size);
    const height = Math.max(0.01, size.y);
    this.modelScale = TARGET_RUNNER_HEIGHT_M / height;
    this.modelOffsetY = -box.min.y * this.modelScale;

    // Mixamo models face +Z while our trail runs toward -Z (back facing the chase camera)
    this.modelYawFix = hasMixamoRig(primary.scene) ? Math.PI : 0;

    // Build sanitized, aligned AnimationClips for each role
    const nextClips: Partial<Record<GLBAnimRole, THREE.AnimationClip>> = {};
    (['jog', 'walk', 'stumble'] as const).forEach((role) => {
      const asset = this.assets[role];
      const rawClip = asset?.clips?.[0] ?? null;
      if (!rawClip) return;
      const sanitized = sanitizeLocomotionClip(rawClip, role);
      nextClips[role] = alignClipTrackNames(sanitized, primary.scene);
    });
    this.clips = nextClips;
  }

  /**
   * Instantiates an independent animated runner rig from the uploaded GLB pack.
   * Uses SkeletonUtils.clone so player and every AI competitor animate independently.
   */
  createRunnerRig(opts: Runner3DOptions, castShadow: boolean): Runner3DRig {
    if (!this.baseScene) {
      throw new Error('GLBRunnerManager has no custom models loaded yet.');
    }

    const root = new THREE.Group();
    const buildScale = opts.buildScale ?? 1.0;
    root.scale.setScalar(buildScale);

    const localMaterials: THREE.Material[] = [];
    const localGeoms: THREE.BufferGeometry[] = [];

    const model = SkeletonUtils.clone(this.baseScene);
    model.scale.setScalar(this.modelScale);
    model.position.y = this.modelOffsetY;
    model.rotation.y = this.modelYawFix;

    const holder = new THREE.Group();
    holder.add(model);
    root.add(holder);

    // Subtle outfit color tint so player & AI competitors remain distinguishable in the peloton
    const tintTarget = new THREE.Color(opts.isPlayer ? '#ffffff' : opts.jerseyColor);
    const white = new THREE.Color(0xffffff);
    model.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const clonedMats = mats.map((src) => {
        const cloned = (src ? src.clone() : new THREE.MeshStandardMaterial()) as THREE.MeshStandardMaterial;
        localMaterials.push(cloned);
        if (cloned.isMeshStandardMaterial) {
          if (!opts.isPlayer) {
            const isJerseyMesh = /(jersey|shirt|torso|top|vest)/i.test(mesh.name);
            if (isJerseyMesh && !cloned.map) {
              cloned.color.copy(tintTarget);
            } else if (cloned.map) {
              cloned.color.lerp(tintTarget, isJerseyMesh ? 0.55 : 0.25);
            } else if (!isJerseyMesh) {
              const baseLum = cloned.color.r * 0.299 + cloned.color.g * 0.587 + cloned.color.b * 0.114;
              if (baseLum > 0.35) {
                cloned.color.copy(white).lerp(tintTarget, 0.58);
              }
            }
          }
          cloned.roughness = Math.max(0.35, Math.min(0.95, cloned.roughness ?? 0.72));
        }
        return cloned;
      });
      mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
    });

    // Grounded soft contact shadow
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

    // Configure AnimationMixer with Jog Forward / Walking / Jogging Stumble cross-fading
    const mixer = new THREE.AnimationMixer(model);
    const primaryFallback = this.clips.jog ?? this.clips.walk ?? this.clips.stumble ?? null;

    const jogClip = this.clips.jog ?? primaryFallback;
    const walkClip = this.clips.walk ?? primaryFallback;
    const stumbleClip = this.clips.stumble ?? null;

    const jogAction = jogClip ? mixer.clipAction(jogClip) : null;
    const walkAction = walkClip && walkClip !== jogClip ? mixer.clipAction(walkClip) : null;
    const stumbleAction = stumbleClip ? mixer.clipAction(stumbleClip) : null;

    const phaseOffset = opts.initialPhaseOffset ?? Math.random();
    if (jogAction) {
      jogAction.setLoop(THREE.LoopRepeat, Infinity);
      jogAction.enabled = true;
      jogAction.setEffectiveWeight(1);
      jogAction.time = phaseOffset * (jogClip?.duration ?? 0.7);
      jogAction.play();
    }
    if (walkAction) {
      walkAction.setLoop(THREE.LoopRepeat, Infinity);
      walkAction.enabled = true;
      walkAction.setEffectiveWeight(0);
      walkAction.time = phaseOffset * (walkClip?.duration ?? 1.0);
      walkAction.play();
    }
    if (stumbleAction) {
      stumbleAction.setLoop(THREE.LoopOnce, 1);
      stumbleAction.clampWhenFinished = true;
      stumbleAction.enabled = true;
      stumbleAction.setEffectiveWeight(0);
    }

    mixer.update(0);

    let activeState: RunnerAnimState = 'jog';
    let stumbleTimer = 0;
    const stumbleDuration = stumbleClip ? Math.min(2.2, Math.max(0.75, stumbleClip.duration)) : STUMBLE_DEFAULT_DURATION_S;
    let animTime = phaseOffset;

    const triggerStumble = () => {
      stumbleTimer = stumbleDuration;
      activeState = 'stumble';
      if (stumbleAction) {
        stumbleAction.reset();
        stumbleAction.setEffectiveTimeScale(1.0);
        stumbleAction.setEffectiveWeight(1);
        stumbleAction.play();
      }
    };

    const updateAnimation = (
      dt: number,
      speedKmh: number,
      _walking: boolean,
      slope: number,
      boostActive: boolean,
      hydroActive: boolean,
    ) => {
      animTime += dt;

      if (stumbleTimer > 0) {
        stumbleTimer = Math.max(0, stumbleTimer - dt);
      }

      const isStumbling = stumbleTimer > 0;
      const shouldWalk = !isStumbling && speedKmh < WALK_TO_JOG_SPEED_KMH;
      activeState = isStumbling ? 'stumble' : shouldWalk ? 'walk' : 'jog';

      const wLerp = Math.min(1, dt * (isStumbling ? 16.0 : 8.5));
      const targetStumble = isStumbling && stumbleAction ? 1.0 : 0.0;
      const targetWalk = !isStumbling && shouldWalk && walkAction ? 1.0 : 0.0;
      const targetJog = Math.max(0, 1.0 - targetStumble - targetWalk);

      if (jogAction) {
        jogAction.setEffectiveWeight(THREE.MathUtils.lerp(jogAction.getEffectiveWeight(), targetJog, wLerp));
        jogAction.timeScale = THREE.MathUtils.clamp(speedKmh / 11.4, 0.62, 1.9);
      }
      if (walkAction) {
        walkAction.setEffectiveWeight(THREE.MathUtils.lerp(walkAction.getEffectiveWeight(), targetWalk, wLerp));
        walkAction.timeScale = THREE.MathUtils.clamp(speedKmh / 5.2, 0.55, 1.45);
      }
      if (stumbleAction) {
        const wStum = THREE.MathUtils.lerp(stumbleAction.getEffectiveWeight(), targetStumble, wLerp);
        stumbleAction.setEffectiveWeight(wStum);
        if (!isStumbling && wStum < 0.02) {
          stumbleAction.stop();
        }
      }

      // If no stumble clip was supplied, add a subtle physical forward pitch dip while stumbling
      const fallbackStumblePitch =
        isStumbling && !stumbleAction ? Math.sin((stumbleTimer / stumbleDuration) * Math.PI) * 0.28 : 0;
      holder.rotation.x = THREE.MathUtils.clamp(-slope * 0.14, -0.14, 0.16) - fallbackStumblePitch;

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
      updateAnimation,
      triggerStumble,
      getAnimState: () => activeState,
      updatePose: (_phase, walking, slope, boostActive, hydroActive) => {
        updateAnimation(0, walking ? 5.2 : 11.5, walking, slope, boostActive, hydroActive);
      },
      dispose: () => {
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
        for (const gm of localGeoms) gm.dispose();
        for (const m of localMaterials) m.dispose();
      },
    };
  }

  clear() {
    this.assets = {};
    this.clips = {};
    this.baseScene = null;
    this.baseRole = null;
    this.emitChange();
  }
}

/** Shared singleton so uploaded .glb models persist across races within the session. */
export const sharedGLBRunnerManager = new GLBRunnerManager();

/**
 * Connects a top UI button to a hidden multi-file `.glb` picker so selecting
 * `Jog Forward.glb`, `Walking.glb`, and `Jogging Stumble.glb` loads them into `manager`.
 * Returns a cleanup function that removes all DOM listeners and the hidden input.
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
