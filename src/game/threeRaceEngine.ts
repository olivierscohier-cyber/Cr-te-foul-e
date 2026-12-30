import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { BOT_FIRST_NAMES, BOT_JERSEY_COLORS, getEquipmentById } from './catalog';
import {
  applySurfaceAndStumbleModifiers,
  buildRaceCourse,
  computeRunnerDynamics,
  computeStartPosition,
  createBotCompetitorProfile,
  generateHorizonMountains,
  resolveRunnerCollision,
  type RunnerCollisionBody,
} from './rules';
import {
  buildCourseElevationProfile,
  computeSlopeCameraAdjustment,
  computeValleyBankOffset,
  evaluateTerrainHeightAtXZ,
  sampleElevationAtProgress,
  type CourseElevationProfile,
} from './elevationProfile';
import { resolveCombinedSteerInput } from './controls';
import { soundEngine } from './audio';
import { createProceduralTextureSet, type ProceduralTextureSet } from './threeTextures';
import {
  createRunner3D,
  type Runner3DOptions,
  type Runner3DRig,
} from './threeRunner';
import {
  GLBRunnerManager,
  WALK_TO_JOG_SPEED_KMH,
  sharedGLBRunnerManager,
} from './glbRunnerManager';
import { TrailParticleSystem } from './trailParticles';
import {
  WeatherEffectsController,
  computeRainSlipRiskPerSec,
  computeWetTrailMaterialParams,
  evaluateWeatherState,
  type WeatherBlendState,
} from './weatherSystem';
import {
  FERN_WIND_CONFIG,
  GRASS_WIND_CONFIG,
  TREE_FOLIAGE_WIND_CONFIG,
  applyGPUWindToMaterial,
  computeWindStrengthForWeather,
  createSharedWindUniforms,
  type WindUniforms,
} from './vegetationWind';
import type {
  CharacterData,
  FinishedRaceOutcome,
  InventoryState,
  LiveRaceHud,
  RaceDefinition,
  RaceSegment,
  Sex,
  TerrainType,
  WeatherMode,
} from './types';

export type CameraViewMode = 'chase' | 'panorama';

export interface ThreeRaceEngineOptions {
  container: HTMLElement;
  race: RaceDefinition;
  character: CharacterData;
  inventory: InventoryState;
  lastRacePosition: number | null;
  usedFreePass: boolean;
  glbManager?: GLBRunnerManager;
  onHudUpdate: (hud: LiveRaceHud) => void;
  onFinish: (outcome: FinishedRaceOutcome) => void;
}

interface TrailObstacle {
  segIdx: number;
  progress: number;
  laneX: number; // -1..+1 track coordinate
  kind: 'log' | 'rock';
  halfWidth: number;
}

interface PathSample {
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

interface BotState {
  id: number;
  name: string;
  character: CharacterData;
  inventory: InventoryState;
  progress: number;
  laneX: number;
  targetLaneX: number;
  effort: number;
  cruiseEffort: number;
  sprintKickEffort: number;
  energy: number;
  recovering: boolean;
  boostTimer: number;
  boostStrength: number;
  hydrationTimer: number;
  hydrationChargesLeft: number;
  powderLeft: number;
  gelLeft: number;
  stumbleSlowTimer: number;
  obstacleCooldown: number;
  rainSlipCooldown: number;
  bumpCooldown: number;
  speedKmh: number;
  stridePhase: number;
  footstepAccum: number;
  footSide: -1 | 1;
  laneTimer: number;
  opts: Runner3DOptions;
  rig: Runner3DRig;
}

const LANE_WIDTH = 2.5;
const TOTAL_TRACK_HALF_W = LANE_WIDTH * 1.5;
const SEGMENT_LEN = 5.4;

// Reusable module-scope math helpers (zero GC inside animation loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _dummy = new THREE.Object3D();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function makeSeededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createArchTexture(label: string, bgHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 114, 512, 14);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 62px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGradeSignTexture(label: string, kind: 'climb' | 'descent'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d')!;

  // Weathered alpine trail signpost plate
  ctx.fillStyle = '#182026';
  ctx.fillRect(0, 0, 256, 144);

  // Colored top strip (warm terracotta/orange for climbs, alpine emerald/sky for descents)
  const accent = kind === 'climb' ? '#ea580c' : '#16a34a';
  const accentLight = kind === 'climb' ? '#fb923c' : '#38bdf8';
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, 22);

  // Crisp inner border
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 244, 132);

  // Slope triangle icon on left
  ctx.save();
  ctx.strokeStyle = accentLight;
  ctx.fillStyle = accentLight;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (kind === 'climb') {
    ctx.moveTo(26, 108);
    ctx.lineTo(74, 54);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(76, 52);
    ctx.lineTo(60, 56);
    ctx.lineTo(71, 68);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.moveTo(26, 54);
    ctx.lineTo(74, 108);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(76, 110);
    ctx.lineTo(60, 106);
    ctx.lineTo(71, 94);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Grade text (+12%, -9%)
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 58px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 166, 84);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ThreeRaceEngine {
  private container: HTMLElement;
  private race: RaceDefinition;
  private character: CharacterData;
  private inventory: InventoryState;
  private usedFreePass: boolean;
  private onHudUpdate: (hud: LiveRaceHud) => void;
  private onFinish: (outcome: FinishedRaceOutcome) => void;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fillLight: THREE.DirectionalLight;
  private sunDir = new THREE.Vector3();
  private sky: Sky | null = null;
  private textures: ProceduralTextureSet;
  private envMapTex: THREE.Texture | null = null;
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private elevationProfile: CourseElevationProfile;
  private visualAltScale = 0.2;
  private segments: RaceSegment[];
  private pathSamples: PathSample[] = [];
  private totalParticipants: number;
  private targetBaseProgressPerSec: number;

  private playerRunnerOpts!: Runner3DOptions;
  private playerRig: Runner3DRig;
  private bots: BotState[] = [];
  private obstacles: TrailObstacle[] = [];
  private glbManager: GLBRunnerManager;
  private unsubscribeGLB: (() => void) | null = null;
  private riverMeshes: THREE.Mesh[] = [];
  private snowPoints: THREE.Points | null = null;
  private trailParticles: TrailParticleSystem;
  private weatherEffects: WeatherEffectsController;
  private weatherMode: WeatherMode = 'auto';
  private weatherState: WeatherBlendState;
  private windUniforms: WindUniforms = createSharedWindUniforms();
  private lastAppliedWetness = -1;
  private wetMaterialBaselines: {
    mat: THREE.MeshStandardMaterial;
    roughness: number;
    metalness: number;
    envMapIntensity: number;
    baseColor: THREE.Color;
    isMud: boolean;
  }[] = [];

  private disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  private resizeObserver: ResizeObserver;

  // Game loop state
  private frameId = 0;
  private running = false;
  private paused = false;
  private finished = false;
  private disposed = false;
  private timer = new THREE.Timer();
  private cameraMode: CameraViewMode = 'chase';

  // Player physics
  private progress = 0;
  private elapsedSeconds = 0;
  private playerX = 0; // -1..+1 inside track
  private playerVx = 0;
  private effort = 50;
  private energy = 100;
  private speedKmh = 11.5;
  private prevSpeedKmh = 11.5;
  private stridePhase = 0;
  private footstepAccum = 0;
  private playerFootSide: -1 | 1 = -1;
  private shakeTrauma = 0;
  private bumpCooldown = 0;
  private obstacleCooldown = 0;
  private rainSlipCooldown = 0;
  private stumbleSlowTimer = 0;
  private bumpFlash = 0;
  private slippedFlash = 0;
  private hudTimer = 0;

  // Consumables
  private hydrationMaxCharges = 0;
  private hydrationChargesLeft = 0;
  private hydrationTimer = 0;
  private powderLeft = 0;
  private gelLeft = 0;
  private powderUsed = 0;
  private gelUsed = 0;
  private boostTimer = 0;
  private boostStrength = 0;

  // Input flags & analog gamepad axis
  private steerLeftHeld = false;
  private steerRightHeld = false;
  private analogSteerAxis = 0;
  private targetLaneX: number | null = null;
  private effortUpHeld = false;
  private effortDownHeld = false;
  private prevGamepadButtons = [false, false, false];
  private onWindowResize = () => this.resize();

  // Smoothed camera state
  private currentCamPos = new THREE.Vector3(0, 3.2, 6.2);
  private currentCamLook = new THREE.Vector3(0, 1.5, -14);
  private smoothedCamGrade = 0;

  constructor(opts: ThreeRaceEngineOptions) {
    this.container = opts.container;
    this.race = opts.race;
    this.character = opts.character;
    this.inventory = { ...opts.inventory };
    this.usedFreePass = opts.usedFreePass;
    this.onHudUpdate = opts.onHudUpdate;
    this.onFinish = opts.onFinish;
    this.glbManager = opts.glbManager ?? sharedGLBRunnerManager;

    this.elevationProfile = buildCourseElevationProfile(this.race);
    this.segments = buildRaceCourse(this.race, this.elevationProfile);
    // Keep visual 3D steepness proportional to authentic grade % across every race distance (5 km -> 170 km)
    const worldTrackLengthM = Math.max(200, (this.segments.length - 1) * SEGMENT_LEN);
    this.visualAltScale = (worldTrackLengthM / Math.max(500, this.elevationProfile.totalDistanceM)) * 1.45;
    this.totalParticipants = this.race.botCount + 1;
    this.targetBaseProgressPerSec = 1 / Math.max(25, this.race.durationSeconds);

    const hydroItem = getEquipmentById(this.inventory.equippedHydrationId);
    this.hydrationMaxCharges = hydroItem?.hydrationCharges ?? 0;
    this.hydrationChargesLeft = this.hydrationMaxCharges;
    this.powderLeft = this.inventory.powderCount;
    this.gelLeft = this.inventory.gelCount;

    // 1. Initialize WebGL Renderer with ACESFilmicToneMapping, SRGBColorSpace & soft shadows
    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.race.biome === 'alpine' ? 0.68 : 0.72;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.dataset.testid = 'race-canvas';
    this.container.appendChild(this.renderer.domElement);

    // 2. Scene & Exponential Morning Mist Fog matched to golden-hour Sky horizon
    this.scene = new THREE.Scene();
    const fogColor =
      this.race.biome === 'alpine'
        ? 0xdce4ec
        : this.race.biome === 'forest'
          ? 0xd8d9c8
          : 0xebd9c3;
    this.scene.background = new THREE.Color(fogColor);
    this.scene.fog = new THREE.FogExp2(
      fogColor,
      this.race.biome === 'forest' ? 0.0056 : this.race.biome === 'alpine' ? 0.0038 : 0.0046,
    );

    // 3. Camera (far plane large enough for the physical Sky dome)
    const rect = this.container.getBoundingClientRect();
    const initW = Math.max(280, rect.width || window.innerWidth);
    const initH = Math.max(280, rect.height || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, initW / initH, 0.25, 1600);

    // 4. Physical Golden-Morning Sky (Sky addon) + PMREM environment generated from it
    this.buildGoldenMorningSky();

    // 5. Golden Morning Lighting Rig matched to physical sun direction
    const hemiSky =
      this.race.biome === 'alpine'
        ? 0xbad6f2
        : this.race.biome === 'forest'
          ? 0xdce6cf
          : 0xffe6c4;
    const hemiGround =
      this.race.biome === 'alpine'
        ? 0x626b75
        : this.race.biome === 'forest'
          ? 0x3b4929
          : 0x5c683d;
    this.hemiLight = new THREE.HemisphereLight(hemiSky, hemiGround, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      this.race.biome === 'alpine' ? 0xffe8c8 : 0xffd79e,
      2.8,
    );
    this.sunLight.position.copy(this.sunDir).multiplyScalar(64);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 1024;
    this.sunLight.shadow.mapSize.height = 1024;
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 160;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool sky fill opposite the golden sun so shadows retain natural detail
    this.fillLight = new THREE.DirectionalLight(0x9bc0e8, 0.52);
    this.fillLight.position.set(-this.sunDir.x * 40, 26, -this.sunDir.z * 40);
    this.scene.add(this.fillLight);

    // 6. Build Procedural PBR Textures & Full 3D World
    this.textures = createProceduralTextureSet(this.renderer);
    this.registerWettableTrailMaterials();
    this.buildPathSpline();
    this.buildDistantMountains();
    this.buildTrailAndValleys();
    this.buildStartRunway();
    this.buildEnvironmentalProps();
    this.buildSnowfallIfAlpine();

    // 7. Ultra-lightweight recycled THREE.Points particle system (ochre heel dust + translucent water splashes)
    this.trailParticles = new TrailParticleSystem(420);
    this.trailParticles.setViewportScale(initH, this.renderer.getPixelRatio());
    this.scene.add(this.trailParticles.points);

    // 7b. Dynamic atmosphere & weather system (misty morning, forest sun halo/gobo, wind-slanted trail rain)
    this.weatherEffects = new WeatherEffectsController(420);
    this.scene.add(this.weatherEffects.group);
    this.weatherState = evaluateWeatherState(
      0,
      this.race.baseAltitudeM,
      this.race.baseAltitudeM,
      this.race.elevationGainM,
      this.race.biome,
      this.weatherMode,
    );
    this.applyWeatherEnvironment(true);

    // 8. Build Player & Rival 3D Runners (instant procedural start, upgraded seamlessly to animated GLB via GLTFLoader!)
    this.playerRunnerOpts = {
      jerseyColor: '#d9532f',
      shortsColor: '#141a1e',
      skinColor: '#e4b393',
      hairColor: this.character.sex === 'femme' ? '#3a2417' : '#231b17',
      shoeAccent:
        this.inventory.equippedShoesId === 'shoe_apex_400'
          ? '#eab308'
          : this.inventory.equippedShoesId === 'shoe_carbon_260'
            ? '#38bdf8'
            : '#d9532f',
      packColor: '#2c3d4a',
      bibText: '1',
      isPlayer: true,
      longHair: this.character.sex === 'femme',
      gender: this.character.sex === 'femme' ? 'female' : 'male',
      hasPack: Boolean(this.inventory.equippedHydrationId),
      isVestPack: Boolean(this.inventory.equippedHydrationId?.includes('vest')),
      hasHeadphones: this.inventory.hasHeadphones,
      hasWatch: this.inventory.hasGpsWatch,
      buildScale: 1.0,
      buildWidthScale: 1.0,
      buildDepthScale: 1.0,
      initialPhaseOffset: 0.24,
    };
    this.playerRig = createRunner3D(this.playerRunnerOpts, !this.isSoftwareGl);
    this.scene.add(this.playerRig.root);

    const startRank = computeStartPosition(opts.lastRacePosition, this.totalParticipants);
    this.spawnBots(startRank);

    // If bundled ./models/*.glb packs are already preloaded, apply immediately;
    // otherwise trigger background preloading and keep the procedural mannequin as seamless fallback.
    if (this.glbManager.hasCustomModels()) {
      this.replaceRunnersWithCustomGLB();
    } else {
      void this.glbManager.preloadBundledModels('./models');
    }

    // Listen for completion of background ./models/ preloading so runners upgrade seamlessly
    this.unsubscribeGLB = this.glbManager.onChange((status) => {
      if (this.disposed || !status.hasCustomModels) return;
      this.replaceRunnersWithCustomGLB();
    });

    // Initial placement & warm camera framing (advances initial pose immediately out of T-pose)
    this.syncWorldTransforms(0.016, true);
    this.resize();
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('orientationchange', this.onWindowResize);
    window.addEventListener('resize', this.onWindowResize);
    this.pushHud(true);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Unified 3D terrain height query using cubic interpolation on `elevationProfile.elevationPoints`
   * so terrain mesh, trail ribbon, trees, obstacles, signposts, and runner feet match with zero offset.
   */
  public getTerrainHeight(x: number, z: number): number {
    return evaluateTerrainHeightAtXZ(
      x,
      z,
      this.pathSamples,
      this.elevationProfile,
      this.visualAltScale,
      TOTAL_TRACK_HALF_W,
      this.race.biome,
      this.segments,
    );
  }

  private buildPathSpline() {
    this.pathSamples = [];
    const n = this.segments.length;
    let x = 0;
    let y = 0;
    let z = 0;
    let yaw = 0; // 0 = looking along -Z

    for (let i = 0; i < n; i++) {
      const seg = this.segments[i];
      const prog = n > 1 ? i / (n - 1) : 0;
      const sample = sampleElevationAtProgress(this.elevationProfile, prog);
      const nextY = (sample.altitudeM - this.elevationProfile.baseAltitudeM) * this.visualAltScale;
      const dy = i > 0 ? nextY - y : 0;
      y = nextY;

      // Slight graceful curving S-bends around mountain terrain
      yaw += seg.curve * 0.048;
      yaw = Math.max(-0.55, Math.min(0.55, yaw));

      const tx = Math.sin(yaw);
      const tz = -Math.cos(yaw);
      const len = Math.hypot(tx, dy / SEGMENT_LEN, tz) || 1;
      const rx = Math.cos(yaw);
      const rz = Math.sin(yaw);

      this.pathSamples.push({
        x,
        y,
        z,
        tx: tx / len,
        ty: (dy / SEGMENT_LEN) / len,
        tz: tz / len,
        rx,
        rz,
        yaw,
      });

      x += tx * SEGMENT_LEN;
      z += tz * SEGMENT_LEN;
    }
  }

  private samplePathAtProgress(prog: number): {
    x: number;
    y: number;
    z: number;
    tx: number;
    ty: number;
    tz: number;
    rx: number;
    rz: number;
    yaw: number;
    segIdx: number;
  } {
    const pClamped = Math.max(0, Math.min(1, prog));
    const maxIdx = this.pathSamples.length - 1;
    const f = pClamped * maxIdx;
    const i0 = Math.floor(f);
    const i1 = Math.min(maxIdx, i0 + 1);
    const t = f - i0;
    const a = this.pathSamples[i0];
    const b = this.pathSamples[i1];
    const elev = sampleElevationAtProgress(this.elevationProfile, pClamped);
    const cubicY = (elev.altitudeM - this.elevationProfile.baseAltitudeM) * this.visualAltScale;
    return {
      x: a.x + (b.x - a.x) * t,
      y: cubicY,
      z: a.z + (b.z - a.z) * t,
      tx: a.tx + (b.tx - a.tx) * t,
      ty: a.ty + (b.ty - a.ty) * t,
      tz: a.tz + (b.tz - a.tz) * t,
      rx: a.rx + (b.rx - a.rx) * t,
      rz: a.rz + (b.rz - a.rz) * t,
      yaw: a.yaw + (b.yaw - a.yaw) * t,
      segIdx: i0,
    };
  }

  private buildGoldenMorningSky() {
    const sky = new Sky();
    sky.scale.setScalar(1000);
    sky.name = 'goldenMorningSky';

    const uniforms = sky.material.uniforms;
    let turbidity = 4.6;
    if (this.race.biome === 'alpine') {
      turbidity = 3.0;
      uniforms['rayleigh'].value = 1.6;
      uniforms['mieCoefficient'].value = 0.004 * (turbidity / 2);
      uniforms['mieDirectionalG'].value = 0.8;
    } else if (this.race.biome === 'forest') {
      turbidity = 5.0;
      uniforms['rayleigh'].value = 1.35;
      uniforms['mieCoefficient'].value = 0.005 * (turbidity / 2);
      uniforms['mieDirectionalG'].value = 0.82;
    } else {
      turbidity = 4.2;
      uniforms['rayleigh'].value = 1.5;
      uniforms['mieCoefficient'].value = 0.0045 * (turbidity / 2);
      uniforms['mieDirectionalG'].value = 0.82;
    }
    uniforms['cloudCoverage'].value = this.race.biome === 'alpine' ? 0.3 : 0.38;

    // Golden morning low sun elevation positioned forward-right so rim light & mountain haze glow warmly
    const elevationDeg =
      this.race.biome === 'alpine' ? 18 : this.race.biome === 'forest' ? 15 : 16;
    const azimuthDeg =
      this.race.biome === 'alpine' ? 148 : this.race.biome === 'forest' ? 154 : 142;

    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    this.sunDir.setFromSphericalCoords(1, phi, theta).normalize();
    uniforms['sunPosition'].value.copy(this.sunDir);
    uniforms['showSunDisc'].value = 1;

    // Generate physically based PMREM environment map directly from the golden morning Sky
    // Disable sun disc during baking (per Sky addon docs) to avoid extreme HDR/NaN artifacts
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileCubemapShader();
    const skyEnvScene = new THREE.Scene();
    const skyClone = new Sky();
    skyClone.scale.setScalar(80);
    const cu = skyClone.material.uniforms;
    cu['rayleigh'].value = uniforms['rayleigh'].value;
    cu['mieCoefficient'].value = uniforms['mieCoefficient'].value;
    cu['mieDirectionalG'].value = uniforms['mieDirectionalG'].value;
    cu['sunPosition'].value.copy(this.sunDir);
    cu['cloudCoverage'].value = 0.0;
    cu['showSunDisc'].value = 0;
    skyEnvScene.add(skyClone);

    // Subtle matte warm-earth lower hemisphere so reflected light on ground/shadow sides stays natural
    const envGroundColor =
      this.race.biome === 'alpine'
        ? 0x76808a
        : this.race.biome === 'forest'
          ? 0x455635
          : 0x677548;
    const envGroundGeom = new THREE.SphereGeometry(78, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
    const envGroundMat = new THREE.MeshStandardMaterial({
      color: envGroundColor,
      emissive: envGroundColor,
      emissiveIntensity: 0.35,
      roughness: 1.0,
      metalness: 0.0,
      side: THREE.BackSide,
    });
    skyEnvScene.add(new THREE.Mesh(envGroundGeom, envGroundMat));

    // Bake sky into PMREM with linear irradiance (no double tone-mapping)
    const prevToneMapping = this.renderer.toneMapping;
    const prevExposure = this.renderer.toneMappingExposure;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.envRT = this.pmremGenerator.fromScene(skyEnvScene, 0.04);
    this.envMapTex = this.envRT.texture;
    this.scene.environment = this.envMapTex;
    this.scene.environmentIntensity = 0.55;

    this.renderer.toneMapping = prevToneMapping;
    this.renderer.toneMappingExposure = prevExposure;

    envGroundGeom.dispose();
    envGroundMat.dispose();
    skyClone.geometry.dispose();
    skyClone.material.dispose();

    this.sky = sky;
    this.disposables.push(sky.geometry, sky.material);
    this.scene.add(sky);
  }

  private buildDistantMountains() {
    // Distant horizon mountain massif strictly verified >= 125m outside the entire trail corridor
    const specs = generateHorizonMountains(
      this.pathSamples,
      this.race.biome,
      this.race.distanceKm,
      125,
    );

    const mountainGroup = new THREE.Group();
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6c757d, roughness: 0.94, metalness: 0.02, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf1f6fa, roughness: 0.72, metalness: 0.04, flatShading: true });
    this.disposables.push(rockMat, snowMat);

    for (const m of specs) {
      const baseGeom = new THREE.ConeGeometry(m.radius, m.height, 7, 1);
      const peakMesh = new THREE.Mesh(baseGeom, rockMat);
      peakMesh.position.set(m.x, m.y, m.z);
      peakMesh.rotation.y = m.rotationY;
      mountainGroup.add(peakMesh);
      this.disposables.push(baseGeom);

      if (m.hasSnowCap) {
        const capH = m.height * 0.44;
        const capR = m.radius * 0.46;
        const capGeom = new THREE.ConeGeometry(capR, capH, 7, 1);
        const capMesh = new THREE.Mesh(capGeom, snowMat);
        capMesh.position.set(m.x, m.y + m.height * 0.285, m.z);
        capMesh.rotation.y = m.rotationY;
        mountainGroup.add(capMesh);
        this.disposables.push(capGeom);
      }
    }
    this.scene.add(mountainGroup);
  }

  private buildTrailAndValleys() {
    const n = this.pathSamples.length;
    const terrainKeys: TerrainType[] = ['route', 'foret', 'roche', 'neige', 'montee', 'descente', 'plaine'];

    // Group lane quads by terrain type so we only emit <= 7 textured PBR draw calls for the ENTIRE course!
    const laneBuffers: Record<TerrainType, { pos: number[]; uv: number[]; col: number[]; idx: number[]; vOffset: number }> = {
      route: { pos: [], uv: [], col: [], idx: [], vOffset: 0 },
      foret: { pos: [], uv: [], col: [], idx: [], vOffset: 0 },
      roche: { pos: [], uv: [], col: [], idx: [], vOffset: 0 },
      neige: { pos: [], uv: [], col: [], idx: [], vOffset: 0 },
      montee: { pos: [], uv: [], col: [], idx: [], vOffset: 0 },
      descente: { pos: [], uv: [], col: [], idx: [], vOffset: 0 },
      plaine: { pos: [], uv: [], col: [], idx: [], vOffset: 0 },
    };

    // Per-terrain vertex tints: beaten warm earth/clean center vs. mossy/grassy outer trail edges
    const laneTint = (terrain: TerrainType): { center: THREE.Color; edge: THREE.Color } => {
      switch (terrain) {
        case 'foret':
          return { center: new THREE.Color(0xf2e0c4), edge: new THREE.Color(0x5d8242) };
        case 'montee':
          return { center: new THREE.Color(0xf4dec2), edge: new THREE.Color(0x6e8850) };
        case 'plaine':
          return { center: new THREE.Color(0xf2e8c8), edge: new THREE.Color(0x6b9444) };
        case 'roche':
          return { center: new THREE.Color(0xe6e0d8), edge: new THREE.Color(0x88947c) };
        case 'descente':
          return { center: new THREE.Color(0xdce6ec), edge: new THREE.Color(0x7c927c) };
        case 'neige':
          return { center: new THREE.Color(0xffffff), edge: new THREE.Color(0xd7e4ec) };
        case 'route':
        default:
          return { center: new THREE.Color(0xffffff), edge: new THREE.Color(0xcbd3c0) };
      }
    };

    // Valley terrain left/right buffers (smooth undulating landscape extending 98m out on each side!)
    const sideCols = 5;
    const valleyPos: number[] = [];
    const valleyUv: number[] = [];
    const valleyIdx: number[] = [];
    const valleyMeta: { c: number; altFrac: number }[] = [];
    const sideOffsets = [0, 7, 19, 38, 66, 98];

    // Balisage border strips (red & white curbing along left & right edges)
    const curbRedPos: number[] = [];
    const curbRedIdx: number[] = [];
    const curbWhitePos: number[] = [];
    const curbWhiteIdx: number[] = [];

    const laneEdges = [-TOTAL_TRACK_HALF_W, -LANE_WIDTH * 0.5, LANE_WIDTH * 0.5, TOTAL_TRACK_HALF_W];

    // Unified flanking hillside offset identical to getTerrainHeight(x, z) -> zero offset for all props
    const slopeHeight = (side: -1 | 1, segIdx: number, colIdx: number) => {
      if (colIdx === 0) return -0.02;
      return computeValleyBankOffset(
        side,
        segIdx,
        sideOffsets[colIdx],
        this.race.biome,
        Boolean(this.segments[segIdx]?.hasRiver),
      );
    };

    const rowStride = sideOffsets.length * 2;
    const minAlt = Math.min(...this.segments.map((s) => s.altitudeM));
    const maxAlt = Math.max(...this.segments.map((s) => s.altitudeM));
    const altRange = Math.max(1, maxAlt - minAlt);

    for (let i = 0; i < n; i++) {
      const p = this.pathSamples[i];
      const seg = this.segments[i];
      const altFrac = (seg.altitudeM - minAlt) / altRange;

      // Left valley vertices (outer -> inner)
      for (let c = sideCols; c >= 0; c--) {
        const dist = sideOffsets[c];
        const off = -(TOTAL_TRACK_HALF_W + dist);
        const h = slopeHeight(-1, i, c);
        valleyPos.push(p.x + p.rx * off, p.y + h, p.z + p.rz * off);
        valleyUv.push(c / sideCols, i * 0.08);
        valleyMeta.push({ c, altFrac });
      }

      // Right valley vertices (inner -> outer)
      for (let c = 0; c <= sideCols; c++) {
        const dist = sideOffsets[c];
        const off = TOTAL_TRACK_HALF_W + dist;
        const h = slopeHeight(1, i, c);
        valleyPos.push(p.x + p.rx * off, p.y + h, p.z + p.rz * off);
        valleyUv.push(c / sideCols, i * 0.08);
        valleyMeta.push({ c, altFrac });
      }

      if (i < n - 1) {
        const pNext = this.pathSamples[i + 1];
        // Valley side quads
        for (let c = 0; c < sideCols; c++) {
          // Left side
          const l0 = i * rowStride + c;
          const l1 = l0 + 1;
          const l2 = (i + 1) * rowStride + c;
          const l3 = l2 + 1;
          valleyIdx.push(l0, l1, l2, l1, l3, l2);

          // Right side
          const r0 = i * rowStride + (sideCols + 1) + c;
          const r1 = r0 + 1;
          const r2 = (i + 1) * rowStride + (sideCols + 1) + c;
          const r3 = r2 + 1;
          valleyIdx.push(r0, r1, r2, r1, r3, r2);
        }

        // 3 Track lanes with vertex coloring (beaten earth center -> mossy outer edges)
        for (let l = 0; l < 3; l++) {
          const terrain = seg.lanes[l];
          const buf = laneBuffers[terrain];
          const e0 = laneEdges[l];
          const e1 = laneEdges[l + 1];
          const v0 = buf.vOffset;
          const tint = laneTint(terrain);
          const cLeft = l === 0 ? tint.edge : tint.center;
          const cRight = l === 2 ? tint.edge : tint.center;

          buf.pos.push(
            p.x + p.rx * e0, p.y, p.z + p.rz * e0,
            p.x + p.rx * e1, p.y, p.z + p.rz * e1,
            pNext.x + pNext.rx * e0, pNext.y, pNext.z + pNext.rz * e0,
            pNext.x + pNext.rx * e1, pNext.y, pNext.z + pNext.rz * e1,
          );
          buf.col.push(
            cLeft.r, cLeft.g, cLeft.b,
            cRight.r, cRight.g, cRight.b,
            cLeft.r, cLeft.g, cLeft.b,
            cRight.r, cRight.g, cRight.b,
          );
          const vStart = i * 0.05;
          const vEnd = (i + 1) * 0.05;
          buf.uv.push(0, vStart, 1, vStart, 0, vEnd, 1, vEnd);
          buf.idx.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
          buf.vOffset += 4;
        }

        // Alternating red & white balisage curb bands
        const isRed = i % 2 === 0;
        const cPos = isRed ? curbRedPos : curbWhitePos;
        const cIdx = isRed ? curbRedIdx : curbWhiteIdx;
        for (const side of [-1, 1] as const) {
          const baseV = cPos.length / 3;
          const inOff = side * TOTAL_TRACK_HALF_W;
          const outOff = side * (TOTAL_TRACK_HALF_W + 0.24);
          cPos.push(
            p.x + p.rx * inOff, p.y + 0.04, p.z + p.rz * inOff,
            p.x + p.rx * outOff, p.y + 0.02, p.z + p.rz * outOff,
            pNext.x + pNext.rx * inOff, pNext.y + 0.04, pNext.z + pNext.rz * inOff,
            pNext.x + pNext.rx * outOff, pNext.y + 0.02, pNext.z + pNext.rz * outOff,
          );
          if (side === 1) {
            cIdx.push(baseV, baseV + 1, baseV + 2, baseV + 1, baseV + 3, baseV + 2);
          } else {
            cIdx.push(baseV + 1, baseV, baseV + 2, baseV, baseV + 3, baseV + 2);
          }
        }
      }
    }

    // Build Valley Mesh and compute normals BEFORE slope-based vertex coloring
    const valleyGeom = new THREE.BufferGeometry();
    valleyGeom.setAttribute('position', new THREE.Float32BufferAttribute(valleyPos, 3));
    valleyGeom.setAttribute('uv', new THREE.Float32BufferAttribute(valleyUv, 2));
    valleyGeom.setIndex(valleyIdx);
    valleyGeom.computeVertexNormals();

    const normAttr = valleyGeom.getAttribute('normal') as THREE.BufferAttribute;
    const valleyCol: number[] = [];
    const mossNear = new THREE.Color(
      this.race.biome === 'forest' ? 0x527437 : this.race.biome === 'alpine' ? 0x5d7643 : 0x6f9446,
    );
    const grassDeep = new THREE.Color(
      this.race.biome === 'forest' ? 0x3b5829 : this.race.biome === 'alpine' ? 0x4f6440 : 0x527235,
    );
    const screeColor = new THREE.Color(0x746d5b);
    const rockGrey = new THREE.Color(0x74797e);
    const rockDark = new THREE.Color(0x565b61);
    const snowTint = new THREE.Color(0xdbe4ea);
    const tmpCol = new THREE.Color();

    for (let v = 0; v < valleyMeta.length; v++) {
      const { c, altFrac } = valleyMeta[v];
      const ny = Math.abs(normAttr.getY(v));
      const slopeSteep = THREE.MathUtils.clamp((0.975 - ny) / 0.125, 0, 1);

      // Start from mossy shoulder grass -> deeper forest/meadow green
      tmpCol.copy(mossNear).lerp(grassDeep, THREE.MathUtils.clamp(c / 4, 0, 1));

      // Blend earthy scree transition on moderate banks
      if (slopeSteep > 0.08) {
        const screeT = THREE.MathUtils.smoothstep(slopeSteep, 0.08, 0.45);
        tmpCol.lerp(screeColor, screeT * 0.78);
      }
      // Expose crisp grey granite rock on steeper embankments & slopes
      if (slopeSteep > 0.25) {
        const rockT = THREE.MathUtils.smoothstep(slopeSteep, 0.25, 0.78);
        const rShade = rockGrey.clone().lerp(rockDark, THREE.MathUtils.clamp((c - 2) * 0.3, 0, 1));
        tmpCol.lerp(rShade, rockT);
      }
      // Alpine summit snow dust only on flatter upper ridges so cliffs remain exposed grey rock!
      if (this.race.biome === 'alpine' && (altFrac > 0.55 || c >= 4)) {
        const snowCover = THREE.MathUtils.clamp((1 - slopeSteep * 0.9) * (c >= 4 ? 0.9 : 0.72), 0, 0.92);
        tmpCol.lerp(snowTint, snowCover);
      }

      valleyCol.push(tmpCol.r, tmpCol.g, tmpCol.b);
    }

    valleyGeom.setAttribute('color', new THREE.Float32BufferAttribute(valleyCol, 3));
    this.disposables.push(valleyGeom);

    const valleyMesh = new THREE.Mesh(
      valleyGeom,
      this.race.biome === 'alpine' ? this.textures.snowValleyMaterial : this.textures.valleyMaterial,
    );
    valleyMesh.receiveShadow = true;
    this.scene.add(valleyMesh);

    // Build each terrain lane ribbon mesh
    for (const k of terrainKeys) {
      const buf = laneBuffers[k];
      if (buf.pos.length === 0) continue;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
      geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
      geom.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
      geom.setIndex(buf.idx);
      geom.computeVertexNormals();
      this.disposables.push(geom);

      const mesh = new THREE.Mesh(geom, this.textures.terrainMaterials[k]);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }

    // Build Curbs
    const curbRedMat = new THREE.MeshStandardMaterial({ color: 0xd9532f, roughness: 0.7 });
    const curbWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 });
    this.disposables.push(curbRedMat, curbWhiteMat);
    if (curbRedPos.length > 0) {
      const gR = new THREE.BufferGeometry();
      gR.setAttribute('position', new THREE.Float32BufferAttribute(curbRedPos, 3));
      gR.setIndex(curbRedIdx);
      gR.computeVertexNormals();
      this.disposables.push(gR);
      const mR = new THREE.Mesh(gR, curbRedMat);
      mR.receiveShadow = true;
      this.scene.add(mR);
    }
    if (curbWhitePos.length > 0) {
      const gW = new THREE.BufferGeometry();
      gW.setAttribute('position', new THREE.Float32BufferAttribute(curbWhitePos, 3));
      gW.setIndex(curbWhiteIdx);
      gW.computeVertexNormals();
      this.disposables.push(gW);
      const mW = new THREE.Mesh(gW, curbWhiteMat);
      mW.receiveShadow = true;
      this.scene.add(mW);
    }
  }

  private buildStartRunway() {
    // Extend textured trail & grassy valley backwards 34m behind start line so camera never sees a cut edge!
    const p0 = this.pathSamples[0];
    if (!p0) return;
    const runLen = 34;
    const seg0 = this.segments[0];
    const laneEdges = [-TOTAL_TRACK_HALF_W, -LANE_WIDTH * 0.5, LANE_WIDTH * 0.5, TOTAL_TRACK_HALF_W];

    const grp = new THREE.Group();
    grp.position.set(p0.x, p0.y, p0.z);
    grp.rotation.y = -p0.yaw;

    for (let li = 0; li < 3; li++) {
      const terrain = seg0.lanes[li];
      const mat = this.textures.terrainMaterials[terrain];
      const g = new THREE.PlaneGeometry(LANE_WIDTH, runLen, 1, 1);
      // Supply matching vertex colors because all 7 trail materials have vertexColors: true!
      const cCenter =
        terrain === 'foret'
          ? new THREE.Color(0xf2e0c4)
          : terrain === 'montee'
            ? new THREE.Color(0xf4dec2)
            : terrain === 'plaine'
              ? new THREE.Color(0xf2e8c8)
              : new THREE.Color(0xf4f6f4);
      const cEdge =
        terrain === 'foret'
          ? new THREE.Color(0x5d8242)
          : terrain === 'montee'
            ? new THREE.Color(0x6e8850)
            : terrain === 'plaine'
              ? new THREE.Color(0x6b9444)
              : terrain === 'neige'
                ? new THREE.Color(0xd7e4ec)
                : new THREE.Color(0xcbd3c0);
      const cLeft = li === 0 ? cEdge : cCenter;
      const cRight = li === 2 ? cEdge : cCenter;
      g.setAttribute(
        'color',
        new THREE.Float32BufferAttribute(
          [
            cLeft.r, cLeft.g, cLeft.b,
            cRight.r, cRight.g, cRight.b,
            cLeft.r, cLeft.g, cLeft.b,
            cRight.r, cRight.g, cRight.b,
          ],
          3,
        ),
      );
      const m = new THREE.Mesh(g, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((laneEdges[li] + laneEdges[li + 1]) * 0.5, 0.0, runLen * 0.5);
      m.receiveShadow = true;
      grp.add(m);
      this.disposables.push(g);
    }

    // Matching flanking ground extensions out to +/- 98m on both sides
    const valleyMat =
      this.race.biome === 'alpine' ? this.textures.snowValleyMaterial : this.textures.valleyMaterial;
    const vCol =
      this.race.biome === 'alpine' ? 0xcad8c2 : this.race.biome === 'forest' ? 0x456333 : 0x628640;
    const vMat = new THREE.MeshStandardMaterial({
      color: vCol,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
      map: valleyMat.map,
      bumpMap: valleyMat.bumpMap,
      bumpScale: 0.18,
    });
    this.disposables.push(vMat);
    for (const side of [-1, 1] as const) {
      const vg = new THREE.PlaneGeometry(98, runLen, 1, 1);
      const vm = new THREE.Mesh(vg, vMat);
      vm.rotation.x = -Math.PI / 2;
      vm.position.set(side * (TOTAL_TRACK_HALF_W + 49), -0.02, runLen * 0.5);
      vm.receiveShadow = true;
      grp.add(vm);
      this.disposables.push(vg);
    }
    this.scene.add(grp);
  }

  private buildEnvironmentalProps() {
    const rand = makeSeededRand(4040 + this.race.distanceKm * 17);
    const n = this.segments.length;

    // Collect transform matrices for InstancedMesh (trees, rocks, trail pebbles, tall grass tufts, ferns, balisage stakes, snowbanks, mud)
    const treeMatrices: THREE.Matrix4[] = [];
    const treeColors: THREE.Color[] = [];
    const rockMatrices: THREE.Matrix4[] = [];
    const rockColors: THREE.Color[] = [];
    const pebbleMatrices: THREE.Matrix4[] = [];
    const pebbleColors: THREE.Color[] = [];
    const grassMatrices: THREE.Matrix4[] = [];
    const grassColors: THREE.Color[] = [];
    const fernMatrices: THREE.Matrix4[] = [];
    const fernColors: THREE.Color[] = [];
    const snowDriftMatrices: THREE.Matrix4[] = [];
    const stakeMatrices: THREE.Matrix4[] = [];
    const mudMatrices: THREE.Matrix4[] = [];

    const propGroup = new THREE.Group();
    this.riverMeshes = [];

    for (let i = 0; i < n; i++) {
      const seg = this.segments[i];
      const p = this.pathSamples[i];

      // 1. River crossing + wooden footbridge!
      if (seg.hasRiver && (i === 0 || !this.segments[i - 1].hasRiver)) {
        const riverW = 140;
        const riverLen = 12.5;
        const rGeom = new THREE.PlaneGeometry(riverW, riverLen, 1, 1);
        const rMesh = new THREE.Mesh(rGeom, this.textures.riverMaterial);
        rMesh.rotation.x = -Math.PI / 2;
        rMesh.rotation.z = -p.yaw;
        rMesh.position.set(p.x, p.y - 0.85, p.z - p.tz * 2.5);
        this.scene.add(rMesh);
        this.riverMeshes.push(rMesh);
        this.disposables.push(rGeom);

        // Multi-part wooden alpine footbridge spanning across the river right under the runner
        const bridge = new THREE.Group();
        bridge.position.set(p.x, p.y + 0.04, p.z - p.tz * 2.5);
        bridge.rotation.y = -p.yaw;

        const deckGeom = new THREE.BoxGeometry(TOTAL_TRACK_HALF_W * 2 + 0.8, 0.24, riverLen * 0.92);
        const deck = new THREE.Mesh(deckGeom, this.textures.woodMaterial);
        deck.receiveShadow = true;
        deck.castShadow = !this.isSoftwareGl;
        bridge.add(deck);
        this.disposables.push(deckGeom);

        const postGeom = new THREE.BoxGeometry(0.18, 1.35, 0.18);
        const railGeom = new THREE.BoxGeometry(0.14, 0.12, riverLen * 0.94);
        this.disposables.push(postGeom, railGeom);
        for (const side of [-1, 1] as const) {
          const rx = side * (TOTAL_TRACK_HALF_W + 0.28);
          const railTop = new THREE.Mesh(railGeom, this.textures.woodMaterial);
          railTop.position.set(rx, 1.12, 0);
          bridge.add(railTop);
          const railMid = new THREE.Mesh(railGeom, this.textures.woodMaterial);
          railMid.position.set(rx, 0.62, 0);
          bridge.add(railMid);
          for (let pk = -2; pk <= 2; pk++) {
            const post = new THREE.Mesh(postGeom, this.textures.barkMaterial);
            post.position.set(rx, 0.56, pk * 2.4);
            bridge.add(post);
          }
        }
        propGroup.add(bridge);
      }

      // 2. Mud puddles on wet trail segments (organic ragged dark brown patches)
      if (seg.hasMud && i % 2 === 0) {
        const laneOff = (rand() - 0.5) * (TOTAL_TRACK_HALF_W * 1.45);
        const mx = p.x + p.rx * laneOff;
        const mz = p.z + p.rz * laneOff;
        _dummy.position.set(mx, this.getTerrainHeight(mx, mz) + 0.042, mz);
        _dummy.rotation.set(-Math.PI / 2, 0, rand() * Math.PI);
        const s = 0.72 + rand() * 0.55;
        _dummy.scale.set(s * 1.45, s * 1.65, 1);
        _dummy.updateMatrix();
        mudMatrices.push(_dummy.matrix.clone());
      }

      // 3. Red/White Trail Balisage Stakes every 2 segments
      if (i % 2 === 0 && !seg.hasRiver) {
        for (const side of [-1, 1] as const) {
          const off = side * (TOTAL_TRACK_HALF_W + 0.32);
          const sx = p.x + p.rx * off;
          const sz = p.z + p.rz * off;
          _dummy.position.set(sx, this.getTerrainHeight(sx, sz) + 0.55, sz);
          _dummy.rotation.set(0, -p.yaw, 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          stakeMatrices.push(_dummy.matrix.clone());
        }
      }

      // 4. Dense flanking Trees, Rocks, Trail Pebbles, Tall Grass Tufts, Woodland Ferns, Snow Drifts
      const treeDensity = this.race.biome === 'forest' ? 5 : this.race.biome === 'village' ? 2 : 2;
      if (!seg.hasRiver) {
        for (const side of [-1, 1] as const) {
          // Dense multi-blade grass tufts along mossy trail borders
          if (this.race.biome !== 'alpine' || !seg.hasSnowPatch) {
            const gCount = this.race.biome === 'alpine' ? 2 : 4;
            for (let g = 0; g < gCount; g++) {
              const dEdge = 0.35 + rand() * 5.8;
              const dist = TOTAL_TRACK_HALF_W + dEdge;
              const off = side * dist;
              const gx = p.x + p.rx * off;
              const gz = p.z + p.rz * off;
              _dummy.position.set(gx, this.getTerrainHeight(gx, gz) - 0.04, gz);
              _dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
              const gs = 0.62 + rand() * 0.78;
              _dummy.scale.set(gs, gs * (0.85 + rand() * 0.65), gs);
              _dummy.updateMatrix();
              grassMatrices.push(_dummy.matrix.clone());
              grassColors.push(
                new THREE.Color().setHSL(0.24 + (rand() - 0.5) * 0.055, 0.46 + rand() * 0.14, 0.30 + rand() * 0.12),
              );
            }
          }

          // Radiating woodland ferns clustered along forest & village banks
          if (this.race.biome !== 'alpine' || (!seg.hasSnowPatch && rand() < 0.35)) {
            const fCount = this.race.biome === 'forest' ? 3 : this.race.biome === 'village' ? 2 : 1;
            for (let f = 0; f < fCount; f++) {
              const dEdge = 0.85 + rand() * 8.5;
              const dist = TOTAL_TRACK_HALF_W + dEdge;
              const off = side * dist;
              const fx = p.x + p.rx * off;
              const fz = p.z + p.rz * off;
              _dummy.position.set(fx, this.getTerrainHeight(fx, fz) - 0.03, fz);
              _dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
              const fs = 0.75 + rand() * 0.72;
              _dummy.scale.set(fs, fs * (0.8 + rand() * 0.45), fs);
              _dummy.updateMatrix();
              fernMatrices.push(_dummy.matrix.clone());
              fernColors.push(
                new THREE.Color().setHSL(0.28 + (rand() - 0.5) * 0.045, 0.46 + rand() * 0.14, 0.27 + rand() * 0.12),
              );
            }
          }

          // Trail-edge pebbles / gravel stones (hundreds along shoulders & rocky corridors)
          const pCount = this.race.biome === 'alpine' ? 5 : 4;
          for (let pb = 0; pb < pCount; pb++) {
            const onEdge = rand() < 0.45;
            const dEdge = onEdge ? -0.35 + rand() * 1.15 : 0.4 + rand() * 7.2;
            const dist = TOTAL_TRACK_HALF_W + dEdge;
            const off = side * dist;
            const pxW = p.x + p.rx * off;
            const pzW = p.z + p.rz * off;
            _dummy.position.set(pxW, this.getTerrainHeight(pxW, pzW) + 0.02, pzW);
            _dummy.rotation.set(rand() * 0.8, rand() * Math.PI * 2, rand() * 0.8);
            const ps = 0.55 + rand() * 0.95;
            _dummy.scale.set(ps * (1.0 + rand() * 0.45), ps * (0.42 + rand() * 0.35), ps * (0.9 + rand() * 0.4));
            _dummy.updateMatrix();
            pebbleMatrices.push(_dummy.matrix.clone());
            const pv = 0.68 + rand() * 0.28;
            pebbleColors.push(new THREE.Color(pv * 1.02, pv * 0.99, pv * 0.94));
          }

          // Realistic spruce pines flanking deeper back in the valley
          for (let t = 0; t < treeDensity; t++) {
            if (this.race.biome === 'alpine' && seg.hasSnowPatch && rand() < 0.78) continue;
            const dEdge = 3.4 + rand() * 30;
            const dist = TOTAL_TRACK_HALF_W + dEdge;
            const off = side * dist;
            const txW = p.x + p.rx * off;
            const tzW = p.z + p.rz * off;
            _dummy.position.set(txW, this.getTerrainHeight(txW, tzW) - 0.35, tzW);
            _dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
            const ts = 0.82 + rand() * 0.95;
            _dummy.scale.set(ts, ts * (0.9 + rand() * 0.5), ts);
            _dummy.updateMatrix();
            treeMatrices.push(_dummy.matrix.clone());
            const tint = 0.72 + rand() * 0.38;
            treeColors.push(new THREE.Color(tint * 0.74, tint, tint * 0.76));
          }

          // Larger granite boulders
          if (rand() < (this.race.biome === 'alpine' ? 0.82 : 0.38)) {
            const dEdge = 1.6 + rand() * 16;
            const dist = TOTAL_TRACK_HALF_W + dEdge;
            const off = side * dist;
            const rxW = p.x + p.rx * off;
            const rzW = p.z + p.rz * off;
            _dummy.position.set(rxW, this.getTerrainHeight(rxW, rzW) - 0.15, rzW);
            _dummy.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
            const rs = 0.6 + rand() * 1.45;
            _dummy.scale.set(rs * 1.25, rs * 0.78, rs);
            _dummy.updateMatrix();
            rockMatrices.push(_dummy.matrix.clone());
            const shade = 0.68 + rand() * 0.28;
            rockColors.push(new THREE.Color(shade, shade * 0.99, shade * 0.95));
          }

          // Snow drifts on alpine high-altitude sections
          if (seg.hasSnowPatch && rand() < 0.75) {
            const dist = TOTAL_TRACK_HALF_W + 0.9 + rand() * 7;
            const off = side * dist;
            const sxW = p.x + p.rx * off;
            const szW = p.z + p.rz * off;
            _dummy.position.set(sxW, this.getTerrainHeight(sxW, szW) + 0.04, szW);
            _dummy.rotation.set(0, rand() * Math.PI, 0);
            const ss = 1.0 + rand() * 1.8;
            _dummy.scale.set(ss * 1.3, 0.32 + rand() * 0.35, ss);
            _dummy.updateMatrix();
            snowDriftMatrices.push(_dummy.matrix.clone());
          }
        }
      }

      // 5. Savoyard Chalets on village biome
      if ((seg.propLeft === 'chalet' || seg.propRight === 'chalet') && i % 4 === 0 && !seg.hasRiver) {
        const side: -1 | 1 = seg.propLeft === 'chalet' ? -1 : 1;
        const off = side * (TOTAL_TRACK_HALF_W + 8.5 + rand() * 4);
        const cxW = p.x + p.rx * off;
        const czW = p.z + p.rz * off;
        const chalet = this.buildChaletMesh();
        chalet.position.set(cxW, this.getTerrainHeight(cxW, czW) - 0.15, czW);
        chalet.rotation.y = -p.yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        propGroup.add(chalet);
      }

      // 6. Cheering 3D Spectators near start, checkpoints & village
      if ((seg.propLeft === 'spectator' || seg.propRight === 'spectator') && i % 6 === 0 && !seg.hasRiver) {
        const side: -1 | 1 = seg.propLeft === 'spectator' ? -1 : 1;
        const off = side * (TOTAL_TRACK_HALF_W + 1.35);
        const spX = p.x + p.rx * off;
        const spZ = p.z + p.rz * off;
        const spec = this.buildSpectatorMesh(side, i);
        spec.position.set(spX, this.getTerrainHeight(spX, spZ), spZ);
        spec.rotation.y = -p.yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        propGroup.add(spec);
      }

      // 7. Milestone / Finish Arches
      if (i === n - 3) {
        const arch = this.buildArchMesh('ARRIVÉE', '#d9532f');
        arch.position.set(p.x, this.getTerrainHeight(p.x, p.z), p.z);
        arch.rotation.y = -p.yaw;
        propGroup.add(arch);
      } else if (seg.hasCheckpoint) {
        const km = Math.round((i / n) * this.race.distanceKm);
        const arch = this.buildArchMesh(`KM ${km}`, '#1f5c43');
        arch.position.set(p.x, this.getTerrainHeight(p.x, p.z), p.z);
        arch.rotation.y = -p.yaw;
        propGroup.add(arch);
      }
    }

    // 8. Discrete roadside trail signposts at major slope changes (+12%, -9%, etc.)
    const markers = this.elevationProfile.gradeMarkers;
    for (let mi = 0; mi < markers.length; mi++) {
      const m = markers[mi];
      const sp = this.samplePathAtProgress(m.progress);
      if (this.segments[sp.segIdx]?.hasRiver) continue;
      const side: -1 | 1 = mi % 2 === 0 ? 1 : -1;
      const off = side * (TOTAL_TRACK_HALF_W + 0.88);
      const sx = sp.x + sp.rx * off;
      const sz = sp.z + sp.rz * off;
      const sy = this.getTerrainHeight(sx, sz);
      const sign = this.buildGradeSignpostMesh(m.label, m.kind);
      sign.position.set(sx, sy, sz);
      // Angle plaque subtly toward the approaching runner
      sign.rotation.y = -sp.yaw - side * 0.22;
      propGroup.add(sign);
    }

    this.scene.add(propGroup);

    // Helper: create a scalloped, drooping irregular spruce bough tier geometry
    const makeSpruceTierGeom = (radius: number, height: number, yCenter: number, segs: number, seed: number) => {
      const g = new THREE.ConeGeometry(radius, height, segs, 2);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const horiz = Math.hypot(vx, vz);
        if (horiz > 0.05) {
          const ang = Math.atan2(vz, vx);
          const scallop = 1.0 + Math.sin(ang * (segs * 0.5) + seed) * 0.22 + Math.cos(ang * 3 + seed * 1.7) * 0.08;
          const droop = vy < 0 ? Math.sin(ang * (segs * 0.5) + seed) * 0.22 : 0;
          pos.setXYZ(v, vx * scallop, vy - droop, vz * scallop);
        }
      }
      g.translate(0, yCenter, 0);
      g.computeVertexNormals();
      return g;
    };

    // Emit InstancedMeshes with computeBoundingSphere()
    if (treeMatrices.length > 0) {
      // Realistic 5-tier jagged spruce pine: textured bark trunk + 5 scalloped conifer tiers
      const trunkG = new THREE.CylinderGeometry(0.16, 0.34, 2.7, 7);
      trunkG.translate(0, 1.35, 0);
      const f1G = makeSpruceTierGeom(2.55, 2.7, 2.65, 10, 0.2);
      const f2G = makeSpruceTierGeom(2.12, 2.55, 3.95, 10, 1.1);
      const f3G = makeSpruceTierGeom(1.68, 2.4, 5.2, 9, 2.3);
      const f4G = makeSpruceTierGeom(1.24, 2.2, 6.45, 8, 3.5);
      const f5G = makeSpruceTierGeom(0.76, 1.9, 7.6, 7, 4.7);

      const foliageMat = new THREE.MeshStandardMaterial({
        color: this.race.biome === 'alpine' ? 0x244630 : 0x1e4024,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.16,
      });
      applyGPUWindToMaterial(foliageMat, this.windUniforms, TREE_FOLIAGE_WIND_CONFIG);
      this.disposables.push(trunkG, f1G, f2G, f3G, f4G, f5G, foliageMat);

      const trunkIM = new THREE.InstancedMesh(trunkG, this.textures.barkMaterial, treeMatrices.length);
      const f1IM = new THREE.InstancedMesh(f1G, foliageMat, treeMatrices.length);
      const f2IM = new THREE.InstancedMesh(f2G, foliageMat, treeMatrices.length);
      const f3IM = new THREE.InstancedMesh(f3G, foliageMat, treeMatrices.length);
      const f4IM = new THREE.InstancedMesh(f4G, foliageMat, treeMatrices.length);
      const f5IM = new THREE.InstancedMesh(f5G, foliageMat, treeMatrices.length);
      for (let k = 0; k < treeMatrices.length; k++) {
        trunkIM.setMatrixAt(k, treeMatrices[k]);
        f1IM.setMatrixAt(k, treeMatrices[k]);
        f2IM.setMatrixAt(k, treeMatrices[k]);
        f3IM.setMatrixAt(k, treeMatrices[k]);
        f4IM.setMatrixAt(k, treeMatrices[k]);
        f5IM.setMatrixAt(k, treeMatrices[k]);
        f1IM.setColorAt(k, treeColors[k]);
        f2IM.setColorAt(k, treeColors[k]);
        f3IM.setColorAt(k, treeColors[k]);
        f4IM.setColorAt(k, treeColors[k]);
        f5IM.setColorAt(k, treeColors[k]);
      }
      trunkIM.computeBoundingSphere();
      f1IM.computeBoundingSphere();
      f2IM.computeBoundingSphere();
      f3IM.computeBoundingSphere();
      f4IM.computeBoundingSphere();
      f5IM.computeBoundingSphere();
      f1IM.castShadow = !this.isSoftwareGl;
      f2IM.castShadow = !this.isSoftwareGl;
      f1IM.receiveShadow = true;
      f2IM.receiveShadow = true;
      this.scene.add(trunkIM, f1IM, f2IM, f3IM, f4IM, f5IM);
    }

    if (rockMatrices.length > 0) {
      const rockG = new THREE.DodecahedronGeometry(1.1, 0);
      this.disposables.push(rockG);
      const rockIM = new THREE.InstancedMesh(rockG, this.textures.rockMaterial, rockMatrices.length);
      for (let k = 0; k < rockMatrices.length; k++) {
        rockIM.setMatrixAt(k, rockMatrices[k]);
        rockIM.setColorAt(k, rockColors[k]);
      }
      rockIM.computeBoundingSphere();
      rockIM.castShadow = !this.isSoftwareGl;
      rockIM.receiveShadow = true;
      this.scene.add(rockIM);
    }

    if (pebbleMatrices.length > 0) {
      const pebbleG = new THREE.DodecahedronGeometry(0.18, 0);
      this.disposables.push(pebbleG);
      const pebbleIM = new THREE.InstancedMesh(pebbleG, this.textures.rockMaterial, pebbleMatrices.length);
      for (let k = 0; k < pebbleMatrices.length; k++) {
        pebbleIM.setMatrixAt(k, pebbleMatrices[k]);
        pebbleIM.setColorAt(k, pebbleColors[k]);
      }
      pebbleIM.computeBoundingSphere();
      pebbleIM.receiveShadow = true;
      this.scene.add(pebbleIM);
    }

    if (grassMatrices.length > 0) {
      // Multi-blade curved tall grass tuft (7 fanned 2-segment blades per clump)
      const gPos: number[] = [];
      for (let bi = 0; bi < 7; bi++) {
        const ang = (bi / 7) * Math.PI * 2 + (bi % 2 === 0 ? 0.12 : -0.08);
        const h = 0.56 + (bi % 3) * 0.14;
        const w = 0.072;
        const midLean = 0.11 + (bi % 2) * 0.06;
        const tipLean = 0.25 + (bi % 3) * 0.09;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const sx = -sa;
        const sz = ca;
        const mw = w * 0.62;
        const mx = ca * midLean;
        const mz = sa * midLean;
        const tx = ca * tipLean;
        const tz = sa * tipLean;
        const mh = h * 0.54;
        // Lower quad (2 tris)
        gPos.push(
          -sx * w, 0, -sz * w,
          sx * w, 0, sz * w,
          mx - sx * mw, mh, mz - sz * mw,
          sx * w, 0, sz * w,
          mx + sx * mw, mh, mz + sz * mw,
          mx - sx * mw, mh, mz - sz * mw,
        );
        // Upper tapered tip
        gPos.push(
          mx - sx * mw, mh, mz - sz * mw,
          mx + sx * mw, mh, mz + sz * mw,
          tx, h, tz,
        );
      }
      const bladeG = new THREE.BufferGeometry();
      bladeG.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
      bladeG.computeVertexNormals();
      const grassMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.12,
        side: THREE.DoubleSide,
      });
      applyGPUWindToMaterial(grassMat, this.windUniforms, GRASS_WIND_CONFIG);
      this.disposables.push(bladeG, grassMat);
      const grassIM = new THREE.InstancedMesh(bladeG, grassMat, grassMatrices.length);
      for (let k = 0; k < grassMatrices.length; k++) {
        grassIM.setMatrixAt(k, grassMatrices[k]);
        grassIM.setColorAt(k, grassColors[k]);
      }
      grassIM.computeBoundingSphere();
      this.scene.add(grassIM);
    }

    if (fernMatrices.length > 0) {
      // Radiating 7-frond arching woodland fern (3 arched segments per frond in 1 draw call!)
      const fPos: number[] = [];
      for (let fi = 0; fi < 7; fi++) {
        const ang = (fi / 7) * Math.PI * 2 + (fi % 2) * 0.22;
        const reach = 0.72 + (fi % 3) * 0.16;
        const peakH = 0.44 + (fi % 2) * 0.14;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const sx = -sa;
        const sz = ca;
        const pts = [
          { r: 0.03, h: 0.02, w: 0.05 },
          { r: reach * 0.36, h: peakH * 0.85, w: 0.17 },
          { r: reach * 0.72, h: peakH * 0.96, w: 0.14 },
          { r: reach, h: peakH * 0.42, w: 0.0 },
        ];
        for (let s = 0; s < 2; s++) {
          const a = pts[s];
          const b = pts[s + 1];
          fPos.push(
            ca * a.r - sx * a.w, a.h, sa * a.r - sz * a.w,
            ca * a.r + sx * a.w, a.h, sa * a.r + sz * a.w,
            ca * b.r - sx * b.w, b.h, sa * b.r - sz * b.w,
            ca * a.r + sx * a.w, a.h, sa * a.r + sz * a.w,
            ca * b.r + sx * b.w, b.h, sa * b.r + sz * b.w,
            ca * b.r - sx * b.w, b.h, sa * b.r - sz * b.w,
          );
        }
        const c = pts[2];
        const t = pts[3];
        fPos.push(
          ca * c.r - sx * c.w, c.h, sa * c.r - sz * c.w,
          ca * c.r + sx * c.w, c.h, sa * c.r + sz * c.w,
          ca * t.r, t.h, sa * t.r,
        );
      }
      const fernG = new THREE.BufferGeometry();
      fernG.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
      fernG.computeVertexNormals();
      const fernMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.14,
        side: THREE.DoubleSide,
      });
      applyGPUWindToMaterial(fernMat, this.windUniforms, FERN_WIND_CONFIG);
      this.disposables.push(fernG, fernMat);
      const fernIM = new THREE.InstancedMesh(fernG, fernMat, fernMatrices.length);
      for (let k = 0; k < fernMatrices.length; k++) {
        fernIM.setMatrixAt(k, fernMatrices[k]);
        fernIM.setColorAt(k, fernColors[k]);
      }
      fernIM.computeBoundingSphere();
      this.scene.add(fernIM);
    }

    if (snowDriftMatrices.length > 0) {
      const driftG = new THREE.SphereGeometry(1.2, 8, 6);
      const driftMat = new THREE.MeshStandardMaterial({ color: 0xf0f6fa, roughness: 0.56 });
      this.disposables.push(driftG, driftMat);
      const driftIM = new THREE.InstancedMesh(driftG, driftMat, snowDriftMatrices.length);
      for (let k = 0; k < snowDriftMatrices.length; k++) {
        driftIM.setMatrixAt(k, snowDriftMatrices[k]);
      }
      driftIM.computeBoundingSphere();
      driftIM.receiveShadow = true;
      this.scene.add(driftIM);
    }

    if (stakeMatrices.length > 0) {
      const stakeG = new THREE.CylinderGeometry(0.055, 0.055, 1.12, 6);
      const stakeMat = new THREE.MeshStandardMaterial({ color: 0xd9532f, roughness: 0.65 });
      this.disposables.push(stakeG, stakeMat);
      const stakeIM = new THREE.InstancedMesh(stakeG, stakeMat, stakeMatrices.length);
      for (let k = 0; k < stakeMatrices.length; k++) {
        stakeIM.setMatrixAt(k, stakeMatrices[k]);
      }
      stakeIM.computeBoundingSphere();
      this.scene.add(stakeIM);
    }

    if (mudMatrices.length > 0) {
      const mudG = new THREE.PlaneGeometry(2.6, 2.6, 1, 1);
      this.disposables.push(mudG);
      const mudIM = new THREE.InstancedMesh(mudG, this.textures.mudMaterial, mudMatrices.length);
      for (let k = 0; k < mudMatrices.length; k++) {
        mudIM.setMatrixAt(k, mudMatrices[k]);
      }
      mudIM.computeBoundingSphere();
      mudIM.receiveShadow = true;
      this.scene.add(mudIM);
    }

    // 5. Physical Trail Obstacles (fallen woodland logs & low trail boulders)
    // Placed on single lanes only (never blocking all 3 lanes) so dodging feels rewarding
    // and hitting one triggers the Jogging Stumble animation!
    this.obstacles = [];
    const logMatrices: THREE.Matrix4[] = [];
    const obsRockMatrices: THREE.Matrix4[] = [];
    const obsRockColors: THREE.Color[] = [];
    const laneChoices = [-0.66, 0.0, 0.66];
    const spacing = this.race.biome === 'village' ? 14 : 9;

    for (let i = 7; i < n - 6; i += spacing) {
      const seg = this.segments[i];
      if (seg.hasRiver) continue;
      const p = this.pathSamples[i];
      const laneIdx = Math.floor(rand() * 3);
      const laneX = laneChoices[laneIdx];
      const latOff = laneX * (TOTAL_TRACK_HALF_W * 0.88);
      const ox = p.x + p.rx * latOff;
      const oz = p.z + p.rz * latOff;
      const kind: 'log' | 'rock' =
        this.race.biome === 'alpine' ? 'rock' : rand() < 0.45 ? 'log' : 'rock';

      this.obstacles.push({
        segIdx: i,
        progress: i / Math.max(1, n - 1),
        laneX,
        kind,
        halfWidth: kind === 'log' ? 0.34 : 0.28,
      });

      const oy = this.getTerrainHeight(ox, oz);
      if (kind === 'log') {
        _dummy.position.set(ox, oy + 0.13, oz);
        _dummy.rotation.set(0.03, -p.yaw + (rand() - 0.5) * 0.22, Math.PI / 2);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        logMatrices.push(_dummy.matrix.clone());
      } else {
        const s = 0.85 + rand() * 0.35;
        _dummy.position.set(ox, oy + 0.20 * s, oz);
        _dummy.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI * 2, (rand() - 0.5) * 0.3);
        _dummy.scale.set(s * 1.25, s * 0.72, s * 0.95);
        _dummy.updateMatrix();
        obsRockMatrices.push(_dummy.matrix.clone());
        const gShade = 0.68 + rand() * 0.24;
        obsRockColors.push(new THREE.Color(gShade, gShade * 0.98, gShade * 0.94));
      }
    }

    if (logMatrices.length > 0) {
      const logG = new THREE.CylinderGeometry(0.17, 0.20, 1.82, 10);
      this.disposables.push(logG);
      const logIM = new THREE.InstancedMesh(logG, this.textures.barkMaterial, logMatrices.length);
      logIM.castShadow = !this.isSoftwareGl;
      logIM.receiveShadow = true;
      for (let k = 0; k < logMatrices.length; k++) {
        logIM.setMatrixAt(k, logMatrices[k]);
      }
      logIM.computeBoundingSphere();
      this.scene.add(logIM);
    }

    if (obsRockMatrices.length > 0) {
      const obsRockG = new THREE.DodecahedronGeometry(0.46, 1);
      this.disposables.push(obsRockG);
      const obsRockIM = new THREE.InstancedMesh(obsRockG, this.textures.rockMaterial, obsRockMatrices.length);
      obsRockIM.castShadow = !this.isSoftwareGl;
      obsRockIM.receiveShadow = true;
      for (let k = 0; k < obsRockMatrices.length; k++) {
        obsRockIM.setMatrixAt(k, obsRockMatrices[k]);
        obsRockIM.setColorAt(k, obsRockColors[k]);
      }
      if (obsRockIM.instanceColor) obsRockIM.instanceColor.needsUpdate = true;
      obsRockIM.computeBoundingSphere();
      this.scene.add(obsRockIM);
    }
  }

  private buildChaletMesh(): THREE.Group {
    const g = new THREE.Group();
    const stoneG = new THREE.BoxGeometry(6.8, 2.2, 5.4);
    const stoneM = new THREE.Mesh(stoneG, this.textures.stoneMaterial);
    stoneM.position.y = 1.1;
    stoneM.castShadow = !this.isSoftwareGl;
    stoneM.receiveShadow = true;
    g.add(stoneM);

    const woodG = new THREE.BoxGeometry(7.2, 2.8, 5.8);
    const woodM = new THREE.Mesh(woodG, this.textures.chaletWoodMaterial);
    woodM.position.y = 3.5;
    woodM.castShadow = !this.isSoftwareGl;
    g.add(woodM);

    const roofG = new THREE.ConeGeometry(5.8, 3.0, 4);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x333a40, roughness: 0.85 });
    const roofM = new THREE.Mesh(roofG, roofMat);
    roofM.position.y = 6.3;
    roofM.rotation.y = Math.PI * 0.25;
    roofM.scale.set(1.15, 1, 0.95);
    g.add(roofM);

    const winMat = new THREE.MeshStandardMaterial({
      color: 0xf6d388,
      emissive: 0xf5b84b,
      emissiveIntensity: 0.72,
      roughness: 0.18,
      metalness: 0.25,
    });
    const winG = new THREE.BoxGeometry(0.95, 0.95, 0.14);
    for (const wx of [-1.8, 1.8]) {
      const w = new THREE.Mesh(winG, winMat);
      w.position.set(wx, 3.6, 2.92);
      g.add(w);
    }
    this.disposables.push(stoneG, woodG, roofG, roofMat, winMat, winG);
    return g;
  }

  private buildSpectatorMesh(side: number, idx: number): THREE.Group {
    const g = new THREE.Group();
    const jacketMat = new THREE.MeshStandardMaterial({ color: side < 0 ? 0x2b6787 : 0xc98617, roughness: 0.8 });
    const pantMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe5b89b, roughness: 0.65 });
    const beanieMat = new THREE.MeshStandardMaterial({ color: idx % 2 === 0 ? 0xd9532f : 0x1f5c43, roughness: 0.85 });

    const legsG = new THREE.BoxGeometry(0.32, 0.8, 0.22);
    const legs = new THREE.Mesh(legsG, pantMat);
    legs.position.y = 0.4;
    g.add(legs);

    const bodyG = new THREE.BoxGeometry(0.46, 0.65, 0.28);
    const body = new THREE.Mesh(bodyG, jacketMat);
    body.position.y = 1.1;
    g.add(body);

    const headG = new THREE.SphereGeometry(0.14, 10, 10);
    const head = new THREE.Mesh(headG, skinMat);
    head.position.y = 1.56;
    g.add(head);

    const hatG = new THREE.SphereGeometry(0.145, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const hat = new THREE.Mesh(hatG, beanieMat);
    hat.position.y = 1.6;
    g.add(hat);

    this.disposables.push(jacketMat, pantMat, skinMat, beanieMat, legsG, bodyG, headG, hatG);
    return g;
  }

  private buildArchMesh(label: string, colorHex: string): THREE.Group {
    const g = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: 0x141a1e, roughness: 0.45, metalness: 0.5 });
    const postG = new THREE.BoxGeometry(0.38, 4.9, 0.38);
    for (const side of [-1, 1] as const) {
      const post = new THREE.Mesh(postG, postMat);
      post.position.set(side * (TOTAL_TRACK_HALF_W + 0.55), 2.45, 0);
      g.add(post);
    }
    const bannerTex = createArchTexture(label, colorHex);
    const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.6 });
    const bannerG = new THREE.BoxGeometry(TOTAL_TRACK_HALF_W * 2 + 1.5, 1.35, 0.42);
    const banner = new THREE.Mesh(bannerG, bannerMat);
    banner.position.set(0, 4.7, 0);
    g.add(banner);
    this.disposables.push(postMat, postG, bannerTex, bannerMat, bannerG);
    return g;
  }

  private buildGradeSignpostMesh(label: string, kind: 'climb' | 'descent'): THREE.Group {
    const g = new THREE.Group();
    const postG = new THREE.CylinderGeometry(0.052, 0.064, 1.85, 7);
    const post = new THREE.Mesh(postG, this.textures.woodMaterial);
    post.position.y = 0.925;
    post.castShadow = !this.isSoftwareGl;
    g.add(post);

    const backingG = new THREE.BoxGeometry(0.96, 0.56, 0.065);
    const backing = new THREE.Mesh(backingG, this.textures.barkMaterial);
    backing.position.set(0, 1.56, 0);
    backing.castShadow = !this.isSoftwareGl;
    g.add(backing);

    const faceTex = createGradeSignTexture(label, kind);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.48,
      metalness: 0.05,
    });
    const faceG = new THREE.PlaneGeometry(0.88, 0.50);
    const frontFace = new THREE.Mesh(faceG, faceMat);
    frontFace.position.set(0, 1.56, 0.036);
    g.add(frontFace);

    this.disposables.push(postG, backingG, faceTex, faceMat, faceG);
    return g;
  }

  private buildSnowfallIfAlpine() {
    if (this.race.biome !== 'alpine') return;
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 34;
      positions[i * 3 + 1] = Math.random() * 18;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 38;
    }
    const flakeCanvas = document.createElement('canvas');
    flakeCanvas.width = 64;
    flakeCanvas.height = 64;
    const fctx = flakeCanvas.getContext('2d')!;
    const fgrad = fctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    fgrad.addColorStop(0, 'rgba(255,255,255,0.95)');
    fgrad.addColorStop(0.55, 'rgba(240,248,255,0.6)');
    fgrad.addColorStop(1, 'rgba(240,248,255,0)');
    fctx.fillStyle = fgrad;
    fctx.fillRect(0, 0, 64, 64);
    const flakeTex = new THREE.CanvasTexture(flakeCanvas);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: flakeTex,
      size: 0.28,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    this.snowPoints = new THREE.Points(geom, mat);
    this.disposables.push(geom, mat, flakeTex);
    this.scene.add(this.snowPoints);
  }

  private spawnBots(playerStartRank: number) {
    this.bots = [];
    const total = this.race.botCount;

    const skins = ['#e8bea3', '#d7a17d', '#b9815a', '#f0cbb1', '#8e5d3e'];
    const hairs = ['#261d19', '#4a3121', '#7c5534', '#b0864e', '#1a1a1d', '#5f3b28'];
    const hats: (string | null)[] = [null, null, '#1f5c43', '#f4f5f6', '#2b6787', '#d9532f', null];
    const shortsPalette = ['#182026', '#2c353d', '#1e2f38', '#2f2930', '#1d2d25'];
    const packPalette = ['#314351', '#356070', '#5a4b41', '#2f5948', '#63433b'];
    const shoeAccents = ['#e76f51', '#2a9d8f', '#f4a261', '#38bdf8', '#d9532f'];
    const seg0 = this.segments[0];

    for (let i = 0; i < total; i++) {
      const isAhead = i < playerStartRank - 1;
      const laneIdx = i % 3;
      const baseLane = laneIdx === 0 ? -0.68 : laneIdx === 1 ? 0 : 0.68;
      const effectiveLane = playerStartRank === 1 && i < 2 ? (i === 0 ? -0.68 : 0.68) : baseLane;

      let startProgress = 0.015;
      if (isAhead) {
        startProgress = 0.012 + (playerStartRank - 1 - i) * 0.0065 + Math.random() * 0.002;
      } else if (playerStartRank === 1 && i < 2) {
        // Front-row rivals start right beside the player in the left & right lanes
        startProgress = 0.003 + i * 0.0012;
      } else if (playerStartRank === 1 && i < 6) {
        startProgress = 0.012 + (i - 2) * 0.011;
      } else {
        const rankAfter = i - (playerStartRank - 1);
        // Keep trailing bots safely behind the camera ray so they never overlap the player rig!
        startProgress = Math.max(-0.045, -0.014 - rankAfter * 0.006);
      }

      const botName = BOT_FIRST_NAMES[i % BOT_FIRST_NAMES.length];
      const botSex: 'homme' | 'femme' = i % 2 === 0 ? 'femme' : 'homme';
      const profile = createBotCompetitorProfile(i, total, this.race, botName, botSex);
      const hydroItem = getEquipmentById(profile.inventory.equippedHydrationId);

      const botOpts: Runner3DOptions = {
        jerseyColor: BOT_JERSEY_COLORS[i % BOT_JERSEY_COLORS.length],
        shortsColor: shortsPalette[i % shortsPalette.length],
        skinColor: skins[i % skins.length],
        hairColor: hairs[(i * 3) % hairs.length],
        shoeAccent:
          profile.inventory.equippedShoesId === 'shoe_apex_400'
            ? '#eab308'
            : profile.inventory.equippedShoesId === 'shoe_carbon_260'
              ? '#38bdf8'
              : shoeAccents[i % shoeAccents.length],
        packColor: packPalette[(i * 2) % packPalette.length],
        bibText: String(100 + i * 3 + this.race.requiredTickets * 7),
        isPlayer: false,
        longHair: botSex === 'femme',
        gender: botSex === 'femme' ? 'female' : 'male',
        hatColor: hats[(i * 2 + 1) % hats.length],
        hasPack: Boolean(profile.inventory.equippedHydrationId),
        isVestPack: Boolean(profile.inventory.equippedHydrationId?.includes('vest')),
        hasHeadphones: profile.inventory.hasHeadphones,
        hasWatch: profile.inventory.hasGpsWatch,
        buildScale: 0.95 + ((i * 5 + 2) % 11) * 0.01,
        buildWidthScale: 0.93 + ((i * 7 + 3) % 15) * 0.01,
        buildDepthScale: 0.94 + ((i * 3 + 1) % 13) * 0.01,
        initialPhaseOffset: Math.random(),
      };
      const rig = createRunner3D(botOpts, !this.isSoftwareGl && i < 12);
      this.scene.add(rig.root);

      const startLane = effectiveLane < -0.33 ? 0 : effectiveLane > 0.33 ? 2 : 1;
      const initDyn = computeRunnerDynamics({
        character: profile.character,
        inventory: profile.inventory,
        effort: profile.cruiseEffort,
        energy: 100,
        terrain: seg0?.lanes[startLane] ?? this.race.dominantTerrains[0] ?? 'route',
        slope: seg0?.slope ?? 0,
        raceDistanceKm: this.race.distanceKm,
        boostTimer: 0,
        boostStrength: 0,
        hydrationTimer: 0,
      });

      this.bots.push({
        id: i + 1,
        name: botName,
        character: profile.character,
        inventory: profile.inventory,
        progress: startProgress,
        laneX: Math.max(-0.84, Math.min(0.84, effectiveLane)),
        targetLaneX: Math.max(-0.84, Math.min(0.84, effectiveLane)),
        effort: profile.cruiseEffort,
        cruiseEffort: profile.cruiseEffort,
        sprintKickEffort: profile.sprintKickEffort,
        energy: 100,
        recovering: false,
        boostTimer: 0,
        boostStrength: 0,
        hydrationTimer: 0,
        hydrationChargesLeft: hydroItem?.hydrationCharges ?? 0,
        powderLeft: profile.inventory.powderCount,
        gelLeft: profile.inventory.gelCount,
        stumbleSlowTimer: 0,
        obstacleCooldown: 0,
        rainSlipCooldown: 0,
        bumpCooldown: 0,
        speedKmh: initDyn.speedKmh,
        stridePhase: Math.random() * Math.PI * 2,
        footstepAccum: Math.random(),
        footSide: i % 2 === 0 ? -1 : 1,
        laneTimer: 1.0 + Math.random() * 2.4,
        opts: botOpts,
        rig,
      });
    }
  }

  /**
   * Upgrades the player and AI runners to the auto-loaded `./models/*_male.glb` and
   * `./models/*_female.glb` packs per gender, preserving the procedural mannequin fallback
   * for any gender whose files are not present yet.
   */
  replaceRunnersWithCustomGLB() {
    if (!this.glbManager.hasCustomModels() || this.disposed) return;

    const playerGender =
      this.playerRunnerOpts.gender ?? (this.playerRunnerOpts.longHair ? 'female' : 'male');
    if (this.glbManager.hasGenderPack(playerGender)) {
      const oldPlayer = this.playerRig;
      const newPlayer = this.glbManager.createRunnerRig(this.playerRunnerOpts, !this.isSoftwareGl);
      newPlayer.root.position.copy(oldPlayer.root.position);
      newPlayer.root.rotation.copy(oldPlayer.root.rotation);
      this.scene.remove(oldPlayer.root);
      oldPlayer.dispose();
      this.playerRig = newPlayer;
      this.scene.add(newPlayer.root);
      newPlayer.update?.(0.016, this.speedKmh);
    }

    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      const botGender = b.opts.gender ?? (b.opts.longHair ? 'female' : 'male');
      if (!this.glbManager.hasGenderPack(botGender)) continue;
      const oldBot = b.rig;
      const newBot = this.glbManager.createRunnerRig(b.opts, !this.isSoftwareGl && i < 12);
      newBot.root.position.copy(oldBot.root.position);
      newBot.root.rotation.copy(oldBot.root.rotation);
      newBot.root.visible = oldBot.root.visible;
      this.scene.remove(oldBot.root);
      oldBot.dispose();
      b.rig = newBot;
      this.scene.add(newBot.root);
      newBot.update?.(0.016, b.speedKmh);
    }

    this.pushHud(true);
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Immediately switches the player's gender (`homme` / `femme`) mid-race and swaps the 3D model
   * to the matching `_male` or `_female` GLB pack (or procedural mannequin fallback) without interrupting the run.
   */
  setPlayerSex(sex: Sex) {
    if (this.disposed) return;
    const nextGender: 'male' | 'female' = sex === 'femme' ? 'female' : 'male';
    const currentGender = this.playerRunnerOpts.gender ?? (this.playerRunnerOpts.longHair ? 'female' : 'male');
    if (this.character.sex === sex && currentGender === nextGender) return;

    this.character = { ...this.character, sex };
    this.playerRunnerOpts = {
      ...this.playerRunnerOpts,
      gender: nextGender,
      longHair: sex === 'femme',
      hairColor: sex === 'femme' ? '#3a2417' : '#231b17',
    };

    const oldPlayer = this.playerRig;
    const newPlayer = this.glbManager.hasGenderPack(nextGender)
      ? this.glbManager.createRunnerRig(this.playerRunnerOpts, !this.isSoftwareGl)
      : createRunner3D(this.playerRunnerOpts, !this.isSoftwareGl);

    newPlayer.root.position.copy(oldPlayer.root.position);
    newPlayer.root.rotation.copy(oldPlayer.root.rotation);
    this.scene.remove(oldPlayer.root);
    oldPlayer.dispose();
    this.playerRig = newPlayer;
    this.scene.add(newPlayer.root);

    if (this.finished) {
      newPlayer.triggerVictory?.(this.race.distanceKm, this.race.distanceKm);
    }
    if (newPlayer.update) {
      newPlayer.update(0.016, this.speedKmh);
    } else {
      newPlayer.updatePose(this.stridePhase, this.speedKmh < WALK_TO_JOG_SPEED_KMH, 0, this.boostTimer > 0, this.hydrationTimer > 0);
    }
    this.pushHud(true);
    this.renderer.render(this.scene, this.camera);
  }

  /** Manually triggers a stumble on the player (obstacle hit, wet-ground slip, or verification). */
  triggerPlayerStumble(reason: 'obstacle' | 'slip' = 'obstacle') {
    this.stumbleSlowTimer = 0.85;
    this.bumpFlash = 1;
    if (reason === 'slip') {
      this.slippedFlash = 1.65;
    }
    this.shakeTrauma = Math.max(this.shakeTrauma, 0.5);
    this.playerRig.triggerStumble?.();
    soundEngine.playBump();
    const seg = this.segments[this.getCurrentSegmentIndex()];
    this.trailParticles.emitStumbleBurst(
      this.playerRig.root.position,
      -this.playerRig.root.rotation.y,
      seg.lanes[this.getCurrentLane()],
      Boolean(seg.hasMud || this.weatherState.rainWeight > 0.35),
      Boolean(seg.hasRiver),
      this.speedKmh,
    );
  }

  /** Switch weather evolution mode ('auto' evolves over km; specific moods preview immediately). */
  setWeatherMode(mode: WeatherMode) {
    if (this.disposed) return;
    this.weatherMode = mode;
    const seg = this.segments[this.getCurrentSegmentIndex()];
    this.weatherState = evaluateWeatherState(
      this.progress,
      seg.altitudeM,
      this.race.baseAltitudeM,
      this.race.elevationGainM,
      this.race.biome,
      this.weatherMode,
    );
    this.applyWeatherEnvironment(true);
    this.syncWeatherEffects(0.016);
    this.pushHud(true);
    this.renderer.render(this.scene, this.camera);
  }

  getWeatherMode(): WeatherMode {
    return this.weatherMode;
  }

  private registerWettableTrailMaterials() {
    this.wetMaterialBaselines = [];
    const entries = Object.entries(this.textures.terrainMaterials) as [TerrainType, THREE.MeshStandardMaterial][];
    for (const [terrainKey, mat] of entries) {
      if (terrainKey === 'neige') continue; // snow stays powdery/crystalline
      this.wetMaterialBaselines.push({
        mat,
        roughness: mat.roughness,
        metalness: mat.metalness,
        envMapIntensity: mat.envMapIntensity,
        baseColor: mat.color.clone(),
        isMud: false,
      });
    }
    this.wetMaterialBaselines.push({
      mat: this.textures.mudMaterial,
      roughness: this.textures.mudMaterial.roughness,
      metalness: this.textures.mudMaterial.metalness,
      envMapIntensity: this.textures.mudMaterial.envMapIntensity,
      baseColor: this.textures.mudMaterial.color.clone(),
      isMud: true,
    });
  }

  private applyWeatherEnvironment(forceMaterialUpdate = false) {
    const ws = this.weatherState;

    // 1. Update sun vector from current atmosphere elevation & azimuth
    const phi = THREE.MathUtils.degToRad(90 - ws.sunElevationDeg);
    const theta = THREE.MathUtils.degToRad(ws.sunAzimuthDeg);
    this.sunDir.setFromSphericalCoords(1, phi, theta).normalize();

    // 2. Update directional sun, hemisphere ambient, fill light, exposure & IBL intensity
    this.sunLight.color.setHex(ws.sunColorHex);
    this.sunLight.intensity = ws.sunIntensity;
    this.hemiLight.color.setHex(ws.hemiSkyHex);
    this.hemiLight.groundColor.setHex(ws.hemiGroundHex);
    this.hemiLight.intensity = ws.hemiIntensity;
    this.fillLight.color.setHex(ws.fillColorHex);
    this.fillLight.intensity = ws.fillIntensity;
    this.fillLight.position.set(-this.sunDir.x * 40, 26, -this.sunDir.z * 40);
    this.renderer.toneMappingExposure = ws.exposure;
    this.scene.environmentIntensity = ws.envIntensity;

    // 3. Update exponential valley mist fog & scene background
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = ws.fogDensity;
      this.scene.fog.color.setHex(ws.fogColorHex);
    }
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(ws.fogColorHex);
    }

    // 4. Update physical Sky dome uniforms safely (mieCoefficient encodes turbidity; skip deprecated turbidity)
    if (this.sky) {
      const uniforms = this.sky.material.uniforms;
      if (uniforms['rayleigh']) uniforms['rayleigh'].value = ws.skyRayleigh;
      if (uniforms['mieCoefficient']) uniforms['mieCoefficient'].value = ws.skyMieCoefficient;
      if (uniforms['mieDirectionalG']) uniforms['mieDirectionalG'].value = ws.skyMieDirectionalG;
      if (uniforms['cloudCoverage']) uniforms['cloudCoverage'].value = ws.skyCloudCoverage;
      if (uniforms['showSunDisc']) uniforms['showSunDisc'].value = ws.showSunDisc;
      if (uniforms['sunPosition']) uniforms['sunPosition'].value.copy(this.sunDir);
    }

    // 5. Update trail PBR surface roughness & reflections when rain wetness changes
    if (forceMaterialUpdate || Math.abs(ws.trailWetness - this.lastAppliedWetness) > 0.008) {
      this.lastAppliedWetness = ws.trailWetness;
      for (let i = 0; i < this.wetMaterialBaselines.length; i++) {
        const entry = this.wetMaterialBaselines[i];
        const wet = computeWetTrailMaterialParams(
          entry.roughness,
          entry.metalness,
          entry.envMapIntensity,
          ws.trailWetness,
          entry.isMud,
        );
        entry.mat.roughness = wet.roughness;
        entry.mat.metalness = wet.metalness;
        entry.mat.envMapIntensity = wet.envMapIntensity;
        entry.mat.color.copy(entry.baseColor).multiplyScalar(wet.darkenFactor);
      }
      // Keep surrounding grass hillsides naturally matte-damp (never mirror-white!)
      this.textures.valleyMaterial.roughness = 0.96 - ws.trailWetness * 0.14;
      this.textures.valleyMaterial.color.setScalar(1 - ws.trailWetness * 0.22);
    }
  }

  private syncWeatherEffects(dt: number) {
    const totalCourseLengthM = Math.max(120, this.segments.length * SEGMENT_LEN);
    this.weatherEffects.update(
      dt,
      this.weatherState,
      this.sunDir,
      this.playerRig.root.position,
      this.progress,
      totalCourseLengthM,
      (p) => this.samplePathAtProgress(p),
    );
  }

  private resize() {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width || window.innerWidth));
    const h = Math.max(260, Math.round(rect.height || window.innerHeight));
    const aspect = w / h;
    // Keep the 3D runner & 3-lane trail framed naturally across portrait phones, landscape phones, and desktop
    this.camera.fov = aspect < 0.85 ? 62 : aspect > 1.35 ? 50 : 56;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.trailParticles.setViewportScale(h, this.renderer.getPixelRatio());
  }

  private scheduleNextFrame(animate: () => void) {
    if (!this.running) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (!this.running) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            this.frameId = window.setTimeout(poll, 6);
          } else {
            if (sync) gl.deleteSync(sync);
            this.frameId = window.setTimeout(animate, 80);
          }
        };
        this.frameId = window.setTimeout(poll, 6);
      } else {
        this.frameId = window.setTimeout(animate, 100);
      }
    } else {
      this.frameId = requestAnimationFrame(animate);
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.finished = false;
    this.timer.reset();
    this.timer.update();
    soundEngine.startRaceAmbience();

    const animate = () => {
      if (!this.running) return;
      // Single timer.getDelta() call per frame shared by player and every AI runner
      this.timer.update();
      const rawDelta = this.timer.getDelta();
      const delta = Math.min(Math.max(rawDelta, 0.004), 0.05);

      if (!this.paused && !this.finished) {
        this.update(delta);
      } else if (!this.paused && this.finished) {
        // Keep foliage swaying gently and AnimationMixers advancing post-finish!
        this.windUniforms.uTime.value += delta;
        this.playerRig.updateAnimation?.(delta, 0, false, 0, false, false);
        for (let i = 0; i < this.bots.length; i++) {
          const b = this.bots[i];
          if (b.rig.root.visible) {
            b.rig.updateAnimation?.(delta, 0, false, 0, false, false);
          }
        }
      }
      this.renderer.render(this.scene, this.camera);
      this.scheduleNextFrame(animate);
    };
    this.scheduleNextFrame(animate);
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      this.clearHeldInputs();
      soundEngine.stopRaceAmbience();
    } else {
      this.timer.reset();
      this.timer.update();
      if (!this.finished) soundEngine.startRaceAmbience();
    }
  }

  toggleCameraMode(): CameraViewMode {
    this.cameraMode = this.cameraMode === 'chase' ? 'panorama' : 'chase';
    return this.cameraMode;
  }

  getCameraMode(): CameraViewMode {
    return this.cameraMode;
  }

  destroy() {
    this.disposed = true;
    this.running = false;
    soundEngine.stopRaceAmbience();
    this.unsubscribeGLB?.();
    this.unsubscribeGLB = null;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('orientationchange', this.onWindowResize);
    window.removeEventListener('resize', this.onWindowResize);
    this.playerRig.dispose();
    for (const b of this.bots) b.rig.dispose();
    this.trailParticles.dispose();
    this.weatherEffects.dispose();
    this.textures.dispose();
    for (const d of this.disposables) d.dispose();
    this.envRT?.dispose();
    this.pmremGenerator?.dispose();
    this.envMapTex?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  clearHeldInputs() {
    this.steerLeftHeld = false;
    this.steerRightHeld = false;
    this.analogSteerAxis = 0;
    this.effortUpHeld = false;
    this.effortDownHeld = false;
  }

  setSteer(dir: 'left' | 'right', held: boolean) {
    if (held) this.targetLaneX = null;
    if (dir === 'left') this.steerLeftHeld = held;
    if (dir === 'right') this.steerRightHeld = held;
  }

  setAnalogSteer(axis: number) {
    const clamped = Math.max(-1, Math.min(1, Number.isFinite(axis) ? axis : 0));
    if (Math.abs(clamped) > 0.04) this.targetLaneX = null;
    this.analogSteerAxis = clamped;
  }

  selectLane(lane: 0 | 1 | 2) {
    this.targetLaneX = lane === 0 ? -0.68 : lane === 2 ? 0.68 : 0;
  }

  nudgeSteerToScreenX(clientX: number) {
    const rect = this.container.getBoundingClientRect();
    const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const target = Math.max(-0.85, Math.min(0.85, norm * 1.15));
    this.targetLaneX = target;
  }

  setEffortKey(dir: 'up' | 'down', held: boolean) {
    if (dir === 'up') this.effortUpHeld = held;
    if (dir === 'down') this.effortDownHeld = held;
  }

  setEffort(val: number) {
    this.effort = Math.max(0, Math.min(100, val));
    this.pushHud(true);
  }

  adjustEffort(delta: number) {
    this.effort = Math.max(0, Math.min(100, this.effort + delta));
    this.pushHud(true);
  }

  useHydration(): boolean {
    if (this.paused || this.finished || this.hydrationChargesLeft <= 0) return false;
    this.hydrationChargesLeft -= 1;
    this.hydrationTimer = 6.0;
    this.energy = Math.min(100, this.energy + 10);
    soundEngine.playHydration();
    this.spawnBurstWorld(this.playerRig.root.position, 0x8ad8ff, 12, true);
    this.pushHud(true);
    return true;
  }

  usePowder(): boolean {
    if (this.paused || this.finished || this.powderLeft <= 0) return false;
    this.powderLeft -= 1;
    this.powderUsed += 1;
    this.energy = Math.min(100, this.energy + 18);
    this.boostTimer = Math.max(this.boostTimer, 3.0);
    this.boostStrength = Math.max(this.boostStrength, 0.14);
    soundEngine.playBoost(false);
    this.spawnBurstWorld(this.playerRig.root.position, 0xe9c46a, 14);
    this.pushHud(true);
    return true;
  }

  useGel(): boolean {
    if (this.paused || this.finished || this.gelLeft <= 0) return false;
    this.gelLeft -= 1;
    this.gelUsed += 1;
    this.energy = Math.min(100, this.energy + 34);
    this.boostTimer = Math.max(this.boostTimer, 4.5);
    this.boostStrength = Math.max(this.boostStrength, 0.28);
    soundEngine.playBoost(true);
    this.spawnBurstWorld(this.playerRig.root.position, 0xf4a261, 18);
    this.pushHud(true);
    return true;
  }

  private getCurrentSegmentIndex(): number {
    const idx = Math.floor(Math.max(0, this.progress) * this.segments.length);
    return Math.max(0, Math.min(this.segments.length - 1, idx));
  }

  private getCurrentLane(): 0 | 1 | 2 {
    if (this.playerX < -0.33) return 0;
    if (this.playerX > 0.33) return 2;
    return 1;
  }

  private computeRank(): number {
    let ahead = 0;
    for (let i = 0; i < this.bots.length; i++) {
      if (this.bots[i].progress > this.progress) ahead++;
    }
    return ahead + 1;
  }

  private spawnBurstWorld(origin: THREE.Vector3, hex: number, count: number, isDroplet = false) {
    this.trailParticles.emitBurst(origin, hex, count, isDroplet);
  }

  private update(dt: number) {
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.6);
    this.bumpFlash = Math.max(0, this.bumpFlash - dt * 3.2);
    this.slippedFlash = Math.max(0, this.slippedFlash - dt);
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);
    this.rainSlipCooldown = Math.max(0, this.rainSlipCooldown - dt);
    this.elapsedSeconds += dt;

    // Flowing alpine river water animation
    this.textures.riverTexture.offset.x += dt * 0.42;

    // Poll connected Bluetooth/USB hardware gamepad if present
    let hwSteerAxis = 0;
    let hwEffortDelta = 0;
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads ? Array.from(pads).find((p) => p && p.connected) : null;
    if (pad) {
      const stickX = pad.axes[0] ?? 0;
      const dpadLeft = pad.buttons[14]?.pressed ? -1 : 0;
      const dpadRight = pad.buttons[15]?.pressed ? 1 : 0;
      hwSteerAxis = Math.abs(stickX) > 0.14 ? stickX : dpadLeft + dpadRight;

      const dpadUp = pad.buttons[12]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.35;
      const dpadDown = pad.buttons[13]?.pressed || (pad.buttons[6]?.value ?? 0) > 0.35;
      if (dpadUp) hwEffortDelta += 58 * dt;
      if (dpadDown) hwEffortDelta -= 58 * dt;

      const btn0 = Boolean(pad.buttons[0]?.pressed);
      const btn1 = Boolean(pad.buttons[1]?.pressed);
      const btn2 = Boolean(pad.buttons[2]?.pressed);
      if (btn0 && !this.prevGamepadButtons[0]) this.useHydration();
      if (btn1 && !this.prevGamepadButtons[1]) this.usePowder();
      if (btn2 && !this.prevGamepadButtons[2]) this.useGel();
      this.prevGamepadButtons = [btn0, btn1, btn2];
    }

    if (this.effortUpHeld) this.effort = Math.min(100, this.effort + dt * 58);
    if (this.effortDownHeld) this.effort = Math.max(0, this.effort - dt * 58);
    if (hwEffortDelta !== 0) {
      this.effort = Math.max(0, Math.min(100, this.effort + hwEffortDelta));
    }

    const steerInput = resolveCombinedSteerInput(
      this.analogSteerAxis,
      this.steerLeftHeld,
      this.steerRightHeld,
      hwSteerAxis,
    );
    const focusAgility = 1 + (this.character.mental.concentre / 20) * 0.22;
    if (Math.abs(steerInput) > 0.01) {
      this.targetLaneX = null;
      this.playerVx += steerInput * 6.4 * focusAgility * dt;
    } else if (this.targetLaneX !== null) {
      const diff = this.targetLaneX - this.playerX;
      if (Math.abs(diff) < 0.025) {
        this.playerX = this.targetLaneX;
        this.playerVx *= 0.4;
        this.targetLaneX = null;
      } else {
        this.playerVx = Math.max(-2.1, Math.min(2.1, diff * 7.2));
      }
    } else {
      this.playerVx *= Math.pow(0.0012, dt);
    }
    this.playerVx = Math.max(-2.15, Math.min(2.15, this.playerVx));
    this.playerX += this.playerVx * dt;

    const seg = this.segments[this.getCurrentSegmentIndex()];
    this.playerX = Math.max(-0.88, Math.min(0.88, this.playerX));

    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.hydrationTimer > 0) this.hydrationTimer = Math.max(0, this.hydrationTimer - dt);

    const currentLane = this.getCurrentLane();
    const currentTerrain = seg.lanes[currentLane];
    const playerElev = sampleElevationAtProgress(this.elevationProfile, this.progress);
    const dyn = computeRunnerDynamics({
      character: this.character,
      inventory: this.inventory,
      effort: this.effort,
      energy: this.energy,
      terrain: currentTerrain,
      slope: playerElev.slopeNorm,
      raceDistanceKm: this.race.distanceKm,
      boostTimer: this.boostTimer,
      boostStrength: this.boostStrength,
      hydrationTimer: this.hydrationTimer,
    });

    this.obstacleCooldown = Math.max(0, this.obstacleCooldown - dt);
    this.stumbleSlowTimer = Math.max(0, this.stumbleSlowTimer - dt);

    // Shared mud & stumble penalties (identical function for player and all AI competitors)
    this.prevSpeedKmh = this.speedKmh;
    this.speedKmh = applySurfaceAndStumbleModifiers(
      dyn.speedKmh,
      Boolean(seg.hasMud),
      this.stumbleSlowTimer > 0,
    );
    this.energy = Math.max(0, Math.min(100, this.energy + dyn.energyDeltaPerSec * dt));

    this.progress += this.targetBaseProgressPerSec * (this.speedKmh / 12.2) * dt;
    this.stridePhase += dt * (this.speedKmh * 1.12);

    const accelDelta = this.speedKmh - this.prevSpeedKmh;
    const isSprinting = this.boostTimer > 0 || this.effort >= 74 || this.speedKmh >= 13.5 || accelDelta > 0.25;
    const isWalking = this.speedKmh < WALK_TO_JOG_SPEED_KMH;

    // Update dynamic weather atmosphere along race distance & altitude
    this.weatherState = evaluateWeatherState(
      this.progress,
      playerElev.altitudeM,
      this.race.baseAltitudeM,
      this.race.elevationGainM,
      this.race.biome,
      this.weatherMode,
    );
    this.applyWeatherEnvironment(false);
    const rainWetGround = this.weatherState.rainWeight > 0.42;

    // Advance GPU foliage wind uniforms (2 float writes/frame -> zero CPU cost for all grass, ferns & pines!)
    const targetWind = computeWindStrengthForWeather(
      this.weatherState.rainWeight,
      this.weatherState.altitudeNorm,
      this.race.biome,
    );
    this.windUniforms.uTime.value += dt;
    this.windUniforms.uWindStrength.value +=
      (targetWind - this.windUniforms.uWindStrength.value) * Math.min(1, dt * 2.5);

    // Update procedural Web Audio ambient wind-in-trees + stamina-responsive runner breathing
    soundEngine.updateRaceAmbience(dt, {
      energy: this.energy,
      effort: this.effort,
      speedKmh: this.speedKmh,
      windStrength: this.windUniforms.uWindStrength.value,
      rainWeight: this.weatherState.rainWeight,
      biome: this.race.biome,
    });

    this.footstepAccum += dt * (this.speedKmh / 4.2);
    if (this.footstepAccum >= 1) {
      this.footstepAccum -= 1;
      this.playerFootSide = this.playerFootSide < 0 ? 1 : -1;
      soundEngine.playFootstep(
        currentTerrain,
        this.speedKmh,
        Boolean(seg.hasMud || seg.hasRiver || rainWetGround),
      );
      this.trailParticles.emitFootstep(
        this.playerRig.root.position,
        -this.playerRig.root.rotation.y,
        this.playerFootSide,
        {
          speedKmh: this.speedKmh,
          isWalking,
          isSprinting,
          isStumbling: this.stumbleSlowTimer > 0,
          terrain: currentTerrain,
          inMud: Boolean(seg.hasMud || rainWetGround),
          overRiver: Boolean(seg.hasRiver),
        },
      );
    }

    // Rain gameplay impact: slightly elevated wet-trail slip risk on sharp corners or fast descents
    if (this.rainSlipCooldown <= 0 && this.stumbleSlowTimer <= 0 && this.weatherState.rainWeight >= 0.25) {
      const playerShoeBonus = getEquipmentById(this.inventory.equippedShoesId)?.shoeBonus ?? 0;
      const slipRatePerSec = computeRainSlipRiskPerSec({
        rainIntensity: this.weatherState.rainWeight,
        speedKmh: this.speedKmh,
        slope: playerElev.slopeNorm,
        curveAbs: Math.abs(seg.curve),
        lateralSpeedAbs: Math.abs(this.playerVx),
        shoeBonus: playerShoeBonus,
        resistanceStat: this.character.physical.resistant,
      });
      if (slipRatePerSec > 0 && Math.random() < 1 - Math.exp(-slipRatePerSec * dt)) {
        this.rainSlipCooldown = 3.2;
        this.energy = Math.max(0, this.energy - 1.6);
        this.triggerPlayerStumble('slip');
      }
    }

    // Trail obstacle collision detection for player -> triggers Jogging Stumble animation & slowdown!
    if (this.obstacleCooldown <= 0 && this.obstacles.length > 0) {
      for (let oi = 0; oi < this.obstacles.length; oi++) {
        const obs = this.obstacles[oi];
        const dSeg = (obs.progress - this.progress) * this.segments.length;
        if (dSeg < -0.45) continue;
        if (dSeg > 0.55) break;
        if (Math.abs(this.playerX - obs.laneX) < obs.halfWidth) {
          this.obstacleCooldown = 1.45;
          this.energy = Math.max(0, this.energy - 2.4);
          this.triggerPlayerStumble('obstacle');
          break;
        }
      }
    }

    const totalPathLengthM = Math.max(200, this.segments.length * SEGMENT_LEN);
    const dzCollision = Math.min(0.0045, 1.35 / totalPathLengthM);
    const laneCenters = [-0.68, 0, 0.68] as const;

    // Every AI competitor runs under the EXACT same physics, energy, terrain, slope, mud, consumable & obstacle rules
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      b.boostTimer = Math.max(0, b.boostTimer - dt);
      b.hydrationTimer = Math.max(0, b.hydrationTimer - dt);
      b.stumbleSlowTimer = Math.max(0, b.stumbleSlowTimer - dt);
      b.obstacleCooldown = Math.max(0, b.obstacleCooldown - dt);
      b.rainSlipCooldown = Math.max(0, b.rainSlipCooldown - dt);
      b.bumpCooldown = Math.max(0, b.bumpCooldown - dt);

      const bIdx = Math.max(0, Math.min(this.segments.length - 1, Math.floor(Math.max(0, b.progress) * this.segments.length)));
      const bSeg = this.segments[bIdx];
      const bLane = b.laneX < -0.33 ? 0 : b.laneX > 0.33 ? 2 : 1;
      const bTerrain = bSeg.lanes[bLane];

      // Tactical AI consumable usage (identical effects to player hydration/powder/gel)
      if (b.energy < 42 && b.hydrationTimer <= 0 && b.hydrationChargesLeft > 0) {
        b.hydrationChargesLeft -= 1;
        b.hydrationTimer = 6.0;
        b.energy = Math.min(100, b.energy + 10);
        if (b.rig.root.visible) this.spawnBurstWorld(b.rig.root.position, 0x38bdf8, 8);
      } else if (b.energy < 30 && b.boostTimer <= 0 && b.gelLeft > 0) {
        b.gelLeft -= 1;
        b.energy = Math.min(100, b.energy + 34);
        b.boostTimer = Math.max(b.boostTimer, 4.5);
        b.boostStrength = Math.max(b.boostStrength, 0.28);
        if (b.rig.root.visible) this.spawnBurstWorld(b.rig.root.position, 0xf4a261, 10);
      } else if (b.energy < 35 && b.boostTimer <= 0 && b.powderLeft > 0) {
        b.powderLeft -= 1;
        b.energy = Math.min(100, b.energy + 18);
        b.boostTimer = Math.max(b.boostTimer, 3.0);
        b.boostStrength = Math.max(b.boostStrength, 0.14);
        if (b.rig.root.visible) this.spawnBurstWorld(b.rig.root.position, 0xe9c46a, 8);
      }

      // Tactical AI effort pacing (drops to walking recovery if low on energy, kicks near finish)
      if (b.energy <= 14) b.recovering = true;
      else if (b.recovering && b.energy >= 42) b.recovering = false;

      let targetEffort = b.cruiseEffort;
      if (b.recovering) {
        targetEffort = 12;
      } else if (b.progress > 0.84 && b.energy > 28) {
        targetEffort = b.sprintKickEffort;
      } else if (bSeg.slope > 0.45 && b.energy < 55) {
        targetEffort = Math.max(36, b.cruiseEffort - 10);
      } else if (bSeg.slope < -0.35 && b.energy > 45) {
        targetEffort = Math.min(86, b.cruiseEffort + 8);
      }
      const effortDelta = targetEffort - b.effort;
      const maxEffortStep = 58 * dt;
      b.effort += Math.max(-maxEffortStep, Math.min(maxEffortStep, effortDelta));

      // Tactical lane selection: prefer bot's best terrain and dodge upcoming obstacles
      b.laneTimer -= dt;
      if (b.laneTimer <= 0) {
        b.laneTimer = 1.1 + Math.random() * 1.9;
        const lookSeg = this.segments[Math.min(this.segments.length - 1, bIdx + 2)];
        let bestLane = 1;
        let bestScore = -Infinity;
        for (let l = 0; l < 3; l++) {
          const lx = laneCenters[l];
          let score = (b.character.terrains[lookSeg.lanes[l]] ?? 8) + (Math.random() - 0.5) * 3.5;
          // Penalize lanes blocked by an upcoming obstacle
          for (let oi = 0; oi < this.obstacles.length; oi++) {
            const obs = this.obstacles[oi];
            const dSeg = (obs.progress - b.progress) * this.segments.length;
            if (dSeg < 0) continue;
            if (dSeg > 3.2) break;
            if (Math.abs(lx - obs.laneX) < obs.halfWidth + 0.14) {
              score -= 18;
            }
          }
          if (score > bestScore) {
            bestScore = score;
            bestLane = l;
          }
        }
        b.targetLaneX = Math.max(-0.84, Math.min(0.84, laneCenters[bestLane] + (Math.random() - 0.5) * 0.12));
      }
      const lateralStep = Math.max(-2.1 * dt, Math.min(2.1 * dt, (b.targetLaneX - b.laneX) * 2.2 * dt));
      b.laneX = Math.max(-0.88, Math.min(0.88, b.laneX + lateralStep));

      // Exact same dynamics & modifiers as the player (using calibrated continuous cubic slope)
      const bElev = sampleElevationAtProgress(this.elevationProfile, b.progress);
      const bDyn = computeRunnerDynamics({
        character: b.character,
        inventory: b.inventory,
        effort: b.effort,
        energy: b.energy,
        terrain: bTerrain,
        slope: bElev.slopeNorm,
        raceDistanceKm: this.race.distanceKm,
        boostTimer: b.boostTimer,
        boostStrength: b.boostStrength,
        hydrationTimer: b.hydrationTimer,
      });

      b.speedKmh = applySurfaceAndStumbleModifiers(
        bDyn.speedKmh,
        Boolean(bSeg.hasMud),
        b.stumbleSlowTimer > 0,
      );
      b.energy = Math.max(0, Math.min(100, b.energy + bDyn.energyDeltaPerSec * dt));
      b.progress += this.targetBaseProgressPerSec * (b.speedKmh / 12.2) * dt;
      b.stridePhase += dt * (b.speedKmh * 1.12);
      if (b.progress >= 1.0) {
        b.rig.triggerVictory?.(b.progress * this.race.distanceKm, this.race.distanceKm);
      }

      // Exact same trail obstacle collision check for AI runners
      if (b.obstacleCooldown <= 0 && b.progress > 0.005 && this.obstacles.length > 0) {
        for (let oi = 0; oi < this.obstacles.length; oi++) {
          const obs = this.obstacles[oi];
          const dSeg = (obs.progress - b.progress) * this.segments.length;
          if (dSeg < -0.45) continue;
          if (dSeg > 0.55) break;
          if (Math.abs(b.laneX - obs.laneX) < obs.halfWidth) {
            b.obstacleCooldown = 1.45;
            b.stumbleSlowTimer = Math.max(b.stumbleSlowTimer, 0.85);
            b.energy = Math.max(0, b.energy - 2.4);
            b.rig.triggerStumble?.();
            if (b.rig.root.visible) {
              this.trailParticles.emitStumbleBurst(
                b.rig.root.position,
                -b.rig.root.rotation.y,
                bTerrain,
                Boolean(bSeg.hasMud),
                Boolean(bSeg.hasRiver),
                b.speedKmh,
              );
            }
            break;
          }
        }
      }

      // Exact same rain wet-ground slip rule for AI competitors
      if (b.rainSlipCooldown <= 0 && b.stumbleSlowTimer <= 0 && b.progress > 0.005 && this.weatherState.rainWeight >= 0.25) {
        const bShoeBonus = getEquipmentById(b.inventory.equippedShoesId)?.shoeBonus ?? 0;
        const bLatSpeed = dt > 1e-4 ? Math.abs(lateralStep / dt) : 0;
        const bSlipRate = computeRainSlipRiskPerSec({
          rainIntensity: this.weatherState.rainWeight,
          speedKmh: b.speedKmh,
          slope: bElev.slopeNorm,
          curveAbs: Math.abs(bSeg.curve),
          lateralSpeedAbs: bLatSpeed,
          shoeBonus: bShoeBonus,
          resistanceStat: b.character.physical.resistant,
        });
        if (bSlipRate > 0 && Math.random() < 1 - Math.exp(-bSlipRate * dt)) {
          b.rainSlipCooldown = 3.2;
          b.stumbleSlowTimer = Math.max(b.stumbleSlowTimer, 0.85);
          b.energy = Math.max(0, b.energy - 1.6);
          b.rig.triggerStumble?.();
          if (b.rig.root.visible) {
            this.trailParticles.emitStumbleBurst(
              b.rig.root.position,
              -b.rig.root.rotation.y,
              bTerrain,
              true,
              Boolean(bSeg.hasRiver),
              b.speedKmh,
            );
          }
        }
      }

      // Lightweight recycled heel dust & wet-zone water splashes beneath nearby visible AI runners
      if (b.rig.root.visible) {
        const distSegs = (b.progress - this.progress) * this.segments.length;
        const bWet = Boolean(bSeg.hasMud || bSeg.hasRiver || rainWetGround);
        if (distSegs > -2 && distSegs < 28 && (b.speedKmh >= WALK_TO_JOG_SPEED_KMH || b.stumbleSlowTimer > 0 || bWet)) {
          b.footstepAccum += dt * (b.speedKmh / 5.0);
          if (b.footstepAccum >= 1) {
            b.footstepAccum -= 1;
            b.footSide = b.footSide < 0 ? 1 : -1;
            this.trailParticles.emitFootstep(
              b.rig.root.position,
              -b.rig.root.rotation.y,
              b.footSide,
              {
                speedKmh: b.speedKmh,
                isWalking: b.speedKmh < WALK_TO_JOG_SPEED_KMH,
                isSprinting: b.boostTimer > 0 || b.effort >= 74 || b.speedKmh >= 13.5,
                isStumbling: b.stumbleSlowTimer > 0,
                terrain: bTerrain,
                inMud: Boolean(bSeg.hasMud || rainWetGround),
                overRiver: Boolean(bSeg.hasRiver),
              },
            );
          }
        }
      }

      // Symmetric Player <-> Bot collision: BOTH runners separate, stumble, lose energy & slow down equally
      const playerBody: RunnerCollisionBody = {
        progress: this.progress,
        laneX: this.playerX,
        energy: this.energy,
        stumbleSlowTimer: this.stumbleSlowTimer,
        bumpCooldown: this.bumpCooldown,
      };
      const col = resolveRunnerCollision(playerBody, b, dzCollision, 0.28);
      if (col.collided) {
        this.progress = playerBody.progress;
        this.playerX = playerBody.laneX;
        this.energy = playerBody.energy;
        this.stumbleSlowTimer = playerBody.stumbleSlowTimer;
        this.bumpCooldown = playerBody.bumpCooldown;
        if (col.triggeredImpact) {
          this.playerVx = col.pushDir * 1.4;
          b.targetLaneX = Math.max(-0.84, Math.min(0.84, b.laneX - col.pushDir * 0.24));
          this.bumpFlash = 1;
          this.shakeTrauma = 0.42;
          this.playerRig.triggerStumble?.();
          b.rig.triggerStumble?.();
          soundEngine.playBump();
          this.trailParticles.emitStumbleBurst(
            this.playerRig.root.position,
            -this.playerRig.root.rotation.y,
            currentTerrain,
            Boolean(seg.hasMud),
            Boolean(seg.hasRiver),
            this.speedKmh,
          );
        }
      }
    }

    // Symmetric Bot <-> Bot collisions: AI competitors also cannot pass through each other & BOTH slow down
    for (let i = 0; i < this.bots.length; i++) {
      const a = this.bots[i];
      if (a.progress <= 0.002 || a.progress >= 1.0) continue;
      for (let j = i + 1; j < this.bots.length; j++) {
        const b = this.bots[j];
        if (b.progress <= 0.002 || b.progress >= 1.0) continue;
        if (Math.abs(a.progress - b.progress) >= dzCollision) continue;
        const col = resolveRunnerCollision(a, b, dzCollision, 0.28);
        if (col.collided && col.triggeredImpact) {
          a.targetLaneX = Math.max(-0.84, Math.min(0.84, a.laneX + col.pushDir * 0.22));
          b.targetLaneX = Math.max(-0.84, Math.min(0.84, b.laneX - col.pushDir * 0.22));
          a.rig.triggerStumble?.();
          b.rig.triggerStumble?.();
          if (a.rig.root.visible) {
            const aSegIdx = Math.max(0, Math.min(this.segments.length - 1, Math.floor(a.progress * this.segments.length)));
            const aSeg = this.segments[aSegIdx];
            this.trailParticles.emitStumbleBurst(
              a.rig.root.position,
              -a.rig.root.rotation.y,
              aSeg.lanes[1],
              Boolean(aSeg.hasMud),
              Boolean(aSeg.hasRiver),
              a.speedKmh,
            );
          }
        }
      }
    }

    this.trailParticles.update(dt);
    this.syncWorldTransforms(dt, false);

    // Check finish (Victory animation unlocks STRICTLY here when distance >= raceTotalDistance)
    const distanceCoveredKm = this.progress * this.race.distanceKm;
    if (this.progress >= 1.0 && distanceCoveredKm >= this.race.distanceKm) {
      this.progress = 1.0;
      this.finished = true;
      soundEngine.stopRaceAmbience();
      this.playerRig.triggerVictory?.(distanceCoveredKm, this.race.distanceKm);
      this.playerRig.updateAnimation?.(0.016, 0, false, 0, false, false);
      const finalRank = this.computeRank();
      soundEngine.playFinish(finalRank <= 10);
      this.pushHud(true);
      this.onFinish({
        raceId: this.race.id,
        position: finalRank,
        totalParticipants: this.totalParticipants,
        timeSeconds: this.elapsedSeconds,
        earnedMoney: 0,
        earnedTickets: 0,
        usedFreePass: this.usedFreePass,
        powderUsed: this.powderUsed,
        gelUsed: this.gelUsed,
        didTopTen: finalRank <= 10,
      });
      return;
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.08) {
      this.hudTimer = 0;
      this.pushHud(false);
    }
  }

  private syncWorldTransforms(dt: number, snap: boolean) {
    const pSample = this.samplePathAtProgress(this.progress);
    const playerElev = sampleElevationAtProgress(this.elevationProfile, this.progress);
    const latOffset = this.playerX * (TOTAL_TRACK_HALF_W * 0.88);
    const px = pSample.x + pSample.rx * latOffset;
    const pz = pSample.z + pSample.rz * latOffset;
    // Unified terrain height so feet sit flush on the trail with zero vertical offset
    const py = this.getTerrainHeight(px, pz);

    this.playerRig.root.position.set(px, py, pz);
    this.playerRig.root.rotation.y = -pSample.yaw;
    const playerWalking = this.speedKmh < WALK_TO_JOG_SPEED_KMH;
    if (this.playerRig.isGltf && this.playerRig.updateAnimation) {
      this.playerRig.updateAnimation(
        dt,
        this.speedKmh,
        playerWalking,
        playerElev.slopeNorm,
        this.boostTimer > 0,
        this.hydrationTimer > 0,
      );
    } else {
      this.playerRig.updatePose(
        this.stridePhase,
        playerWalking,
        playerElev.slopeNorm,
        this.boostTimer > 0,
        this.hydrationTimer > 0,
      );
    }

    // Update every AI bot transform and animation mixer each frame so no runner freezes in T-pose
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      const botWalking = b.speedKmh < WALK_TO_JOG_SPEED_KMH;
      // Never clamp bots with negative progress onto progress = 0 (which stacks them inside the player!)
      if (b.progress <= 0.002 || b.progress > 1.04) {
        b.rig.root.visible = false;
        if (b.rig.isGltf && b.rig.update) {
          b.rig.update(dt, b.speedKmh);
        }
        continue;
      }
      const distAhead = Math.abs(b.progress - this.progress) * this.segments.length;
      if (distAhead > 44) {
        b.rig.root.visible = false;
        if (b.rig.isGltf && b.rig.update) {
          b.rig.update(dt, b.speedKmh);
        }
        continue;
      }
      b.rig.root.visible = true;
      const bProg = Math.max(0, Math.min(1, b.progress));
      const bs = this.samplePathAtProgress(bProg);
      const bElev = sampleElevationAtProgress(this.elevationProfile, bProg);
      const bLat = b.laneX * (TOTAL_TRACK_HALF_W * 0.88);
      const bx = bs.x + bs.rx * bLat;
      const bz = bs.z + bs.rz * bLat;
      const by = this.getTerrainHeight(bx, bz);
      b.rig.root.position.set(bx, by, bz);
      b.rig.root.rotation.y = -bs.yaw;
      if (b.rig.isGltf && b.rig.updateAnimation) {
        b.rig.updateAnimation(dt, b.speedKmh, botWalking, bElev.slopeNorm, false, false);
      } else {
        b.rig.updatePose(b.stridePhase, botWalking, bElev.slopeNorm, false, false);
      }
    }

    // Keep golden morning sun shadow frustum & sky centered tightly around the main runner
    this.sunLight.position.set(
      px + this.sunDir.x * 62,
      py + Math.max(24, this.sunDir.y * 78),
      pz + this.sunDir.z * 62,
    );
    this.sunLight.target.position.set(px, py, pz - 12);
    this.sunLight.target.updateMatrixWorld();
    if (this.sky) {
      this.sky.position.set(px, py, pz);
    }

    // Update weather 3D visuals (sun halo, trail-conformed foliage shadow gobo, wind-slanted rain streaks)
    this.syncWeatherEffects(dt);

    // Keep falling snowflakes hovering around the camera in alpine biomes
    if (this.snowPoints) {
      this.snowPoints.position.set(px, py, pz - 8);
      const posAttr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < posAttr.count; k++) {
        let ny = posAttr.getY(k) - dt * 2.4;
        if (ny < 0) ny = 18;
        posAttr.setY(k, ny);
      }
      posAttr.needsUpdate = true;
    }

    // Smooth slope-reactive chase camera:
    //  - Steep climb: lowers camera & pitches up to clearly showcase the rising trail ahead
    //  - Descent: elevates camera & pitches down to reveal the plunging trail below
    const isPano = this.cameraMode === 'panorama';
    const worldTrackLen = Math.max(120, this.segments.length * SEGMENT_LEN);
    const aheadSample1 = sampleElevationAtProgress(
      this.elevationProfile,
      Math.min(1, this.progress + 18 / worldTrackLen),
    );
    const aheadSample2 = sampleElevationAtProgress(
      this.elevationProfile,
      Math.min(1, this.progress + 36 / worldTrackLen),
    );
    const blendedGrade =
      playerElev.gradePct * 0.32 + aheadSample1.gradePct * 0.43 + aheadSample2.gradePct * 0.25;
    if (snap) {
      this.smoothedCamGrade = blendedGrade;
    } else {
      const gk = 1 - Math.exp(-3.4 * dt);
      this.smoothedCamGrade += (blendedGrade - this.smoothedCamGrade) * gk;
    }
    const camSlopeAdj = computeSlopeCameraAdjustment(this.smoothedCamGrade);

    const backDist = isPano ? 9.6 : 6.8;
    const camHeight = (isPano ? 4.4 : 2.6) + camSlopeAdj.heightOffset * (isPano ? 0.78 : 1.0);
    const aheadDist = isPano ? 17 : 10.5;

    const camRawX = px - pSample.tx * backDist;
    const camRawZ = pz - pSample.tz * backDist;
    const minSafeCamY = this.getTerrainHeight(camRawX, camRawZ) + 0.95;
    const camRawY = Math.max(minSafeCamY, py + camHeight - pSample.ty * 1.15);
    _vecA.set(camRawX, camRawY, camRawZ);

    const lookSample = this.samplePathAtProgress(Math.min(1, this.progress + aheadDist / worldTrackLen));
    const lookY =
      lookSample.y +
      (isPano ? 1.15 : 0.1) +
      camSlopeAdj.lookYOffset * (isPano ? 0.85 : 1.0);
    _vecB.set(lookSample.x + pSample.rx * (this.playerX * 0.9), lookY, lookSample.z);

    if (snap) {
      this.currentCamPos.copy(_vecA);
      this.currentCamLook.copy(_vecB);
    } else {
      const k = 1 - Math.exp(-7.5 * dt);
      this.currentCamPos.lerp(_vecA, k);
      this.currentCamLook.lerp(_vecB, k);
    }

    const shakeAmt = this.shakeTrauma * this.shakeTrauma * 0.25;
    _camTargetPos.copy(this.currentCamPos);
    if (shakeAmt > 0.01) {
      _camTargetPos.x += (Math.random() - 0.5) * shakeAmt;
      _camTargetPos.y += (Math.random() - 0.5) * shakeAmt;
    }
    _camLookAt.copy(this.currentCamLook);

    this.camera.position.copy(_camTargetPos);
    this.camera.lookAt(_camLookAt);
  }

  private pushHud(force: boolean) {
    if (!force && !this.running) return;
    const seg = this.segments[this.getCurrentSegmentIndex()];
    const currentLane = this.getCurrentLane();
    const elev = sampleElevationAtProgress(this.elevationProfile, this.progress);
    const climbedGainM = Math.min(
      this.race.elevationGainM,
      Math.max(0, Math.round(elev.cumulativeGainM)),
    );
    this.onHudUpdate({
      elapsedSeconds: this.elapsedSeconds,
      durationSeconds: this.race.durationSeconds,
      distanceKm: Math.min(this.race.distanceKm, this.progress * this.race.distanceKm),
      totalDistanceKm: this.race.distanceKm,
      progress: Math.min(1, this.progress),
      position: this.computeRank(),
      totalParticipants: this.totalParticipants,
      energy: Math.round(this.energy),
      effort: Math.round(this.effort),
      speedKmh: this.speedKmh,
      currentTerrain: seg.lanes[currentLane],
      laneTerrains: seg.lanes,
      currentLane,
      slope: elev.slopeNorm,
      gradePct: elev.gradePct,
      altitudeM: elev.altitudeM,
      climbedGainM,
      totalGainM: this.race.elevationGainM,
      inMud: Boolean(seg.hasMud),
      overRiver: Boolean(seg.hasRiver),
      isWalking: this.speedKmh < WALK_TO_JOG_SPEED_KMH,
      animState: this.playerRig.getAnimState?.() ?? (this.speedKmh < WALK_TO_JOG_SPEED_KMH ? 'walk' : 'jog'),
      boostTimer: this.boostTimer,
      hydrationTimer: this.hydrationTimer,
      hydrationChargesLeft: this.hydrationChargesLeft,
      hydrationMaxCharges: this.hydrationMaxCharges,
      powderLeft: this.powderLeft,
      gelLeft: this.gelLeft,
      bumpedFlash: this.bumpFlash,
      weatherMood: this.weatherState.mood,
      weatherLabel: this.weatherState.label,
      rainIntensity: this.weatherState.rainWeight,
      slippedFlash: this.slippedFlash,
    });
  }
}
