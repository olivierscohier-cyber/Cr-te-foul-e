import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Droplets,
  Flame,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Ticket,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { TERRAIN_META } from '../game/catalog';
import { RaceEngine } from '../game/raceEngine';
import { calculateRaceRewards, formatRaceTime } from '../game/rules';
import { soundEngine } from '../game/audio';
import type { FinishedRaceOutcome, LiveRaceHud, RaceDefinition, SaveState } from '../game/types';

interface RaceViewProps {
  race: RaceDefinition;
  state: SaveState;
  usedFreePass: boolean;
  onToggleMute: () => void;
  onFinishRace: (outcome: FinishedRaceOutcome) => void;
  onExitToHub: () => void;
}

export function RaceView({
  race,
  state,
  usedFreePass,
  onToggleMute,
  onFinishRace,
  onExitToHub,
}: RaceViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RaceEngine | null>(null);
  const energyGhostRef = useRef<number>(100);

  const [paused, setPaused] = useState(false);
  const [finishedOutcome, setFinishedOutcome] = useState<FinishedRaceOutcome | null>(null);
  const [runSeed, setRunSeed] = useState(0);

  const [hud, setHud] = useState<LiveRaceHud>({
    elapsedSeconds: 0,
    durationSeconds: race.durationSeconds,
    distanceKm: 0,
    totalDistanceKm: race.distanceKm,
    progress: 0,
    position: 1,
    totalParticipants: race.botCount + 1,
    energy: 100,
    effort: 50,
    speedKmh: 11.5,
    currentTerrain: race.dominantTerrains[0] ?? 'route',
    laneTerrains: [
      race.dominantTerrains[0] ?? 'route',
      race.dominantTerrains[0] ?? 'route',
      race.dominantTerrains[0] ?? 'route',
    ],
    currentLane: 1,
    slope: 0,
    isWalking: false,
    boostTimer: 0,
    hydrationTimer: 0,
    hydrationChargesLeft: 0,
    hydrationMaxCharges: 0,
    powderLeft: state.inventory.powderCount,
    gelLeft: state.inventory.gelCount,
    bumpedFlash: 0,
  });

  // Delayed trailing energy ghost bar value
  useEffect(() => {
    if (hud.energy >= energyGhostRef.current) {
      energyGhostRef.current = hud.energy;
    } else {
      energyGhostRef.current = Math.max(hud.energy, energyGhostRef.current - 2.2);
    }
  }, [hud.energy]);

  const onFinishRef = useRef(onFinishRace);
  onFinishRef.current = onFinishRace;

  // Mount Canvas2D engine once per race/restart
  useEffect(() => {
    const canvas = canvasRef.current;
    const char = state.character;
    if (!canvas || !char) return;

    document.body.dataset.state = 'playing';
    const engine = new RaceEngine({
      canvas,
      race,
      character: char,
      inventory: state.inventory,
      lastRacePosition: state.lastRacePosition,
      usedFreePass,
      onHudUpdate: (nextHud) => setHud(nextHud),
      onFinish: (rawOutcome) => {
        const rewards = calculateRaceRewards(race, rawOutcome.position);
        const enriched: FinishedRaceOutcome = {
          ...rawOutcome,
          earnedMoney: rewards.money,
          earnedTickets: rewards.tickets,
          didTopTen: rewards.didTopTen,
        };
        document.body.dataset.state = 'gameover';
        setFinishedOutcome(enriched);
        onFinishRef.current(enriched);
      },
    });
    engineRef.current = engine;
    engine.start();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race.id, runSeed]);

  // Unified keyboard listener (arrows / WASD / 1-2-3 / P / Escape / M / R)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) {
        e.preventDefault();
      }
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') engine.setSteer('left', true);
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') engine.setSteer('right', true);
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') engine.setEffortKey('up', true);
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') engine.setEffortKey('down', true);
      if (e.key === '1') engine.useHydration();
      if (e.key === '2') engine.usePowder();
      if (e.key === '3') engine.useGel();
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (!finishedOutcome) {
          setPaused((prev) => {
            const next = !prev;
            engine.setPaused(next);
            document.body.dataset.state = next ? 'paused' : 'playing';
            return next;
          });
        }
      }
      if (e.key === 'm' || e.key === 'M') onToggleMute();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') engine.setSteer('left', false);
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') engine.setSteer('right', false);
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') engine.setEffortKey('up', false);
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') engine.setEffortKey('down', false);
    };

    const onBlur = () => {
      engineRef.current?.clearHeldInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [finishedOutcome, onToggleMute]);

  const togglePause = () => {
    if (finishedOutcome) return;
    soundEngine.playClick();
    setPaused((prev) => {
      const next = !prev;
      engineRef.current?.setPaused(next);
      document.body.dataset.state = next ? 'paused' : 'playing';
      return next;
    });
  };

  const handleRestart = () => {
    soundEngine.playClick();
    setFinishedOutcome(null);
    setPaused(false);
    setRunSeed((n) => n + 1);
  };

  const handleCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (paused || finishedOutcome) return;
    engineRef.current?.nudgeSteerToScreenX(e.clientX);
  };

  const terrainInfo = TERRAIN_META[hud.currentTerrain];
  const slopePct = Math.round(hud.slope * 18);

  return (
    <div className="relative h-screen w-full overflow-hidden bg-[#182026] select-none">
      {/* Live 60fps Canvas2D viewport */}
      <canvas
        ref={canvasRef}
        data-testid="race-canvas"
        onPointerDown={handleCanvasPointer}
        className="block h-full w-full touch-none"
      />

      {/* World-matched Perimeter HUD (no backdrop-blur over active canvas!) */}
      <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-3 sm:p-4">
        {/* TOP HUD Row */}
        <div className="flex items-start justify-between gap-2">
          {/* Corner 1: Position + Progress */}
          <div className="rounded-xl bg-[#11171a]/88 px-3.5 py-2 text-white shadow-lg border border-white/15">
            <div className="flex items-baseline gap-2">
              <span className="font-mono-num text-2xl font-extrabold leading-none sm:text-3xl">
                {hud.position}
                <span className="text-sm font-semibold text-white/70">/{hud.totalParticipants}</span>
              </span>
              <span className="font-mono-num text-xs font-semibold text-white/80">
                {hud.distanceKm.toFixed(1)}/{hud.totalDistanceKm} km
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-32 overflow-hidden rounded-full bg-white/15 sm:w-44">
              <div
                className="h-full bg-[#d9532f]"
                style={{ width: `${Math.min(100, hud.progress * 100)}%` }}
              />
            </div>
            <p className="mt-1 text-[11px] font-medium text-white/75">
              {terrainInfo.label} · {slopePct >= 0 ? `+${slopePct}%` : `${slopePct}%`} · {hud.speedKmh.toFixed(1)} km/h
            </p>
          </div>

          {/* Corner 2: Utility icon buttons */}
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              aria-label={state.muted ? 'Activer le son' : 'Couper le son'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-[#11171a]/88 text-white transition hover:bg-[#2b353c]"
            >
              {state.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause"
              onClick={(e) => {
                e.currentTarget.blur();
                togglePause();
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-[#11171a]/88 text-white transition hover:bg-[#2b353c]"
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* BOTTOM HUD Controls (Ergonomic Thumb Zone) */}
        <div className="pointer-events-auto mx-auto w-full max-w-2xl space-y-2 rounded-2xl border border-white/15 bg-[#11171a]/90 p-3 text-white shadow-xl">
          {/* Energy Bar + Delayed Ghost Drain Bar */}
          <div className="flex items-center gap-3">
            <span className="text-[11px] font-bold tracking-wider text-white/80 w-14 shrink-0">
              ÉNERGIE
            </span>
            <div className="relative h-3 flex-1 overflow-hidden rounded-full bg-white/15">
              {/* Ghost trailing bar */}
              <div
                className="absolute inset-y-0 left-0 bg-[#f4a261]/70 transition-[width] duration-300"
                style={{ width: `${Math.max(hud.energy, energyGhostRef.current)}%` }}
              />
              {/* Active energy fill */}
              <div
                className={`absolute inset-y-0 left-0 transition-[width] duration-75 ${
                  hud.energy < 22 ? 'bg-red-500' : hud.hydrationTimer > 0 ? 'bg-sky-400' : 'bg-[#2ea06e]'
                }`}
                style={{ width: `${hud.energy}%` }}
              />
            </div>
            <span className="font-mono-num w-11 text-right text-xs font-bold">
              {hud.energy}%
            </span>
          </div>

          {/* Effort Bar Slider */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Diminuer l'effort"
              onClick={() => engineRef.current?.adjustEffort(-10)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/22"
            >
              <Minus className="h-4 w-4" />
            </button>
            <div className="flex-1">
              <div className="mb-0.5 flex items-center justify-between text-[10px] font-semibold text-white/75">
                <span>{hud.isWalking ? 'Marche (récupération)' : 'Allure de course'}</span>
                <span className="font-mono-num text-white">Effort {hud.effort}%</span>
              </div>
              <input
                type="range"
                aria-label="Barre d'effort"
                min={0}
                max={100}
                value={hud.effort}
                onChange={(e) => engineRef.current?.setEffort(Number(e.target.value))}
                className="effort-slider w-full"
              />
            </div>
            <button
              type="button"
              aria-label="Augmenter l'effort"
              onClick={() => engineRef.current?.adjustEffort(10)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/22"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          {/* Steering + Consumables Row */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            {/* Left / Right steer buttons */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Aller à gauche"
                onPointerDown={() => engineRef.current?.setSteer('left', true)}
                onPointerUp={() => engineRef.current?.setSteer('left', false)}
                onPointerLeave={() => engineRef.current?.setSteer('left', false)}
                className="flex h-11 w-14 items-center justify-center rounded-xl bg-white/15 text-white active:bg-[#d9532f]"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                aria-label="Aller à droite"
                onPointerDown={() => engineRef.current?.setSteer('right', true)}
                onPointerUp={() => engineRef.current?.setSteer('right', false)}
                onPointerLeave={() => engineRef.current?.setSteer('right', false)}
                className="flex h-11 w-14 items-center justify-center rounded-xl bg-white/15 text-white active:bg-[#d9532f]"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </div>

            {/* In-race items: Hydration [1], Powder [2], Gel [3] */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Utiliser hydratation"
                disabled={hud.hydrationChargesLeft <= 0}
                onClick={() => engineRef.current?.useHydration()}
                className="inline-flex h-11 flex-col items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/20 px-2.5 text-sky-100 transition hover:bg-sky-500/35 disabled:opacity-35 whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1 text-xs font-bold leading-none">
                  <Droplets className="h-3.5 w-3.5 text-sky-300" />
                  <span className="font-mono-num">{hud.hydrationChargesLeft}</span>
                </span>
                <span className="mt-0.5 text-[9px] font-medium text-sky-200/85">Eau</span>
              </button>

              <button
                type="button"
                aria-label="Utiliser poudre énergétique"
                disabled={hud.powderLeft <= 0}
                onClick={() => engineRef.current?.usePowder()}
                className="inline-flex h-11 flex-col items-center justify-center rounded-xl border border-amber-300/40 bg-amber-500/20 px-2.5 text-amber-100 transition hover:bg-amber-500/35 disabled:opacity-35 whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1 text-xs font-bold leading-none">
                  <Zap className="h-3.5 w-3.5 text-amber-300" />
                  <span className="font-mono-num">{hud.powderLeft}</span>
                </span>
                <span className="mt-0.5 text-[9px] font-medium text-amber-200/85">Poudre</span>
              </button>

              <button
                type="button"
                aria-label="Utiliser gel énergétique"
                disabled={hud.gelLeft <= 0}
                onClick={() => engineRef.current?.useGel()}
                className="inline-flex h-11 flex-col items-center justify-center rounded-xl border border-[#d9532f]/60 bg-[#d9532f]/30 px-2.5 text-orange-100 transition hover:bg-[#d9532f]/50 disabled:opacity-35 whitespace-nowrap"
              >
                <span className="inline-flex items-center gap-1 text-xs font-bold leading-none">
                  <Flame className="h-3.5 w-3.5 text-[#f4a261]" />
                  <span className="font-mono-num">{hud.gelLeft}</span>
                </span>
                <span className="mt-0.5 text-[9px] font-medium text-orange-200/85">Gel</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Pause Modal */}
      {paused && !finishedOutcome && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Course en pause"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl">
            <h2 className="font-display text-3xl font-extrabold text-[#11171a]">Pause</h2>
            <p className="mt-1 text-sm text-[#556068]">{race.name} · {hud.distanceKm.toFixed(1)}/{race.distanceKm} km</p>
            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={togglePause}
                className="min-h-[48px] w-full rounded-xl bg-[#d9532f] text-sm font-bold text-white"
              >
                Reprendre
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#cfd6db] text-sm font-semibold text-[#11171a]"
              >
                <RotateCcw className="h-4 w-4" />
                Recommencer
              </button>
              <button
                type="button"
                onClick={onExitToHub}
                className="min-h-[44px] w-full rounded-xl text-sm font-semibold text-[#556068] hover:text-[#11171a]"
              >
                Quitter vers le menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Race Finished Modal */}
      {finishedOutcome && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Résultat de la course"
        >
          <div className="animate-reward-pop w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl">
            <div
              className={`mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl ${
                finishedOutcome.didTopTen ? 'bg-[#c98617]/15 text-[#c98617]' : 'bg-[#eef1f3] text-[#556068]'
              }`}
            >
              <Trophy className="h-8 w-8" />
            </div>

            <p className="text-xs font-semibold uppercase tracking-wider text-[#d9532f]">
              {finishedOutcome.didTopTen ? 'Top 10 atteint !' : 'Course terminée'}
            </p>
            <h2 className="font-display mt-1 text-4xl font-extrabold text-[#11171a]">
              {finishedOutcome.position}e sur {finishedOutcome.totalParticipants}
            </h2>
            <p className="text-sm text-[#556068]">
              {race.name} · Temps {formatRaceTime(finishedOutcome.timeSeconds)}
            </p>

            <div className="my-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#f4f5f6] p-3.5">
                <p className="text-xs font-medium text-[#556068]">Prime gagnée</p>
                <p className="font-mono-num mt-0.5 text-2xl font-bold text-[#1f5c43]">
                  +{finishedOutcome.earnedMoney} €
                </p>
              </div>
              <div className="rounded-2xl bg-[#f4f5f6] p-3.5">
                <p className="text-xs font-medium text-[#556068]">Tickets (XP)</p>
                <p className="inline-flex items-center gap-1 font-mono-num mt-0.5 text-2xl font-bold text-[#d9532f]">
                  <Ticket className="h-5 w-5" /> +{finishedOutcome.earnedTickets}
                </p>
              </div>
            </div>

            {!finishedOutcome.didTopTen && (
              <p className="mb-4 text-xs text-[#556068]">
                Termine dans les 10 premiers pour remporter la prime et les tickets d’expérience.
              </p>
            )}

            <div className="space-y-2">
              <button
                type="button"
                data-start="true"
                onClick={onExitToHub}
                className="min-h-[48px] w-full rounded-xl bg-[#d9532f] text-sm font-bold text-white transition hover:bg-[#b8401f]"
              >
                Retour au calendrier
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="min-h-[44px] w-full rounded-xl border border-[#cfd6db] text-sm font-semibold text-[#11171a] transition hover:bg-[#f4f5f6]"
              >
                Recourir cette épreuve
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
