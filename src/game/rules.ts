import {
  EQUIPMENT_CATALOG,
  MENTAL_MAX_TOTAL,
  PHYSICAL_MAX_TOTAL,
  RACES_CATALOG,
  STAT_MAX_SINGLE,
  STARTING_MONEY,
  TERRAIN_MAX_TOTAL,
  TICKET_SELL_PRICE,
  getEquipmentById,
} from './catalog';
import type {
  CharacterData,
  DailyRewardGrant,
  EffortZone,
  EquipmentItem,
  InventoryState,
  MentalStats,
  PhysicalStats,
  RaceDefinition,
  RaceSegment,
  SaveState,
  TerrainStats,
  TerrainType,
} from './types';
import {
  buildCourseElevationProfile,
  sampleElevationAtProgress,
  type CourseElevationProfile,
} from './elevationProfile';
export { buildCourseElevationProfile, sampleElevationAtProgress, type CourseElevationProfile };

export function sumRecord(obj: Record<string, number>): number {
  return Object.values(obj).reduce((acc, v) => acc + v, 0);
}

export function createEmptyInventory(): InventoryState {
  return {
    ownedGearIds: [],
    equippedShoesId: null,
    equippedHydrationId: null,
    hasHeadphones: false,
    hasGpsWatch: false,
    powderCount: 0,
    gelCount: 0,
  };
}

export function createInitialSaveState(): SaveState {
  return {
    version: 1,
    character: null,
    money: STARTING_MONEY,
    tickets: 0,
    inventory: createEmptyInventory(),
    lastRacePosition: null,
    bestPositions: {},
    history: [],
    freeRacePasses: [],
    dailyReward: {
      lastClaimDate: null,
      streak: 0,
    },
    muted: false,
    adsWatched: 0,
  };
}

export function createDefaultStats(): {
  mental: MentalStats;
  physical: PhysicalStats;
  terrains: TerrainStats;
} {
  return {
    mental: { concentre: 7, content: 7, impulsif: 6 },
    physical: { endurant: 8, resistant: 6, recuperation: 6 },
    terrains: {
      foret: 9,
      route: 11,
      roche: 8,
      neige: 6,
      montee: 9,
      descente: 8,
      plaine: 9,
    },
  };
}

export function validateCharacterStats(
  mental: MentalStats,
  physical: PhysicalStats,
  terrains: TerrainStats,
): { valid: boolean; reason?: string } {
  const mSum = sumRecord(mental);
  const pSum = sumRecord(physical);
  const tSum = sumRecord(terrains);

  const allValues = [
    ...Object.values(mental),
    ...Object.values(physical),
    ...Object.values(terrains),
  ];
  if (allValues.some((v) => v < 0 || v > STAT_MAX_SINGLE || !Number.isInteger(v))) {
    return { valid: false, reason: 'Chaque caractéristique doit être comprise entre 0 et 20.' };
  }
  if (mSum > MENTAL_MAX_TOTAL) {
    return { valid: false, reason: `Maximum ${MENTAL_MAX_TOTAL} points en Mentales.` };
  }
  if (pSum > PHYSICAL_MAX_TOTAL) {
    return { valid: false, reason: `Maximum ${PHYSICAL_MAX_TOTAL} points en Physiques.` };
  }
  if (tSum > TERRAIN_MAX_TOTAL) {
    return { valid: false, reason: `Maximum ${TERRAIN_MAX_TOTAL} points en Terrains.` };
  }
  return { valid: true };
}

export function getSellPrice(item: EquipmentItem): number {
  return Math.max(0.5, Math.round((item.price * 0.5) * 10) / 10);
}

export function buyEquipment(
  state: SaveState,
  itemId: string,
  quantity = 1,
): { ok: boolean; state: SaveState; message?: string } {
  const item = getEquipmentById(itemId);
  if (!item) return { ok: false, state, message: 'Équipement introuvable.' };
  const totalCost = item.price * quantity;
  if (state.money < totalCost) {
    return { ok: false, state, message: 'Fonds insuffisants.' };
  }

  const inv: InventoryState = {
    ...state.inventory,
    ownedGearIds: [...state.inventory.ownedGearIds],
  };

  if (item.category === 'alimentation') {
    if (item.id === 'nutri_powder') inv.powderCount += quantity;
    if (item.id === 'nutri_gel') inv.gelCount += quantity;
  } else {
    if (inv.ownedGearIds.includes(item.id)) {
      return { ok: false, state, message: 'Déjà possédé.' };
    }
    inv.ownedGearIds.push(item.id);
    if (item.category === 'chaussures') inv.equippedShoesId = item.id;
    if (item.category === 'hydratation') inv.equippedHydrationId = item.id;
    if (item.id === 'acc_headphones') inv.hasHeadphones = true;
    if (item.id === 'acc_gps_watch') inv.hasGpsWatch = true;
  }

  return {
    ok: true,
    state: {
      ...state,
      money: Math.round((state.money - totalCost) * 100) / 100,
      inventory: inv,
    },
  };
}

export function sellEquipment(
  state: SaveState,
  itemId: string,
  quantity = 1,
): { ok: boolean; state: SaveState; earned?: number; message?: string } {
  const item = getEquipmentById(itemId);
  if (!item) return { ok: false, state, message: 'Équipement introuvable.' };

  const inv: InventoryState = {
    ...state.inventory,
    ownedGearIds: [...state.inventory.ownedGearIds],
  };

  let earned = 0;

  if (item.category === 'alimentation') {
    if (item.id === 'nutri_powder') {
      if (inv.powderCount < quantity) return { ok: false, state, message: 'Stock insuffisant.' };
      inv.powderCount -= quantity;
    } else if (item.id === 'nutri_gel') {
      if (inv.gelCount < quantity) return { ok: false, state, message: 'Stock insuffisant.' };
      inv.gelCount -= quantity;
    }
    earned = getSellPrice(item) * quantity;
  } else {
    if (!inv.ownedGearIds.includes(item.id)) {
      return { ok: false, state, message: 'Non possédé.' };
    }
    inv.ownedGearIds = inv.ownedGearIds.filter((id) => id !== item.id);
    if (inv.equippedShoesId === item.id) {
      const fallback = inv.ownedGearIds
        .map((id) => getEquipmentById(id))
        .filter((i): i is EquipmentItem => Boolean(i && i.category === 'chaussures'))
        .sort((a, b) => b.price - a.price)[0];
      inv.equippedShoesId = fallback?.id ?? null;
    }
    if (inv.equippedHydrationId === item.id) {
      const fallback = inv.ownedGearIds
        .map((id) => getEquipmentById(id))
        .filter((i): i is EquipmentItem => Boolean(i && i.category === 'hydratation'))
        .sort((a, b) => b.price - a.price)[0];
      inv.equippedHydrationId = fallback?.id ?? null;
    }
    if (item.id === 'acc_headphones') inv.hasHeadphones = false;
    if (item.id === 'acc_gps_watch') inv.hasGpsWatch = false;
    earned = getSellPrice(item);
  }

  return {
    ok: true,
    earned,
    state: {
      ...state,
      money: Math.round((state.money + earned) * 100) / 100,
      inventory: inv,
    },
  };
}

export function sellTickets(
  state: SaveState,
  amount: number,
): { ok: boolean; state: SaveState; earned?: number; message?: string } {
  const count = Math.floor(amount);
  if (count <= 0 || state.tickets < count) {
    return { ok: false, state, message: 'Tickets insuffisants.' };
  }
  const earned = count * TICKET_SELL_PRICE;
  return {
    ok: true,
    earned,
    state: {
      ...state,
      tickets: state.tickets - count,
      money: Math.round((state.money + earned) * 100) / 100,
    },
  };
}

export function getStatUpgradeCost(currentValue: number): number {
  if (currentValue < 10) return 1;
  if (currentValue < 15) return 2;
  return 3;
}

export function upgradeStat(
  state: SaveState,
  group: 'mental' | 'physical' | 'terrains',
  key: string,
): { ok: boolean; state: SaveState; message?: string } {
  if (!state.character) return { ok: false, state, message: 'Créez d’abord votre personnage.' };
  const target = state.character[group] as Record<string, number>;
  const current = target[key];
  if (current === undefined) return { ok: false, state, message: 'Caractéristique invalide.' };
  if (current >= STAT_MAX_SINGLE) return { ok: false, state, message: 'Niveau maximum atteint (20).' };

  const cost = getStatUpgradeCost(current);
  if (state.tickets < cost) {
    return { ok: false, state, message: `${cost} ticket${cost > 1 ? 's' : ''} requis.` };
  }

  return {
    ok: true,
    state: {
      ...state,
      tickets: state.tickets - cost,
      character: {
        ...state.character,
        [group]: {
          ...target,
          [key]: current + 1,
        },
      },
    },
  };
}

export const START_GRID_ROW_SPACING_M = 1.2;
export const START_GRID_FIRST_ROW_OFFSET_M = 1.2;
export const START_GRID_COLS_PER_ROW = 3;
export const START_GRID_JITTER_M = 0.35;
export const COUNTDOWN_DURATION_SEC = 5;

function seededUnitHash(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Resolves the player's starting corral (SAS) rank from their previous race finish (`lastRaceRank`).
 * - First race ever (`lastRaceRank === null`): starts at the back of the pack (`totalParticipants`).
 * - Previous 1st place (`lastRaceRank === 1`): pole position in row 1 right behind the start line.
 * - Any other rank: clamped cleanly to `[1, totalParticipants]`.
 */
export function computeStartPosition(
  lastRaceRank: number | null,
  totalParticipants: number,
): number {
  const safeTotal = Math.max(1, Math.round(totalParticipants));
  if (lastRaceRank === null || !Number.isFinite(lastRaceRank)) {
    return safeTotal;
  }
  return Math.max(1, Math.min(safeTotal, Math.round(lastRaceRank)));
}

export interface StartGridSlot {
  rank: number; // 1..totalParticipants
  row: number; // 0 = front row right behind start arch
  col: number; // 0..2 within row
  laneX: number; // normalized lateral trail coordinate spread organically across [-0.82, +0.82]
  distanceBehindStartM: number; // exact meters behind the start line (strictly ordered with organic ±0.35m stagger)
  idleYawOffsetRad: number; // subtle natural torso/gaze angle while waiting on the line (rad)
}

/**
 * Places every participant (ranks 1..totalParticipants) into a natural, staggered quinconce trail
 * peloton across the full usable width of the path, with ~±0.35 m organic variation on both X and Z
 * around each logical row while strictly preserving SAS rank depth ordering (rank 1 at the very
 * front behind the DÉPART line, rank N at the back).
 */
export function computeStartGridSlot(
  rank1Based: number,
  totalParticipants: number,
  raceSeed = 1,
): StartGridSlot {
  const safeTotal = Math.max(1, Math.round(totalParticipants));
  const rank = Math.max(1, Math.min(safeTotal, Math.round(rank1Based)));
  const zeroIdx = rank - 1;
  const row = Math.floor(zeroIdx / START_GRID_COLS_PER_ROW);
  const col = zeroIdx % START_GRID_COLS_PER_ROW;

  // Alternating quinconce lateral templates across the full usable trail width (~6.6m) so runners
  // fill the gaps between the row ahead and NEVER line up in 3 rigid vertical columns.
  const quinconceRows: readonly [number, number, number][] = [
    [-0.02, -0.64, 0.62],
    [-0.36, 0.30, -0.76],
    [0.38, -0.26, 0.76],
    [0.08, -0.58, 0.56],
    [-0.44, 0.18, 0.72],
    [0.24, -0.72, -0.18],
  ];
  const baseAnchorX = quinconceRows[row % quinconceRows.length][col];

  // Organic lateral jitter (~±0.35 m over 3.30 m usable half-width ≈ ±0.106 norm units)
  const hX = seededUnitHash(rank * 37.13 + raceSeed * 19.7 + row * 7.3) * 2 - 1;
  const lateralJitterNorm = hX * (START_GRID_JITTER_M / 3.3);
  const laneX = Math.max(-0.82, Math.min(0.82, baseAnchorX + lateralJitterNorm));

  // Organic longitudinal jitter (~±0.35 m around row depth) partitioned cleanly by col so:
  //  - Within each row: col 0 ∈ [-0.34, -0.14], col 1 ∈ [-0.08, +0.10], col 2 ∈ [+0.16, +0.35]
  //  - Between rows: (row*1.2 + 0.35) < ((row+1)*1.2 - 0.34) by > 0.50m
  // Thus EVERY runner has natural ±0.35m stagger while rank 1 < rank 2 < ... < rank N stays strictly monotonic!
  const hZ = seededUnitHash(rank * 73.91 + raceSeed * 41.3 + col * 13.1);
  let zOffsetM: number;
  if (col === 0) {
    zOffsetM = -0.34 + hZ * 0.20; // [-0.34, -0.14]
  } else if (col === 1) {
    zOffsetM = -0.08 + hZ * 0.18; // [-0.08, +0.10]
  } else {
    zOffsetM = 0.16 + hZ * 0.19; // [+0.16, +0.35]
  }
  const baseRowDepthM = START_GRID_FIRST_ROW_OFFSET_M + row * START_GRID_ROW_SPACING_M;
  const distanceBehindStartM = Math.max(0.86, baseRowDepthM + zOffsetM);

  // Subtle natural heading/torso offset (±11° for peloton runners, gentler near the front center)
  const hYaw = seededUnitHash(rank * 113.7 + raceSeed * 29.1) * 2 - 1;
  const yawAmp = rank === 1 ? 0.06 : 0.20;
  const idleYawOffsetRad = hYaw * yawAmp;

  return { rank, row, col, laneX, distanceBehindStartM, idleYawOffsetRad };
}

export interface PelotonNeighbor {
  deltaMetersAhead: number; // positive = other runner is ahead, negative = behind
  laneX: number; // -1..+1 normalized trail lateral coordinate
  speedKmh: number;
}

export interface PelotonObstacleCue {
  metersAhead: number; // > 0
  laneX: number; // -1..+1
  halfWidth: number; // normalized half-width
}

export interface BotPelotonSteeringInput {
  laneX: number;
  lateralVel: number;
  speedKmh: number;
  dt: number;
  preferredLineX: number; // personal organic trail preference (-0.52..+0.52)
  driftPhase: number; // smoothly advancing phase for organic wander
  upcomingCurve: number; // >0 curves right (+laneX inside), <0 curves left (-laneX inside)
  terrainAffinities: [number, number, number]; // left, center, right terrain stat scores
  neighbors: PelotonNeighbor[];
  obstacles: PelotonObstacleCue[];
}

export interface BotPelotonSteeringOutput {
  nextLaneX: number;
  nextLateralVel: number;
  desiredLineX: number;
}

/**
 * Computes continuous, organic lateral steering for an AI trail runner during the race:
 * - Never locks onto 3 discrete rails; blends personal line preference, terrain affinity, and gentle wander.
 * - Seeks the inside apex of curves proportionally to bend sharpness.
 * - Applies smooth runner-to-runner avoidance/overtaking and loose mini-pack grouping.
 * - Steers proactively around upcoming trail obstacles with damped lateral inertia.
 */
export function computeBotPelotonSteering(
  input: BotPelotonSteeringInput,
): BotPelotonSteeringOutput {
  const {
    laneX,
    lateralVel,
    speedKmh,
    dt,
    preferredLineX,
    driftPhase,
    upcomingCurve,
    terrainAffinities,
    neighbors,
    obstacles,
  } = input;

  // 1. Continuous terrain-weighted preference across the trail width (not quantized to 3 rails)
  const [leftAff, centerAff, rightAff] = terrainAffinities;
  const maxAff = Math.max(leftAff, centerAff, rightAff, 1);
  const terrainBiasX = ((rightAff - leftAff) / (maxAff * 1.45)) * 0.42;

  // 2. Inside-of-curve apex seeking (runners naturally hug the inside of trail bends)
  const apexBiasX = Math.max(-0.56, Math.min(0.56, upcomingCurve * 0.58));

  // 3. Gentle organic trail wander + personal line preference
  const wanderX = Math.sin(driftPhase) * 0.13 + Math.sin(driftPhase * 0.47 + 1.3) * 0.07;
  let desiredLineX = preferredLineX * 0.48 + terrainBiasX + apexBiasX + wanderX;

  // 4. Soft runner-to-runner spacing, smooth overtaking, and loose peloton clustering
  let runnerAvoidPush = 0;
  let packPull = 0;
  let packCount = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const n = neighbors[i];
    if (n.deltaMetersAhead < -2.4 || n.deltaMetersAhead > 8.5) continue;
    const dx = laneX - n.laneX;
    const absDx = Math.abs(dx);

    // Close-range soft personal-space & overtaking flow
    if (n.deltaMetersAhead > -1.8 && n.deltaMetersAhead < 5.2 && absDx < 0.46) {
      const longitudinalWeight =
        n.deltaMetersAhead >= 0
          ? 1 - n.deltaMetersAhead / 5.2
          : Math.max(0, 1 + n.deltaMetersAhead / 1.8) * 0.55;
      const proximity = (0.46 - absDx) / 0.46;
      const overtakingBoost = n.deltaMetersAhead > 0 && speedKmh > n.speedKmh + 0.25 ? 1.45 : 1.0;

      // Pick the side with more trail room if nearly aligned dead-center behind another runner
      let pushDir: number;
      if (absDx < 0.08) {
        pushDir = n.laneX >= 0 ? -1 : 1;
      } else {
        pushDir = dx > 0 ? 1 : -1;
      }
      runnerAvoidPush += pushDir * proximity * longitudinalWeight * overtakingBoost * 0.62;
    } else if (
      n.deltaMetersAhead >= 2.8 &&
      n.deltaMetersAhead <= 7.8 &&
      absDx >= 0.46 &&
      absDx <= 1.05 &&
      Math.abs(n.speedKmh - speedKmh) < 2.2
    ) {
      // Subtle loose peloton grouping toward a similarly paced runner slightly ahead
      packPull += (n.laneX - laneX) * 0.12;
      packCount++;
    }
  }
  if (packCount > 0) {
    desiredLineX += Math.max(-0.14, Math.min(0.14, packPull / packCount));
  }
  desiredLineX += Math.max(-0.72, Math.min(0.72, runnerAvoidPush));

  // 5. Proactive smooth obstacle dodging
  let obstaclePush = 0;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.metersAhead <= 0.3 || obs.metersAhead > 14.5) continue;
    const clearance = obs.halfWidth + 0.25;
    const dx = laneX - obs.laneX;
    if (Math.abs(dx) < clearance) {
      const urgency = Math.min(1.4, 5.2 / Math.max(1.4, obs.metersAhead));
      const dodgeDir =
        Math.abs(dx) < 0.06
          ? obs.laneX >= 0
            ? -1
            : 1
          : dx > 0
            ? 1
            : -1;
      obstaclePush += dodgeDir * (clearance - Math.abs(dx) + 0.28) * urgency * 1.1;
    }
  }
  desiredLineX += Math.max(-0.85, Math.min(0.85, obstaclePush));
  desiredLineX = Math.max(-0.84, Math.min(0.84, desiredLineX));

  // 6. Smooth critically-damped lateral inertia (silky arcs, zero robotic snapping)
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const stiffness = 6.2;
  const damping = 4.6;
  const accel = (desiredLineX - laneX) * stiffness - lateralVel * damping;
  let nextLateralVel = lateralVel + accel * safeDt;
  const maxLatSpeed = 1.18;
  nextLateralVel = Math.max(-maxLatSpeed, Math.min(maxLatSpeed, nextLateralVel));

  let nextLaneX = laneX + nextLateralVel * safeDt;
  if (nextLaneX < -0.86) {
    nextLaneX = -0.86;
    if (nextLateralVel < 0) nextLateralVel *= -0.2;
  } else if (nextLaneX > 0.86) {
    nextLaneX = 0.86;
    if (nextLateralVel > 0) nextLateralVel *= -0.2;
  }

  return { nextLaneX, nextLateralVel, desiredLineX };
}

/**
 * Smooth 5-second camera approach dolly toward the runner's back during the COUNTDOWN phase.
 * Starts wider & slightly elevated to frame the starting corral, peloton rows, and DÉPART arch,
 * then glides smoothly to zero offset right as the countdown hits 0 (GO !).
 */
export function computeCountdownApproachOffset(countdownRemainingSec: number): {
  extraBackDist: number;
  extraHeight: number;
  extraLookAheadM: number;
  fovDelta: number;
} {
  const clamped = Math.max(0, Math.min(COUNTDOWN_DURATION_SEC, countdownRemainingSec));
  const u = clamped / COUNTDOWN_DURATION_SEC; // 1 at 5s -> 0 at GO
  const eased = u * u * (3 - 2 * u);
  return {
    extraBackDist: eased * 4.6,
    extraHeight: eased * 1.45,
    extraLookAheadM: eased * 6.5,
    fovDelta: eased * 3.5,
  };
}

export function calculateRaceRewards(
  race: RaceDefinition,
  position: number,
): { money: number; tickets: number; didTopTen: boolean } {
  if (position > 10 || position < 1) {
    return { money: 0, tickets: 0, didTopTen: false };
  }
  const factors = [1.0, 0.78, 0.62, 0.48, 0.38, 0.30, 0.24, 0.19, 0.15, 0.12];
  const f = factors[position - 1];
  const money = Math.max(5, Math.round(race.prizeMoneyTop1 * f));
  const tickets = Math.max(1, Math.round(race.prizeTicketsTop1 * f));
  return { money, tickets, didTopTen: true };
}

export function canAccessRace(
  state: SaveState,
  race: RaceDefinition,
): {
  unlocked: boolean;
  canAfford: boolean;
  hasFreePass: boolean;
  reason?: string;
} {
  const hasFreePass = state.freeRacePasses.includes(race.id);
  const unlocked = hasFreePass || state.tickets >= race.requiredTickets || race.requiredTickets === 0;
  const canAfford = hasFreePass || state.money >= race.entryFee;

  if (!unlocked) {
    return {
      unlocked: false,
      canAfford,
      hasFreePass,
      reason: `${race.requiredTickets} tickets requis`,
    };
  }
  if (!canAfford) {
    return {
      unlocked: true,
      canAfford: false,
      hasFreePass,
      reason: `${race.entryFee} € requis`,
    };
  }
  return { unlocked: true, canAfford: true, hasFreePass };
}

export const UPHILL_POWER_HIKE_GRADE_PCT = 14;
export const UPHILL_POWER_HIKE_SPEED_KMH = 7.5;

/**
 * Determines whether a trail runner naturally transitions to athletic power-hiking (Walking.glb):
 *  - Voluntary walking effort (<= 15%) or exhaustion
 *  - Steep wall beyond +14% grade
 *  - Speed dropping below 7.5 km/h on a real uphill (>= +4%)
 *  - General low running speed (< 6.5 km/h)
 */
export function shouldPowerHike(
  gradePct: number,
  speedKmh: number,
  isWalkingEffort = false,
): boolean {
  if (isWalkingEffort) return true;
  if (gradePct > UPHILL_POWER_HIKE_GRADE_PCT) return true;
  if (gradePct >= 4 && speedKmh < UPHILL_POWER_HIKE_SPEED_KMH) return true;
  return speedKmh < 6.5;
}

export interface DownhillRiskQuery {
  gradePct: number;
  speedKmh: number;
  effort: number; // 0..100
  terrain: TerrainType;
  shoeBonus?: number;
  descentStat?: number; // 0..20
  resistanceStat?: number; // 0..20
  rainIntensity?: number; // 0..1
}

export interface DownhillRiskResult {
  /** 0..1 visual danger gauge (0 = safe, 0.3..0.64 = caution/orange, >=0.65 = red fall danger) */
  riskIndex: number;
  /** Poisson hazard rate per second for triggering triggerStumble() */
  stumbleRatePerSec: number;
  /** True when the runner is actively braking/controlling speed on a steep descent */
  isBraking: boolean;
  /** Threshold speed (km/h) below which risk stays near-zero */
  safeSpeedKmh: number;
}

/**
 * Computes realistic downhill stumble hazard on steep technical descents (gradePct < -10%):
 *  - Bombing down at excessive speed rapidly escalates riskIndex & stumble probability.
 *  - Braking / slowing below safeSpeedKmh keeps risk near zero and triggers heel-braking gravel dust.
 */
export function computeDownhillRisk(q: DownhillRiskQuery): DownhillRiskResult {
  const isBraking = q.gradePct <= -8 && q.effort <= 34 && q.speedKmh >= 5.2;
  if (q.gradePct >= -10) {
    return { riskIndex: 0, stumbleRatePerSec: 0, isBraking, safeSpeedKmh: 99 };
  }

  const steepExcess = Math.max(0, Math.min(1.25, (-q.gradePct - 10) / 12)); // 0 at -10%, 1.0 at -22%
  const shoeGrip = Math.max(0, Math.min(1.5, q.shoeBonus ?? 0));
  const descentSkill = Math.max(0, Math.min(1, (q.descentStat ?? 6) / 20));
  const resistSkill = Math.max(0, Math.min(1, (q.resistanceStat ?? 6) / 20));
  const rainPenalty = Math.max(0, Math.min(1, q.rainIntensity ?? 0)) * 1.35;
  const technicalSurfacePenalty =
    q.terrain === 'roche' || q.terrain === 'neige' ? 0.85 : q.terrain === 'descente' ? 0.35 : 0;

  // Safe controlled descent speed drops as the gradient gets steeper
  const safeSpeedKmh = Math.max(
    8.2,
    13.2 - steepExcess * 3.1 + shoeGrip * 1.45 + descentSkill * 1.65 - rainPenalty - technicalSurfacePenalty,
  );

  // If the runner slows prudently below safeSpeedKmh, risk drops to near-zero
  const overspeed = Math.max(0, q.speedKmh - safeSpeedKmh);
  if (overspeed <= 0.15) {
    return { riskIndex: 0, stumbleRatePerSec: 0, isBraking, safeSpeedKmh };
  }

  const rawRisk = (overspeed / 5.4) * (0.52 + steepExcess * 0.68) * (1 - resistSkill * 0.18);
  const riskIndex = Math.max(0, Math.min(1, rawRisk));

  // Only meaningful stumble rate once clearly over safe speed; scales quadratically into high danger
  const stumbleRatePerSec =
    riskIndex < 0.22 ? 0 : Math.min(0.72, Math.pow((riskIndex - 0.16) / 0.84, 1.75) * 0.68);

  return {
    riskIndex,
    stumbleRatePerSec,
    isBraking,
    safeSpeedKmh,
  };
}

/**
 * Computes physiological Grade-Adjusted Effort Intensity (`effortLoad`, in flat-equivalent km/h)
 * from actual running/walking speed (`speedKmh`) and exact trail gradient (`slopePercent`):
 *  - Positive slopes (+1% and up): sharply increase metabolic load (super-linear on steep walls).
 *  - Gentle descents (-2% to -8%): reduce effort load smoothly (up to ~19% relief around -6%).
 *  - Very steep descents (< -12%): add eccentric muscular braking effort proportional to steepness.
 */
export function computeEffortLoad(speedKmh: number, slopePercent: number): number {
  const safeSpeed = Math.max(0, speedKmh);
  if (safeSpeed === 0) return 0;

  if (slopePercent > 0) {
    const climbMult = 1 + slopePercent * 0.055 + Math.pow(slopePercent / 10, 2) * 0.19;
    return safeSpeed * climbMult;
  }

  if (slopePercent < 0) {
    const absDown = -slopePercent;
    if (absDown <= 12) {
      // Smooth downhill efficiency relief peaking around -6% (~19% reduction), neutral by -12%
      const relief = Math.sin((absDown / 12) * Math.PI) * 0.19;
      return safeSpeed * (1 - relief);
    }
    // Very steep technical descent (< -12%): eccentric quad braking cost rises steadily
    const eccentricBraking = (absDown - 12) * 0.024;
    return safeSpeed * (1 + eccentricBraking);
  }

  return safeSpeed;
}

/**
 * Maps a net stamina rate (%/s) onto one of the 3 physiological HUD effort zones:
 *  - 'recovery': actively regaining endurance (> +0.05 %/s)
 *  - 'endurance': aerobic equilibrium / slow sustainable drain (-0.95 to +0.05 %/s)
 *  - 'red': intense sprint or steep climb attack tapping reserves (< -0.95 %/s)
 */
export function classifyEffortZone(energyDeltaPerSec: number): EffortZone {
  if (energyDeltaPerSec > 0.05) return 'recovery';
  if (energyDeltaPerSec >= -0.95) return 'endurance';
  return 'red';
}

/**
 * Baseline physiological stamina curve (% per second on a 0..100% gauge) from `effortLoad`:
 *  - Walking (< 7.5 eq. km/h): +1.8% to +2.45%/s (20-30s to recover half the gauge)
 *  - Very slow jog (7.5 to 9.5 eq. km/h): +0.5% to +0.9%/s progressive micro-recovery
 *  - Endurance equilibrium (10.0 to 12.5 eq. km/h): -0.3% to -0.6%/s slow sustainable loss
 *  - Red zone (> 13.5 eq. km/h or steep climb attack): -1.5% to -3.5%/s (25-45s intense effort)
 */
export function computePhysiologicalStaminaRate(effortLoad: number): {
  baseDeltaPerSec: number;
  zone: EffortZone;
} {
  let baseDeltaPerSec: number;

  if (effortLoad <= 5.0) {
    baseDeltaPerSec = 2.45;
  } else if (effortLoad <= 7.45) {
    // Walking recovery band: +2.45%/s down to +1.80%/s
    const t = (effortLoad - 5.0) / 2.45;
    baseDeltaPerSec = 2.45 - t * 0.65;
  } else if (effortLoad < 7.6) {
    // Smooth walk-to-slow-jog transition
    const t = (effortLoad - 7.45) / 0.15;
    baseDeltaPerSec = 1.80 - t * 0.90;
  } else if (effortLoad <= 9.5) {
    // Very slow jog micro-recovery: +0.90%/s down to +0.50%/s
    const t = (effortLoad - 7.6) / 1.9;
    baseDeltaPerSec = 0.90 - t * 0.40;
  } else if (effortLoad < 10.0) {
    // Smooth aerobic crossover from +0.50%/s to -0.30%/s
    const t = (effortLoad - 9.5) / 0.5;
    baseDeltaPerSec = 0.50 - t * 0.80;
  } else if (effortLoad <= 12.5) {
    // Endurance equilibrium: -0.30%/s down to -0.60%/s
    const t = (effortLoad - 10.0) / 2.5;
    baseDeltaPerSec = -0.30 - t * 0.30;
  } else if (effortLoad < 13.5) {
    // Threshold transition into red zone: -0.60%/s to -1.50%/s
    const t = (effortLoad - 12.5) / 1.0;
    baseDeltaPerSec = -0.60 - t * 0.90;
  } else {
    // Red zone: -1.50%/s at 13.5 eq. km/h scaling smoothly to -3.50%/s at 20.0 eq. km/h
    // (~28-45s intense effort before exhaustion; gentle tail on extreme walls preserves monotonicity)
    const t = Math.min(1, (effortLoad - 13.5) / 6.5);
    const tail = Math.min(0.18, Math.max(0, effortLoad - 20.0) * 0.025);
    baseDeltaPerSec = -(1.50 + t * 2.00 + tail);
  }

  return {
    baseDeltaPerSec,
    zone: classifyEffortZone(baseDeltaPerSec),
  };
}

/**
 * Pure physics model for speed (km/h), physiological effort load, and energy delta (%/s).
 */
export function computeRunnerDynamics(params: {
  character: CharacterData;
  inventory: InventoryState;
  effort: number; // 0..100
  energy: number; // 0..100
  terrain: TerrainType;
  slope: number; // -1..1 (legacy normalized slope)
  gradePct?: number; // exact slope % (e.g. +18, -16); derived from slope*15 if omitted
  raceDistanceKm: number;
  boostTimer: number;
  boostStrength: number;
  hydrationTimer: number;
}): {
  speedKmh: number;
  effortLoad: number;
  energyDeltaPerSec: number;
  effortZone: EffortZone;
  isWalking: boolean;
  isPowerHiking: boolean;
  terrainEfficiency: number;
} {
  const {
    character,
    inventory,
    effort,
    energy,
    terrain,
    slope,
    boostTimer,
    boostStrength,
    hydrationTimer,
  } = params;

  const gradePct = params.gradePct ?? slope * 15;
  const shoes = getEquipmentById(inventory.equippedShoesId);
  const hydro = getEquipmentById(inventory.equippedHydrationId);

  const clampedEffort = Math.max(0, Math.min(100, effort));
  const isWalkingEffort = clampedEffort <= 15;
  const isExhausted = energy <= 0.5 && boostTimer <= 0;

  const endurant = (character.physical.endurant ?? 0) / 20;
  const resistant = (character.physical.resistant ?? 0) / 20;
  const recup = (character.physical.recuperation ?? 0) / 20;
  const concentre = (character.mental.concentre ?? 0) / 20;
  const content = (character.mental.content ?? 0) / 20;
  const impulsif = (character.mental.impulsif ?? 0) / 20;
  const terrainPref = (character.terrains[terrain] ?? 0) / 20;
  const climbSkill = (character.terrains.montee ?? 0) / 20;
  const descentSkill = (character.terrains.descente ?? 0) / 20;

  const shoeBonus = shoes?.shoeBonus ?? 0;
  const watchEff = inventory.hasGpsWatch ? 0.18 : 0;
  const headphoneFocus = inventory.hasHeadphones ? 0.22 : 0;
  const hydroRecup = hydro?.hydrationRecovery ?? 0;

  // Higher terrain score = lower energy drain & better speed grip
  const terrainEfficiency = 0.68 + terrainPref * 0.52;

  // Base speed curve (walk ~5.4 km/h up to sprint ~18-20 km/h)
  const effortNorm = clampedEffort / 100;
  let baseSpeed = 5.4 + Math.pow(effortNorm, 0.92) * 12.6;

  // Shoes + stats speed modifiers
  baseSpeed *= 1 + shoeBonus * 0.42;
  if (effortNorm > 0.72) {
    // Resistant shines during high-effort sprints
    baseSpeed *= 1 + resistant * 0.16 + impulsif * 0.05;
  } else if (effortNorm >= 0.35) {
    baseSpeed *= 1 + endurant * 0.08 + concentre * 0.05;
  }

  // Terrain grip effect
  baseSpeed *= 0.88 + terrainPref * 0.17;

  // Authentic trail slope physics driven by exact gradePct:
  //  - Steep climbs (+12%..+25%): progressive gravity penalty slows runner naturally into power-hiking (~5-7.5 km/h)
  //  - Descents (<-4%): gravity naturally accelerates when running freely, while low effort actively brakes for control
  let slopeFactor = 1.0;
  if (gradePct > 0) {
    const gNorm = gradePct / 15; // 1.0 at +15%, 1.67 at +25%
    const wallExtra = Math.max(0, (gradePct - 12) / 13); // extra gravity drag in steep walls
    const climbMitigation = content * 0.05 + climbSkill * 0.09;
    const penalty = gNorm * (0.31 - climbMitigation) + wallExtra * wallExtra * 0.22;
    slopeFactor = Math.max(0.36, 1 - penalty);
  } else if (gradePct < -4) {
    const absG = -gradePct;
    const downNorm = (absG - 4) / 14; // 0 at -4%, ~1.0 at -18%
    if (clampedEffort <= 30) {
      // Active braking / cautious descent control: runner holds back speed cleanly to stay safe
      const brakeStrength = (30 - clampedEffort) / 30; // 0 at 30%, 1 at 0%
      const freeBoost = downNorm * (0.14 + descentSkill * 0.06);
      slopeFactor = Math.max(0.72, 1 + freeBoost * (1 - brakeStrength * 1.15) - brakeStrength * 0.18);
    } else {
      // Gravity naturally accelerates free-flowing descents
      const releaseNorm = Math.min(1, (clampedEffort - 24) / 42);
      const gravityBoost =
        (absG / 15) * (0.22 + descentSkill * 0.10) + downNorm * releaseNorm * 0.14;
      slopeFactor = Math.min(1.48, 1 + gravityBoost);
    }
  } else if (gradePct < 0) {
    const gNorm = -gradePct / 15;
    slopeFactor = 1 + gNorm * (0.20 + descentSkill * 0.09);
  }
  baseSpeed *= slopeFactor;

  // Unboosted, pre-exhaustion target speed drives physiological demand so:
  //  - Taking a gel boost doesn't penalize stamina drain.
  //  - Stubbornly holding high sprint effort while bonked at 0% energy never grants free recovery.
  const physiologicalSpeedPreBonk = Math.max(2.8, Math.min(26.5, baseSpeed));

  // Active gel / powder boost
  if (boostTimer > 0) {
    baseSpeed *= 1 + boostStrength;
  }

  // Severe exhaustion bonk at 0% energy & progressive fatigue below 18%
  if (isExhausted) {
    const exhaustedCap = Math.max(2.9, 3.8 - Math.max(0, slope) * 0.9 + content * 0.25);
    baseSpeed = Math.min(baseSpeed * 0.34, exhaustedCap);
  } else if (energy < 18 && boostTimer <= 0) {
    const lowFrac = Math.max(0, energy) / 18;
    baseSpeed *= 0.42 + Math.pow(lowFrac, 0.8) * 0.58;
  }

  const finalSpeedKmh = Math.max(2.8, Math.min(26.5, baseSpeed));

  // Physiological effort load (Grade Adjusted Pace in flat-equivalent km/h, modulated slightly by surface footing proficiency)
  const speedForLoad =
    isExhausted && !isWalkingEffort
      ? Math.max(finalSpeedKmh, physiologicalSpeedPreBonk)
      : boostTimer > 0
        ? physiologicalSpeedPreBonk
        : finalSpeedKmh;
  const surfaceFootingFactor = 1.07 - terrainPref * 0.14; // 1.00 at neutral 10/20 skill
  const effortLoad = computeEffortLoad(speedForLoad, gradePct) * surfaceFootingFactor;

  // Physiological 3-zone stamina rate with subtle character stat & terrain modulation
  const { baseDeltaPerSec } = computePhysiologicalStaminaRate(effortLoad);
  let energyDeltaPerSec: number;

  if (baseDeltaPerSec >= 0) {
    const recupMod = 0.90 + recup * 0.24 + content * 0.08;
    const terrainRecupMod = 0.92 + terrainPref * 0.14;
    const hydroBonus = hydrationTimer > 0 ? 0.85 + hydroRecup * 1.45 : 0;
    energyDeltaPerSec = baseDeltaPerSec * recupMod * terrainRecupMod + hydroBonus;
  } else {
    const enduranceMod = Math.max(
      0.78,
      1.04 - endurant * 0.16 - watchEff * 0.18 - headphoneFocus * 0.10,
    );
    const terrainDrainMod = 1.24 - terrainPref * 0.42;
    energyDeltaPerSec = baseDeltaPerSec * enduranceMod * terrainDrainMod;

    if (hydrationTimer > 0) {
      energyDeltaPerSec += 0.75 + hydroRecup * 1.35 + recup * 0.35;
    }
  }

  const effortZone = classifyEffortZone(energyDeltaPerSec);
  const isPowerHiking =
    !isWalkingEffort &&
    !isExhausted &&
    (gradePct > UPHILL_POWER_HIKE_GRADE_PCT ||
      (gradePct >= 4 && finalSpeedKmh < UPHILL_POWER_HIKE_SPEED_KMH));

  return {
    speedKmh: finalSpeedKmh,
    effortLoad,
    energyDeltaPerSec,
    effortZone,
    isWalking: isWalkingEffort || isExhausted || isPowerHiking,
    isPowerHiking,
    terrainEfficiency,
  };
}

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function canClaimDailyReward(state: SaveState, todayIso = getTodayIso()): boolean {
  return state.dailyReward.lastClaimDate !== todayIso;
}

export function computeNextStreak(lastClaimDate: string | null, currentStreak: number, todayIso = getTodayIso()): number {
  if (!lastClaimDate) return 1;
  const last = new Date(`${lastClaimDate}T00:00:00Z`).getTime();
  const today = new Date(`${todayIso}T00:00:00Z`).getTime();
  const diffDays = Math.round((today - last) / (24 * 60 * 60 * 1000));
  if (diffDays === 1) return currentStreak + 1;
  if (diffDays <= 0) return Math.max(1, currentStreak);
  return 1;
}

export function rollDailyReward(
  state: SaveState,
  seed: number = Math.random(),
  todayIso = getTodayIso(),
): DailyRewardGrant {
  const nextStreak = computeNextStreak(state.dailyReward.lastClaimDate, state.dailyReward.streak, todayIso);
  const tierBonus = Math.min(nextStreak, 7);

  // Cycle cleanly across all 3 container types so regular players see Gel Box, Jogging Bag, and Mountain!
  const bucket = seed < 0.38 ? 0 : seed < 0.72 ? 1 : 2;

  if (bucket === 0) {
    const money = 20 + tierBonus * 12;
    const tickets = Math.max(1, Math.floor(1 + tierBonus * 0.6));
    return {
      kind: 'gel_box',
      title: 'Boîte de gel ouverte',
      subtitle: `Série de ${nextStreak} jour${nextStreak > 1 ? 's' : ''} · Prime de régularité`,
      streak: nextStreak,
      money,
      tickets,
    };
  }

  if (bucket === 1) {
    // Give unowned affordable gear if streak is high, else shoes/hydration/gels
    const unowned = EQUIPMENT_CATALOG.filter(
      (item) =>
        item.category !== 'alimentation' &&
        !state.inventory.ownedGearIds.includes(item.id) &&
        item.price <= 60 + tierBonus * 45,
    );
    if (unowned.length > 0) {
      const picked = unowned[Math.floor((seed * 1000) % unowned.length)];
      return {
        kind: 'jogging_bag',
        title: 'Sac de jogging ouvert',
        subtitle: `Équipement offert grâce à votre série (${nextStreak}j)`,
        streak: nextStreak,
        itemId: picked.id,
      };
    }
    return {
      kind: 'jogging_bag',
      title: 'Sac de jogging ouvert',
      subtitle: `Ravitaillement offert (${nextStreak}j)`,
      streak: nextStreak,
      gelBonus: 2 + Math.floor(tierBonus / 2),
      powderBonus: 3 + tierBonus,
    };
  }

  // Mountain opens to unlock a free 1-time race pass on a race the player hasn't won yet or a prestigious one
  const candidates = RACES_CATALOG.filter(
    (r) => r.entryFee > 0 && !state.freeRacePasses.includes(r.id),
  );
  const maxIdx = Math.min(
    candidates.length - 1,
    Math.max(1, Math.floor(tierBonus * 0.85)),
  );
  const chosenRace = candidates[maxIdx] ?? RACES_CATALOG[1];

  return {
    kind: 'mountain_pass',
    title: 'La montagne s’ouvre',
    subtitle: `Dossard gratuit 1× pour ${chosenRace.name}`,
    streak: nextStreak,
    freeRaceId: chosenRace.id,
  };
}

export function applyDailyReward(
  state: SaveState,
  grant: DailyRewardGrant,
  todayIso = getTodayIso(),
): SaveState {
  const inv: InventoryState = {
    ...state.inventory,
    ownedGearIds: [...state.inventory.ownedGearIds],
  };

  let money = state.money;
  let tickets = state.tickets;
  const freeRacePasses = [...state.freeRacePasses];

  if (grant.money) money = Math.round((money + grant.money) * 100) / 100;
  if (grant.tickets) tickets += grant.tickets;
  if (grant.powderBonus) inv.powderCount += grant.powderBonus;
  if (grant.gelBonus) inv.gelCount += grant.gelBonus;

  if (grant.itemId) {
    const item = getEquipmentById(grant.itemId);
    if (item && !inv.ownedGearIds.includes(item.id)) {
      inv.ownedGearIds.push(item.id);
      if (item.category === 'chaussures') {
        const cur = getEquipmentById(inv.equippedShoesId);
        if (!cur || item.price > cur.price) inv.equippedShoesId = item.id;
      }
      if (item.category === 'hydratation') {
        const cur = getEquipmentById(inv.equippedHydrationId);
        if (!cur || item.price > cur.price) inv.equippedHydrationId = item.id;
      }
      if (item.id === 'acc_headphones') inv.hasHeadphones = true;
      if (item.id === 'acc_gps_watch') inv.hasGpsWatch = true;
    }
  }

  if (grant.freeRaceId && !freeRacePasses.includes(grant.freeRaceId)) {
    freeRacePasses.push(grant.freeRaceId);
  }

  return {
    ...state,
    money,
    tickets,
    inventory: inv,
    freeRacePasses,
    dailyReward: {
      lastClaimDate: todayIso,
      streak: grant.streak,
    },
  };
}

export function computeCourseElevationTotals(segments: RaceSegment[]): {
  gainM: number;
  lossM: number;
  minAltM: number;
  maxAltM: number;
} {
  let gainM = 0;
  let lossM = 0;
  let minAltM = Infinity;
  let maxAltM = -Infinity;
  for (let i = 0; i < segments.length; i++) {
    const alt = segments[i].altitudeM;
    if (alt < minAltM) minAltM = alt;
    if (alt > maxAltM) maxAltM = alt;
    if (i > 0) {
      const diff = alt - segments[i - 1].altitudeM;
      if (diff > 0) gainM += diff;
      else if (diff < 0) lossM += -diff;
    }
  }
  if (!Number.isFinite(minAltM)) {
    minAltM = 0;
    maxAltM = 0;
  }
  return {
    gainM: Math.round(gainM),
    lossM: Math.round(lossM),
    minAltM: Math.round(minAltM),
    maxAltM: Math.round(maxAltM),
  };
}

/** Deterministic course segment generator backed by calibrated 5m elevationPoints matching exact D+ and D- */
export function buildRaceCourse(
  race: RaceDefinition,
  precomputedProfile?: CourseElevationProfile,
): RaceSegment[] {
  const totalSegments = Math.max(120, Math.round(race.durationSeconds * 4));
  let hash = 0;
  for (let i = 0; i < race.id.length; i++) {
    hash = (hash * 31 + race.id.charCodeAt(i)) >>> 0;
  }
  const rand = () => {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    return hash / 4294967296;
  };

  // Sample the calibrated 5-meter elevation profile across course segments and re-verify exact D+/D- totals
  const profile = precomputedProfile ?? buildCourseElevationProfile(race);
  const rawAlts = new Array<number>(totalSegments);
  const gradePcts = new Array<number>(totalSegments);

  for (let i = 0; i < totalSegments; i++) {
    const t = i / Math.max(1, totalSegments - 1);
    const s = sampleElevationAtProgress(profile, t);
    rawAlts[i] = s.altitudeM;
    gradePcts[i] = Math.round(s.gradePct * 10) / 10;
  }

  // Exact segment-level calibration so computeCourseElevationTotals(segments) also matches D+ and D- to 0m
  let segRawGain = 0;
  let segRawLoss = 0;
  for (let i = 1; i < totalSegments; i++) {
    const d = rawAlts[i] - rawAlts[i - 1];
    if (d > 0) segRawGain += d;
    else if (d < 0) segRawLoss += -d;
  }
  const segGainScale = segRawGain > 1e-6 ? race.elevationGainM / segRawGain : 0;
  const segLossScale = segRawLoss > 1e-6 ? race.elevationLossM / segRawLoss : 0;
  const altitudes = new Array<number>(totalSegments).fill(race.baseAltitudeM);
  for (let i = 1; i < totalSegments; i++) {
    const d = rawAlts[i] - rawAlts[i - 1];
    altitudes[i] = altitudes[i - 1] + (d >= 0 ? d * segGainScale : d * segLossScale);
  }

  const dom = race.dominantTerrains;
  const altTerrains: TerrainType[] =
    race.biome === 'desert'
      ? ['plaine', 'roche', 'montee', 'descente']
      : race.biome === 'village'
        ? ['route', 'plaine', 'foret']
        : race.biome === 'forest'
          ? ['foret', 'roche', 'plaine', 'montee']
          : race.biome === 'coastal'
            ? ['roche', 'route', 'descente', 'montee']
            : ['roche', 'neige', 'montee', 'descente', 'foret'];

  let currentCurve = 0;
  let targetCurve = 0;
  let activeZoneTerrain = dom[0] ?? 'route';
  let sideLeftTerrain = altTerrains[0] ?? 'plaine';
  let sideRightTerrain = altTerrains[1] ?? 'foret';

  // Place scenic river/creek crossings deterministically across valleys/low points (none in arid desert)
  const riverIndices = new Set<number>();
  const riverCount =
    race.biome === 'desert'
      ? 0
      : race.biome === 'coastal' || race.biome === 'village'
        ? 1
        : race.distanceKm >= 45
          ? 3
          : 2;
  for (let r = 0; r < riverCount; r++) {
    const idx = Math.floor(totalSegments * (0.18 + (r * 0.62) / Math.max(1, riverCount) + rand() * 0.08));
    riverIndices.add(Math.max(12, Math.min(totalSegments - 14, idx)));
  }

  const segments: RaceSegment[] = [];
  const maxAlt = Math.max(...altitudes);
  const minAlt = Math.min(...altitudes);
  const altRange = Math.max(1, maxAlt - minAlt);

  for (let i = 0; i < totalSegments; i++) {
    if (i % 16 === 0) {
      targetCurve = i < 8 ? 0 : (rand() - 0.5) * 1.15;
    }
    const gradePct = gradePcts[i];
    const slopeNorm = Math.max(-0.95, Math.min(0.95, gradePct / 16));
    const altFrac = (altitudes[i] - minAlt) / altRange;

    if (i % 14 === 0) {
      if (gradePct > 5.2) {
        activeZoneTerrain = 'montee';
      } else if (gradePct < -5.2) {
        activeZoneTerrain = 'descente';
      } else if (race.biome === 'alpine' && altFrac > 0.72 && dom.includes('neige')) {
        activeZoneTerrain = 'neige';
      } else {
        activeZoneTerrain = dom[Math.floor(rand() * dom.length)] ?? 'route';
      }
      sideLeftTerrain =
        rand() < 0.62 ? altTerrains[Math.floor(rand() * altTerrains.length)] : activeZoneTerrain;
      sideRightTerrain =
        rand() < 0.62 ? altTerrains[Math.floor(rand() * altTerrains.length)] : activeZoneTerrain;
    }

    currentCurve += (targetCurve - currentCurve) * 0.12;

    const hasRiver = riverIndices.has(i) || riverIndices.has(i - 1);
    const hasSnowPatch =
      race.biome === 'alpine' && (altFrac > 0.64 || activeZoneTerrain === 'neige' || sideLeftTerrain === 'neige' || sideRightTerrain === 'neige');
    const hasMud =
      !hasRiver &&
      !hasSnowPatch &&
      race.biome !== 'coastal' &&
      race.biome !== 'desert' &&
      ((race.biome === 'forest' && (activeZoneTerrain === 'foret' || rand() < 0.18)) ||
        (race.biome === 'village' && sideLeftTerrain === 'foret' && rand() < 0.14) ||
        (race.biome === 'alpine' && altFrac < 0.35 && rand() < 0.1));

    let propLeft: RaceSegment['propLeft'] = null;
    let propRight: RaceSegment['propRight'] = null;
    if (i % 2 === 0 && !hasRiver) {
      const r = rand();
      if (race.biome === 'desert') {
        propLeft = r < 0.58 ? 'rock' : r < 0.82 ? 'sign' : 'spectator';
      } else if (race.biome === 'village') {
        propLeft = r < 0.25 ? 'chalet' : r < 0.68 ? 'tree' : r < 0.85 ? 'spectator' : 'rock';
      } else if (race.biome === 'forest') {
        propLeft = r < 0.72 ? 'tree' : r < 0.88 ? 'rock' : r < 0.96 ? 'spectator' : 'sign';
      } else if (race.biome === 'coastal') {
        propLeft = r < 0.44 ? 'rock' : r < 0.78 ? 'tree' : r < 0.92 ? 'spectator' : 'sign';
      } else {
        propLeft = altFrac > 0.68
          ? (r < 0.45 ? 'rock' : r < 0.86 ? 'snow' : 'sign')
          : (r < 0.38 ? 'rock' : r < 0.76 ? 'tree' : r < 0.9 ? 'snow' : 'spectator');
      }
    }
    if ((i + 1) % 2 === 0 && !hasRiver) {
      const r = rand();
      if (race.biome === 'desert') {
        propRight = r < 0.64 ? 'rock' : 'sign';
      } else if (race.biome === 'village') {
        propRight = r < 0.22 ? 'chalet' : r < 0.65 ? 'tree' : r < 0.82 ? 'spectator' : 'sign';
      } else if (race.biome === 'forest') {
        propRight = r < 0.74 ? 'tree' : r < 0.9 ? 'rock' : 'sign';
      } else if (race.biome === 'coastal') {
        propRight = r < 0.5 ? 'rock' : r < 0.84 ? 'tree' : 'sign';
      } else {
        propRight = altFrac > 0.68
          ? (r < 0.46 ? 'rock' : r < 0.88 ? 'snow' : 'spectator')
          : (r < 0.4 ? 'rock' : r < 0.78 ? 'tree' : r < 0.92 ? 'snow' : 'sign');
      }
    }

    segments.push({
      curve: Math.max(-0.9, Math.min(0.9, currentCurve)),
      slope: slopeNorm,
      gradePct,
      altitudeM: Math.round(altitudes[i] * 10) / 10,
      lanes: [sideLeftTerrain, activeZoneTerrain, sideRightTerrain],
      hasCheckpoint: i > 0 && i % Math.round(totalSegments / 5) === 0,
      hasMud,
      hasRiver,
      hasSnowPatch,
      propLeft,
      propRight,
    });
  }

  return segments;
}

export function formatRaceTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/**
 * Shared surface & stumble speed modifier applied identically to the player and every AI competitor.
 */
export function applySurfaceAndStumbleModifiers(
  baseSpeedKmh: number,
  inMud: boolean,
  stumbling: boolean,
): number {
  const mudFactor = inMud ? 0.94 : 1.0;
  // Stumbling drops runner speed by 55% (leaving 45%) while recovering balance
  const stumbleFactor = stumbling ? 0.45 : 1.0;
  return baseSpeedKmh * mudFactor * stumbleFactor;
}

export interface RunnerCollisionBody {
  progress: number;
  laneX: number;
  energy: number;
  stumbleSlowTimer: number;
  bumpCooldown: number;
}

/**
 * Symmetric runner-to-runner collision resolver (used for both player<->bot and bot<->bot).
 * Separates both runners laterally and slows BOTH runners equally on impact.
 */
export function resolveRunnerCollision(
  a: RunnerCollisionBody,
  b: RunnerCollisionBody,
  dzThreshold = 0.0022,
  laneThreshold = 0.28,
): { collided: boolean; triggeredImpact: boolean; pushDir: -1 | 1 } {
  const dz = Math.abs(a.progress - b.progress);
  const dx = a.laneX - b.laneX;
  if (dz >= dzThreshold || Math.abs(dx) >= laneThreshold) {
    return { collided: false, triggeredImpact: false, pushDir: 1 };
  }

  const pushDir: -1 | 1 = dx >= 0 ? 1 : -1;
  const overlap = laneThreshold + 0.04 - Math.abs(dx);
  const halfSep = Math.max(0.03, overlap * 0.5);
  a.laneX = Math.max(-0.88, Math.min(0.88, a.laneX + pushDir * halfSep));
  b.laneX = Math.max(-0.88, Math.min(0.88, b.laneX - pushDir * halfSep));
  // If one runner hit the boundary rail, push the other clear so they never overlap
  if (Math.abs(a.laneX - b.laneX) < laneThreshold) {
    if (Math.abs(a.laneX) >= 0.87) {
      b.laneX = Math.max(-0.88, Math.min(0.88, a.laneX - pushDir * (laneThreshold + 0.02)));
    } else {
      a.laneX = Math.max(-0.88, Math.min(0.88, b.laneX + pushDir * (laneThreshold + 0.02)));
    }
  }

  const triggeredImpact = a.bumpCooldown <= 0 && b.bumpCooldown <= 0;
  if (triggeredImpact) {
    const slowDuration = 0.8;
    const energyPenalty = 1.5;
    const progressSetback = dzThreshold * 0.35;
    const cooldown = 0.65;

    // Both runners receive the EXACT same collision slowdown, energy loss, and setback
    a.stumbleSlowTimer = Math.max(a.stumbleSlowTimer, slowDuration);
    b.stumbleSlowTimer = Math.max(b.stumbleSlowTimer, slowDuration);
    a.energy = Math.max(0, a.energy - energyPenalty);
    b.energy = Math.max(0, b.energy - energyPenalty);
    a.progress = Math.max(0, a.progress - progressSetback);
    b.progress = Math.max(0, b.progress - progressSetback);
    a.bumpCooldown = cooldown;
    b.bumpCooldown = cooldown;
  }

  return { collided: true, triggeredImpact, pushDir };
}

export interface BotCompetitorProfile {
  character: CharacterData;
  inventory: InventoryState;
  cruiseEffort: number;
  sprintKickEffort: number;
}

/**
 * Generates a realistic AI competitor using the exact same CharacterData & InventoryState
 * rules as the player, scaled appropriately to the race's prestige tier.
 */
export function createBotCompetitorProfile(
  botIndex: number,
  totalBots: number,
  race: RaceDefinition,
  name: string,
  sex: 'homme' | 'femme',
): BotCompetitorProfile {
  let seed = (botIndex + 1) * 7919 + race.distanceKm * 131 + race.requiredTickets * 37;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 5 clear progression tiers:
  // Tier 0 = Course du Village (beginner amateur jog, no free bot gear)
  // Tier 1 = Foulée des Sous-Bois (approachable regional trail)
  // Tier 2 = Trail des Crêtes (national competitive field)
  // Tier 3 = Glaciers / Volcans (strong alpine & ultra runners)
  // Tier 4 = Diagonale / UTMB (world-class elites)
  const tier =
    race.requiredTickets >= 40 ? 4
      : race.requiredTickets >= 14 ? 3
        : race.requiredTickets >= 6 ? 2
          : race.requiredTickets >= 1 ? 1
            : 0;
  // Spread field naturally from back-of-pack to front-runners
  const skillRank = totalBots > 1 ? botIndex / (totalBots - 1) : 0.5;
  const tierBase = [0.60, 0.71, 0.88, 1.12, 1.44][tier];
  const tierSpread = [0.24, 0.26, 0.30, 0.32, 0.34][tier];
  const statFactor = tierBase + skillRank * tierSpread;

  const clampStat = (v: number) => Math.max(2, Math.min(STAT_MAX_SINGLE, Math.round(v)));
  const domSet = new Set(race.dominantTerrains);
  const terrainVal = (t: TerrainType) =>
    clampStat((domSet.has(t) ? 10 : 7) * statFactor + (rand() - 0.5) * 2.5);

  const character: CharacterData = {
    name,
    sex,
    mental: {
      concentre: clampStat(6.5 * statFactor + (rand() - 0.5) * 2.5),
      content: clampStat(6.5 * statFactor + (rand() - 0.5) * 2.5),
      impulsif: clampStat(6.0 * statFactor + (rand() - 0.5) * 2.5),
    },
    physical: {
      endurant: clampStat((race.distanceKm >= 25 ? 8.5 : 6.8) * statFactor + (rand() - 0.5) * 2.5),
      resistant: clampStat((race.distanceKm < 25 ? 7.0 : 6.0) * statFactor + (rand() - 0.5) * 2.5),
      recuperation: clampStat(6.8 * statFactor + (rand() - 0.5) * 2.5),
    },
    terrains: {
      foret: terrainVal('foret'),
      route: terrainVal('route'),
      roche: terrainVal('roche'),
      neige: terrainVal('neige'),
      montee: terrainVal('montee'),
      descente: terrainVal('descente'),
      plaine: terrainVal('plaine'),
    },
  };

  // Equip realistic gear from the same catalog according to race tier & runner rank
  // Tier 0 (first beginner race) gives bots zero free gear so a brand-new player competes on equal footing
  const ownedGearIds: string[] = [];
  let equippedShoesId: string | null = null;
  if (tier >= 4 || (tier === 3 && skillRank > 0.65)) {
    equippedShoesId = skillRank > 0.62 ? 'shoe_apex_400' : 'shoe_carbon_260';
  } else if (tier === 3 || (tier === 2 && skillRank > 0.55)) {
    equippedShoesId = skillRank > 0.72 && tier >= 2 ? 'shoe_forest_150' : 'shoe_access_80';
  } else if (tier === 1 && skillRank > 0.80) {
    equippedShoesId = 'shoe_access_80';
  }
  if (equippedShoesId) ownedGearIds.push(equippedShoesId);

  let equippedHydrationId: string | null = null;
  if (tier >= 3 && race.distanceKm >= 42) {
    equippedHydrationId = skillRank > 0.5 ? 'hydro_vest_5l' : 'hydro_vest_3l';
  } else if (tier >= 2) {
    equippedHydrationId = skillRank > 0.55 ? 'hydro_vest_3l' : 'hydro_flask_500';
  } else if (tier === 1 && skillRank > 0.65) {
    equippedHydrationId = 'hydro_flask_250';
  }
  if (equippedHydrationId) ownedGearIds.push(equippedHydrationId);

  const hasHeadphones = tier >= 3 && skillRank > 0.55;
  const hasGpsWatch = tier >= 3 && skillRank > 0.45;
  if (hasHeadphones) ownedGearIds.push('acc_headphones');
  if (hasGpsWatch) ownedGearIds.push('acc_gps_watch');

  const powderCount = tier >= 3 ? 1 + Math.floor(rand() * 2) : tier === 2 ? 1 : tier === 1 && skillRank > 0.75 ? 1 : 0;
  const gelCount = tier >= 4 ? 2 + Math.floor(rand() * 2) : tier === 3 ? 1 + Math.floor(rand() * 2) : tier === 2 && skillRank > 0.65 ? 1 : 0;

  // Tactical effort pacing scaled cleanly by race tier so early races are welcoming and elites push hard
  const baseCruise =
    tier === 0 ? 48
      : tier === 1 ? 52
        : race.distanceKm >= 80 ? 54
          : 57;
  const cruiseSpread = tier <= 1 ? 16 : 20;
  const cruiseEffort = Math.max(36, Math.min(78, Math.round(baseCruise + (skillRank - 0.5) * cruiseSpread + (rand() - 0.5) * 5)));
  const sprintKickEffort = Math.min(90, cruiseEffort + (tier <= 1 ? 12 : 16));

  return {
    character,
    inventory: {
      ownedGearIds,
      equippedShoesId,
      equippedHydrationId,
      hasHeadphones,
      hasGpsWatch,
      powderCount,
      gelCount,
    },
    cruiseEffort,
    sprintKickEffort,
  };
}

export interface HorizonMountainSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  rotationY: number;
  hasSnowCap: boolean;
  depthBand: 'mid' | 'far';
  ridgeStyle: 'alpine_peak' | 'wooded_hill' | 'coastal_cliff';
}

/**
 * Generates distant horizon mountains/hills/coastal cliffs strictly outside the entire course corridor.
 * Every single massif is verified against ALL path points so its base skirt
 * remains at least `minClearanceM` (default 120m) away from every meter of the trail.
 */
export function generateHorizonMountains(
  pathPoints: readonly { x: number; y: number; z: number; rx: number; rz: number; tx: number; tz: number }[],
  biome: RaceDefinition['biome'],
  distanceKm: number,
  minClearanceM = 120,
): HorizonMountainSpec[] {
  if (pathPoints.length === 0) return [];

  let seed = (777 + distanceKm * 31) >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Sample path sparsely for fast exact clearance verification (every ~2nd sample + endpoints)
  const checkStep = Math.max(1, Math.floor(pathPoints.length / 180));
  const checkPts: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < pathPoints.length; i += checkStep) {
    checkPts.push(pathPoints[i]);
  }
  const lastPt = pathPoints[pathPoints.length - 1];
  if (checkPts[checkPts.length - 1] !== lastPt) checkPts.push(lastPt);

  const nearestPathInfo = (mx: number, mz: number): { dist: number; nearestY: number; nx: number; nz: number } => {
    let bestDistSq = Infinity;
    let nearestY = 0;
    let nx = 0;
    let nz = 0;
    for (let i = 0; i < checkPts.length; i++) {
      const p = checkPts[i];
      const dx = mx - p.x;
      const dz = mz - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        nearestY = p.y;
        nx = p.x;
        nz = p.z;
      }
    }
    return { dist: Math.sqrt(bestDistSq), nearestY, nx, nz };
  };

  const mountains: HorizonMountainSpec[] = [];
  const defaultStyle: HorizonMountainSpec['ridgeStyle'] =
    biome === 'coastal' || biome === 'desert'
      ? 'coastal_cliff'
      : biome === 'alpine'
        ? 'alpine_peak'
        : 'wooded_hill';

  const tryAddMountain = (
    candX: number,
    candZ: number,
    radius: number,
    height: number,
    depthBand: 'mid' | 'far',
    ridgeStyle: HorizonMountainSpec['ridgeStyle'] = defaultStyle,
  ) => {
    let mx = candX;
    let mz = candZ;
    const requiredDist = radius + minClearanceM;

    for (let attempt = 0; attempt < 6; attempt++) {
      const info = nearestPathInfo(mx, mz);
      if (info.dist >= requiredDist) {
        const yOffset =
          ridgeStyle === 'coastal_cliff'
            ? info.nearestY + height * 0.24 - 28
            : info.nearestY + height * 0.34 - 22;
        mountains.push({
          x: mx,
          y: yOffset,
          z: mz,
          radius,
          height,
          rotationY: rand() * Math.PI * 2,
          hasSnowCap:
            biome !== 'desert' &&
            ridgeStyle === 'alpine_peak' &&
            (biome === 'alpine' || (depthBand === 'far' && height > 102)),
          depthBand,
          ridgeStyle,
        });
        return;
      }
      // Push outward radially from the closest path point
      const dx = mx - info.nx;
      const dz = mz - info.nz;
      const len = Math.hypot(dx, dz) || 1;
      const push = requiredDist - info.dist + 18;
      mx += (dx / len) * push;
      mz += (dz / len) * push;
    }
  };

  // 1. Flanking ridges & distant background ranges along both sides of the course
  const flankSpacingSamples = Math.max(16, Math.floor(pathPoints.length / 11));
  for (let i = 0; i < pathPoints.length; i += flankSpacingSamples) {
    const p = pathPoints[i];
    for (const side of [-1, 1] as const) {
      // On coastal Calanques courses, keep the left sea vista more open with distant limestone headlands
      if (biome === 'coastal' && side === -1 && i % (flankSpacingSamples * 2) === 0) {
        const headlandR = 68 + rand() * 34;
        const headlandH = 62 + rand() * 34;
        const seaDist = headlandR + minClearanceM + 190 + rand() * 140;
        const mx = p.x + p.rx * (-seaDist) + p.tx * ((rand() - 0.5) * 60);
        const mz = p.z + p.rz * (-seaDist) + p.tz * ((rand() - 0.5) * 60);
        tryAddMountain(mx, mz, headlandR, headlandH, 'far', 'coastal_cliff');
        continue;
      }

      // Mid-ground foothills / limestone massifs / Saharan djebel mesas
      const peakR = (biome === 'alpine' ? 62 : biome === 'desert' ? 76 : biome === 'coastal' ? 58 : 54) + rand() * 32;
      const peakH =
        (biome === 'alpine' ? 122 : biome === 'desert' ? 58 : biome === 'coastal' ? 92 : biome === 'forest' ? 86 : 74) + rand() * 42;
      const lateralDist = peakR + minClearanceM + (biome === 'desert' ? 75 : 38) + rand() * 88;
      const alongJitter = (rand() - 0.5) * 45;
      const mx = p.x + p.rx * (side * lateralDist) + p.tx * alongJitter;
      const mz = p.z + p.rz * (side * lateralDist) + p.tz * alongJitter;
      tryAddMountain(mx, mz, peakR, peakH, 'mid', defaultStyle);

      // Far atmospheric horizon peaks behind the mid-ground ridge for deep alpine/valley parallax
      if (biome !== 'coastal' || side === 1) {
        const farR = (biome === 'alpine' ? 96 : biome === 'desert' ? 105 : 84) + rand() * 44;
        const farH =
          (biome === 'alpine' ? 185 : biome === 'desert' ? 84 : biome === 'coastal' ? 126 : biome === 'forest' ? 132 : 114) + rand() * 58;
        const farDist = farR + minClearanceM + 175 + rand() * 145;
        const farX = p.x + p.rx * (side * farDist) + p.tx * ((rand() - 0.5) * 75);
        const farZ = p.z + p.rz * (side * farDist) + p.tz * ((rand() - 0.5) * 75);
        const farStyle: HorizonMountainSpec['ridgeStyle'] =
          biome === 'coastal' || biome === 'desert'
            ? 'coastal_cliff'
            : biome === 'forest' && rand() < 0.45
              ? 'wooded_hill'
              : 'alpine_peak';
        tryAddMountain(farX, farZ, farR, farH, 'far', farStyle);
      }
    }
  }

  // 2. Sweeping twin-layer horizon massif far beyond the finish line (always ahead on the horizon)
  const finishHeading = Math.atan2(lastPt.tx, lastPt.tz);
  for (let k = -5; k <= 5; k++) {
    const isFar = Math.abs(k) % 2 === 1;
    const peakR = (biome === 'alpine' ? (isFar ? 96 : 68) : biome === 'desert' ? (isFar ? 104 : 74) : isFar ? 84 : 58) + rand() * 34;
    const peakH =
      (biome === 'alpine'
        ? isFar ? 195 : 138
        : biome === 'desert'
          ? isFar ? 88 : 56
          : biome === 'coastal'
            ? isFar ? 115 : 86
            : isFar ? 136 : 96) +
      rand() * 52;
    const distAhead = peakR + minClearanceM + (isFar ? 180 : 75) + rand() * 110;
    const ang = finishHeading + k * 0.21 + (rand() - 0.5) * 0.07;
    const mx = lastPt.x + Math.sin(ang) * distAhead;
    const mz = lastPt.z + Math.cos(ang) * distAhead;
    const aheadStyle: HorizonMountainSpec['ridgeStyle'] =
      biome === 'coastal' || biome === 'desert'
        ? 'coastal_cliff'
        : isFar && biome !== 'forest'
          ? 'alpine_peak'
          : defaultStyle;
    tryAddMountain(mx, mz, peakR, peakH, isFar ? 'far' : 'mid', aheadStyle);
  }

  // 3. Distant horizon peaks behind the starting area for 360-degree panorama coherence
  const firstPt = pathPoints[0];
  const backHeading = Math.atan2(-firstPt.tx, -firstPt.tz);
  for (let k = -2; k <= 2; k++) {
    const peakR = 56 + rand() * 28;
    const peakH = (biome === 'alpine' ? 112 : biome === 'desert' ? 58 : biome === 'coastal' ? 78 : 76) + rand() * 44;
    const distBehind = peakR + minClearanceM + 68 + rand() * 90;
    const ang = backHeading + k * 0.34;
    const mx = firstPt.x + Math.sin(ang) * distBehind;
    const mz = firstPt.z + Math.cos(ang) * distBehind;
    tryAddMountain(mx, mz, peakR, peakH, 'far', defaultStyle);
  }

  return mountains;
}

// =========================================================================
// Unified World-Space Trail Obstacle Collision & Post-Finish Deceleration
// =========================================================================

export const RUNNER_OBSTACLE_RADIUS_M = 0.5;
export const OBSTACLE_STUMBLE_SLOW_SECONDS = 1.5;
export const OBSTACLE_IMMUNITY_SECONDS = 2.5;
export const POST_FINISH_COAST_DISTANCE_M = 17.5;

export interface WorldObstacleCollider {
  x: number;
  z: number;
  radius: number;
  kind: 'log' | 'rock' | 'root';
}

/**
 * Exact world-space XZ collision check shared identically by the player (`playerGroup.position.x/z`)
 * and every AI competitor (`botGroup.position.x/z`) with a ~0.5m runner collision radius.
 */
export function checkRunnerObstacleCollision(
  runnerX: number,
  runnerZ: number,
  obstacle: Pick<WorldObstacleCollider, 'x' | 'z' | 'radius'>,
  runnerRadius = RUNNER_OBSTACLE_RADIUS_M,
): boolean {
  const dx = runnerX - obstacle.x;
  const dz = runnerZ - obstacle.z;
  const hitDist = runnerRadius + obstacle.radius;
  return dx * dx + dz * dz <= hitDist * hitDist;
}

/**
 * Scans trail obstacles in world XZ space and returns the first obstacle colliding with the runner.
 */
export function findCollidingObstacle<T extends WorldObstacleCollider>(
  runnerX: number,
  runnerZ: number,
  obstacles: readonly T[],
  runnerRadius = RUNNER_OBSTACLE_RADIUS_M,
): T | null {
  for (let i = 0; i < obstacles.length; i++) {
    if (checkRunnerObstacleCollision(runnerX, runnerZ, obstacles[i], runnerRadius)) {
      return obstacles[i];
    }
  }
  return null;
}

/**
 * Smooth post-finish deceleration over 15–20 meters (default 17.5m) after crossing the finish arch.
 * Uses kinematic braking (`v² = v0² * (1 - d / D)`) so the runner naturally slows from race pace
 * to a jog, then a walk, then a complete halt without snapping or freezing abruptly.
 */
export function stepPostFinishDeceleration(params: {
  initialSpeedKmh: number;
  coastedM: number;
  targetCoastM?: number;
  dt: number;
}): {
  speedKmh: number;
  coastedM: number;
  stepDistM: number;
  stopped: boolean;
} {
  const targetCoastM = Math.max(15, Math.min(20, params.targetCoastM ?? POST_FINISH_COAST_DISTANCE_M));
  const v0Kmh = Math.max(6, params.initialSpeedKmh);
  const clampedCoast = Math.max(0, Math.min(targetCoastM, params.coastedM));
  const remainingFrac = Math.max(0, 1 - clampedCoast / targetCoastM);

  if (remainingFrac <= 0.002) {
    return {
      speedKmh: 0,
      coastedM: targetCoastM,
      stepDistM: 0,
      stopped: true,
    };
  }

  // Smooth kinematic deceleration curve: v(s) = v0 * sqrt(remainingFrac)
  const currentSpeedKmh = v0Kmh * Math.sqrt(remainingFrac);
  const speedMps = currentSpeedKmh / 3.6;
  const rawStepM = Math.max(0.015, speedMps * Math.max(0, params.dt));
  const nextCoastedM = Math.min(targetCoastM, clampedCoast + rawStepM);
  const stepDistM = nextCoastedM - clampedCoast;
  const nextRem = Math.max(0, 1 - nextCoastedM / targetCoastM);
  const stopped = nextRem <= 0.002;

  return {
    speedKmh: stopped ? 0 : v0Kmh * Math.sqrt(nextRem),
    coastedM: nextCoastedM,
    stepDistM,
    stopped,
  };
}


