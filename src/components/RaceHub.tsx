import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronRight,
  Flag,
  Gift,
  Lock,
  Mountain,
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

function AlpineCrestMark({ className = 'h-7 w-14' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 46"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M8 40L36 10L51 26L68 6L96 36L112 40"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M27 20L36 10L44 19L39 21L35 17L30 22Z"
        fill="currentColor"
        opacity="0.92"
      />
      <path
        d="M58 18L68 6L79 18L73 21L68 15L63 21Z"
        fill="currentColor"
      />
    </svg>
  );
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

  const renderStatusCluster = () => (
    <div className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/15 bg-[#10161e]/82 px-3 py-1.5 text-xs text-white shadow-[0_4px_16px_rgba(0,0,0,0.35)] sm:gap-2.5 sm:text-sm">
      <span className="font-mono-num inline-flex items-center gap-1 whitespace-nowrap font-bold text-[#9be07a]">
        <Mountain className="h-3.5 w-3.5 text-[#7cc95c]" />
        {state.money} €
      </span>
      <span className="h-3.5 w-px bg-white/15" aria-hidden="true" />
      <span className="font-mono-num inline-flex items-center gap-1 whitespace-nowrap font-bold text-[#ff9a3c]">
        <Ticket className="h-3.5 w-3.5 text-[#ff8a24]" />
        {state.tickets}
      </span>
      <span className="h-3.5 w-px bg-white/15" aria-hidden="true" />
      <button
        type="button"
        aria-label={state.muted ? 'Activer le son' : 'Couper le son'}
        onClick={onToggleMute}
        className="flex h-6 w-6 items-center justify-center rounded-full text-white/90 transition hover:bg-white/15 hover:text-white"
      >
        {state.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
      </button>
    </div>
  );

  const renderDesktopNav = () => (
    <nav
      aria-label="Navigation principale"
      className="hidden items-center gap-1 rounded-full border border-white/12 bg-[#10161e]/80 p-1 shadow-[0_4px_16px_rgba(0,0,0,0.3)] md:flex landscape-short:flex"
    >
      <button
        type="button"
        onClick={() => setTab('races')}
        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition whitespace-nowrap ${
          tab === 'races'
            ? 'bg-[#ff6b00] text-white shadow-sm'
            : 'text-white/75 hover:bg-white/10 hover:text-white'
        }`}
      >
        <Flag className="h-3.5 w-3.5" />
        Courses
      </button>
      <button
        type="button"
        onClick={() => setTab('shop')}
        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition whitespace-nowrap ${
          tab === 'shop'
            ? 'bg-[#ff6b00] text-white shadow-sm'
            : 'text-white/75 hover:bg-white/10 hover:text-white'
        }`}
      >
        <ShoppingBag className="h-3.5 w-3.5" />
        Boutique
      </button>
      <button
        type="button"
        onClick={() => setTab('profile')}
        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition whitespace-nowrap ${
          tab === 'profile'
            ? 'bg-[#ff6b00] text-white shadow-sm'
            : 'text-white/75 hover:bg-white/10 hover:text-white'
        }`}
      >
        <User className="h-3.5 w-3.5" />
        Athlète
      </button>
      <button
        type="button"
        onClick={() => setShowDaily(true)}
        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition whitespace-nowrap ${
          rewardReady
            ? 'bg-[#2b8a5b] text-white hover:bg-[#23754c]'
            : 'text-white/75 hover:bg-white/10 hover:text-white'
        }`}
      >
        <Gift className="h-3.5 w-3.5" />
        Cadeau
      </button>
    </nav>
  );

  const renderPrimaryCtaButton = (fullWidthMobile = false) => (
    <button
      type="button"
      data-start="true"
      disabled={!selectedAccess.unlocked}
      onClick={() => handleLaunchRace(selectedRace)}
      className={`group relative inline-flex min-h-[48px] landscape-short:min-h-[42px] shrink-0 items-center justify-center gap-2.5 rounded-2xl px-7 text-base font-extrabold tracking-tight transition active:scale-[0.98] whitespace-nowrap ${
        fullWidthMobile ? 'w-full sm:w-auto' : ''
      } ${
        !selectedAccess.unlocked
          ? 'border border-white/15 bg-white/12 text-white/60 cursor-not-allowed'
          : selectedAccess.canAfford
            ? 'bg-gradient-to-r from-[#ff5e00] via-[#ff6b00] to-[#ff7d14] text-white shadow-[0_10px_28px_rgba(255,107,0,0.45)] ring-1 ring-white/25 hover:brightness-105'
            : 'bg-gradient-to-r from-amber-500 to-amber-400 text-[#11171a] shadow-[0_8px_22px_rgba(245,158,11,0.35)] hover:brightness-105'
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
          <Play className="h-4 w-4 fill-current transition-transform group-hover:translate-x-0.5" />
          Courir{' '}
          {selectedAccess.hasFreePass || selectedRace.entryFee === 0
            ? '(Gratuit)'
            : `(${selectedRace.entryFee} €)`}
        </>
      )}
    </button>
  );

  return (
    <div className="min-h-[100dvh] bg-[#11161d] text-white pb-16 md:pb-6 landscape-short:pb-2">
      {/* Compact Dark Alpine App Bar for Shop / Profile tabs (and Landscape-Short header) */}
      {(tab !== 'races') && (
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#10151c]/95 shadow-[0_2px_10px_rgba(0,0,0,0.35)]">
          <div className="mx-auto flex h-13 max-w-6xl items-center justify-between gap-2 px-3 sm:h-14 sm:px-5 landscape-short:h-11">
            <button
              type="button"
              onClick={() => setTab('races')}
              className="flex shrink-0 items-center gap-2 text-left text-white"
            >
              <AlpineCrestMark className="h-5 w-9 text-[#ff6b00]" />
              <span className="font-display italic text-xl font-extrabold tracking-tight sm:text-2xl landscape-short:text-lg">
                Crête &amp; Foulée
              </span>
            </button>

            {renderDesktopNav()}
            {renderStatusCluster()}
          </div>
        </header>
      )}

      {tab === 'races' && (
        <div className="landscape-short:mx-auto landscape-short:max-w-6xl landscape-short:px-3 landscape-short:pt-2">
          {/* Landscape-Short Top Bar (compact single row so the split fits 100dvh) */}
          <div className="mb-2 hidden items-center justify-between gap-2 landscape-short:flex">
            <div className="flex items-center gap-2">
              <AlpineCrestMark className="h-5 w-9 text-[#ff6b00]" />
              <span className="font-display italic text-lg font-extrabold tracking-tight text-white">
                Crête &amp; Foulée
              </span>
            </div>
            {renderDesktopNav()}
            {renderStatusCluster()}
          </div>

          <div className="landscape-short:grid landscape-short:h-[calc(100dvh-56px)] landscape-short:grid-cols-12 landscape-short:items-stretch landscape-short:gap-3">
            {/* PANORAMIC SUNRISE ALPINE HERO BANNER */}
            <section className="relative overflow-hidden bg-[#151d26] landscape-short:col-span-5 landscape-short:flex landscape-short:h-full landscape-short:flex-col landscape-short:justify-between landscape-short:rounded-2xl landscape-short:border landscape-short:border-white/10">
              <img
                src={GAME_ASSETS.heroSunriseChalets}
                alt="Lever de soleil sur les sommets alpins et chalets de montagne"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover object-center"
              />
              {/* Atmospheric sunrise scrim keeping peaks & chalets vivid while guaranteeing crisp white text */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-b from-[#0b131e]/55 via-[#0e1722]/32 to-[#11161d]"
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#11161d] via-[#11161d]/75 to-transparent"
              />

              <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col px-3.5 pt-3 pb-4 sm:px-6 sm:pt-4 sm:pb-6 landscape-short:h-full landscape-short:justify-between landscape-short:p-3.5">
                {/* Floating Top Bar inside Hero (hidden on landscape-short since header is above) */}
                <div className="flex items-center justify-between gap-2 landscape-short:hidden">
                  <div className="flex items-center gap-3">
                    {renderDesktopNav()}
                  </div>
                  {renderStatusCluster()}
                </div>

                {/* Brand Identity + Primary Launch CTA + Selected Race Strip */}
                <div className="mt-3 flex flex-col items-center text-center sm:mt-5 md:mt-6 md:flex-row md:items-end md:justify-between md:text-left landscape-short:mt-0 landscape-short:flex-1 landscape-short:flex-col landscape-short:items-stretch landscape-short:justify-between landscape-short:text-left">
                  {/* Left / Center Brand Emblem + Title + CTA */}
                  <div className="flex w-full max-w-xl flex-col items-center md:items-start landscape-short:items-start">
                    <div className="flex flex-col items-center md:items-start landscape-short:hidden">
                      <AlpineCrestMark className="h-7 w-16 text-white drop-shadow-[0_3px_10px_rgba(0,0,0,0.6)] sm:h-8 sm:w-20" />
                      <h1 className="font-display italic -mt-1 text-5xl font-extrabold leading-[0.88] tracking-tight text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.72)] sm:text-6xl">
                        Crête &amp; Foulée
                      </h1>
                      <p className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-white/90 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)] sm:text-xs">
                        Montée · Roche · Descente · Départ
                      </p>
                    </div>

                    {/* Selected Race Compact Readout (visible cleanly on portrait & landscape-short) */}
                    <div className="mt-3.5 w-full max-w-md rounded-xl border border-white/14 bg-[#10161f]/78 px-3.5 py-2.5 text-left shadow-[0_8px_24px_rgba(0,0,0,0.38)] landscape-short:mt-0 landscape-short:p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-[#ff9a3c]">
                            {selectedRace.region} · Départ{' '}
                            {computeStartPosition(state.lastRacePosition, selectedRace.botCount + 1)}e
                            {selectedBest ? ` · Record ${selectedBest}e` : ''}
                          </p>
                          <p className="font-display truncate text-xl font-extrabold leading-tight text-white sm:text-2xl landscape-short:text-lg">
                            {selectedRace.name}
                          </p>
                        </div>
                        <span className="font-mono-num shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/95">
                          {selectedRace.distanceKm} km · D+{selectedRace.elevationGainM}m
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <ElevationProfile
                            segments={selectedRaceSegments}
                            variant="hero"
                            height={22}
                          />
                        </div>
                        <span className="hidden text-[10px] font-medium text-white/75 sm:inline landscape-short:inline">
                          {selectedRace.dominantTerrains
                            .slice(0, 2)
                            .map((t) => TERRAIN_META[t].label)
                            .join(' · ')}
                        </span>
                      </div>
                    </div>

                    {/* Primary Vivid Orange CTA */}
                    <div className="mt-3.5 w-full max-w-xs sm:w-auto landscape-short:mt-2.5 landscape-short:max-w-none">
                      {renderPrimaryCtaButton(true)}
                    </div>
                  </div>

                  {/* Desktop Right-Side Selected Race Photo Card Accent */}
                  <div className="hidden w-72 shrink-0 overflow-hidden rounded-2xl border border-white/16 bg-[#10161f]/85 shadow-[0_14px_34px_rgba(0,0,0,0.48)] lg:block landscape-short:hidden">
                    <div className="relative h-28 w-full overflow-hidden">
                      <img
                        src={GAME_ASSETS[selectedRace.imageKey]}
                        alt={selectedRace.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-[#10161f] via-transparent to-transparent"
                      />
                      <span className="absolute bottom-2 left-3 text-[11px] font-bold text-white/90">
                        D- {selectedRace.elevationLossM} m · {selectedRace.botCount + 1} coureurs
                      </span>
                    </div>
                    <div className="px-3 pt-2 pb-2.5">
                      <p className="line-clamp-2 text-xs leading-relaxed text-white/78">
                        {selectedRace.description}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* DARK ALPINE CALENDAR SECTION */}
            <main className="mx-auto flex w-full max-w-6xl flex-col px-3 pt-2 pb-4 sm:px-6 sm:pt-3 landscape-short:col-span-7 landscape-short:h-full landscape-short:min-h-0 landscape-short:px-0 landscape-short:pt-0 landscape-short:pb-0">
              {/* Slim Daily Reward Banner when ready (portrait & desktop) */}
              {rewardReady && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-[#2b8a5b]/45 bg-[#152520] px-3 py-2 landscape-short:hidden">
                  <div className="flex min-w-0 items-center gap-2 text-xs text-white">
                    <Gift className="h-4 w-4 shrink-0 text-[#ff8a24]" />
                    <span className="truncate font-semibold">
                      Cadeau quotidien prêt · Série {state.dailyReward.streak} j
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDaily(true)}
                    className="shrink-0 rounded-lg bg-[#ff6b00] px-3 py-1 text-xs font-bold text-white transition hover:bg-[#e85f00] whitespace-nowrap"
                  >
                    Ouvrir
                  </button>
                </div>
              )}

              {/* Calendar Header & Distance Segmented Filter */}
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0 landscape-short:mb-1.5">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-white/85 sm:h-5 sm:w-5" />
                  <h2 className="font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl landscape-short:text-lg">
                    Calendrier ({filteredRaces.length})
                  </h2>
                  <span className="hidden text-xs text-white/55 sm:inline">
                    · Top 10 = prime € + tickets
                  </span>
                </div>

                <div
                  role="tablist"
                  aria-label="Filtrer par distance"
                  className="inline-flex rounded-xl border border-white/10 bg-[#1a222d] p-0.5"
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
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition whitespace-nowrap ${
                        raceFilter === f.id
                          ? 'bg-white text-[#11171a] shadow-sm'
                          : 'text-white/70 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Illustrated Race Cards Grid */}
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 landscape-short:grid-cols-3 landscape-short:gap-2 landscape-short:overflow-y-auto landscape-short:pr-0.5">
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
                      className={`group flex flex-col overflow-hidden rounded-xl text-left transition duration-150 ${
                        isSelected
                          ? 'border-2 border-[#ff6b00] ring-2 ring-[#ff6b00]/35 shadow-[0_0_20px_rgba(255,107,0,0.28)]'
                          : access.unlocked
                            ? 'border border-white/14 hover:border-white/35'
                            : 'border border-white/10 opacity-82 hover:opacity-95'
                      }`}
                    >
                      {/* Vivid Landscape Card Top */}
                      <div className="relative h-22 w-full overflow-hidden bg-[#18212b] sm:h-26 landscape-short:h-15">
                        <img
                          src={GAME_ASSETS[race.imageKey]}
                          alt={race.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/25 to-transparent"
                        />
                        {best && (
                          <span className="font-mono-num absolute top-1.5 right-1.5 rounded bg-[#10161f]/80 px-1.5 py-0.5 text-[10px] font-bold text-[#ffbe55]">
                            #{best}
                          </span>
                        )}
                        <div className="absolute inset-x-2.5 bottom-1.5 flex items-end justify-between gap-1 text-white">
                          <span className="font-display truncate text-base font-bold leading-none drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] sm:text-lg landscape-short:text-sm">
                            {race.name}
                          </span>
                          {!access.unlocked && (
                            <Lock className="h-3.5 w-3.5 shrink-0 text-white/90" />
                          )}
                        </div>
                      </div>

                      {/* Warm Light Stone Metadata Footer Strip (matching reference card contrast) */}
                      <div className="flex flex-1 items-center justify-between gap-1.5 bg-[#e8ecef] px-2.5 py-2 text-[#11171a] landscape-short:px-2 landscape-short:py-1.5">
                        <div className="min-w-0 flex-1">
                          <p className="font-mono-num truncate text-[11px] font-semibold text-[#232d35] sm:text-xs landscape-short:text-[10px]">
                            {race.distanceKm} km · D+{race.elevationGainM}m
                          </p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] sm:text-xs landscape-short:text-[10px]">
                            <span className="truncate font-extrabold">
                              {!access.unlocked ? (
                                <span className="text-[#c2410c]">{race.requiredTickets} tkt</span>
                              ) : access.hasFreePass ? (
                                <span className="text-[#1d4ed8]">Pass 1×</span>
                              ) : race.entryFee === 0 ? (
                                <span className="text-[#186843]">Gratuit</span>
                              ) : (
                                <span className="font-mono-num text-[#11171a]">
                                  {race.entryFee} €
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                        <ChevronRight
                          className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${
                            isSelected ? 'text-[#ff6b00]' : 'text-[#2b353c]'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </main>
          </div>
        </div>
      )}

      {/* Shop & Profile Views inside Clean High-Contrast Sheet */}
      {tab !== 'races' && (
        <main className="mx-auto max-w-6xl px-3 pt-3 pb-6 sm:px-5 sm:pt-5 landscape-short:pt-2.5">
          <div className="rounded-2xl bg-[#f4f5f6] p-3.5 text-[#11171a] shadow-[0_12px_32px_rgba(0,0,0,0.35)] sm:p-5 landscape-short:p-3">
            {tab === 'shop' && <GearShop state={state} onUpdateState={onUpdateState} />}
            {tab === 'profile' && (
              <AthleteProfile
                state={state}
                onUpdateState={onUpdateState}
                onResetCharacter={onResetCharacter}
              />
            )}
          </div>
        </main>
      )}

      {/* Dark Alpine Mobile Portrait Bottom Tab Navigation (hidden on md+ and landscape-short) */}
      <nav
        aria-label="Navigation mobile"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-white/10 bg-[#0e1319]/96 pb-safe shadow-[0_-4px_20px_rgba(0,0,0,0.45)] md:hidden landscape-short:hidden"
      >
        <div className="mx-auto grid h-14 max-w-md grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => setTab('races')}
            className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
              tab === 'races' ? 'text-[#ff6b00]' : 'text-white/65 hover:text-white'
            }`}
          >
            {tab === 'races' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#ff6b00]"
              />
            )}
            <Flag className="h-4 w-4" />
            Courses
          </button>
          <button
            type="button"
            onClick={() => setTab('shop')}
            className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
              tab === 'shop' ? 'text-[#ff6b00]' : 'text-white/65 hover:text-white'
            }`}
          >
            {tab === 'shop' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#ff6b00]"
              />
            )}
            <ShoppingBag className="h-4 w-4" />
            Boutique
          </button>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
              tab === 'profile' ? 'text-[#ff6b00]' : 'text-white/65 hover:text-white'
            }`}
          >
            {tab === 'profile' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#ff6b00]"
              />
            )}
            <User className="h-4 w-4" />
            Athlète
          </button>
          <button
            type="button"
            onClick={() => setShowDaily(true)}
            className={`relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
              rewardReady ? 'text-[#7cc95c]' : 'text-white/65 hover:text-white'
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
