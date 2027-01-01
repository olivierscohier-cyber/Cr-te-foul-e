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

  assert.equal(computeStartPosition(null, 17), 17);
  assert.equal(computeStartPosition(1, 17), 1);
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
    if (race.biome === 'desert') {
      assert.ok(!course.some((s) => s.hasRiver), `${race.id} desert biome should stay arid without alpine rivers`);
    } else {
      assert.ok(course.some((s) => s.hasRiver), `${race.id} should feature a scenic river crossing`);
    }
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

test('buildCourseElevationProfile samples every 5m with varied sections, exact D+/D- calibration, and >=400m post-finish extension for all catalog races', async () => {
  const {
    ELEVATION_STEP_M,
    POST_FINISH_EXTENSION_M,
    buildCourseElevationProfile,
    sampleElevationAtDistance,
  } = await import('./elevationProfile');

  assert.ok(POST_FINISH_EXTENSION_M >= 400, `Post-finish extension (${POST_FINISH_EXTENSION_M}m) must be at least 400m`);

  for (const race of RACES_CATALOG) {
    const profile = buildCourseElevationProfile(race);
    assert.equal(profile.stepM, ELEVATION_STEP_M, 'Elevation profile must sample every 5 meters');
    const expectedFinishIdx = Math.round((race.distanceKm * 1000) / ELEVATION_STEP_M);
    const expectedExtraPts = Math.ceil(POST_FINISH_EXTENSION_M / ELEVATION_STEP_M);
    assert.equal(profile.finishPointIndex, expectedFinishIdx, `${race.id} finishPointIndex must match race distance`);
    assert.equal(
      profile.elevationPoints.length,
      expectedFinishIdx + 1 + expectedExtraPts,
      `${race.id} must include race 5m points plus >=400m post-finish extension`,
    );
    assert.ok(
      profile.postFinishExtensionM >= 400 && profile.extendedDistanceM >= profile.totalDistanceM + 400,
      `${race.id} must extend elevation profile by >=400m beyond finish`,
    );

    // Recompute exact D+ and D- directly from race portion [0..finishPointIndex]
    let sumPos = 0;
    let sumNeg = 0;
    for (let i = 1; i <= profile.finishPointIndex; i++) {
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

    // Post-finish extension must stay smooth/gentle (no cliff drop-off!)
    const finishAlt = profile.elevationPoints[profile.finishPointIndex];
    const farPastFinish = sampleElevationAtDistance(profile, profile.totalDistanceM + 350);
    assert.ok(
      Math.abs(farPastFinish.gradePct) <= 4.5,
      `${race.id} post-finish horizon grade (${farPastFinish.gradePct.toFixed(1)}%) must remain gentle`,
    );
    assert.ok(
      Math.abs(farPastFinish.altitudeM - finishAlt) < 35,
      `${race.id} post-finish terrain 350m beyond arch must not cliff-drop`,
    );
    assert.ok(
      Math.abs(farPastFinish.cumulativeGainM - race.elevationGainM) < 0.5,
      `${race.id} cumulative D+ must freeze at race target past finish line`,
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
  const utmb = RACES_CATALOG.find((r) => r.id === 'utmb_171k')!; // 171 km, 180s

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

  // All-out 100% sprinting drains heavily on 5km (~20s) and exhausts before finish on 12km (~30s, matching 25-45s red zone)
  const villageMaxSprint = simulateRace(village, 100);
  assert.ok(
    villageMaxSprint.endEnergy < 42,
    `Holding 100% sprint all 5km should burn >58% energy (got ${villageMaxSprint.endEnergy.toFixed(1)}% left)`,
  );
  const forestMaxSprint = simulateRace(forest, 100);
  assert.ok(
    forestMaxSprint.endEnergy < 12,
    `Holding 100% sprint all 12km (~30s) should exhaust runner near 0% (got ${forestMaxSprint.endEnergy.toFixed(1)}%)`,
  );

  // Elite UTMB bots remain strong and equipped so career progression stays rewarding
  const topUtmbBot = createBotCompetitorProfile(utmb.botCount - 1, utmb.botCount, utmb, 'Elite', 'homme');
  assert.equal(topUtmbBot.inventory.equippedShoesId, 'shoe_apex_400');
  assert.equal(topUtmbBot.inventory.equippedHydrationId, 'hydro_vest_5l');
  assert.ok(topUtmbBot.character.physical.endurant >= 14);
  assert.ok(topUtmbBot.character.terrains.neige >= 16);
});

test('RACES_CATALOG includes iconic real-world races with unique IDs and smooth ticket unlock progression', () => {
  assert.ok(RACES_CATALOG.length >= 21, `Expected at least 21 races, got ${RACES_CATALOG.length}`);
  const ids = new Set(RACES_CATALOG.map((r) => r.id));
  assert.equal(ids.size, RACES_CATALOG.length, 'Every race ID must be unique');

  const expectedFamous = [
    'kilometre_vertical_5k',
    'marseille_cassis_20k',
    'sierre_zinal_31k',
    'zegama_aizkorri_42k',
    'marathon_mont_blanc_42k',
    'templiers_80k',
    'saintelyon_82k',
    'ccc_100k',
    'western_states_161k',
    'diagonale_165k',
    'hardrock_100_161k',
    'utmb_171k',
    'barkley_160k',
    'marathon_des_sables_250k',
    'tor_des_geants_330k',
    'transpyrenee_866k',
  ];
  for (const id of expectedFamous) {
    assert.ok(ids.has(id), `Famous race "${id}" must exist in RACES_CATALOG`);
  }

  const mds = RACES_CATALOG.find((r) => r.id === 'marathon_des_sables_250k')!;
  assert.equal(mds.biome, 'desert', 'Marathon des Sables must use the Saharan desert biome');

  for (let i = 1; i < RACES_CATALOG.length; i++) {
    assert.ok(
      RACES_CATALOG[i].requiredTickets >= RACES_CATALOG[i - 1].requiredTickets,
      `Ticket unlock progression should stay non-decreasing at ${RACES_CATALOG[i].id}`,
    );
  }
});

test('every catalog race has a unique procedural soundtrack with distinct title, timbre, melody, and exact pitch math', async () => {
  const {
    RACE_MUSIC_TRACKS,
    RaceMusicPlayer,
    getTrackForRace,
    scaleDegreeToFreqHz,
  } = await import('./raceMusic');

  const titles = new Set<string>();
  const timbres = new Set<string>();
  const melodyFingerprints = new Set<string>();

  for (const race of RACES_CATALOG) {
    const direct = RACE_MUSIC_TRACKS[race.id];
    assert.ok(direct, `Race "${race.id}" must have a dedicated entry in RACE_MUSIC_TRACKS`);
    assert.equal(getTrackForRace(race.id).raceId, race.id);
    assert.equal(direct.melody.length, 32, `${race.id} melody must span 32 eighth-note steps`);
    assert.equal(direct.bass.length, 16, `${race.id} bassline must span 16 steps`);
    assert.ok(direct.chords.length >= 4, `${race.id} must define a 4-bar chord progression`);
    assert.ok(direct.bpm >= 95 && direct.bpm <= 165, `${race.id} BPM (${direct.bpm}) must be in a playable trail tempo range`);

    assert.ok(!titles.has(direct.title), `Duplicate track title "${direct.title}" on ${race.id}`);
    titles.add(direct.title);

    assert.ok(!timbres.has(direct.leadTimbre), `Duplicate lead timbre "${direct.leadTimbre}" on ${race.id}`);
    timbres.add(direct.leadTimbre);

    const fingerprint = `${direct.rootMidi}|${direct.bpm}|${direct.melody.join(',')}`;
    assert.ok(!melodyFingerprints.has(fingerprint), `Duplicate musical fingerprint on ${race.id}`);
    melodyFingerprints.add(fingerprint);
  }

  assert.equal(titles.size, RACES_CATALOG.length);
  assert.equal(timbres.size, RACES_CATALOG.length);

  // Verify exact 12-TET pitch math including positive & negative octave wrapping
  const major = [0, 2, 4, 5, 7, 9, 11];
  const a4 = scaleDegreeToFreqHz(69, major, 0);
  const a5 = scaleDegreeToFreqHz(69, major, 7);
  const a3 = scaleDegreeToFreqHz(69, major, -7);
  assert.ok(Math.abs(a4 - 440) < 1e-6, `Expected A4 = 440 Hz, got ${a4}`);
  assert.ok(Math.abs(a5 - 880) < 1e-6, `Expected A5 = 880 Hz, got ${a5}`);
  assert.ok(Math.abs(a3 - 220) < 1e-6, `Expected A3 = 220 Hz, got ${a3}`);

  // RaceMusicPlayer safely toggles enabled state & stops in headless Node without AudioContext
  const player = new RaceMusicPlayer();
  assert.equal(player.isEnabled(), true);
  player.setEnabled(false);
  assert.equal(player.isEnabled(), false);
  player.setEnabled(true);
  assert.equal(player.isEnabled(), true);
  player.stop();
});

test('steep trail elevation profile generates walls (+15..+25%) and technical descents (-12..-22%) while strictly matching D+/D-', async () => {
  const {
    VISUAL_SLOPE_SCALE,
    buildCourseElevationProfile,
    sampleElevationAtDistance,
  } = await import('./elevationProfile');

  assert.equal(VISUAL_SLOPE_SCALE, 1.35, 'Visual slope exaggeration must be 1.35');

  const mountainRaces = RACES_CATALOG.filter((r) => r.elevationGainM >= 400);
  assert.ok(mountainRaces.length >= 8);

  for (const race of mountainRaces) {
    const prof = buildCourseElevationProfile(race);
    assert.ok(
      Math.abs(prof.actualGainM - race.elevationGainM) < 0.5,
      `${race.id} actual D+ (${prof.actualGainM.toFixed(2)}) must match target ${race.elevationGainM}`,
    );
    assert.ok(
      Math.abs(prof.actualLossM - race.elevationLossM) < 0.5,
      `${race.id} actual D- (${prof.actualLossM.toFixed(2)}) must match target ${race.elevationLossM}`,
    );

    const walls = prof.sections.filter((s) => s.kind === 'steep_wall');
    const techDescents = prof.sections.filter((s) => s.kind === 'steep_descent');
    assert.ok(walls.length >= 1, `${race.id} should include at least one steep_wall section`);
    if (race.elevationLossM >= 200) {
      assert.ok(techDescents.length >= 1, `${race.id} should include at least one steep_descent section`);
    }

    for (const w of walls) {
      const lenM = w.endM - w.startM;
      assert.ok(lenM >= 45 && lenM <= 165, `${race.id} steep wall length (${lenM}m) should be 50–150m`);
    }

    let maxGrade = -Infinity;
    let minGrade = Infinity;
    for (let d = 0; d <= prof.totalDistanceM; d += 10) {
      const s = sampleElevationAtDistance(prof, d);
      if (s.gradePct > maxGrade) maxGrade = s.gradePct;
      if (s.gradePct < minGrade) minGrade = s.gradePct;
    }
    assert.ok(maxGrade >= 14.5, `${race.id} should peak at a steep wall (>=14.5%), got ${maxGrade.toFixed(1)}%`);
    if (race.elevationLossM >= 200) {
      assert.ok(minGrade <= -11.5, `${race.id} should feature a technical descent (<=-11.5%), got ${minGrade.toFixed(1)}%`);
    }

    const extremeMarkers = prof.gradeMarkers.filter((m) => m.severity === 'extreme');
    assert.ok(extremeMarkers.length >= 1, `${race.id} should surface at least one extreme grade marker`);
  }
});

test('steep uphill physics penalizes speed/endurance and automatically switches runners to power-hiking walk with forward torso lean', async () => {
  const {
    UPHILL_POWER_HIKE_GRADE_PCT,
    UPHILL_POWER_HIKE_SPEED_KMH,
    shouldPowerHike,
  } = await import('./rules');
  const { GLBRunnerManager } = await import('./glbRunnerManager');
  const THREE_MOD = await import('three');

  assert.equal(UPHILL_POWER_HIKE_GRADE_PCT, 14);
  assert.equal(UPHILL_POWER_HIKE_SPEED_KMH, 7.5);

  // Power-hike trigger rules
  assert.equal(shouldPowerHike(16, 9.0, false), true, 'Above +14% grade must trigger power-hike');
  assert.equal(shouldPowerHike(14.1, 8.5, false), true, 'Just above +14% grade must trigger power-hike');
  assert.equal(shouldPowerHike(8, 7.0, false), true, 'Climbing below 7.5 km/h must trigger power-hike');
  assert.equal(shouldPowerHike(8, 9.5, false), false, 'Moderate climb above 7.5 km/h stays in jog');
  assert.equal(shouldPowerHike(0, 7.0, false), false, 'Flat ground at 7.0 km/h stays in jog');
  assert.equal(shouldPowerHike(0, 6.5, true), true, 'Explicit walking effort triggers walk');

  const save = createInitialSaveState();
  const defaults = createDefaultStats();
  const character = {
    name: 'Test Runner',
    sex: 'homme' as const,
    appearance: { skinTone: '#e8c4a0', hairStyle: 'court' as const, hairColor: '#2c1e16', jerseyColor: '#e63946', shortsColor: '#1d3557' },
    mental: defaults.mental,
    physical: defaults.physical,
    terrains: defaults.terrains,
  };
  const baseQuery = {
    character,
    inventory: save.inventory,
    effort: 65,
    energy: 80,
    terrain: 'roche' as const,
    slope: 0.4,
    raceDistanceKm: 25,
    boostTimer: 0,
    boostStrength: 0,
    hydrationTimer: 0,
  };

  const mildClimb = computeRunnerDynamics({ ...baseQuery, slope: 0.4, gradePct: 6 });
  const steepWall = computeRunnerDynamics({ ...baseQuery, slope: 1.33, gradePct: 20 });

  assert.ok(
    steepWall.speedKmh < mildClimb.speedKmh * 0.78,
    `Steep +20% wall speed (${steepWall.speedKmh.toFixed(2)}) must drop heavily vs +6% (${mildClimb.speedKmh.toFixed(2)})`,
  );
  assert.ok(
    steepWall.energyDeltaPerSec < mildClimb.energyDeltaPerSec,
    `Steep +20% wall must drain energy faster (${steepWall.energyDeltaPerSec.toFixed(3)}) than +6% (${mildClimb.energyDeltaPerSec.toFixed(3)})`,
  );
  assert.equal(steepWall.isPowerHiking, true, 'Runner on +20% wall must be flagged isPowerHiking');
  assert.equal(steepWall.isWalking, true, 'Runner power-hiking on +20% wall switches to walking state');

  // Verify GLBRunnerManager switches to Walking.glb & pitches torso sharply forward on steep walls
  const makeMesh = (name: string) => {
    const g = new THREE_MOD.Group();
    const m = new THREE_MOD.Mesh(new THREE_MOD.BoxGeometry(0.4, 1.8, 0.3), new THREE_MOD.MeshStandardMaterial());
    m.name = name;
    m.position.y = 0.9;
    g.add(m);
    return g;
  };
  const track = new THREE_MOD.QuaternionKeyframeTrack('Hiker_Body.quaternion', [0, 0.8], [0, 0, 0, 1, 0, 0.1, 0, 0.99]);
  const mgr = new GLBRunnerManager();
  mgr.registerLoadedScenes([
    { fileName: 'Jog Forward_male.glb', scene: makeMesh('Hiker_Body'), animations: [new THREE_MOD.AnimationClip('jog', 0.7, [track])] },
    { fileName: 'Walking_male.glb', scene: makeMesh('Hiker_Walk'), animations: [new THREE_MOD.AnimationClip('walk', 1.0, [track])] },
  ]);
  const rig = mgr.createRunnerRig(
    {
      skinColor: '#e8c4a0',
      hairColor: '#2c1e16',
      jerseyColor: '#e63946',
      shortsColor: '#1d3557',
      shoeAccent: '#f97316',
      bibText: '42',
      longHair: false,
      gender: 'male',
      hasPack: false,
      isPlayer: true,
    },
    false,
  );
  // Even at 7.0 km/h (above normal 6.5 walk threshold), passing walking=true on a +20% wall switches to Walking.glb
  rig.updateAnimation?.(0.4, 7.0, true, 1.33, false, false);
  assert.equal(rig.getAnimState?.(), 'walk', 'GLB rig must switch to walk state (Walking.glb) when power-hiking a wall');
  const holder = rig.root.children[0];
  assert.ok(
    holder && holder.rotation.x < -0.25,
    `GLB rig must lean markedly forward when power-hiking (got ${holder?.rotation.x.toFixed(3)})`,
  );
  rig.dispose();
});

test('technical downhill risk escalates with grade and speed, drops near zero when braking, causes 55% stumble slowdown, and boosts gravel braking dust', async () => {
  const { applySurfaceAndStumbleModifiers, computeDownhillRisk } = await import('./rules');
  const { computeFootEmissionProfile } = await import('./trailParticles');

  // Gentle descent has zero risk even fast
  const gentle = computeDownhillRisk({ gradePct: -7, speedKmh: 16, effort: 60, terrain: 'roche', rainIntensity: 0 });
  assert.equal(gentle.riskIndex, 0);
  assert.equal(gentle.stumbleRatePerSec, 0);

  // Steep technical descent (-18%): braking cautiously -> near-zero risk
  const cautious = computeDownhillRisk({ gradePct: -18, speedKmh: 7.5, effort: 18, terrain: 'roche', rainIntensity: 0 });
  assert.equal(cautious.isBraking, true);
  assert.ok(cautious.riskIndex < 0.05, `Braking cautiously on -18% should yield near-zero risk (got ${cautious.riskIndex})`);

  // Steep technical descent (-18%): bombing at high speed -> high risk & stumble probability
  const bombing = computeDownhillRisk({ gradePct: -18, speedKmh: 18.5, effort: 85, terrain: 'roche', rainIntensity: 0 });
  assert.equal(bombing.isBraking, false);
  assert.ok(bombing.riskIndex >= 0.7, `Bombing -18% at 18.5 km/h should push risk >= 0.7 (got ${bombing.riskIndex.toFixed(2)})`);
  assert.ok(bombing.stumbleRatePerSec > 0.2, `Bombing -18% should yield meaningful stumble rate (got ${bombing.stumbleRatePerSec.toFixed(3)})`);

  // Wet ground makes overspeeding risk even higher
  const bombingWet = computeDownhillRisk({ gradePct: -18, speedKmh: 14.5, effort: 75, terrain: 'roche', rainIntensity: 1 });
  const bombingDry = computeDownhillRisk({ gradePct: -18, speedKmh: 14.5, effort: 75, terrain: 'roche', rainIntensity: 0 });
  assert.ok(
    bombingWet.stumbleRatePerSec > bombingDry.stumbleRatePerSec,
    `Rain should increase downhill stumble rate (${bombingWet.stumbleRatePerSec.toFixed(3)} vs ${bombingDry.stumbleRatePerSec.toFixed(3)})`,
  );

  // Stumble drops effective speed by exact 55% (0.45x multiplier)
  const baseSpeed = 14;
  const stumbledSpeed = applySurfaceAndStumbleModifiers(baseSpeed, false, true);
  assert.ok(
    Math.abs(stumbledSpeed - baseSpeed * 0.45) < 1e-6,
    `Expected stumble to reduce speed by 55% (${(baseSpeed * 0.45).toFixed(2)}), got ${stumbledSpeed.toFixed(2)}`,
  );

  // Downhill braking vs normal cruise on same speed: braking kicks up heavier gravel/dust
  const normalDust = computeFootEmissionProfile({
    speedKmh: 8.5,
    isWalking: false,
    isSprinting: false,
    isStumbling: false,
    isBraking: false,
    terrain: 'roche',
    inMud: false,
    overRiver: false,
  });
  const brakingDust = computeFootEmissionProfile({
    speedKmh: 8.5,
    isWalking: false,
    isSprinting: false,
    isStumbling: false,
    isBraking: true,
    terrain: 'roche',
    inMud: false,
    overRiver: false,
  });
  assert.ok(brakingDust.count > normalDust.count, `Braking should emit more dust (${brakingDust.count} vs ${normalDust.count})`);
  assert.ok(brakingDust.sizeMax > normalDust.sizeMax, `Braking dust particles should be larger (${brakingDust.sizeMax} vs ${normalDust.sizeMax})`);
});

test('steep climbs tighten camera and accelerate breathing while fast steep descents boost FOV and stride camera shake', async () => {
  const { computeDownhillCameraJuice, computeSlopeCameraAdjustment } = await import('./elevationProfile');
  const { computeBreathParams } = await import('./audio');

  const wallCam = computeSlopeCameraAdjustment(20);
  const flatCam = computeSlopeCameraAdjustment(0);
  assert.ok(wallCam.distOffset < -0.5, `Steep climb camera should pull closer (distOffset=${wallCam.distOffset})`);
  assert.ok(wallCam.heightOffset < flatCam.heightOffset - 0.5);
  assert.ok(wallCam.lookYOffset > flatCam.lookYOffset + 1.0);

  const flatJuice = computeDownhillCameraJuice(0, 14);
  assert.equal(flatJuice.fovDelta, 0);
  assert.equal(flatJuice.strideShakeAmp, 0);

  const slowDescentJuice = computeDownhillCameraJuice(-16, 7);
  assert.equal(slowDescentJuice.fovDelta, 0);

  const fastDescentJuice = computeDownhillCameraJuice(-18, 18);
  assert.ok(fastDescentJuice.fovDelta >= 4, `Fast steep descent should widen FOV (got +${fastDescentJuice.fovDelta.toFixed(2)} deg)`);
  assert.ok(fastDescentJuice.strideShakeAmp > 0.04, `Fast steep descent should add stride shake (got ${fastDescentJuice.strideShakeAmp.toFixed(3)})`);

  // Breathing accelerates on steep climbs compared to flat at identical energy & effort
  const flatBreath = computeBreathParams(70, 65, 11, 0);
  const wallBreath = computeBreathParams(70, 65, 6.2, 20);
  assert.ok(
    wallBreath.breathsPerMin > flatBreath.breathsPerMin + 6,
    `Steep +20% climb breathing (${wallBreath.breathsPerMin.toFixed(1)} bpm) must accelerate vs flat (${flatBreath.breathsPerMin.toFixed(1)} bpm)`,
  );
  assert.ok(wallBreath.intensity > flatBreath.intensity, 'Steep climb breathing should be more audible');
});

test('chase camera framing keeps the runner centered in the lower-central third across flat, +22% walls, and -20% descents', async () => {
  const THREE_MOD = await import('three');
  const { computeChaseCameraFraming, VISUAL_SLOPE_SCALE } = await import('./elevationProfile');

  const scenarios = [
    { name: 'flat 0%', gradePct: 0 },
    { name: 'steep wall +22%', gradePct: 22 },
    { name: 'steep descent -20%', gradePct: -20 },
  ];

  for (const s of scenarios) {
    const cam = new THREE_MOD.PerspectiveCamera(58, 844 / 390, 0.1, 400);
    const slopeTan = (s.gradePct / 100) * VISUAL_SLOPE_SCALE;
    const aheadTrailY = slopeTan * 11.2;
    const frame = computeChaseCameraFraming({
      gradePct: s.gradePct,
      isPanorama: false,
      playerY: 0,
      aheadTrailY,
      slopeTangentY: slopeTan / Math.sqrt(1 + slopeTan * slopeTan),
    });

    const camY = frame.camHeight - (slopeTan / Math.sqrt(1 + slopeTan * slopeTan)) * 0.55;
    cam.position.set(0, camY, frame.backDist);
    cam.lookAt(0, frame.lookY, -frame.aheadDist);
    cam.updateMatrixWorld(true);

    const feetNdc = new THREE_MOD.Vector3(0, 0, 0).project(cam);
    const waistNdc = new THREE_MOD.Vector3(0, 0.95, 0).project(cam);
    const headNdc = new THREE_MOD.Vector3(0, 1.75, 0).project(cam);

    assert.ok(
      waistNdc.y >= -0.56 && waistNdc.y <= -0.18,
      `${s.name}: runner waist must sit in lower-central third (NDC y in [-0.56, -0.18]), got ${waistNdc.y.toFixed(3)}`,
    );
    assert.ok(
      feetNdc.y > -0.94,
      `${s.name}: runner feet must stay cleanly above bottom edge (NDC y > -0.94), got ${feetNdc.y.toFixed(3)}`,
    );
    assert.ok(
      headNdc.y < 0.42,
      `${s.name}: runner head must stay well below compact top HUD (NDC y < 0.42), got ${headNdc.y.toFixed(3)}`,
    );
  }
});

test('relative left-thumb trackpad steering, horizontal pill cursor, and vertical right-thumb pace gauge map finger gestures accurately', async () => {
  const {
    computeRelativeTrackpadDelta,
    computeSteerPillPercent,
    computeVerticalPaceEffort,
  } = await import('./controls');

  // Relative trackpad steering
  assert.equal(computeRelativeTrackpadDelta(0, 420), 0);
  const rightStep = computeRelativeTrackpadDelta(45, 420);
  const leftStep = computeRelativeTrackpadDelta(-45, 420);
  assert.ok(rightStep > 0.3 && rightStep < 0.7, `Expected smooth proportional right delta, got ${rightStep.toFixed(3)}`);
  assert.ok(Math.abs(rightStep + leftStep) < 1e-6, 'Left and right relative trackpad glides must be symmetric');
  assert.equal(computeRelativeTrackpadDelta(500, 420), 0.9, 'Extreme swipe clamps cleanly to +0.9');
  assert.equal(computeRelativeTrackpadDelta(-500, 420), -0.9, 'Extreme left swipe clamps cleanly to -0.9');

  // Horizontal steering pill cursor mapping [-0.86, +0.86] -> [0%, 100%]
  assert.equal(computeSteerPillPercent(0), 50);
  assert.equal(computeSteerPillPercent(-0.86), 0);
  assert.equal(computeSteerPillPercent(0.86), 100);
  assert.equal(computeSteerPillPercent(0.43), 75);
  assert.equal(computeSteerPillPercent(-1.4), 0, 'Left overflow clamps cleanly to 0%');
  assert.equal(computeSteerPillPercent(1.4), 100, 'Right overflow clamps cleanly to 100%');
  assert.equal(computeSteerPillPercent(Number.NaN), 50, 'NaN safely centers at 50%');

  // Vertical pace gauge: top = 100% sprint, middle = 50% endurance, bottom = 0% brake/slow walk
  const top = 100;
  const height = 200;
  assert.equal(computeVerticalPaceEffort(top, top, height), 100);
  assert.equal(computeVerticalPaceEffort(top + height / 2, top, height), 50);
  assert.equal(computeVerticalPaceEffort(top + height, top, height), 0);
  assert.equal(computeVerticalPaceEffort(top - 40, top, height), 100, 'Dragging above track top clamps to 100%');
  assert.equal(computeVerticalPaceEffort(top + height + 60, top, height), 0, 'Dragging below track bottom clamps to 0%');
  assert.equal(computeVerticalPaceEffort(top + height * 0.25, top, height), 75);
});

test('unified world-space obstacle collision uses identical ~0.5m radius, 1.5s slowdown, and 2.5s immunity for player and AI', async () => {
  const {
    OBSTACLE_IMMUNITY_SECONDS,
    OBSTACLE_STUMBLE_SLOW_SECONDS,
    RUNNER_OBSTACLE_RADIUS_M,
    applySurfaceAndStumbleModifiers,
    checkRunnerObstacleCollision,
    findCollidingObstacle,
  } = await import('./rules');

  assert.equal(RUNNER_OBSTACLE_RADIUS_M, 0.5);
  assert.equal(OBSTACLE_STUMBLE_SLOW_SECONDS, 1.5);
  assert.equal(OBSTACLE_IMMUNITY_SECONDS, 2.5);

  const obstacles = [
    { x: -1.8, z: -42.0, radius: 0.48, kind: 'rock' as const },
    { x: 0.0, z: -85.0, radius: 0.58, kind: 'log' as const },
    { x: 1.9, z: -120.0, radius: 0.52, kind: 'root' as const },
  ];

  // Center hit (distance 0.2m < 0.5 + 0.48 = 0.98m)
  assert.equal(checkRunnerObstacleCollision(-1.6, -42.0, obstacles[0]), true);
  assert.equal(findCollidingObstacle(-1.6, -42.0, obstacles)?.kind, 'rock');

  // Grazing edge inside combined radius (0.90m < 0.98m)
  assert.equal(checkRunnerObstacleCollision(-1.8 + 0.9, -42.0, obstacles[0]), true);

  // Clean dodge outside combined radius (1.15m > 0.98m)
  assert.equal(checkRunnerObstacleCollision(-1.8 + 1.15, -42.0, obstacles[0]), false);
  assert.equal(findCollidingObstacle(-1.8 + 1.15, -42.0, obstacles), null);

  // Root obstacle collision works identically
  assert.equal(findCollidingObstacle(1.9, -119.3, obstacles)?.kind, 'root');

  // 55% slowdown on stumble
  assert.ok(Math.abs(applySurfaceAndStumbleModifiers(12.0, false, true) - 5.4) < 1e-6);
});

test('fallback procedural mannequin and GLB rig both support immediate stumble and rank===1 locked Victory animation', async () => {
  const THREE_MOD = await import('three');
  const { createRunner3D } = await import('./threeRunner');
  const { GLBRunnerManager } = await import('./glbRunnerManager');

  // 1. Procedural fallback mannequin (no .glb loaded)
  const mannequin = createRunner3D(
    {
      jerseyColor: '#d9532f',
      shortsColor: '#141a1e',
      skinColor: '#e4b393',
      hairColor: '#231b17',
      shoeAccent: '#d9532f',
      bibText: '1',
      isPlayer: true,
      longHair: false,
      hasPack: false,
      gender: 'male',
    },
    false,
  );

  mannequin.update?.(0.05, 11.5);
  assert.equal(mannequin.getAnimState?.(), 'jog');

  // Trigger stumble immediately on fallback mannequin
  mannequin.triggerStumble?.();
  assert.equal(mannequin.getAnimState?.(), 'stumble', 'Mannequin must immediately enter stumble state');
  mannequin.update?.(0.4, 5.2);
  assert.equal(mannequin.getAnimState?.(), 'stumble', 'Mannequin stays in stumble during 1.5s recovery window');
  mannequin.update?.(1.3, 11.0);
  assert.equal(mannequin.getAnimState?.(), 'jog', 'Mannequin returns to jog after 1.5s stumble ends');

  // Finishing 2nd must NOT unlock Victory
  assert.equal(mannequin.triggerVictory?.(5, 5, 2), false, 'Rank 2 must not trigger Victory');
  assert.equal(mannequin.getHasWon?.(), false);

  // Finishing 1st unlocks hasWon = true and locks strictly in Victory even when speed drops to 0 or rises to 12
  assert.equal(mannequin.triggerVictory?.(5, 5, 1), true, 'Rank 1 must trigger Victory');
  assert.equal(mannequin.getHasWon?.(), true);
  assert.equal(mannequin.getAnimState?.(), 'victory');
  mannequin.update?.(0.5, 0);
  assert.equal(mannequin.getAnimState?.(), 'victory', 'Mannequin must NEVER revert to walk when hasWon === true');
  mannequin.update?.(0.5, 12.0);
  assert.equal(mannequin.getAnimState?.(), 'victory', 'Mannequin must NEVER revert to jog when hasWon === true');
  mannequin.dispose();

  // 2. GLB rig with Jog / Walk / Stumble / Victory clips
  const makeMesh = (name: string) => {
    const g = new THREE_MOD.Group();
    const m = new THREE_MOD.Mesh(new THREE_MOD.BoxGeometry(0.4, 1.8, 0.3), new THREE_MOD.MeshStandardMaterial());
    m.name = name;
    m.position.y = 0.9;
    g.add(m);
    return g;
  };
  const track = new THREE_MOD.QuaternionKeyframeTrack('Hero_Mesh.quaternion', [0, 0.9], [0, 0, 0, 1, 0, 0.12, 0, 0.99]);
  const mgr = new GLBRunnerManager();
  mgr.registerLoadedScenes([
    { fileName: 'Jog Forward_female.glb', scene: makeMesh('Hero_Mesh'), animations: [new THREE_MOD.AnimationClip('jog', 0.7, [track])] },
    { fileName: 'Walking_female.glb', scene: makeMesh('Hero_Walk'), animations: [new THREE_MOD.AnimationClip('walk', 0.9, [track])] },
    { fileName: 'Jogging Stumble_female.glb', scene: makeMesh('Hero_Stumble'), animations: [new THREE_MOD.AnimationClip('stumble', 1.2, [track])] },
    { fileName: 'Victory_female.glb', scene: makeMesh('Hero_Victory'), animations: [new THREE_MOD.AnimationClip('victory', 1.4, [track])] },
  ]);

  const glbRig = mgr.createRunnerRig(
    {
      jerseyColor: '#d9532f',
      shortsColor: '#141a1e',
      skinColor: '#e4b393',
      hairColor: '#3a2417',
      shoeAccent: '#d9532f',
      bibText: '1',
      isPlayer: true,
      longHair: true,
      hasPack: false,
      gender: 'female',
    },
    false,
  );

  glbRig.update?.(0.1, 11.5);
  assert.equal(glbRig.getAnimState?.(), 'jog');

  glbRig.triggerStumble?.();
  assert.equal(glbRig.getAnimState?.(), 'stumble');
  glbRig.update?.(1.6, 11.5);
  assert.equal(glbRig.getAnimState?.(), 'jog');

  assert.equal(glbRig.triggerVictory?.(5, 5, 3), false, 'Rank 3 must not unlock GLB Victory');
  assert.equal(glbRig.getHasWon?.(), false);

  assert.equal(glbRig.triggerVictory?.(5, 5, 1), true, 'Rank 1 must unlock GLB Victory');
  assert.equal(glbRig.getHasWon?.(), true);
  assert.equal(glbRig.getAnimState?.(), 'victory');
  glbRig.update?.(0.4, 0);
  assert.equal(glbRig.getAnimState?.(), 'victory', 'GLB rig must stay locked in Victory at 0 km/h');
  glbRig.update?.(0.4, 13.0);
  assert.equal(glbRig.getAnimState?.(), 'victory', 'GLB rig must stay locked in Victory even if speed > 0');
  glbRig.dispose();
});

test('post-finish deceleration slows runner smoothly over 15-20m to a full stop along seamless +420m extended terrain', async () => {
  const { POST_FINISH_COAST_DISTANCE_M, stepPostFinishDeceleration } = await import('./rules');
  const {
    POST_FINISH_EXTENSION_M,
    buildCourseElevationProfile,
    evaluateTerrainHeightAtXZ,
    sampleElevationAtDistance,
  } = await import('./elevationProfile');

  assert.ok(
    POST_FINISH_COAST_DISTANCE_M >= 15 && POST_FINISH_COAST_DISTANCE_M <= 20,
    `Target post-finish deceleration distance (${POST_FINISH_COAST_DISTANCE_M}m) must be between 15m and 20m`,
  );

  let coastedM = 0;
  let speedKmh = 14.0;
  let stopped = false;
  let elapsed = 0;
  while (!stopped && elapsed < 15) {
    const step = stepPostFinishDeceleration({
      initialSpeedKmh: 14.0,
      coastedM,
      targetCoastM: POST_FINISH_COAST_DISTANCE_M,
      dt: 0.05,
    });
    assert.ok(step.speedKmh <= speedKmh + 1e-6, 'Post-finish speed must decrease monotonically');
    coastedM = step.coastedM;
    speedKmh = step.speedKmh;
    stopped = step.stopped;
    elapsed += 0.05;
  }

  assert.equal(stopped, true, 'Runner must come to a full stop after post-finish deceleration');
  assert.equal(speedKmh, 0);
  assert.ok(
    coastedM >= 15 && coastedM <= 20,
    `Final coast distance (${coastedM.toFixed(2)}m) must sit cleanly inside 15–20m`,
  );

  // Verify terrain height continuity 200m and 400m beyond the finish arch
  const race = RACES_CATALOG[0];
  const profile = buildCourseElevationProfile(race);
  const segments = buildRaceCourse(race, profile);
  const finishSampleIdx = segments.length - 1;
  const segLen = 5.4;
  const extraSegs = Math.ceil(POST_FINISH_EXTENSION_M / segLen);
  const altScale = ((finishSampleIdx * segLen) / profile.totalDistanceM) * 1.35;

  const pathSamples = [];
  for (let i = 0; i <= finishSampleIdx + extraSegs; i++) {
    const distM =
      i <= finishSampleIdx
        ? (i / finishSampleIdx) * profile.totalDistanceM
        : profile.totalDistanceM + ((i - finishSampleIdx) / extraSegs) * profile.postFinishExtensionM;
    const elev = sampleElevationAtDistance(profile, distM);
    pathSamples.push({
      x: 0,
      y: (elev.altitudeM - profile.baseAltitudeM) * altScale,
      z: -i * segLen,
      tx: 0,
      tz: -1,
      rx: 1,
      rz: 0,
    });
  }

  const zAtFinish = -finishSampleIdx * segLen;
  const zPast200 = zAtFinish - 200;
  const zPast400 = zAtFinish - 400;
  const yFinish = evaluateTerrainHeightAtXZ(0, zAtFinish, pathSamples, profile, altScale, 3.75, race.biome, segments, finishSampleIdx);
  const yPast200 = evaluateTerrainHeightAtXZ(0, zPast200, pathSamples, profile, altScale, 3.75, race.biome, segments, finishSampleIdx);
  const yPast400 = evaluateTerrainHeightAtXZ(0, zPast400, pathSamples, profile, altScale, 3.75, race.biome, segments, finishSampleIdx);

  assert.ok(Number.isFinite(yFinish) && Number.isFinite(yPast200) && Number.isFinite(yPast400));
  assert.ok(Math.abs(yPast200 - yFinish) < 25, 'Extended terrain 200m past finish must remain smooth with no cliff');
  assert.ok(Math.abs(yPast400 - yPast200) < 25, 'Extended terrain 400m past finish must remain smooth with no cliff');
});

test('1024px biome PBR ground profiles adapt relief, roughness, and palette across forest, coastal, alpine, and village biomes', async () => {
  const { GROUND_TEXTURE_RESOLUTION, getBiomeGroundProfile } = await import('./threeTextures');

  assert.equal(GROUND_TEXTURE_RESOLUTION, 1024, 'Procedural ground PBR maps must be 1024x1024');

  const forest = getBiomeGroundProfile('forest');
  const coastal = getBiomeGroundProfile('coastal');
  const alpine = getBiomeGroundProfile('alpine');
  const village = getBiomeGroundProfile('village');

  assert.equal(forest.biome, 'forest');
  assert.equal(coastal.biome, 'coastal');
  assert.equal(alpine.biome, 'alpine');
  assert.equal(village.biome, 'village');

  // High micro-relief bump scales and pebble/fissure density across biomes
  assert.ok(forest.bumpScale >= 0.25 && forest.pebbleCount >= 800);
  assert.ok(coastal.bumpScale >= 0.28 && coastal.pebbleCount >= 1200, 'Coastal limestone trail must have prominent rocky micro-relief');
  assert.ok(alpine.bumpScale >= 0.28 && alpine.fissureCount >= 40, 'Alpine scree trail must have pronounced stony cracks and relief');

  // Distinct albedo signatures (limestone coastal is brighter than damp dark forest soil)
  const hexLuma = (hex: string) => {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };
  assert.ok(
    hexLuma(coastal.baseSoilHex) > hexLuma(forest.baseSoilHex) + 30,
    `Coastal limestone (${coastal.baseSoilHex}) must be much brighter than damp forest soil (${forest.baseSoilHex})`,
  );
  assert.ok(forest.pineNeedleCount > coastal.pineNeedleCount && forest.mossClusterCount > coastal.mossClusterCount, 'Forest profile must feature denser pine needles and moss than coastal garrigue');
  assert.ok(alpine.snowSpeckCount > 0 && coastal.snowSpeckCount === 0, 'Alpine profile must include altitude snow specks while coastal has none');
});

test('shrub and beach-flag GPU wind configs anchor base vertices while swaying tips, and coastal biome gets sea breeze', async () => {
  const {
    SHRUB_WIND_CONFIG,
    BEACH_FLAG_WIND_CONFIG,
    computeWindStrengthForWeather,
    evaluateWindDisplacementCpu,
  } = await import('./vegetationWind');

  // Anchored base stem vertices
  const shrubBase = evaluateWindDisplacementCpu({ x: 0, y: 0.0, z: 0 }, { x: 8, z: -20 }, 2.4, 1.4, SHRUB_WIND_CONFIG);
  assert.equal(shrubBase.flex, 0);
  assert.equal(shrubBase.dx, 0);
  assert.equal(shrubBase.dy, 0);

  const flagBase = evaluateWindDisplacementCpu({ x: 0, y: 0.1, z: 0 }, { x: -4, z: -50 }, 3.1, 1.5, BEACH_FLAG_WIND_CONFIG);
  assert.equal(flagBase.flex, 0);
  assert.equal(flagBase.dx, 0);
  assert.equal(flagBase.dy, 0);

  // Swaying tips
  const shrubTip = evaluateWindDisplacementCpu({ x: 0.72, y: 1.28, z: 0.32 }, { x: 8, z: -20 }, 1.2, 1.4, SHRUB_WIND_CONFIG);
  const flagTip = evaluateWindDisplacementCpu({ x: 0.78, y: 3.1, z: 0.12 }, { x: -4, z: -50 }, 1.2, 1.4, BEACH_FLAG_WIND_CONFIG);
  assert.ok(shrubTip.flex > 0.5 && Math.abs(shrubTip.dx) + Math.abs(shrubTip.dz) > 0.01, 'Shrub canopy must sway in the breeze');
  assert.ok(flagTip.flex > 0.75 && Math.abs(flagTip.dx) + Math.abs(flagTip.dz) > 0.03, 'Beach flag sail must ripple in the wind');

  // Coastal sea-breeze base strength exceeds calm forest floor
  const forestCalm = computeWindStrengthForWeather(0, 0.2, 'forest');
  const coastalCalm = computeWindStrengthForWeather(0, 0.2, 'coastal');
  assert.ok(
    coastalCalm > forestCalm,
    `Coastal sea breeze (${coastalCalm.toFixed(2)}) must exceed calm forest wind (${forestCalm.toFixed(2)})`,
  );
});

test('0.35s smooth animation crossfades and natural lateral curve lean preserve strict hasWon Victory lock', async () => {
  const { CROSSFADE_DURATION_SEC, createRunner3D } = await import('./threeRunner');
  const { CROSSFADE_DURATION_SEC: GLB_CROSSFADE } = await import('./glbRunnerManager');

  assert.equal(CROSSFADE_DURATION_SEC, 0.35);
  assert.equal(GLB_CROSSFADE, 0.35);

  const rig = createRunner3D(
    {
      jerseyColor: '#ff6b00',
      shortsColor: '#182026',
      skinColor: '#e8bea3',
      hairColor: '#261d19',
      shoeAccent: '#38bdf8',
      bibText: '7',
      isPlayer: true,
      longHair: false,
      gender: 'male',
      hasPack: true,
    },
    false,
  );

  // Neutral straight run
  for (let i = 0; i < 15; i++) {
    rig.updateAnimation!(0.05, 12.0, false, 0, false, false, 0);
  }
  const neutralRoll = rig.torsoPivot.rotation.z;

  // Leaning strongly into a right-hand curve should visibly tilt the torso laterally
  for (let i = 0; i < 20; i++) {
    rig.updateAnimation!(0.05, 12.5, false, 0, false, false, 1.0);
  }
  const rightCurveRoll = rig.torsoPivot.rotation.z;
  assert.ok(
    Math.abs(rightCurveRoll - neutralRoll) > 0.05,
    `Expected visible lateral curve lean on torso (neutral=${neutralRoll.toFixed(3)}, curve=${rightCurveRoll.toFixed(3)})`,
  );

  // Triggering hasWon must strictly lock into victory state even when speed drops to 0
  rig.setHasWon!(true);
  rig.updateAnimation!(0.05, 0, true, 0, false, false, 0);
  rig.updateAnimation!(0.25, 0, true, 0, false, false, 0);
  assert.equal(rig.getAnimState!(), 'victory', 'hasWon must lock animation state to victory');
  rig.dispose();
});

test('multi-band distant panoramas produce distinct coastal_cliff, alpine_peak, and wooded_hill ridges with >=125m trail clearance', async () => {
  const { generateHorizonMountains } = await import('./rules');

  const pathPoints = Array.from({ length: 60 }, (_, i) => ({
    x: Math.sin(i * 0.14) * 14,
    y: 0,
    z: -i * 12,
    rx: 1,
    rz: 0,
    tx: 0,
    tz: -1,
  }));

  const verifyBiome = (biome: 'coastal' | 'alpine' | 'forest', expectedStyle: string) => {
    const specs = generateHorizonMountains(pathPoints, biome, 4242, 125);
    assert.ok(specs.length >= 24, `${biome} panorama must populate rich mid+far ridges`);
    const bands = new Set(specs.map((s) => s.depthBand));
    assert.ok(bands.has('mid') && bands.has('far'), `${biome} panorama must include both mid and far atmospheric bands`);
    assert.ok(
      specs.some((s) => s.ridgeStyle === expectedStyle),
      `${biome} panorama must include ${expectedStyle} ridges`,
    );
    for (const m of specs) {
      let minDist = Infinity;
      for (const p of pathPoints) {
        const d = Math.hypot(m.x - p.x, m.z - p.z);
        if (d < minDist) minDist = d;
      }
      assert.ok(
        minDist >= 125 - 1e-3,
        `${biome} horizon mountain at (${m.x.toFixed(1)}, ${m.z.toFixed(1)}) breached 125m clearance (got ${minDist.toFixed(1)}m)`,
      );
    }
  };

  verifyBiome('coastal', 'coastal_cliff');
  verifyBiome('alpine', 'alpine_peak');
  verifyBiome('forest', 'wooded_hill');
});

test('every catalog race maps to a valid photorealistic landscape asset and Marseille-Cassis uses the coastal biome', async () => {
  const { GAME_ASSETS } = await import('./assets');

  assert.ok(GAME_ASSETS.heroSunriseChalets.length > 0, 'Sunrise alpine hero artwork must be registered');
  assert.ok(GAME_ASSETS.calanquesCoast.length > 0, 'Calanques Mediterranean artwork must be registered');

  const marseille = RACES_CATALOG.find((r) => r.id === 'marseille_cassis_20k');
  assert.ok(marseille, 'Marseille-Cassis must exist in RACES_CATALOG');
  assert.equal(marseille.biome, 'coastal', 'Marseille-Cassis must use the coastal Calanques biome');
  assert.equal(marseille.imageKey, 'calanquesCoast');

  for (const race of RACES_CATALOG) {
    const assetUrl = GAME_ASSETS[race.imageKey];
    assert.ok(
      typeof assetUrl === 'string' && assetUrl.length > 0,
      `Race "${race.id}" must map to a valid GAME_ASSETS entry (key=${race.imageKey})`,
    );
  }
});

test('terrain surface shader separates road markings from natural Perlin grass-edge trails and computes normalized triplanar rock weights', async () => {
  const {
    computeRoadCenterlineMaskCpu,
    computeTrailEdgeBlendCpu,
    computeTriplanarWeightsCpu,
  } = await import('./terrainShaders');

  // 1. Road keeps clean asphalt across center & lanes, barely feathering only at outer edge
  assert.equal(computeTrailEdgeBlendCpu(0.0, 0.5, true), 0);
  assert.equal(computeTrailEdgeBlendCpu(0.5, 0.5, true), 0);
  assert.ok(computeTrailEdgeBlendCpu(0.95, 0.5, true) < 0.25);

  // 2. Natural trail lets Perlin-modulated verge grass encroach organically onto shoulders
  const trailCenter = computeTrailEdgeBlendCpu(0.15, 0.5, false);
  const trailMidEdge = computeTrailEdgeBlendCpu(0.74, 0.25, false);
  const trailOuterEdge = computeTrailEdgeBlendCpu(0.94, 0.25, false);
  assert.equal(trailCenter, 0, 'Natural trail center must stay clear dirt/rock');
  assert.ok(trailMidEdge > 0.1 && trailOuterEdge > trailMidEdge, 'Natural trail shoulders must blend organically into verge grass');

  // 3. Discreet dashed centerline appears ONLY on route segments and fades to 0 on road->trail transitions & natural trails
  const roadDashCenter = computeRoadCenterlineMaskCpu(0.0, 1.5, 0.0, true);
  const roadDashGap = computeRoadCenterlineMaskCpu(0.0, 5.0, 0.0, true);
  const roadTransition = computeRoadCenterlineMaskCpu(0.0, 1.5, 0.7, true);
  const naturalTrailCenter = computeRoadCenterlineMaskCpu(0.0, 1.5, 0.0, false);
  assert.ok(roadDashCenter > 0.5, `Route centerline dash should appear at road center, got ${roadDashCenter}`);
  assert.equal(roadDashGap, 0, 'Route centerline must be dashed, not a continuous stripe');
  assert.equal(roadTransition, 0, 'Route centerline must fade out completely across road-to-trail transitions');
  assert.equal(naturalTrailCenter, 0, 'Natural trails must NEVER display white road markings');

  // 4. Triplanar weights are non-negative and sum strictly to 1.0 for arbitrary rock normals
  for (const [nx, ny, nz] of [
    [1, 0, 0],
    [0, 1, 0],
    [0.577, 0.577, 0.577],
    [-0.3, 0.85, 0.43],
  ]) {
    const w = computeTriplanarWeightsCpu(nx, ny, nz);
    assert.ok(w.wx >= 0 && w.wy >= 0 && w.wz >= 0);
    assert.ok(Math.abs(w.wx + w.wy + w.wz - 1) < 1e-6, `Triplanar weights must sum to 1, got ${w.wx + w.wy + w.wz}`);
  }
});

test('alpha-cutout crossed-card foliage geometries and double-sided non-mirrored beach flags have valid topology and UV orientation', async () => {
  const {
    FOLIAGE_ALPHA_TEST,
    buildSpruceCanopyGeometry,
    buildMedPineCanopyGeometry,
    buildBroadleafCanopyGeometry,
    buildGrassClumpGeometry,
    buildFernRosetteGeometry,
    buildShrubCardsGeometry,
    buildDoubleSidedBeachFlagGeometry,
  } = await import('./foliageAssets');

  assert.equal(FOLIAGE_ALPHA_TEST, 0.5);

  const foliageBuilders = [
    ['spruce', buildSpruceCanopyGeometry],
    ['medPine', buildMedPineCanopyGeometry],
    ['broadleaf', buildBroadleafCanopyGeometry],
    ['grass', buildGrassClumpGeometry],
    ['fern', buildFernRosetteGeometry],
    ['shrub', buildShrubCardsGeometry],
  ] as const;

  for (const [name, builder] of foliageBuilders) {
    const geom = builder();
    const pos = geom.getAttribute('position');
    const norm = geom.getAttribute('normal');
    const uv = geom.getAttribute('uv');
    const idx = geom.getIndex();
    assert.ok(pos && pos.count >= 12, `${name} geometry must have crossed-card vertices`);
    assert.ok(norm && norm.count === pos.count, `${name} must define normals for every vertex`);
    assert.ok(uv && uv.count === pos.count, `${name} must define UVs for alpha-cutout textures`);
    assert.ok(idx && idx.count >= 18, `${name} must be indexed triangles`);
    geom.dispose();
  }

  // Verify double-sided beach flags never mirror text on either left (1) or right (-1) side or front/back face
  for (const side of [1, -1] as const) {
    const flag = buildDoubleSidedBeachFlagGeometry(side);
    const pos = flag.getAttribute('position');
    const norm = flag.getAttribute('normal');
    const uv = flag.getAttribute('uv');
    assert.ok(pos && norm && uv);

    let frontXMinU = Infinity;
    let frontXMaxU = -Infinity;
    let frontMinX = Infinity;
    let frontMaxX = -Infinity;
    let backXMinU = Infinity;
    let backXMaxU = -Infinity;
    let backMinX = Infinity;
    let backMaxX = -Infinity;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const nz = norm.getZ(i);
      const u = uv.getX(i);
      if (nz > 0.5) {
        if (x < frontMinX) { frontMinX = x; frontXMinU = u; }
        if (x > frontMaxX) { frontMaxX = x; frontXMaxU = u; }
      } else if (nz < -0.5) {
        if (x < backMinX) { backMinX = x; backXMinU = u; }
        if (x > backMaxX) { backMaxX = x; backXMaxU = u; }
      }
    }

    // Front (+Z) viewer looks toward -Z -> viewer's left is minX (u=0), right is maxX (u=1)
    assert.ok(frontXMaxU > frontXMinU + 0.9, `Side ${side} front face must map U left->right (+X)`);
    // Back (-Z) viewer looks toward +Z -> viewer's left is maxX (u=0), right is minX (u=1)
    assert.ok(backXMinU > backXMaxU + 0.9, `Side ${side} back face must map U left->right (-X) so text never mirrors`);
    flag.dispose();
  }
});

test('weather lighting keeps warm crisp sunlight, punchy exposure, and clean low-washout aerial haze', async () => {
  const { evaluateWeatherState } = await import('./weatherSystem');

  const morning = evaluateWeatherState(0.05, 420, 420, 320, 'forest', 'auto');
  const sun = evaluateWeatherState(0.5, 560, 420, 320, 'forest', 'auto');

  assert.ok(sun.sunIntensity >= 3.5, `Expected crisp sunlit intensity >= 3.5, got ${sun.sunIntensity}`);
  assert.ok(sun.exposure >= 0.95, `Expected punchy sunlit exposure >= 0.95, got ${sun.exposure}`);
  assert.ok(morning.fogDensity < 0.0045, `Expected clean aerial valley haze < 0.0045, got ${morning.fogDensity}`);
});

test('SAS starting corral places runners in an organic staggered quinconce peloton while strictly preserving SAS rank depth and 5s camera approach', async () => {
  const {
    COUNTDOWN_DURATION_SEC,
    START_GRID_FIRST_ROW_OFFSET_M,
    START_GRID_JITTER_M,
    START_GRID_ROW_SPACING_M,
    computeCountdownApproachOffset,
    computeStartGridSlot,
  } = await import('./rules');

  assert.equal(COUNTDOWN_DURATION_SEC, 5);
  assert.equal(START_GRID_ROW_SPACING_M, 1.2);
  assert.equal(START_GRID_JITTER_M, 0.35);

  // First race (null) -> very back of pack (17/17)
  assert.equal(computeStartPosition(null, 17), 17);
  // Previous 1st -> pole position row 0
  assert.equal(computeStartPosition(1, 17), 1);
  // Previous 10th -> 10th place mid-peloton
  assert.equal(computeStartPosition(10, 17), 10);
  // Previous 25th in a 17-runner race -> clamped to 17
  assert.equal(computeStartPosition(25, 17), 17);

  const slots = Array.from({ length: 17 }, (_, i) => computeStartGridSlot(i + 1, 17, 42));

  // Verify every runner stays within ±0.35m of their logical row, stays cleanly behind start arch,
  // and maintains strict monotonic rank depth (rank 1 < rank 2 < ... < rank 17).
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const expectedRow = Math.floor(i / 3);
    const baseRowDepth = START_GRID_FIRST_ROW_OFFSET_M + expectedRow * START_GRID_ROW_SPACING_M;
    assert.equal(s.row, expectedRow);
    assert.ok(s.distanceBehindStartM >= 0.85, `Rank ${s.rank} must remain safely behind DÉPART line`);
    assert.ok(
      Math.abs(s.distanceBehindStartM - baseRowDepth) <= START_GRID_JITTER_M + 1e-6,
      `Rank ${s.rank} longitudinal stagger ${s.distanceBehindStartM - baseRowDepth}m must stay within ±${START_GRID_JITTER_M}m`,
    );
    assert.ok(s.laneX >= -0.82 && s.laneX <= 0.82, `Rank ${s.rank} laneX must stay within usable trail width`);
    if (i > 0) {
      assert.ok(
        s.distanceBehindStartM > slots[i - 1].distanceBehindStartM,
        `SAS depth must stay strictly ordered: rank ${s.rank} (${s.distanceBehindStartM}m) > rank ${slots[i - 1].rank} (${slots[i - 1].distanceBehindStartM}m)`,
      );
    }
  }

  // Organic quinconce spread: NOT 3 fixed columns — wide dispersion across full trail width
  const distinctBucketedX = new Set(slots.map((s) => Math.round(s.laneX * 12)));
  assert.ok(
    distinctBucketedX.size >= 8,
    `Expected organic lateral spread across trail (>=8 distinct buckets), got ${distinctBucketedX.size}`,
  );
  const minLaneX = Math.min(...slots.map((s) => s.laneX));
  const maxLaneX = Math.max(...slots.map((s) => s.laneX));
  assert.ok(minLaneX < -0.62 && maxLaneX > 0.62, `Expected runners spread wide across trail, got [${minLaneX}, ${maxLaneX}]`);

  // Natural idle heading/torso variation so runners never stand like identical soldiers
  const yawSpread = Math.max(...slots.map((s) => s.idleYawOffsetRad)) - Math.min(...slots.map((s) => s.idleYawOffsetRad));
  assert.ok(yawSpread > 0.12, `Expected varied natural torso yaw angles in starting corral, got spread ${yawSpread}`);

  // Countdown camera approach glides smoothly from wider framing at 5s to exact 0 offset at GO!
  const camAt5 = computeCountdownApproachOffset(5);
  const camAt2 = computeCountdownApproachOffset(2.5);
  const camAt0 = computeCountdownApproachOffset(0);
  assert.ok(camAt5.extraBackDist > camAt2.extraBackDist && camAt2.extraBackDist > 0);
  assert.equal(camAt0.extraBackDist, 0);
  assert.equal(camAt0.extraHeight, 0);
  assert.equal(camAt0.fovDelta, 0);
});

test('AI peloton steering hugs curve apexes, smoothly overtakes nearby runners, and dodges upcoming obstacles continuously', async () => {
  const { computeBotPelotonSteering } = await import('./rules');

  // 1. Inside-of-curve apex seeking (positive curve -> right +laneX, negative curve -> left -laneX)
  const rightTurn = computeBotPelotonSteering({
    laneX: 0,
    lateralVel: 0,
    speedKmh: 12,
    dt: 0.2,
    preferredLineX: 0,
    driftPhase: 0,
    upcomingCurve: 0.8,
    terrainAffinities: [10, 10, 10],
    neighbors: [],
    obstacles: [],
  });
  const leftTurn = computeBotPelotonSteering({
    laneX: 0,
    lateralVel: 0,
    speedKmh: 12,
    dt: 0.2,
    preferredLineX: 0,
    driftPhase: 0,
    upcomingCurve: -0.8,
    terrainAffinities: [10, 10, 10],
    neighbors: [],
    obstacles: [],
  });
  assert.ok(rightTurn.desiredLineX > 0.25 && rightTurn.nextLaneX > 0, 'Right bend should pull AI smoothly toward right apex');
  assert.ok(leftTurn.desiredLineX < -0.25 && leftTurn.nextLaneX < 0, 'Left bend should pull AI smoothly toward left apex');

  // 2. Smooth overtaking/avoidance around a slower runner directly ahead
  let laneX = 0.05;
  let latVel = 0;
  for (let step = 0; step < 12; step++) {
    const res = computeBotPelotonSteering({
      laneX,
      lateralVel: latVel,
      speedKmh: 14,
      dt: 0.08,
      preferredLineX: 0.05,
      driftPhase: 0,
      upcomingCurve: 0,
      terrainAffinities: [10, 10, 10],
      neighbors: [{ deltaMetersAhead: 2.0, laneX: 0.06, speedKmh: 10.5 }],
      obstacles: [],
    });
    laneX = res.nextLaneX;
    latVel = res.nextLateralVel;
  }
  assert.ok(
    Math.abs(laneX - 0.06) > 0.22,
    `Faster runner should steer smoothly around slower runner ahead (final laneX=${laneX.toFixed(3)})`,
  );

  // 3. Proactive obstacle dodge without snapping
  let obsLane = 0.1;
  let obsVel = 0;
  for (let step = 0; step < 12; step++) {
    const res = computeBotPelotonSteering({
      laneX: obsLane,
      lateralVel: obsVel,
      speedKmh: 12.5,
      dt: 0.08,
      preferredLineX: 0.1,
      driftPhase: 0,
      upcomingCurve: 0,
      terrainAffinities: [10, 10, 10],
      neighbors: [],
      obstacles: [{ metersAhead: 5.5, laneX: 0.12, halfWidth: 0.22 }],
    });
    assert.ok(Math.abs(res.nextLaneX - obsLane) < 0.2, 'Obstacle avoidance should move smoothly per frame without teleporting');
    obsLane = res.nextLaneX;
    obsVel = res.nextLateralVel;
  }
  assert.ok(
    Math.abs(obsLane - 0.12) > 0.28,
    `AI should clear upcoming trail obstacle smoothly (final laneX=${obsLane.toFixed(3)})`,
  );
});

test('procedural and GLB runner rigs hold idle breathing stance during countdown and resume running cleanly at GO!', async () => {
  const THREE = await import('three');
  const { createRunner3D } = await import('./threeRunner');
  const { GLBRunnerManager } = await import('./glbRunnerManager');

  const baseOpts = {
    jerseyColor: '#d9532f',
    shortsColor: '#1e293b',
    skinColor: '#e8bea3',
    hairColor: '#261d19',
    shoeAccent: '#38bdf8',
    bibText: '1',
    isPlayer: true,
    longHair: false,
    gender: 'male' as const,
    hasPack: false,
  };

  // Procedural rig idle -> jog transition
  const procRig = createRunner3D(baseOpts, false);
  procRig.updateIdle?.(0.016, 1.2);
  assert.equal(procRig.getAnimState?.(), 'idle');
  procRig.updateAnimation?.(0.016, 12.0, false, 0, false, false, 0);
  assert.equal(procRig.getAnimState?.(), 'jog');
  procRig.dispose();

  // GLB rig idle pauses locomotion on frame 0 and unpauses on GO!
  const mgr = new GLBRunnerManager();
  const makeClipScene = (name: string) => {
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.7, 0.25),
      new THREE.MeshStandardMaterial({ color: 0xffffff }),
    );
    mesh.name = 'Male_Rig';
    mesh.position.y = 0.85;
    g.add(mesh);
    const track = new THREE.QuaternionKeyframeTrack('Male_Rig.quaternion', [0, 0.7], [0, 0, 0, 1, 0, 0.12, 0, 0.99]);
    return { scene: g, animations: [new THREE.AnimationClip(name, 0.7, [track])] };
  };
  const validBuf = new ArrayBuffer(16);
  new DataView(validBuf).setUint32(0, 0x46546c67, true);
  await mgr.preloadBundledModels('./models', {
    fetchImpl: (async () =>
      new Response(validBuf, { status: 200, headers: { 'content-type': 'model/gltf-binary' } })) as typeof fetch,
    parseImpl: async (fileName) => makeClipScene(fileName),
  });

  const glbRig = mgr.createRunnerRig(baseOpts, false);
  glbRig.updateIdle?.(0.016, 2.0);
  assert.equal(glbRig.getAnimState?.(), 'idle');
  glbRig.updateAnimation?.(0.016, 12.0, false, 0, false, false, 0);
  assert.equal(glbRig.getAnimState?.(), 'jog');
  glbRig.dispose();
});

test('physiological trail stamina model computes effortLoad from speed + slope and enforces 3 realistic energy zones', async () => {
  const {
    computeEffortLoad,
    computePhysiologicalStaminaRate,
    classifyEffortZone,
  } = await import('./rules');

  // 1. EffortLoad vs slope: uphill sharply raises load, gentle descent (-2..-8%) reduces load, steep descent (<-12%) adds eccentric braking load
  const flat10 = computeEffortLoad(10, 0);
  const up1 = computeEffortLoad(10, 1);
  const up15 = computeEffortLoad(10, 15);
  const gentleDown5 = computeEffortLoad(10, -5);
  const gentleDown8 = computeEffortLoad(10, -8);
  const steepDown18 = computeEffortLoad(10, -18);

  assert.equal(flat10, 10);
  assert.ok(up1 > flat10 * 1.05, `+1% climb should raise effortLoad noticeably (${up1.toFixed(2)})`);
  assert.ok(up15 > flat10 * 2.0, `+15% climb should more than double effortLoad (${up15.toFixed(2)})`);
  assert.ok(gentleDown5 < flat10 * 0.85, `-5% gentle descent should reduce effortLoad (${gentleDown5.toFixed(2)})`);
  assert.ok(gentleDown8 < flat10 * 0.88, `-8% gentle descent should reduce effortLoad (${gentleDown8.toFixed(2)})`);
  assert.ok(steepDown18 > flat10 * 1.1, `-18% steep descent should add eccentric braking load (${steepDown18.toFixed(2)})`);

  // 2a. Walking recovery (< 7.5 km/h flat): +1.8% to +2.5%/s -> ~20-28s to recover 50% gauge
  const walk55 = computePhysiologicalStaminaRate(computeEffortLoad(5.5, 0));
  const walk70 = computePhysiologicalStaminaRate(computeEffortLoad(7.0, 0));
  assert.equal(walk55.zone, 'recovery');
  assert.equal(walk70.zone, 'recovery');
  assert.ok(walk55.baseDeltaPerSec >= 1.8 && walk55.baseDeltaPerSec <= 2.5, `Walk 5.5 rate=${walk55.baseDeltaPerSec}`);
  assert.ok(walk70.baseDeltaPerSec >= 1.8 && walk70.baseDeltaPerSec <= 2.5, `Walk 7.0 rate=${walk70.baseDeltaPerSec}`);
  const secForHalfGauge = 50 / walk62Rate(computePhysiologicalStaminaRate, computeEffortLoad);
  assert.ok(secForHalfGauge >= 20 && secForHalfGauge <= 30, `50% walk recovery should take 20-30s (got ${secForHalfGauge.toFixed(1)}s)`);

  // 2b. Slow jog micro-recovery (7.6 to 9.5 km/h flat): +0.5% to +0.9%/s
  const slowJog80 = computePhysiologicalStaminaRate(computeEffortLoad(8.0, 0));
  const slowJog94 = computePhysiologicalStaminaRate(computeEffortLoad(9.4, 0));
  assert.equal(slowJog80.zone, 'recovery');
  assert.equal(slowJog94.zone, 'recovery');
  assert.ok(slowJog80.baseDeltaPerSec >= 0.5 && slowJog80.baseDeltaPerSec <= 0.9, `Jog 8.0 rate=${slowJog80.baseDeltaPerSec}`);
  assert.ok(slowJog94.baseDeltaPerSec >= 0.5 && slowJog94.baseDeltaPerSec <= 0.9, `Jog 9.4 rate=${slowJog94.baseDeltaPerSec}`);

  // 2c. Endurance equilibrium (10.0 to 12.5 km/h flat): -0.3% to -0.6%/s
  const cruise105 = computePhysiologicalStaminaRate(computeEffortLoad(10.5, 0));
  const cruise122 = computePhysiologicalStaminaRate(computeEffortLoad(12.2, 0));
  assert.equal(cruise105.zone, 'endurance');
  assert.equal(cruise122.zone, 'endurance');
  assert.ok(cruise105.baseDeltaPerSec <= -0.3 && cruise105.baseDeltaPerSec >= -0.6, `Endurance 10.5 rate=${cruise105.baseDeltaPerSec}`);
  assert.ok(cruise122.baseDeltaPerSec <= -0.3 && cruise122.baseDeltaPerSec >= -0.6, `Endurance 12.2 rate=${cruise122.baseDeltaPerSec}`);

  // 2d. Red zone (sprint > 13.5 km/h or steep climb attack): -1.5% to -3.5%/s (25-45s intense effort)
  const sprint15 = computePhysiologicalStaminaRate(computeEffortLoad(15.0, 0));
  const sprint185 = computePhysiologicalStaminaRate(computeEffortLoad(18.5, 0));
  const climbAttack = computePhysiologicalStaminaRate(computeEffortLoad(8.5, 16));
  assert.equal(sprint15.zone, 'red');
  assert.equal(sprint185.zone, 'red');
  assert.equal(climbAttack.zone, 'red');
  assert.ok(sprint15.baseDeltaPerSec <= -1.5 && sprint15.baseDeltaPerSec >= -3.5, `Sprint 15 rate=${sprint15.baseDeltaPerSec}`);
  assert.ok(sprint185.baseDeltaPerSec <= -2.2 && sprint185.baseDeltaPerSec >= -3.6, `Sprint 18.5 rate=${sprint185.baseDeltaPerSec}`);
  const intenseDurationSec = 100 / Math.abs(sprint185.baseDeltaPerSec);
  assert.ok(intenseDurationSec >= 25 && intenseDurationSec <= 45, `Intense sprint should last 25-45s (got ${intenseDurationSec.toFixed(1)}s)`);

  // 3. Effort zone classifier matches HUD color semantics
  assert.equal(classifyEffortZone(1.9), 'recovery');
  assert.equal(classifyEffortZone(-0.45), 'endurance');
  assert.equal(classifyEffortZone(-2.4), 'red');

  // 4. Full computeRunnerDynamics integrates physiological zones cleanly for starter runner
  const stats = createDefaultStats();
  const character = { name: 'Camille', sex: 'femme' as const, ...stats };
  const inv = createInitialSaveState().inventory;
  const dynWalk = computeRunnerDynamics({
    character, inventory: inv, effort: 8, energy: 60,
    terrain: 'route', slope: 0, gradePct: 0, raceDistanceKm: 12, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  const dynSlowJog = computeRunnerDynamics({
    character, inventory: inv, effort: 24, energy: 60,
    terrain: 'route', slope: 0, gradePct: 0, raceDistanceKm: 12, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  const dynEndurance = computeRunnerDynamics({
    character, inventory: inv, effort: 45, energy: 60,
    terrain: 'route', slope: 0, gradePct: 0, raceDistanceKm: 12, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  const dynRed = computeRunnerDynamics({
    character, inventory: inv, effort: 90, energy: 60,
    terrain: 'route', slope: 0, gradePct: 0, raceDistanceKm: 12, boostTimer: 0, boostStrength: 0, hydrationTimer: 0,
  });
  assert.equal(dynWalk.effortZone, 'recovery');
  assert.equal(dynSlowJog.effortZone, 'recovery');
  assert.equal(dynEndurance.effortZone, 'endurance');
  assert.equal(dynRed.effortZone, 'red');
  assert.ok(dynWalk.energyDeltaPerSec > dynSlowJog.energyDeltaPerSec && dynSlowJog.energyDeltaPerSec > 0);
  assert.ok(dynEndurance.energyDeltaPerSec < 0 && dynEndurance.energyDeltaPerSec > dynRed.energyDeltaPerSec);
});

function walk62Rate(
  rateFn: (load: number) => { baseDeltaPerSec: number },
  loadFn: (speed: number, grade: number) => number,
): number {
  return rateFn(loadFn(6.2, 0)).baseDeltaPerSec;
}

test('touch steering applies 8% central deadzone, power-1.6 precision curve, 2.8-3.2 m/s max lateral speed, and smooth center-return pill mapping', async () => {
  const {
    DEFAULT_STICK_DEADZONE,
    MAX_LATERAL_SPEED_MPS,
    STEER_RESPONSE_EXPONENT,
    applySteerDeadzoneAndCurve,
    computeMaxLateralSpeedMps,
    computeSteerPillPercent,
    computeThumbstickAxis,
  } = await import('./controls');

  assert.equal(DEFAULT_STICK_DEADZONE, 0.08);
  assert.equal(STEER_RESPONSE_EXPONENT, 1.6);
  assert.ok(MAX_LATERAL_SPEED_MPS >= 2.8 && MAX_LATERAL_SPEED_MPS <= 3.2);

  // 8% central deadzone ignores small involuntary thumb tremors
  assert.equal(applySteerDeadzoneAndCurve(0), 0);
  assert.equal(applySteerDeadzoneAndCurve(0.05), 0);
  assert.equal(applySteerDeadzoneAndCurve(-0.08), 0);
  assert.equal(computeThumbstickAxis(8, 120), 0); // 6.7% < 8%

  // Progressive quadratic response: Math.sign(x) * Math.pow(rescaled, 1.6)
  const expectedQuarter = Math.pow((0.25 - 0.08) / 0.92, 1.6);
  const actualQuarter = applySteerDeadzoneAndCurve(0.25);
  assert.ok(Math.abs(actualQuarter - expectedQuarter) < 1e-9, `Expected ${expectedQuarter}, got ${actualQuarter}`);
  assert.ok(actualQuarter < 0.1, `Small thumb movement should stay ultra-fine (<0.1), got ${actualQuarter.toFixed(4)}`);
  assert.equal(applySteerDeadzoneAndCurve(-0.5), -applySteerDeadzoneAndCurve(0.5), 'Curve must be symmetric');
  assert.equal(applySteerDeadzoneAndCurve(1), 1);
  assert.equal(applySteerDeadzoneAndCurve(-1), -1);

  // Gentle max lateral speed strictly within 2.8–3.2 m/s across all concentration stats
  const minSpeed = computeMaxLateralSpeedMps(0);
  const starterSpeed = computeMaxLateralSpeedMps(10);
  const maxSpeed = computeMaxLateralSpeedMps(20);
  assert.ok(minSpeed >= 2.8 && minSpeed <= 3.2, `Min lateral speed=${minSpeed}`);
  assert.ok(starterSpeed >= 2.95 && starterSpeed <= 3.05, `Starter lateral speed=${starterSpeed}`);
  assert.ok(maxSpeed >= 2.8 && maxSpeed <= 3.2 && maxSpeed > minSpeed, `Max lateral speed=${maxSpeed}`);

  // Smoothed pill cursor maps [-1, +1] -> [0%, 100%] and returns cleanly to 50% center at 0
  assert.equal(computeSteerPillPercent(0, 1.0), 50);
  assert.equal(computeSteerPillPercent(-1, 1.0), 0);
  assert.equal(computeSteerPillPercent(1, 1.0), 100);
});




