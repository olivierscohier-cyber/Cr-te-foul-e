import { createInitialSaveState } from './rules';
import type { SaveState } from './types';

const STORAGE_KEY = 'crete_et_foulee_save_v1';

export function loadSaveState(): SaveState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialSaveState();
    const parsed = JSON.parse(raw) as Partial<SaveState>;
    const base = createInitialSaveState();
    return {
      ...base,
      ...parsed,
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
    return createInitialSaveState();
  }
}

export function persistSaveState(state: SaveState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota or private mode fallback: keep running in memory
  }
}

export function clearSaveState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
