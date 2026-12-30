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
  const isWalking = clampedEffort <= 15;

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

  // Base speed curve (walk ~5.5 km/h up to sprint ~20 km/h)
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

  // Slope penalty/bonus (softened by positivity & terrain)
  const slopeMod = slope > 0
    ? -slope * (0.24 - content * 0.06 - (character.terrains.montee / 20) * 0.08)
    : -slope * (0.14 + (character.terrains.descente / 20) * 0.08);
  baseSpeed *= Math.max(0.58, 1 + slopeMod);

  // Fatigue effect when energy is critically low
  if (energy < 18) {
    baseSpeed *= 0.62 + (energy / 18) * 0.38;
  }

  // Active gel / powder boost
  if (boostTimer > 0) {
    baseSpeed *= 1 + boostStrength;
  }

  // Energy drain vs recovery
  let energyDeltaPerSec: number;
  if (isWalking) {
    // Walking actively recovers energy
    const walkRecover = 5.2 + recup * 4.4 + content * 1.4;
    const hydroBonus = hydrationTimer > 0 ? 4.2 + hydroRecup * 8.0 : 0;
    energyDeltaPerSec = walkRecover + hydroBonus;
  } else {
    // Normalized drain proportional to race pace (balanced so 30s-180s feels tactical)
    const distanceFactor = raceDistanceKm >= 80 ? 0.56 : raceDistanceKm >= 25 ? 0.76 : 1.05;
    const effortDrain = Math.pow(effortNorm, 1.55) * 9.6 * distanceFactor;

    // Resistant burns slightly more on long steady races, Endurant saves energy
    const enduranceDiscount = 1 - endurant * 0.24 - watchEff * 0.55 - headphoneFocus * 0.22;
    const resistantLongPenalty =
      raceDistanceKm >= 20 && effortNorm < 0.75 ? 1 + resistant * 0.16 : 1.0;

    // Slope + terrain penalty
    const slopeDrain = slope > 0 ? 1 + slope * (0.52 - content * 0.15) : Math.max(0.68, 1 + slope * 0.28);
    const terrainDrain = 1.28 - terrainPref * 0.52;

    energyDeltaPerSec = -Math.max(
      0.7,
      effortDrain * Math.max(0.42, enduranceDiscount) * resistantLongPenalty * slopeDrain * terrainDrain,
    );

    if (hydrationTimer > 0) {
      energyDeltaPerSec += 2.6 + hydroRecup * 5.8 + recup * 1.8;
    }
  }

  return {
    speedKmh: Math.max(4.0, Math.min(26.0, baseSpeed)),
    energyDeltaPerSec,
    isWalking,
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

/** Deterministic course segment generator whose cumulative D+ and D- exactly match race metadata */
export function buildRaceCourse(race: RaceDefinition): RaceSegment[] {
  const totalSegments = Math.max(120, Math.round(race.durationSeconds * 4));
  let hash = 0;
  for (let i = 0; i < race.id.length; i++) {
    hash = (hash * 31 + race.id.charCodeAt(i)) >>> 0;
  }
  const rand = () => {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    return hash / 4294967296;
  };

  // 1. Build a smooth, scenic multi-col elevation wave matching the race character
  const colsCount =
    race.distanceKm >= 120 ? 5
      : race.distanceKm >= 40 ? 4
        : race.distanceKm >= 18 ? 3
          : 2;

  const rawDeltas = new Array<number>(totalSegments).fill(0);
  const peakPhases = Array.from({ length: colsCount }, (_, k) =>
    0.12 + (k + 0.35 + (rand() - 0.5) * 0.25) * (0.78 / colsCount),
  );
  const peakAmps = Array.from({ length: colsCount }, (_, k) =>
    0.6 + (k === Math.floor(colsCount / 2) ? 0.45 : rand() * 0.5),
  );
  const peakWidths = Array.from({ length: colsCount }, () => 0.055 + rand() * 0.045);

  const rawAlt = new Array<number>(totalSegments).fill(0);
  for (let i = 0; i < totalSegments; i++) {
    const t = i / Math.max(1, totalSegments - 1);
    let h = 0;
    for (let k = 0; k < colsCount; k++) {
      const dist = (t - peakPhases[k]) / peakWidths[k];
      h += peakAmps[k] * Math.exp(-dist * dist * 1.6);
    }
    // Gentle rolling trail undulation
    h += Math.sin(t * Math.PI * (colsCount * 3.2)) * 0.1 + Math.sin(t * Math.PI * 11) * 0.04;
    rawAlt[i] = h;
  }

  // Smooth raw deltas and ensure both climbs & descents exist
  let rawGain = 0;
  let rawLoss = 0;
  for (let i = 1; i < totalSegments; i++) {
    const d = rawAlt[i] - rawAlt[i - 1];
    rawDeltas[i] = d;
    if (d > 0) rawGain += d;
    else rawLoss += -d;
  }
  const gainScale = rawGain > 0 ? race.elevationGainM / rawGain : 0;
  const lossScale = rawLoss > 0 ? race.elevationLossM / rawLoss : 0;

  const altitudes = new Array<number>(totalSegments).fill(race.baseAltitudeM);
  const gradePcts = new Array<number>(totalSegments).fill(0);
  const segDistM = Math.max(1, (race.distanceKm * 1000) / Math.max(1, totalSegments - 1));

  for (let i = 1; i < totalSegments; i++) {
    const scaledDelta = rawDeltas[i] >= 0 ? rawDeltas[i] * gainScale : rawDeltas[i] * lossScale;
    altitudes[i] = altitudes[i - 1] + scaledDelta;
    // Grade % (clamped realistically for trail running while visually dramatic)
    const rawPct = (scaledDelta / segDistM) * 100;
    gradePcts[i] = Math.max(-22, Math.min(24, Math.round(rawPct * 10) / 10));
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
