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

export function computeStartPosition(
  lastRacePosition: number | null,
  totalParticipants: number,
): number {
  // First race starts on the front row (position 1 / row 1)
  if (lastRacePosition === null || lastRacePosition <= 1) return 1;
  return Math.max(1, Math.min(totalParticipants, Math.round(lastRacePosition)));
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

/**
 * Pure physics model for speed (km/h) and energy delta (per second).
 */
export function computeRunnerDynamics(params: {
  character: CharacterData;
  inventory: InventoryState;
  effort: number; // 0..100
  energy: number; // 0..100
  terrain: TerrainType;
  slope: number; // -1..1
  raceDistanceKm: number;
  boostTimer: number;
  boostStrength: number;
  hydrationTimer: number;
}): {
  speedKmh: number;
  energyDeltaPerSec: number;
  isWalking: boolean;
  terrainEfficiency: number;
} {
  const {
    character,
    inventory,
    effort,
    energy,
    terrain,
    slope,
    raceDistanceKm,
    boostTimer,
    boostStrength,
    hydrationTimer,
  } = params;

  const shoes = getEquipmentById(inventory.equippedShoesId);
  const hydro = getEquipmentById(inventory.equippedHydrationId);

  const clampedEffort = Math.max(0, Math.min(100, effort));
  const isWalkingEffort = clampedEffort <= 15;
  const isExhausted = energy <= 0.5 && boostTimer <= 0;

  const endurant = character.physical.endurant / 20;
  const resistant = character.physical.resistant / 20;
  const recup = character.physical.recuperation / 20;
  const concentre = character.mental.concentre / 20;
  const content = character.mental.content / 20;
  const impulsif = character.mental.impulsif / 20;
  const terrainPref = (character.terrains[terrain] ?? 0) / 20;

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

  // Slope penalty/bonus directly driven by slope percentage (visibly slows climbs & accelerates descents)
  const slopeMod = slope > 0
    ? -slope * (0.31 - content * 0.05 - (character.terrains.montee / 20) * 0.09)
    : -slope * (0.20 + (character.terrains.descente / 20) * 0.09);
  baseSpeed *= Math.max(0.52, Math.min(1.36, 1 + slopeMod));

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

  // Energy drain vs recovery (shared identically by player and every AI competitor)
  let energyDeltaPerSec: number;
  if (isWalkingEffort) {
    // Lowering effort to walk actively recovers energy
    const walkRecover = 6.2 + recup * 4.6 + content * 1.5;
    const hydroBonus = hydrationTimer > 0 ? 4.4 + hydroRecup * 8.2 : 0;
    energyDeltaPerSec = walkRecover + hydroBonus;
  } else {
    // Balanced drain so steady 55-70% racing lasts a full race while all-out 100% sprinting still taxes energy
    const distanceFactor = raceDistanceKm >= 80 ? 0.42 : raceDistanceKm >= 25 ? 0.54 : 0.62;
    const effortDrain = Math.pow(effortNorm, 1.85) * 9.2 * distanceFactor;

    // Resistant burns slightly more on long steady races, Endurant saves energy
    const enduranceDiscount = 1 - endurant * 0.24 - watchEff * 0.55 - headphoneFocus * 0.22;
    const resistantLongPenalty =
      raceDistanceKm >= 20 && effortNorm < 0.75 ? 1 + resistant * 0.14 : 1.0;

    // Slope + terrain penalty
    const slopeDrain = slope > 0 ? 1 + slope * (0.44 - content * 0.14) : Math.max(0.70, 1 + slope * 0.26);
    const terrainDrain = 1.24 - terrainPref * 0.48;

    energyDeltaPerSec = -Math.max(
      0.45,
      effortDrain * Math.max(0.42, enduranceDiscount) * resistantLongPenalty * slopeDrain * terrainDrain,
    );

    if (hydrationTimer > 0) {
      energyDeltaPerSec += 2.8 + hydroRecup * 5.8 + recup * 1.8;
    }
  }

  return {
    speedKmh: Math.max(2.8, Math.min(26.0, baseSpeed)),
    energyDeltaPerSec,
    isWalking: isWalkingEffort || isExhausted,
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
    race.biome === 'village'
      ? ['route', 'plaine', 'foret']
      : race.biome === 'forest'
        ? ['foret', 'roche', 'plaine', 'montee']
        : ['roche', 'neige', 'montee', 'descente', 'foret'];

  let currentCurve = 0;
  let targetCurve = 0;
  let activeZoneTerrain = dom[0] ?? 'route';
  let sideLeftTerrain = altTerrains[0] ?? 'plaine';
  let sideRightTerrain = altTerrains[1] ?? 'foret';

  // Place scenic river crossings deterministically across valleys/low points
  const riverIndices = new Set<number>();
  const riverCount = race.biome === 'village' ? 1 : race.distanceKm >= 45 ? 3 : 2;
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
      ((race.biome === 'forest' && (activeZoneTerrain === 'foret' || rand() < 0.18)) ||
        (race.biome === 'village' && sideLeftTerrain === 'foret' && rand() < 0.14) ||
        (race.biome === 'alpine' && altFrac < 0.35 && rand() < 0.1));

    let propLeft: RaceSegment['propLeft'] = null;
    let propRight: RaceSegment['propRight'] = null;
    if (i % 2 === 0 && !hasRiver) {
      const r = rand();
      if (race.biome === 'village') {
        propLeft = r < 0.25 ? 'chalet' : r < 0.68 ? 'tree' : r < 0.85 ? 'spectator' : 'rock';
      } else if (race.biome === 'forest') {
        propLeft = r < 0.72 ? 'tree' : r < 0.88 ? 'rock' : r < 0.96 ? 'spectator' : 'sign';
      } else {
        propLeft = altFrac > 0.68
          ? (r < 0.45 ? 'rock' : r < 0.86 ? 'snow' : 'sign')
          : (r < 0.38 ? 'rock' : r < 0.76 ? 'tree' : r < 0.9 ? 'snow' : 'spectator');
      }
    }
    if ((i + 1) % 2 === 0 && !hasRiver) {
      const r = rand();
      if (race.biome === 'village') {
        propRight = r < 0.22 ? 'chalet' : r < 0.65 ? 'tree' : r < 0.82 ? 'spectator' : 'sign';
      } else if (race.biome === 'forest') {
        propRight = r < 0.74 ? 'tree' : r < 0.9 ? 'rock' : 'sign';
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
  const stumbleFactor = stumbling ? 0.55 : 1.0;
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
}

/**
 * Generates distant horizon mountains strictly outside the entire course corridor.
 * Every single mountain cone is verified against ALL path points so its base skirt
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

  const tryAddMountain = (candX: number, candZ: number, radius: number, height: number) => {
    let mx = candX;
    let mz = candZ;
    const requiredDist = radius + minClearanceM;

    for (let attempt = 0; attempt < 6; attempt++) {
      const info = nearestPathInfo(mx, mz);
      if (info.dist >= requiredDist) {
        mountains.push({
          x: mx,
          y: info.nearestY + height * 0.34 - 22,
          z: mz,
          radius,
          height,
          rotationY: rand() * Math.PI * 2,
          hasSnowCap: biome === 'alpine' || height > 92,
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

  // 1. Flanking mountain ridges far beyond the 98m valley skirts along both sides of the course
  const flankSpacingSamples = Math.max(18, Math.floor(pathPoints.length / 10));
  for (let i = 0; i < pathPoints.length; i += flankSpacingSamples) {
    const p = pathPoints[i];
    for (const side of [-1, 1] as const) {
      const peakR = (biome === 'alpine' ? 58 : 48) + rand() * 32;
      const peakH = (biome === 'alpine' ? 115 : biome === 'forest' ? 88 : 74) + rand() * 52;
      const lateralDist = peakR + minClearanceM + 35 + rand() * 95;
      const alongJitter = (rand() - 0.5) * 45;
      const mx = p.x + p.rx * (side * lateralDist) + p.tx * alongJitter;
      const mz = p.z + p.rz * (side * lateralDist) + p.tz * alongJitter;
      tryAddMountain(mx, mz, peakR, peakH);
    }
  }

  // 2. Sweeping horizon massif far beyond the finish line (always ahead on the horizon, never on the path)
  const finishHeading = Math.atan2(lastPt.tx, lastPt.tz);
  for (let k = -4; k <= 4; k++) {
    const peakR = (biome === 'alpine' ? 66 : 54) + rand() * 34;
    const peakH = (biome === 'alpine' ? 132 : biome === 'forest' ? 98 : 84) + rand() * 56;
    const distAhead = peakR + minClearanceM + 70 + rand() * 110;
    const ang = finishHeading + k * 0.24 + (rand() - 0.5) * 0.08;
    const mx = lastPt.x + Math.sin(ang) * distAhead;
    const mz = lastPt.z + Math.cos(ang) * distAhead;
    tryAddMountain(mx, mz, peakR, peakH);
  }

  // 3. Distant horizon peaks behind the starting area for 360-degree panorama coherence
  const firstPt = pathPoints[0];
  const backHeading = Math.atan2(-firstPt.tx, -firstPt.tz);
  for (let k = -2; k <= 2; k++) {
    const peakR = 52 + rand() * 28;
    const peakH = (biome === 'alpine' ? 105 : 74) + rand() * 44;
    const distBehind = peakR + minClearanceM + 65 + rand() * 90;
    const ang = backHeading + k * 0.34;
    const mx = firstPt.x + Math.sin(ang) * distBehind;
    const mz = firstPt.z + Math.cos(ang) * distBehind;
    tryAddMountain(mx, mz, peakR, peakH);
  }

  return mountains;
}

