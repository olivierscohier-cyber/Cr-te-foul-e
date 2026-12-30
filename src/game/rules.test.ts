import test from 'node:test';
import assert from 'node:assert/strict';
import type * as THREE from 'three';
import {
  applyDailyReward,
  buildRaceCourse,
  buyEquipment,
  calculateRaceRewards,
  canAccessRace,
  canClaimDailyReward,
  computeCourseElevationTotals,
  computeRunnerDynamics,
  computeStartPosition,
  createDefaultStats,
  createInitialSaveState,
  rollDailyReward,
  sellEquipment,
  sellTickets,
  upgradeStat,
  validateCharacterStats,
} from './rules';
import { RACES_CATALOG } from './catalog';

test('default stats respect exact category limits (20/20/60)', () => {
  const d = createDefaultStats();
  assert.equal(validateCharacterStats(d.mental, d.physical, d.terrains).valid, true);

  const bad = { ...d.mental, concentre: 15, content: 10, impulsif: 0 };
  assert.equal(validateCharacterStats(bad, d.physical, d.terrains).valid, false);
});

test('starting budget lets player buy flask and nutrition and prevents overspending', () => {
  const s0 = createInitialSaveState();
  assert.equal(s0.money, 100);

  const buyFlask = buyEquipment(s0, 'hydro_flask_500');
  assert.equal(buyFlask.ok, true);
  assert.equal(buyFlask.state.money, 85);
  assert.equal(buyFlask.state.inventory.equippedHydrationId, 'hydro_flask_500');

  const buyGels = buyEquipment(buyFlask.state, 'nutri_gel', 3);
  assert.equal(buyGels.ok, true);
  assert.equal(buyGels.state.money, 79);
  assert.equal(buyGels.state.inventory.gelCount, 3);

  const failExpensive = buyEquipment(buyGels.state, 'shoe_apex_400');
  assert.equal(failExpensive.ok, false);
  assert.equal(failExpensive.state.money, 79);
});

test('selling equipment returns 50% of purchase price', () => {
  const s0 = createInitialSaveState();
  const bought = buyEquipment(s0, 'shoe_access_80');
  assert.equal(bought.ok, true);
  assert.equal(bought.state.money, 20);

  const sold = sellEquipment(bought.state, 'shoe_access_80');
  assert.equal(sold.ok, true);
  assert.equal(sold.earned, 40);
  assert.equal(sold.state.money, 60);
  assert.equal(sold.state.inventory.equippedShoesId, null);
});

test('ticket selling and characteristic upgrades work accurately', () => {
  const stats = createDefaultStats();
  let state = {
    ...createInitialSaveState(),
    tickets: 5,
    character: { name: 'Flo', sex: 'homme' as const, ...stats },
  };

  const up = upgradeStat(state, 'physical', 'endurant');
  assert.equal(up.ok, true);
  assert.equal(up.state.character?.physical.endurant, 9);
  assert.equal(up.state.tickets, 4);

  const sold = sellTickets(up.state, 2);
  assert.equal(sold.ok, true);
  assert.equal(sold.state.tickets, 2);
  assert.equal(sold.state.money, 120);
});

test('first race is free, front row start, rewards granted for top 10 only', () => {
  const village = RACES_CATALOG[0];
  const state = createInitialSaveState();
  const access = canAccessRace(state, village);
  assert.equal(access.unlocked, true);
  assert.equal(access.canAfford, true);

  assert.equal(computeStartPosition(null, 17), 1);
  assert.equal(computeStartPosition(7, 25), 7);

  const r1 = calculateRaceRewards(village, 1);
  assert.equal(r1.didTopTen, true);
  assert.ok(r1.money > 0 && r1.tickets > 0);

  const r10 = calculateRaceRewards(village, 10);
  assert.equal(r10.didTopTen, true);

  const r11 = calculateRaceRewards(village, 11);
  assert.equal(r11.didTopTen, false);
  assert.equal(r11.money, 0);
  assert.equal(r11.tickets, 0);
});

test('walking recovers energy while higher effort burns energy faster and terrain preference helps', () => {
  const stats = createDefaultStats();
  stats.terrains.neige = 2;
  stats.terrains.route = 18;
  const character = { name: 'Lea', sex: 'femme' as const, ...stats };
  const inv = createInitialSaveState().inventory;

  const walk = computeRunnerDynamics({
    character, inventory: inv, effort: 10, energy: 40,
    terrain: 'route', slope: 0, raceDistanceKm: 5, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  assert.equal(walk.isWalking, true);
  assert.ok(walk.energyDeltaPerSec > 0);

  const prefRoute = computeRunnerDynamics({
    character, inventory: inv, effort: 70, energy: 80,
    terrain: 'route', slope: 0, raceDistanceKm: 5, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  const weakSnow = computeRunnerDynamics({
    character, inventory: inv, effort: 70, energy: 80,
    terrain: 'neige', slope: 0, raceDistanceKm: 5, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  assert.ok(prefRoute.speedKmh > weakSnow.speedKmh);
  assert.ok(prefRoute.energyDeltaPerSec > weakSnow.energyDeltaPerSec); // less negative
});

test('daily rewards cap at once per day and unlock gel box, bag, or mountain pass', () => {
  const s0 = createInitialSaveState();
  assert.equal(canClaimDailyReward(s0, '2026-12-29'), true);

  const grantGel = rollDailyReward(s0, 0.1, '2026-12-29');
  assert.equal(grantGel.kind, 'gel_box');
  const s1 = applyDailyReward(s0, grantGel, '2026-12-29');
  assert.equal(canClaimDailyReward(s1, '2026-12-29'), false);
  assert.equal(canClaimDailyReward(s1, '2026-12-30'), true);
  assert.ok(s1.money > s0.money);

  const grantMountain = rollDailyReward(s1, 0.9, '2026-12-30');
  assert.equal(grantMountain.kind, 'mountain_pass');
  assert.equal(grantMountain.streak, 2);
  const s2 = applyDailyReward(s1, grantMountain, '2026-12-30');
  assert.ok(s2.freeRacePasses.length === 1);
});

test('generated course cumulative D+ and D- accurately match every race definition', () => {
  for (const race of RACES_CATALOG) {
    const course = buildRaceCourse(race);
    const totals = computeCourseElevationTotals(course);
    assert.ok(
      Math.abs(totals.gainM - race.elevationGainM) <= 3,
      `${race.id} D+ mismatch: got ${totals.gainM}, expected ${race.elevationGainM}`,
    );
    assert.ok(
      Math.abs(totals.lossM - race.elevationLossM) <= 3,
      `${race.id} D- mismatch: got ${totals.lossM}, expected ${race.elevationLossM}`,
    );
    assert.ok(course.some((s) => s.hasRiver), `${race.id} should feature a scenic river crossing`);
  }
});

test('classifyGLBFileName recognizes Jog Forward.glb, Walking.glb, and Jogging Stumble.glb', async () => {
  const { classifyGLBFileName, WALK_TO_JOG_SPEED_KMH } = await import('./glbRunnerManager');
  assert.equal(WALK_TO_JOG_SPEED_KMH, 6.5);
  assert.equal(classifyGLBFileName('Jog Forward.glb'), 'jog');
  assert.equal(classifyGLBFileName('Walking.glb'), 'walk');
  assert.equal(classifyGLBFileName('Jogging Stumble.glb'), 'stumble');
  assert.equal(classifyGLBFileName('unknown_mesh.glb'), null);
});

test('selectValidAnimationClip skips empty clips and alignClipTrackNames binds Mixamo colon & Blender dot tracks', async () => {
  const THREE = await import('three');
  const { selectValidAnimationClip, alignClipTrackNames, sanitizeSceneNodeNames } = await import('./glbRunnerManager');

  const emptyClip = new THREE.AnimationClip('Empty', 0, []);
  const shortClip = new THREE.AnimationClip('Tiny', 0.001, [
    new THREE.QuaternionKeyframeTrack('Hips.quaternion', [0], [0, 0, 0, 1]),
  ]);
  const fullClip = new THREE.AnimationClip('mixamo.com', 0.72, [
    new THREE.QuaternionKeyframeTrack('mixamorig:Hips.quaternion', [0, 0.72], [0, 0, 0, 1, 0, 0.2, 0, 0.98]),
    new THREE.QuaternionKeyframeTrack('mixamorigLeftUpLeg.001.quaternion', [0, 0.72], [0, 0, 0, 1, 0.3, 0, 0, 0.95]),
  ]);
  const idleClip = new THREE.AnimationClip('Idle', 2.0, [
    new THREE.QuaternionKeyframeTrack('mixamorig:Hips.quaternion', [0, 2.0], [0, 0, 0, 1, 0, 0, 0, 1]),
    new THREE.QuaternionKeyframeTrack('mixamorigLeftUpLeg.001.quaternion', [0, 2.0], [0, 0, 0, 1, 0, 0, 0, 1]),
  ]);

  const picked = selectValidAnimationClip([emptyClip, shortClip, fullClip, idleClip], 'jog');
  assert.equal(picked?.name, 'mixamo.com');

  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'mixamorig:Hips';
  const leftUpLeg = new THREE.Bone();
  leftUpLeg.name = 'mixamorig_LeftUpLeg';
  hips.add(leftUpLeg);
  root.add(hips);

  sanitizeSceneNodeNames(root);
  assert.ok(!hips.name.includes(':'), 'Sanitized bone name should not contain colon path delimiters');

  const aligned = alignClipTrackNames(fullClip, root);
  assert.equal(aligned.matchedTracks, 2);
  assert.equal(aligned.totalTracks, 2);
  assert.equal(aligned.clip.tracks[0].name, `${hips.name}.quaternion`);
  assert.equal(aligned.clip.tracks[1].name, `${leftUpLeg.name}.quaternion`);
});

test('runner at 0% energy suffers a severe exhaustion speed penalty below 6.5 km/h until recovering', () => {
  const stats = createDefaultStats();
  const character = { name: 'Flo', sex: 'homme' as const, ...stats };
  const inv = createInitialSaveState().inventory;

  const fullSprint = computeRunnerDynamics({
    character, inventory: inv, effort: 100, energy: 100,
    terrain: 'route', slope: 0, raceDistanceKm: 5, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  const emptySprint = computeRunnerDynamics({
    character, inventory: inv, effort: 100, energy: 0,
    terrain: 'route', slope: 0, raceDistanceKm: 5, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  const emptyUphill = computeRunnerDynamics({
    character, inventory: inv, effort: 100, energy: 0,
    terrain: 'montee', slope: 0.7, raceDistanceKm: 5, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  const emptyRecoverWalk = computeRunnerDynamics({
    character, inventory: inv, effort: 10, energy: 0,
    terrain: 'route', slope: 0, raceDistanceKm: 5, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });

  assert.ok(fullSprint.speedKmh > 15, `Full energy sprint should exceed 15 km/h (got ${fullSprint.speedKmh})`);
  assert.ok(emptySprint.speedKmh < 4.5, `0% energy sprint must drop sharply below 4.5 km/h (got ${emptySprint.speedKmh})`);
  assert.ok(emptySprint.speedKmh < fullSprint.speedKmh * 0.3, '0% energy should lose >70% of sprint speed');
  assert.equal(emptySprint.isWalking, true);
  assert.ok(emptySprint.energyDeltaPerSec < 0, 'High effort at 0% energy must not give free recovery');
  assert.ok(emptyUphill.speedKmh < emptySprint.speedKmh, 'Exhausted uphill should be even slower');
  assert.ok(emptyRecoverWalk.energyDeltaPerSec > 0, 'Lowering effort to <= 15% recovers energy from 0%');
});

test('horizon mountains never intrude onto or near the trail for any race in catalog', async () => {
  const { generateHorizonMountains } = await import('./rules');
  for (const race of RACES_CATALOG) {
    const segments = buildRaceCourse(race);
    // Reproduce exact ThreeRaceEngine spline coordinates
    let x = 0;
    let y = 0;
    let z = 0;
    let yaw = 0;
    const baseAlt = segments[0]?.altitudeM ?? race.baseAltitudeM;
    const altScale = race.biome === 'village' ? 0.085 : race.distanceKm >= 80 ? 0.022 : race.distanceKm >= 40 ? 0.036 : 0.055;
    const pathPts: { x: number; y: number; z: number; rx: number; rz: number; tx: number; tz: number }[] = [];
    for (let i = 0; i < segments.length; i++) {
      y = (segments[i].altitudeM - baseAlt) * altScale;
      yaw = Math.max(-0.55, Math.min(0.55, yaw + segments[i].curve * 0.048));
      const tx = Math.sin(yaw);
      const tz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = Math.sin(yaw);
      pathPts.push({ x, y, z, rx, rz, tx, tz });
      x += tx * 5.4;
      z += tz * 5.4;
    }

    const mountains = generateHorizonMountains(pathPts, race.biome, race.distanceKm, 125);
    assert.ok(mountains.length >= 10, `${race.id} should still have visible horizon mountains`);
    for (const m of mountains) {
      for (const p of pathPts) {
        const dist = Math.hypot(m.x - p.x, m.z - p.z);
        assert.ok(
          dist >= m.radius + 115,
          `${race.id} mountain at (${m.x.toFixed(1)}, ${m.z.toFixed(1)}, r=${m.radius.toFixed(1)}) is too close to path point (${p.x.toFixed(1)}, ${p.z.toFixed(1)}), dist=${dist.toFixed(1)}`,
        );
      }
    }
  }
});

test('AI competitors obey the exact same CharacterData, energy, mud, and exhaustion rules as the player', async () => {
  const { createBotCompetitorProfile, applySurfaceAndStumbleModifiers } = await import('./rules');
  const village = RACES_CATALOG[0];
  const bot = createBotCompetitorProfile(3, village.botCount, village, 'Lucas', 'homme');

  // All bot stats stay within legal [0..20] bounds
  for (const val of [
    ...Object.values(bot.character.mental),
    ...Object.values(bot.character.physical),
    ...Object.values(bot.character.terrains),
  ]) {
    assert.ok(val >= 0 && val <= 20, `Bot stat out of bounds: ${val}`);
  }

  const botNormal = computeRunnerDynamics({
    character: bot.character,
    inventory: bot.inventory,
    effort: 80,
    energy: 80,
    terrain: 'route',
    slope: 0,
    raceDistanceKm: village.distanceKm,
    boostTimer: 0,
    boostStrength: 0,
    hydrationTimer: 0,
  });
  const botExhausted = computeRunnerDynamics({
    character: bot.character,
    inventory: bot.inventory,
    effort: 80,
    energy: 0,
    terrain: 'route',
    slope: 0,
    raceDistanceKm: village.distanceKm,
    boostTimer: 0,
    boostStrength: 0,
    hydrationTimer: 0,
  });
  assert.ok(botNormal.energyDeltaPerSec < 0, 'Bot burns energy while running');
  assert.ok(botExhausted.speedKmh < 4.5, 'Bot suffers identical 0% energy bonk');
  assert.ok(
    applySurfaceAndStumbleModifiers(botNormal.speedKmh, true, true) <
      applySurfaceAndStumbleModifiers(botNormal.speedKmh, false, false) * 0.55,
    'Mud and stumble slow bots identically to the player',
  );
});

test('runner collisions slow down, penalize, and separate BOTH colliding runners symmetrically', async () => {
  const { resolveRunnerCollision, applySurfaceAndStumbleModifiers } = await import('./rules');
  const player = { progress: 0.25, laneX: 0.05, energy: 80, stumbleSlowTimer: 0, bumpCooldown: 0 };
  const bot = { progress: 0.2505, laneX: -0.05, energy: 80, stumbleSlowTimer: 0, bumpCooldown: 0 };

  const res = resolveRunnerCollision(player, bot, 0.0022, 0.28);
  assert.equal(res.collided, true);
  assert.equal(res.triggeredImpact, true);

  // Both runners must receive identical slowdown duration, energy loss, and setback
  assert.ok(player.stumbleSlowTimer > 0.5 && bot.stumbleSlowTimer > 0.5);
  assert.equal(player.stumbleSlowTimer, bot.stumbleSlowTimer);
  assert.equal(player.energy, bot.energy);
  assert.ok(player.energy < 80);
  assert.ok(Math.abs(player.laneX - bot.laneX) >= 0.28, 'Runners must be separated laterally');

  const baseSpeed = 14.0;
  const playerSlowed = applySurfaceAndStumbleModifiers(baseSpeed, false, player.stumbleSlowTimer > 0);
  const botSlowed = applySurfaceAndStumbleModifiers(baseSpeed, false, bot.stumbleSlowTimer > 0);
  assert.equal(playerSlowed, botSlowed);
  assert.ok(playerSlowed < baseSpeed * 0.6, 'Both runners must be visibly slowed after colliding');
});

test('strict keyword clip classification binds jog/walk/stumble/victory and NEVER leaks Victory into locomotion', async () => {
  const THREE = await import('three');
  const { classifyClipNameStrict, selectValidAnimationClip } = await import('./glbRunnerManager');

  assert.equal(classifyClipNameStrict('Jog Forward'), 'jog');
  assert.equal(classifyClipNameStrict('Run_Loop'), 'jog');
  assert.equal(classifyClipNameStrict('Walking.glb'), 'walk');
  assert.equal(classifyClipNameStrict('Jogging Stumble.glb'), 'stumble');
  assert.equal(classifyClipNameStrict('Victory_Cheer'), 'victory');
  assert.equal(classifyClipNameStrict('Win_Pose.glb'), 'victory');
  assert.equal(classifyClipNameStrict('mixamo.com'), null);

  const track = new THREE.QuaternionKeyframeTrack('Hips.quaternion', [0, 0.8], [0, 0, 0, 1, 0, 0.1, 0, 0.99]);
  const victoryClip = new THREE.AnimationClip('Victory_Dance', 1.5, [track]);
  const winClip = new THREE.AnimationClip('Win_Celebration', 1.2, [track]);
  const jogClip = new THREE.AnimationClip('Jog_Forward', 0.7, [track]);
  const walkClip = new THREE.AnimationClip('Walking', 1.1, [track]);
  const stumbleClip = new THREE.AnimationClip('Jogging_Stumble', 1.0, [track]);

  // Victory clip alone must NEVER be returned for jog, walk, or stumble!
  assert.equal(selectValidAnimationClip([victoryClip, winClip], 'jog'), null);
  assert.equal(selectValidAnimationClip([victoryClip, winClip], 'walk'), null);
  assert.equal(selectValidAnimationClip([victoryClip, winClip], 'stumble'), null);
  assert.equal(selectValidAnimationClip([victoryClip, winClip], 'victory')?.name, 'Victory_Dance');

  // Multi-clip pack with Victory first must still pick exact strict keyword clips
  const all = [victoryClip, walkClip, stumbleClip, jogClip];
  assert.equal(selectValidAnimationClip(all, 'jog')?.name, 'Jog_Forward');
  assert.equal(selectValidAnimationClip(all, 'walk')?.name, 'Walking');
  assert.equal(selectValidAnimationClip(all, 'stumble')?.name, 'Jogging_Stumble');
  assert.equal(selectValidAnimationClip(all, 'victory')?.name, 'Victory_Dance');
});

test('Victory animation is strictly forbidden during the race and triggers ONLY when distance >= raceTotalDistance', async () => {
  const THREE = await import('three');
  const { GLBRunnerManager } = await import('./glbRunnerManager');

  const scene = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 1.76, 0.3),
    new THREE.MeshStandardMaterial({ color: 0xffffff, name: 'Jersey_Mat' }),
  );
  mesh.name = 'Runner_Body';
  scene.add(mesh);

  const track = new THREE.QuaternionKeyframeTrack('Runner_Body.quaternion', [0, 0.8], [0, 0, 0, 1, 0, 0.2, 0, 0.98]);
  const mgr = new GLBRunnerManager();
  mgr.registerLoadedScenes([
    {
      fileName: 'Character_Pack.glb',
      scene,
      animations: [
        new THREE.AnimationClip('Victory', 1.4, [track]),
        new THREE.AnimationClip('Jog Forward', 0.7, [track]),
        new THREE.AnimationClip('Walking', 1.1, [track]),
        new THREE.AnimationClip('Jogging Stumble', 1.0, [track]),
      ],
    },
  ]);

  const bound = mgr.getBoundClips();
  assert.ok(bound.jog && bound.walk && bound.stumble && bound.victory, 'All 4 clips should bind strictly');

  const rig = mgr.createRunnerRig(
    {
      jerseyColor: '#2563eb',
      shortsColor: '#182026',
      skinColor: '#e8bea3',
      hairColor: '#261d19',
      shoeAccent: '#f97316',
      bibText: '104',
      isPlayer: false,
      longHair: false,
      hasPack: false,
      buildScale: 1.03,
      buildWidthScale: 1.05,
      buildDepthScale: 0.96,
    },
    false,
  );

  // Even at 0 km/h (stopped) or fast running, Victory must NEVER play during the race
  rig.updateAnimation?.(0.1, 0, true, 0, false, false);
  assert.notEqual(rig.getAnimState?.(), 'victory', 'Stopped runner during race must not play Victory');
  assert.equal(rig.getAnimState?.(), 'walk');

  rig.updateAnimation?.(0.1, 13.5, false, 0, false, false);
  assert.equal(rig.getAnimState?.(), 'jog');

  // Trying to trigger Victory before finish line MUST be rejected
  assert.equal(rig.triggerVictory?.(4.95, 5.0), false);
  rig.updateAnimation?.(0.1, 12.0, false, 0, false, false);
  assert.notEqual(rig.getAnimState?.(), 'victory');

  // Crossing finish line (distance >= raceTotalDistance) MUST unlock Victory
  assert.equal(rig.triggerVictory?.(5.0, 5.0), true);
  rig.updateAnimation?.(0.1, 0, false, 0, false, false);
  assert.equal(rig.getAnimState?.(), 'victory');
  rig.dispose();
});

test('cloned GLB runners have independent materials, distinct outfit colors, varied height/build, and dorsal bib kit', async () => {
  const THREE = await import('three');
  const { GLBRunnerManager } = await import('./glbRunnerManager');

  const baseScene = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 1.76, 0.3),
    new THREE.MeshStandardMaterial({ color: 0xffffff, name: 'Shirt_Material' }),
  );
  body.name = 'Torso_Mesh';
  baseScene.add(body);

  const track = new THREE.QuaternionKeyframeTrack('Torso_Mesh.quaternion', [0, 0.7], [0, 0, 0, 1, 0, 0.1, 0, 0.99]);
  const mgr = new GLBRunnerManager();
  mgr.registerLoadedScenes([
    {
      fileName: 'Jog Forward.glb',
      scene: baseScene,
      animations: [new THREE.AnimationClip('Jog Forward', 0.7, [track])],
    },
  ]);

  const rigA = mgr.createRunnerRig(
    {
      jerseyColor: '#dc2626',
      shortsColor: '#182026',
      skinColor: '#e8bea3',
      hairColor: '#261d19',
      shoeAccent: '#f97316',
      bibText: '101',
      isPlayer: false,
      longHair: false,
      hasPack: false,
      buildScale: 0.95,
      buildWidthScale: 0.94,
      buildDepthScale: 0.96,
    },
    false,
  );
  const rigB = mgr.createRunnerRig(
    {
      jerseyColor: '#39e628',
      shortsColor: '#1e2f38',
      skinColor: '#b9815a',
      hairColor: '#4a3121',
      shoeAccent: '#38bdf8',
      bibText: '104',
      isPlayer: false,
      longHair: true,
      hasPack: false,
      buildScale: 1.05,
      buildWidthScale: 1.06,
      buildDepthScale: 1.04,
    },
    false,
  );

  const meshA = rigA.root.getObjectByName('Torso_Mesh') as THREE.Mesh;
  const meshB = rigB.root.getObjectByName('Torso_Mesh') as THREE.Mesh;
  assert.ok(meshA && meshB);
  assert.notEqual(meshA.material, meshB.material, 'Each cloned runner must own an independent Material instance');

  const matA = meshA.material as THREE.MeshStandardMaterial;
  const matB = meshB.material as THREE.MeshStandardMaterial;
  assert.notEqual(matA.color.getHexString(), matB.color.getHexString(), 'Runners must have distinct outfit colors');
  assert.equal(matA.color.getHexString(), new THREE.Color('#dc2626').getHexString());
  assert.equal(matB.color.getHexString(), new THREE.Color('#39e628').getHexString());

  // Height and build/frame variation
  assert.ok(rigA.root.scale.y >= 0.94 && rigA.root.scale.y <= 1.06);
  assert.ok(rigB.root.scale.y >= 0.94 && rigB.root.scale.y <= 1.06);
  assert.notEqual(rigA.root.scale.y, rigB.root.scale.y);
  assert.notEqual(rigA.root.scale.x, rigB.root.scale.x);
  assert.notEqual(rigA.root.scale.z, rigB.root.scale.z);

  // Dorsal bib & colored band mounted on back
  assert.ok(rigA.root.getObjectByName('RunnerDorsalKit'), 'Runner A must have visible dorsal bib & band kit');
  assert.ok(rigB.root.getObjectByName('RunnerDorsalKit'), 'Runner B must have visible dorsal bib & band kit');

  rigA.dispose();
  rigB.dispose();
});

test('analog thumbstick applies deadzone, smooth precision curve, and clamps cleanly to [-1, 1]', async () => {
  const { computeThumbstickAxis, resolveCombinedSteerInput } = await import('./controls');

  // Inside deadzone -> zero jitter
  assert.equal(computeThumbstickAxis(0, 50), 0);
  assert.equal(computeThumbstickAxis(5, 50, 0.14), 0);
  assert.equal(computeThumbstickAxis(-6, 50, 0.14), 0);

  // Mid deflection -> smooth progressive steering (smaller than raw linear for micro-precision)
  const midRight = computeThumbstickAxis(25, 50, 0.14);
  const midLeft = computeThumbstickAxis(-25, 50, 0.14);
  assert.ok(midRight > 0 && midRight < 0.5, `Expected smooth mid-right response, got ${midRight}`);
  assert.equal(midLeft, -midRight, 'Steering response must be symmetric left/right');

  // Full deflection and beyond -> clamped to exact -1 / +1
  assert.equal(computeThumbstickAxis(50, 50, 0.14), 1);
  assert.equal(computeThumbstickAxis(120, 50, 0.14), 1);
  assert.equal(computeThumbstickAxis(-95, 50, 0.14), -1);

  // Combined input merges touch gamepad, hardware gamepad (with deadzone), and keyboard cleanly clamped to [-1, 1]
  assert.equal(resolveCombinedSteerInput(0.75, false, false, 0), 0.75);
  assert.equal(resolveCombinedSteerInput(0, false, false, 0.08), 0); // hardware deadzone
  assert.equal(resolveCombinedSteerInput(0, false, false, -0.6), -0.6);
  assert.equal(resolveCombinedSteerInput(0, true, false, 0), -1);
  assert.equal(resolveCombinedSteerInput(0, false, true, 0), 1);
  assert.equal(resolveCombinedSteerInput(0, true, true, 0), 0);
  assert.equal(resolveCombinedSteerInput(0.8, false, true, 0.5), 1); // clamped
});

test('classifyGLBGender cleanly separates all 8 _male and _female filenames without _female leaking into male', async () => {
  const { classifyGLBGender, classifyGLBFileName } = await import('./glbRunnerManager');

  const maleFiles: [string, 'jog' | 'walk' | 'stumble' | 'victory'][] = [
    ['Jog Forward_male.glb', 'jog'],
    ['Walking_male.glb', 'walk'],
    ['Jogging Stumble_male.glb', 'stumble'],
    ['Victory_male.glb', 'victory'],
  ];
  const femaleFiles: [string, 'jog' | 'walk' | 'stumble' | 'victory'][] = [
    ['Jog Forward_female.glb', 'jog'],
    ['Walking_female.glb', 'walk'],
    ['Jogging Stumble_female.glb', 'stumble'],
    ['Victory_female.glb', 'victory'],
  ];

  for (const [name, role] of maleFiles) {
    assert.equal(classifyGLBGender(name), 'male', `${name} must classify as male`);
    assert.equal(classifyGLBFileName(name), role, `${name} must classify role=${role}`);
  }
  for (const [name, role] of femaleFiles) {
    assert.equal(classifyGLBGender(name), 'female', `${name} must classify as female (never male!)`);
    assert.equal(classifyGLBFileName(name), role, `${name} must classify role=${role}`);
  }
  assert.equal(classifyGLBGender('Jog Forward.glb'), null);
});

test('GLBRunnerManager loads 8 gendered files with strict clip isolation, independent Box3 y=0 grounding, and 50/50 mixed peloton', async () => {
  const THREE = await import('three');
  const { GLBRunnerManager, formatGLBStatusBadge } = await import('./glbRunnerManager');

  // Helper building a simple character mesh whose bottom sits at rawMinY and total height is rawHeight
  const makeGenderMesh = (meshName: string, rawMinY: number, rawHeight: number) => {
    const group = new THREE.Group();
    const geom = new THREE.BoxGeometry(0.36, rawHeight, 0.24);
    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({ color: 0xffffff, name: `${meshName}_Mat` }),
    );
    mesh.name = meshName;
    mesh.position.y = rawMinY + rawHeight / 2;
    group.add(mesh);
    return group;
  };

  // Deliberately offset male feet underground (-0.35m, tall 2.00m) and female feet floating (+0.42m, shorter 1.50m)
  const maleJogScene = makeGenderMesh('Male_Body', -0.35, 2.0);
  const femaleJogScene = makeGenderMesh('Female_Body', 0.42, 1.5);

  const maleTrack = new THREE.QuaternionKeyframeTrack('Male_Body.quaternion', [0, 0.7], [0, 0, 0, 1, 0, 0.15, 0, 0.98]);
  const femaleTrack = new THREE.QuaternionKeyframeTrack('Female_Body.quaternion', [0, 0.65], [0, 0, 0, 1, 0, -0.15, 0, 0.98]);

  const mgr = new GLBRunnerManager();
  const status = mgr.registerLoadedScenes([
    { fileName: 'Jog Forward_male.glb', scene: maleJogScene, animations: [new THREE.AnimationClip('mixamo.com', 0.7, [maleTrack])] },
    { fileName: 'Walking_male.glb', scene: makeGenderMesh('Male_Walk', 0, 2.0), animations: [new THREE.AnimationClip('mixamo.com', 1.1, [maleTrack])] },
    { fileName: 'Jogging Stumble_male.glb', scene: makeGenderMesh('Male_Stumble', 0, 2.0), animations: [new THREE.AnimationClip('mixamo.com', 0.95, [maleTrack])] },
    { fileName: 'Victory_male.glb', scene: makeGenderMesh('Male_Victory', 0, 2.0), animations: [new THREE.AnimationClip('mixamo.com', 1.3, [maleTrack])] },
    { fileName: 'Jog Forward_female.glb', scene: femaleJogScene, animations: [new THREE.AnimationClip('mixamo.com', 0.65, [femaleTrack])] },
    { fileName: 'Walking_female.glb', scene: makeGenderMesh('Female_Walk', 0, 1.5), animations: [new THREE.AnimationClip('mixamo.com', 1.0, [femaleTrack])] },
    { fileName: 'Jogging Stumble_female.glb', scene: makeGenderMesh('Female_Stumble', 0, 1.5), animations: [new THREE.AnimationClip('mixamo.com', 0.9, [femaleTrack])] },
    { fileName: 'Victory_female.glb', scene: makeGenderMesh('Female_Victory', 0, 1.5), animations: [new THREE.AnimationClip('mixamo.com', 1.25, [femaleTrack])] },
  ]);

  assert.equal(status.hasCustomModels, true);
  assert.equal(status.count, 8);
  assert.equal(status.packs.male.count, 4);
  assert.equal(status.packs.female.count, 4);
  assert.equal(status.packs.male.baseFileName, 'Jog Forward_male.glb');
  assert.equal(status.packs.female.baseFileName, 'Jog Forward_female.glb');
  assert.equal(formatGLBStatusBadge(status), 'H:4 F:4');

  // Strict clip isolation: male clips ONLY target Male_Body, female clips ONLY target Female_Body
  const maleClips = mgr.getBoundClips('male');
  const femaleClips = mgr.getBoundClips('female');
  for (const role of ['jog', 'walk', 'stumble', 'victory'] as const) {
    assert.ok(maleClips[role], `male ${role} clip must be bound`);
    assert.ok(femaleClips[role], `female ${role} clip must be bound`);
    assert.equal(maleClips[role]!.name, `${role}_male`);
    assert.equal(femaleClips[role]!.name, `${role}_female`);
    assert.equal(maleClips[role]!.tracks[0].name, 'Male_Body.quaternion');
    assert.equal(femaleClips[role]!.tracks[0].name, 'Female_Body.quaternion');
  }

  // Independent Box3 grounding: BOTH male and female rigs must rest with feet at exact y = 0
  const maleRig = mgr.createRunnerRig(
    {
      jerseyColor: '#2563eb',
      shortsColor: '#182026',
      skinColor: '#e8bea3',
      hairColor: '#261d19',
      shoeAccent: '#f97316',
      bibText: '1',
      isPlayer: true,
      longHair: false,
      gender: 'male',
      hasPack: false,
      buildScale: 1.04,
    },
    false,
  );
  const femaleRig = mgr.createRunnerRig(
    {
      jerseyColor: '#dc2626',
      shortsColor: '#182026',
      skinColor: '#e8bea3',
      hairColor: '#3a2417',
      shoeAccent: '#38bdf8',
      bibText: '2',
      isPlayer: false,
      longHair: true,
      gender: 'female',
      hasPack: false,
      buildScale: 0.96,
    },
    false,
  );

  assert.equal(maleRig.gender, 'male');
  assert.equal(femaleRig.gender, 'female');
  assert.ok(maleRig.root.getObjectByName('Male_Body'), 'Male rig must use Jog Forward_male.glb mesh');
  assert.equal(maleRig.root.getObjectByName('Female_Body'), undefined);
  assert.ok(femaleRig.root.getObjectByName('Female_Body'), 'Female rig must use Jog Forward_female.glb mesh');
  assert.equal(femaleRig.root.getObjectByName('Male_Body'), undefined);

  maleRig.root.updateMatrixWorld(true);
  femaleRig.root.updateMatrixWorld(true);
  const maleBox = new THREE.Box3().setFromObject(maleRig.root);
  const femaleBox = new THREE.Box3().setFromObject(femaleRig.root);
  assert.ok(Math.abs(maleBox.min.y) < 1e-3, `Male feet must sit at y=0, got ${maleBox.min.y}`);
  assert.ok(Math.abs(femaleBox.min.y) < 1e-3, `Female feet must sit at y=0, got ${femaleBox.min.y}`);

  // Scale clamping strictly within 0.95..1.05 and 50/50 mixed peloton distribution
  const tooSmall = mgr.createRunnerRig(
    {
      jerseyColor: '#16a34a',
      shortsColor: '#182026',
      skinColor: '#e8bea3',
      hairColor: '#261d19',
      shoeAccent: '#f97316',
      bibText: '99',
      isPlayer: false,
      longHair: false,
      gender: 'male',
      hasPack: false,
      buildScale: 0.7,
    },
    false,
  );
  assert.equal(tooSmall.root.scale.y, 0.95);
  tooSmall.dispose();

  let maleCount = 0;
  let femaleCount = 0;
  for (let i = 0; i < 20; i++) {
    const g = i % 2 === 0 ? 'female' : 'male';
    const scale = 0.95 + ((i * 5 + 2) % 11) * 0.01;
    assert.ok(scale >= 0.95 && scale <= 1.05, `Bot scale ${scale} out of [0.95, 1.05]`);
    const botRig = mgr.createRunnerRig(
      {
        jerseyColor: '#eab308',
        shortsColor: '#182026',
        skinColor: '#e8bea3',
        hairColor: '#261d19',
        shoeAccent: '#f97316',
        bibText: String(100 + i),
        isPlayer: false,
        longHair: g === 'female',
        gender: g,
        hasPack: false,
        buildScale: scale,
      },
      false,
    );
    if (botRig.gender === 'male') maleCount++;
    else femaleCount++;
    botRig.dispose();
  }
  assert.equal(maleCount, 10);
  assert.equal(femaleCount, 10);

  maleRig.dispose();
  femaleRig.dispose();
});

test('TrailParticleSystem recycles THREE.Points, scales ochre dust by speed (zero walking, dense sprint/stumble), and switches to fast-gravity water splashes in wet/stream zones', async () => {
  const THREE = await import('three');
  const {
    TrailParticleSystem,
    computeFootEmissionProfile,
    OCHRE_DUST_PALETTE,
    WATER_SPLASH_PALETTE,
    DUST_GRAVITY_MS2,
    WATER_SPLASH_GRAVITY_MS2,
  } = await import('./trailParticles');

  // 1. Speed-proportional ochre dust emission on dry trail
  const walkDry = computeFootEmissionProfile({
    speedKmh: 4.8,
    isWalking: true,
    isSprinting: false,
    isStumbling: false,
    terrain: 'foret',
    inMud: false,
    overRiver: false,
  });
  const jogDry = computeFootEmissionProfile({
    speedKmh: 10.5,
    isWalking: false,
    isSprinting: false,
    isStumbling: false,
    terrain: 'foret',
    inMud: false,
    overRiver: false,
  });
  const sprintDry = computeFootEmissionProfile({
    speedKmh: 15.8,
    isWalking: false,
    isSprinting: true,
    isStumbling: false,
    terrain: 'foret',
    inMud: false,
    overRiver: false,
  });
  const stumbleDry = computeFootEmissionProfile({
    speedKmh: 8.5,
    isWalking: false,
    isSprinting: false,
    isStumbling: true,
    terrain: 'foret',
    inMud: false,
    overRiver: false,
  });

  assert.equal(walkDry.kind, 'dust');
  assert.equal(walkDry.count, 0, 'Walking must emit near-zero dust');
  assert.equal(jogDry.kind, 'dust');
  assert.equal(jogDry.palette, OCHRE_DUST_PALETTE);
  assert.ok(jogDry.count >= 1 && jogDry.count < sprintDry.count, 'Sprint must emit denser dust than moderate jog');
  assert.ok(stumbleDry.count >= sprintDry.count, 'Stumble must emit a dense kicked-dirt burst');

  // 2. Wet zones & stream crossings switch to translucent water droplets with much stronger gravity
  const streamSplash = computeFootEmissionProfile({
    speedKmh: 12.0,
    isWalking: false,
    isSprinting: false,
    isStumbling: false,
    terrain: 'route',
    inMud: false,
    overRiver: true,
  });
  const mudSplash = computeFootEmissionProfile({
    speedKmh: 11.5,
    isWalking: false,
    isSprinting: false,
    isStumbling: false,
    terrain: 'foret',
    inMud: true,
    overRiver: false,
  });

  assert.equal(streamSplash.kind, 'splash');
  assert.equal(streamSplash.palette, WATER_SPLASH_PALETTE);
  assert.equal(streamSplash.gravity, WATER_SPLASH_GRAVITY_MS2);
  assert.ok(streamSplash.gravity < DUST_GRAVITY_MS2 * 10, 'Water splashes must fall much faster than floating dust');
  assert.equal(mudSplash.kind, 'splash');
  assert.ok(mudSplash.gravity < -10, 'Wet mud splashes must also use fast downward gravity');

  // 3. Recycled THREE.Points ring buffer never exceeds fixed capacity and updates physics cleanly
  const sys = new TrailParticleSystem(40);
  assert.ok(sys.points instanceof THREE.Points, 'Particle renderer must be a single THREE.Points instance');

  const origin = new THREE.Vector3(0, 1.0, 0);
  // Emit dry sprint dust (should populate dustCount)
  const emittedDust = sys.emitFootstep(origin, 0, 1, {
    speedKmh: 15.5,
    isWalking: false,
    isSprinting: true,
    isStumbling: false,
    terrain: 'foret',
    inMud: false,
    overRiver: false,
  });
  assert.ok(emittedDust >= 5);
  assert.equal(sys.getSnapshot().dustCount, emittedDust);

  // Emit stream splash droplets (should populate splashCount with kind=1 and stronger gravity)
  const emittedSplash = sys.emitFootstep(origin, 0, -1, {
    speedKmh: 13.0,
    isWalking: false,
    isSprinting: false,
    isStumbling: false,
    terrain: 'route',
    inMud: false,
    overRiver: true,
  });
  assert.ok(emittedSplash >= 3);
  assert.equal(sys.getSnapshot().splashCount, emittedSplash);

  const kin = sys.getActiveParticleKinematics();
  const dustSample = kin.find((k) => k.kind === 0);
  const splashSample = kin.find((k) => k.kind === 1);
  assert.ok(dustSample && splashSample);
  assert.ok(splashSample.gravity < dustSample.gravity, 'Splash particles must experience faster downward gravity');

  // Flood beyond capacity=40 to verify ring-buffer recycling without exceeding capacity
  for (let n = 0; n < 15; n++) {
    sys.emitStumbleBurst(origin, 0, 'foret', false, false, 12.0);
  }
  assert.ok(sys.getSnapshot().activeCount <= 40, 'Recycled pool must never exceed fixed capacity');

  // Advance simulation until all particles expire cleanly
  for (let step = 0; step < 40; step++) {
    sys.update(0.05);
  }
  assert.equal(sys.getSnapshot().activeCount, 0, 'All expired particles must deactivate cleanly');
  sys.dispose();
});

test('dynamic weather evolves cleanly across kilometers: misty morning (altitude-clearing fog) -> forest sun (halo + gobo) -> trail rain (wet low-roughness + rain streaks)', async () => {
  const {
    evaluateWeatherState,
    computeWetTrailMaterialParams,
    WeatherEffectsController,
  } = await import('./weatherSystem');

  // 1. Kilometer progression in auto mode
  const startValley = evaluateWeatherState(0.05, 420, 420, 320, 'forest', 'auto');
  const startSummit = evaluateWeatherState(0.05, 680, 420, 320, 'forest', 'auto');
  const midSun = evaluateWeatherState(0.50, 560, 420, 320, 'forest', 'auto');
  const lateRain = evaluateWeatherState(0.86, 520, 420, 320, 'forest', 'auto');

  assert.equal(startValley.mood, 'misty_morning');
  assert.equal(midSun.mood, 'forest_sun');
  assert.equal(lateRain.mood, 'trail_rain');

  // Valley mist must be dense at base altitude and clearly thin out as altitude increases
  assert.ok(
    startValley.fogDensity > startSummit.fogDensity * 2.0,
    `Expected valley fog (${startValley.fogDensity}) to be much denser than high-altitude fog (${startSummit.fogDensity})`,
  );
  assert.ok(startValley.sunElevationDeg < midSun.sunElevationDeg, 'Misty morning sun must be lower/grazing than midday forest sun');

  // Plein soleil en forêt must maximize soft sun halo and dappled foliage canopy shadow gobo
  assert.ok(midSun.sunHaloOpacity > 0.85, 'Forest sun must display strong soft sun halo');
  assert.ok(midSun.canopyGoboOpacity > 0.4, 'Forest sun must project dappled foliage shadows');
  assert.equal(midSun.trailWetness, 0, 'Dry forest sun must keep trail dry');

  // Averse de trail must darken exposure/sky, activate rain, and soak trail roughness for wet reflections
  assert.ok(lateRain.rainWeight > 0.95);
  assert.ok(lateRain.exposure < midSun.exposure, 'Stormy rain sky must darken overall exposure');
  assert.ok(lateRain.trailWetness > 0.95, 'Trail rain must saturate trail wetness');

  const dryPbr = computeWetTrailMaterialParams(0.95, 0.0, 1.0, 0, false);
  const wetPbr = computeWetTrailMaterialParams(0.95, 0.0, 1.0, lateRain.trailWetness, false);
  assert.equal(dryPbr.roughness, 0.95);
  assert.ok(wetPbr.roughness < 0.35, `Wet trail roughness (${wetPbr.roughness}) must drop dramatically for glossy reflections`);
  assert.ok(wetPbr.envMapIntensity > dryPbr.envMapIntensity * 1.25, 'Wet trail must boost reflective envMapIntensity');

  // WeatherEffectsController initializes & updates cleanly in headless Node without throwing
  const THREE = await import('three');
  const fx = new WeatherEffectsController(180);
  assert.equal(fx.getRainStreakCount(), 180);
  fx.update(
    0.016,
    lateRain,
    new THREE.Vector3(0.4, 0.3, -0.85).normalize(),
    new THREE.Vector3(0, 1, 0),
    0.85,
    1200,
    () => ({ x: 0, y: 0, z: -10, tx: 0, ty: 0, tz: -1, rx: 1, rz: 0, yaw: 0 }),
  );
  fx.dispose();
});

test('rain slip hazard increases stumble risk ONLY during rain on fast turns or fast descents and scales down with grip/resistance', async () => {
  const { computeRainSlipRiskPerSec } = await import('./weatherSystem');

  // Dry weather -> zero slip risk even in fast sharp descent
  assert.equal(
    computeRainSlipRiskPerSec({
      rainIntensity: 0,
      speedKmh: 16.5,
      slope: -0.7,
      curveAbs: 0.9,
      lateralSpeedAbs: 1.9,
    }),
    0,
  );

  // Rain while walking slowly -> zero slip risk
  assert.equal(
    computeRainSlipRiskPerSec({
      rainIntensity: 1,
      speedKmh: 6.2,
      slope: -0.6,
      curveAbs: 0.8,
      lateralSpeedAbs: 1.5,
    }),
    0,
  );

  // Rain on flat straight run -> zero slip risk
  assert.equal(
    computeRainSlipRiskPerSec({
      rainIntensity: 1,
      speedKmh: 14.5,
      slope: 0.0,
      curveAbs: 0.05,
      lateralSpeedAbs: 0.2,
    }),
    0,
  );

  // Rain + fast sharp corner -> elevated slip risk
  const fastCornerRisk = computeRainSlipRiskPerSec({
    rainIntensity: 1,
    speedKmh: 15.0,
    slope: 0.0,
    curveAbs: 0.78,
    lateralSpeedAbs: 1.6,
    shoeBonus: 0,
    resistanceStat: 6,
  });
  assert.ok(fastCornerRisk > 0.08 && fastCornerRisk <= 0.24, `Expected fair elevated corner slip risk, got ${fastCornerRisk}`);

  // Rain + fast steep descent -> elevated slip risk
  const fastDescentRisk = computeRainSlipRiskPerSec({
    rainIntensity: 1,
    speedKmh: 15.5,
    slope: -0.65,
    curveAbs: 0.1,
    lateralSpeedAbs: 0.2,
    shoeBonus: 0,
    resistanceStat: 6,
  });
  assert.ok(fastDescentRisk > 0.08 && fastDescentRisk <= 0.24, `Expected fair elevated descent slip risk, got ${fastDescentRisk}`);

  // Better shoes & higher resistance reduce the slip hazard
  const grippedRisk = computeRainSlipRiskPerSec({
    rainIntensity: 1,
    speedKmh: 15.5,
    slope: -0.65,
    curveAbs: 0.1,
    lateralSpeedAbs: 0.2,
    shoeBonus: 1.2,
    resistanceStat: 18,
  });
  assert.ok(grippedRisk < fastDescentRisk, 'Better shoes and resistance must lower wet-ground slip risk');
});

test('GPU vegetation wind keeps roots fixed at zero displacement while tips sway smoothly with uTime and injects valid onBeforeCompile shader', async () => {
  const THREE = await import('three');
  const {
    GRASS_WIND_CONFIG,
    FERN_WIND_CONFIG,
    TREE_FOLIAGE_WIND_CONFIG,
    applyGPUWindToMaterial,
    computeWindStrengthForWeather,
    createSharedWindUniforms,
    evaluateWindDisplacementCpu,
  } = await import('./vegetationWind');

  // 1. Grass, fern, and tree roots must have exact 0 displacement at any time/wind strength
  const grassRoot = evaluateWindDisplacementCpu({ x: 0.02, y: 0.0, z: -0.01 }, { x: 12, z: -30 }, 3.7, 1.8, GRASS_WIND_CONFIG);
  assert.equal(grassRoot.flex, 0);
  assert.equal(grassRoot.dx, 0);
  assert.equal(grassRoot.dy, 0);
  assert.equal(grassRoot.dz, 0);

  const fernRoot = evaluateWindDisplacementCpu({ x: 0.02, y: 0.02, z: 0.01 }, { x: 5, z: -14 }, 2.1, 1.5, FERN_WIND_CONFIG);
  assert.equal(fernRoot.flex, 0);
  assert.equal(fernRoot.dx, 0);

  const treeBase = evaluateWindDisplacementCpu({ x: 0.0, y: 1.2, z: 0.0 }, { x: -8, z: -20 }, 4.5, 1.6, TREE_FOLIAGE_WIND_CONFIG);
  assert.equal(treeBase.flex, 0);
  assert.equal(treeBase.dx, 0);

  // 2. Tips sway smoothly over uTime and scale linearly with windStrength
  const tipT0 = evaluateWindDisplacementCpu({ x: 0.12, y: 0.72, z: 0.08 }, { x: 12, z: -30 }, 0.4, 1.0, GRASS_WIND_CONFIG);
  const tipT1 = evaluateWindDisplacementCpu({ x: 0.12, y: 0.72, z: 0.08 }, { x: 12, z: -30 }, 1.6, 1.0, GRASS_WIND_CONFIG);
  const tipStorm = evaluateWindDisplacementCpu({ x: 0.12, y: 0.72, z: 0.08 }, { x: 12, z: -30 }, 0.4, 2.0, GRASS_WIND_CONFIG);
  assert.equal(tipT0.flex, 1);
  assert.notEqual(tipT0.dx, tipT1.dx, 'Grass tip must animate over uTime');
  assert.ok(Math.abs(tipStorm.dx - tipT0.dx * 2) < 1e-6, 'Wind displacement must scale linearly with wind strength');

  // 3. Weather wind strength rises in rain and altitude
  const calmWind = computeWindStrengthForWeather(0, 0, 'forest');
  const stormWind = computeWindStrengthForWeather(1, 0.8, 'alpine');
  assert.ok(stormWind > calmWind * 1.8, 'Stormy high-altitude wind must be much stronger than calm valley breeze');

  // 4. onBeforeCompile injects uTime, uWindStrength, and instanced displacement into vertex shader
  const uniforms = createSharedWindUniforms();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b6e35 });
  applyGPUWindToMaterial(mat, uniforms, GRASS_WIND_CONFIG);

  const mockShader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
    fragmentShader: '',
  };
  mat.onBeforeCompile(mockShader as never, {} as never);
  assert.equal(mockShader.uniforms.uTime, uniforms.uTime, 'Shared uTime uniform must be bound by reference');
  assert.equal(mockShader.uniforms.uWindStrength, uniforms.uWindStrength);
  assert.ok(mockShader.vertexShader.includes('uniform float uTime;'));
  assert.ok(mockShader.vertexShader.includes('instanceMatrix[3].xz'));
  assert.ok(mockShader.vertexShader.includes('transformed.x +='));
  mat.dispose();
});

test('procedural Web Audio engine scales breathing tempo as stamina drops and tunes gravel/wet footstep acoustics', async () => {
  const { computeBreathParams, computeFootstepAcousticProfile } = await import('./audio');

  const freshBreath = computeBreathParams(95, 45, 11.5);
  const midBreath = computeBreathParams(50, 65, 12.5);
  const exhaustedBreath = computeBreathParams(8, 80, 9.0);

  assert.ok(
    freshBreath.breathsPerMin < midBreath.breathsPerMin && midBreath.breathsPerMin < exhaustedBreath.breathsPerMin,
    `Breathing rate must accelerate as energy drops (${freshBreath.breathsPerMin} -> ${midBreath.breathsPerMin} -> ${exhaustedBreath.breathsPerMin})`,
  );
  assert.ok(
    exhaustedBreath.cycleSeconds < freshBreath.cycleSeconds * 0.65,
    'Exhausted breath cycle must be noticeably shorter than fresh breath cycle',
  );
  assert.ok(
    exhaustedBreath.intensity > freshBreath.intensity * 2.0,
    'Exhausted breathing volume must rise meaningfully above fresh breathing',
  );

  // Gravel vs road vs wet footstep synthesis profiles
  const gravelStep = computeFootstepAcousticProfile('roche', 13.0, false);
  const roadStep = computeFootstepAcousticProfile('route', 13.0, false);
  const wetStep = computeFootstepAcousticProfile('foret', 13.0, true);
  const walkStep = computeFootstepAcousticProfile('roche', 5.5, false);

  assert.ok(gravelStep.gravelGain > roadStep.gravelGain, 'Rocky gravel terrain must emphasize crisp gravel crunch');
  assert.ok(gravelStep.gravelBandHz > roadStep.gravelBandHz, 'Gravel crunch sits in a crisper higher frequency band');
  assert.equal(gravelStep.splashGain, 0);
  assert.ok(wetStep.splashGain > 0, 'Wet trail steps must add a splash acoustic layer');
  assert.ok(gravelStep.gravelGain > walkStep.gravelGain, 'Faster cadence/speed produces stronger footstep crunch than walking');
});

test('buildCourseElevationProfile samples every 5m with varied sections and exact D+/D- calibration for all catalog races', async () => {
  const {
    ELEVATION_STEP_M,
    buildCourseElevationProfile,
    sampleElevationAtDistance,
  } = await import('./elevationProfile');

  for (const race of RACES_CATALOG) {
    const profile = buildCourseElevationProfile(race);
    assert.equal(profile.stepM, ELEVATION_STEP_M, 'Elevation profile must sample every 5 meters');
    const expectedPoints = Math.round((race.distanceKm * 1000) / ELEVATION_STEP_M) + 1;
    assert.equal(
      profile.elevationPoints.length,
      expectedPoints,
      `${race.id} must have 5m spaced elevationPoints (${expectedPoints})`,
    );

    // Recompute exact D+ and D- directly from elevationPoints array
    let sumPos = 0;
    let sumNeg = 0;
    for (let i = 1; i < profile.elevationPoints.length; i++) {
      const d = profile.elevationPoints[i] - profile.elevationPoints[i - 1];
      if (d > 0) sumPos += d;
      else if (d < 0) sumNeg += -d;
    }

    assert.ok(
      Math.abs(sumPos - race.elevationGainM) < 0.5,
      `${race.id} calibrated D+ (${sumPos.toFixed(2)}m) must match target ${race.elevationGainM}m`,
    );
    assert.ok(
      Math.abs(sumNeg - race.elevationLossM) < 0.5,
      `${race.id} calibrated D- (${sumNeg.toFixed(2)}m) must match target ${race.elevationLossM}m`,
    );

    // Verify all 4 terrain relief section types exist on trail races with D+ & D-
    const kinds = new Set(profile.sections.map((s) => s.kind));
    assert.ok(kinds.has('flat'), `${race.id} must include flat (0-2%) sections`);
    if (race.elevationGainM > 0) {
      assert.ok(kinds.has('false_flat'), `${race.id} must include false-flat (3-6%) sections`);
      assert.ok(kinds.has('steep_climb'), `${race.id} must include steep climb (10-18%) sections`);
    }
    if (race.elevationLossM > 0) {
      assert.ok(kinds.has('descent'), `${race.id} must include descent (5-15%) sections`);
    }

    // Verify roadside slope signposts are generated for trail races with meaningful relief
    if (race.elevationGainM >= 200) {
      assert.ok(
        profile.gradeMarkers.length >= 2,
        `${race.id} must generate roadside slope signposts (+X% / -X%)`,
      );
      for (const m of profile.gradeMarkers) {
        assert.match(m.label, /^[+-]\d+%$/);
      }
    }

    // Verify cubic sampling continuity & monotonic cumulative D+
    const sStart = sampleElevationAtDistance(profile, 0);
    const sMid = sampleElevationAtDistance(profile, profile.totalDistanceM * 0.5 + 2.3);
    const sEnd = sampleElevationAtDistance(profile, profile.totalDistanceM);
    assert.ok(Math.abs(sStart.altitudeM - race.baseAltitudeM) < 1e-6);
    assert.ok(sMid.cumulativeGainM >= sStart.cumulativeGainM && sEnd.cumulativeGainM >= sMid.cumulativeGainM);
    assert.ok(Math.abs(sEnd.cumulativeGainM - race.elevationGainM) < 0.5);
  }
});

test('evaluateTerrainHeightAtXZ matches trail ribbon height to 0.000m and rises smoothly into valley banks', async () => {
  const {
    buildCourseElevationProfile,
    evaluateTerrainHeightAtXZ,
    sampleElevationAtProgress,
  } = await import('./elevationProfile');

  const race = RACES_CATALOG[2]; // Mountain trail with strong D+ / D-
  const profile = buildCourseElevationProfile(race);
  const segments = buildRaceCourse(race, profile);
  const segLen = 5.4;
  const trailHalfW = 3.75;
  const altScale = ((segments.length - 1) * segLen / profile.totalDistanceM) * 1.45;

  // Build straight path spline identical to engine centerline
  const pathSamples = segments.map((_, i) => {
    const prog = i / (segments.length - 1);
    const elev = sampleElevationAtProgress(profile, prog);
    return {
      x: 0,
      y: (elev.altitudeM - profile.baseAltitudeM) * altScale,
      z: -i * segLen,
      tx: 0,
      tz: -1,
      rx: 1,
      rz: 0,
    };
  });

  // Check multiple mid-segment positions across all 3 trail lanes: height must match cubic trail surface exactly!
  for (const fracSeg of [4.25, 19.7, 42.5, segments.length - 3.4]) {
    const z = -fracSeg * segLen;
    const prog = fracSeg / (segments.length - 1);
    const expectedY = (sampleElevationAtProgress(profile, prog).altitudeM - profile.baseAltitudeM) * altScale;
    for (const laneX of [-2.4, 0, 2.4]) {
      const queriedY = evaluateTerrainHeightAtXZ(
        laneX,
        z,
        pathSamples,
        profile,
        altScale,
        trailHalfW,
        race.biome,
        segments,
      );
      assert.ok(
        Math.abs(queriedY - expectedY) < 1e-5,
        `Runner/obstacle height at (x=${laneX}, z=${z.toFixed(1)}) must match trail exactly (diff=${Math.abs(queriedY - expectedY)})`,
      );
    }

    // Continuity at trail curb boundary (3.75m vs 3.76m) and smooth rise further up hillside (18m)
    const edgeY = evaluateTerrainHeightAtXZ(trailHalfW, z, pathSamples, profile, altScale, trailHalfW, race.biome, segments);
    const justOutsideY = evaluateTerrainHeightAtXZ(trailHalfW + 0.05, z, pathSamples, profile, altScale, trailHalfW, race.biome, segments);
    assert.ok(Math.abs(justOutsideY - edgeY) < 0.05, 'Valley shoulder must join trail curb without vertical step');
  }
});

test('computeSlopeCameraAdjustment frames climbs and descents clearly and runner dynamics scale speed with grade', async () => {
  const { computeSlopeCameraAdjustment } = await import('./elevationProfile');

  const flatCam = computeSlopeCameraAdjustment(0);
  const climbCam = computeSlopeCameraAdjustment(14);
  const descentCam = computeSlopeCameraAdjustment(-12);

  assert.equal(flatCam.heightOffset, 0);
  assert.equal(flatCam.lookYOffset, 0);
  assert.ok(climbCam.heightOffset < -0.4 && climbCam.lookYOffset > 0.9, 'Climb must lower camera and tilt look-at upward');
  assert.ok(descentCam.heightOffset > 0.6 && descentCam.lookYOffset < -0.8, 'Descent must raise camera and pitch look-at downward');

  // Verify uphill slows runner and downhill accelerates runner cleanly
  const defaults = createDefaultStats();
  const char = { name: 'Test', sex: 'homme' as const, ...defaults };
  const inv = createInitialSaveState().inventory;
  const base = {
    character: char,
    inventory: inv,
    effort: 58,
    energy: 85,
    terrain: 'foret' as const,
    raceDistanceKm: 15,
    boostTimer: 0,
    boostStrength: 0,
    hydrationTimer: 0,
  };
  const uphill = computeRunnerDynamics({ ...base, slope: 0.9 });
  const flat = computeRunnerDynamics({ ...base, slope: 0 });
  const downhill = computeRunnerDynamics({ ...base, slope: -0.8 });

  assert.ok(uphill.speedKmh < flat.speedKmh * 0.82, `Steep climb (${uphill.speedKmh.toFixed(1)}) must clearly slow runner vs flat (${flat.speedKmh.toFixed(1)})`);
  assert.ok(downhill.speedKmh > flat.speedKmh * 1.12, `Steep descent (${downhill.speedKmh.toFixed(1)}) must clearly accelerate runner vs flat (${flat.speedKmh.toFixed(1)})`);
});

test('GLBRunnerManager.preloadBundledModels auto-loads all 8 ./models/*.glb files and safely skips missing/HTML fallback responses', async () => {
  const THREE = await import('three');
  const {
    BUNDLED_GLB_MODEL_FILES,
    GLBRunnerManager,
    buildBundledModelUrl,
    isValidGLBBuffer,
  } = await import('./glbRunnerManager');

  assert.equal(BUNDLED_GLB_MODEL_FILES.length, 8);
  assert.equal(buildBundledModelUrl('Jog Forward_male.glb', './models'), './models/Jog%20Forward_male.glb');
  assert.equal(buildBundledModelUrl('Victory_female.glb', './models/'), './models/Victory_female.glb');

  // Binary GLB header validation ("glTF" magic = 0x46546C67)
  const validBuf = new ArrayBuffer(16);
  new DataView(validBuf).setUint32(0, 0x46546c67, true);
  assert.equal(isValidGLBBuffer(validBuf), true);

  const htmlBuf = new TextEncoder().encode('<!doctype html><html></html>').buffer;
  assert.equal(isValidGLBBuffer(htmlBuf), false);
  assert.equal(isValidGLBBuffer(new ArrayBuffer(4)), false);

  // Case 1: All 8 files return Vite SPA text/html or 404 -> silent procedural fallback (0 models loaded, no error)
  const fallbackMgr = new GLBRunnerManager();
  const requestedUrls: string[] = [];
  const fallbackStatus = await fallbackMgr.preloadBundledModels('./models', {
    fetchImpl: (async (input: string | URL | Request) => {
      requestedUrls.push(String(input));
      return new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }) as typeof fetch,
  });
  assert.equal(requestedUrls.length, 8, 'Must attempt all 8 bundled ./models/ files');
  assert.equal(fallbackStatus.hasCustomModels, false, 'Missing preview files must keep procedural mannequin fallback');
  assert.equal(fallbackMgr.getPreloadState().completed, true);
  assert.equal(fallbackMgr.getPreloadState().loadedCount, 0);

  // Case 2: All 8 valid GLB files present in ./models/ -> loads both male (4) & female (4) packs cleanly
  const fullMgr = new GLBRunnerManager();
  const fullStatus = await fullMgr.preloadBundledModels('./models', {
    fetchImpl: (async () =>
      new Response(validBuf, {
        status: 200,
        headers: { 'content-type': 'model/gltf-binary' },
      })) as typeof fetch,
    parseImpl: async (fileName) => {
      const isFemale = fileName.includes('_female');
      const nodeName = isFemale ? 'Female_Rig' : 'Male_Rig';
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 1.7, 0.25),
        new THREE.MeshStandardMaterial({ color: 0xffffff }),
      );
      mesh.name = nodeName;
      mesh.position.y = 0.85;
      g.add(mesh);
      const track = new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, [0, 0.7], [0, 0, 0, 1, 0, 0.1, 0, 0.99]);
      return {
        scene: g,
        animations: [new THREE.AnimationClip(fileName.replace('.glb', ''), 0.7, [track])],
      };
    },
  });
  assert.equal(fullStatus.hasCustomModels, true);
  assert.equal(fullStatus.count, 8);
  assert.equal(fullMgr.hasGenderPack('male'), true);
  assert.equal(fullMgr.hasGenderPack('female'), true);
  assert.equal(fullStatus.packs.male.baseFileName, 'Jog Forward_male.glb');
  assert.equal(fullStatus.packs.female.baseFileName, 'Jog Forward_female.glb');
  assert.equal(fullMgr.getPreloadState().loadedCount, 8);
});

test('energy drain is fair and early races (Course du Village & Foulée des Sous-Bois) are welcoming and winnable for a starter runner', async () => {
  const { createBotCompetitorProfile } = await import('./rules');
  const starterStats = createDefaultStats();
  const starterChar = { name: 'Flo', sex: 'homme' as const, ...starterStats };
  const emptyInv = createInitialSaveState().inventory;

  const village = RACES_CATALOG[0]; // 5 km, 30s
  const forest = RACES_CATALOG[1]; // 12 km, 45s
  const utmb = RACES_CATALOG[RACES_CATALOG.length - 1]; // 171 km, 180s

  // 1. First beginner race gives AI bots zero free gear/consumables so a new player races on equal footing
  const villageBots = Array.from({ length: village.botCount }, (_, i) =>
    createBotCompetitorProfile(i, village.botCount, village, `Bot${i}`, i % 2 === 0 ? 'femme' : 'homme'),
  );
  for (const bot of villageBots) {
    assert.equal(bot.inventory.equippedShoesId, null, 'Tier 0 village bots must not start with free shoes');
    assert.equal(bot.inventory.equippedHydrationId, null, 'Tier 0 village bots must not start with free flasks');
    assert.equal(bot.inventory.powderCount, 0);
    assert.equal(bot.inventory.gelCount, 0);
  }

  // 2. Helper simulating a full race under identical shared physics (computeRunnerDynamics)
  const simulateRace = (
    race: (typeof RACES_CATALOG)[number],
    playerEffort: number,
    playerInv = emptyInv,
  ) => {
    const dt = 0.25;
    const baseProgPerSec = 1 / race.durationSeconds;
    const domTerrain = race.dominantTerrains[0] ?? 'route';
    let pProg = 0;
    let pEnergy = 100;
    let pTime = 0;

    const bots = Array.from({ length: race.botCount }, (_, i) => {
      const prof = createBotCompetitorProfile(i, race.botCount, race, `Bot${i}`, i % 2 === 0 ? 'femme' : 'homme');
      return {
        prof,
        prog: 0,
        energy: 100,
        effort: prof.cruiseEffort,
        recovering: false,
        finishTime: Infinity,
      };
    });

    for (let t = 0; t < race.durationSeconds * 2.2; t += dt) {
      if (pProg < 1) {
        const dyn = computeRunnerDynamics({
          character: starterChar,
          inventory: playerInv,
          effort: playerEffort,
          energy: pEnergy,
          terrain: domTerrain,
          slope: 0.05,
          raceDistanceKm: race.distanceKm,
          boostTimer: 0,
          boostStrength: 0,
          hydrationTimer: 0,
        });
        pEnergy = Math.max(0, Math.min(100, pEnergy + dyn.energyDeltaPerSec * dt));
        pProg += baseProgPerSec * (dyn.speedKmh / 12.2) * dt;
        if (pProg >= 1) pTime = t + dt;
      }

      for (const b of bots) {
        if (b.prog >= 1) continue;
        if (b.energy <= 14) b.recovering = true;
        else if (b.recovering && b.energy >= 42) b.recovering = false;
        const targetEff = b.recovering ? 12 : b.prog > 0.84 && b.energy > 28 ? b.prof.sprintKickEffort : b.prof.cruiseEffort;
        b.effort = targetEff;
        const bDyn = computeRunnerDynamics({
          character: b.prof.character,
          inventory: b.prof.inventory,
          effort: b.effort,
          energy: b.energy,
          terrain: domTerrain,
          slope: 0.05,
          raceDistanceKm: race.distanceKm,
          boostTimer: 0,
          boostStrength: 0,
          hydrationTimer: 0,
        });
        b.energy = Math.max(0, Math.min(100, b.energy + bDyn.energyDeltaPerSec * dt));
        b.prog += baseProgPerSec * (bDyn.speedKmh / 12.2) * dt;
        if (b.prog >= 1) b.finishTime = t + dt;
      }
      if (pProg >= 1 && bots.every((b) => b.prog >= 1)) break;
    }

    const aheadCount = bots.filter((b) => b.finishTime < pTime).length;
    return { position: aheadCount + 1, endEnergy: pEnergy, finishTime: pTime };
  };

  // Starter player cruising at 65% effort on Course du Village (5 km) finishes with healthy energy & on the podium!
  const villageSteady = simulateRace(village, 65);
  assert.ok(
    villageSteady.endEnergy >= 25,
    `Expected starter player at 65% effort on 5km to finish with >=25% energy, got ${villageSteady.endEnergy.toFixed(1)}%`,
  );
  assert.ok(
    villageSteady.position <= 3,
    `Expected starter player at 65% effort on Course du Village to reach Top 3 podium, got #${villageSteady.position}`,
  );

  // Starter player cruising at 55% effort on Foulée des Sous-Bois (12 km) finishes without bonking & inside Top 8!
  const forestSteady = simulateRace(forest, 55);
  assert.ok(
    forestSteady.endEnergy >= 15,
    `Expected starter player at 55% effort on 12km to finish with >=15% energy, got ${forestSteady.endEnergy.toFixed(1)}%`,
  );
  assert.ok(
    forestSteady.position <= 8,
    `Expected starter player at 55% effort on 12km to finish inside Top 8, got #${forestSteady.position}`,
  );

  // All-out 100% sprinting still depletes energy before finish so pacing remains meaningful
  const villageMaxSprint = simulateRace(village, 100);
  assert.ok(
    villageMaxSprint.endEnergy < 5,
    `Holding 100% sprint all race should drain energy near 0% (got ${villageMaxSprint.endEnergy.toFixed(1)}%)`,
  );

  // Elite UTMB bots remain strong and equipped so career progression stays rewarding
  const topUtmbBot = createBotCompetitorProfile(utmb.botCount - 1, utmb.botCount, utmb, 'Elite', 'homme');
  assert.equal(topUtmbBot.inventory.equippedShoesId, 'shoe_apex_400');
  assert.equal(topUtmbBot.inventory.equippedHydrationId, 'hydro_vest_5l');
  assert.ok(topUtmbBot.character.physical.endurant >= 14);
  assert.ok(topUtmbBot.character.terrains.neige >= 16);
});

test('RACES_CATALOG includes iconic real-world races with unique IDs and smooth ticket unlock progression', () => {
  assert.ok(RACES_CATALOG.length >= 15, `Expected at least 15 races, got ${RACES_CATALOG.length}`);
  const ids = new Set(RACES_CATALOG.map((r) => r.id));
  assert.equal(ids.size, RACES_CATALOG.length, 'Every race ID must be unique');

  const expectedFamous = [
    'marseille_cassis_20k',
    'sierre_zinal_31k',
    'zegama_aizkorri_42k',
    'marathon_mont_blanc_42k',
    'templiers_80k',
    'saintelyon_82k',
    'ccc_100k',
    'western_states_161k',
    'diagonale_165k',
    'utmb_171k',
  ];
  for (const id of expectedFamous) {
    assert.ok(ids.has(id), `Famous race "${id}" must exist in RACES_CATALOG`);
  }

  for (let i = 1; i < RACES_CATALOG.length; i++) {
    assert.ok(
      RACES_CATALOG[i].requiredTickets >= RACES_CATALOG[i - 1].requiredTickets,
      `Ticket unlock progression should stay non-decreasing at ${RACES_CATALOG[i].id}`,
    );
  }
});



