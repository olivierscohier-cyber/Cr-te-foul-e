import test from 'node:test';
import assert from 'node:assert/strict';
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
