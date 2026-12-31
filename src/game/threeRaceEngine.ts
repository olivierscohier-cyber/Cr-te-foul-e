import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { BOT_FIRST_NAMES, BOT_JERSEY_COLORS, getEquipmentById } from './catalog';
import {
  OBSTACLE_IMMUNITY_SECONDS,
  OBSTACLE_STUMBLE_SLOW_SECONDS,
  POST_FINISH_COAST_DISTANCE_M,
  RUNNER_OBSTACLE_RADIUS_M,
  applySurfaceAndStumbleModifiers,
  buildRaceCourse,
  computeDownhillRisk,
  computeRunnerDynamics,
  computeStartPosition,
  createBotCompetitorProfile,
  findCollidingObstacle,
  generateHorizonMountains,
  resolveRunnerCollision,
  shouldPowerHike,
  stepPostFinishDeceleration,
  type RunnerCollisionBody,
  type WorldObstacleCollider,
} from './rules';
import {
  POST_FINISH_EXTENSION_M,
  VISUAL_SLOPE_SCALE,
  buildCourseElevationProfile,
  computeChaseCameraFraming,
  computeDownhillCameraJuice,
  computeValleyBankOffset,
  evaluateTerrainHeightAtXZ,
  sampleElevationAtDistance,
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
  BEACH_FLAG_WIND_CONFIG,
  FERN_WIND_CONFIG,
  GRASS_WIND_CONFIG,
  SHRUB_WIND_CONFIG,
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

interface TrailObstacle extends WorldObstacleCollider {
  segIdx: number;
  progress: number;
  laneX: number; // -1..+1 track coordinate
  kind: 'log' | 'rock' | 'root';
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

function createArchTexture(label: string, bgHex: string, isFinish = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  // Deep woven charcoal-navy taut canvas banner (alpine race standard)
  const grad = ctx.createLinearGradient(0, 0, 0, 192);
  grad.addColorStop(0, isFinish ? '#251a1d' : '#1b2633');
  grad.addColorStop(0.5, isFinish ? '#1a202b' : '#16202c');
  grad.addColorStop(1, '#101720');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 768, 192);

  // Subtle woven fabric grain
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < 192; y += 4) {
    ctx.fillRect(0, y, 768, 1);
  }

  // Top & bottom hem trim + grommet dots
  ctx.fillStyle = isFinish ? '#ff6b00' : bgHex;
  ctx.fillRect(0, 0, 768, 14);
  ctx.fillRect(0, 178, 768, 14);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 20, 748, 152);

  // Metallic eyelets at corners
  ctx.fillStyle = '#cbd5e1';
  for (const gx of [26, 742]) {
    for (const gy of [36, 156]) {
      ctx.beginPath();
      ctx.arc(gx, gy, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle mountain crest emblems flanking the title
  ctx.strokeStyle = isFinish ? 'rgba(255,107,0,0.85)' : 'rgba(255,255,255,0.42)';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  for (const ox of [96, 672]) {
    ctx.beginPath();
    ctx.moveTo(ox - 34, 118);
    ctx.lineTo(ox - 10, 74);
    ctx.lineTo(ox + 2, 96);
    ctx.lineTo(ox + 16, 68);
    ctx.lineTo(ox + 36, 118);
    ctx.stroke();
  }

  // Crisp bold condensed lettering
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 94px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 384, 100);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBeachFlagTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Deep slate-navy sail cloth with crisp diagonal alpine shading
  const grad = ctx.createLinearGradient(0, 0, 256, 512);
  grad.addColorStop(0, '#1e2c3d');
  grad.addColorStop(0.55, '#15202d');
  grad.addColorStop(1, '#0e1620');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 512);

  // Subtle vivid-orange trail accent stripe near top and base
  ctx.fillStyle = '#ff6b00';
  ctx.fillRect(0, 0, 14, 512);
  ctx.fillRect(24, 456, 208, 8);

  // Alpine mountain peak silhouette crest
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(42, 208);
  ctx.lineTo(94, 134);
  ctx.lineTo(124, 172);
  ctx.lineTo(164, 114);
  ctx.lineTo(222, 208);
  ctx.closePath();
  ctx.fill();

  // Snow shadow cutout lines inside peaks
  ctx.fillStyle = '#15202d';
  ctx.beginPath();
  ctx.moveTo(94, 146);
  ctx.lineTo(106, 172);
  ctx.lineTo(86, 180);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(164, 126);
  ctx.lineTo(182, 168);
  ctx.lineTo(154, 162);
  ctx.closePath();
  ctx.fill();

  // Stylized "Crête & Foulée" typography
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 50px "Barlow Condensed", sans-serif';
  ctx.fillText('CRÊTE', 132, 266);
  ctx.fillStyle = '#ff6b00';
  ctx.font = '700 32px "Barlow Condensed", sans-serif';
  ctx.fillText('&', 132, 304);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 46px "Barlow Condensed", sans-serif';
  ctx.fillText('FOULÉE', 132, 346);

  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('TRAIL RUNNING', 132, 404);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCoastalSeaBumpTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);
  const rand = makeSeededRand(8821);
  for (let i = 0; i < 650; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const w = 18 + rand() * 64;
    const h = 2 + rand() * 5;
    const v = Math.round(105 + rand() * 68);
    ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    ctx.fillRect(x, y, w, h);
    if (x + w > 512) ctx.fillRect(x - 512, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(34, 34);
  return tex;
}

function createGradeSignTexture(
  label: string,
  kind: 'climb' | 'descent',
  severity: 'normal' | 'extreme' = 'normal',
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d')!;

  // Weathered alpine trail signpost plate
  ctx.fillStyle = severity === 'extreme' ? '#12161d' : '#182026';
  ctx.fillRect(0, 0, 256, 144);

  // Vivid color coding: red for steep climbs/walls (+15..+25%), blue/violet for steep descents (-12..-22%)
  const accent =
    kind === 'climb'
      ? severity === 'extreme'
        ? '#dc2626'
        : '#ea580c'
      : severity === 'extreme'
        ? '#7c3aed'
        : '#0284c7';
  const accentLight =
    kind === 'climb'
      ? severity === 'extreme'
        ? '#f87171'
        : '#fb923c'
      : severity === 'extreme'
        ? '#a78bfa'
        : '#38bdf8';
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, severity === 'extreme' ? 26 : 22);

  // Crisp inner border (vivid tint on extreme wall/descent warnings)
  ctx.strokeStyle = severity === 'extreme' ? accentLight : 'rgba(255,255,255,0.28)';
  ctx.lineWidth = severity === 'extreme' ? 5 : 4;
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

  // Grade text (+21% in vivid red tint, -18% in vivid violet/blue tint, normal in crisp white)
  ctx.fillStyle = severity === 'extreme' ? (kind === 'climb' ? '#fecaca' : '#ddd6fe') : '#ffffff';
  ctx.font = 'bold 58px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 166, 86);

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
  private finishSampleIdx = 0;
  private totalParticipants: number;
  private targetBaseProgressPerSec: number;

  private playerRunnerOpts!: Runner3DOptions;
  private playerRig: Runner3DRig;
  private bots: BotState[] = [];
  private obstacles: TrailObstacle[] = [];
  private glbManager: GLBRunnerManager;
  private unsubscribeGLB: (() => void) | null = null;
  private riverMeshes: THREE.Mesh[] = [];
  private seaBumpTexture: THREE.Texture | null = null;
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
  private hasWon = false;
  private finalRank = 1;
  private postFinishCoastedM = 0;
  private postFinishInitialSpeedKmh = 12;
  private postFinishTime = 0;
  private finishModalDispatched = false;
  private victoryOrbitAngle = 0;
  private winnerBotId: number | null = null;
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
  private downhillSlipCooldown = 0;
  private stumbleSlowTimer = 0;
  private bumpFlash = 0;
  private slippedFlash = 0;
  private descentRisk = 0;
  private isBraking = false;
  private isPowerHiking = false;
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
  private activeBoostKind: 'powder' | 'gel' | null = null;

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
  private baseFov = 56;
  private smoothedFovDelta = 0;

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
    // Apply visualSlopeScale = 1.35 ONLY on the 3D terrain mesh & path height (real D+/D- remain exact)
    const worldTrackLengthM = Math.max(200, (this.segments.length - 1) * SEGMENT_LEN);
    this.visualAltScale =
      (worldTrackLengthM / Math.max(500, this.elevationProfile.totalDistanceM)) * VISUAL_SLOPE_SCALE;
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

    // 2. Scene & Exponential Morning Mist Fog with bluish aerial perspective matched to biome Sky horizon
    this.scene = new THREE.Scene();
    const fogColor =
      this.race.biome === 'alpine'
        ? 0xc6dcf0
        : this.race.biome === 'coastal'
          ? 0xc2dff4
          : this.race.biome === 'forest'
            ? 0xcbd8da
            : 0xd9e0e4;
    this.scene.background = new THREE.Color(fogColor);
    this.scene.fog = new THREE.FogExp2(
      fogColor,
      this.race.biome === 'forest'
        ? 0.0052
        : this.race.biome === 'coastal'
          ? 0.0031
          : this.race.biome === 'alpine'
            ? 0.0034
            : 0.0042,
    );

    // 3. Camera (far plane large enough for the physical Sky dome & distant panoramas)
    const rect = this.container.getBoundingClientRect();
    const initW = Math.max(280, rect.width || window.innerWidth);
    const initH = Math.max(280, rect.height || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, initW / initH, 0.25, 1800);

    // 4. Physical Golden-Morning Sky (Sky addon) + PMREM environment generated from it
    this.buildGoldenMorningSky();

    // 5. Golden Morning Lighting Rig matched to physical sun direction
    const hemiSky =
      this.race.biome === 'alpine'
        ? 0xb6d6f6
        : this.race.biome === 'coastal'
          ? 0xb8defa
          : this.race.biome === 'forest'
            ? 0xd6e4d2
            : 0xf6e6ce;
    const hemiGround =
      this.race.biome === 'alpine'
        ? 0x626b75
        : this.race.biome === 'coastal'
          ? 0x8f8876
          : this.race.biome === 'forest'
            ? 0x3b4929
            : 0x5c683d;
    this.hemiLight = new THREE.HemisphereLight(hemiSky, hemiGround, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      this.race.biome === 'alpine'
        ? 0xffe8c8
        : this.race.biome === 'coastal'
          ? 0xfff1d2
          : 0xffd9a2,
      this.race.biome === 'coastal' ? 3.0 : 2.85,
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
    this.fillLight = new THREE.DirectionalLight(0x9bc0e8, 0.56);
    this.fillLight.position.set(-this.sunDir.x * 40, 26, -this.sunDir.z * 40);
    this.scene.add(this.fillLight);

    // 6. Build 1024px Biome-Adaptive Procedural PBR Textures & Full 3D World
    this.textures = createProceduralTextureSet(this.renderer, this.race.biome);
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
      this.finishSampleIdx,
    );
  }

  private buildPathSpline() {
    this.pathSamples = [];
    const n = this.segments.length;
    this.finishSampleIdx = Math.max(1, n - 1);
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

    // Extend path spline +420m (>= 400m) beyond the finish line with gentle natural valley curves
    // so the trail, hillsides, and vegetation stretch seamlessly to the horizon with zero cliff drop-off!
    const extraSegs = Math.ceil(POST_FINISH_EXTENSION_M / SEGMENT_LEN);
    const totalDistM = this.elevationProfile.totalDistanceM;
    const extDistM = this.elevationProfile.postFinishExtensionM;

    for (let e = 1; e <= extraSegs; e++) {
      const frac = e / extraSegs;
      const sample = sampleElevationAtDistance(this.elevationProfile, totalDistM + frac * extDistM);
      const nextY = (sample.altitudeM - this.elevationProfile.baseAltitudeM) * this.visualAltScale;
      const dy = nextY - y;
      y = nextY;

      yaw = yaw * 0.96 + Math.sin(e * 0.085) * 0.008;
      yaw = Math.max(-0.45, Math.min(0.45, yaw));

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
    const safeProg = Number.isFinite(prog) ? prog : 0;
    const maxIdx = Math.max(0, this.pathSamples.length - 1);
    const finishIdx = Math.max(1, this.finishSampleIdx);
    const f = Math.max(0, Math.min(maxIdx, Math.max(0, safeProg) * finishIdx));
    const i0 = Math.floor(f);
    const i1 = Math.min(maxIdx, i0 + 1);
    const t = f - i0;
    const a = this.pathSamples[i0] ?? this.pathSamples[0];
    const b = this.pathSamples[i1] ?? a;

    const extraSamples = Math.max(1, maxIdx - finishIdx);
    const sampleDistM =
      f <= finishIdx
        ? (f / finishIdx) * this.elevationProfile.totalDistanceM
        : this.elevationProfile.totalDistanceM +
          ((f - finishIdx) / extraSamples) * this.elevationProfile.postFinishExtensionM;
    const elev = sampleElevationAtDistance(this.elevationProfile, sampleDistM);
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
      segIdx: Math.min(this.segments.length - 1, i0),
    };
  }

  private buildGoldenMorningSky() {
    const sky = new Sky();
    sky.scale.setScalar(1000);
    sky.name = 'goldenMorningSky';

    const uniforms = sky.material.uniforms;
    let turbidity = 4.6;
    if (this.race.biome === 'alpine') {
      turbidity = 2.8;
      uniforms['rayleigh'].value = 1.68;
      uniforms['mieCoefficient'].value = 0.0038 * (turbidity / 2);
      uniforms['mieDirectionalG'].value = 0.8;
    } else if (this.race.biome === 'coastal') {
      turbidity = 2.6;
      uniforms['rayleigh'].value = 1.85;
      uniforms['mieCoefficient'].value = 0.0036 * (turbidity / 2);
      uniforms['mieDirectionalG'].value = 0.82;
    } else if (this.race.biome === 'forest') {
      turbidity = 4.8;
      uniforms['rayleigh'].value = 1.4;
      uniforms['mieCoefficient'].value = 0.0048 * (turbidity / 2);
      uniforms['mieDirectionalG'].value = 0.82;
    } else {
      turbidity = 4.0;
      uniforms['rayleigh'].value = 1.55;
      uniforms['mieCoefficient'].value = 0.0042 * (turbidity / 2);
      uniforms['mieDirectionalG'].value = 0.82;
    }
    uniforms['cloudCoverage'].value =
      this.race.biome === 'coastal' ? 0.18 : this.race.biome === 'alpine' ? 0.28 : 0.36;

    // Golden morning low sun elevation positioned forward-right so grazing light catches trail relief
    const elevationDeg =
      this.race.biome === 'coastal'
        ? 24
        : this.race.biome === 'alpine'
          ? 18
          : this.race.biome === 'forest'
            ? 15
            : 17;
    const azimuthDeg =
      this.race.biome === 'coastal'
        ? 132
        : this.race.biome === 'alpine'
          ? 148
          : this.race.biome === 'forest'
            ? 154
            : 142;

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
        : this.race.biome === 'coastal'
          ? 0x9b9586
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
    // Distant horizon mountain massif / hills / limestone cliffs strictly verified >= 125m outside the trail corridor
    const specs = generateHorizonMountains(
      this.pathSamples,
      this.race.biome,
      this.race.distanceKm,
      125,
    );

    const mountainGroup = new THREE.Group();

    // Helper: sculpted jagged alpine ridge / rolling wooded hill / terraced coastal cliff silhouette
    const makeSculptedMassifGeom = (
      radius: number,
      height: number,
      style: 'alpine_peak' | 'wooded_hill' | 'coastal_cliff',
      seed: number,
    ): THREE.BufferGeometry => {
      const radialSegs = style === 'alpine_peak' ? 14 : style === 'coastal_cliff' ? 12 : 14;
      const heightSegs = style === 'alpine_peak' ? 5 : 4;
      const g = new THREE.ConeGeometry(radius, height, radialSegs, heightSegs);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const hNorm = (vy + height * 0.5) / Math.max(1, height); // 0 base -> 1 summit
        const ang = Math.atan2(vz, vx);
        if (style === 'alpine_peak') {
          // Sharp glacial arêtes & twin-shoulder alpine ridges
          const ridgeFlute =
            1.0 +
            Math.sin(ang * 3 + seed) * 0.24 * (1 - hNorm * 0.55) +
            Math.cos(ang * 5 + seed * 1.9) * 0.14 * (1 - hNorm * 0.35);
          const shoulderY =
            Math.sin(ang * 2 + seed * 0.7) * height * 0.08 * Math.sin(hNorm * Math.PI);
          const pinch = 1.0 - hNorm * hNorm * 0.18;
          pos.setXYZ(v, vx * ridgeFlute * pinch, vy + shoulderY, vz * ridgeFlute * pinch);
        } else if (style === 'coastal_cliff') {
          // Flat-topped terraced white limestone Calanques headland
          const terrace =
            1.0 +
            Math.sin(ang * 2 + seed) * 0.28 +
            Math.cos(ang * 4 + seed * 1.4) * 0.12;
          const plateauY =
            hNorm > 0.74
              ? height * (0.24 + (hNorm - 0.74) * 0.22)
              : vy;
          const broadTop = hNorm > 0.6 ? 1.0 + (hNorm - 0.6) * 0.75 : 1.0;
          pos.setXYZ(v, vx * terrace * broadTop, plateauY, vz * terrace * broadTop);
        } else {
          // Soft misty wooded rolling hill dome
          const domeR = Math.pow(Math.max(0.05, 1 - hNorm * 0.72), 0.75) / Math.max(0.08, 1 - hNorm);
          const smoothScale = hNorm > 0.96 ? 1.0 : Math.min(1.55, domeR);
          const undulate = 1.0 + Math.sin(ang * 3 + seed) * 0.16 + Math.cos(ang * 2 - seed) * 0.11;
          pos.setXYZ(v, vx * smoothScale * undulate, vy, vz * smoothScale * undulate);
        }
      }
      g.computeVertexNormals();
      return g;
    };

    // Bluish atmospheric perspective materials separated by depthBand ('mid' vs 'far') and ridgeStyle
    const alpineMidMat = new THREE.MeshStandardMaterial({
      color: 0x5d728a,
      roughness: 0.93,
      metalness: 0.02,
      flatShading: true,
    });
    const alpineFarMat = new THREE.MeshStandardMaterial({
      color: 0x7b98b8,
      roughness: 0.95,
      metalness: 0.01,
      flatShading: true,
    });
    const hillMidMat = new THREE.MeshStandardMaterial({
      color: this.race.biome === 'forest' ? 0x456658 : 0x547560,
      roughness: 0.96,
      metalness: 0.0,
      flatShading: true,
    });
    const hillFarMat = new THREE.MeshStandardMaterial({
      color: 0x7596a8,
      roughness: 0.96,
      metalness: 0.0,
      flatShading: true,
    });
    const cliffMidMat = new THREE.MeshStandardMaterial({
      color: 0xd6cfc0,
      roughness: 0.92,
      metalness: 0.01,
      flatShading: true,
    });
    const cliffFarMat = new THREE.MeshStandardMaterial({
      color: 0xa9bed0,
      roughness: 0.94,
      metalness: 0.01,
      flatShading: true,
    });
    const snowCapMidMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8fc,
      roughness: 0.72,
      metalness: 0.03,
      flatShading: true,
    });
    const snowCapFarMat = new THREE.MeshStandardMaterial({
      color: 0xdcebf8,
      roughness: 0.76,
      metalness: 0.02,
      flatShading: true,
    });
    this.disposables.push(
      alpineMidMat,
      alpineFarMat,
      hillMidMat,
      hillFarMat,
      cliffMidMat,
      cliffFarMat,
      snowCapMidMat,
      snowCapFarMat,
    );

    for (let idx = 0; idx < specs.length; idx++) {
      const m = specs[idx];
      const seed = idx * 1.73 + m.rotationY;
      const baseGeom = makeSculptedMassifGeom(m.radius, m.height, m.ridgeStyle, seed);
      const mat =
        m.ridgeStyle === 'coastal_cliff'
          ? m.depthBand === 'far'
            ? cliffFarMat
            : cliffMidMat
          : m.ridgeStyle === 'wooded_hill'
            ? m.depthBand === 'far'
              ? hillFarMat
              : hillMidMat
            : m.depthBand === 'far'
              ? alpineFarMat
              : alpineMidMat;

      const peakMesh = new THREE.Mesh(baseGeom, mat);
      peakMesh.position.set(m.x, m.y, m.z);
      peakMesh.rotation.y = m.rotationY;
      mountainGroup.add(peakMesh);
      this.disposables.push(baseGeom);

      if (m.hasSnowCap) {
        const capH = m.height * 0.44;
        const capR = m.radius * 0.47;
        const capGeom = makeSculptedMassifGeom(capR, capH, 'alpine_peak', seed);
        const capMesh = new THREE.Mesh(capGeom, m.depthBand === 'far' ? snowCapFarMat : snowCapMidMat);
        capMesh.position.set(m.x, m.y + m.height * 0.285, m.z);
        capMesh.rotation.y = m.rotationY;
        mountainGroup.add(capMesh);
        this.disposables.push(capGeom);
      }
    }

    // Shimmering Mediterranean Sea vista along the left cliffside & horizon for coastal Calanques courses!
    if (this.race.biome === 'coastal' && this.pathSamples.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let minY = Infinity;
      for (let i = 0; i < this.pathSamples.length; i++) {
        const pt = this.pathSamples[i];
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.z < minZ) minZ = pt.z;
        if (pt.z > maxZ) maxZ = pt.z;
        if (pt.y < minY) minY = pt.y;
      }
      const cx = (minX + maxX) * 0.5 - 520;
      const cz = (minZ + maxZ) * 0.5 - 240;
      const seaY = minY - 22;
      const seaBump = createCoastalSeaBumpTexture();
      this.seaBumpTexture = seaBump;
      const seaGeom = new THREE.PlaneGeometry(2800, 3600, 1, 1);
      const seaMat = new THREE.MeshStandardMaterial({
        color: 0x16689c,
        emissive: 0x082a45,
        emissiveIntensity: 0.24,
        roughness: 0.22,
        metalness: 0.14,
        bumpMap: seaBump,
        bumpScale: 0.35,
        envMapIntensity: 1.15,
      });
      const seaMesh = new THREE.Mesh(seaGeom, seaMat);
      seaMesh.rotation.x = -Math.PI / 2;
      seaMesh.position.set(cx, seaY, cz);
      mountainGroup.add(seaMesh);
      this.disposables.push(seaBump, seaGeom, seaMat);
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
      const isRiver = segIdx <= this.finishSampleIdx && Boolean(this.segments[segIdx]?.hasRiver);
      return computeValleyBankOffset(
        side,
        segIdx,
        sideOffsets[colIdx],
        this.race.biome,
        isRiver,
      );
    };

    const rowStride = sideOffsets.length * 2;
    const minAlt = Math.min(...this.segments.map((s) => s.altitudeM));
    const maxAlt = Math.max(...this.segments.map((s) => s.altitudeM));
    const altRange = Math.max(1, maxAlt - minAlt);
    const lastSeg = this.segments[this.segments.length - 1];

    for (let i = 0; i < n; i++) {
      const p = this.pathSamples[i];
      const seg = i < this.segments.length ? this.segments[i] : lastSeg;
      const altM =
        i < this.segments.length
          ? seg.altitudeM
          : this.elevationProfile.baseAltitudeM + p.y / Math.max(1e-5, this.visualAltScale);
      const altFrac = THREE.MathUtils.clamp((altM - minAlt) / altRange, 0, 1);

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

        // Alternating red & white balisage curb bands ONLY on village asphalt road starts (natural trails keep organic grass/earth verges)
        if (this.race.biome === 'village' && i < this.finishSampleIdx + 4) {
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
      this.race.biome === 'forest'
        ? 0x527437
        : this.race.biome === 'coastal'
          ? 0x828858
          : this.race.biome === 'alpine'
            ? 0x5d7643
            : 0x6f9446,
    );
    const grassDeep = new THREE.Color(
      this.race.biome === 'forest'
        ? 0x3b5829
        : this.race.biome === 'coastal'
          ? 0x68724b
          : this.race.biome === 'alpine'
            ? 0x4f6440
            : 0x527235,
    );
    const screeColor = new THREE.Color(this.race.biome === 'coastal' ? 0xcabca0 : 0x746d5b);
    const rockGrey = new THREE.Color(this.race.biome === 'coastal' ? 0xdcd6c8 : 0x74797e);
    const rockDark = new THREE.Color(this.race.biome === 'coastal' ? 0xb5ae9e : 0x565b61);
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
      this.race.biome === 'alpine'
        ? 0xcad8c2
        : this.race.biome === 'coastal'
          ? 0x9b9976
          : this.race.biome === 'forest'
            ? 0x456333
            : 0x628640;
    const vMat = new THREE.MeshStandardMaterial({
      color: vCol,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
      map: valleyMat.map,
      bumpMap: valleyMat.bumpMap,
      bumpScale: 0.24,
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
    const raceN = this.segments.length;
    const totalSamples = this.pathSamples.length;
    const lastSeg = this.segments[raceN - 1];

    // Collect transform matrices for InstancedMesh (trees, shrubs, wildflowers, rocks, pebbles, grass, ferns, fences, beach flags, stakes, snowbanks, mud)
    const treeMatrices: THREE.Matrix4[] = [];
    const treeColors: THREE.Color[] = [];
    const shrubMatrices: THREE.Matrix4[] = [];
    const shrubColors: THREE.Color[] = [];
    const flowerMatrices: THREE.Matrix4[] = [];
    const flowerColors: THREE.Color[] = [];
    const rockMatrices: THREE.Matrix4[] = [];
    const rockColors: THREE.Color[] = [];
    const pebbleMatrices: THREE.Matrix4[] = [];
    const pebbleColors: THREE.Color[] = [];
    const grassMatrices: THREE.Matrix4[] = [];
    const grassColors: THREE.Color[] = [];
    const fernMatrices: THREE.Matrix4[] = [];
    const fernColors: THREE.Color[] = [];
    const fencePostMatrices: THREE.Matrix4[] = [];
    const fenceRailMatrices: THREE.Matrix4[] = [];
    const flagMatrices: THREE.Matrix4[] = [];
    const snowDriftMatrices: THREE.Matrix4[] = [];
    const stakeMatrices: THREE.Matrix4[] = [];
    const mudMatrices: THREE.Matrix4[] = [];

    const propGroup = new THREE.Group();
    this.riverMeshes = [];

    // Precompute arch indices so split-rail fences and beach flags frame every KM arch, start, and finish chute
    const archIndices = new Set<number>([0, this.finishSampleIdx]);
    for (let i = 1; i < Math.min(raceN, this.finishSampleIdx - 4); i++) {
      if (this.segments[i]?.hasCheckpoint) archIndices.add(i);
    }
    const isNearArch = (idx: number, radius = 3): boolean => {
      for (const ai of archIndices) {
        if (Math.abs(idx - ai) <= radius) return true;
      }
      return false;
    };

    for (let i = 0; i < totalSamples; i++) {
      const isPostFinish = i > this.finishSampleIdx;
      const seg = i < raceN ? this.segments[i] : lastSeg;
      const p = this.pathSamples[i];
      const hasRiver = !isPostFinish && seg.hasRiver;

      // 1. River crossing + wooden footbridge!
      if (hasRiver && (i === 0 || !this.segments[i - 1].hasRiver)) {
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
      if (!isPostFinish && seg.hasMud && i % 2 === 0) {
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

      // 3. Rustic Wooden Split-Rail Fences framing the start, KM arches & finish chute (matching alpine trail dressing!)
      const fencedHere = i <= this.finishSampleIdx + 4 && !hasRiver && isNearArch(i, 3);
      if (fencedHere && i < totalSamples - 1) {
        const pNext = this.pathSamples[i + 1];
        for (const side of [-1, 1] as const) {
          const off = side * (TOTAL_TRACK_HALF_W + 0.56);
          const x0 = p.x + p.rx * off;
          const z0 = p.z + p.rz * off;
          const y0 = this.getTerrainHeight(x0, z0);
          const x1 = pNext.x + pNext.rx * off;
          const z1 = pNext.z + pNext.rz * off;
          const y1 = this.getTerrainHeight(x1, z1);

          // 2 rustic wooden fence posts per segment
          for (const fFrac of [0, 0.5]) {
            const pxF = x0 + (x1 - x0) * fFrac;
            const pzF = z0 + (z1 - z0) * fFrac;
            const pyF = this.getTerrainHeight(pxF, pzF);
            _dummy.position.set(pxF, pyF + 0.56, pzF);
            _dummy.rotation.set(0, -p.yaw + (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.05);
            _dummy.scale.set(1, 0.94 + rand() * 0.14, 1);
            _dummy.updateMatrix();
            fencePostMatrices.push(_dummy.matrix.clone());
          }

          // Dual horizontal split wooden rails spanning between p and pNext
          const dx = x1 - x0;
          const dy = y1 - y0;
          const dz = z1 - z0;
          const spanLen = Math.hypot(dx, dy, dz);
          const midX = (x0 + x1) * 0.5;
          const midY = (y0 + y1) * 0.5;
          const midZ = (z0 + z1) * 0.5;
          const yawRail = Math.atan2(dx, dz);
          const pitchRail = -Math.atan2(dy, Math.hypot(dx, dz));
          for (const railH of [0.46, 0.88]) {
            _dummy.position.set(midX, midY + railH, midZ);
            _dummy.rotation.set(pitchRail, yawRail, 0, 'YXZ');
            _dummy.scale.set(1, 1, Math.max(0.5, spanLen * 1.03));
            _dummy.updateMatrix();
            fenceRailMatrices.push(_dummy.matrix.clone());
          }
        }
      } else if (i <= this.finishSampleIdx + 4 && i % 2 === 0 && !hasRiver) {
        // Red/White Trail Balisage Stakes along unfenced open trail segments
        for (const side of [-1, 1] as const) {
          const off = side * (TOTAL_TRACK_HALF_W + 0.34);
          const sx = p.x + p.rx * off;
          const sz = p.z + p.rz * off;
          _dummy.position.set(sx, this.getTerrainHeight(sx, sz) + 0.55, sz);
          _dummy.rotation.set(0, -p.yaw, 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          stakeMatrices.push(_dummy.matrix.clone());
        }
      }

      // 3b. Curved "Crête & Foulée" Trail Beach Flags (Oriflammes) flanking start, arches, finish & scenic intervals
      if (
        !hasRiver &&
        i <= this.finishSampleIdx + 3 &&
        (i === 2 ||
          i === 4 ||
          isNearArch(i, 1) ||
          (i > 6 && i < this.finishSampleIdx - 4 && i % 16 === 0))
      ) {
        const sidesToFlag: readonly (-1 | 1)[] =
          i === 2 || i === this.finishSampleIdx || archIndices.has(i) ? [-1, 1] : [i % 32 === 0 ? -1 : 1];
        for (const side of sidesToFlag) {
          const off = side < 0 ? -(TOTAL_TRACK_HALF_W + 1.56) : TOTAL_TRACK_HALF_W + 1.02;
          const fx = p.x + p.rx * off;
          const fz = p.z + p.rz * off;
          const fy = this.getTerrainHeight(fx, fz);
          _dummy.position.set(fx, fy - 0.04, fz);
          // Keep front textured face toward approaching runners on BOTH sides so Crête & Foulée reads crisply left-to-right
          _dummy.rotation.set(0, -p.yaw + (side < 0 ? 0.30 : -0.30), 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          flagMatrices.push(_dummy.matrix.clone());
        }
      }

      // 4. Dense Multi-Strata Vegetation: Wild Grass, Alpine/Garrigue Blooms, Ferns, Leafy Shrubs, Eroded Boulders & Biome Trees
      //    Continues seamlessly +420m past the finish line so the horizon stays lush and natural!
      const treeDensity =
        this.race.biome === 'forest'
          ? 6
          : this.race.biome === 'coastal'
            ? 2
            : this.race.biome === 'village'
              ? 3
              : 3;
      if (!hasRiver) {
        for (const side of [-1, 1] as const) {
          // On coastal Calanques courses, keep left sea-facing cliff lower & open to preserve the Mediterranean panorama!
          const isCoastalSeaSide = this.race.biome === 'coastal' && side === -1;

          // Stratum A: Dense multi-blade wild grass tufts along trail shoulders
          if (this.race.biome !== 'alpine' || !seg.hasSnowPatch) {
            const gCount = this.race.biome === 'alpine' ? 4 : this.race.biome === 'coastal' ? 3 : 5;
            for (let g = 0; g < gCount; g++) {
              const dEdge = 0.25 + rand() * (isCoastalSeaSide ? 4.4 : 6.8);
              const dist = TOTAL_TRACK_HALF_W + dEdge;
              const off = side * dist;
              const gx = p.x + p.rx * off;
              const gz = p.z + p.rz * off;
              _dummy.position.set(gx, this.getTerrainHeight(gx, gz) - 0.04, gz);
              _dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
              const gs = 0.65 + rand() * 0.85;
              _dummy.scale.set(gs, gs * (0.85 + rand() * 0.68), gs);
              _dummy.updateMatrix();
              grassMatrices.push(_dummy.matrix.clone());
              if (this.race.biome === 'coastal') {
                // Sun-baked Mediterranean dry ochre/olive grass
                grassColors.push(
                  new THREE.Color().setHSL(0.18 + (rand() - 0.5) * 0.05, 0.34 + rand() * 0.14, 0.34 + rand() * 0.14),
                );
              } else {
                grassColors.push(
                  new THREE.Color().setHSL(0.24 + (rand() - 0.5) * 0.055, 0.48 + rand() * 0.16, 0.30 + rand() * 0.13),
                );
              }
            }
          }

          // Stratum B: Wildflowers / Alpine Buttercups & Coastal Lavender/Cistus Blooms along grassy edges
          if (!seg.hasSnowPatch && rand() < (this.race.biome === 'forest' ? 0.55 : 0.82)) {
            const flCount = this.race.biome === 'alpine' || this.race.biome === 'village' ? 3 : 2;
            for (let fl = 0; fl < flCount; fl++) {
              const dEdge = 0.38 + rand() * 5.2;
              const off = side * (TOTAL_TRACK_HALF_W + dEdge);
              const fx = p.x + p.rx * off;
              const fz = p.z + p.rz * off;
              _dummy.position.set(fx, this.getTerrainHeight(fx, fz) - 0.02, fz);
              _dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.16);
              const fls = 0.72 + rand() * 0.65;
              _dummy.scale.set(fls, fls * (0.85 + rand() * 0.5), fls);
              _dummy.updateMatrix();
              flowerMatrices.push(_dummy.matrix.clone());
              if (this.race.biome === 'coastal') {
                // Wild rosemary violet / white cistus / pale sun yellow
                const rCol = rand();
                flowerColors.push(
                  rCol < 0.48
                    ? new THREE.Color(0x9b7ed9)
                    : rCol < 0.8
                      ? new THREE.Color(0xf8f6ee)
                      : new THREE.Color(0xf4cf58),
                );
              } else {
                // Sunlit alpine golden buttercups, white daisies & gentian accents
                const rCol = rand();
                flowerColors.push(
                  rCol < 0.64
                    ? new THREE.Color(0xf7d046)
                    : rCol < 0.88
                      ? new THREE.Color(0xfaf8f0)
                      : new THREE.Color(0x6fa6e8),
                );
              }
            }
          }

          // Stratum C: Radiating woodland ferns clustered along forest, village & lower alpine banks
          if (this.race.biome !== 'coastal' && (this.race.biome !== 'alpine' || (!seg.hasSnowPatch && rand() < 0.45))) {
            const fCount = this.race.biome === 'forest' ? 4 : this.race.biome === 'village' ? 2 : 1;
            for (let f = 0; f < fCount; f++) {
              const dEdge = 0.85 + rand() * 9.0;
              const dist = TOTAL_TRACK_HALF_W + dEdge;
              const off = side * dist;
              const fx = p.x + p.rx * off;
              const fz = p.z + p.rz * off;
              _dummy.position.set(fx, this.getTerrainHeight(fx, fz) - 0.03, fz);
              _dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
              const fs = 0.78 + rand() * 0.76;
              _dummy.scale.set(fs, fs * (0.8 + rand() * 0.45), fs);
              _dummy.updateMatrix();
              fernMatrices.push(_dummy.matrix.clone());
              fernColors.push(
                new THREE.Color().setHSL(0.28 + (rand() - 0.5) * 0.045, 0.48 + rand() * 0.14, 0.27 + rand() * 0.12),
              );
            }
          }

          // Stratum D: Leafy Low Shrubs & Mediterranean Garrigue Bushes (thyme, kermes oak, alpine bilberry, undergrowth)
          if (!seg.hasSnowPatch) {
            const shCount =
              this.race.biome === 'coastal'
                ? isCoastalSeaSide
                  ? 2
                  : 4
                : this.race.biome === 'forest'
                  ? 3
                  : 2;
            for (let sh = 0; sh < shCount; sh++) {
              const dEdge = 1.4 + rand() * (isCoastalSeaSide ? 8.5 : 15.0);
              const off = side * (TOTAL_TRACK_HALF_W + dEdge);
              const sx = p.x + p.rx * off;
              const sz = p.z + p.rz * off;
              _dummy.position.set(sx, this.getTerrainHeight(sx, sz) - 0.08, sz);
              _dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
              const shs = 0.65 + rand() * 0.85;
              _dummy.scale.set(shs * (1.05 + rand() * 0.35), shs * (0.72 + rand() * 0.42), shs);
              _dummy.updateMatrix();
              shrubMatrices.push(_dummy.matrix.clone());
              if (this.race.biome === 'coastal') {
                // Silvery-sage garrigue olive & rosemary greens
                shrubColors.push(
                  new THREE.Color().setHSL(0.24 + (rand() - 0.5) * 0.06, 0.26 + rand() * 0.14, 0.27 + rand() * 0.12),
                );
              } else {
                shrubColors.push(
                  new THREE.Color().setHSL(0.28 + (rand() - 0.5) * 0.05, 0.42 + rand() * 0.14, 0.22 + rand() * 0.10),
                );
              }
            }
          }

          // Stratum E: Trail-edge pebbles / gravel stones (catching grazing sunlight)
          const pCount = this.race.biome === 'alpine' || this.race.biome === 'coastal' ? 5 : 4;
          for (let pb = 0; pb < pCount; pb++) {
            const onEdge = rand() < 0.48;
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
            const pv = this.race.biome === 'coastal' ? 0.86 + rand() * 0.18 : 0.68 + rand() * 0.28;
            pebbleColors.push(new THREE.Color(pv * 1.02, pv * 0.99, pv * 0.94));
          }

          // Stratum F: Detailed Biome Trees (Mediterranean Umbrella Pines on coastal, 6-tier Alpine Spruces elsewhere)
          const effectiveTreeDensity = isCoastalSeaSide ? (i % 3 === 0 ? 1 : 0) : treeDensity;
          for (let t = 0; t < effectiveTreeDensity; t++) {
            if (this.race.biome === 'alpine' && seg.hasSnowPatch && rand() < 0.76) continue;
            const dEdge = (isCoastalSeaSide ? 5.5 : 3.2) + rand() * (isCoastalSeaSide ? 14 : 32);
            const dist = TOTAL_TRACK_HALF_W + dEdge;
            const off = side * dist;
            const txW = p.x + p.rx * off;
            const tzW = p.z + p.rz * off;
            _dummy.position.set(txW, this.getTerrainHeight(txW, tzW) - 0.35, tzW);
            _dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
            const ts = 0.82 + rand() * 0.98;
            _dummy.scale.set(ts, ts * (0.92 + rand() * 0.48), ts);
            _dummy.updateMatrix();
            treeMatrices.push(_dummy.matrix.clone());
            const tint = 0.74 + rand() * 0.36;
            if (this.race.biome === 'coastal') {
              treeColors.push(new THREE.Color(tint * 0.78, tint * 0.96, tint * 0.66));
            } else {
              treeColors.push(new THREE.Color(tint * 0.74, tint, tint * 0.76));
            }
          }

          // Stratum G: Weathered Angular Eroded Boulders
          const rockChance =
            this.race.biome === 'alpine' ? 0.88 : this.race.biome === 'coastal' ? 0.84 : 0.46;
          if (rand() < rockChance) {
            const dEdge = 1.45 + rand() * 16;
            const dist = TOTAL_TRACK_HALF_W + dEdge;
            const off = side * dist;
            const rxW = p.x + p.rx * off;
            const rzW = p.z + p.rz * off;
            _dummy.position.set(rxW, this.getTerrainHeight(rxW, rzW) - 0.16, rzW);
            _dummy.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
            const rs = 0.62 + rand() * 1.55;
            _dummy.scale.set(rs * 1.28, rs * 0.78, rs);
            _dummy.updateMatrix();
            rockMatrices.push(_dummy.matrix.clone());
            if (this.race.biome === 'coastal') {
              // Bright weathered white-cream Calanques limestone outcrops
              const ls = 0.92 + rand() * 0.16;
              rockColors.push(new THREE.Color(ls * 1.04, ls * 1.0, ls * 0.92));
            } else {
              const shade = 0.68 + rand() * 0.28;
              rockColors.push(new THREE.Color(shade, shade * 0.99, shade * 0.95));
            }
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
      if (
        !isPostFinish &&
        (seg.propLeft === 'chalet' || seg.propRight === 'chalet') &&
        i % 4 === 0 &&
        !hasRiver
      ) {
        const side: -1 | 1 = seg.propLeft === 'chalet' ? -1 : 1;
        const off = side * (TOTAL_TRACK_HALF_W + 8.5 + rand() * 4);
        const cxW = p.x + p.rx * off;
        const czW = p.z + p.rz * off;
        const chalet = this.buildChaletMesh();
        chalet.position.set(cxW, this.getTerrainHeight(cxW, czW) - 0.15, czW);
        chalet.rotation.y = -p.yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        propGroup.add(chalet);
      }

      // 6. Cheering 3D Spectators near start, checkpoints, village & finish chute
      if (
        ((!isPostFinish && (seg.propLeft === 'spectator' || seg.propRight === 'spectator') && i % 6 === 0) ||
          (i >= this.finishSampleIdx - 2 && i <= this.finishSampleIdx + 3)) &&
        !hasRiver
      ) {
        const side: -1 | 1 =
          i >= this.finishSampleIdx - 2 ? (i % 2 === 0 ? -1 : 1) : seg.propLeft === 'spectator' ? -1 : 1;
        const off = side * (TOTAL_TRACK_HALF_W + 1.55);
        const spX = p.x + p.rx * off;
        const spZ = p.z + p.rz * off;
        const spec = this.buildSpectatorMesh(side, i);
        spec.position.set(spX, this.getTerrainHeight(spX, spZ), spZ);
        spec.rotation.y = -p.yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        propGroup.add(spec);
      }

      // 7. Massive Timber Milestone / Finish Arches (ARRIVÉE arch aligned right at finishSampleIdx)
      if (i === this.finishSampleIdx) {
        const arch = this.buildArchMesh('ARRIVÉE', '#ff6b00', true);
        arch.position.set(p.x, this.getTerrainHeight(p.x, p.z), p.z);
        arch.rotation.y = -p.yaw;
        propGroup.add(arch);
      } else if (!isPostFinish && seg.hasCheckpoint && i < this.finishSampleIdx - 4) {
        const km = Math.max(1, Math.round((i / raceN) * this.race.distanceKm));
        const arch = this.buildArchMesh(`KM ${km}`, '#38bdf8', false);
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
      const off = side * (TOTAL_TRACK_HALF_W + 0.92);
      const sx = sp.x + sp.rx * off;
      const sz = sp.z + sp.rz * off;
      const sy = this.getTerrainHeight(sx, sz);
      const sign = this.buildGradeSignpostMesh(m.label, m.kind, m.severity ?? 'normal');
      sign.position.set(sx, sy, sz);
      // Angle plaque subtly toward the approaching runner
      sign.rotation.y = -sp.yaw - side * 0.22;
      propGroup.add(sign);
    }

    this.scene.add(propGroup);

    // Helper: create a scalloped, drooping irregular alpine spruce bough tier geometry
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
          const scallop = 1.0 + Math.sin(ang * (segs * 0.5) + seed) * 0.24 + Math.cos(ang * 3 + seed * 1.7) * 0.09;
          const droop = vy < 0 ? Math.sin(ang * (segs * 0.5) + seed) * 0.24 : 0;
          pos.setXYZ(v, vx * scallop, vy - droop, vz * scallop);
        }
      }
      g.translate(0, yCenter, 0);
      g.computeVertexNormals();
      return g;
    };

    // Helper: weathered angular eroded boulder geometry (subdivided dodecahedron with faceted plane cuts)
    const makeErodedBoulderGeom = (radius: number): THREE.BufferGeometry => {
      const g = new THREE.DodecahedronGeometry(radius, 1);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        let vx = pos.getX(v);
        let vy = pos.getY(v);
        let vz = pos.getZ(v);
        const facet =
          1.0 +
          Math.sin(vx * 3.1 + vz * 2.4) * 0.14 +
          Math.cos(vy * 3.7 - vx * 2.1) * 0.12;
        vx *= facet;
        vy *= facet * 0.92;
        vz *= facet;
        // Flatten underside slightly so boulders seat naturally into trail embankments
        if (vy < -radius * 0.45) vy = -radius * 0.45 + (vy + radius * 0.45) * 0.35;
        pos.setXYZ(v, vx, vy, vz);
      }
      g.computeVertexNormals();
      return g;
    };

    // Emit InstancedMeshes with computeBoundingSphere()
    if (treeMatrices.length > 0) {
      if (this.race.biome === 'coastal') {
        // Mediterranean Umbrella Pines (Pins Parasols): slightly curved reddish-bark trunk + domed multi-lobed parasol crown
        const trunkG = new THREE.CylinderGeometry(0.18, 0.32, 5.1, 8, 4);
        const tPos = trunkG.getAttribute('position') as THREE.BufferAttribute;
        for (let v = 0; v < tPos.count; v++) {
          const vy = tPos.getY(v) + 2.55; // 0..5.1
          const lean = Math.sin((vy / 5.1) * Math.PI * 0.85) * 0.36;
          tPos.setXYZ(v, tPos.getX(v) + lean, vy, tPos.getZ(v) + lean * 0.35);
        }
        trunkG.computeVertexNormals();

        const makeParasolCrown = (rx: number, ry: number, rz: number, cx: number, cy: number, cz: number, seed: number) => {
          const g = new THREE.IcosahedronGeometry(1.0, 1);
          const pos = g.getAttribute('position') as THREE.BufferAttribute;
          for (let v = 0; v < pos.count; v++) {
            const vx = pos.getX(v);
            const vy = pos.getY(v);
            const vz = pos.getZ(v);
            const ang = Math.atan2(vz, vx);
            const puff = 1.0 + Math.sin(ang * 4 + seed) * 0.14;
            const flatBase = vy < 0 ? vy * 0.42 : vy;
            pos.setXYZ(v, vx * rx * puff + cx, flatBase * ry + cy, vz * rz * puff + cz);
          }
          g.computeVertexNormals();
          return g;
        };

        const crownMainG = makeParasolCrown(3.1, 1.35, 2.95, 0.28, 5.45, 0.1, 0.4);
        const crownSideAG = makeParasolCrown(2.15, 1.05, 2.0, -1.55, 4.95, 0.95, 1.7);
        const crownSideBG = makeParasolCrown(2.05, 1.0, 2.15, 1.75, 5.05, -0.85, 3.1);

        const pineMat = new THREE.MeshStandardMaterial({
          color: 0x2c5630,
          roughness: 0.93,
          metalness: 0.0,
          envMapIntensity: 0.18,
          flatShading: true,
        });
        applyGPUWindToMaterial(pineMat, this.windUniforms, TREE_FOLIAGE_WIND_CONFIG);
        this.disposables.push(trunkG, crownMainG, crownSideAG, crownSideBG, pineMat);

        const trunkIM = new THREE.InstancedMesh(trunkG, this.textures.barkMaterial, treeMatrices.length);
        const c1IM = new THREE.InstancedMesh(crownMainG, pineMat, treeMatrices.length);
        const c2IM = new THREE.InstancedMesh(crownSideAG, pineMat, treeMatrices.length);
        const c3IM = new THREE.InstancedMesh(crownSideBG, pineMat, treeMatrices.length);
        for (let k = 0; k < treeMatrices.length; k++) {
          trunkIM.setMatrixAt(k, treeMatrices[k]);
          c1IM.setMatrixAt(k, treeMatrices[k]);
          c2IM.setMatrixAt(k, treeMatrices[k]);
          c3IM.setMatrixAt(k, treeMatrices[k]);
          c1IM.setColorAt(k, treeColors[k]);
          c2IM.setColorAt(k, treeColors[k]);
          c3IM.setColorAt(k, treeColors[k]);
        }
        trunkIM.computeBoundingSphere();
        c1IM.computeBoundingSphere();
        c2IM.computeBoundingSphere();
        c3IM.computeBoundingSphere();
        c1IM.castShadow = !this.isSoftwareGl;
        c1IM.receiveShadow = true;
        this.scene.add(trunkIM, c1IM, c2IM, c3IM);
      } else {
        // Detailed 6-tier sculpted alpine spruce pine: textured bark trunk + 6 scalloped conifer tiers
        const trunkG = new THREE.CylinderGeometry(0.15, 0.36, 3.0, 7);
        trunkG.translate(0, 1.5, 0);
        const f1G = makeSpruceTierGeom(2.68, 2.75, 2.6, 11, 0.2);
        const f2G = makeSpruceTierGeom(2.26, 2.6, 3.85, 10, 1.1);
        const f3G = makeSpruceTierGeom(1.84, 2.45, 5.05, 10, 2.3);
        const f4G = makeSpruceTierGeom(1.42, 2.25, 6.2, 9, 3.5);
        const f5G = makeSpruceTierGeom(1.02, 2.0, 7.35, 8, 4.7);
        const f6G = makeSpruceTierGeom(0.62, 1.75, 8.35, 7, 5.9);

        const foliageMat = new THREE.MeshStandardMaterial({
          color: this.race.biome === 'alpine' ? 0x264d32 : 0x1e4326,
          bumpMap: this.textures.valleyMaterial.bumpMap,
          bumpScale: 0.24,
          roughness: 0.92,
          metalness: 0.0,
          envMapIntensity: 0.16,
        });
        applyGPUWindToMaterial(foliageMat, this.windUniforms, TREE_FOLIAGE_WIND_CONFIG);
        this.disposables.push(trunkG, f1G, f2G, f3G, f4G, f5G, f6G, foliageMat);

        const trunkIM = new THREE.InstancedMesh(trunkG, this.textures.barkMaterial, treeMatrices.length);
        const f1IM = new THREE.InstancedMesh(f1G, foliageMat, treeMatrices.length);
        const f2IM = new THREE.InstancedMesh(f2G, foliageMat, treeMatrices.length);
        const f3IM = new THREE.InstancedMesh(f3G, foliageMat, treeMatrices.length);
        const f4IM = new THREE.InstancedMesh(f4G, foliageMat, treeMatrices.length);
        const f5IM = new THREE.InstancedMesh(f5G, foliageMat, treeMatrices.length);
        const f6IM = new THREE.InstancedMesh(f6G, foliageMat, treeMatrices.length);
        for (let k = 0; k < treeMatrices.length; k++) {
          trunkIM.setMatrixAt(k, treeMatrices[k]);
          f1IM.setMatrixAt(k, treeMatrices[k]);
          f2IM.setMatrixAt(k, treeMatrices[k]);
          f3IM.setMatrixAt(k, treeMatrices[k]);
          f4IM.setMatrixAt(k, treeMatrices[k]);
          f5IM.setMatrixAt(k, treeMatrices[k]);
          f6IM.setMatrixAt(k, treeMatrices[k]);
          f1IM.setColorAt(k, treeColors[k]);
          f2IM.setColorAt(k, treeColors[k]);
          f3IM.setColorAt(k, treeColors[k]);
          f4IM.setColorAt(k, treeColors[k]);
          f5IM.setColorAt(k, treeColors[k]);
          f6IM.setColorAt(k, treeColors[k]);
        }
        trunkIM.computeBoundingSphere();
        f1IM.computeBoundingSphere();
        f2IM.computeBoundingSphere();
        f3IM.computeBoundingSphere();
        f4IM.computeBoundingSphere();
        f5IM.computeBoundingSphere();
        f6IM.computeBoundingSphere();
        f1IM.castShadow = !this.isSoftwareGl;
        f2IM.castShadow = !this.isSoftwareGl;
        f1IM.receiveShadow = true;
        f2IM.receiveShadow = true;
        this.scene.add(trunkIM, f1IM, f2IM, f3IM, f4IM, f5IM, f6IM);
      }
    }

    if (shrubMatrices.length > 0) {
      // Smooth multi-lobe organic leafy shrub / garrigue bush cluster (single InstancedMesh draw call)
      const baseShrub = new THREE.IcosahedronGeometry(0.66, 2);
      const sPos = baseShrub.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < sPos.count; v++) {
        const vx = sPos.getX(v);
        const vy = sPos.getY(v);
        const vz = sPos.getZ(v);
        const ang = Math.atan2(vz, vx);
        const lump =
          1.0 +
          Math.sin(ang * 3 + vy * 3.8) * 0.20 +
          Math.cos(ang * 5 - vy * 2.4) * 0.11 +
          Math.sin(vx * 5.2 + vz * 4.7) * 0.07;
        const yClamped = Math.max(0.0, (vy + 0.66) * 0.86);
        sPos.setXYZ(v, vx * lump * 1.14, yClamped, vz * lump * 1.14);
      }
      baseShrub.computeVertexNormals();
      const shrubMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        bumpMap: this.textures.valleyMaterial.bumpMap,
        bumpScale: 0.18,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.14,
      });
      applyGPUWindToMaterial(shrubMat, this.windUniforms, SHRUB_WIND_CONFIG);
      this.disposables.push(baseShrub, shrubMat);
      const shrubIM = new THREE.InstancedMesh(baseShrub, shrubMat, shrubMatrices.length);
      for (let k = 0; k < shrubMatrices.length; k++) {
        shrubIM.setMatrixAt(k, shrubMatrices[k]);
        shrubIM.setColorAt(k, shrubColors[k]);
      }
      shrubIM.computeBoundingSphere();
      shrubIM.castShadow = !this.isSoftwareGl;
      shrubIM.receiveShadow = true;
      this.scene.add(shrubIM);
    }

    if (rockMatrices.length > 0) {
      const rockG = makeErodedBoulderGeom(1.1);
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

    if (flowerMatrices.length > 0) {
      // Wildflower cluster: 5 small elevated bloom petals per clump swaying with the wild grass
      const flPos: number[] = [];
      for (let bi = 0; bi < 5; bi++) {
        const ang = (bi / 5) * Math.PI * 2 + bi * 0.37;
        const r = 0.06 + (bi % 3) * 0.09;
        const cx = Math.cos(ang) * r;
        const cz = Math.sin(ang) * r;
        const cy = 0.34 + (bi % 3) * 0.09;
        const sz = 0.075;
        flPos.push(
          cx - sz, cy, cz,
          cx + sz, cy, cz,
          cx, cy + 0.025, cz - sz,
          cx - sz, cy, cz,
          cx, cy + 0.025, cz + sz,
          cx + sz, cy, cz,
        );
      }
      const flowerG = new THREE.BufferGeometry();
      flowerG.setAttribute('position', new THREE.Float32BufferAttribute(flPos, 3));
      flowerG.computeVertexNormals();
      const flowerMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.78,
        metalness: 0.0,
        envMapIntensity: 0.16,
        side: THREE.DoubleSide,
      });
      applyGPUWindToMaterial(flowerMat, this.windUniforms, GRASS_WIND_CONFIG);
      this.disposables.push(flowerG, flowerMat);
      const flowerIM = new THREE.InstancedMesh(flowerG, flowerMat, flowerMatrices.length);
      for (let k = 0; k < flowerMatrices.length; k++) {
        flowerIM.setMatrixAt(k, flowerMatrices[k]);
        flowerIM.setColorAt(k, flowerColors[k]);
      }
      flowerIM.computeBoundingSphere();
      this.scene.add(flowerIM);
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

    // Rustic Wooden Split-Rail Fences (posts + dual rails via InstancedMesh)
    if (fencePostMatrices.length > 0) {
      const fPostG = new THREE.CylinderGeometry(0.068, 0.082, 1.18, 6);
      this.disposables.push(fPostG);
      const fPostIM = new THREE.InstancedMesh(fPostG, this.textures.barkMaterial, fencePostMatrices.length);
      for (let k = 0; k < fencePostMatrices.length; k++) {
        fPostIM.setMatrixAt(k, fencePostMatrices[k]);
      }
      fPostIM.computeBoundingSphere();
      fPostIM.castShadow = !this.isSoftwareGl;
      fPostIM.receiveShadow = true;
      this.scene.add(fPostIM);
    }

    if (fenceRailMatrices.length > 0) {
      const fRailG = new THREE.BoxGeometry(0.08, 0.11, 1.0);
      this.disposables.push(fRailG);
      const fRailIM = new THREE.InstancedMesh(fRailG, this.textures.woodMaterial, fenceRailMatrices.length);
      for (let k = 0; k < fenceRailMatrices.length; k++) {
        fRailIM.setMatrixAt(k, fenceRailMatrices[k]);
      }
      fRailIM.computeBoundingSphere();
      fRailIM.castShadow = !this.isSoftwareGl;
      fRailIM.receiveShadow = true;
      this.scene.add(fRailIM);
    }

    // Curved Trail Beach Flags (Oriflammes) with GPU wind wave & Crête & Foulée mountain crest
    if (flagMatrices.length > 0) {
      // Curved flexible mast pole
      const mastCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.02, 1.4, 0),
        new THREE.Vector3(0.12, 2.55, 0),
        new THREE.Vector3(0.46, 3.18, 0),
        new THREE.Vector3(0.78, 3.04, 0),
      ]);
      const mastG = new THREE.TubeGeometry(mastCurve, 14, 0.026, 6, false);
      const mastMat = new THREE.MeshStandardMaterial({ color: 0x161c24, roughness: 0.42, metalness: 0.55 });

      // Curved teardrop feather sail mesh (subdivided so GPU wind ripples cleanly!)
      const sailSegsY = 12;
      const sailSegsX = 4;
      const sailG = new THREE.PlaneGeometry(0.84, 2.58, sailSegsX, sailSegsY);
      const sPos = sailG.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < sPos.count; v++) {
        const u = (sPos.getX(v) + 0.42) / 0.84; // 0 along mast -> 1 outer fly edge
        const t = (sPos.getY(v) + 1.29) / 2.58; // 0 bottom -> 1 top tip
        // Taper width organically into a curved teardrop feather silhouette
        const widthProfile = Math.sin(Math.pow(t, 0.65) * Math.PI * 0.94);
        const mastCurveX = t > 0.55 ? Math.pow((t - 0.55) / 0.45, 2) * 0.46 : t * 0.05;
        const x = mastCurveX + u * 0.82 * Math.max(0.18, widthProfile);
        const y = 0.52 + t * 2.62 - u * Math.pow(t, 3) * 0.22;
        const z = Math.sin(t * Math.PI) * u * 0.08;
        sPos.setXYZ(v, x, y, z);
      }
      sailG.computeVertexNormals();

      const flagTex = createBeachFlagTexture();
      const flagMat = new THREE.MeshStandardMaterial({
        map: flagTex,
        roughness: 0.72,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      applyGPUWindToMaterial(flagMat, this.windUniforms, BEACH_FLAG_WIND_CONFIG);
      this.disposables.push(mastG, mastMat, sailG, flagTex, flagMat);

      const mastIM = new THREE.InstancedMesh(mastG, mastMat, flagMatrices.length);
      const sailIM = new THREE.InstancedMesh(sailG, flagMat, flagMatrices.length);
      for (let k = 0; k < flagMatrices.length; k++) {
        mastIM.setMatrixAt(k, flagMatrices[k]);
        sailIM.setMatrixAt(k, flagMatrices[k]);
      }
      mastIM.computeBoundingSphere();
      sailIM.computeBoundingSphere();
      sailIM.castShadow = !this.isSoftwareGl;
      this.scene.add(mastIM, sailIM);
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

    // 5. Physical Trail Obstacles (fallen woodland logs, gnarled roots & low trail boulders)
    // Placed on single lanes only (never blocking all 3 lanes) and stored with exact 3D world-space
    // (x, z, radius) so BOTH player and AI competitors share the exact same world-space collision check!
    this.obstacles = [];
    const logMatrices: THREE.Matrix4[] = [];
    const obsRockMatrices: THREE.Matrix4[] = [];
    const obsRockColors: THREE.Color[] = [];
    const laneChoices = [-0.66, 0.0, 0.66];
    const spacing = this.race.biome === 'village' ? 14 : 9;

    for (let i = 7; i < raceN - 6; i += spacing) {
      const seg = this.segments[i];
      if (seg.hasRiver) continue;
      const p = this.pathSamples[i];
      const laneIdx = Math.floor(rand() * 3);
      const laneX = laneChoices[laneIdx];
      const latOff = laneX * (TOTAL_TRACK_HALF_W * 0.88);
      const ox = p.x + p.rx * latOff;
      const oz = p.z + p.rz * latOff;
      const rRoll = rand();
      const kind: 'log' | 'rock' | 'root' =
        this.race.biome === 'alpine'
          ? rRoll < 0.85
            ? 'rock'
            : 'root'
          : rRoll < 0.34
            ? 'log'
            : rRoll < 0.6
              ? 'root'
              : 'rock';

      const worldRadius = kind === 'log' ? 0.58 : kind === 'root' ? 0.52 : 0.48;
      this.obstacles.push({
        segIdx: i,
        progress: i / Math.max(1, raceN - 1),
        laneX,
        x: ox,
        z: oz,
        radius: worldRadius,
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
      } else if (kind === 'root') {
        _dummy.position.set(ox, oy + 0.08, oz);
        _dummy.rotation.set(0.09, -p.yaw + (rand() - 0.5) * 0.6, Math.PI / 2 - 0.08);
        _dummy.scale.set(0.76, 0.92, 0.78);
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

  private buildArchMesh(label: string, colorHex: string, isFinish = false): THREE.Group {
    const g = new THREE.Group();
    const spanHalf = TOTAL_TRACK_HALF_W + 0.62;
    const beamY = 4.95;

    // Massive weathered rustic timber upright posts with grounded base collars
    const postG = new THREE.BoxGeometry(0.38, 5.45, 0.38);
    const collarG = new THREE.BoxGeometry(0.54, 0.45, 0.54);
    const braceG = new THREE.BoxGeometry(0.22, 1.48, 0.22);
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x1c232b, roughness: 0.45, metalness: 0.72 });
    const strapG = new THREE.BoxGeometry(0.44, 0.16, 0.44);

    for (const side of [-1, 1] as const) {
      const px = side * spanHalf;
      const post = new THREE.Mesh(postG, this.textures.barkMaterial);
      post.position.set(px, 2.62, 0);
      post.castShadow = !this.isSoftwareGl;
      post.receiveShadow = true;
      g.add(post);

      const collar = new THREE.Mesh(collarG, this.textures.stoneMaterial);
      collar.position.set(px, 0.18, 0);
      collar.receiveShadow = true;
      g.add(collar);

      // Diagonal timber knee braces under the heavy horizontal crossbeam
      const brace = new THREE.Mesh(braceG, this.textures.woodMaterial);
      brace.position.set(px - side * 0.58, beamY - 0.62, 0);
      brace.rotation.z = side * (Math.PI * 0.25);
      brace.castShadow = !this.isSoftwareGl;
      g.add(brace);

      // Dark forged iron tie collar where post meets horizontal crossbeam
      const strap = new THREE.Mesh(strapG, ironMat);
      strap.position.set(px, beamY, 0);
      g.add(strap);
    }

    // Heavy overhanging horizontal timber crossbeam
    const beamG = new THREE.BoxGeometry(spanHalf * 2 + 1.55, 0.36, 0.42);
    const beam = new THREE.Mesh(beamG, this.textures.woodMaterial);
    beam.position.set(0, beamY, 0);
    beam.castShadow = !this.isSoftwareGl;
    beam.receiveShadow = true;
    g.add(beam);

    // Suspended taut dark canvas race banner hanging cleanly below the timber lintel
    const bannerW = spanHalf * 2 - 0.68;
    const bannerH = 1.26;
    const bannerTex = createArchTexture(label, colorHex, isFinish);
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const bannerG = new THREE.PlaneGeometry(bannerW, bannerH);
    const bannerFront = new THREE.Mesh(bannerG, bannerMat);
    bannerFront.position.set(0, beamY - 0.92, 0.04);
    bannerFront.castShadow = !this.isSoftwareGl;
    g.add(bannerFront);

    const bannerBack = new THREE.Mesh(bannerG, bannerMat);
    bannerBack.position.set(0, beamY - 0.92, -0.04);
    bannerBack.rotation.y = Math.PI;
    g.add(bannerBack);

    // Tension cords suspending the banner from the lintel & side posts
    const cordG = new THREE.CylinderGeometry(0.018, 0.018, 0.36, 5);
    for (const cx of [-bannerW * 0.45, 0, bannerW * 0.45]) {
      const cord = new THREE.Mesh(cordG, ironMat);
      cord.position.set(cx, beamY - 0.19, 0);
      g.add(cord);
    }

    this.disposables.push(postG, collarG, braceG, ironMat, strapG, beamG, bannerTex, bannerMat, bannerG, cordG);
    return g;
  }

  private buildGradeSignpostMesh(
    label: string,
    kind: 'climb' | 'descent',
    severity: 'normal' | 'extreme' = 'normal',
  ): THREE.Group {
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

    const faceTex = createGradeSignTexture(label, kind, severity);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.45,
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
      if (this.finished && this.hasWon) {
        newPlayer.setHasWon?.(true);
        newPlayer.triggerVictory?.(this.race.distanceKm, this.race.distanceKm, 1);
      }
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
      if (this.winnerBotId === b.id) {
        newBot.setHasWon?.(true);
        newBot.triggerVictory?.(this.race.distanceKm, this.race.distanceKm, 1);
      }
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

    if (this.finished && this.hasWon) {
      newPlayer.setHasWon?.(true);
      newPlayer.triggerVictory?.(this.race.distanceKm, this.race.distanceKm, 1);
    }
    if (newPlayer.update) {
      newPlayer.update(0.016, this.speedKmh);
    } else {
      newPlayer.updatePose(this.stridePhase, this.speedKmh < WALK_TO_JOG_SPEED_KMH, 0, this.boostTimer > 0, this.hydrationTimer > 0);
    }
    this.pushHud(true);
    this.renderer.render(this.scene, this.camera);
  }

  /** Manually triggers a stumble on the player (obstacle hit, wet-ground slip, steep descent fall, or verification). */
  triggerPlayerStumble(reason: 'obstacle' | 'slip' | 'descent' = 'obstacle') {
    const slowDuration =
      reason === 'obstacle'
        ? OBSTACLE_STUMBLE_SLOW_SECONDS
        : reason === 'descent'
          ? 1.35
          : 1.05;
    this.stumbleSlowTimer = Math.max(this.stumbleSlowTimer, slowDuration);
    this.bumpFlash = 1;
    if (reason === 'slip' || reason === 'descent') {
      this.slippedFlash = 1.65;
    }
    this.shakeTrauma = Math.max(this.shakeTrauma, reason === 'descent' ? 0.65 : 0.52);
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
    this.baseFov = aspect < 0.85 ? 62 : aspect > 1.35 ? 50 : 56;
    this.camera.fov = this.baseFov + this.smoothedFovDelta;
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
    this.hasWon = false;
    this.postFinishCoastedM = 0;
    this.postFinishTime = 0;
    this.finishModalDispatched = false;
    this.victoryOrbitAngle = 0;
    this.winnerBotId = null;
    this.timer.reset();
    this.timer.update();
    soundEngine.startRaceAmbience();
    soundEngine.startRaceMusic(this.race.id);

    const animate = () => {
      if (!this.running) return;
      // Single timer.getDelta() call per frame shared by player and every AI runner
      this.timer.update();
      const rawDelta = this.timer.getDelta();
      const delta = Math.min(Math.max(rawDelta, 0.004), 0.05);

      if (!this.paused && !this.finished) {
        this.update(delta);
      } else if (!this.paused && this.finished) {
        this.updatePostFinish(delta);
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
      soundEngine.stopRaceMusic(false);
    } else {
      this.timer.reset();
      this.timer.update();
      if (!this.finished) {
        soundEngine.startRaceAmbience();
        soundEngine.startRaceMusic(this.race.id);
      }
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
    soundEngine.stopRaceMusic(true);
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

  /**
   * Relative trackpad steering: adds a proportional horizontal displacement delta
   * to the runner's smooth lateral target without needing to aim at a fixed spot.
   */
  nudgeRelativeLateral(deltaLaneX: number) {
    if (!Number.isFinite(deltaLaneX) || Math.abs(deltaLaneX) < 1e-5) return;
    const base = this.targetLaneX ?? this.playerX;
    this.targetLaneX = Math.max(-0.86, Math.min(0.86, base + deltaLaneX));
    this.pushHud(true);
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
    this.activeBoostKind = 'powder';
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
    this.activeBoostKind = 'gel';
    soundEngine.playBoost(true);
    this.spawnBurstWorld(this.playerRig.root.position, 0xf4a261, 18);
    this.pushHud(true);
    return true;
  }

  private getCurrentSegmentIndex(): number {
    const safeProg = Number.isFinite(this.progress) ? this.progress : 0;
    const idx = Math.floor(Math.max(0, safeProg) * this.segments.length);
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

    // Flowing alpine river water & Mediterranean sea shimmer animation
    this.textures.riverTexture.offset.x += dt * 0.42;
    if (this.seaBumpTexture) {
      this.seaBumpTexture.offset.x += dt * 0.035;
      this.seaBumpTexture.offset.y += dt * 0.018;
    }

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
      if (Math.abs(diff) < 0.015) {
        this.playerX = this.targetLaneX;
        this.playerVx *= 0.32;
        this.targetLaneX = null;
      } else {
        this.playerVx = Math.max(-2.65, Math.min(2.65, diff * 9.5));
      }
    } else {
      this.playerVx *= Math.pow(0.0012, dt);
    }
    this.playerVx = Math.max(-2.65, Math.min(2.65, this.playerVx));
    this.playerX += this.playerVx * dt;

    const seg = this.segments[this.getCurrentSegmentIndex()];
    this.playerX = Math.max(-0.88, Math.min(0.88, this.playerX));

    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
      if (this.boostTimer === 0) this.activeBoostKind = null;
    }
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
      gradePct: playerElev.gradePct,
      raceDistanceKm: this.race.distanceKm,
      boostTimer: this.boostTimer,
      boostStrength: this.boostStrength,
      hydrationTimer: this.hydrationTimer,
    });

    this.obstacleCooldown = Math.max(0, this.obstacleCooldown - dt);
    this.downhillSlipCooldown = Math.max(0, this.downhillSlipCooldown - dt);
    this.stumbleSlowTimer = Math.max(0, this.stumbleSlowTimer - dt);

    // Shared mud & stumble penalties (identical function for player and all AI competitors: -55% on stumble)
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
    this.isPowerHiking = dyn.isPowerHiking;
    const isWalking = shouldPowerHike(playerElev.gradePct, this.speedKmh, this.effort <= 15);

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

    // Evaluate steep downhill speed-vs-stumble risk & braking state (gradePct < -10%)
    const playerShoeBonus = getEquipmentById(this.inventory.equippedShoesId)?.shoeBonus ?? 0;
    const downhillRisk = computeDownhillRisk({
      gradePct: playerElev.gradePct,
      speedKmh: this.speedKmh,
      effort: this.effort,
      terrain: currentTerrain,
      shoeBonus: playerShoeBonus,
      descentStat: this.character.terrains.descente,
      resistanceStat: this.character.physical.resistant,
      rainIntensity: this.weatherState.rainWeight,
    });
    const riskSmooth = 1 - Math.exp(-7.5 * dt);
    this.descentRisk += (downhillRisk.riskIndex - this.descentRisk) * riskSmooth;
    if (downhillRisk.riskIndex === 0 && this.descentRisk < 0.02) this.descentRisk = 0;
    this.isBraking = downhillRisk.isBraking;

    // Advance GPU foliage wind uniforms (2 float writes/frame -> zero CPU cost for all grass, ferns & pines!)
    const targetWind = computeWindStrengthForWeather(
      this.weatherState.rainWeight,
      this.weatherState.altitudeNorm,
      this.race.biome,
    );
    this.windUniforms.uTime.value += dt;
    this.windUniforms.uWindStrength.value +=
      (targetWind - this.windUniforms.uWindStrength.value) * Math.min(1, dt * 2.5);

    // Update procedural Web Audio ambient wind-in-trees + slope/stamina-responsive runner breathing
    soundEngine.updateRaceAmbience(dt, {
      energy: this.energy,
      effort: this.effort,
      speedKmh: this.speedKmh,
      gradePct: playerElev.gradePct,
      windStrength: this.windUniforms.uWindStrength.value,
      rainWeight: this.weatherState.rainWeight,
      biome: this.race.biome,
      progress: this.progress,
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
          isWalking: isWalking && !this.isBraking,
          isSprinting,
          isStumbling: this.stumbleSlowTimer > 0,
          isBraking: this.isBraking,
          terrain: currentTerrain,
          inMud: Boolean(seg.hasMud || rainWetGround),
          overRiver: Boolean(seg.hasRiver),
        },
      );
    }

    // Steep downhill overspeed stumble hazard (gradePct < -10%): bombing too fast triggers Jogging Stumble (-55% speed)
    if (
      this.downhillSlipCooldown <= 0 &&
      this.stumbleSlowTimer <= 0 &&
      downhillRisk.stumbleRatePerSec > 0
    ) {
      if (Math.random() < 1 - Math.exp(-downhillRisk.stumbleRatePerSec * dt)) {
        this.downhillSlipCooldown = 2.8;
        this.energy = Math.max(0, this.energy - 1.8);
        this.triggerPlayerStumble('descent');
      }
    }

    // Rain gameplay impact: slightly elevated wet-trail slip risk on sharp corners or fast descents
    if (this.rainSlipCooldown <= 0 && this.stumbleSlowTimer <= 0 && this.weatherState.rainWeight >= 0.25) {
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

    // Sync playerGroup 3D world position BEFORE obstacle collision so player and AI use the EXACT same
    // world-space (root.position.x, root.position.z, radius ~0.5m) collider check!
    {
      const pSampleNow = this.samplePathAtProgress(this.progress);
      const pLatNow = this.playerX * (TOTAL_TRACK_HALF_W * 0.88);
      const pxNow = pSampleNow.x + pSampleNow.rx * pLatNow;
      const pzNow = pSampleNow.z + pSampleNow.rz * pLatNow;
      const pyNow = this.getTerrainHeight(pxNow, pzNow);
      this.playerRig.root.position.set(pxNow, pyNow, pzNow);
      this.playerRig.root.rotation.y = -pSampleNow.yaw;
    }

    // Unified world-space trail obstacle collision for player (identical function & 0.5m radius as AI!)
    if (this.obstacleCooldown <= 0 && this.obstacles.length > 0 && this.progress < 1.0) {
      const hitObstacle = findCollidingObstacle(
        this.playerRig.root.position.x,
        this.playerRig.root.position.z,
        this.obstacles,
        RUNNER_OBSTACLE_RADIUS_M,
      );
      if (hitObstacle) {
        this.obstacleCooldown = OBSTACLE_IMMUNITY_SECONDS;
        this.energy = Math.max(0, this.energy - 2.4);
        this.triggerPlayerStumble('obstacle');
        this.speedKmh = applySurfaceAndStumbleModifiers(dyn.speedKmh, Boolean(seg.hasMud), true);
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

      // Exact same dynamics & modifiers as the player (using calibrated continuous cubic slope & exact gradePct)
      const bElev = sampleElevationAtProgress(this.elevationProfile, b.progress);
      // Cautious AI pacing on very steep technical descents to balance speed vs stumble risk
      if (!b.recovering && bElev.gradePct < -13 && b.effort > 48) {
        b.effort = Math.max(36, b.effort - 28 * dt);
      }
      const bDyn = computeRunnerDynamics({
        character: b.character,
        inventory: b.inventory,
        effort: b.effort,
        energy: b.energy,
        terrain: bTerrain,
        slope: bElev.slopeNorm,
        gradePct: bElev.gradePct,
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
      if (b.progress >= 1.0 && !this.hasWon && this.winnerBotId === null) {
        this.winnerBotId = b.id;
        b.rig.setHasWon?.(true);
        b.rig.triggerVictory?.(b.progress * this.race.distanceKm, this.race.distanceKm, 1);
      }

      // Sync AI runner 3D world position BEFORE obstacle check so player & AI share the exact same world-space collision test!
      if (b.progress > 0.005 && b.progress < 1.0) {
        const bsNow = this.samplePathAtProgress(b.progress);
        const bLatNow = b.laneX * (TOTAL_TRACK_HALF_W * 0.88);
        const bxNow = bsNow.x + bsNow.rx * bLatNow;
        const bzNow = bsNow.z + bsNow.rz * bLatNow;
        const byNow = this.getTerrainHeight(bxNow, bzNow);
        b.rig.root.position.set(bxNow, byNow, bzNow);
        b.rig.root.rotation.y = -bsNow.yaw;
      }

      // Exact same unified world-space obstacle collision check for AI runners (0.5m radius, 1.5s slow, 2.5s immunity)
      if (b.obstacleCooldown <= 0 && b.progress > 0.005 && b.progress < 1.0 && this.obstacles.length > 0) {
        const bHit = findCollidingObstacle(
          b.rig.root.position.x,
          b.rig.root.position.z,
          this.obstacles,
          RUNNER_OBSTACLE_RADIUS_M,
        );
        if (bHit) {
          b.obstacleCooldown = OBSTACLE_IMMUNITY_SECONDS;
          b.stumbleSlowTimer = Math.max(b.stumbleSlowTimer, OBSTACLE_STUMBLE_SLOW_SECONDS);
          b.energy = Math.max(0, b.energy - 2.4);
          b.speedKmh = applySurfaceAndStumbleModifiers(bDyn.speedKmh, Boolean(bSeg.hasMud), true);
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
        }
      }

      // Exact same steep downhill stumble risk for AI runners (gradePct < -10%)
      const bShoeBonus = getEquipmentById(b.inventory.equippedShoesId)?.shoeBonus ?? 0;
      const bDownhill = computeDownhillRisk({
        gradePct: bElev.gradePct,
        speedKmh: b.speedKmh,
        effort: b.effort,
        terrain: bTerrain,
        shoeBonus: bShoeBonus,
        descentStat: b.character.terrains.descente,
        resistanceStat: b.character.physical.resistant,
        rainIntensity: this.weatherState.rainWeight,
      });
      if (b.rainSlipCooldown <= 0 && b.stumbleSlowTimer <= 0 && b.progress > 0.005 && bDownhill.stumbleRatePerSec > 0) {
        if (Math.random() < 1 - Math.exp(-bDownhill.stumbleRatePerSec * dt)) {
          b.rainSlipCooldown = 3.0;
          b.stumbleSlowTimer = Math.max(b.stumbleSlowTimer, 1.05);
          b.energy = Math.max(0, b.energy - 1.8);
          b.rig.triggerStumble?.();
          if (b.rig.root.visible) {
            this.trailParticles.emitStumbleBurst(
              b.rig.root.position,
              -b.rig.root.rotation.y,
              bTerrain,
              Boolean(bSeg.hasMud || rainWetGround),
              Boolean(bSeg.hasRiver),
              b.speedKmh,
            );
          }
        }
      }

      // Exact same rain wet-ground slip rule for AI competitors
      if (b.rainSlipCooldown <= 0 && b.stumbleSlowTimer <= 0 && b.progress > 0.005 && this.weatherState.rainWeight >= 0.25) {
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
        const bWalking = shouldPowerHike(bElev.gradePct, b.speedKmh, b.effort <= 15);
        if (distSegs > -2 && distSegs < 28 && (b.speedKmh >= WALK_TO_JOG_SPEED_KMH || b.stumbleSlowTimer > 0 || bWet || bDownhill.isBraking)) {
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
                isWalking: bWalking && !bDownhill.isBraking,
                isSprinting: b.boostTimer > 0 || b.effort >= 74 || b.speedKmh >= 13.5,
                isStumbling: b.stumbleSlowTimer > 0,
                isBraking: bDownhill.isBraking,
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

    // Check finish: unlock Victory ONLY if rank === 1, start smooth 15-20m post-finish deceleration
    // along the extended trail, and orbit the camera around the winner to celebrate!
    const distanceCoveredKm = this.progress * this.race.distanceKm;
    if (this.progress >= 1.0 && distanceCoveredKm >= this.race.distanceKm) {
      this.finished = true;
      this.finalRank = this.computeRank();
      this.hasWon = this.finalRank === 1;
      this.postFinishInitialSpeedKmh = Math.max(8, this.speedKmh);
      this.postFinishCoastedM = 0;
      this.postFinishTime = 0;
      this.finishModalDispatched = false;
      this.victoryOrbitAngle = 0;

      soundEngine.stopRaceAmbience();
      soundEngine.stopRaceMusic(true);
      soundEngine.playFinish(this.finalRank <= 10);

      if (this.hasWon) {
        this.playerRig.setHasWon?.(true);
        this.playerRig.triggerVictory?.(this.race.distanceKm, this.race.distanceKm, 1);
      }
      this.playerRig.update?.(0.016, this.speedKmh);
      this.pushHud(true);
      return;
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.08) {
      this.hudTimer = 0;
      this.pushHud(false);
    }
  }

  /**
   * Post-finish phase:
   * - Decelerates the player smoothly over 15–20m along the +420m extended trail past the finish arch
   * - Keeps calling runner.update(delta, speedKmh) (and mixer.update(delta)) continuously
   * - Locks Victory animation whenever hasWon === true (rank === 1)
   * - Smoothly orbits the camera around the runner to showcase the Victory celebration
   */
  private updatePostFinish(dt: number) {
    this.postFinishTime += dt;
    this.windUniforms.uTime.value += dt;
    this.textures.riverTexture.offset.x += dt * 0.42;
    if (this.seaBumpTexture) {
      this.seaBumpTexture.offset.x += dt * 0.035;
      this.seaBumpTexture.offset.y += dt * 0.018;
    }
    this.trailParticles.update(dt);

    const decel = stepPostFinishDeceleration({
      initialSpeedKmh: this.postFinishInitialSpeedKmh,
      coastedM: this.postFinishCoastedM,
      targetCoastM: POST_FINISH_COAST_DISTANCE_M,
      dt,
    });
    this.postFinishCoastedM = decel.coastedM;
    this.speedKmh = decel.speedKmh;

    const finishTrackLenM = Math.max(120, this.finishSampleIdx * SEGMENT_LEN);
    this.progress += decel.stepDistM / finishTrackLenM;
    this.stridePhase += dt * (this.speedKmh * 1.12);

    const pSample = this.samplePathAtProgress(this.progress);
    const latOffset = this.playerX * (TOTAL_TRACK_HALF_W * 0.88);
    const px = pSample.x + pSample.rx * latOffset;
    const pz = pSample.z + pSample.rz * latOffset;
    const py = this.getTerrainHeight(px, pz);

    this.playerRig.root.position.set(px, py, pz);
    this.playerRig.root.rotation.y = -pSample.yaw;

    // Keep calling update(dt, speedKmh) so GLB AnimationMixer & procedural mannequin keep animating!
    // When hasWon === true, runner locks strictly in Victory and NEVER returns to walk/jog.
    if (this.playerRig.update) {
      this.playerRig.update(dt, this.speedKmh);
    } else if (this.playerRig.updateAnimation) {
      this.playerRig.updateAnimation(dt, this.speedKmh, this.speedKmh < WALK_TO_JOG_SPEED_KMH, 0, false, false);
    }

    // Gently decelerate visible AI bots past the finish line and keep their AnimationMixers ticking
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      if (!b.rig.root.visible) continue;
      if (b.progress >= 1.0) {
        b.speedKmh = Math.max(0, b.speedKmh - dt * 5.2);
        b.progress += ((b.speedKmh / 3.6) * dt) / finishTrackLenM;
      } else {
        b.progress += this.targetBaseProgressPerSec * (b.speedKmh / 12.2) * dt;
      }
      const bs = this.samplePathAtProgress(b.progress);
      const bLat = b.laneX * (TOTAL_TRACK_HALF_W * 0.88);
      const bx = bs.x + bs.rx * bLat;
      const bz = bs.z + bs.rz * bLat;
      const by = this.getTerrainHeight(bx, bz);
      b.rig.root.position.set(bx, by, bz);
      b.rig.root.rotation.y = -bs.yaw;
      if (b.rig.update) {
        b.rig.update(dt, b.speedKmh);
      } else if (b.rig.updateAnimation) {
        b.rig.updateAnimation(dt, b.speedKmh, b.speedKmh < WALK_TO_JOG_SPEED_KMH, 0, false, false);
      }
    }

    // Keep sun shadow frustum, sky dome, and weather aligned with coasting runner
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
    this.syncWeatherEffects(dt);

    // Smooth camera behavior post-finish:
    // - Victory (hasWon === true): gracefully pivot/orbit around the celebrating runner to a 3/4 front hero view!
    // - Non-win finish: follow the runner smoothly to a calm stop past the arch.
    if (this.hasWon) {
      this.victoryOrbitAngle += dt * 0.62;
      const orbitDist = 4.6;
      // Start behind the runner (-tx, -tz) and sweep smoothly around to front-side celebration angle
      const backAngle = Math.atan2(-pSample.tx, -pSample.tz);
      const desiredAngle = backAngle + Math.min(Math.PI * 0.82, this.victoryOrbitAngle) + Math.sin(Math.max(0, this.victoryOrbitAngle - Math.PI * 0.82) * 0.6) * 0.35;
      const camRawX = px + Math.sin(desiredAngle) * orbitDist;
      const camRawZ = pz + Math.cos(desiredAngle) * orbitDist;
      const minSafeY = this.getTerrainHeight(camRawX, camRawZ) + 0.85;
      const camRawY = Math.max(minSafeY, py + 1.85);
      _vecA.set(camRawX, camRawY, camRawZ);
      _vecB.set(px, py + 1.12, pz);
    } else {
      const camRawX = px - pSample.tx * 5.2;
      const camRawZ = pz - pSample.tz * 5.2;
      const minSafeY = this.getTerrainHeight(camRawX, camRawZ) + 0.9;
      const camRawY = Math.max(minSafeY, py + 2.1);
      _vecA.set(camRawX, camRawY, camRawZ);
      _vecB.set(px + pSample.tx * 5.5, py + 1.15, pz + pSample.tz * 5.5);
    }

    const k = 1 - Math.exp(-4.2 * dt);
    this.currentCamPos.lerp(_vecA, k);
    this.currentCamLook.lerp(_vecB, k);
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentCamLook);

    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.pushHud(true);
    }

    // Dispatch the race-finished summary modal once the player has seen the coast-down & Victory celebration
    const celebrationLeadSec = this.hasWon ? 2.6 : 1.9;
    if (!this.finishModalDispatched && this.postFinishTime >= celebrationLeadSec) {
      this.finishModalDispatched = true;
      this.onFinish({
        raceId: this.race.id,
        position: this.finalRank,
        totalParticipants: this.totalParticipants,
        timeSeconds: this.elapsedSeconds,
        earnedMoney: 0,
        earnedTickets: 0,
        usedFreePass: this.usedFreePass,
        powderUsed: this.powderUsed,
        gelUsed: this.gelUsed,
        didTopTen: this.finalRank <= 10,
      });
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
    const playerSeg = this.segments[pSample.segIdx] ?? this.segments[0];
    const playerCurveLean = THREE.MathUtils.clamp(
      -(playerSeg?.curve ?? 0) * 0.11 - this.playerVx * 0.045,
      -0.16,
      0.16,
    );
    const playerWalking = shouldPowerHike(playerElev.gradePct, this.speedKmh, this.effort <= 15);
    if (this.playerRig.updateAnimation) {
      this.playerRig.updateAnimation(
        dt,
        this.speedKmh,
        playerWalking,
        playerElev.slopeNorm,
        this.boostTimer > 0,
        this.hydrationTimer > 0,
        playerCurveLean,
      );
    } else {
      this.playerRig.updatePose(
        this.stridePhase,
        playerWalking,
        playerElev.slopeNorm,
        this.boostTimer > 0,
        this.hydrationTimer > 0,
        playerCurveLean,
      );
    }

    // Update every AI bot transform and animation mixer each frame so no runner freezes in T-pose
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      // Never clamp bots with negative progress onto progress = 0 (which stacks them inside the player!)
      if (b.progress <= 0.002 || b.progress > 1.12) {
        b.rig.root.visible = false;
        if (b.rig.update) {
          b.rig.update(dt, b.speedKmh);
        }
        continue;
      }
      const distAhead = Math.abs(b.progress - this.progress) * this.segments.length;
      if (distAhead > 44) {
        b.rig.root.visible = false;
        if (b.rig.update) {
          b.rig.update(dt, b.speedKmh);
        }
        continue;
      }
      b.rig.root.visible = true;
      const bProg = Math.max(0, b.progress);
      const bs = this.samplePathAtProgress(bProg);
      const bSeg = this.segments[bs.segIdx] ?? this.segments[0];
      const bElev = sampleElevationAtProgress(this.elevationProfile, Math.min(1, bProg));
      const botWalking = shouldPowerHike(bElev.gradePct, b.speedKmh, b.effort <= 15);
      const botCurveLean = THREE.MathUtils.clamp(
        -(bSeg?.curve ?? 0) * 0.11 - (b.targetLaneX - b.laneX) * 0.09,
        -0.15,
        0.15,
      );
      const bLat = b.laneX * (TOTAL_TRACK_HALF_W * 0.88);
      const bx = bs.x + bs.rx * bLat;
      const bz = bs.z + bs.rz * bLat;
      const by = this.getTerrainHeight(bx, bz);
      b.rig.root.position.set(bx, by, bz);
      b.rig.root.rotation.y = -bs.yaw;
      if (b.rig.updateAnimation) {
        b.rig.updateAnimation(dt, b.speedKmh, botWalking, bElev.slopeNorm, false, false, botCurveLean);
      } else {
        b.rig.updatePose(b.stridePhase, botWalking, bElev.slopeNorm, false, false, botCurveLean);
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
    //  - Steep climb: pulls slightly closer, lowers camera & tilts upward to frame the towering wall ahead
    //  - High-speed steep descent: elevates camera, widens FOV smoothly & adds rhythmic footstep impact shake
    const isPano = this.cameraMode === 'panorama';
    const worldTrackLen = Math.max(120, this.finishSampleIdx * SEGMENT_LEN);
    const aheadSample1 = sampleElevationAtProgress(
      this.elevationProfile,
      this.progress + 18 / worldTrackLen,
    );
    const aheadSample2 = sampleElevationAtProgress(
      this.elevationProfile,
      this.progress + 36 / worldTrackLen,
    );
    const blendedGrade =
      playerElev.gradePct * 0.34 + aheadSample1.gradePct * 0.42 + aheadSample2.gradePct * 0.24;
    if (snap) {
      this.smoothedCamGrade = blendedGrade;
    } else {
      const gk = 1 - Math.exp(-3.4 * dt);
      this.smoothedCamGrade += (blendedGrade - this.smoothedCamGrade) * gk;
    }
    const downhillJuice = computeDownhillCameraJuice(this.smoothedCamGrade, this.speedKmh);

    // Dynamic FOV expansion during high-speed steep descents
    const targetFovDelta = isPano ? downhillJuice.fovDelta * 0.5 : downhillJuice.fovDelta;
    if (snap) {
      this.smoothedFovDelta = targetFovDelta;
    } else {
      this.smoothedFovDelta += (targetFovDelta - this.smoothedFovDelta) * (1 - Math.exp(-4.2 * dt));
    }
    const desiredFov = this.baseFov + this.smoothedFovDelta;
    if (Math.abs(this.camera.fov - desiredFov) > 0.04) {
      this.camera.fov = desiredFov;
      this.camera.updateProjectionMatrix();
    }

    const previewAheadDist = isPano ? 16.5 : 11.2;
    const lookSample = this.samplePathAtProgress(this.progress + previewAheadDist / worldTrackLen);
    const camFrame = computeChaseCameraFraming({
      gradePct: this.smoothedCamGrade,
      isPanorama: isPano,
      playerY: py,
      aheadTrailY: lookSample.y,
      slopeTangentY: pSample.ty,
    });

    const camRawX = px - pSample.tx * camFrame.backDist;
    const camRawZ = pz - pSample.tz * camFrame.backDist;
    const minSafeCamY = this.getTerrainHeight(camRawX, camRawZ) + 0.95;
    const camRawY = Math.max(minSafeCamY, py + camFrame.camHeight - pSample.ty * 0.55);
    _vecA.set(camRawX, camRawY, camRawZ);

    _vecB.set(lookSample.x + pSample.rx * (this.playerX * 0.9), camFrame.lookY, lookSample.z);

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
    // Rhythmic stride-impact micro-shake when charging down steep descents at high speed
    if (!snap && downhillJuice.strideShakeAmp > 0.002) {
      const impactPulse = Math.pow(Math.abs(Math.sin(this.stridePhase)), 3);
      _camTargetPos.y -= impactPulse * downhillJuice.strideShakeAmp;
      _camTargetPos.x += Math.cos(this.stridePhase) * downhillJuice.strideShakeAmp * 0.45;
    }
    _camLookAt.copy(this.currentCamLook);

    this.camera.position.copy(_camTargetPos);
    this.camera.lookAt(_camLookAt);
  }

  private pushHud(force: boolean) {
    if (!force && !this.running) return;
    const seg = this.segments[this.getCurrentSegmentIndex()];
    const currentLane = this.getCurrentLane();
    const elev = sampleElevationAtProgress(this.elevationProfile, Math.min(1, this.progress));
    const climbedGainM = Math.min(
      this.race.elevationGainM,
      Math.max(0, Math.round(elev.cumulativeGainM)),
    );
    const walking = shouldPowerHike(elev.gradePct, this.speedKmh, this.effort <= 15);
    this.onHudUpdate({
      elapsedSeconds: this.elapsedSeconds,
      durationSeconds: this.race.durationSeconds,
      distanceKm: Math.min(this.race.distanceKm, this.progress * this.race.distanceKm),
      totalDistanceKm: this.race.distanceKm,
      progress: Math.min(1, this.progress),
      position: this.finished ? this.finalRank : this.computeRank(),
      totalParticipants: this.totalParticipants,
      energy: Math.round(this.energy),
      effort: Math.round(this.effort),
      speedKmh: this.speedKmh,
      currentTerrain: seg.lanes[currentLane],
      laneTerrains: seg.lanes,
      currentLane,
      laneX: this.targetLaneX ?? this.playerX,
      slope: elev.slopeNorm,
      gradePct: elev.gradePct,
      altitudeM: elev.altitudeM,
      climbedGainM,
      totalGainM: this.race.elevationGainM,
      inMud: Boolean(seg.hasMud),
      overRiver: Boolean(seg.hasRiver),
      isWalking: walking,
      animState: this.playerRig.getAnimState?.() ?? (walking ? 'walk' : 'jog'),
      boostTimer: this.boostTimer,
      activeBoostKind: this.boostTimer > 0 ? this.activeBoostKind : null,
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
      descentRisk: this.descentRisk,
      isBraking: this.isBraking,
      isPowerHiking: this.isPowerHiking,
    });
  }
}
