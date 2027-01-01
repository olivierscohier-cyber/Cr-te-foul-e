import * as THREE from 'three';
import type { RaceBiome, TerrainType } from './types';

export interface TrailSurfaceShaderOptions {
  terrain: TerrainType;
  biome: RaceBiome;
}

/**
 * Pure CPU mirror of the Perlin edge-encroachment blend math (used in unit tests to verify
 * that road segments stay clean asphalt while natural trails blend irregularly with verge grass).
 */
export function computeTrailEdgeBlendCpu(
  absCrossNorm: number,
  perlinNoise01: number,
  isRoad: boolean,
): number {
  const c = Math.max(0, Math.min(1, absCrossNorm));
  const n = Math.max(0, Math.min(1, perlinNoise01));
  if (isRoad) {
    // Asphalt road only lets light dust/grass kiss the very outermost 8% verge
    const edgeStart = 0.88 + (n - 0.5) * 0.08;
    const t = Math.max(0, Math.min(1, (c - edgeStart) / 0.14));
    return t * t * (3 - 2 * t) * 0.42;
  }
  // Natural trail: irregular organic grass encroachment starting from ~52%–76% cross-width
  const edgeStart = 0.52 + n * 0.28;
  const t = Math.max(0, Math.min(1, (c - edgeStart) / 0.30));
  return t * t * (3 - 2 * t);
}

/**
 * Pure CPU mirror of triplanar normal weights (sum strictly equals 1.0 for any non-zero normal).
 */
export function computeTriplanarWeightsCpu(
  nx: number,
  ny: number,
  nz: number,
): { wx: number; wy: number; wz: number } {
  const len = Math.hypot(nx, ny, nz) || 1;
  const ax = Math.pow(Math.abs(nx / len), 4);
  const ay = Math.pow(Math.abs(ny / len), 4);
  const az = Math.pow(Math.abs(nz / len), 4);
  const sum = Math.max(1e-5, ax + ay + az);
  return { wx: ax / sum, wy: ay / sum, wz: az / sum };
}

/**
 * Pure CPU mirror of the discreet dashed centerline mask (strictly reserved for asphalt `route`
 * segments, centered at crossNorm == 0, and fading smoothly to 0 across road-to-trail transitions).
 */
export function computeRoadCenterlineMaskCpu(
  absCrossNorm: number,
  alongMeters: number,
  transitionMask: number,
  isRoad: boolean,
): number {
  if (!isRoad) return 0;
  const lineW = 1 - Math.max(0, Math.min(1, (absCrossNorm - 0.014) / 0.016));
  if (lineW <= 0) return 0;
  const dashPhase = ((alongMeters * 0.14) % 1 + 1) % 1;
  const dash = dashPhase < 0.42 ? 1 : 0;
  const fade = 1 - Math.max(0, Math.min(1, (transitionMask - 0.05) / 0.40));
  return lineW * dash * fade;
}

const GLSL_PERLIN_2D = /* glsl */ `
vec2 cfHash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}

float cfPerlin2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = dot(cfHash22(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0));
  float b = dot(cfHash22(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(cfHash22(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(cfHash22(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float cfFbm2D(vec2 p) {
  float v = 0.0;
  float amp = 0.52;
  v += amp * cfPerlin2D(p);
  p = p * 2.07 + vec2(17.3, 9.1);
  amp *= 0.5;
  v += amp * cfPerlin2D(p);
  p = p * 2.03 + vec2(-11.4, 23.7);
  amp *= 0.5;
  v += amp * cfPerlin2D(p);
  return clamp(v, 0.0, 1.0);
}
`;

function getBiomePaletteVec3(biome: RaceBiome): {
  grassColor: THREE.Color;
  earthColor: THREE.Color;
  gravelColor: THREE.Color;
  litterColor: THREE.Color;
} {
  if (biome === 'desert') {
    return {
      grassColor: new THREE.Color('#9a8955'), // Arid olive-gold Saharan desert scrub edge
      earthColor: new THREE.Color('#d2a463'), // Warm golden-ochre Saharan sand & reg
      gravelColor: new THREE.Color('#c9945a'), // Sun-baked desert gravel & sandstone grit
      litterColor: new THREE.Color('#b67842'), // Terracotta wind-rippled sand & dry dust
    };
  }
  if (biome === 'coastal') {
    return {
      grassColor: new THREE.Color('#6b7a46'), // Mediterranean olive-sage garrigue
      earthColor: new THREE.Color('#b6976c'), // Sun-baked Provençal ochre earth
      gravelColor: new THREE.Color('#dfd7c6'), // Pale white-ochre Calanques limestone
      litterColor: new THREE.Color('#8f754d'), // Dry garrigue twigs & dust
    };
  }
  if (biome === 'alpine') {
    return {
      grassColor: new THREE.Color('#4a6c34'), // Alpine meadow turf
      earthColor: new THREE.Color('#785a3e'), // Rich mountain brown-ochre dirt
      gravelColor: new THREE.Color('#95928c'), // Granitic scree & pebbles
      litterColor: new THREE.Color('#5a422b'), // Dark mountain humus & pine needles
    };
  }
  if (biome === 'village') {
    return {
      grassColor: new THREE.Color('#527c34'), // Lush country meadow verge
      earthColor: new THREE.Color('#84603c'), // Warm rural earth
      gravelColor: new THREE.Color('#b0a592'), // Country limestone gravel
      litterColor: new THREE.Color('#5f442a'), // Fallen leaves & dry grass
    };
  }
  // 'forest'
  return {
    grassColor: new THREE.Color('#3b6327'), // Deep woodland moss & fern-edge green
    earthColor: new THREE.Color('#5c3e26'), // Damp dark-ochre forest soil
    gravelColor: new THREE.Color('#7c7366'), // Forest pebbles & roots
    litterColor: new THREE.Color('#6c4324'), // Warm russet fallen pine needles
  };
}

/**
 * Extends a Three.js MeshStandardMaterial via `onBeforeCompile` with world-space 2D Perlin noise
 * surface variation, irregular natural grass encroachment on trail shoulders, and smooth Perlin
 * road-to-trail transition feathering — keeping full PBR lighting, bumpMap, roughnessMap, and shadows.
 *
 * Expects optional vertex attribute `aTrailMeta` (vec3):
 *  - x: signed normalized cross-track coordinate (-1 left outer edge .. 0 center .. +1 right outer edge)
 *  - y: transition mask (0 normal interior .. 1 adjacent to a road <-> natural trail boundary)
 *  - z: boundary blend target (0 natural earth/gravel blend .. 1 road asphalt edge feather)
 */
export function applyTrailSurfaceShader(
  material: THREE.MeshStandardMaterial,
  opts: TrailSurfaceShaderOptions,
): void {
  const { terrain, biome } = opts;
  const isRoad = terrain === 'route';
  const isSnow = terrain === 'neige';
  const isRocky = terrain === 'roche' || terrain === 'descente';
  const pal = getBiomePaletteVec3(biome);
  const roadColor = new THREE.Color(
    biome === 'desert' ? '#7a654a' : biome === 'coastal' ? '#51565c' : '#373c43',
  );

  material.customProgramCacheKey = () => `cf_trail_surface_${biome}_${terrain}_v2`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassCol = { value: pal.grassColor };
    shader.uniforms.uEarthCol = { value: pal.earthColor };
    shader.uniforms.uGravelCol = { value: pal.gravelColor };
    shader.uniforms.uLitterCol = { value: pal.litterColor };
    shader.uniforms.uRoadCol = { value: roadColor };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aTrailMeta;
        varying vec3 vCfWorldPos;
        varying vec3 vCfTrailMeta;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCfTrailMeta = aTrailMeta;
        vec4 cfWp = modelMatrix * vec4(transformed, 1.0);
        vCfWorldPos = cfWp.xyz;`,
      );

    const fragmentBody = isRoad
      ? /* glsl */ `
        float nMacro = cfFbm2D(vCfWorldPos.xz * 0.14);
        float nMid = cfFbm2D(vCfWorldPos.xz * 0.42 + vec2(-3.1, 11.7));
        float nMicro = cfPerlin2D(vCfWorldPos.xz * 1.65);
        float absCross = abs(vCfTrailMeta.x);
        float trans = clamp(vCfTrailMeta.y, 0.0, 1.0);

        // Rich weathered macadam bitumen with subtle aggregate variation (never flat plastic grey)
        diffuseColor.rgb = mix(diffuseColor.rgb, uRoadCol * mix(0.84, 1.16, nMacro * 0.6 + nMicro * 0.4), 0.32);

        // Discreet weathered dashed road centerline reserved strictly for asphalt road sections
        float centerStripe = 1.0 - smoothstep(0.012, 0.028, absCross);
        float dashPhase = fract((vCfWorldPos.z * 0.14) + (vCfWorldPos.x * 0.02));
        float dashMask = smoothstep(0.02, 0.06, dashPhase) * (1.0 - smoothstep(0.40, 0.44, dashPhase));
        float paintFade = (1.0 - smoothstep(0.05, 0.42, trans)) * mix(0.55, 0.90, nMicro);
        vec3 roadPaint = vec3(0.86, 0.87, 0.84);
        diffuseColor.rgb = mix(diffuseColor.rgb, roadPaint, centerStripe * dashMask * paintFade * 0.68);

        // Subtle dusty gravel/grass verge kissing ONLY the outermost road shoulder
        float vergeNoise = cfFbm2D(vCfWorldPos.xz * 0.52 + vec2(4.2, -7.1));
        float vergeMask = smoothstep(0.86 + (vergeNoise - 0.5) * 0.09, 1.0, absCross);
        vec3 shoulderCol = mix(uGravelCol, uGrassCol, smoothstep(0.35, 0.78, vergeNoise));
        diffuseColor.rgb = mix(diffuseColor.rgb, shoulderCol, vergeMask * 0.62);

        // Progressive Perlin-eroded shoulder wherever asphalt borders or transitions into natural trail!
        if (trans > 0.001) {
          float erode = smoothstep(0.14, 0.76, trans + (nMid - 0.5) * 0.58);
          vec3 naturalEdge = mix(uEarthCol, uGravelCol, smoothstep(0.30, 0.74, nMicro));
          naturalEdge = mix(naturalEdge, uGrassCol, smoothstep(0.55, 0.94, absCross + (vergeNoise - 0.5) * 0.28) * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, naturalEdge, erode * 0.88);
        }
      `
      : isSnow
        ? /* glsl */ `
        float nMacro = cfFbm2D(vCfWorldPos.xz * 0.13);
        float nDetail = cfFbm2D(vCfWorldPos.xz * 0.55 + vec2(11.0, -5.0));
        float absCross = abs(vCfTrailMeta.x);

        // Wind-packed alpine snow trail with exposed rocky scree ribs on beaten center
        float rockExpose = smoothstep(0.60, 0.86, nDetail) * (1.0 - smoothstep(0.45, 0.92, absCross));
        diffuseColor.rgb = mix(diffuseColor.rgb, uGravelCol * 0.86, rockExpose * 0.55);
        diffuseColor.rgb *= mix(0.92, 1.05, nMacro);
      `
        : /* glsl */ `
        float nMacro = cfFbm2D(vCfWorldPos.xz * 0.12);
        float nMid = cfFbm2D(vCfWorldPos.xz * 0.40 + vec2(8.7, -14.2));
        float nFine = cfPerlin2D(vCfWorldPos.xz * 1.85);
        float absCross = abs(vCfTrailMeta.x);
        float trans = clamp(vCfTrailMeta.y, 0.0, 1.0);

        // Organic Perlin mix between warm ochre-brown beaten dirt, rocky gravel & pine-needle litter
        vec3 soilMix = mix(uEarthCol, uLitterCol, smoothstep(0.30, 0.74, nMacro));
        float gravelMask = smoothstep(${isRocky ? '0.28' : '0.48'}, ${isRocky ? '0.68' : '0.82'}, nMid * 0.72 + nFine * 0.28);
        soilMix = mix(soilMix, uGravelCol, gravelMask * ${isRocky ? '0.68' : '0.44'});

        // Preserve crisp micro-pebble luminance from the 1024px texture while enriching warm organic soil hues
        float texLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float microDetail = clamp(texLuma / 0.50, 0.60, 1.38);
        vec3 richNatural = soilMix * microDetail;
        diffuseColor.rgb = mix(diffuseColor.rgb, richNatural, 0.66);

        // Irregular Perlin-driven grass encroachment creeping organically onto outer trail edges!
        float edgeWave = cfFbm2D(vCfWorldPos.xz * 0.36 + vec2(-6.3, 19.4));
        float grassEncroach = smoothstep(0.50 + edgeWave * 0.28, 0.88 + edgeWave * 0.14, absCross);
        // Subtle scattered mossy/grassy tuft islands on softer dirt trails (never uniform lines)
        float centerTuft = ${isRocky ? '0.0' : 'smoothstep(0.75, 0.90, edgeWave) * smoothstep(0.22, 0.48, absCross) * 0.48'};
        float totalGrass = clamp(grassEncroach + centerTuft, 0.0, 0.94);
        vec3 lushGrass = mix(uGrassCol * 0.78, uGrassCol * 1.16, nFine) * mix(0.86, 1.12, microDetail * 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, lushGrass, totalGrass);

        // Progressive gravel/macadam shoulder feathering where a natural trail meets an asphalt road
        if (trans > 0.001 && vCfTrailMeta.z > 0.5) {
          float roadFade = smoothstep(0.24, 0.86, trans + (nMid - 0.5) * 0.48) * (1.0 - smoothstep(0.74, 0.96, absCross));
          vec3 roadDust = mix(uRoadCol, uGravelCol, 0.38) * mix(0.88, 1.12, nFine);
          diffuseColor.rgb = mix(diffuseColor.rgb, roadDust, roadFade * 0.66);
        }
      `;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uGrassCol;
        uniform vec3 uEarthCol;
        uniform vec3 uGravelCol;
        uniform vec3 uLitterCol;
        uniform vec3 uRoadCol;
        varying vec3 vCfWorldPos;
        varying vec3 vCfTrailMeta;
        ${GLSL_PERLIN_2D}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${fragmentBody}`,
      );
  };
  material.needsUpdate = true;
}

/**
 * Injects world-space triplanar texture projection into a rock/stone MeshStandardMaterial
 * (with full InstancedMesh support!) to completely eliminate UV stretching on irregular boulders.
 */
export function applyTriplanarRockShader(
  material: THREE.MeshStandardMaterial,
  worldTileScale = 0.42,
): void {
  const tileStr = worldTileScale.toFixed(4);
  material.customProgramCacheKey = () => `cf_triplanar_rock_${tileStr}_v1`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTriWorldPos;
        varying vec3 vTriWorldNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 triPos = vec4(transformed, 1.0);
        vec3 triNorm = objectNormal;
        #ifdef USE_INSTANCING
          triPos = instanceMatrix * triPos;
          triNorm = mat3(instanceMatrix) * triNorm;
        #endif
        vTriWorldPos = (modelMatrix * triPos).xyz;
        vTriWorldNormal = normalize(mat3(modelMatrix) * triNorm);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTriWorldPos;
        varying vec3 vTriWorldNormal;`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec3 triW = pow(abs(normalize(vTriWorldNormal)), vec3(4.0));
          triW /= max(triW.x + triW.y + triW.z, 0.0001);
          vec3 triCoord = vTriWorldPos * ${tileStr};
          vec4 txX = texture2D(map, triCoord.zy);
          vec4 txY = texture2D(map, triCoord.xz);
          vec4 txZ = texture2D(map, triCoord.xy);
          vec4 sampledDiffuseColor = txX * triW.x + txY * triW.y + txZ * triW.z;
          // Subtle upward moss/dust weathering on top horizontal rock ledges
          float topWeather = smoothstep(0.62, 0.94, vTriWorldNormal.y);
          sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, sampledDiffuseColor.rgb * vec3(0.95, 1.02, 0.88), topWeather * 0.28);
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          vec3 triWR = pow(abs(normalize(vTriWorldNormal)), vec3(4.0));
          triWR /= max(triWR.x + triWR.y + triWR.z, 0.0001);
          vec3 triCoordR = vTriWorldPos * ${tileStr};
          float rX = texture2D(roughnessMap, triCoordR.zy).g;
          float rY = texture2D(roughnessMap, triCoordR.xz).g;
          float rZ = texture2D(roughnessMap, triCoordR.xy).g;
          roughnessFactor *= (rX * triWR.x + rY * triWR.y + rZ * triWR.z);
        #endif`,
      );
  };
  material.needsUpdate = true;
}
