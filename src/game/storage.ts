import { createInitialSaveState } from './rules';
import type { SaveState } from './types';

const STORAGE_KEY = 'crete_et_foulee_save_v1';
export const LAST_RACE_RANK_KEY = 'lastRaceRank';

export function loadLastRaceRank(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_RACE_RANK_KEY);
    if (raw === null || raw.trim() === '') return null;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLastRaceRank(rank: number | null): void {
  try {
    if (rank === null || !Number.isFinite(rank) || rank < 1) {
      window.localStorage.removeItem(LAST_RACE_RANK_KEY);
    } else {
      window.localStorage.setItem(LAST_RACE_RANK_KEY, String(Math.round(rank)));
    }
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

export function loadSaveState(): SaveState {
  const storedRank = loadLastRaceRank();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = createInitialSaveState();
      return storedRank !== null ? { ...fresh, lastRacePosition: storedRank } : fresh;
    }
    const parsed = JSON.parse(raw) as Partial<SaveState>;
    const base = createInitialSaveState();
    const resolvedLastRank =
      storedRank !== null
        ? storedRank
        : typeof parsed.lastRacePosition === 'number' &&
            Number.isFinite(parsed.lastRacePosition) &&
            parsed.lastRacePosition >= 1
          ? Math.round(parsed.lastRacePosition)
          : null;
    return {
      ...base,
      ...parsed,
      lastRacePosition: resolvedLastRank,
      inventory: {
        ...base.inventory,
        ...(parsed.inventory ?? {}),
        ownedGearIds: Array.isArray(parsed.inventory?.ownedGearIds)
          ? parsed.inventory.ownedGearIds
          : [],
      },
      dailyReward: {
        ...base.dailyReward,
        ...(parsed.dailyReward ?? {}),
      },
      bestPositions: parsed.bestPositions ?? {},
      history: Array.isArray(parsed.history) ? parsed.history : [],
      freeRacePasses: Array.isArray(parsed.freeRacePasses) ? parsed.freeRacePasses : [],
    };
  } catch {
    const fresh = createInitialSaveState();
    return storedRank !== null ? { ...fresh, lastRacePosition: storedRank } : fresh;
  }
}

export function persistSaveState(state: SaveState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota or private mode fallback: keep running in memory
  }
  saveLastRaceRank(state.lastRacePosition);
}

export function clearSaveState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(LAST_RACE_RANK_KEY);
  } catch {
    // ignore
  }
}
