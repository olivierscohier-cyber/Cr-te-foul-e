import * as THREE from 'three';
import type { TerrainType } from './types';

export type TrailParticleKind = 'dust' | 'splash' | 'burst';

export interface FootEmissionQuery {
  speedKmh: number;
  isWalking: boolean;
  isSprinting: boolean;
  isStumbling: boolean;
  isBraking?: boolean;
  terrain: TerrainType;
  inMud: boolean;
  overRiver: boolean;
}

export interface FootEmissionProfile {
  kind: 'dust' | 'splash';
  count: number;
  gravity: number;
  sizeMin: number;
  sizeMax: number;
  alpha: number;
  upSpeedMin: number;
  upSpeedMax: number;
  backSpeedMin: number;
  backSpeedMax: number;
  lifeMin: number;
  lifeMax: number;
  palette: readonly number[];
}

export interface TrailParticleSnapshot {
  capacity: number;
  activeCount: number;
  dustCount: number;
  splashCount: number;
}

// Warm ochre & light-brown trail dust palette
export const OCHRE_DUST_PALETTE: readonly number[] = [
  0xd6ad74, // warm light ochre
  0xc99a5d, // trail earth ochre
  0xe0c08f, // sunlit sandy dust
  0xb98952, // kicked light-brown dirt
];

const ROUTE_DUST_PALETTE: readonly number[] = [
  0xd4bfa0, // warm dusty ochre-grey
  0xc9b392,
  0xdfccb0,
];

const ROCK_DUST_PALETTE: readonly number[] = [
  0xd2ba96, // mineral ochre dust
  0xc4ae8c,
  0xdcc8a8,
];

const SNOW_DUST_PALETTE: readonly number[] = [
  0xeaf5fc,
  0xdbeeff,
  0xf5fbff,
];

// Translucent crystal water droplet palette for stream crossings
export const WATER_SPLASH_PALETTE: readonly number[] = [
  0xaee6ff, // translucent sky-aqua droplet
  0xcff2ff, // sunlit water spray
  0x7cccf5, // crisp stream droplet
  0xe6f8ff, // bright splash foam highlight
];

// Wet puddle / mud-water splash palette (translucent water mixed with light wet spray)
export const WET_MUD_SPLASH_PALETTE: readonly number[] = [
  0x9ad7f2, // translucent puddle droplet
  0xbbe8fb, // bright splash droplet
  0x84c4e2, // cool wet splash
  0x9e8c74, // fine wet earth droplet
];

export const DUST_GRAVITY_MS2 = -0.45;
export const WATER_SPLASH_GRAVITY_MS2 = -14.8;
export const MUD_SPLASH_GRAVITY_MS2 = -13.6;

/**
 * Pure deterministic calculation of footstep particle emission parameters
 * based on speed, sprint/stumble/braking state, and dry vs wet/stream ground surface.
 */
export function computeFootEmissionProfile(q: FootEmissionQuery): FootEmissionProfile {
  const isStream = q.overRiver;
  const isWetMud = !isStream && q.inMud;
  const isWet = isStream || isWetMud;
  const isBraking = Boolean(q.isBraking);

  // Speed factor normalized above walking threshold (6.5 km/h -> 0, 17.5 km/h -> 1)
  const speedNorm = Math.max(0, Math.min(1.35, (q.speedKmh - 6.5) / 10.5));

  if (isWet) {
    // Water / wet zone splashes: translucent droplets with fast downward gravity
    let count = 0;
    if (q.isStumbling) {
      count = 12;
    } else if (isBraking && q.speedKmh >= 5.2) {
      // Heel braking on wet descent throws larger water/mud spray
      count = 9;
    } else if (q.isWalking || q.speedKmh < 6.0) {
      // Nearly zero when slowly walking (occasional single tiny droplet only in stream)
      count = isStream && q.speedKmh >= 4.8 ? 1 : 0;
    } else if (q.isSprinting || q.speedKmh >= 13.5) {
      count = 7;
    } else {
      count = Math.max(2, Math.round(2 + speedNorm * 4));
    }

    return {
      kind: 'splash',
      count,
      gravity: isStream ? WATER_SPLASH_GRAVITY_MS2 : MUD_SPLASH_GRAVITY_MS2,
      sizeMin: isBraking ? 0.18 : 0.14,
      sizeMax: q.isSprinting || q.isStumbling || isBraking ? 0.34 : 0.24,
      alpha: isStream ? 0.68 : 0.64,
      upSpeedMin: q.isStumbling ? 2.4 : isBraking ? 2.2 : 1.9 + speedNorm * 0.9,
      upSpeedMax: q.isStumbling ? 4.1 : isBraking ? 3.7 : 2.9 + speedNorm * 1.25,
      backSpeedMin: 1.0 + speedNorm * 1.1 + (isBraking ? 0.8 : 0),
      backSpeedMax: 2.2 + speedNorm * 1.6 + (isBraking ? 1.1 : 0),
      lifeMin: 0.28,
      lifeMax: 0.52,
      palette: isStream ? WATER_SPLASH_PALETTE : WET_MUD_SPLASH_PALETTE,
    };
  }

  // Dry earth / trail ochre dust clouds behind runner heels
  const palette =
    q.terrain === 'neige'
      ? SNOW_DUST_PALETTE
      : q.terrain === 'route'
        ? ROUTE_DUST_PALETTE
        : q.terrain === 'roche' || q.terrain === 'descente' || isBraking
          ? ROCK_DUST_PALETTE
          : OCHRE_DUST_PALETTE;

  let count = 0;
  if (q.isStumbling) {
    // Dense cloud of kicked ochre dirt on stumble
    count = 11;
  } else if (isBraking && q.speedKmh >= 5.2) {
    // Heavy kicked-up gravel & dust plume when digging heels in to brake on a steep descent
    count = Math.min(11, Math.round(7 + speedNorm * 3.5));
  } else if (q.isWalking || q.speedKmh < 6.5) {
    // Near-zero while walking
    count = 0;
  } else if (q.isSprinting || q.speedKmh >= 13.5) {
    // Dense ochre cloud during sprint/boost
    count = Math.min(9, Math.round(5 + speedNorm * 3.2));
  } else {
    // Proportional to running speed
    count = Math.max(1, Math.round(1.4 + speedNorm * 3.6));
  }

  return {
    kind: 'dust',
    count,
    gravity: DUST_GRAVITY_MS2,
    sizeMin: (isBraking ? 0.46 : 0.34) + speedNorm * 0.14,
    sizeMax: (isBraking ? 0.96 : q.isSprinting || q.isStumbling ? 0.78 : 0.58) + speedNorm * 0.18,
    alpha: isBraking ? 0.68 : q.isSprinting || q.isStumbling ? 0.62 : 0.44 + speedNorm * 0.14,
    upSpeedMin: (isBraking ? 0.75 : 0.42) + speedNorm * 0.32,
    upSpeedMax: (q.isStumbling ? 1.55 : isBraking ? 1.45 : 0.92) + speedNorm * 0.52,
    backSpeedMin: (isBraking ? 1.65 : 0.95) + speedNorm * 1.15,
    backSpeedMax: (isBraking ? 2.85 : 1.85) + speedNorm * 1.75,
    lifeMin: isBraking ? 0.48 : 0.42,
    lifeMax: isBraking || q.isSprinting || q.isStumbling ? 0.92 : 0.72,
    palette,
  };
}

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aKind;

  uniform float uPixelScale;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vKind = aKind;

    if (aSize <= 0.001 || aAlpha <= 0.001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float dist = max(1.2, -mvPosition.z);
    gl_PointSize = clamp(aSize * uPixelScale / dist, 1.5, 58.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float d = length(centered);
    if (d > 0.5) discard;

    if (vKind > 0.5) {
      // Translucent water droplet with crisp rim & upper-left sunlit specular glint
      float body = smoothstep(0.5, 0.20, d);
      float specDist = length(gl_PointCoord - vec2(0.36, 0.34));
      float spec = smoothstep(0.16, 0.02, specDist);
      vec3 col = mix(vColor, vec3(1.0), spec * 0.65);
      float alpha = body * vAlpha;
      if (alpha < 0.01) discard;
      gl_FragColor = vec4(col, alpha);
    } else {
      // Soft billowing ochre/earth dust cloud with gentle sunlit top highlight
      float radial = 1.0 - d * 2.0;
      float puff = radial * radial * (1.25 - 0.25 * radial);
      float topLit = clamp(0.92 + (0.5 - gl_PointCoord.y) * 0.26, 0.82, 1.12);
      float alpha = puff * vAlpha;
      if (alpha < 0.01) discard;
      gl_FragColor = vec4(vColor * topLit, alpha);
    }
  }
`;

const _tmpColor = new THREE.Color();

/**
 * Ultra-lightweight, mobile-60fps recycled `THREE.Points` particle system.
 * Uses a single draw call and flat typed-array ring buffers (zero per-frame GC)
 * to render ochre trail dust clouds behind heels, translucent fast-falling water splashes
 * on wet zones / stream crossings, and compact stumble/consumable bursts.
 */
export class TrailParticleSystem {
  readonly capacity: number;
  readonly points: THREE.Points;

  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;

  // GPU attribute backing arrays
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private alphas: Float32Array;
  private kinds: Float32Array;

  private posAttr: THREE.BufferAttribute;
  private colorAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private alphaAttr: THREE.BufferAttribute;
  private kindAttr: THREE.BufferAttribute;

  // CPU SoA physics arrays (zero object allocations in hot loop)
  private velX: Float32Array;
  private velY: Float32Array;
  private velZ: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private baseSize: Float32Array;
  private baseAlpha: Float32Array;
  private gravity: Float32Array;
  private drag: Float32Array;
  private groundY: Float32Array;
  private active: Uint8Array;
  private mode: Uint8Array; // 0 = dust, 1 = splash, 2 = burst

  private cursor = 0;
  private activeCount = 0;
  private dustCount = 0;
  private splashCount = 0;

  constructor(capacity = 420) {
    this.capacity = Math.max(32, capacity);
    const n = this.capacity;

    this.positions = new Float32Array(n * 3);
    this.colors = new Float32Array(n * 3);
    this.sizes = new Float32Array(n);
    this.alphas = new Float32Array(n);
    this.kinds = new Float32Array(n);

    this.velX = new Float32Array(n);
    this.velY = new Float32Array(n);
    this.velZ = new Float32Array(n);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n);
    this.baseSize = new Float32Array(n);
    this.baseAlpha = new Float32Array(n);
    this.gravity = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.groundY = new Float32Array(n);
    this.active = new Uint8Array(n);
    this.mode = new Uint8Array(n);

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.colorAttr = new THREE.BufferAttribute(this.colors, 3);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1);
    this.alphaAttr = new THREE.BufferAttribute(this.alphas, 1);
    this.kindAttr = new THREE.BufferAttribute(this.kinds, 1);

    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colorAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.kindAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aColor', this.colorAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute('aAlpha', this.alphaAttr);
    this.geometry.setAttribute('aKind', this.kindAttr);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uPixelScale: { value: 420.0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'TrailFootParticles';
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  /** Keeps perspective-attenuated sprite sizes consistent across mobile/desktop viewports & DPR. */
  setViewportScale(viewportHeightPx: number, pixelRatio = 1): void {
    const clampedH = Math.max(240, viewportHeightPx);
    const clampedPr = Math.max(1, Math.min(2, pixelRatio));
    this.material.uniforms.uPixelScale.value = clampedH * clampedPr * 0.56;
  }

  private allocateSlot(): number {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.active[idx]) {
      // Recycling an active slot: decrement counters before overwriting
      this.activeCount = Math.max(0, this.activeCount - 1);
      if (this.mode[idx] === 0) this.dustCount = Math.max(0, this.dustCount - 1);
      else if (this.mode[idx] === 1) this.splashCount = Math.max(0, this.splashCount - 1);
    }
    return idx;
  }

  /**
   * Spawns recycled heel-trail particles (ochre dust on dry trail, translucent water droplets on wet/stream zones)
   * proportional to runner speed, sprint, or stumble state.
   */
  emitFootstep(
    origin: THREE.Vector3,
    yaw: number,
    footSide: -1 | 1,
    query: FootEmissionQuery,
  ): number {
    const profile = computeFootEmissionProfile(query);
    if (profile.count <= 0) return 0;

    const rx = Math.cos(yaw);
    const rz = Math.sin(yaw);
    const tx = Math.sin(yaw);
    const tz = -Math.cos(yaw);
    const isSplash = profile.kind === 'splash';

    for (let i = 0; i < profile.count; i++) {
      const idx = this.allocateSlot();
      const i3 = idx * 3;

      const latSpread = isSplash ? 0.28 : 0.24;
      const lat = footSide * 0.14 + (Math.random() - 0.5) * latSpread;
      const back = 0.20 + Math.random() * (query.isStumbling ? 0.34 : 0.22);
      const yOff = isSplash ? 0.06 + Math.random() * 0.08 : 0.09 + Math.random() * 0.10;

      this.positions[i3] = origin.x + rx * lat - tx * back;
      this.positions[i3 + 1] = origin.y + yOff;
      this.positions[i3 + 2] = origin.z + rz * lat - tz * back;

      const backSpd =
        profile.backSpeedMin + Math.random() * (profile.backSpeedMax - profile.backSpeedMin);
      const upSpd =
        profile.upSpeedMin + Math.random() * (profile.upSpeedMax - profile.upSpeedMin);
      const sideKick = (Math.random() - 0.5) * (isSplash ? 1.85 : 0.92) + footSide * (isSplash ? 0.45 : 0.12);

      this.velX[idx] = -tx * backSpd + rx * sideKick;
      this.velY[idx] = upSpd;
      this.velZ[idx] = -tz * backSpd + rz * sideKick;

      const hex = profile.palette[Math.floor(Math.random() * profile.palette.length)];
      _tmpColor.setHex(hex);
      this.colors[i3] = _tmpColor.r;
      this.colors[i3 + 1] = _tmpColor.g;
      this.colors[i3 + 2] = _tmpColor.b;

      const sz = profile.sizeMin + Math.random() * (profile.sizeMax - profile.sizeMin);
      this.baseSize[idx] = sz;
      this.baseAlpha[idx] = profile.alpha * (0.85 + Math.random() * 0.3);
      this.sizes[idx] = isSplash ? sz : sz * 0.45;
      this.alphas[idx] = this.baseAlpha[idx];
      this.kinds[idx] = isSplash ? 1.0 : 0.0;

      this.life[idx] = 0;
      this.maxLife[idx] = profile.lifeMin + Math.random() * (profile.lifeMax - profile.lifeMin);
      this.gravity[idx] = profile.gravity;
      this.drag[idx] = isSplash ? 0.55 : 2.85;
      this.groundY[idx] = origin.y + 0.02;
      this.active[idx] = 1;
      this.mode[idx] = isSplash ? 1 : 0;

      this.activeCount++;
      if (isSplash) this.splashCount++;
      else this.dustCount++;
    }

    this.markAttributesDirty();
    return profile.count;
  }

  /** Spawns a dense stumble kick-up burst (ochre dirt on dry trail, water splash on wet/stream zones). */
  emitStumbleBurst(
    origin: THREE.Vector3,
    yaw: number,
    terrain: TerrainType,
    inMud: boolean,
    overRiver: boolean,
    speedKmh: number,
  ): number {
    return this.emitFootstep(origin, yaw, 1, {
      speedKmh: Math.max(10, speedKmh),
      isWalking: false,
      isSprinting: false,
      isStumbling: true,
      terrain,
      inMud,
      overRiver,
    });
  }

  /** Spawns a compact world burst for consumables (hydration/powder/gel) or runner bumps using the same recycled pool. */
  emitBurst(origin: THREE.Vector3, hex: number, count: number, isDroplet = false): number {
    _tmpColor.setHex(hex);
    for (let i = 0; i < count; i++) {
      const idx = this.allocateSlot();
      const i3 = idx * 3;
      this.positions[i3] = origin.x + (Math.random() - 0.5) * 0.55;
      this.positions[i3 + 1] = origin.y + 0.45 + Math.random() * 0.55;
      this.positions[i3 + 2] = origin.z + (Math.random() - 0.5) * 0.55;

      this.velX[idx] = (Math.random() - 0.5) * 3.0;
      this.velY[idx] = 1.4 + Math.random() * 2.2;
      this.velZ[idx] = (Math.random() - 0.5) * 3.0;

      this.colors[i3] = _tmpColor.r;
      this.colors[i3 + 1] = _tmpColor.g;
      this.colors[i3 + 2] = _tmpColor.b;

      const sz = 0.24 + Math.random() * 0.22;
      this.baseSize[idx] = sz;
      this.baseAlpha[idx] = 0.78;
      this.sizes[idx] = sz;
      this.alphas[idx] = 0.78;
      this.kinds[idx] = isDroplet ? 1.0 : 0.0;

      this.life[idx] = 0;
      this.maxLife[idx] = 0.36 + Math.random() * 0.28;
      this.gravity[idx] = isDroplet ? -11.5 : -6.2;
      this.drag[idx] = 1.1;
      this.groundY[idx] = origin.y + 0.02;
      this.active[idx] = 1;
      this.mode[idx] = isDroplet ? 1 : 2;

      this.activeCount++;
      if (isDroplet) this.splashCount++;
    }
    this.markAttributesDirty();
    return count;
  }

  /** Advances every active particle in-place (zero allocations) and updates GPU buffers only when needed. */
  update(dt: number): void {
    if (this.activeCount <= 0 || dt <= 0) return;
    const safeDt = Math.min(0.05, dt);

    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i]) continue;

      const nextLife = this.life[i] + safeDt;
      if (nextLife >= this.maxLife[i]) {
        this.deactivateSlot(i);
        continue;
      }
      this.life[i] = nextLife;
      const frac = nextLife / this.maxLife[i];

      const dragFactor = Math.exp(-this.drag[i] * safeDt);
      this.velX[i] *= dragFactor;
      this.velZ[i] *= dragFactor;
      this.velY[i] = this.velY[i] * (this.mode[i] === 0 ? dragFactor : 1.0) + this.gravity[i] * safeDt;

      const i3 = i * 3;
      this.positions[i3] += this.velX[i] * safeDt;
      this.positions[i3 + 1] += this.velY[i] * safeDt;
      this.positions[i3 + 2] += this.velZ[i] * safeDt;

      // Water droplets hitting the trail surface dissipate briskly on impact
      if (this.mode[i] === 1 && this.positions[i3 + 1] <= this.groundY[i] && this.velY[i] < 0) {
        this.deactivateSlot(i);
        continue;
      }

      if (this.mode[i] === 0) {
        // Ochre dust expands smoothly into a soft cloud while fading out
        const grow = frac < 0.30 ? 0.45 + (frac / 0.30) * 0.85 : 1.30 + (frac - 0.30) * 0.45;
        const fade = frac < 0.16 ? frac / 0.16 : 1.0 - (frac - 0.16) / 0.84;
        this.sizes[i] = this.baseSize[i] * grow;
        this.alphas[i] = this.baseAlpha[i] * Math.max(0, fade);
      } else if (this.mode[i] === 1) {
        // Water droplets stay compact & translucent, shrinking slightly at end of arc
        this.sizes[i] = this.baseSize[i] * (1.0 - frac * 0.32);
        this.alphas[i] = this.baseAlpha[i] * (1.0 - frac * 0.65);
      } else {
        // Consumable / bump burst
        this.sizes[i] = this.baseSize[i] * (1.0 - frac * 0.75);
        this.alphas[i] = this.baseAlpha[i] * (1.0 - frac);
      }
    }

    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  private deactivateSlot(i: number): void {
    const prevMode = this.mode[i];
    this.active[i] = 0;
    this.sizes[i] = 0;
    this.alphas[i] = 0;
    this.activeCount = Math.max(0, this.activeCount - 1);
    if (prevMode === 0) this.dustCount = Math.max(0, this.dustCount - 1);
    else if (prevMode === 1) this.splashCount = Math.max(0, this.splashCount - 1);
  }

  private markAttributesDirty(): void {
    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.kindAttr.needsUpdate = true;
  }

  /** Diagnostics helper for automated unit tests (read-only). */
  getSnapshot(): TrailParticleSnapshot {
    return {
      capacity: this.capacity,
      activeCount: this.activeCount,
      dustCount: this.dustCount,
      splashCount: this.splashCount,
    };
  }

  /** Read-only access to active particle Y velocities & gravities for physics unit tests. */
  getActiveParticleKinematics(): { y: number; vy: number; gravity: number; kind: number }[] {
    const out: { y: number; vy: number; gravity: number; kind: number }[] = [];
    for (let i = 0; i < this.capacity; i++) {
      if (!this.active[i]) continue;
      out.push({
        y: this.positions[i * 3 + 1],
        vy: this.velY[i],
        gravity: this.gravity[i],
        kind: this.kinds[i],
      });
    }
    return out;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
