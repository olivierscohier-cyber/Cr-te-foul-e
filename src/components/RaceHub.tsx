import { useEffect, useMemo, useState } from 'react';
import {
  Flag,
  Gift,
  Lock,
  Play,
  ShoppingBag,
  Ticket,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GAME_ASSETS } from '../game/assets';
import { RACES_CATALOG, TERRAIN_META } from '../game/catalog';
import {
  buildRaceCourse,
  canAccessRace,
  canClaimDailyReward,
  computeStartPosition,
  sellTickets,
} from '../game/rules';
import { soundEngine } from '../game/audio';
import { GearShop } from './GearShop';
import { AthleteProfile } from './AthleteProfile';
import { DailyRewardModal } from './DailyRewardModal';
import { RecoveryModal } from './RecoveryModal';
import { ElevationProfile } from './ElevationProfile';
import type { DailyRewardGrant, RaceDefinition, SaveState } from '../game/types';

type HubTab = 'races' | 'shop' | 'profile';
type RaceFilter = 'all' | 'short' | 'medium' | 'ultra';

interface RaceHubProps {
  state: SaveState;
  onUpdateState: (next: SaveState) => void;
  onStartRace: (race: RaceDefinition, usedFreePass: boolean) => void;
  onClaimDaily: (grant: DailyRewardGrant) => void;
  onWatchAdReward: () => void;
  onToggleMute: () => void;
  onResetCharacter: () => void;
}

export function RaceHub({
  state,
  onUpdateState,
  onStartRace,
  onClaimDaily,
  onWatchAdReward,
  onToggleMute,
  onResetCharacter,
}: RaceHubProps) {
  const defaultFeatured =
    RACES_CATALOG.find((r) => {
      const access = canAccessRace(state, r);
      return access.unlocked && !state.bestPositions[r.id];
    }) ?? RACES_CATALOG[0];

  const [tab, setTab] = useState<HubTab>('races');
  const [raceFilter, setRaceFilter] = useState<RaceFilter>('all');
  const [selectedRaceId, setSelectedRaceId] = useState<string>(defaultFeatured.id);
  const [showDaily, setShowDaily] = useState(false);
  const [recoveryRace, setRecoveryRace] = useState<RaceDefinition | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [tab]);

  const rewardReady = canClaimDailyReward(state);

  const selectedRace =
    RACES_CATALOG.find((r) => r.id === selectedRaceId) ?? defaultFeatured;
  const selectedRaceSegments = useMemo(() => buildRaceCourse(selectedRace), [selectedRace]);
  const selectedAccess = canAccessRace(state, selectedRace);
  const selectedBest = state.bestPositions[selectedRace.id];

  const filteredRaces = useMemo(() => {
    if (raceFilter === 'short') return RACES_CATALOG.filter((r) => r.distanceKm <= 35);
    if (raceFilter === 'medium') return RACES_CATALOG.filter((r) => r.distanceKm > 35 && r.distanceKm < 100);
    if (raceFilter === 'ultra') return RACES_CATALOG.filter((r) => r.distanceKm >= 100);
    return RACES_CATALOG;
  }, [raceFilter]);

  const handleLaunchRace = (race: RaceDefinition) => {
    soundEngine.playClick();
    const access = canAccessRace(state, race);
    if (!access.unlocked) return;
    if (!access.canAfford) {
      setRecoveryRace(race);
      return;
    }
    onStartRace(race, access.hasFreePass);
  };

  return (
    <div className="min-h-[100dvh] bg-[#f4f5f6] text-[#11171a] pb-16 md:pb-5 landscape-short:pb-3">
      {/* Compact Single-Row App Bar (includes inline tabs on md+ and landscape-short) */}
      <header className="sticky top-0 z-30 border-b border-[#dfe4e8] bg-white shadow-[0_1px_2px_rgba(17,23,26,0.04)]">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-2 px-3 sm:h-14 sm:px-5 landscape-short:h-11">
          <span className="font-display shrink-0 whitespace-nowrap text-lg font-extrabold tracking-tight text-[#11171a] sm:text-2xl landscape-short:text-lg">
            Crête &amp; Foulée
          </span>

          {/* Inline Navigation Tabs for Desktop & Landscape Phones (replaces bottom bar) */}
          <nav
            aria-label="Navigation principale"
            className="hidden items-center gap-1 rounded-xl bg-[#f1f3f5] p-1 md:flex landscape-short:flex"
          >
            <button
              type="button"
              onClick={() => setTab('races')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition whitespace-nowrap ${
                tab === 'races'
                  ? 'bg-white text-[#d9532f] shadow-sm'
                  : 'text-[#556068] hover:text-[#11171a]'
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              Courses
            </button>
            <button
              type="button"
              onClick={() => setTab('shop')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition whitespace-nowrap ${
                tab === 'shop'
                  ? 'bg-white text-[#d9532f] shadow-sm'
                  : 'text-[#556068] hover:text-[#11171a]'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              Boutique
            </button>
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition whitespace-nowrap ${
                tab === 'profile'
                  ? 'bg-white text-[#d9532f] shadow-sm'
                  : 'text-[#556068] hover:text-[#11171a]'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Athlète
            </button>
            <button
              type="button"
              onClick={() => setShowDaily(true)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition whitespace-nowrap ${
                rewardReady
                  ? 'bg-[#1f5c43]/12 text-[#1f5c43] hover:bg-[#1f5c43]/20'
                  : 'text-[#556068] hover:text-[#11171a]'
              }`}
            >
              <Gift className="h-3.5 w-3.5" />
              Cadeau
            </button>
          </nav>

          <div className="flex shrink-0 items-center gap-2 text-xs sm:gap-2.5 sm:text-sm">
            <span className="font-mono-num whitespace-nowrap font-bold text-[#1f5c43]">
              {state.money} €
            </span>
            <span className="hidden text-[#cfd6db] sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-num inline-flex items-center gap-0.5 whitespace-nowrap font-bold text-[#d9532f]">
              <Ticket className="h-3.5 w-3.5" />
              {state.tickets}
            </span>
            <button
              type="button"
              aria-label={state.muted ? 'Activer le son' : 'Couper le son'}
              onClick={onToggleMute}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#2b353c] transition hover:bg-[#f4f5f6] sm:h-9 sm:w-9"
            >
              {state.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 pt-2.5 sm:px-5 sm:pt-4 landscape-short:pt-2">
        {tab === 'races' && (
          <div className="space-y-2.5 landscape-short:space-y-0">
            {/* Slim 1-line Daily Reward Strip (portrait & desktop; on landscape-short header Cadeau tab highlights it) */}
            {rewardReady && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1f5c43]/25 bg-white px-3 py-1.5 landscape-short:hidden">
                <div className="flex min-w-0 items-center gap-2 text-xs">
                  <Gift className="h-4 w-4 shrink-0 text-[#d9532f]" />
                  <span className="truncate font-semibold text-[#11171a]">
                    Cadeau quotidien prêt · Série {state.dailyReward.streak} j
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDaily(true)}
                  className="shrink-0 rounded-lg bg-[#11171a] px-3 py-1 text-xs font-bold text-white transition hover:bg-[#2b353c] whitespace-nowrap"
                >
                  Ouvrir
                </button>
              </div>
            )}

            {/* Master-Detail Layout: Stacked compactly in portrait/desktop, Exact-viewport split in landscape-short */}
            <div className="space-y-2.5 landscape-short:grid landscape-short:h-[calc(100dvh-60px)] landscape-short:grid-cols-12 landscape-short:items-stretch landscape-short:gap-3 landscape-short:space-y-0">
              {/* Active Race Hero Preview */}
              <section className="relative flex min-h-[146px] flex-col justify-end overflow-hidden rounded-2xl bg-[#182026] p-3.5 text-white sm:min-h-[192px] sm:p-5 landscape-short:col-span-5 landscape-short:h-full landscape-short:min-h-0 landscape-short:p-3.5">
                <img
                  src={GAME_ASSETS[selectedRace.imageKey]}
                  alt={selectedRace.name}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#11171a]/95 via-[#11171a]/65 to-[#11171a]/30"
                />
                <div className="relative z-10 flex flex-col justify-between gap-2 sm:flex-row sm:items-end landscape-short:flex-col landscape-short:items-stretch">
                  <div className="min-w-0 max-w-xl">
                    <p className="text-[11px] font-medium text-white/80">
                      {selectedRace.region} · {selectedRace.distanceKm} km · D+ {selectedRace.elevationGainM} m · D- {selectedRace.elevationLossM} m
                    </p>
                    <h1 className="font-display mt-0.5 text-3xl font-extrabold leading-none tracking-tight sm:text-4xl landscape-short:text-2xl">
                      {selectedRace.name}
                    </h1>
                    <p className="mt-1 line-clamp-1 text-xs text-white/80 hidden sm:block landscape-short:block">
                      {selectedRace.description}
                    </p>
                    <div className="mt-1.5 max-w-[230px]">
                      <ElevationProfile
                        segments={selectedRaceSegments}
                        variant="hero"
                        height={20}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-white/75">
                      {selectedRace.dominantTerrains.slice(0, 3).map((t) => TERRAIN_META[t].label).join(' · ')}
                      {' · '}
                      Départ {computeStartPosition(state.lastRacePosition, selectedRace.botCount + 1)}e
                      {selectedBest ? ` · Record ${selectedBest}e` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-start="true"
                    disabled={!selectedAccess.unlocked}
                    onClick={() => handleLaunchRace(selectedRace)}
                    className={`inline-flex min-h-[42px] landscape-short:min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold shadow-lg transition whitespace-nowrap ${
                      !selectedAccess.unlocked
                        ? 'bg-white/15 text-white/60 cursor-not-allowed'
                        : selectedAccess.canAfford
                          ? 'bg-[#d9532f] text-white hover:bg-[#b8401f]'
                          : 'bg-amber-500 text-[#11171a] hover:bg-amber-400'
                    }`}
                  >
                    {!selectedAccess.unlocked ? (
                      <>
                        <Lock className="h-4 w-4" />
                        Verrouillé ({selectedRace.requiredTickets} tkt)
                      </>
                    ) : !selectedAccess.canAfford ? (
                      <>Financer ({selectedRace.entryFee} €)</>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        Courir{' '}
                        {selectedAccess.hasFreePass || selectedRace.entryFee === 0
                          ? '(Gratuit)'
                          : `(${selectedRace.entryFee} €)`}
                      </>
                    )}
                  </button>
                </div>
              </section>

              {/* Compact Race Calendar Grid with segmented distance filter */}
              <section className="flex min-h-0 flex-col landscape-short:col-span-7 landscape-short:h-full">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                  <div className="flex items-baseline gap-2">
                    <h2 className="font-display text-lg font-extrabold tracking-tight text-[#11171a] sm:text-2xl landscape-short:text-base">
                      Calendrier ({filteredRaces.length})
                    </h2>
                    <span className="hidden text-[11px] text-[#556068] sm:inline">
                      Top 10 = prime € + tickets
                    </span>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Filtrer par distance"
                    className="inline-flex rounded-lg border border-[#dfe4e8] bg-white p-0.5"
                  >
                    {(
                      [
                        { id: 'all', label: 'Toutes' },
                        { id: 'short', label: '≤ 35 km' },
                        { id: 'medium', label: '40-90' },
                        { id: 'ultra', label: '100+' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        role="tab"
                        aria-selected={raceFilter === f.id}
                        onClick={() => {
                          soundEngine.playClick();
                          setRaceFilter(f.id);
                        }}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition whitespace-nowrap ${
                          raceFilter === f.id
                            ? 'bg-[#11171a] text-white'
                            : 'text-[#556068] hover:text-[#11171a]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 sm:gap-2.5 md:grid-cols-3 lg:grid-cols-4 landscape-short:grid-cols-3 landscape-short:gap-1.5 landscape-short:overflow-y-auto landscape-short:pr-0.5">
                  {filteredRaces.map((race) => {
                    const access = canAccessRace(state, race);
                    const best = state.bestPositions[race.id];
                    const isSelected = race.id === selectedRace.id;

                    return (
                      <button
                        key={race.id}
                        type="button"
                        onClick={() => {
                          soundEngine.playClick();
                          setSelectedRaceId(race.id);
                        }}
                        className={`group flex flex-col overflow-hidden rounded-xl border bg-white text-left transition ${
                          isSelected
                            ? 'border-[#d9532f] ring-2 ring-[#d9532f]/25'
                            : access.unlocked
                              ? 'border-[#dfe4e8] hover:border-[#b0bcc4]'
                              : 'border-[#e5e8eb] opacity-85'
                        }`}
                      >
                        <div className="relative h-12 w-full overflow-hidden bg-[#182026] sm:h-18 landscape-short:h-10">
                          <img
                            src={GAME_ASSETS[race.imageKey]}
                            alt={race.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                          <div
                            aria-hidden="true"
                            className="absolute inset-0 bg-gradient-to-t from-black/82 via-black/25 to-transparent"
                          />
                          <div className="absolute inset-x-2 bottom-1 flex items-end justify-between gap-1 text-white">
                            <span className="font-display truncate text-sm font-bold leading-none sm:text-base landscape-short:text-xs">
                              {race.name}
                            </span>
                            {!access.unlocked && <Lock className="h-3 w-3 shrink-0 text-white/90" />}
                          </div>
                        </div>

                        <div className="flex flex-1 flex-col justify-between gap-0.5 px-2 py-1.5 sm:p-2 landscape-short:px-1.5 landscape-short:py-1">
                          <p className="font-mono-num truncate text-[10px] sm:text-[11px] font-semibold text-[#2b353c]">
                            {race.distanceKm} km · D+{race.elevationGainM}m
                          </p>
                          <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                            <span className="truncate font-bold">
                              {!access.unlocked ? (
                                <span className="text-[#d9532f]">{race.requiredTickets} tkt</span>
                              ) : access.hasFreePass ? (
                                <span className="text-[#2b6787]">Pass 1×</span>
                              ) : race.entryFee === 0 ? (
                                <span className="text-[#1f5c43]">Gratuit</span>
                              ) : (
                                <span className="font-mono-num text-[#11171a]">{race.entryFee} €</span>
                              )}
                            </span>
                            <span className="font-mono-num text-[#5e6a72]">
                              {best ? `${best}e` : `${race.botCount + 1} c.`}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === 'shop' && <GearShop state={state} onUpdateState={onUpdateState} />}

        {tab === 'profile' && (
          <AthleteProfile
            state={state}
            onUpdateState={onUpdateState}
            onResetCharacter={onResetCharacter}
          />
        )}
      </main>

      {/* Mobile Portrait Bottom Tab Navigation ONLY (hidden on md+ and landscape-short) */}
      <nav
        aria-label="Navigation mobile"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#dfe4e8] bg-white pb-safe shadow-[0_-1px_3px_rgba(17,23,26,0.05)] md:hidden landscape-short:hidden"
      >
        <div className="mx-auto grid h-14 max-w-md grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => setTab('races')}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              tab === 'races' ? 'text-[#d9532f]' : 'text-[#5e6a72]'
            }`}
          >
            <Flag className="h-4 w-4" />
            Courses
          </button>
          <button
            type="button"
            onClick={() => setTab('shop')}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              tab === 'shop' ? 'text-[#d9532f]' : 'text-[#5e6a72]'
            }`}
          >
            <ShoppingBag className="h-4 w-4" />
            Boutique
          </button>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              tab === 'profile' ? 'text-[#d9532f]' : 'text-[#5e6a72]'
            }`}
          >
            <User className="h-4 w-4" />
            Athlète
          </button>
          <button
            type="button"
            onClick={() => setShowDaily(true)}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              rewardReady ? 'text-[#1f5c43]' : 'text-[#5e6a72]'
            }`}
          >
            <Gift className="h-4 w-4" />
            Cadeau
          </button>
        </div>
      </nav>

      {showDaily && (
        <DailyRewardModal
          state={state}
          onClaim={(grant) => onClaimDaily(grant)}
          onClose={() => setShowDaily(false)}
        />
      )}

      {recoveryRace && (
        <RecoveryModal
          state={state}
          targetRace={recoveryRace}
          onWatchAdReward={() => {
            onWatchAdReward();
            setRecoveryRace(null);
          }}
          onRunFirstRace={() => {
            setRecoveryRace(null);
            onStartRace(RACES_CATALOG[0], false);
          }}
          onOpenShop={() => {
            setRecoveryRace(null);
            setTab('shop');
          }}
          onSellTicket={() => {
            const res = sellTickets(state, 1);
            if (res.ok) {
              soundEngine.playClick();
              onUpdateState(res.state);
            }
          }}
          onClose={() => setRecoveryRace(null)}
        />
      )}
    </div>
  );
}
