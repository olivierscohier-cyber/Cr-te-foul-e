import { BOT_FIRST_NAMES, BOT_JERSEY_COLORS, TERRAIN_META, getEquipmentById } from './catalog';
import { buildRaceCourse, computeRunnerDynamics, computeStartPosition } from './rules';
import { soundEngine } from './audio';
import { GAME_ASSETS } from './assets';
import type {
  CharacterData,
  FinishedRaceOutcome,
  InventoryState,
  LiveRaceHud,
  RaceDefinition,
  RaceSegment,
  TerrainType,
} from './types';

interface BotRunner {
  id: number;
  name: string;
  bib: number;
  jersey: string;
  shorts: string;
  skinColor: string;
  skinShade: string;
  hairColor: string;
  longHair: boolean;
  hatColor: string | null;
  shoeAccent: string;
  progress: number; // 0..1+ in track units (meters scaled)
  laneX: number; // -1..+1
  targetLaneX: number;
  speedBase: number; // units per second
  stridePhase: number;
  laneTimer: number;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface RaceEngineOptions {
  canvas: HTMLCanvasElement;
  race: RaceDefinition;
  character: CharacterData;
  inventory: InventoryState;
  lastRacePosition: number | null;
  usedFreePass: boolean;
  onHudUpdate: (hud: LiveRaceHud) => void;
  onFinish: (outcome: FinishedRaceOutcome) => void;
}

const MAX_PARTICLES = 120;
const DRAW_DISTANCE = 30;
const CAMERA_DEPTH = 0.85;

export class RaceEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private race: RaceDefinition;
  private character: CharacterData;
  private inventory: InventoryState;
  private usedFreePass: boolean;
  private onHudUpdate: (hud: LiveRaceHud) => void;
  private onFinish: (outcome: FinishedRaceOutcome) => void;

  private segments: RaceSegment[];
  private bots: BotRunner[] = [];
  private particles: Particle[] = [];
  private particleCursor = 0;

  private backdropImg: HTMLImageElement;
  private backdropLoaded = false;

  private rafId: number | null = null;
  private lastTs = 0;
  private running = false;
  private paused = false;
  private finished = false;

  // Player physics state (trackProgress is 0..1)
  private progress = 0;
  private elapsedSeconds = 0;
  private playerX = 0; // -1..+1 inside course balisage
  private playerVx = 0;
  private effort = 50; // starts at middle of bar per spec
  private energy = 100;
  private speedKmh = 11.5;
  private stridePhase = 0;
  private footstepAccum = 0;
  private shakeTrauma = 0;
  private bumpCooldown = 0;
  private bumpFlash = 0;
  private hitstopTimer = 0;

  // Active consumables
  private hydrationMaxCharges = 0;
  private hydrationChargesLeft = 0;
  private hydrationTimer = 0;
  private powderLeft = 0;
  private gelLeft = 0;
  private powderUsed = 0;
  private gelUsed = 0;
  private boostTimer = 0;
  private boostStrength = 0;

  // Input flags
  private steerLeftHeld = false;
  private steerRightHeld = false;
  private effortUpHeld = false;
  private effortDownHeld = false;

  // Viewport & Resize
  private width = 390;
  private height = 640;
  private dpr = 1;
  private resizeObserver: ResizeObserver | null = null;

  // Throttle React HUD updates (~12Hz)
  private hudTimer = 0;
  private totalParticipants = 0;

  // Course virtual length derived from race duration so player finishes in target window (~30s to ~180s)
  private targetBaseProgressPerSec: number;

  constructor(opts: RaceEngineOptions) {
    this.canvas = opts.canvas;
    const ctx = opts.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponible');
    this.ctx = ctx;

    this.race = opts.race;
    this.character = opts.character;
    this.inventory = { ...opts.inventory };
    this.usedFreePass = opts.usedFreePass;
    this.onHudUpdate = opts.onHudUpdate;
    this.onFinish = opts.onFinish;

    this.segments = buildRaceCourse(this.race);
    this.totalParticipants = this.race.botCount + 1;

    // 1.0 progress = full race distance. Average runner at effort ~55% (~12 km/h) completes race in durationSeconds.
    this.targetBaseProgressPerSec = 1 / Math.max(25, this.race.durationSeconds);

    // Hydration / Nutrition stock
    const hydroItem = getEquipmentById(this.inventory.equippedHydrationId);
    this.hydrationMaxCharges = hydroItem?.hydrationCharges ?? 0;
    this.hydrationChargesLeft = this.hydrationMaxCharges;
    this.powderLeft = this.inventory.powderCount;
    this.gelLeft = this.inventory.gelCount;

    // Pre-allocate particle ring buffer
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0, y: 0, vx: 0, vy: 0,
        life: 0, maxLife: 1, size: 3, color: '#ffffff',
      });
    }

    // Load photorealistic biome backdrop
    this.backdropImg = new Image();
    this.backdropImg.referrerPolicy = 'no-referrer';
    this.backdropImg.onload = () => {
      this.backdropLoaded = true;
    };
    this.backdropImg.src = GAME_ASSETS[this.race.imageKey];

    // Setup starting position from previous race result (1st race = front row!)
    const startRank = computeStartPosition(opts.lastRacePosition, this.totalParticipants);
    this.spawnBots(startRank);

    // ResizeObserver for crisp DPR rendering across mobile & desktop
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    this.resize();
    this.pushHud(true);
    this.render();
  }

  private spawnBots(playerStartRank: number) {
    this.bots = [];
    const total = this.race.botCount;
    // Scale bot difficulty subtly by race prestige
    const prestigeScale =
      this.race.requiredTickets >= 40 ? 1.09
        : this.race.requiredTickets >= 14 ? 1.04
          : this.race.requiredTickets >= 6 ? 1.0
            : 0.94;

    for (let i = 0; i < total; i++) {
      // Bots ranked ahead of player start slightly ahead; bots behind start slightly behind
      const isAhead = i < playerStartRank - 1;
      const laneIdx = i % 3;
      const laneX = laneIdx === 0 ? -0.66 : laneIdx === 1 ? 0 : 0.66;
      const offsetJitter = (Math.random() - 0.5) * 0.14;

      // Distribute starting positions cleanly so a lively pack is visible with a clear sightline ahead of the player
      let startProgress = 0.004;
      if (isAhead) {
        startProgress = 0.011 + (playerStartRank - 1 - i) * 0.0068 + Math.random() * 0.003;
      } else if (playerStartRank === 1 && i < 6) {
        // Front row: stagger early rivals on outer lanes and slightly further ahead so the player's back view is never occluded
        startProgress = 0.024 + i * 0.014;
      } else {
        const rankAfter = i - (playerStartRank - 1);
        startProgress = Math.max(-0.045, -0.002 - rankAfter * 0.0045);
      }

      const effectiveLaneX =
        playerStartRank === 1 && i < 2
          ? (i === 0 ? -0.68 : 0.68)
          : laneX;

      const skinPalettes: [string, string][] = [
        ['#e8bea3', '#cf9c7e'],
        ['#d7a17d', '#bc815e'],
        ['#b9815a', '#996441'],
        ['#f0cbb1', '#d8ab8e'],
        ['#8e5d3e', '#6f452a'],
      ];
      const hairPalette = ['#261d19', '#4a3121', '#7c5534', '#b0864e', '#1a1a1d', '#5f3b28'];
      const hatPalette = [null, null, '#1f5c43', '#f4f5f6', '#2b6787', '#d9532f', null];
      const shoeAccents = ['#e76f51', '#2a9d8f', '#f4a261', '#38bdf8', '#d9532f'];
      const [skinColor, skinShade] = skinPalettes[i % skinPalettes.length];

      // Varied runner speeds across the pack
      const skill = 0.72 + (i / Math.max(1, total - 1)) * 0.44 + (Math.random() - 0.5) * 0.06;
      this.bots.push({
        id: i + 1,
        name: BOT_FIRST_NAMES[i % BOT_FIRST_NAMES.length],
        bib: 100 + i * 3 + (this.race.requiredTickets * 7),
        jersey: BOT_JERSEY_COLORS[i % BOT_JERSEY_COLORS.length],
        shorts: i % 2 === 0 ? '#182026' : '#2c353d',
        skinColor,
        skinShade,
        hairColor: hairPalette[(i * 3) % hairPalette.length],
        longHair: i % 2 === 0,
        hatColor: hatPalette[(i * 2 + 1) % hatPalette.length],
        shoeAccent: shoeAccents[i % shoeAccents.length],
        progress: startProgress,
        laneX: Math.max(-0.82, Math.min(0.82, effectiveLaneX + offsetJitter * 0.6)),
        targetLaneX: Math.max(-0.82, Math.min(0.82, effectiveLaneX)),
        speedBase: this.targetBaseProgressPerSec * skill * prestigeScale,
        stridePhase: Math.random() * Math.PI * 2,
        laneTimer: 1.5 + Math.random() * 3.5,
      });
    }
  }

  private resize() {
    const parent = this.canvas.parentElement ?? this.canvas;
    const rect = parent.getBoundingClientRect();
    this.width = Math.max(280, Math.round(rect.width));
    this.height = Math.max(260, Math.round(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.finished = false;
    this.lastTs = performance.now();
    const tick = (ts: number) => {
      if (!this.running) return;
      const rawDt = (ts - this.lastTs) / 1000;
      this.lastTs = ts;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      if (!this.paused && !this.finished) {
        this.update(dt);
      }
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      this.clearHeldInputs();
    }
  }

  destroy() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
  }

  clearHeldInputs() {
    this.steerLeftHeld = false;
    this.steerRightHeld = false;
    this.effortUpHeld = false;
    this.effortDownHeld = false;
  }

  setSteer(dir: 'left' | 'right', held: boolean) {
    if (dir === 'left') this.steerLeftHeld = held;
    if (dir === 'right') this.steerRightHeld = held;
  }

  nudgeSteerToScreenX(clientX: number) {
    const rect = this.canvas.getBoundingClientRect();
    const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const target = Math.max(-0.85, Math.min(0.85, norm * 1.15));
    const delta = target - this.playerX;
    this.playerVx += delta * 6.5;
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
    if (this.paused || this.finished) return false;
    if (this.hydrationChargesLeft <= 0) return false;
    this.hydrationChargesLeft -= 1;
    this.hydrationTimer = 6.0;
    this.energy = Math.min(100, this.energy + 10);
    soundEngine.playHydration();
    this.spawnBurst(this.width * 0.5, this.height * 0.72, '#4cc9f0', 10);
    this.pushHud(true);
    return true;
  }

  usePowder(): boolean {
    if (this.paused || this.finished) return false;
    if (this.powderLeft <= 0) return false;
    this.powderLeft -= 1;
    this.powderUsed += 1;
    this.energy = Math.min(100, this.energy + 18);
    this.boostTimer = Math.max(this.boostTimer, 3.0);
    this.boostStrength = Math.max(this.boostStrength, 0.14);
    soundEngine.playBoost(false);
    this.spawnBurst(this.width * 0.5, this.height * 0.72, '#e9c46a', 12);
    this.pushHud(true);
    return true;
  }

  useGel(): boolean {
    if (this.paused || this.finished) return false;
    if (this.gelLeft <= 0) return false;
    this.gelLeft -= 1;
    this.gelUsed += 1;
    this.energy = Math.min(100, this.energy + 34);
    this.boostTimer = Math.max(this.boostTimer, 4.5);
    this.boostStrength = Math.max(this.boostStrength, 0.28);
    soundEngine.playBoost(true);
    this.spawnBurst(this.width * 0.5, this.height * 0.72, '#f4a261', 18);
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

  private spawnBurst(x: number, y: number, color: string, count: number) {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const angle = Math.random() * Math.PI * 2;
      const speed = 45 + Math.random() * 140;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 40;
      p.life = 0;
      p.maxLife = 0.25 + Math.random() * 0.32;
      p.size = 2.5 + Math.random() * 4;
      p.color = color;
    }
  }

  private spawnFootParticle(terrain: TerrainType) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    const screenPlayerX = this.width * 0.5 + this.playerX * (this.width * 0.29);
    const footY = this.height * 0.785;
    p.active = true;
    p.x = screenPlayerX + (Math.random() - 0.5) * 18;
    p.y = footY + (Math.random() - 0.5) * 6;
    p.vx = (Math.random() - 0.5) * 32;
    p.vy = 18 + Math.random() * 35;
    p.life = 0;
    p.maxLife = 0.28 + Math.random() * 0.16;
    p.size = 2.5 + Math.random() * 3;
    p.color = terrain === 'neige' ? '#ffffff' : terrain === 'route' ? '#adb5bd' : terrain === 'roche' ? '#b0a79b' : '#8b6f4e';
  }

  private update(dt: number) {
    // Decay visual effects in real dt even during micro hitstop
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.8);
    this.bumpFlash = Math.max(0, this.bumpFlash - dt * 3.2);
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.updateParticles(dt);
      return;
    }

    this.elapsedSeconds += dt;

    // Effort keyboard adjust
    if (this.effortUpHeld) this.effort = Math.min(100, this.effort + dt * 58);
    if (this.effortDownHeld) this.effort = Math.max(0, this.effort - dt * 58);

    // Steering with crisp damping
    const steerInput = (this.steerRightHeld ? 1 : 0) - (this.steerLeftHeld ? 1 : 0);
    const focusAgility = 1 + (this.character.mental.concentre / 20) * 0.22;
    if (steerInput !== 0) {
      this.playerVx += steerInput * 5.8 * focusAgility * dt;
    } else {
      this.playerVx *= Math.pow(0.002, dt);
    }
    this.playerVx = Math.max(-2.1, Math.min(2.1, this.playerVx));
    this.playerX += this.playerVx * dt;

    // Subtle centrifugal pull on sharp curves
    const seg = this.segments[this.getCurrentSegmentIndex()];
    this.playerX -= seg.curve * (this.speedKmh / 14) * 0.14 * dt;

    // Keep strictly inside the red/white race balisage
    if (this.playerX < -0.88) {
      this.playerX = -0.88;
      this.playerVx = Math.max(0, this.playerVx);
    } else if (this.playerX > 0.88) {
      this.playerX = 0.88;
      this.playerVx = Math.min(0, this.playerVx);
    }

    // Active consumables timers
    if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
    if (this.hydrationTimer > 0) this.hydrationTimer = Math.max(0, this.hydrationTimer - dt);

    const currentLane = this.getCurrentLane();
    const currentTerrain = seg.lanes[currentLane];

    const dyn = computeRunnerDynamics({
      character: this.character,
      inventory: this.inventory,
      effort: this.effort,
      energy: this.energy,
      terrain: currentTerrain,
      slope: seg.slope,
      raceDistanceKm: this.race.distanceKm,
      boostTimer: this.boostTimer,
      boostStrength: this.boostStrength,
      hydrationTimer: this.hydrationTimer,
    });

    this.speedKmh = dyn.speedKmh;
    this.energy = Math.max(0, Math.min(100, this.energy + dyn.energyDeltaPerSec * dt));

    // Advance player forward
    const normalizedRatio = this.speedKmh / 12.2;
    this.progress += this.targetBaseProgressPerSec * normalizedRatio * dt;

    // Stride sync to real speed
    this.stridePhase += dt * (this.speedKmh * 1.15);
    this.footstepAccum += dt * (this.speedKmh / 6.5);
    if (this.footstepAccum >= 1) {
      this.footstepAccum -= 1;
      soundEngine.playFootstep(currentTerrain);
      this.spawnFootParticle(currentTerrain);
    }

    // Update bots & collision avoidance
    for (let i = 0; i < this.bots.length; i++) {
      const b = this.bots[i];
      b.progress += b.speedBase * (0.94 + Math.sin(this.elapsedSeconds * 0.4 + b.id) * 0.08) * dt;
      b.stridePhase += dt * (b.speedBase * this.race.durationSeconds * 12.5);

      b.laneTimer -= dt;
      if (b.laneTimer <= 0) {
        b.laneTimer = 2.0 + Math.random() * 4.0;
        const choice = Math.floor(Math.random() * 3);
        b.targetLaneX = (choice === 0 ? -0.66 : choice === 1 ? 0 : 0.66) + (Math.random() - 0.5) * 0.14;
      }
      b.laneX += (b.targetLaneX - b.laneX) * Math.min(1, dt * 1.8);

      // Solid bump check: cannot run straight through another participant!
      const dz = b.progress - this.progress;
      const dx = b.laneX - this.playerX;
      if (dz > -0.0028 && dz < 0.0052 && Math.abs(dx) < 0.24 && this.bumpCooldown <= 0) {
        const pushDir = this.playerX >= b.laneX ? 1 : -1;
        this.playerVx = pushDir * 1.55;
        this.playerX = Math.max(-0.86, Math.min(0.86, this.playerX + pushDir * 0.08));
        this.progress = Math.max(0, this.progress - 0.0012);
        this.energy = Math.max(0, this.energy - 1.8);
        this.bumpCooldown = 0.55;
        this.bumpFlash = 1;
        this.shakeTrauma = 0.48;
        this.hitstopTimer = 0.035;
        soundEngine.playBump();
        this.spawnBurst(
          this.width * 0.5 + this.playerX * (this.width * 0.28),
          this.height * 0.72,
          '#d9532f',
          12,
        );
      }
    }

    this.updateParticles(dt);

    // Check finish line
    if (this.progress >= 1.0) {
      this.progress = 1.0;
      this.finished = true;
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

  private updateParticles(dt: number) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
    }
  }

  private pushHud(force: boolean) {
    if (!force && !this.running) return;
    const seg = this.segments[this.getCurrentSegmentIndex()];
    const currentLane = this.getCurrentLane();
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
      slope: seg.slope,
      isWalking: this.effort <= 15,
      boostTimer: this.boostTimer,
      hydrationTimer: this.hydrationTimer,
      hydrationChargesLeft: this.hydrationChargesLeft,
      hydrationMaxCharges: this.hydrationMaxCharges,
      powderLeft: this.powderLeft,
      gelLeft: this.gelLeft,
      bumpedFlash: this.bumpFlash,
    });
  }

  private render() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    const segIdx = this.getCurrentSegmentIndex();
    const curSeg = this.segments[segIdx];
    const slopeShift = curSeg.slope * (h * 0.08);
    const horizonY = h * 0.42 + slopeShift;

    // Camera trauma shake
    const shakeAmt = this.shakeTrauma * this.shakeTrauma * 10;
    const shakeX = shakeAmt > 0.1 ? (Math.random() - 0.5) * shakeAmt : 0;
    const shakeY = shakeAmt > 0.1 ? (Math.random() - 0.5) * shakeAmt : 0;

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 1. Sky + Photorealistic Biome Backdrop with curve parallax
    this.drawBackdrop(ctx, w, h, horizonY, curSeg.curve);

    // 2. Ground base fill below horizon
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    if (this.race.biome === 'village') {
      groundGrad.addColorStop(0, '#627c47');
      groundGrad.addColorStop(1, '#364d29');
    } else if (this.race.biome === 'forest') {
      groundGrad.addColorStop(0, '#3e5432');
      groundGrad.addColorStop(1, '#1e2e19');
    } else {
      groundGrad.addColorStop(0, '#8d969d');
      groundGrad.addColorStop(1, '#585f65');
    }
    ctx.fillStyle = groundGrad;
    ctx.fillRect(-16, horizonY - 2, w + 32, h - horizonY + 32);

    // 3. Perspective Track Segments (back to front)
    const totalSegs = this.segments.length;
    const exactPos = Math.max(0, this.progress) * totalSegs;
    const baseIdx = Math.floor(exactPos);
    const frac = exactPos - baseIdx;

    interface ProjPoint {
      x: number;
      y: number;
      halfW: number;
      scale: number;
      seg: RaceSegment;
      idx: number;
    }

    const projected: ProjPoint[] = [];
    let curveAccum = 0;
    let dxAccum = 0;
    let yAccum = 0;

    for (let i = 0; i < DRAW_DISTANCE; i++) {
      const idx = Math.min(totalSegs - 1, baseIdx + i);
      const seg = this.segments[idx];
      const z = i + 1 - frac;
      const scale = CAMERA_DEPTH / Math.max(0.35, z * 0.26);

      curveAccum += seg.curve * 0.045;
      dxAccum += curveAccum * scale * w * 0.22;
      yAccum += seg.slope * 0.16;

      const screenX = w * 0.5 - this.playerX * scale * w * 0.19 + dxAccum;
      const screenY = horizonY + scale * (h - horizonY) * 0.55 - yAccum * scale * h * 0.06;
      const halfW = Math.min(w * 0.85, scale * w * 0.36);

      projected.push({
        x: screenX,
        y: Math.min(h + 60, Math.max(horizonY - 30, screenY)),
        halfW,
        scale,
        seg,
        idx,
      });
    }

    // Draw strips back-to-front
    for (let i = projected.length - 1; i > 0; i--) {
      const far = projected[i];
      const near = projected[i - 1];
      if (near.y <= far.y + 0.2) continue;

      const isAlt = far.idx % 2 === 0;
      const seg = far.seg;
      const shH = near.y - far.y;

      // Subtle, natural terrain shoulder bands (no harsh retro zebra striping)
      ctx.fillStyle = this.race.biome === 'village'
        ? (isAlt ? '#4e6c37' : '#4a6634')
        : this.race.biome === 'forest'
          ? (isAlt ? '#2c4123' : '#283c20')
          : (isAlt ? '#7c848b' : '#767e85');
      ctx.fillRect(0, far.y, w, shH + 1);

      // Soft natural ground variation (organic pebbles / alpine tufts / snow patches)
      if (shH > 2.2) {
        const seedL = ((far.idx * 73) % 97) / 97;
        const seedR = ((far.idx * 131 + 19) % 97) / 97;
        for (let s = 0; s < 3; s++) {
          const tL = 1.24 + ((seedL * 3.1 + s * 0.87) % 1.45);
          const tR = 1.24 + ((seedR * 3.1 + s * 0.93) % 1.45);
          const sxL = far.x - far.halfW * tL;
          const sxR = far.x + far.halfW * tR;
          const py = far.y + shH * (0.28 + ((s * 37 + far.idx * 11) % 45) / 100);
          const rx = Math.max(2.5, far.scale * (11 + (s % 2) * 7));
          const ry = Math.max(1.2, Math.min(shH * 0.42, far.scale * 4.5));

          if (this.race.biome === 'alpine') {
            ctx.fillStyle = s === 0 ? 'rgba(232,240,247,0.38)' : 'rgba(66,73,79,0.28)';
          } else if (this.race.biome === 'forest') {
            ctx.fillStyle = s === 0 ? 'rgba(22,38,18,0.32)' : 'rgba(116,89,58,0.22)';
          } else {
            ctx.fillStyle = s === 0 ? 'rgba(112,146,72,0.32)' : 'rgba(62,88,42,0.24)';
          }
          ctx.beginPath();
          ctx.ellipse(sxL, py, rx, ry, -0.06, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(sxR, py, rx * 0.9, ry, 0.06, 0, Math.PI * 2);
          ctx.fill();

          // Tiny meadow wildflower accents on village biome
          if (this.race.biome === 'village' && s === 1 && far.idx % 3 === 0 && far.scale > 0.2) {
            ctx.fillStyle = 'rgba(255,244,185,0.68)';
            ctx.beginPath();
            ctx.arc(sxL + rx * 0.2, py - ry * 0.3, Math.max(1, far.scale * 2.1), 0, Math.PI * 2);
            ctx.arc(sxR - rx * 0.2, py - ry * 0.3, Math.max(1, far.scale * 2.1), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Soft soil/rock verge hugging outside the balisage borders for grounded track integration
      const vergeWFar = Math.max(5, far.halfW * 0.14);
      const vergeWNear = Math.max(7, near.halfW * 0.14);
      ctx.fillStyle = this.race.biome === 'alpine' ? 'rgba(52,58,64,0.35)' : 'rgba(34,42,26,0.34)';
      ctx.beginPath();
      ctx.moveTo(far.x - far.halfW - vergeWFar, far.y);
      ctx.lineTo(far.x - far.halfW, far.y);
      ctx.lineTo(near.x - near.halfW, near.y);
      ctx.lineTo(near.x - near.halfW - vergeWNear, near.y);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(far.x + far.halfW, far.y);
      ctx.lineTo(far.x + far.halfW + vergeWFar, far.y);
      ctx.lineTo(near.x + near.halfW + vergeWNear, near.y);
      ctx.lineTo(near.x + near.halfW, near.y);
      ctx.closePath();
      ctx.fill();

      // Draw 3 asymmetric terrain lanes with unmistakable realistic procedural textures!
      const laneOffsets = [-1, -1 / 3, 1 / 3, 1];
      for (let l = 0; l < 3; l++) {
        const terrain = seg.lanes[l];
        const x0F = far.x + far.halfW * laneOffsets[l];
        const x1F = far.x + far.halfW * laneOffsets[l + 1];
        const x0N = near.x + near.halfW * laneOffsets[l];
        const x1N = near.x + near.halfW * laneOffsets[l + 1];

        this.drawTerrainLaneSurface(ctx, terrain, x0F, x1F, x0N, x1N, far.y, near.y, far.idx, l, far.scale);
      }

      // Crisp bevelled lane separators (subtle recessed edge between different terrain surfaces)
      ctx.lineWidth = Math.max(1, far.scale * 2.4);
      for (let sepIdx = 0; sepIdx < 2; sepIdx++) {
        const fracLine = sepIdx === 0 ? -1 / 3 : 1 / 3;
        const diff = seg.lanes[sepIdx] !== seg.lanes[sepIdx + 1];
        ctx.strokeStyle = diff ? 'rgba(17,23,26,0.42)' : 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.moveTo(far.x + far.halfW * fracLine, far.y);
        ctx.lineTo(near.x + near.halfW * fracLine, near.y);
        ctx.stroke();
        if (diff) {
          ctx.strokeStyle = 'rgba(255,255,255,0.25)';
          ctx.beginPath();
          ctx.moveTo(far.x + far.halfW * fracLine + 1.5, far.y);
          ctx.lineTo(near.x + near.halfW * fracLine + 1.5, near.y);
          ctx.stroke();
        }
      }

      // Red & white Trail Balisage borders
      const stripeWFar = Math.max(3, far.halfW * 0.055);
      const stripeWNear = Math.max(4, near.halfW * 0.055);
      ctx.fillStyle = isAlt ? '#d9532f' : '#f8f9fa';
      // Left border
      ctx.beginPath();
      ctx.moveTo(far.x - far.halfW - stripeWFar, far.y);
      ctx.lineTo(far.x - far.halfW, far.y);
      ctx.lineTo(near.x - near.halfW, near.y);
      ctx.lineTo(near.x - near.halfW - stripeWNear, near.y);
      ctx.closePath();
      ctx.fill();
      // Right border
      ctx.beginPath();
      ctx.moveTo(far.x + far.halfW, far.y);
      ctx.lineTo(far.x + far.halfW + stripeWFar, far.y);
      ctx.lineTo(near.x + near.halfW + stripeWNear, near.y);
      ctx.lineTo(near.x + near.halfW, near.y);
      ctx.closePath();
      ctx.fill();

      // Finish line checker near end
      if (far.idx >= totalSegs - 3) {
        const numChecks = 12;
        for (let c = 0; c < numChecks; c++) {
          ctx.fillStyle = c % 2 === 0 ? '#11171a' : '#ffffff';
          const f0 = -1 + (2 * c) / numChecks;
          const f1 = -1 + (2 * (c + 1)) / numChecks;
          ctx.beginPath();
          ctx.moveTo(far.x + far.halfW * f0, far.y);
          ctx.lineTo(far.x + far.halfW * f1, far.y);
          ctx.lineTo(near.x + near.halfW * f1, near.y);
          ctx.lineTo(near.x + near.halfW * f0, near.y);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Draw roadside props
      if (seg.propLeft) {
        this.drawProp(ctx, seg.propLeft, far.x - far.halfW * 1.24, far.y, far.scale, -1);
      }
      if (seg.propRight) {
        this.drawProp(ctx, seg.propRight, far.x + far.halfW * 1.24, far.y, far.scale, 1);
      }

      // Balisage stake poles + fluttering rubalise ribbon every 2 segments
      if (far.idx % 2 === 0 && far.scale > 0.07) {
        const poleH = far.scale * 22;
        const nearPoleH = near.scale * 22;
        const lxF = far.x - far.halfW * 1.04;
        const rxF = far.x + far.halfW * 1.04;
        const lxN = near.x - near.halfW * 1.04;
        const rxN = near.x + near.halfW * 1.04;

        ctx.strokeStyle = isAlt ? 'rgba(217,83,47,0.78)' : 'rgba(255,255,255,0.82)';
        ctx.lineWidth = Math.max(1, far.scale * 2.4);
        ctx.beginPath();
        ctx.moveTo(lxF, far.y - poleH * 0.72);
        ctx.lineTo(lxN, near.y - nearPoleH * 0.72);
        ctx.moveTo(rxF, far.y - poleH * 0.72);
        ctx.lineTo(rxN, near.y - nearPoleH * 0.72);
        ctx.stroke();

        ctx.fillStyle = '#e63946';
        ctx.fillRect(lxF - 1.5, far.y - poleH, 3, poleH);
        ctx.fillRect(rxF - 1.5, far.y - poleH, 3, poleH);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(lxF - 1.5, far.y - poleH * 0.65, 3, poleH * 0.25);
        ctx.fillRect(rxF - 1.5, far.y - poleH * 0.65, 3, poleH * 0.25);
      }

      // Draw checkpoint / finish arch
      if (far.idx === totalSegs - 2) {
        this.drawArch(ctx, far.x, far.y, far.halfW, far.scale, 'ARRIVÉE', '#d9532f');
      } else if (seg.hasCheckpoint) {
        const km = Math.round((far.idx / totalSegs) * this.race.distanceKm);
        this.drawArch(ctx, far.x, far.y, far.halfW, far.scale, `KM ${km}`, '#1f5c43');
      }

      // Sleek non-overlapping terrain lane badges placed cleanly ahead of the player (never behind their head)
      if ((i === 7 || i === 12) && far.scale > 0.16) {
        const laneW = (near.halfW * 2) / 3;
        for (let l = 0; l < 3; l++) {
          const terrain = seg.lanes[l];
          const lx = far.x + far.halfW * ((l - 1) * 0.667);
          const ly = far.y + (near.y - far.y) * 0.5;
          const prevLane = i < projected.length - 1 ? projected[i + 1]?.seg.lanes[l] : null;
          // Show at i=7 always for clear reading; show at i=12 only when terrain transitions
          if (i === 7 || prevLane !== terrain) {
            this.drawTerrainLaneBadge(
              ctx,
              lx,
              ly,
              terrain,
              Math.min(0.95, far.scale * 1.45),
              laneW * 0.78,
            );
          }
        }
      }
    }

    // 4. Draw Bots sorted by distance (farthest first)
    const visibleBots = this.bots
      .map((b) => ({ bot: b, relZ: (b.progress - this.progress) * totalSegs }))
      .filter((item) => item.relZ > -0.8 && item.relZ < DRAW_DISTANCE - 1)
      .sort((a, b) => b.relZ - a.relZ);

    for (const item of visibleBots) {
      const idxF = Math.max(0, Math.min(projected.length - 1, Math.round(item.relZ)));
      const p = projected[idxF];
      if (!p) continue;
      const bx = p.x + item.bot.laneX * p.halfW * 0.88;
      const by = p.y;
      const playerScale = Math.min(1.16, (w / 360) * 0.92);
      const buildFactor = 0.94 + (item.bot.id % 3) * 0.05;
      const scale = Math.max(0.18, Math.min(playerScale * 0.94, p.scale * 0.85 * buildFactor));
      this.drawRunnerSprite(ctx, bx, by, scale, {
        jersey: item.bot.jersey,
        shorts: item.bot.shorts,
        phase: item.bot.stridePhase,
        isPlayer: false,
        hasPack: this.race.distanceKm >= 12 || item.bot.id % 3 === 0,
        isVestPack: item.bot.id % 2 === 0,
        bibText: String(item.bot.bib),
        skinColor: item.bot.skinColor,
        skinShade: item.bot.skinShade,
        hairColor: item.bot.hairColor,
        longHair: item.bot.longHair,
        hatColor: item.bot.hatColor,
        shoeAccent: item.bot.shoeAccent,
      });
    }

    // 5. Subtle atmospheric horizon mist line
    const mistGrad = ctx.createLinearGradient(0, horizonY - 18, 0, horizonY + 26);
    mistGrad.addColorStop(0, 'rgba(255,255,255,0)');
    mistGrad.addColorStop(0.5, 'rgba(244,245,246,0.22)');
    mistGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, horizonY - 18, w, 44);

    // 6. Player Runner Sprite (always crisp in lower center-front view!)
    const playerScreenX = w * 0.5 + this.playerX * (w * 0.25);
    const playerScreenY = h * 0.77;
    const isBoosted = this.boostTimer > 0;
    const isHydrated = this.hydrationTimer > 0;
    this.drawRunnerSprite(ctx, playerScreenX, playerScreenY, Math.min(1.22, w / 360 * 0.94), {
      jersey: '#d9532f',
      shorts: '#12181c',
      phase: this.stridePhase,
      isPlayer: true,
      hasPack: Boolean(this.inventory.equippedHydrationId),
      isVestPack: Boolean(this.inventory.equippedHydrationId?.includes('vest')),
      hasHeadphones: this.inventory.hasHeadphones,
      hasWatch: this.inventory.hasGpsWatch,
      bibText: '1',
      boosted: isBoosted,
      hydrated: isHydrated,
      walking: this.effort <= 15,
      skinColor: '#e4b393',
      skinShade: '#c68f6d',
      hairColor: this.character.sex === 'femme' ? '#3a2417' : '#231b17',
      longHair: this.character.sex === 'femme',
      hatColor: null,
      shoeAccent: this.inventory.equippedShoesId === 'shoe_apex_400'
        ? '#eab308'
        : this.inventory.equippedShoesId === 'shoe_carbon_260'
          ? '#38bdf8'
          : '#d9532f',
    });

    // 7. Particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = 1 - p.life / p.maxLife;
      ctx.globalAlpha = Math.max(0, alpha * 0.85);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 8. Low-energy / bump peripheral vignette
    if (this.bumpFlash > 0.05) {
      ctx.strokeStyle = `rgba(217,83,47,${this.bumpFlash * 0.55})`;
      ctx.lineWidth = 18;
      ctx.strokeRect(0, 0, w, h);
    } else if (this.energy < 22) {
      const pulse = 0.2 + Math.sin(this.elapsedSeconds * 5) * 0.08;
      const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.25, w * 0.5, h * 0.5, w * 0.72);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(185,28,28,${pulse})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    horizonY: number,
    curve: number,
  ) {
    const bgH = Math.max(120, horizonY + 28);
    const groundTint =
      this.race.biome === 'village'
        ? '#556e3f'
        : this.race.biome === 'forest'
          ? '#344a2a'
          : '#7d878f';
    if (this.backdropLoaded) {
      const img = this.backdropImg;
      const imgRatio = img.width / Math.max(1, img.height);
      const drawW = Math.max(w * 1.24, bgH * imgRatio * 1.06);
      const drawH = Math.max(bgH * 1.28, drawW / imgRatio);
      const parallaxOffset = -curve * (w * 0.08) - this.playerX * 22;
      const x = (w - drawW) * 0.5 + parallaxOffset;
      // Frame sky & distant alpine valley cleanly while covering the very top edge (y <= 0)
      const y = Math.min(0, bgH - drawH * 0.68);
      ctx.drawImage(img, x, y, drawW, drawH);

      // Soft top daylight scrim for HUD legibility
      const topScrim = ctx.createLinearGradient(0, 0, 0, bgH * 0.45);
      topScrim.addColorStop(0, 'rgba(17,23,26,0.45)');
      topScrim.addColorStop(1, 'rgba(17,23,26,0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, w, bgH * 0.45);

      // Seamless atmospheric blend over the lower 28% of the photo into ground horizon
      const seamH = Math.max(58, bgH * 0.3);
      const seamGrad = ctx.createLinearGradient(0, horizonY - seamH, 0, horizonY + 12);
      seamGrad.addColorStop(0, 'rgba(255,255,255,0)');
      seamGrad.addColorStop(0.55, this.race.biome === 'alpine' ? 'rgba(210,220,228,0.48)' : 'rgba(212,222,208,0.45)');
      seamGrad.addColorStop(1, groundTint);
      ctx.fillStyle = seamGrad;
      ctx.fillRect(0, horizonY - seamH, w, seamH + 14);
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, bgH);
      sky.addColorStop(0, '#5d86a8');
      sky.addColorStop(1, '#dce6ec');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, bgH);
    }
  }

  private drawProp(
    ctx: CanvasRenderingContext2D,
    kind: NonNullable<RaceSegment['propLeft']>,
    x: number,
    y: number,
    scale: number,
    side: -1 | 1,
  ) {
    const s = Math.max(0.15, Math.min(2.2, scale * 1.35));
    ctx.save();
    ctx.translate(x, y);

    if (kind === 'tree') {
      // Soft ambient directional shadow
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(-7 * s, 1 * s, 21 * s, 5.5 * s, -0.05, 0, Math.PI * 2);
      ctx.fill();
      // Rounded bark trunk
      const trunkG = ctx.createLinearGradient(-4 * s, 0, 4 * s, 0);
      trunkG.addColorStop(0, '#362317');
      trunkG.addColorStop(0.6, '#5c3d2a');
      trunkG.addColorStop(1, '#755138');
      ctx.fillStyle = trunkG;
      ctx.fillRect(-3.6 * s, -17 * s, 7.2 * s, 17 * s);
      // Organic alpine spruce tiers with scalloped boughs
      const tiers = [
        { y: -11, w: 25, h: 24, c: '#1a3521', hi: '#2c5b38' },
        { y: -25, w: 20, h: 22, c: '#204128', hi: '#376c45' },
        { y: -39, w: 14, h: 19, c: '#285233', hi: '#448254' },
        { y: -51, w: 8, h: 13, c: '#30613c', hi: '#529963' },
      ];
      for (const t of tiers) {
        ctx.fillStyle = t.c;
        ctx.beginPath();
        ctx.moveTo(0, (t.y - t.h) * s);
        ctx.quadraticCurveTo(-t.w * 0.6 * s, (t.y - t.h * 0.3) * s, -t.w * s, t.y * s);
        ctx.quadraticCurveTo(-t.w * 0.4 * s, (t.y + 4) * s, 0, (t.y + 2) * s);
        ctx.quadraticCurveTo(t.w * 0.4 * s, (t.y + 4) * s, t.w * s, t.y * s);
        ctx.quadraticCurveTo(t.w * 0.6 * s, (t.y - t.h * 0.3) * s, 0, (t.y - t.h) * s);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = t.hi;
        ctx.beginPath();
        ctx.moveTo(0, (t.y - t.h) * s);
        ctx.quadraticCurveTo(t.w * 0.6 * s, (t.y - t.h * 0.3) * s, t.w * s, t.y * s);
        ctx.quadraticCurveTo(t.w * 0.35 * s, (t.y + 3) * s, 0, (t.y + 1.5) * s);
        ctx.closePath();
        ctx.fill();
        // Snow-dusted pine tips on alpine races
        if (this.race.biome === 'alpine') {
          ctx.fillStyle = 'rgba(235,244,250,0.72)';
          ctx.beginPath();
          ctx.moveTo(0, (t.y - t.h) * s);
          ctx.quadraticCurveTo(t.w * 0.35 * s, (t.y - t.h * 0.52) * s, t.w * 0.58 * s, (t.y - t.h * 0.25) * s);
          ctx.quadraticCurveTo(t.w * 0.1 * s, (t.y - t.h * 0.32) * s, -t.w * 0.35 * s, (t.y - t.h * 0.35) * s);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (kind === 'rock') {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(-4 * s, 1 * s, 26 * s, 5.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // Multi-stone alpine boulder cluster
      ctx.fillStyle = '#53514d';
      ctx.beginPath();
      ctx.moveTo(-24 * s, 0);
      ctx.lineTo(-17 * s, -15 * s);
      ctx.lineTo(-2 * s, -25 * s);
      ctx.lineTo(18 * s, -16 * s);
      ctx.lineTo(25 * s, 0);
      ctx.closePath();
      ctx.fill();
      // Mid-tone lit upper slope
      ctx.fillStyle = '#8b8780';
      ctx.beginPath();
      ctx.moveTo(-17 * s, -15 * s);
      ctx.lineTo(-2 * s, -25 * s);
      ctx.lineTo(18 * s, -16 * s);
      ctx.lineTo(6 * s, -6 * s);
      ctx.lineTo(-8 * s, -9 * s);
      ctx.closePath();
      ctx.fill();
      // Bright sunward edge
      ctx.fillStyle = '#aba69e';
      ctx.beginPath();
      ctx.moveTo(-2 * s, -25 * s);
      ctx.lineTo(18 * s, -16 * s);
      ctx.lineTo(12 * s, -11 * s);
      ctx.lineTo(-1 * s, -16 * s);
      ctx.closePath();
      ctx.fill();
      // Cap: snow in alpine, moss elsewhere
      ctx.fillStyle = this.race.biome === 'alpine' ? '#edf4f8' : '#587042';
      ctx.beginPath();
      ctx.moveTo(-11 * s, -17 * s);
      ctx.lineTo(-2 * s, -25 * s);
      ctx.lineTo(12 * s, -18 * s);
      ctx.lineTo(2 * s, -15 * s);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'snow') {
      ctx.fillStyle = 'rgba(92,126,154,0.34)';
      ctx.beginPath();
      ctx.ellipse(2 * s, 0, 32 * s, 6 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      const sg = ctx.createLinearGradient(0, -14 * s, 0, 0);
      sg.addColorStop(0, '#f8fbfe');
      sg.addColorStop(0.65, '#dfeaf2');
      sg.addColorStop(1, '#bcceda');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(-30 * s, 0);
      ctx.quadraticCurveTo(-18 * s, -14 * s, -2 * s, -11 * s);
      ctx.quadraticCurveTo(14 * s, -13 * s, 30 * s, 0);
      ctx.closePath();
      ctx.fill();
    } else if (kind === 'chalet') {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(-6 * s, 1 * s, 37 * s, 6.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // Stone plinth base with subtle masonry
      ctx.fillStyle = '#9e978c';
      ctx.fillRect(-26 * s, -14 * s, 52 * s, 14 * s);
      ctx.fillStyle = '#857e74';
      ctx.fillRect(-26 * s, -14 * s, 14 * s, 14 * s);
      // Warm weathered Savoyard timber upper floor
      const woodG = ctx.createLinearGradient(-26 * s, 0, 26 * s, 0);
      woodG.addColorStop(0, '#6e492e');
      woodG.addColorStop(0.45, '#966640');
      woodG.addColorStop(1, '#b07b50');
      ctx.fillStyle = woodG;
      ctx.fillRect(-26 * s, -32 * s, 52 * s, 18 * s);
      // Balcony with soft shadows and red geraniums
      ctx.fillStyle = '#53351f';
      ctx.fillRect(-30 * s, -19 * s, 60 * s, 4.2 * s);
      ctx.fillStyle = '#be3e30';
      ctx.fillRect(-16 * s, -21.2 * s, 7 * s, 2.6 * s);
      ctx.fillRect(9 * s, -21.2 * s, 7 * s, 2.6 * s);
      // Chimney
      ctx.fillStyle = '#6c7278';
      ctx.fillRect(14 * s, -52 * s, 7 * s, 14 * s);
      // Deep overhanging slate roof
      ctx.fillStyle = '#2d3338';
      ctx.beginPath();
      ctx.moveTo(-38 * s, -29 * s);
      ctx.lineTo(0, -56 * s);
      ctx.lineTo(38 * s, -29 * s);
      ctx.lineTo(28 * s, -29 * s);
      ctx.lineTo(-28 * s, -29 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#485159';
      ctx.beginPath();
      ctx.moveTo(0, -56 * s);
      ctx.lineTo(38 * s, -29 * s);
      ctx.lineTo(14 * s, -29 * s);
      ctx.closePath();
      ctx.fill();
      // Framed chalet windows (soft warm interior glow + muntins)
      const wins = [[-14, -27], [7, -27], [-11, -10], [5, -10]];
      for (const [wx, wy] of wins) {
        ctx.fillStyle = '#3d2817';
        ctx.fillRect((wx - 1) * s, (wy - 1) * s, 9 * s, 8.5 * s);
        ctx.fillStyle = '#f2d388';
        ctx.fillRect(wx * s, wy * s, 7 * s, 6.5 * s);
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(wx * s, wy * s, 3 * s, 2.8 * s);
      }
    } else if (kind === 'spectator') {
      // Natural cheering spectator wearing outdoor jacket & beanie
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 7.5 * s, 3 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      // Legs/trousers
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-3.6 * s, -11 * s, 2.8 * s, 11 * s);
      ctx.fillRect(0.8 * s, -11 * s, 2.8 * s, 11 * s);
      // Shell jacket
      ctx.fillStyle = side < 0 ? '#2b6787' : '#b8532a';
      ctx.beginPath();
      ctx.roundRect(-5.4 * s, -24 * s, 10.8 * s, 14 * s, 3 * s);
      ctx.fill();
      // Raised cheering arm
      ctx.strokeStyle = side < 0 ? '#2b6787' : '#b8532a';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.8, 2.8 * s);
      ctx.beginPath();
      ctx.moveTo(side * 4 * s, -21 * s);
      ctx.lineTo(side * 8.5 * s, -30 * s);
      ctx.stroke();
      // Head + alpine beanie
      ctx.fillStyle = '#e5b89b';
      ctx.beginPath();
      ctx.arc(0, -28 * s, 4.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = side < 0 ? '#d9532f' : '#1f5c43';
      ctx.beginPath();
      ctx.arc(0, -29.2 * s, 4.4 * s, Math.PI, 0);
      ctx.fill();
    } else if (kind === 'sign') {
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 6 * s, 2.2 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5c3c28';
      ctx.fillRect(-2 * s, -28 * s, 4 * s, 28 * s);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.roundRect(-14 * s, -31 * s, 28 * s, 11 * s, 2 * s);
      ctx.fill();
      ctx.fillStyle = '#d9532f';
      ctx.fillRect(-14 * s, -31 * s, 6 * s, 11 * s);
    }

    ctx.restore();
  }

  private drawArch(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    halfW: number,
    scale: number,
    label: string,
    color: string,
  ) {
    if (scale < 0.08) return;
    const archH = Math.max(24, scale * 115);
    const pillarW = Math.max(5, scale * 14);
    ctx.save();
    ctx.fillStyle = '#11171a';
    ctx.fillRect(x - halfW - pillarW * 0.5, y - archH, pillarW, archH);
    ctx.fillRect(x + halfW - pillarW * 0.5, y - archH, pillarW, archH);

    // Top banner
    const bannerH = Math.max(14, scale * 30);
    ctx.fillStyle = color;
    ctx.fillRect(x - halfW - pillarW * 0.5, y - archH - bannerH * 0.35, halfW * 2 + pillarW, bannerH);

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.max(10, Math.round(scale * 22))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y - archH + bannerH * 0.15);
    ctx.restore();
  }

  /**
   * Draws unmistakable realistic procedural surface textures mapped strictly in perspective UV space
   * for each of the 7 trail terrains (zero skew, zero retro stripe artifacts).
   */
  private drawTerrainLaneSurface(
    ctx: CanvasRenderingContext2D,
    terrain: TerrainType,
    x0F: number,
    x1F: number,
    x0N: number,
    x1N: number,
    yF: number,
    yN: number,
    segIdx: number,
    laneIdx: number,
    scale: number,
  ) {
    const isAlt = segIdx % 2 === 0;
    const h = yN - yF;
    const seed = (segIdx * 131 + laneIdx * 977) >>> 0;

    // Perspective bilinear UV helper: u in [0..1] across lane width, v in [0..1] far -> near
    const uvX = (u: number, v: number) => {
      const top = x0F + (x1F - x0F) * u;
      const bot = x0N + (x1N - x0N) * u;
      return top + (bot - top) * v;
    };
    const uvY = (v: number) => yF + h * v;
    const wAt = (v: number) => (x1F - x0F) + ((x1N - x0N) - (x1F - x0F)) * v;

    // Deterministic pseudo-random in [0..1)
    const rand = (n: number) => {
      const s = Math.sin(seed * 0.173 + n * 12.9898) * 43758.5453;
      return s - Math.floor(s);
    };

    // 1. Base surface fill with subtle natural band variation (no harsh zebra contrast)
    ctx.beginPath();
    ctx.moveTo(x0F, yF);
    ctx.lineTo(x1F, yF);
    ctx.lineTo(x1N, yN);
    ctx.lineTo(x0N, yN);
    ctx.closePath();

    switch (terrain) {
      case 'route':
        ctx.fillStyle = isAlt ? '#454c53' : '#4b525a';
        break;
      case 'foret':
        ctx.fillStyle = isAlt ? '#4d3a27' : '#55402b';
        break;
      case 'roche':
        ctx.fillStyle = isAlt ? '#7a756c' : '#837d74';
        break;
      case 'neige':
        ctx.fillStyle = isAlt ? '#e2ecf3' : '#edf4f9';
        break;
      case 'montee':
        ctx.fillStyle = isAlt ? '#965c38' : '#9f643e';
        break;
      case 'descente':
        ctx.fillStyle = isAlt ? '#4e6c7a' : '#557584';
        break;
      case 'plaine':
        ctx.fillStyle = isAlt ? '#627f3c' : '#6a8942';
        break;
    }
    ctx.fill();

    // Only draw micro-detail when segment height is readable
    if (h < 2.2) return;

    ctx.save();
    ctx.clip();

    if (terrain === 'route') {
      // Subtle darker worn wheel-tracks along left & right third
      ctx.fillStyle = 'rgba(22, 26, 30, 0.22)';
      for (const uTrack of [0.28, 0.72]) {
        ctx.beginPath();
        ctx.moveTo(uvX(uTrack - 0.1, 0), yF);
        ctx.lineTo(uvX(uTrack + 0.1, 0), yF);
        ctx.lineTo(uvX(uTrack + 0.1, 1), yN);
        ctx.lineTo(uvX(uTrack - 0.1, 1), yN);
        ctx.closePath();
        ctx.fill();
      }
      // Crisp white dashed center line mapped in perspective
      if (isAlt) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.84)';
        ctx.beginPath();
        ctx.moveTo(uvX(0.455, 0.18), uvY(0.18));
        ctx.lineTo(uvX(0.545, 0.18), uvY(0.18));
        ctx.lineTo(uvX(0.545, 0.82), uvY(0.82));
        ctx.lineTo(uvX(0.455, 0.82), uvY(0.82));
        ctx.closePath();
        ctx.fill();
      }
      // Fine mineral asphalt aggregate
      for (let k = 0; k < 6; k++) {
        const u = 0.08 + rand(k) * 0.84;
        const v = 0.08 + rand(k + 20) * 0.84;
        ctx.fillStyle = k % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(20,24,28,0.18)';
        ctx.beginPath();
        ctx.arc(uvX(u, v), uvY(v), Math.max(0.8, scale * 1.4), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (terrain === 'foret') {
      // Soft mossy borders along edges of the forest singletrack
      ctx.fillStyle = 'rgba(42, 70, 32, 0.44)';
      ctx.beginPath();
      ctx.moveTo(uvX(0, 0), yF);
      ctx.lineTo(uvX(0.24, 0), yF);
      ctx.lineTo(uvX(0.24, 1), yN);
      ctx.lineTo(uvX(0, 1), yN);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(uvX(0.76, 0), yF);
      ctx.lineTo(uvX(1, 0), yF);
      ctx.lineTo(uvX(1, 1), yN);
      ctx.lineTo(uvX(0.76, 1), yN);
      ctx.closePath();
      ctx.fill();
      // Darker compacted damp earth center groove
      ctx.fillStyle = 'rgba(46, 30, 18, 0.34)';
      ctx.beginPath();
      ctx.moveTo(uvX(0.32, 0), yF);
      ctx.lineTo(uvX(0.68, 0), yF);
      ctx.lineTo(uvX(0.68, 1), yN);
      ctx.lineTo(uvX(0.32, 1), yN);
      ctx.closePath();
      ctx.fill();
      // Fallen copper pine needles
      ctx.strokeStyle = 'rgba(196, 138, 72, 0.56)';
      ctx.lineWidth = Math.max(0.9, scale * 1.3);
      for (let k = 0; k < 5; k++) {
        const u = 0.1 + rand(k) * 0.8;
        const v = 0.1 + rand(k + 15) * 0.8;
        const px = uvX(u, v);
        const py = uvY(v);
        ctx.beginPath();
        ctx.moveTo(px - 4 * scale, py);
        ctx.lineTo(px + 4.5 * scale, py + h * 0.1);
        ctx.stroke();
      }
      // Curved organic tree root crossing every 3rd segment
      if (segIdx % 3 === 0) {
        const vr = 0.52;
        ctx.strokeStyle = 'rgba(36, 22, 12, 0.72)';
        ctx.lineWidth = Math.max(1.4, scale * 2.8);
        ctx.beginPath();
        ctx.moveTo(uvX(0.06, vr), uvY(vr));
        ctx.quadraticCurveTo(uvX(0.48, vr - 0.18), uvY(vr - 0.18), uvX(0.94, vr + 0.08), uvY(vr + 0.08));
        ctx.stroke();
      }
    } else if (terrain === 'roche') {
      // Rugged alpine rockbed: subtle slate shadow washes + rounded/faceted stones with drop shadows
      ctx.fillStyle = 'rgba(54, 50, 44, 0.24)';
      ctx.beginPath();
      ctx.moveTo(uvX(0.22, 0), yF);
      ctx.lineTo(uvX(0.78, 0), yF);
      ctx.lineTo(uvX(0.78, 1), yN);
      ctx.lineTo(uvX(0.22, 1), yN);
      ctx.closePath();
      ctx.fill();
      for (let k = 0; k < 7; k++) {
        const u = 0.1 + rand(k) * 0.8;
        const v = 0.12 + rand(k + 33) * 0.76;
        const cx = uvX(u, v);
        const cy = uvY(v);
        const rw = Math.max(2.6, wAt(v) * (0.075 + rand(k + 55) * 0.075));
        const rh = Math.max(1.8, Math.min(h * 0.26, rw * 0.42));
        // Dark underside shadow
        ctx.fillStyle = 'rgba(42, 39, 35, 0.55)';
        ctx.beginPath();
        ctx.ellipse(cx - rw * 0.1, cy + rh * 0.35, rw, rh * 0.75, 0, 0, Math.PI * 2);
        ctx.fill();
        // Granite rock face
        ctx.fillStyle = k % 3 === 0 ? '#a9a297' : k % 3 === 1 ? '#6e6961' : '#968f84';
        ctx.beginPath();
        ctx.moveTo(cx - rw, cy);
        ctx.lineTo(cx - rw * 0.45, cy - rh * 0.9);
        ctx.lineTo(cx + rw * 0.55, cy - rh * 0.7);
        ctx.lineTo(cx + rw, cy + rh * 0.25);
        ctx.lineTo(cx + rw * 0.1, cy + rh * 0.55);
        ctx.closePath();
        ctx.fill();
        // Subtle sunlit upper rim
        ctx.fillStyle = 'rgba(244, 240, 234, 0.48)';
        ctx.beginPath();
        ctx.ellipse(cx + rw * 0.15, cy - rh * 0.38, rw * 0.42, rh * 0.22, -0.1, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (terrain === 'neige') {
      // Soft blue powdery drift banks on outer edges
      ctx.fillStyle = 'rgba(138, 178, 210, 0.3)';
      ctx.beginPath();
      ctx.moveTo(uvX(0, 0), yF);
      ctx.lineTo(uvX(0.18, 0), yF);
      ctx.lineTo(uvX(0.18, 1), yN);
      ctx.lineTo(uvX(0, 1), yN);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(uvX(0.82, 0), yF);
      ctx.lineTo(uvX(1, 0), yF);
      ctx.lineTo(uvX(1, 1), yN);
      ctx.lineTo(uvX(0.82, 1), yN);
      ctx.closePath();
      ctx.fill();
      // Twin sculpted compacted icy-blue boot tracks down the lane
      for (const uTrack of [0.38, 0.62]) {
        ctx.fillStyle = 'rgba(132, 172, 206, 0.44)';
        ctx.beginPath();
        ctx.moveTo(uvX(uTrack - 0.08, 0), yF);
        ctx.lineTo(uvX(uTrack + 0.08, 0), yF);
        ctx.lineTo(uvX(uTrack + 0.08, 1), yN);
        ctx.lineTo(uvX(uTrack - 0.08, 1), yN);
        ctx.closePath();
        ctx.fill();
      }
      // Subtle sun-lit snow sparkles & boot impressions
      for (let k = 0; k < 5; k++) {
        const u = 0.14 + rand(k) * 0.72;
        const v = 0.14 + rand(k + 29) * 0.72;
        ctx.fillStyle = k % 2 === 0 ? 'rgba(255,255,255,0.92)' : 'rgba(164,198,226,0.45)';
        ctx.beginPath();
        ctx.arc(uvX(u, v), uvY(v), Math.max(0.9, scale * 1.8), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (terrain === 'montee') {
      // Natural alpine dirt switchback with water-bar step & perspective-TRUE upward chevron!
      ctx.fillStyle = 'rgba(66, 36, 16, 0.24)';
      ctx.beginPath();
      ctx.moveTo(uvX(0.06, 0.8), uvY(0.8));
      ctx.lineTo(uvX(0.94, 0.8), uvY(0.8));
      ctx.lineTo(uvX(0.94, 0.94), uvY(0.94));
      ctx.lineTo(uvX(0.06, 0.94), uvY(0.94));
      ctx.closePath();
      ctx.fill();
      // Timber step bar top highlight
      ctx.fillStyle = 'rgba(120, 74, 42, 0.72)';
      ctx.beginPath();
      ctx.moveTo(uvX(0.08, 0.74), uvY(0.74));
      ctx.lineTo(uvX(0.92, 0.74), uvY(0.74));
      ctx.lineTo(uvX(0.92, 0.82), uvY(0.82));
      ctx.lineTo(uvX(0.08, 0.82), uvY(0.82));
      ctx.closePath();
      ctx.fill();
      // Crisp symmetric upward chevron in true perspective UV space (no skew!)
      ctx.strokeStyle = 'rgba(255, 228, 192, 0.78)';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.5, scale * 3.1);
      ctx.beginPath();
      ctx.moveTo(uvX(0.28, 0.62), uvY(0.62));
      ctx.lineTo(uvX(0.5, 0.24), uvY(0.24));
      ctx.lineTo(uvX(0.72, 0.62), uvY(0.62));
      ctx.stroke();
    } else if (terrain === 'descente') {
      // Cool slate scree gullies in perspective
      ctx.strokeStyle = 'rgba(28, 44, 52, 0.34)';
      ctx.lineWidth = Math.max(1, scale * 1.8);
      for (const uGully of [0.22, 0.78]) {
        ctx.beginPath();
        ctx.moveTo(uvX(uGully, 0), yF);
        ctx.lineTo(uvX(uGully, 1), yN);
        ctx.stroke();
      }
      // Loose sliding gravel specks
      for (let k = 0; k < 5; k++) {
        const u = 0.1 + rand(k) * 0.8;
        const v = 0.1 + rand(k + 41) * 0.8;
        ctx.fillStyle = k % 2 === 0 ? 'rgba(218, 232, 240, 0.34)' : 'rgba(34, 48, 56, 0.36)';
        ctx.beginPath();
        ctx.arc(uvX(u, v), uvY(v), Math.max(0.9, scale * 1.7), 0, Math.PI * 2);
        ctx.fill();
      }
      // Crisp symmetric downward chevron in true perspective UV space
      ctx.strokeStyle = 'rgba(208, 240, 252, 0.82)';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1.5, scale * 3.1);
      ctx.beginPath();
      ctx.moveTo(uvX(0.28, 0.28), uvY(0.28));
      ctx.lineTo(uvX(0.5, 0.68), uvY(0.68));
      ctx.lineTo(uvX(0.72, 0.28), uvY(0.28));
      ctx.stroke();
    } else if (terrain === 'plaine') {
      // Natural sunlit alpine meadow with worn warm-earth footpath down center
      ctx.fillStyle = 'rgba(148, 128, 86, 0.44)';
      ctx.beginPath();
      ctx.moveTo(uvX(0.28, 0), yF);
      ctx.lineTo(uvX(0.72, 0), yF);
      ctx.lineTo(uvX(0.72, 1), yN);
      ctx.lineTo(uvX(0.28, 1), yN);
      ctx.closePath();
      ctx.fill();
      // Subtle organic grass tufts on the outer shoulders (soft rounded blades)
      ctx.fillStyle = 'rgba(72, 108, 42, 0.45)';
      for (let k = 0; k < 4; k++) {
        const isLeft = k % 2 === 0;
        const u = isLeft ? 0.06 + rand(k) * 0.18 : 0.76 + rand(k) * 0.18;
        const v = 0.2 + rand(k + 19) * 0.6;
        ctx.beginPath();
        ctx.ellipse(uvX(u, v), uvY(v), Math.max(2, wAt(v) * 0.08), Math.max(1.2, h * 0.16), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Delicate meadow daisies
      if (segIdx % 2 === 0) {
        for (let k = 0; k < 2; k++) {
          const u = k === 0 ? 0.14 : 0.86;
          const v = 0.35 + rand(k + 7) * 0.3;
          ctx.fillStyle = 'rgba(255, 250, 210, 0.82)';
          ctx.beginPath();
          ctx.arc(uvX(u, v), uvY(v), Math.max(0.9, scale * 1.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  /**
   * Draws a sleek mini-plate with a recognizable terrain icon and short French label capped to lane width.
   */
  private drawTerrainLaneBadge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    terrain: TerrainType,
    s: number,
    maxW: number,
  ) {
    const meta = TERRAIN_META[terrain];
    const plateW = Math.max(28, Math.min(maxW, 42 * s));
    const plateH = Math.max(13, Math.min(18, 17 * s));
    const rs = plateW / 42;

    ctx.save();
    ctx.translate(x, y);

    ctx.fillStyle = 'rgba(17, 23, 26, 0.72)';
    ctx.beginPath();
    ctx.roundRect(-plateW * 0.5, -plateH * 0.5, plateW, plateH, 4 * rs);
    ctx.fill();
    ctx.strokeStyle = meta.accent;
    ctx.lineWidth = Math.max(1, 1.2 * rs);
    ctx.stroke();

    // Small painted terrain icon on left side
    const ix = -plateW * 0.31;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, 1.2 * rs);
    if (terrain === 'montee') {
      ctx.beginPath();
      ctx.moveTo(ix - 3 * rs, 2.2 * rs);
      ctx.lineTo(ix, -2.5 * rs);
      ctx.lineTo(ix + 3 * rs, 2.2 * rs);
      ctx.stroke();
    } else if (terrain === 'descente') {
      ctx.beginPath();
      ctx.moveTo(ix - 3 * rs, -2.2 * rs);
      ctx.lineTo(ix, 2.5 * rs);
      ctx.lineTo(ix + 3 * rs, -2.2 * rs);
      ctx.stroke();
    } else if (terrain === 'neige') {
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(ix, 0, 2.4 * rs, 0, Math.PI * 2);
      ctx.fill();
    } else if (terrain === 'roche') {
      ctx.fillStyle = '#d6d3d1';
      ctx.beginPath();
      ctx.moveTo(ix - 3 * rs, 2.2 * rs);
      ctx.lineTo(ix - 0.8 * rs, -2.6 * rs);
      ctx.lineTo(ix + 3 * rs, 2.2 * rs);
      ctx.closePath();
      ctx.fill();
    } else if (terrain === 'foret') {
      ctx.fillStyle = '#86efac';
      ctx.beginPath();
      ctx.moveTo(ix, -3 * rs);
      ctx.lineTo(ix - 2.8 * rs, 2.2 * rs);
      ctx.lineTo(ix + 2.8 * rs, 2.2 * rs);
      ctx.closePath();
      ctx.fill();
    } else if (terrain === 'route') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(ix - 0.9 * rs, -3 * rs, 1.8 * rs, 6 * rs);
    } else {
      ctx.fillStyle = '#bef264';
      ctx.beginPath();
      ctx.ellipse(ix, 0, 2.8 * rs, 1.8 * rs, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crisp label on right side
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.max(7.5, Math.round(9.8 * rs))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.short, -plateW * 0.14, 0.5 * rs);

    ctx.restore();
  }

  private drawRunnerSprite(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    scale: number,
    opts: {
      jersey: string;
      shorts: string;
      phase: number;
      isPlayer: boolean;
      hasPack?: boolean;
      isVestPack?: boolean;
      hasHeadphones?: boolean;
      hasWatch?: boolean;
      bibText: string;
      boosted?: boolean;
      hydrated?: boolean;
      walking?: boolean;
      skinColor?: string;
      skinShade?: string;
      hairColor?: string;
      longHair?: boolean;
      hatColor?: string | null;
      shoeAccent?: string;
    },
  ) {
    const stride = opts.walking ? 0.35 : 1;
    const sSin = Math.sin(opts.phase);
    const sCos = Math.cos(opts.phase);
    const legLiftL = Math.max(0, sSin) * 11.5 * scale * stride;
    const legLiftR = Math.max(0, -sSin) * 11.5 * scale * stride;
    const bob = Math.abs(sCos) * 4.4 * scale * stride;
    const hipShift = sSin * 1.6 * scale * stride;
    const shoulderTilt = -sSin * 2.4 * scale * stride;

    const skin = opts.skinColor ?? '#e2b192';
    const skinDark = opts.skinShade ?? '#be8564';
    const shoeAccent = opts.shoeAccent ?? '#d9532f';

    ctx.save();
    ctx.translate(x, y);

    // Boost / Hydration ground aura under player
    if (opts.isPlayer && (opts.boosted || opts.hydrated)) {
      ctx.strokeStyle = opts.boosted ? 'rgba(244,162,97,0.92)' : 'rgba(56,189,248,0.92)';
      ctx.lineWidth = 2.8 * scale;
      ctx.beginPath();
      ctx.ellipse(0, 2 * scale, 24 * scale, 7.5 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Soft elongated alpine morning-sun shadow + crisp contact shadow under feet
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(-7 * scale, 3 * scale, 19 * scale, 5.4 * scale, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 1.2 * scale, 11.5 * scale, 3.8 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    const by = -bob;

    // Anatomical rear-view leg using smooth tapered bezier forms (quad -> knee -> sculpted calf -> Achilles)
    const drawLeg = (side: -1 | 1, lift: number) => {
      const hipX = side * 5.8 * scale + hipShift;
      const hipY = by - 25.5 * scale;
      const kneeX = side * 6.4 * scale + hipShift * 0.55;
      const kneeY = by - 13.5 * scale - lift * 0.34;
      const calfY = by - 9.8 * scale - lift * 0.58;
      const ankleX = side * 6.2 * scale;
      const ankleY = by - 3.2 * scale - lift;

      const legGrad = ctx.createLinearGradient(hipX - 4 * scale, 0, hipX + 4 * scale, 0);
      legGrad.addColorStop(0, skinDark);
      legGrad.addColorStop(0.55, skin);
      legGrad.addColorStop(1, skinDark);
      ctx.fillStyle = legGrad;

      // Upper thigh
      ctx.beginPath();
      ctx.moveTo(hipX - 4.1 * scale, hipY);
      ctx.quadraticCurveTo(kneeX - 3.8 * scale, (hipY + kneeY) * 0.5, kneeX - 3.0 * scale, kneeY);
      ctx.lineTo(kneeX + 3.0 * scale, kneeY);
      ctx.quadraticCurveTo(kneeX + 3.8 * scale, (hipY + kneeY) * 0.5, hipX + 4.1 * scale, hipY);
      ctx.closePath();
      ctx.fill();

      // Sculpted calf muscle tapering smoothly to Achilles
      ctx.beginPath();
      ctx.moveTo(kneeX - 3.0 * scale, kneeY);
      ctx.quadraticCurveTo(kneeX - 3.8 * scale, calfY, ankleX - 1.9 * scale, ankleY - 1.5 * scale);
      ctx.lineTo(ankleX + 1.9 * scale, ankleY - 1.5 * scale);
      ctx.quadraticCurveTo(kneeX + 3.8 * scale, calfY, kneeX + 3.0 * scale, kneeY);
      ctx.closePath();
      ctx.fill();

      // Ankle crew trail sock
      ctx.fillStyle = '#edf2f7';
      ctx.beginPath();
      ctx.roundRect(ankleX - 2.3 * scale, ankleY - 4.4 * scale, 4.6 * scale, 4.2 * scale, 1.4 * scale);
      ctx.fill();
      ctx.fillStyle = shoeAccent;
      ctx.fillRect(ankleX - 2.2 * scale, ankleY - 4.0 * scale, 4.4 * scale, 1 * scale);

      // Detailed trail shoe (shows sculpted Vibram lugged outsole on heel lift!)
      const showSole = lift > 3.2 * scale;
      if (showSole) {
        ctx.fillStyle = '#1d242a';
        ctx.beginPath();
        ctx.roundRect(ankleX - 4.5 * scale, ankleY - 2.2 * scale, 9 * scale, 7.6 * scale, 3.2 * scale);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.roundRect(ankleX - 3.6 * scale, ankleY - 1.5 * scale, 7.2 * scale, 2.2 * scale, 1 * scale);
        ctx.fill();
        ctx.fillStyle = shoeAccent;
        ctx.fillRect(ankleX - 3.2 * scale, ankleY + 1.8 * scale, 6.4 * scale, 1.9 * scale);
        // Sculpted rubber tread lugs
        ctx.fillStyle = '#64748b';
        ctx.fillRect(ankleX - 3.4 * scale, ankleY + 0.3 * scale, 1.8 * scale, 0.9 * scale);
        ctx.fillRect(ankleX + 1.6 * scale, ankleY + 0.3 * scale, 1.8 * scale, 0.9 * scale);
        ctx.fillRect(ankleX - 1.2 * scale, ankleY + 4.1 * scale, 2.4 * scale, 0.9 * scale);
      } else {
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.ellipse(ankleX, ankleY + 0.9 * scale, 4.9 * scale, 2.9 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = shoeAccent;
        ctx.beginPath();
        ctx.roundRect(ankleX - 4.2 * scale, ankleY + 0.2 * scale, 8.4 * scale, 1.8 * scale, 0.9 * scale);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(ankleX - 4.4 * scale, ankleY + 2.0 * scale, 8.8 * scale, 1.6 * scale);
      }
    };

    if (sSin >= 0) {
      drawLeg(1, legLiftR);
      drawLeg(-1, legLiftL);
    } else {
      drawLeg(-1, legLiftL);
      drawLeg(1, legLiftR);
    }

    // Athletic trail shorts with rounded hip curve & shading
    const shortGrad = ctx.createLinearGradient(-12 * scale, 0, 12 * scale, 0);
    shortGrad.addColorStop(0, '#0f1418');
    shortGrad.addColorStop(0.55, opts.shorts);
    shortGrad.addColorStop(1, '#2b353e');
    ctx.fillStyle = shortGrad;
    ctx.beginPath();
    ctx.moveTo(-10.2 * scale + hipShift * 0.5, by - 32.5 * scale);
    ctx.quadraticCurveTo(0 + hipShift * 0.5, by - 34 * scale, 10.2 * scale + hipShift * 0.5, by - 32.5 * scale);
    ctx.quadraticCurveTo(12.2 * scale + hipShift * 0.35, by - 25 * scale, 11.4 * scale + hipShift * 0.3, by - 19 * scale);
    ctx.lineTo(2.2 * scale + hipShift * 0.3, by - 19 * scale);
    ctx.quadraticCurveTo(0 + hipShift * 0.3, by - 23.5 * scale, -2.2 * scale + hipShift * 0.3, by - 19 * scale);
    ctx.lineTo(-11.4 * scale + hipShift * 0.3, by - 19 * scale);
    ctx.quadraticCurveTo(-12.2 * scale + hipShift * 0.35, by - 25 * scale, -10.2 * scale + hipShift * 0.5, by - 32.5 * scale);
    ctx.closePath();
    ctx.fill();
    // Subtle reflective hem accents
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillRect(-10.6 * scale + hipShift * 0.3, by - 22.4 * scale, 1.3 * scale, 2.6 * scale);
    ctx.fillRect(9.3 * scale + hipShift * 0.3, by - 22.4 * scale, 1.3 * scale, 2.6 * scale);

    // Dynamic swinging arms with rounded deltoid/bicep/forearm silhouette
    const drawArm = (side: -1 | 1, swing: number) => {
      const shX = side * 12.6 * scale;
      const shY = by - 50.2 * scale + (side < 0 ? shoulderTilt : -shoulderTilt);
      const elbX = side * 17.2 * scale;
      const elbY = by - 39.2 * scale + swing * 4.5 * scale;
      const handX = side * 14.0 * scale;
      const handY = by - 31.8 * scale + swing * 7.2 * scale;

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = skinDark;
      ctx.lineWidth = 4.9 * scale;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.quadraticCurveTo(elbX + side * 0.8 * scale, elbY, handX, handY);
      ctx.stroke();

      ctx.strokeStyle = skin;
      ctx.lineWidth = 2.9 * scale;
      ctx.beginPath();
      ctx.moveTo(shX + 0.6 * scale, shY);
      ctx.quadraticCurveTo(elbX + side * 0.4 * scale, elbY, handX + 0.4 * scale, handY);
      ctx.stroke();

      // Tailored short sleeve hugging the deltoid
      ctx.strokeStyle = opts.jersey;
      ctx.lineWidth = 6.2 * scale;
      ctx.beginPath();
      ctx.moveTo(shX - side * 1 * scale, shY - 0.5 * scale);
      ctx.lineTo(side * 15.2 * scale, shY + 5.2 * scale);
      ctx.stroke();

      // GPS running watch on left wrist
      if (opts.hasWatch && side === -1) {
        ctx.fillStyle = '#11171a';
        ctx.beginPath();
        ctx.roundRect(handX - 2.6 * scale, handY - 3.2 * scale, 5.2 * scale, 3 * scale, 0.9 * scale);
        ctx.fill();
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(handX - 1.5 * scale, handY - 2.6 * scale, 3 * scale, 1.8 * scale);
      }

      // Clenched hand
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(handX, handY, 2.5 * scale, 0, Math.PI * 2);
      ctx.fill();
    };

    drawArm(-1, -sSin * stride);
    drawArm(1, sSin * stride);

    // Sculpted technical trail jersey (curved shoulders, athletic tapered torso, 3D cylindrical lighting)
    ctx.fillStyle = opts.jersey;
    ctx.beginPath();
    ctx.moveTo(-13.8 * scale, by - 51.2 * scale + shoulderTilt * 0.5);
    ctx.quadraticCurveTo(0, by - 57.2 * scale, 13.8 * scale, by - 51.2 * scale - shoulderTilt * 0.5);
    ctx.quadraticCurveTo(11.6 * scale, by - 41 * scale, 10.2 * scale + hipShift * 0.4, by - 31.2 * scale);
    ctx.quadraticCurveTo(0 + hipShift * 0.4, by - 29.8 * scale, -10.2 * scale + hipShift * 0.4, by - 31.2 * scale);
    ctx.quadraticCurveTo(-11.6 * scale, by - 41 * scale, -13.8 * scale, by - 51.2 * scale + shoulderTilt * 0.5);
    ctx.closePath();
    ctx.fill();

    // Soft cylindrical shading (shadow left, alpine sun highlight right)
    const torsoShade = ctx.createLinearGradient(-13 * scale, 0, 13 * scale, 0);
    torsoShade.addColorStop(0, 'rgba(0,0,0,0.22)');
    torsoShade.addColorStop(0.35, 'rgba(0,0,0,0)');
    torsoShade.addColorStop(0.75, 'rgba(255,255,255,0.16)');
    torsoShade.addColorStop(1, 'rgba(255,255,255,0.24)');
    ctx.fillStyle = torsoShade;
    ctx.fill();

    // Crew neck collar rim
    ctx.fillStyle = 'rgba(17,23,26,0.42)';
    ctx.beginPath();
    ctx.ellipse(0, by - 54.0 * scale, 4.9 * scale, 1.7 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ergonomic Hydration Vest OR Race Bib
    if (opts.hasPack) {
      // Wide contoured mesh shoulder straps
      ctx.strokeStyle = '#1b242a';
      ctx.lineWidth = 3.2 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-8.2 * scale, by - 53.5 * scale);
      ctx.quadraticCurveTo(-7.2 * scale, by - 49 * scale, -6.5 * scale, by - 45 * scale);
      ctx.moveTo(8.2 * scale, by - 53.5 * scale);
      ctx.quadraticCurveTo(7.2 * scale, by - 49 * scale, 6.5 * scale, by - 45 * scale);
      ctx.stroke();

      // Ergonomic rounded vest body
      const packW = opts.isVestPack ? 17.6 * scale : 13.8 * scale;
      const packH = opts.isVestPack ? 18.8 * scale : 14.5 * scale;
      const packGrad = ctx.createLinearGradient(-packW * 0.5, 0, packW * 0.5, 0);
      packGrad.addColorStop(0, '#131b20');
      packGrad.addColorStop(0.6, opts.isPlayer ? '#212e36' : '#2d3740');
      packGrad.addColorStop(1, '#3b4852');
      ctx.fillStyle = packGrad;
      ctx.beginPath();
      ctx.roundRect(-packW * 0.5, by - 51.8 * scale, packW, packH, 5.2 * scale);
      ctx.fill();
      // Contoured stretch bladder pocket
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.roundRect(-packW * 0.36, by - 49.5 * scale, packW * 0.72, packH * 0.44, 3 * scale);
      ctx.fill();
      // Reflective alpine safety strip
      ctx.fillStyle = 'rgba(255,255,255,0.84)';
      ctx.beginPath();
      ctx.roundRect(-packW * 0.28, by - 36.8 * scale, packW * 0.56, 1.7 * scale, 0.8 * scale);
      ctx.fill();
      // Blue drinking hose curving over right shoulder
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(1.2, 1.7 * scale);
      ctx.beginPath();
      ctx.moveTo(5.2 * scale, by - 51.2 * scale);
      ctx.quadraticCurveTo(9.8 * scale, by - 55.8 * scale, 11.2 * scale, by - 49.6 * scale);
      ctx.stroke();
    } else if (scale > 0.42) {
      // Crisp white trail bib pinned on lower back
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.roundRect(-6.8 * scale, by - 43.2 * scale, 13.6 * scale, 8.2 * scale, 1.6 * scale);
      ctx.fill();
      ctx.fillStyle = '#11171a';
      ctx.font = `800 ${Math.max(5, Math.round(6.6 * scale))}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(opts.bibText, 0, by - 39 * scale);
    }

    // Neck with subtle jaw shadow
    ctx.fillStyle = skinDark;
    ctx.fillRect(-3.0 * scale, by - 58.6 * scale, 6.0 * scale, 5.6 * scale);

    // Ears
    ctx.fillStyle = skinDark;
    ctx.beginPath();
    ctx.ellipse(-8.1 * scale, by - 64.5 * scale, 1.6 * scale, 2.5 * scale, 0, 0, Math.PI * 2);
    ctx.ellipse(8.1 * scale, by - 64.5 * scale, 1.6 * scale, 2.5 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head with soft round shading
    const headGrad = ctx.createRadialGradient(2.2 * scale, by - 66.5 * scale, 1.5 * scale, 0, by - 64.5 * scale, 8.5 * scale);
    headGrad.addColorStop(0, skin);
    headGrad.addColorStop(1, skinDark);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.arc(0, by - 64.8 * scale, 8.1 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Hair / Trail Cap / Swinging Ponytail
    if (opts.hatColor) {
      ctx.fillStyle = opts.hatColor;
      ctx.beginPath();
      ctx.arc(0, by - 66.2 * scale, 8.6 * scale, Math.PI * 0.9, Math.PI * 2.1);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(-7.2 * scale, by - 66.5 * scale, 14.4 * scale, 1.8 * scale);
      // Rear adjustment strap cutout
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(0, by - 63.2 * scale, 2.4 * scale, Math.PI, 0);
      ctx.fill();
    } else {
      ctx.fillStyle = opts.hairColor ?? '#2c221e';
      ctx.beginPath();
      ctx.arc(0, by - 65.8 * scale, 8.5 * scale, Math.PI * 0.78, Math.PI * 2.22);
      ctx.fill();
      // Natural hair sheen arc
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.ellipse(2 * scale, by - 69.2 * scale, 4.0 * scale, 1.6 * scale, -0.22, 0, Math.PI * 2);
      ctx.fill();
    }

    if (opts.longHair) {
      const sway = Math.sin(opts.phase * 1.05) * 3.0 * scale * stride;
      ctx.fillStyle = opts.isPlayer ? '#d9532f' : '#e2e8f0';
      ctx.beginPath();
      ctx.ellipse(0, by - 61.5 * scale, 2.8 * scale, 1.5 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = opts.hairColor ?? '#2c221e';
      ctx.beginPath();
      ctx.moveTo(-2.6 * scale, by - 61 * scale);
      ctx.quadraticCurveTo(sway - 2.3 * scale, by - 51.5 * scale, sway * 1.4, by - 44.8 * scale);
      ctx.quadraticCurveTo(sway + 3.1 * scale, by - 51.5 * scale, 2.6 * scale, by - 61 * scale);
      ctx.closePath();
      ctx.fill();
    }

    // Over-ear wireless headphones on player
    if (opts.hasHeadphones) {
      ctx.strokeStyle = '#141a1e';
      ctx.lineWidth = 2.4 * scale;
      ctx.beginPath();
      ctx.arc(0, by - 65.4 * scale, 9.4 * scale, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#d9532f';
      ctx.beginPath();
      ctx.roundRect(-10.8 * scale, by - 67.2 * scale, 3 * scale, 5.4 * scale, 1.4 * scale);
      ctx.roundRect(7.8 * scale, by - 67.2 * scale, 3 * scale, 5.4 * scale, 1.4 * scale);
      ctx.fill();
    }

    // Subtle sleek player indicator pip (cleanly above head without cluttering terrain badges)
    if (opts.isPlayer) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.moveTo(0, by - 77.5 * scale);
      ctx.lineTo(-4.2 * scale, by - 84.5 * scale);
      ctx.lineTo(4.2 * scale, by - 84.5 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#d9532f';
      ctx.beginPath();
      ctx.moveTo(0, by - 79.4 * scale);
      ctx.lineTo(-2.6 * scale, by - 83.4 * scale);
      ctx.lineTo(2.6 * scale, by - 83.4 * scale);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }
}
