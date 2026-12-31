import * as THREE from 'three';
import type { RaceBiome } from './types';

export interface WindUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
  uWindDirection: { value: THREE.Vector2 };
}

export interface FoliageWindConfig {
  id: string;
  /** Local Y below which vertices stay anchored (roots = 0 displacement). */
  minY: number;
  /** Local Y where tips reach full sway amplitude. */
  maxY: number;
  /** Maximum horizontal sway displacement in meters at uWindStrength = 1. */
  amplitude: number;
  /** Base oscillation frequency in rad/s. */
  frequency: number;
  /** Spatial frequency for rolling wind waves across instances. */
  gustScale: number;
  /** Optional radial reach factor (0..1) for arching fern fronds whose tips extend in XZ. */
  radialWeight?: number;
  /** Optional max radial extent for radialWeight normalization. */
  maxRadius?: number;
  /** Optional subtle vertical flutter at tips (meters). */
  verticalBob?: number;
}

export const GRASS_WIND_CONFIG: FoliageWindConfig = {
  id: 'grass',
  minY: 0.0,
  maxY: 0.72,
  amplitude: 0.14,
  frequency: 2.35,
  gustScale: 0.24,
  radialWeight: 0.0,
  maxRadius: 0.35,
  verticalBob: 0.025,
};

export const FERN_WIND_CONFIG: FoliageWindConfig = {
  id: 'fern',
  minY: 0.02,
  maxY: 0.48,
  amplitude: 0.12,
  frequency: 1.85,
  gustScale: 0.2,
  radialWeight: 0.65,
  maxRadius: 0.92,
  verticalBob: 0.045,
};

export const TREE_FOLIAGE_WIND_CONFIG: FoliageWindConfig = {
  id: 'spruce',
  minY: 1.4,
  maxY: 8.4,
  amplitude: 0.28,
  frequency: 1.15,
  gustScale: 0.11,
  radialWeight: 0.0,
  maxRadius: 2.6,
  verticalBob: 0.03,
};

export const SHRUB_WIND_CONFIG: FoliageWindConfig = {
  id: 'shrub',
  minY: 0.02,
  maxY: 1.35,
  amplitude: 0.11,
  frequency: 1.65,
  gustScale: 0.18,
  radialWeight: 0.4,
  maxRadius: 0.9,
  verticalBob: 0.025,
};

export const BEACH_FLAG_WIND_CONFIG: FoliageWindConfig = {
  id: 'beach_flag',
  minY: 0.35,
  maxY: 3.15,
  amplitude: 0.24,
  frequency: 3.6,
  gustScale: 0.35,
  radialWeight: 0.45,
  maxRadius: 0.85,
  verticalBob: 0.04,
};

export function createSharedWindUniforms(): WindUniforms {
  return {
    uTime: { value: 0 },
    uWindStrength: { value: 0.85 },
    uWindDirection: { value: new THREE.Vector2(0.86, 0.51).normalize() },
  };
}

/**
 * Pure weather-to-wind strength mapping shared between GPU foliage shaders and Web Audio wind ambience.
 * Returns a positive scalar (~0.65 in calm sunlit valleys up to ~2.1 in alpine rainstorms).
 */
export function computeWindStrengthForWeather(
  rainWeight: number,
  altitudeNorm: number,
  biome: RaceBiome,
): number {
  const rain = Math.max(0, Math.min(1, rainWeight));
  const alt = Math.max(0, Math.min(1, altitudeNorm));
  const biomeBase =
    biome === 'alpine'
      ? 0.98
      : biome === 'coastal'
        ? 0.92
        : biome === 'forest'
          ? 0.78
          : 0.84;
  return biomeBase + alt * 0.38 + rain * 0.88;
}

/**
 * Exact CPU mirror of the GPU vertex shader wind formula (used in unit tests to verify
 * that roots remain strictly stationary at 0 displacement while tips sway smoothly over time).
 */
export function evaluateWindDisplacementCpu(
  localPos: { x: number; y: number; z: number },
  instancePos: { x: number; z: number },
  time: number,
  windStrength: number,
  cfg: FoliageWindConfig,
): { dx: number; dy: number; dz: number; flex: number } {
  const ySpan = Math.max(0.001, cfg.maxY - cfg.minY);
  const hNorm = Math.max(0, Math.min(1, (localPos.y - cfg.minY) / ySpan));
  const radialW = cfg.radialWeight ?? 0;
  const maxR = Math.max(0.001, cfg.maxRadius ?? 1.0);
  const r = Math.hypot(localPos.x, localPos.z);
  const rNorm = Math.max(0, Math.min(1, (r - 0.04) / maxR));

  // Root pin ensures ground contact vertices (y <= minY and r <= 0.04) have exact 0 flex
  const rootMask = hNorm <= 0 && rNorm <= 0 ? 0 : 1;
  const combined = radialW > 0 ? hNorm * (1 - radialW) + rNorm * radialW : hNorm;
  const flex = rootMask * combined * combined;

  if (flex <= 0) {
    return { dx: 0, dy: 0, dz: 0, flex: 0 };
  }

  const phase = (instancePos.x * 0.73 + instancePos.z * 0.59) * cfg.gustScale;
  const primary = Math.sin(time * cfg.frequency + phase);
  const gust = Math.sin(time * (cfg.frequency * 0.47) + phase * 1.63 + 1.1) * 0.45;
  const flutter = Math.cos(time * (cfg.frequency * 2.1) + localPos.x * 2.4 + phase) * 0.18;
  const sway = (primary * 0.65 + gust + flutter) * cfg.amplitude * windStrength * flex;

  const dirX = 0.86;
  const dirZ = 0.51;
  const perpX = -dirZ;
  const perpZ = dirX;
  const cross = Math.cos(time * (cfg.frequency * 0.82) + phase * 1.2) * cfg.amplitude * 0.28 * windStrength * flex;

  const dx = dirX * sway + perpX * cross;
  const dz = dirZ * sway + perpZ * cross;
  const dy = Math.sin(time * (cfg.frequency * 1.45) + phase) * (cfg.verticalBob ?? 0) * windStrength * flex;
  return { dx, dy, dz, flex };
}

/**
 * Patches a Three.js MeshStandardMaterial via `onBeforeCompile` so all InstancedMesh grass,
 * ferns, and spruce foliage sway organically on the GPU using shared `uTime` & `uWindStrength`
 * uniforms — ZERO per-instance CPU matrix work per frame.
 */
export function applyGPUWindToMaterial(
  material: THREE.MeshStandardMaterial,
  uniforms: WindUniforms,
  cfg: FoliageWindConfig,
): void {
  const minY = cfg.minY.toFixed(4);
  const maxY = cfg.maxY.toFixed(4);
  const amp = cfg.amplitude.toFixed(4);
  const freq = cfg.frequency.toFixed(4);
  const gustScale = cfg.gustScale.toFixed(4);
  const radialW = (cfg.radialWeight ?? 0).toFixed(4);
  const maxR = Math.max(0.001, cfg.maxRadius ?? 1.0).toFixed(4);
  const vBob = (cfg.verticalBob ?? 0).toFixed(4);

  material.customProgramCacheKey = () => `crete-gpu-wind-${cfg.id}-v1`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uWindDirection = uniforms.uWindDirection;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
uniform float uTime;
uniform float uWindStrength;
uniform vec2 uWindDirection;`,
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
{
  float windHNorm = clamp((position.y - ${minY}) / max(0.001, ${maxY} - ${minY}), 0.0, 1.0);
  float windRNorm = clamp((length(position.xz) - 0.04) / ${maxR}, 0.0, 1.0);
  float windCombined = mix(windHNorm, windRNorm, ${radialW});
  float windFlex = windCombined * windCombined * step(0.0001, windHNorm + windRNorm * step(0.01, ${radialW}));
  if (windFlex > 0.0001) {
    vec2 windInstXZ = vec2(0.0);
    #ifdef USE_INSTANCING
      windInstXZ = instanceMatrix[3].xz;
    #endif
    float windPhase = (windInstXZ.x * 0.73 + windInstXZ.y * 0.59) * ${gustScale};
    float windPrimary = sin(uTime * ${freq} + windPhase);
    float windGust = sin(uTime * (${freq} * 0.47) + windPhase * 1.63 + 1.1) * 0.45;
    float windFlutter = cos(uTime * (${freq} * 2.1) + position.x * 2.4 + windPhase) * 0.18;
    float windSway = (windPrimary * 0.65 + windGust + windFlutter) * ${amp} * uWindStrength * windFlex;
    vec2 windPerp = vec2(-uWindDirection.y, uWindDirection.x);
    float windCross = cos(uTime * (${freq} * 0.82) + windPhase * 1.2) * (${amp} * 0.28) * uWindStrength * windFlex;
    transformed.x += uWindDirection.x * windSway + windPerp.x * windCross;
    transformed.z += uWindDirection.y * windSway + windPerp.y * windCross;
    transformed.y += sin(uTime * (${freq} * 1.45) + windPhase) * ${vBob} * uWindStrength * windFlex;
  }
}`,
    );
  };
  material.needsUpdate = true;
}
