import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CloudFog,
  CloudRain,
  Droplets,
  Flame,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sun,
  Ticket,
  Trophy,
  User,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { TERRAIN_META } from '../game/catalog';
import { ThreeRaceEngine, type CameraViewMode } from '../game/threeRaceEngine';
import {
  buildCourseElevationProfile,
  buildRaceCourse,
  calculateRaceRewards,
  formatRaceTime,
} from '../game/rules';
import { soundEngine } from '../game/audio';
import { ElevationProfile } from './ElevationProfile';
import { SteerGamepad } from './SteerGamepad';
import type {
  FinishedRaceOutcome,
  LiveRaceHud,
  RaceDefinition,
  SaveState,
  Sex,
  WeatherMode,
} from '../game/types';

interface RaceViewProps {
  race: RaceDefinition;
  state: SaveState;
  usedFreePass: boolean;
  onToggleMute: () => void;
  onChangePlayerSex: (sex: Sex) => void;
  onFinishRace: (outcome: FinishedRaceOutcome) => void;
  onExitToHub: () => void;
}

export function RaceView({
  race,
  state,
  usedFreePass,
  onToggleMute,
  onChangePlayerSex,
  onFinishRace,
  onExitToHub,
}: RaceViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ThreeRaceEngine | null>(null);
  const energyGhostRef = useRef<number>(100);

  const [paused, setPaused] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>('chase');
  const [weatherMode, setWeatherMode] = useState<WeatherMode>('auto');
  const [finishedOutcome, setFinishedOutcome] = useState<FinishedRaceOutcome | null>(null);
  const [runSeed, setRunSeed] = useState(0);
  const [isLandscapeShort, setIsLandscapeShort] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(orientation: landscape) and (max-height: 540px)').matches
      : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(orientation: landscape) and (max-height: 540px)');
    const onChange = () => setIsLandscapeShort(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('resize', onChange);
    };
  }, []);

  const courseProfile = useMemo(() => buildCourseElevationProfile(race), [race]);
  const courseSegments = useMemo(
    () => buildRaceCourse(race, courseProfile),
    [race, courseProfile],
  );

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
    gradePct: 0,
    altitudeM: race.baseAltitudeM,
    climbedGainM: 0,
    totalGainM: race.elevationGainM,
    inMud: false,
    overRiver: false,
    isWalking: false,
    boostTimer: 0,
    hydrationTimer: 0,
    hydrationChargesLeft: 0,
    hydrationMaxCharges: 0,
    powderLeft: state.inventory.powderCount,
    gelLeft: state.inventory.gelCount,
    bumpedFlash: 0,
    weatherMood: 'misty_morning',
    weatherLabel: 'Matin brumeux',
    rainIntensity: 0,
    slippedFlash: 0,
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

  // Mount Three.js WebGL 3D engine once per race/restart
  useEffect(() => {
    const container = mountRef.current;
    const char = state.character;
    if (!container || !char) return;

    document.body.dataset.state = 'playing';
    const engine = new ThreeRaceEngine({
      container,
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
    setCameraMode(engine.getCameraMode());
    setWeatherMode(engine.getWeatherMode());
    engine.start();

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race.id, runSeed]);

  // Sync player gender changes immediately into the live 3D engine (male / female pack swap)
  useEffect(() => {
    if (!state.character) return;
    engineRef.current?.setPlayerSex(state.character.sex);
  }, [state.character?.sex]);

  // Unified keyboard listener (arrows / WASD / 1-2-3 / C / P / Escape / M)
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
      if (e.key === 'c' || e.key === 'C') {
        const nextMode = engine.toggleCameraMode();
        setCameraMode(nextMode);
      }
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

  const handleToggleCamera = () => {
    soundEngine.playClick();
    const next = engineRef.current?.toggleCameraMode();
    if (next) setCameraMode(next);
  };

  const playerIsFemale = state.character?.sex === 'femme';
  const handleSelectPlayerSex = (nextSex: Sex) => {
    soundEngine.playClick();
    onChangePlayerSex(nextSex);
    engineRef.current?.setPlayerSex(nextSex);
  };
  const handleTogglePlayerSex = () => {
    handleSelectPlayerSex(playerIsFemale ? 'homme' : 'femme');
  };

  const handleRestart = () => {
    soundEngine.playClick();
    setFinishedOutcome(null);
    setPaused(false);
    setRunSeed((n) => n + 1);
  };

  const handleViewportPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (paused || finishedOutcome) return;
    engineRef.current?.nudgeSteerToScreenX(e.clientX);
  };

  const handleSelectWeatherMode = (nextMode: WeatherMode) => {
    soundEngine.playClick();
    setWeatherMode(nextMode);
    engineRef.current?.setWeatherMode(nextMode);
  };

  const terrainInfo = TERRAIN_META[hud.currentTerrain];
  const slopePct = Math.round(hud.gradePct);
  const slopeBadgeClass =
    hud.gradePct >= 8.5
      ? 'bg-red-500/25 text-red-300 border-red-400/40'
      : hud.gradePct >= 2.2
        ? 'bg-orange-500/25 text-orange-300 border-orange-400/40'
        : hud.gradePct <= -8.5
          ? 'bg-sky-500/25 text-sky-300 border-sky-400/40'
          : hud.gradePct <= -2.2
            ? 'bg-emerald-500/25 text-emerald-300 border-emerald-400/40'
            : 'bg-white/10 text-white/85 border-white/15';
  const altRounded = Math.round(hud.altitudeM);
  const laneLabels = ['G', 'C', 'D'] as const;

  const WeatherIcon =
    hud.weatherMood === 'trail_rain'
      ? CloudRain
      : hud.weatherMood === 'forest_sun'
        ? Sun
        : CloudFog;
  const weatherColorClass =
    hud.weatherMood === 'trail_rain'
      ? 'text-sky-300'
      : hud.weatherMood === 'forest_sun'
        ? 'text-amber-300'
        : 'text-orange-200';

  const paceLabel =
    hud.animState === 'victory'
      ? 'Victoire !'
      : hud.slippedFlash > 0
        ? 'Glissade sur sol mouillé !'
        : hud.animState === 'stumble'
          ? 'Trébuchement !'
          : hud.energy <= 0 && hud.boostTimer <= 0
            ? 'Épuisé ! Baisse l’effort ou ravitaille'
            : hud.effort <= 15
              ? 'Marche (récupération)'
              : hud.isWalking
                ? 'Marche lente'
                : 'Allure de course';

  const renderLaneStrip = (compact = false) => (
    <div className="grid grid-cols-3 gap-1" aria-label="Terrains par couloir">
      {([0, 1, 2] as const).map((laneIdx) => {
        const t = hud.laneTerrains[laneIdx];
        const meta = TERRAIN_META[t];
        const active = hud.currentLane === laneIdx;
        return (
          <button
            key={laneIdx}
            type="button"
            tabIndex={-1}
            aria-label={`Aller sur le couloir ${laneLabels[laneIdx]} (${meta.label})`}
            onClick={(e) => {
              e.currentTarget.blur();
              engineRef.current?.selectLane(laneIdx);
            }}
            className={`flex items-center justify-center gap-1 rounded-lg border font-bold transition whitespace-nowrap ${
              compact ? 'px-1.5 py-0.5 text-[10px]' : 'min-h-[30px] px-2 py-1 text-[10px]'
            } ${
              active
                ? 'border-[#f4a261] bg-white/18 text-white'
                : 'border-white/12 bg-white/6 text-white/70 hover:bg-white/12'
            }`}
          >
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: meta.color }}
              aria-hidden="true"
            />
            <span>{laneLabels[laneIdx]} · {meta.short}</span>
          </button>
        );
      })}
    </div>
  );

  const renderEnergyBar = (compact = false) => (
    <div className={`flex items-center ${compact ? 'gap-2' : 'gap-2.5'}`}>
      <span
        className={`shrink-0 font-bold tracking-wider ${
          compact ? 'text-[10px]' : 'w-14 text-[11px]'
        } ${hud.energy <= 0 && hud.boostTimer <= 0 ? 'text-red-400' : 'text-white/80'}`}
      >
        {compact ? 'NRJ' : 'ÉNERGIE'}
      </span>
      <div
        className={`relative flex-1 overflow-hidden rounded-full bg-white/15 ${
          compact ? 'h-2.5' : 'h-3'
        } ${hud.energy <= 0 && hud.boostTimer <= 0 ? 'ring-1 ring-red-500/80' : ''}`}
      >
        <div
          className="absolute inset-y-0 left-0 bg-[#f4a261]/70 transition-[width] duration-300"
          style={{ width: `${Math.max(hud.energy, energyGhostRef.current)}%` }}
        />
        <div
          className={`absolute inset-y-0 left-0 transition-[width] duration-75 ${
            hud.energy < 22 ? 'bg-red-500' : hud.hydrationTimer > 0 ? 'bg-sky-400' : 'bg-[#2ea06e]'
          }`}
          style={{ width: `${hud.energy}%` }}
        />
      </div>
      <span
        className={`font-mono-num text-right font-bold ${compact ? 'w-9 text-[11px]' : 'w-10 text-xs'} ${
          hud.energy <= 0 && hud.boostTimer <= 0 ? 'text-red-400' : 'text-white'
        }`}
      >
        {hud.energy}%
      </span>
    </div>
  );

  const renderConsumables = (compact = false) => (
    <div className={`grid flex-1 min-w-0 grid-cols-3 ${compact ? 'gap-1' : 'gap-1.5'}`}>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Utiliser hydratation"
        disabled={hud.hydrationChargesLeft <= 0}
        onClick={(e) => {
          e.currentTarget.blur();
          engineRef.current?.useHydration();
        }}
        className={`inline-flex flex-col items-center justify-center overflow-hidden whitespace-nowrap rounded-xl border border-sky-400/40 bg-sky-500/20 text-sky-100 transition hover:bg-sky-500/35 disabled:opacity-55 ${
          compact ? 'h-10 px-1' : 'h-12 px-1.5'
        }`}
      >
        <span className="inline-flex items-center gap-1 text-xs font-bold leading-none">
          <Droplets className="h-3.5 w-3.5 shrink-0 text-sky-300" />
          <span className="font-mono-num">{hud.hydrationChargesLeft}</span>
        </span>
        <span className="mt-0.5 text-[9px] font-medium text-sky-200/85">Eau</span>
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Utiliser poudre énergétique"
        disabled={hud.powderLeft <= 0}
        onClick={(e) => {
          e.currentTarget.blur();
          engineRef.current?.usePowder();
        }}
        className={`inline-flex flex-col items-center justify-center overflow-hidden whitespace-nowrap rounded-xl border border-amber-300/40 bg-amber-500/20 text-amber-100 transition hover:bg-amber-500/35 disabled:opacity-55 ${
          compact ? 'h-10 px-1' : 'h-12 px-1.5'
        }`}
      >
        <span className="inline-flex items-center gap-1 text-xs font-bold leading-none">
          <Zap className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span className="font-mono-num">{hud.powderLeft}</span>
        </span>
        <span className="mt-0.5 text-[9px] font-medium text-amber-200/85">Poudre</span>
      </button>

      <button
        type="button"
        tabIndex={-1}
        aria-label="Utiliser gel énergétique"
        disabled={hud.gelLeft <= 0}
        onClick={(e) => {
          e.currentTarget.blur();
          engineRef.current?.useGel();
        }}
        className={`inline-flex flex-col items-center justify-center overflow-hidden whitespace-nowrap rounded-xl border border-[#d9532f]/60 bg-[#d9532f]/30 text-orange-100 transition hover:bg-[#d9532f]/50 disabled:opacity-55 ${
          compact ? 'h-10 px-1' : 'h-12 px-1.5'
        }`}
      >
        <span className="inline-flex items-center gap-1 text-xs font-bold leading-none">
          <Flame className="h-3.5 w-3.5 shrink-0 text-[#f4a261]" />
          <span className="font-mono-num">{hud.gelLeft}</span>
        </span>
        <span className="mt-0.5 text-[9px] font-medium text-orange-200/85">Gel</span>
      </button>
    </div>
  );

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#182026] select-none">
      {/* Dedicated empty Three.js WebGL mount element outside sibling overlays */}
      <div
        ref={mountRef}
        data-testid="race-canvas"
        onPointerDown={handleViewportPointer}
        className="block h-full w-full touch-none"
      />

      {/* World-matched Perimeter HUD (solid/translucent fills, ZERO backdrop-blur over WebGL) */}
      <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-2.5 sm:p-3.5 landscape-short:p-2">
        {/* TOP HUD Row */}
        <div className="flex items-start justify-between gap-2">
          {/* Corner 1: Position + Distance + Color-Coded Elevation Profile + Live Slope % & D+ */}
          <div className="w-[178px] rounded-xl border border-white/15 bg-[#11171a]/88 px-2.5 py-2 text-white shadow-lg sm:w-[238px] sm:px-3 landscape-short:w-[196px] landscape-short:py-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono-num text-2xl font-extrabold leading-none sm:text-3xl landscape-short:text-xl">
                {hud.position}
                <span className="text-xs font-semibold text-white/70">/{hud.totalParticipants}</span>
              </span>
              <span className="font-mono-num text-xs font-semibold text-white/85 whitespace-nowrap">
                {hud.distanceKm.toFixed(1)}/{hud.totalDistanceKm} km
              </span>
            </div>

            <div className="mt-1.5 rounded-lg bg-black/25 px-1.5 pt-1 pb-0.5">
              <ElevationProfile
                profile={courseProfile}
                segments={courseSegments}
                progress={hud.progress}
                variant="dark"
                height={isLandscapeShort ? 20 : 32}
              />
            </div>

            <div
              data-testid="hud-elevation-stats"
              className="mt-1.5 flex items-center justify-between gap-1.5 text-[10px] font-medium text-white/85 sm:text-[11px]"
            >
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span
                  data-testid="hud-slope-pct"
                  className={`font-mono-num rounded border px-1 py-0.2 font-bold leading-tight ${slopeBadgeClass}`}
                >
                  {slopePct > 0 ? `+${slopePct}%` : `${slopePct}%`}
                </span>
                <span className="font-mono-num text-white/75">{altRounded}m</span>
              </span>
              <span className="font-mono-num whitespace-nowrap font-semibold text-white">
                {hud.speedKmh.toFixed(1)} km/h
              </span>
            </div>

            <div className="mt-1 flex items-center justify-between gap-1.5 text-[10px] text-white/75">
              <span
                data-testid="hud-dplus-progress"
                className="font-mono-num whitespace-nowrap font-semibold text-orange-200/95"
              >
                D+ {hud.climbedGainM}/{hud.totalGainM}m
              </span>
              {!isLandscapeShort ? (
                <span
                  data-testid="hud-weather-label"
                  className={`inline-flex shrink-0 items-center gap-1 font-semibold ${weatherColorClass}`}
                >
                  <WeatherIcon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{hud.weatherLabel}</span>
                </span>
              ) : (
                <span className="truncate text-[9.5px] text-white/65">{terrainInfo.short}</span>
              )}
            </div>

            {!isLandscapeShort && (
              <div className="mt-0.5 flex items-center justify-between gap-1 text-[9.5px] text-white/60">
                <span className="truncate">{terrainInfo.label}</span>
                {hud.overRiver ? (
                  <span className="shrink-0 font-semibold text-sky-300">Pont</span>
                ) : hud.inMud ? (
                  <span className="shrink-0 font-semibold text-amber-300">Boue</span>
                ) : hud.rainIntensity > 0.35 ? (
                  <span className="shrink-0 font-semibold text-sky-200/85">Sol glissant</span>
                ) : null}
              </div>
            )}
          </div>

          {/* Landscape-short TOP-CENTER strip: clickable lanes + energy bar (leaves center bottom 100% unobstructed!) */}
          {isLandscapeShort && (
            <div className="pointer-events-auto flex flex-1 max-w-[300px] flex-col gap-1 rounded-xl border border-white/15 bg-[#11171a]/88 px-2.5 py-1.5 text-white shadow-lg">
              {renderLaneStrip(true)}
              {renderEnergyBar(true)}
            </div>
          )}

          {/* Corner 2: Gender toggle + Camera + Sound + Pause */}
          <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              data-testid="race-gender-toggle"
              title="Changer de modèle coureur (Homme / Femme)"
              aria-label={playerIsFemale ? 'Modèle coureuse (passer en Homme)' : 'Modèle coureur (passer en Femme)'}
              onClick={(e) => {
                e.currentTarget.blur();
                handleTogglePlayerSex();
              }}
              className={`flex h-9 items-center gap-1 rounded-xl border px-2 text-[11px] font-bold transition sm:h-10 sm:px-2.5 landscape-short:h-8 ${
                playerIsFemale
                  ? 'border-[#f4a261]/60 bg-[#d9532f]/90 text-white hover:bg-[#b8401f]'
                  : 'border-white/20 bg-[#11171a]/88 text-white hover:bg-[#2b353c]'
              }`}
            >
              <User className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden landscape-short:inline">{playerIsFemale ? 'F' : 'H'}</span>
              <span className="hidden sm:inline landscape-short:hidden">
                {playerIsFemale ? 'Femme' : 'Homme'}
              </span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={cameraMode === 'chase' ? 'Passer en vue panorama' : 'Passer en vue course'}
              onClick={(e) => {
                e.currentTarget.blur();
                handleToggleCamera();
              }}
              className={`flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition sm:h-10 sm:w-auto sm:px-2.5 landscape-short:h-8 landscape-short:w-8 landscape-short:px-0 ${
                cameraMode === 'panorama'
                  ? 'border-[#f4a261]/70 bg-[#d9532f] text-white'
                  : 'border-white/20 bg-[#11171a]/88 text-white hover:bg-[#2b353c]'
              }`}
            >
              <Camera className="h-4 w-4" />
              <span className="hidden sm:inline landscape-short:hidden">
                {cameraMode === 'panorama' ? 'Panorama' : 'Course'}
              </span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={state.muted ? 'Activer le son' : 'Couper le son'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-[#11171a]/88 text-white transition hover:bg-[#2b353c] sm:h-10 sm:w-10 landscape-short:h-8 landscape-short:w-8"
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
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-[#11171a]/88 text-white transition hover:bg-[#2b353c] sm:h-10 sm:w-10 landscape-short:h-8 landscape-short:w-8"
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* BOTTOM HUD: Single mounted variant (Portrait/Desktop vs Landscape Dual-Thumb Cockpit) */}
        {!isLandscapeShort ? (
          <div className="pointer-events-auto mx-auto w-full max-w-xl space-y-2 rounded-2xl border border-white/15 bg-[#11171a]/90 p-2.5 text-white shadow-xl sm:p-3">
            {renderLaneStrip(false)}
            {renderEnergyBar(false)}

            {/* Effort Bar Slider */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                tabIndex={-1}
                aria-label="Diminuer l'effort"
                onClick={() => engineRef.current?.adjustEffort(-10)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/22"
              >
                <Minus className="h-4 w-4" />
              </button>
              <div className="flex-1 min-w-0">
                <div className="mb-0.5 flex items-center justify-between gap-2 text-[10px] font-semibold text-white/75">
                  <span
                    className={`truncate ${
                      hud.energy <= 0 && hud.boostTimer <= 0 && hud.animState !== 'stumble'
                        ? 'font-bold text-red-300'
                        : ''
                    }`}
                  >
                    {paceLabel}
                  </span>
                  <span className="font-mono-num shrink-0 text-white">Effort {hud.effort}%</span>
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
                tabIndex={-1}
                aria-label="Augmenter l'effort"
                onClick={() => engineRef.current?.adjustEffort(10)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/22"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {/* Left Thumb Virtual Gamepad + Right Thumb 3-Column Consumables */}
            <div className="flex items-center gap-2 pt-0.5">
              <div className="shrink-0">
                <SteerGamepad onAxisChange={(axis) => engineRef.current?.setAnalogSteer(axis)} />
              </div>
              {renderConsumables(false)}
            </div>
          </div>
        ) : (
          /* LANDSCAPE MOBILE SPLIT DUAL-THUMB COCKPIT (Center trail stays 100% open!) */
          <div className="flex items-end justify-between gap-3">
            {/* Bottom-Left Thumb: Tactile Steering Gamepad */}
            <div className="pointer-events-auto flex flex-col items-start gap-1">
              <span className="rounded-md bg-[#11171a]/75 px-2 py-0.5 text-[10px] font-semibold text-white/80">
                Direction
              </span>
              <SteerGamepad
                compact
                onAxisChange={(axis) => engineRef.current?.setAnalogSteer(axis)}
              />
            </div>

            {/* Bottom-Right Thumb: Compact Effort + Consumables */}
            <div className="pointer-events-auto w-[264px] space-y-1.5 rounded-2xl border border-white/15 bg-[#11171a]/88 p-2 text-white shadow-xl">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Diminuer l'effort"
                  onClick={() => engineRef.current?.adjustEffort(-10)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/22"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="mb-0.5 flex items-center justify-between gap-1 text-[10px] font-semibold text-white/75">
                    <span
                      className={`truncate ${
                        hud.energy <= 0 && hud.boostTimer <= 0 && hud.animState !== 'stumble'
                          ? 'font-bold text-red-300'
                          : ''
                      }`}
                    >
                      {paceLabel}
                    </span>
                    <span className="font-mono-num shrink-0 text-white">{hud.effort}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Barre d'effort paysage"
                    min={0}
                    max={100}
                    value={hud.effort}
                    onChange={(e) => engineRef.current?.setEffort(Number(e.target.value))}
                    className="effort-slider w-full"
                  />
                </div>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Augmenter l'effort"
                  onClick={() => engineRef.current?.adjustEffort(10)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/22"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              {renderConsumables(true)}
            </div>
          </div>
        )}
      </div>

      {/* Pause Modal */}
      {paused && !finishedOutcome && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Course en pause"
        >
          <div className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-3xl bg-white p-5 text-center shadow-2xl">
            <h2 className="font-display text-3xl font-extrabold text-[#11171a]">Pause</h2>
            <p className="mt-1 text-sm text-[#556068]">{race.name} · {hud.distanceKm.toFixed(1)}/{race.distanceKm} km</p>
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#dfe4e8] bg-[#f4f5f6] px-3 py-2">
              <span className="text-xs font-bold text-[#2b353c]">Modèle coureur</span>
              <div className="inline-flex rounded-lg bg-white p-0.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => handleSelectPlayerSex('homme')}
                  className={`min-h-[30px] rounded-md px-3 text-xs font-bold transition ${
                    !playerIsFemale ? 'bg-[#11171a] text-white' : 'text-[#556068]'
                  }`}
                >
                  Homme
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectPlayerSex('femme')}
                  className={`min-h-[30px] rounded-md px-3 text-xs font-bold transition ${
                    playerIsFemale ? 'bg-[#d9532f] text-white' : 'text-[#556068]'
                  }`}
                >
                  Femme
                </button>
              </div>
            </div>
            <div className="mt-2 rounded-xl border border-[#dfe4e8] bg-[#f4f5f6] px-3 py-2 text-left">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-bold text-[#2b353c]">Ambiance météo</span>
                <span className="text-[11px] font-semibold text-[#556068]">{hud.weatherLabel}</span>
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-white p-0.5 shadow-sm">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'misty_morning', label: 'Brume' },
                    { id: 'forest_sun', label: 'Soleil' },
                    { id: 'trail_rain', label: 'Averse' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`weather-mode-${opt.id}`}
                    onClick={() => handleSelectWeatherMode(opt.id)}
                    className={`min-h-[30px] rounded-md px-1.5 text-[11px] font-bold transition ${
                      weatherMode === opt.id
                        ? 'bg-[#11171a] text-white'
                        : 'text-[#556068] hover:text-[#11171a]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={togglePause}
                className="min-h-[44px] w-full rounded-xl bg-[#d9532f] text-sm font-bold text-white"
              >
                Reprendre
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#cfd6db] text-sm font-semibold text-[#11171a]"
              >
                <RotateCcw className="h-4 w-4" />
                Recommencer
              </button>
              <button
                type="button"
                onClick={onExitToHub}
                className="min-h-[40px] w-full rounded-xl text-sm font-semibold text-[#556068] hover:text-[#11171a]"
              >
                Quitter vers le menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Race Finished Modal (Compact & landscape-safe) */}
      {finishedOutcome && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Résultat de la course"
        >
          <div className="animate-reward-pop max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 text-center shadow-2xl landscape-short:max-w-xl landscape-short:p-4">
            <div className="landscape-short:grid landscape-short:grid-cols-2 landscape-short:items-center landscape-short:gap-5">
              <div>
                <div
                  className={`mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-2xl landscape-short:h-12 landscape-short:w-12 ${
                    finishedOutcome.didTopTen ? 'bg-[#c98617]/15 text-[#c98617]' : 'bg-[#eef1f3] text-[#556068]'
                  }`}
                >
                  <Trophy className="h-7 w-7" />
                </div>

                <p className="text-xs font-semibold uppercase tracking-wider text-[#d9532f]">
                  {finishedOutcome.didTopTen ? 'Top 10 atteint !' : 'Course terminée'}
                </p>
                <h2 className="font-display mt-0.5 text-4xl font-extrabold text-[#11171a] landscape-short:text-3xl">
                  {finishedOutcome.position}e sur {finishedOutcome.totalParticipants}
                </h2>
                <p className="text-sm text-[#556068]">
                  {race.name} · Temps {formatRaceTime(finishedOutcome.timeSeconds)}
                </p>
              </div>

              <div>
                <div className="my-4 grid grid-cols-2 gap-2.5 landscape-short:my-0 landscape-short:mb-3">
                  <div className="rounded-2xl bg-[#f4f5f6] p-3">
                    <p className="text-xs font-medium text-[#556068]">Prime gagnée</p>
                    <p className="font-mono-num mt-0.5 text-2xl font-bold text-[#1f5c43]">
                      +{finishedOutcome.earnedMoney} €
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#f4f5f6] p-3">
                    <p className="text-xs font-medium text-[#556068]">Tickets (XP)</p>
                    <p className="font-mono-num mt-0.5 inline-flex items-center gap-1 text-2xl font-bold text-[#d9532f]">
                      <Ticket className="h-5 w-5" /> +{finishedOutcome.earnedTickets}
                    </p>
                  </div>
                </div>

                {!finishedOutcome.didTopTen && (
                  <p className="mb-3 text-xs text-[#556068]">
                    Termine dans les 10 premiers pour remporter la prime et les tickets d’expérience.
                  </p>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    data-start="true"
                    onClick={onExitToHub}
                    className="min-h-[44px] w-full rounded-xl bg-[#d9532f] text-sm font-bold text-white transition hover:bg-[#b8401f]"
                  >
                    Retour au calendrier
                  </button>
                  <button
                    type="button"
                    onClick={handleRestart}
                    className="min-h-[42px] w-full rounded-xl border border-[#cfd6db] text-sm font-semibold text-[#11171a] transition hover:bg-[#f4f5f6]"
                  >
                    Recourir cette épreuve
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
