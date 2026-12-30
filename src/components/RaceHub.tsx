import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Flag,
  Gift,
  Lock,
  Play,
  ShoppingBag,
  Ticket,
  Upload,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  setupGLBUploadButton,
  sharedGLBRunnerManager,
  type GLBPackStatus,
} from '../game/glbRunnerManager';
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
import type { DailyRewardGrant, RaceDefinition, RaceSegment, SaveState } from '../game/types';

type HubTab = 'races' | 'shop' | 'profile';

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
  const [tab, setTab] = useState<HubTab>('races');
  const [showDaily, setShowDaily] = useState(false);
  const [recoveryRace, setRecoveryRace] = useState<RaceDefinition | null>(null);
  const uploadBtnRef = useRef<HTMLButtonElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [glbStatus, setGlbStatus] = useState<GLBPackStatus>(() => sharedGLBRunnerManager.getStatus());
  const [glbLoading, setGlbLoading] = useState(false);
  const [glbToast, setGlbToast] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [tab]);

  useEffect(() => {
    const btn = uploadBtnRef.current;
    if (!btn) return;
    const showToast = (msg: string) => {
      setGlbToast(msg);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setGlbToast(null), 3200);
    };
    const cleanup = setupGLBUploadButton(btn, sharedGLBRunnerManager, {
      onLoading: (loading) => setGlbLoading(loading),
      onLoaded: (status) => {
        setGlbStatus(status);
        showToast(
          `${status.count}/3 modèle${status.count > 1 ? 's' : ''} .glb prêt${status.count > 1 ? 's' : ''} pour la course`,
        );
      },
      onError: (msg) => showToast(msg),
    });
    const unsub = sharedGLBRunnerManager.onChange((status) => setGlbStatus(status));
    return () => {
      cleanup();
      unsub();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const raceProfiles = useMemo(() => {
    const map: Record<string, RaceSegment[]> = {};
    for (const r of RACES_CATALOG) {
      map[r.id] = buildRaceCourse(r);
    }
    return map;
  }, []);

  const rewardReady = canClaimDailyReward(state);

  const featuredRace =
    RACES_CATALOG.find((r) => {
      const access = canAccessRace(state, r);
      return access.unlocked && !state.bestPositions[r.id];
    }) ?? RACES_CATALOG[0];

  const handleSelectRace = (race: RaceDefinition) => {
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
    <div className="min-h-screen bg-[#f4f5f6] text-[#11171a] pb-24">
      {/* Compact single-row solid app bar */}
      <header className="sticky top-0 z-30 border-b border-[#dfe4e8] bg-white shadow-[0_1px_2px_rgba(17,23,26,0.04)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6">
          <span className="font-display shrink-0 whitespace-nowrap text-xl font-extrabold tracking-tight text-[#11171a] sm:text-2xl">
            Crête &amp; Foulée
          </span>

          <div className="flex shrink-0 items-center gap-2 text-xs sm:gap-3 sm:text-sm">
            <span className="font-mono-num whitespace-nowrap font-bold text-[#1f5c43]">{state.money} €</span>
            <span className="hidden text-[#cfd6db] sm:inline" aria-hidden="true">·</span>
            <span className="font-mono-num inline-flex items-center gap-0.5 whitespace-nowrap font-bold text-[#d9532f] sm:gap-1">
              <Ticket className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              {state.tickets}
            </span>
            <button
              ref={uploadBtnRef}
              type="button"
              data-testid="hub-glb-upload-button"
              title="Importer vos 3 modèles .glb (Jog Forward.glb, Walking.glb, Jogging Stumble.glb)"
              aria-label="Importer modèles 3D .glb"
              disabled={glbLoading}
              className={`inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-bold transition disabled:opacity-60 sm:px-2.5 sm:text-xs ${
                glbStatus.hasCustomModels
                  ? 'border-emerald-600/40 bg-emerald-700 text-white hover:bg-emerald-600'
                  : 'border-[#cfd6db] bg-[#f4f5f6] text-[#11171a] hover:bg-[#e7ebee]'
              }`}
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono-num">
                {glbLoading ? '…' : glbStatus.hasCustomModels ? `${glbStatus.count}/3 .glb` : '3D .glb'}
              </span>
            </button>
            <button
              type="button"
              aria-label={state.muted ? 'Activer le son' : 'Couper le son'}
              onClick={onToggleMute}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#2b353c] transition hover:bg-[#f4f5f6] sm:h-10 sm:w-10"
            >
              {state.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
        {glbToast && (
          <div
            role="status"
            className="border-t border-[#dfe4e8] bg-[#11171a] px-4 py-1.5 text-center text-xs font-semibold text-white"
          >
            {glbToast}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
        {tab === 'races' && (
          <div className="space-y-6">
            {/* Hero next race + daily reward strip */}
            <div className="grid gap-4 lg:grid-cols-12 items-stretch">
              <section className="relative flex min-h-[250px] flex-col justify-end overflow-hidden rounded-3xl bg-[#182026] p-5 text-white sm:p-7 lg:col-span-8">
                <img
                  src={GAME_ASSETS[featuredRace.imageKey]}
                  alt={featuredRace.name}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#11171a]/95 via-[#11171a]/62 to-[#11171a]/38"
                />
                <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
                  <div className="max-w-lg">
                    <p className="text-xs font-medium text-white/80">
                      {featuredRace.region} · {featuredRace.distanceKm} km · D+ {featuredRace.elevationGainM} m · D- {featuredRace.elevationLossM} m
                    </p>
                    <h1 className="font-display mt-1 text-4xl font-extrabold leading-none tracking-tight sm:text-5xl">
                      {featuredRace.name}
                    </h1>
                    <p className="mt-2 text-sm text-white/85">{featuredRace.description}</p>
                    <div className="mt-2.5 max-w-[260px]">
                      <ElevationProfile
                        segments={raceProfiles[featuredRace.id] ?? []}
                        variant="hero"
                        height={28}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-white/75">
                      Départ : {computeStartPosition(state.lastRacePosition, featuredRace.botCount + 1)}e ligne
                      {' · '}
                      {featuredRace.botCount + 1} coureurs
                    </p>
                  </div>

                  <button
                    type="button"
                    data-start="true"
                    onClick={() => handleSelectRace(featuredRace)}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#d9532f] px-5 text-sm font-bold text-white shadow-lg transition hover:bg-[#b8401f] whitespace-nowrap shrink-0"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Courir {state.freeRacePasses.includes(featuredRace.id) || featuredRace.entryFee === 0 ? '(Gratuit)' : `(${featuredRace.entryFee} €)`}
                  </button>
                </div>
              </section>

              {/* Daily Reward Card */}
              <section className="flex flex-col justify-between rounded-3xl border border-[#dfe4e8] bg-white p-5 sm:p-6 lg:col-span-4">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#d9532f]">
                      Série {state.dailyReward.streak} jour{state.dailyReward.streak > 1 ? 's' : ''}
                    </span>
                    <Gift className={`h-5 w-5 ${rewardReady ? 'text-[#d9532f]' : 'text-[#8c969e]'}`} />
                  </div>
                  <h2 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-[#11171a]">
                    Cadeau quotidien
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#556068]">
                    {rewardReady
                      ? 'Boîte de gel, sac de jogging ou accès gratuit à une grande course t’attend aujourd’hui.'
                      : 'Récompense du jour récupérée. Reviens demain pour faire grandir ta série !'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDaily(true)}
                  className={`mt-5 min-h-[46px] w-full rounded-xl text-sm font-bold transition ${
                    rewardReady
                      ? 'bg-[#11171a] text-white hover:bg-[#2b353c]'
                      : 'border border-[#d5dce0] bg-[#f8f9fa] text-[#556068]'
                  }`}
                >
                  {rewardReady ? 'Ouvrir mon coffre' : 'Voir ma série'}
                </button>
              </section>
            </div>

            {/* Race Calendar */}
            <section>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#11171a]">
                  Calendrier des courses
                </h2>
                <p className="text-xs text-[#556068]">
                  Top 10 = prime (€) + tickets (XP)
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {RACES_CATALOG.map((race) => {
                  const access = canAccessRace(state, race);
                  const best = state.bestPositions[race.id];
                  const isFlagship = race.id === 'utmb_171k';

                  return (
                    <article
                      key={race.id}
                      className={`flex overflow-hidden rounded-2xl border bg-white transition ${
                        isFlagship ? 'md:col-span-2 lg:col-span-3 flex-col sm:flex-row' : 'flex-col'
                      } ${
                        access.unlocked ? 'border-[#dfe4e8] hover:border-[#b9c3ca]' : 'border-[#e5e8eb] opacity-90'
                      }`}
                    >
                      <div className={`relative overflow-hidden bg-[#182026] ${isFlagship ? 'h-44 sm:h-auto sm:w-2/5 shrink-0' : 'h-36 w-full'}`}>
                        <img
                          src={GAME_ASSETS[race.imageKey]}
                          alt={race.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                        />
                        <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between text-white">
                          <div>
                            <p className="text-[11px] font-medium text-white/80">
                              {race.region} · {race.prestigeLabel}
                            </p>
                            <h3 className={`font-display font-bold leading-none ${isFlagship ? 'text-3xl' : 'text-2xl'}`}>{race.name}</h3>
                          </div>
                          {!access.unlocked && <Lock className="h-5 w-5 text-white/90" />}
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
                        <div className="space-y-1.5 text-xs text-[#556068]">
                          {isFlagship && (
                            <p className="mb-2 text-sm text-[#2b353c]">{race.description}</p>
                          )}
                          <p className="font-mono-num font-semibold text-[#11171a]">
                            {race.distanceKm} km · D+ {race.elevationGainM} m · D- {race.elevationLossM} m · ~{race.durationSeconds}s
                          </p>
                          <div className="py-1">
                            <ElevationProfile
                              segments={raceProfiles[race.id] ?? []}
                              variant="light"
                              height={28}
                            />
                          </div>
                          <p>
                            {race.dominantTerrains.map((t) => TERRAIN_META[t].label).join(' · ')}
                          </p>
                          <p>
                            {race.botCount + 1} coureurs · Record : {best ? `${best}e` : '—'}
                          </p>
                        </div>

                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#eef1f3] pt-3">
                          <div className="text-xs">
                            {access.hasFreePass ? (
                              <span className="font-bold text-[#2b6787]">Pass gratuit 1×</span>
                            ) : race.entryFee === 0 ? (
                              <span className="font-bold text-[#1f5c43]">Gratuit</span>
                            ) : (
                              <span className="font-mono-num font-bold text-[#11171a]">{race.entryFee} €</span>
                            )}
                            {race.requiredTickets > 0 && !access.unlocked && (
                              <span className="ml-1.5 text-[#d9532f]">({race.requiredTickets} tkt)</span>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={!access.unlocked}
                            onClick={() => handleSelectRace(race)}
                            className={`min-h-[38px] rounded-lg px-3.5 text-xs font-bold transition whitespace-nowrap ${
                              !access.unlocked
                                ? 'bg-[#e5e8eb] text-[#7a868e] cursor-not-allowed'
                                : access.canAfford
                                  ? 'bg-[#11171a] text-white hover:bg-[#d9532f]'
                                  : 'bg-[#d9532f]/15 text-[#b8401f] hover:bg-[#d9532f]/25'
                            }`}
                          >
                            {!access.unlocked
                              ? `Verrouillé`
                              : access.canAfford
                                ? 'S’inscrire'
                                : 'Financer'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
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

      {/* Mobile-first solid bottom tab navigation */}
      <nav
        aria-label="Navigation principale"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#dfe4e8] bg-white pb-safe shadow-[0_-1px_3px_rgba(17,23,26,0.05)]"
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center">
          <button
            type="button"
            onClick={() => setTab('races')}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              tab === 'races' ? 'text-[#d9532f]' : 'text-[#5e6a72]'
            }`}
          >
            <Flag className="h-5 w-5" />
            Courses
          </button>
          <button
            type="button"
            onClick={() => setTab('shop')}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              tab === 'shop' ? 'text-[#d9532f]' : 'text-[#5e6a72]'
            }`}
          >
            <ShoppingBag className="h-5 w-5" />
            Boutique
          </button>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              tab === 'profile' ? 'text-[#d9532f]' : 'text-[#5e6a72]'
            }`}
          >
            <User className="h-5 w-5" />
            Athlète
          </button>
          <button
            type="button"
            onClick={() => setShowDaily(true)}
            className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              rewardReady ? 'text-[#1f5c43]' : 'text-[#5e6a72]'
            }`}
          >
            <Gift className="h-5 w-5" />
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
