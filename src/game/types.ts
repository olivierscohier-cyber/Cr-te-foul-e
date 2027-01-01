export type Sex = 'homme' | 'femme' | 'autre';

export type MentalStatKey = 'concentre' | 'content' | 'impulsif';
export type PhysicalStatKey = 'endurant' | 'resistant' | 'recuperation';
export type TerrainType =
  | 'foret'
  | 'route'
  | 'roche'
  | 'neige'
  | 'montee'
  | 'descente'
  | 'plaine';

export type MentalStats = Record<MentalStatKey, number>;
export type PhysicalStats = Record<PhysicalStatKey, number>;
export type TerrainStats = Record<TerrainType, number>;

export type EquipmentCategory = 'chaussures' | 'hydratation' | 'alimentation' | 'accessoire';

export interface EquipmentItem {
  id: string;
  name: string;
  category: EquipmentCategory;
  price: number;
  description: string;
  effectLabel: string;
  /** Shoes: speed/efficiency factor (0..1 scale) */
  shoeBonus?: number;
  /** Hydration: charges per race & recovery multiplier */
  hydrationCharges?: number;
  hydrationRecovery?: number;
  /** Nutrition: energy restore & speed boost duration */
  energyRestore?: number;
  boostStrength?: number;
  boostDuration?: number;
  /** Accessory bonuses */
  concentrationBonus?: number;
  efficiencyBonus?: number;
}

export type RaceBiome = 'village' | 'forest' | 'alpine' | 'coastal' | 'desert';

export type RaceImageKey =
  | 'villageRoad'
  | 'forestTrail'
  | 'snowGlacier'
  | 'heroAlpine'
  | 'calanquesCoast'
  | 'alpineRidges'
  | 'basqueCausses'
  | 'volcanicReunion'
  | 'sierraCanyon'
  | 'kilometreVertical'
  | 'hardrockSanJuan'
  | 'barkleyForest'
  | 'saharaSables'
  | 'torAosta'
  | 'transpyreneeGr10';

export interface RaceDefinition {
  id: string;
  name: string;
  region: string;
  distanceKm: number;
  elevationGainM: number;
  elevationLossM: number;
  baseAltitudeM: number;
  durationSeconds: number;
  entryFee: number;
  requiredTickets: number;
  botCount: number;
  prizeMoneyTop1: number;
  prizeTicketsTop1: number;
  biome: RaceBiome;
  dominantTerrains: TerrainType[];
  description: string;
  imageKey: RaceImageKey;
  prestigeLabel: string;
}

export interface CharacterData {
  name: string;
  sex: Sex;
  mental: MentalStats;
  physical: PhysicalStats;
  terrains: TerrainStats;
}

export interface InventoryState {
  ownedGearIds: string[];
  equippedShoesId: string | null;
  equippedHydrationId: string | null;
  hasHeadphones: boolean;
  hasGpsWatch: boolean;
  powderCount: number;
  gelCount: number;
}

export interface RaceRecord {
  raceId: string;
  raceName: string;
  position: number;
  totalParticipants: number;
  timeSeconds: number;
  earnedMoney: number;
  earnedTickets: number;
  dateIso: string;
}

export type DailyRewardKind = 'gel_box' | 'jogging_bag' | 'mountain_pass';

export interface DailyRewardState {
  lastClaimDate: string | null; // YYYY-MM-DD
  streak: number;
}

export interface DailyRewardGrant {
  kind: DailyRewardKind;
  title: string;
  subtitle: string;
  streak: number;
  money?: number;
  tickets?: number;
  itemId?: string;
  powderBonus?: number;
  gelBonus?: number;
  freeRaceId?: string;
}

export interface SaveState {
  version: number;
  character: CharacterData | null;
  money: number;
  tickets: number;
  inventory: InventoryState;
  lastRacePosition: number | null;
  bestPositions: Record<string, number>;
  history: RaceRecord[];
  freeRacePasses: string[]; // raceIds playable for free once
  dailyReward: DailyRewardState;
  muted: boolean;
  adsWatched: number;
}

export interface RaceSegment {
  curve: number; // -1.2 to +1.2
  slope: number; // -1 (descent) to +1 (steep climb)
  gradePct: number; // actual grade in % (e.g. -14 to +18)
  altitudeM: number; // cumulative elevation at this segment
  lanes: [TerrainType, TerrainType, TerrainType];
  hasCheckpoint?: boolean;
  hasMud?: boolean;
  hasRiver?: boolean;
  hasSnowPatch?: boolean;
  propLeft?: 'tree' | 'rock' | 'chalet' | 'snow' | 'spectator' | 'sign' | null;
  propRight?: 'tree' | 'rock' | 'chalet' | 'snow' | 'spectator' | 'sign' | null;
}

export type WeatherMood = 'misty_morning' | 'forest_sun' | 'trail_rain';
export type WeatherMode = 'auto' | WeatherMood;
export type RacePhase = 'countdown' | 'running' | 'finished';
export type CountdownDisplayValue = 5 | 4 | 3 | 2 | 1 | 'GO' | null;
export type EffortZone = 'recovery' | 'endurance' | 'red';

export interface LiveRaceHud {
  elapsedSeconds: number;
  durationSeconds: number;
  distanceKm: number;
  totalDistanceKm: number;
  progress: number; // 0..1
  position: number;
  totalParticipants: number;
  energy: number; // 0..100
  effort: number; // 0..100
  effortLoad: number; // flat-equivalent effort intensity (GAP km/h)
  energyDeltaPerSec: number; // live physiological stamina rate (%/s)
  effortZone: EffortZone; // 'recovery' | 'endurance' | 'red'
  speedKmh: number;
  currentTerrain: TerrainType;
  laneTerrains: [TerrainType, TerrainType, TerrainType];
  currentLane: 0 | 1 | 2;
  laneX: number; // -0.88..+0.88 lateral position on trail
  steerCursor: number; // -1..+1 smoothed steering axis synced with horizontal pill (returns smoothly to 0 on release)
  slope: number;
  gradePct: number;
  altitudeM: number;
  climbedGainM: number;
  totalGainM: number;
  inMud: boolean;
  overRiver: boolean;
  isWalking: boolean;
  animState?: 'idle' | 'walk' | 'jog' | 'stumble' | 'victory';
  boostTimer: number;
  activeBoostKind: 'powder' | 'gel' | null;
  hydrationTimer: number;
  hydrationChargesLeft: number;
  hydrationMaxCharges: number;
  powderLeft: number;
  gelLeft: number;
  bumpedFlash: number;
  weatherMood: WeatherMood;
  weatherLabel: string;
  rainIntensity: number; // 0..1
  slippedFlash: number; // >0 briefly after a wet-ground slip
  descentRisk: number; // 0..1 downhill fall/stumble risk index (only >0 on steep descents <-10%)
  isBraking: boolean; // true when actively braking in a steep descent
  isPowerHiking: boolean; // true when auto-switching to power-hiking walk in a steep climb
  racePhase: RacePhase;
  countdownSecondsLeft: number; // 5..0 during countdown, 0 when running
  countdownDisplay: CountdownDisplayValue; // 5,4,3,2,1,'GO',null
  goBannerOpacity: number; // 1..0 fade-out after GO!
  startGridRank: number; // 1-based assigned SAS corral starting slot
}

export interface FinishedRaceOutcome {
  raceId: string;
  position: number;
  totalParticipants: number;
  timeSeconds: number;
  earnedMoney: number;
  earnedTickets: number;
  usedFreePass: boolean;
  powderUsed: number;
  gelUsed: number;
  didTopTen: boolean;
}
