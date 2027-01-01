import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CloudFog,
  CloudRain,
  Footprints,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Ticket,
  Trophy,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TERRAIN_META } from '../game/catalog';
import { ThreeRaceEngine, type CameraViewMode } from '../game/threeRaceEngine';
import {
  COUNTDOWN_DURATION_SEC,
  buildCourseElevationProfile,
  buildRaceCourse,
  calculateRaceRewards,
  computeStartPosition,
  formatRaceTime,
} from '../game/rules';
import { getTrackForRace, soundEngine } from '../game/audio';
import { ElevationProfile } from './ElevationProfile';
import { RaceEquipmentBar } from './RaceEquipmentBar';
import { TouchSteeringPad } from './TouchSteeringPad';
import { VerticalPaceGauge } from './VerticalPaceGauge';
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
  const [musicEnabled, setMusicEnabled] = useState<boolean>(() => soundEngine.isMusicEnabled());
  const [finishedOutcome, setFinishedOutcome] = useState<FinishedRaceOutcome | null>(null);
  const [runSeed, setRunSeed] = useState(0);
  const raceTrack = useMemo(() => getTrackForRace(race.id), [race.id]);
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

  const initialGridRank = computeStartPosition(state.lastRacePosition, race.botCount + 1);
  const [hud, setHud] = useState<LiveRaceHud>({
    elapsedSeconds: 0,
    durationSeconds: race.durationSeconds,
    distanceKm: 0,
    totalDistanceKm: race.distanceKm,
    progress: 0,
    position: initialGridRank,
    totalParticipants: race.botCount + 1,
    energy: 100,
    effort: 50,
    effortLoad: 0,
    energyDeltaPerSec: 0,
    effortZone: 'endurance',
    speedKmh: 0,
    currentTerrain: race.dominantTerrains[0] ?? 'route',
    laneTerrains: [
      race.dominantTerrains[0] ?? 'route',
      race.dominantTerrains[0] ?? 'route',
      race.dominantTerrains[0] ?? 'route',
    ],
    currentLane: 1,
    laneX: 0,
    steerCursor: 0,
    slope: 0,
    gradePct: 0,
    altitudeM: race.baseAltitudeM,
    climbedGainM: 0,
    totalGainM: race.elevationGainM,
    inMud: false,
    overRiver: false,
    isWalking: false,
    animState: 'idle',
    boostTimer: 0,
    activeBoostKind: null,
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
    descentRisk: 0,
    isBraking: false,
    isPowerHiking: false,
    racePhase: 'countdown',
    countdownSecondsLeft: COUNTDOWN_DURATION_SEC,
    countdownDisplay: 5,
    goBannerOpacity: 0,
    startGridRank: initialGridRank,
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

  const handleSelectWeatherMode = (nextMode: WeatherMode) => {
    soundEngine.playClick();
    setWeatherMode(nextMode);
    engineRef.current?.setWeatherMode(nextMode);
  };

  const handleToggleMusic = () => {
    soundEngine.playClick();
    const next = !musicEnabled;
    setMusicEnabled(next);
    soundEngine.setMusicEnabled(next);
  };

  const terrainInfo = TERRAIN_META[hud.currentTerrain];
  const slopePct = Math.round(hud.gradePct);
  const slopeBadgeClass =
    hud.gradePct >= 14
      ? 'bg-red-600/50 text-red-100 border-red-400/80'
      : hud.gradePct >= 8.5
        ? 'bg-red-500/32 text-red-200 border-red-400/50'
        : hud.gradePct >= 2.2
          ? 'bg-orange-500/28 text-orange-200 border-orange-400/45'
          : hud.gradePct <= -10
            ? 'bg-violet-600/50 text-violet-100 border-violet-400/80'
            : hud.gradePct <= -6
              ? 'bg-sky-500/32 text-sky-200 border-sky-400/50'
              : hud.gradePct <= -2.2
                ? 'bg-emerald-500/28 text-emerald-200 border-emerald-400/45'
                : 'bg-white/10 text-white/85 border-white/15';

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
        ? hud.gradePct < -10
          ? 'Trébuchement en descente !'
          : 'Glissade sur sol mouillé !'
        : hud.animState === 'stumble'
          ? 'Trébuchement !'
          : hud.energy <= 0 && hud.boostTimer <= 0
            ? 'Épuisé ! Baisse l’allure'
            : hud.isBraking
              ? 'Freinage en descente'
              : hud.isPowerHiking
                ? 'Marche athlétique'
                : hud.effort <= 15
                  ? 'Marche (récup.)'
                  : hud.isWalking
                    ? 'Marche lente'
                    : hud.effortZone === 'recovery'
                      ? 'Footing (récup.)'
                      : hud.effortZone === 'red'
                        ? hud.effort >= 80
                          ? 'Sprint · Zone rouge'
                          : 'Zone rouge'
                        : 'Endurance';

  const isCountdown = hud.racePhase === 'countdown';
  const controlsDisabled = paused || Boolean(finishedOutcome);
  const steerAndGearDisabled = controlsDisabled || isCountdown;
  const showAlertBanner =
    !isCountdown &&
    (hud.slippedFlash > 0 ||
      hud.animState === 'stumble' ||
      (hud.energy <= 0 && hud.boostTimer <= 0));

  const formatChrono = (sec: number) => {
    const safe = Math.max(0, Math.floor(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const countdownColorClass =
    hud.countdownDisplay === 'GO'
      ? 'text-[#34d399]'
      : hud.countdownDisplay === 2 || hud.countdownDisplay === 1
        ? 'text-[#ff3b30]'
        : hud.countdownDisplay === 4 || hud.countdownDisplay === 3
          ? 'text-[#ff9500]'
          : 'text-white';

  const countdownGlowStyle =
    hud.countdownDisplay === 'GO'
      ? '0 6px 32px rgba(16, 185, 129, 0.72), 0 2px 8px rgba(0, 0, 0, 0.85)'
      : hud.countdownDisplay === 2 || hud.countdownDisplay === 1
        ? '0 6px 30px rgba(255, 59, 48, 0.75), 0 2px 8px rgba(0, 0, 0, 0.85)'
        : hud.countdownDisplay === 4 || hud.countdownDisplay === 3
          ? '0 6px 28px rgba(255, 149, 0, 0.68), 0 2px 8px rgba(0, 0, 0, 0.85)'
          : '0 6px 28px rgba(255, 255, 255, 0.5), 0 2px 8px rgba(0, 0, 0, 0.85)';

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#182026] select-none">
      {/* Dedicated empty Three.js WebGL mount element outside sibling overlays */}
      <div
        ref={mountRef}
        data-testid="race-canvas"
        className="block h-full w-full touch-none"
      />

      {/* DUAL-THUMB GESTURAL TOUCH LAYER (Lower screen, 100% transparent, zero opaque bottom bar) */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 top-[76px] z-10 grid grid-cols-2 landscape-short:top-[58px]"
        data-testid="touch-gesture-layer"
      >
        {/* Left Thumb: Harmonized Horizontal Steering Pill + Enlarged Relative Analog Touch Zone */}
        <TouchSteeringPad
          steerAxis={hud.steerCursor}
          disabled={steerAndGearDisabled}
          onSteerAxisChange={(axis) => engineRef.current?.setAnalogSteer(axis)}
        />

        {/* Right Thumb: Vertical Effort / Pace / Braking Touch Zone + Translucent Gauge (active during countdown to pre-set start pace) */}
        <VerticalPaceGauge
          effort={hud.effort}
          paceLabel={paceLabel}
          isBraking={hud.isBraking}
          isPowerHiking={hud.isPowerHiking}
          disabled={controlsDisabled}
          onEffortChange={(nextEffort) => engineRef.current?.setEffort(nextEffort)}
        />
      </div>

      {/* Right-Thumb Circular Equipment Arc (56x56px buttons directly beside the vertical pace gauge) */}
      <RaceEquipmentBar
        hydrationChargesLeft={hud.hydrationChargesLeft}
        hydrationTimer={hud.hydrationTimer}
        powderLeft={hud.powderLeft}
        gelLeft={hud.gelLeft}
        boostTimer={hud.boostTimer}
        activeBoostKind={hud.activeBoostKind}
        disabled={steerAndGearDisabled}
        onUseHydration={() => engineRef.current?.useHydration()}
        onUsePowder={() => engineRef.current?.usePowder()}
        onUseGel={() => engineRef.current?.useGel()}
      />

      {/* STARTING CORRAL 5-SECOND COUNTDOWN OVERLAY (Positioned cleanly below the DÉPART wooden arch in a dark semi-transparent cartouche) */}
      {!paused && !finishedOutcome && hud.countdownDisplay !== null && (
        <div
          data-testid="race-countdown-overlay"
          className="pointer-events-none fixed inset-x-0 bottom-[134px] z-20 flex justify-center px-4 sm:bottom-[118px] landscape-short:bottom-[20px]"
          style={{
            opacity: hud.countdownDisplay === 'GO' ? hud.goBannerOpacity : 1,
            transition: 'opacity 140ms ease-out',
          }}
        >
          <div className="flex flex-col items-center gap-1 rounded-2xl border border-white/18 bg-[#0f1419]/80 px-5 py-2.5 text-center shadow-[0_10px_28px_rgba(0,0,0,0.55)] landscape-short:flex-row landscape-short:gap-3.5 landscape-short:px-4 landscape-short:py-2 landscape-short:text-left">
            <div
              key={String(hud.countdownDisplay)}
              data-testid="race-countdown-value"
              className={`font-display font-black leading-none tracking-tight ${countdownColorClass} ${
                hud.countdownDisplay === 'GO'
                  ? 'text-5xl sm:text-6xl landscape-short:text-4xl'
                  : 'text-6xl sm:text-7xl landscape-short:text-5xl'
              }`}
              style={{
                textShadow: countdownGlowStyle,
                transform: hud.countdownDisplay === 'GO' ? 'scale(1.06)' : 'scale(1)',
              }}
            >
              {hud.countdownDisplay === 'GO' ? 'GO !' : hud.countdownDisplay}
            </div>
            {isCountdown && (
              <div className="flex flex-col items-center gap-0.5 landscape-short:items-start">
                <span
                  data-testid="race-corral-badge"
                  className="text-xs font-extrabold uppercase tracking-[0.16em] text-white sm:text-sm landscape-short:text-[11px]"
                >
                  SAS de départ · Place {hud.startGridRank}/{hud.totalParticipants}
                </span>
                <span className="text-[11px] font-medium text-white/75 sm:text-xs landscape-short:text-[10px]">
                  Règle ton allure à droite avant le départ
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* COMPACT SAFE-AREA TOP HUD BAR (Zero backdrop-blur over WebGL, keeps bottom 100% open) */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 pt-safe pl-safe pr-safe px-2 sm:px-3">
        <div
          data-testid="race-top-hud"
          className="pointer-events-auto mx-auto flex max-w-4xl items-center justify-between gap-2 rounded-2xl border border-white/15 bg-[#11171a]/84 px-2.5 py-1.5 text-white shadow-lg sm:gap-3 sm:px-3.5 sm:py-2 landscape-short:max-w-6xl landscape-short:rounded-xl landscape-short:py-1"
        >
          {/* Left cluster: Rank + Distance + Chrono + D+ */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span
              data-testid="hud-rank"
              className="font-mono-num text-lg font-extrabold leading-none sm:text-2xl landscape-short:text-lg"
            >
              {hud.position}
              <span className="text-[10px] font-semibold text-white/65 sm:text-xs">
                /{hud.totalParticipants}
              </span>
            </span>
            <div className="flex flex-col leading-tight">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span
                  data-testid="hud-distance"
                  className="font-mono-num text-[11px] font-bold text-white sm:text-xs"
                >
                  {hud.distanceKm.toFixed(1)}/{hud.totalDistanceKm} km
                </span>
                <span
                  data-testid="hud-chrono"
                  className="font-mono-num text-[10px] font-bold text-emerald-300/95 sm:text-[11px]"
                >
                  {formatChrono(hud.elapsedSeconds)}
                </span>
              </div>
              <span
                data-testid="hud-dplus-progress"
                className="font-mono-num text-[10px] font-semibold text-orange-200/95 whitespace-nowrap"
              >
                D+ {hud.climbedGainM}/{hud.totalGainM}m
              </span>
            </div>
          </div>

          {/* Center-Left: Compact Color-Coded Mini Elevation Profile */}
          <div className="hidden min-w-[78px] max-w-[220px] flex-1 rounded-lg bg-black/30 px-1.5 py-0.5 sm:block landscape-short:block">
            <ElevationProfile
              profile={courseProfile}
              segments={courseSegments}
              progress={hud.progress}
              variant="dark"
              height={isLandscapeShort ? 22 : 28}
            />
          </div>

          {/* Center-Right: Live Slope % + Speed + Endurance Bar */}
          <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-[280px]">
            <div
              data-testid="hud-elevation-stats"
              className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px]"
            >
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span
                  data-testid="hud-slope-pct"
                  className={`font-mono-num rounded border px-1 py-0.2 font-bold leading-tight ${slopeBadgeClass}`}
                >
                  {slopePct > 0 ? `+${slopePct}%` : `${slopePct}%`}
                </span>
                <span className="font-mono-num font-semibold text-white">
                  {hud.speedKmh.toFixed(1)} km/h
                </span>
              </span>
              <span
                data-testid="hud-weather-label"
                className={`hidden items-center gap-1 text-[10px] font-semibold md:inline-flex ${weatherColorClass}`}
              >
                <WeatherIcon className="h-3 w-3 shrink-0" />
                <span className="truncate">{terrainInfo.short}</span>
              </span>
            </div>

            {/* Compact Endurance Bar with physiological effort-zone color & ▲ / ▼ indicator */}
            {(() => {
              const isExhaustedBar = hud.energy <= 0 && hud.boostTimer <= 0;
              const activeZone = isCountdown || hud.racePhase !== 'running' ? 'endurance' : hud.effortZone;
              const isDeepRed =
                activeZone === 'red' && (hud.energyDeltaPerSec <= -2.2 || hud.energy < 22);
              const barFillClass = isExhaustedBar
                ? 'bg-red-500'
                : activeZone === 'recovery'
                  ? 'bg-[#2ecc71]'
                  : activeZone === 'red'
                    ? isDeepRed
                      ? 'bg-gradient-to-r from-orange-500 to-red-500'
                      : 'bg-gradient-to-r from-amber-400 to-orange-500'
                    : 'bg-gradient-to-r from-sky-400 to-sky-100';
              const zoneAriaLabel =
                activeZone === 'recovery'
                  ? 'Récupération'
                  : activeZone === 'red'
                    ? 'Zone rouge'
                    : 'Équilibre';
              const showZoneTrend = !isCountdown && hud.racePhase === 'running';
              return (
                <div
                  data-testid="hud-energy-bar"
                  data-effort-zone={activeZone}
                  className="flex items-center gap-1.5"
                  aria-label={`Endurance ${hud.energy}% — ${zoneAriaLabel}`}
                >
                  <span
                    className={`shrink-0 text-[9px] font-bold tracking-wider transition-colors duration-200 ${
                      isExhaustedBar || isDeepRed
                        ? 'text-red-400'
                        : activeZone === 'recovery'
                          ? 'text-emerald-300'
                          : activeZone === 'red'
                            ? 'text-orange-300'
                            : 'text-sky-200/80'
                    }`}
                  >
                    NRJ
                  </span>
                  <div
                    className={`relative h-2 flex-1 overflow-hidden rounded-full bg-white/15 ${
                      isExhaustedBar
                        ? 'ring-1 ring-red-500/80'
                        : activeZone === 'recovery' && showZoneTrend
                          ? 'ring-1 ring-emerald-400/45'
                          : activeZone === 'red' && showZoneTrend
                            ? 'ring-1 ring-orange-400/40'
                            : ''
                    }`}
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-[#f4a261]/60 transition-[width] duration-300"
                      style={{ width: `${Math.max(hud.energy, energyGhostRef.current)}%` }}
                    />
                    <div
                      data-testid="hud-energy-fill"
                      className={`absolute inset-y-0 left-0 transition-[width,background-color] duration-150 ${barFillClass}`}
                      style={{ width: `${hud.energy}%` }}
                    />
                  </div>
                  <span className="inline-flex shrink-0 items-center justify-end gap-0.5">
                    {showZoneTrend && activeZone === 'recovery' && (
                      <span
                        data-testid="hud-effort-zone-arrow"
                        aria-hidden="true"
                        className="text-[9px] font-black leading-none text-emerald-400"
                      >
                        ▲
                      </span>
                    )}
                    {showZoneTrend && activeZone === 'red' && (
                      <span
                        data-testid="hud-effort-zone-arrow"
                        aria-hidden="true"
                        className={`text-[9px] font-black leading-none ${
                          isDeepRed ? 'text-red-400' : 'text-orange-400'
                        }`}
                      >
                        ▼
                      </span>
                    )}
                    <span
                      data-testid="hud-energy-pct"
                      className={`font-mono-num w-8 text-right text-[10px] font-bold transition-colors duration-200 ${
                        isExhaustedBar || isDeepRed
                          ? 'text-red-400'
                          : activeZone === 'recovery'
                            ? 'text-emerald-300'
                            : activeZone === 'red'
                              ? 'text-orange-200'
                              : 'text-sky-50'
                      }`}
                    >
                      {hud.energy}%
                    </span>
                  </span>
                </div>
              );
            })()}
          </div>

          {/* Right cluster: Utility buttons (Gender, Camera, Mute, Pause) */}
          <div className="ml-auto flex shrink-0 items-center gap-1">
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
              className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold transition sm:h-9 landscape-short:h-7 landscape-short:px-1.5 ${
                playerIsFemale
                  ? 'border-[#f4a261]/60 bg-[#d9532f]/90 text-white hover:bg-[#b8401f]'
                  : 'border-white/18 bg-white/8 text-white hover:bg-white/18'
              }`}
            >
              <User className="h-3.5 w-3.5 shrink-0" />
              <span>{playerIsFemale ? 'F' : 'H'}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={cameraMode === 'chase' ? 'Passer en vue panorama' : 'Passer en vue course'}
              onClick={(e) => {
                e.currentTarget.blur();
                handleToggleCamera();
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition sm:h-9 sm:w-9 landscape-short:h-7 landscape-short:w-7 ${
                cameraMode === 'panorama'
                  ? 'border-[#f4a261]/70 bg-[#d9532f] text-white'
                  : 'border-white/18 bg-white/8 text-white hover:bg-white/18'
              }`}
            >
              <Camera className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label={state.muted ? 'Activer le son' : 'Couper le son'}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/18 bg-white/8 text-white transition hover:bg-white/18 sm:h-9 sm:w-9 landscape-short:h-7 landscape-short:w-7"
            >
              {state.muted ? (
                <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              )}
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause"
              onClick={(e) => {
                e.currentTarget.blur();
                togglePause();
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/18 bg-white/8 text-white transition hover:bg-white/18 sm:h-9 sm:w-9 landscape-short:h-7 landscape-short:w-7"
            >
              {paused ? (
                <Play className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              ) : (
                <Pause className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Sub-top slim row: Portrait mini-profile fallback + Discreet Downhill Danger Gauge / Alerts */}
        <div className="mx-auto mt-1.5 flex max-w-4xl items-start justify-start gap-2 landscape-short:max-w-6xl">
          <div className="flex flex-col items-start gap-1">
            <div className="w-[152px] rounded-lg border border-white/12 bg-[#11171a]/75 px-1.5 py-0.5 sm:hidden landscape-short:hidden">
              <ElevationProfile
                profile={courseProfile}
                segments={courseSegments}
                progress={hud.progress}
                variant="dark"
                height={20}
              />
            </div>

            {hud.descentRisk >= 0.25 && (
              <div
                data-testid="hud-descent-risk"
                className={`w-[168px] rounded-xl border px-2 py-1 shadow-md ${
                  hud.descentRisk >= 0.65
                    ? 'border-red-400/80 bg-red-900/78 text-red-100'
                    : 'border-amber-400/70 bg-[#11171a]/82 text-orange-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-bold leading-none">
                  <span className="inline-flex items-center gap-1">
                    <Footprints className="h-3 w-3 shrink-0" />
                    <span>{hud.descentRisk >= 0.65 ? 'Risque chute !' : 'Freine · Adhérence'}</span>
                  </span>
                  <span className="font-mono-num">{Math.round(hud.descentRisk * 100)}%</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/45">
                  <div
                    className={`h-full transition-[width] duration-100 ${
                      hud.descentRisk >= 0.65 ? 'bg-red-500' : 'bg-amber-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.round(hud.descentRisk * 100))}%` }}
                  />
                </div>
              </div>
            )}

            {showAlertBanner && (
              <div className="rounded-lg border border-red-400/60 bg-red-950/80 px-2 py-0.5 text-[10px] font-bold text-red-100 shadow">
                {paceLabel}
              </div>
            )}
          </div>
        </div>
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
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[#dfe4e8] bg-[#f4f5f6] px-3 py-2 text-left">
              <div className="min-w-0">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#2b353c]">
                  <Music className="h-3.5 w-3.5 shrink-0 text-[#d9532f]" />
                  <span className="truncate">{raceTrack.title}</span>
                </span>
                <span className="block truncate text-[10px] text-[#556068]">
                  {raceTrack.mood} · {raceTrack.bpm} BPM
                </span>
              </div>
              <button
                type="button"
                data-testid="race-music-toggle"
                onClick={handleToggleMusic}
                className={`min-h-[30px] shrink-0 rounded-lg px-3 text-xs font-bold transition ${
                  musicEnabled
                    ? 'bg-[#11171a] text-white'
                    : 'border border-[#cfd6db] bg-white text-[#556068]'
                }`}
              >
                {musicEnabled ? 'Activée' : 'Coupée'}
              </button>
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
