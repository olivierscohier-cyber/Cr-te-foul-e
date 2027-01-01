import { useCallback, useEffect, useState } from 'react';
import { SplashScreen } from './components/SplashScreen';
import { CharacterCreation } from './components/CharacterCreation';
import { RaceHub } from './components/RaceHub';
import { RaceView } from './components/RaceView';
import { AD_REWARD_MONEY, getRaceById } from './game/catalog';
import { applyDailyReward, createInitialSaveState } from './game/rules';
import { clearSaveState, loadSaveState, persistSaveState, saveLastRaceRank } from './game/storage';
import { soundEngine } from './game/audio';
import { sharedGLBRunnerManager } from './game/glbRunnerManager';
import type { DailyRewardGrant, FinishedRaceOutcome, RaceDefinition, SaveState, Sex } from './game/types';

type Screen = 'splash' | 'setup' | 'hub' | 'race';

export default function App() {
  const [save, setSave] = useState<SaveState>(() => loadSaveState());
  const [screen, setScreen] = useState<Screen>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const loaded = loadSaveState();
      return loaded.character ? 'hub' : 'setup';
    }
    return 'splash';
  });
  const [activeRace, setActiveRace] = useState<{
    race: RaceDefinition;
    usedFreePass: boolean;
  } | null>(null);

  useEffect(() => {
    // Begin preloading the 8 bundled ./models/*.glb assets immediately at app launch (idempotent)
    void sharedGLBRunnerManager.preloadBundledModels('./models');
  }, []);

  useEffect(() => {
    persistSaveState(save);
    soundEngine.setMuted(save.muted);
  }, [save]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    if (screen === 'splash') document.body.dataset.state = 'title';
    else if (screen === 'setup') document.body.dataset.state = 'setup';
    else if (screen === 'hub') document.body.dataset.state = 'hub';
  }, [screen]);

  const handleSplashComplete = useCallback(() => {
    setScreen(save.character ? 'hub' : 'setup');
  }, [save.character]);

  const handleCharacterComplete = (nextState: SaveState) => {
    soundEngine.playClick();
    setSave(nextState);
    setScreen('hub');
  };

  const handleStartRace = (race: RaceDefinition, usedFreePass: boolean) => {
    // Deduct entry fee or consume free race pass when entering
    setSave((prev) => {
      const nextPasses = usedFreePass
        ? prev.freeRacePasses.filter((id) => id !== race.id)
        : prev.freeRacePasses;
      const nextMoney = usedFreePass
        ? prev.money
        : Math.max(0, Math.round((prev.money - race.entryFee) * 100) / 100);
      return {
        ...prev,
        money: nextMoney,
        freeRacePasses: nextPasses,
      };
    });
    setActiveRace({ race, usedFreePass });
    setScreen('race');
  };

  const handleFinishRace = (outcome: FinishedRaceOutcome) => {
    saveLastRaceRank(outcome.position);
    const race = getRaceById(outcome.raceId);
    setSave((prev) => {
      const best = prev.bestPositions[outcome.raceId];
      const nextBest = best ? Math.min(best, outcome.position) : outcome.position;

      return {
        ...prev,
        money: Math.round((prev.money + outcome.earnedMoney) * 100) / 100,
        tickets: prev.tickets + outcome.earnedTickets,
        lastRacePosition: outcome.position,
        bestPositions: {
          ...prev.bestPositions,
          [outcome.raceId]: nextBest,
        },
        inventory: {
          ...prev.inventory,
          powderCount: Math.max(0, prev.inventory.powderCount - outcome.powderUsed),
          gelCount: Math.max(0, prev.inventory.gelCount - outcome.gelUsed),
        },
        history: [
          {
            raceId: outcome.raceId,
            raceName: race?.name ?? outcome.raceId,
            position: outcome.position,
            totalParticipants: outcome.totalParticipants,
            timeSeconds: outcome.timeSeconds,
            earnedMoney: outcome.earnedMoney,
            earnedTickets: outcome.earnedTickets,
            dateIso: new Date().toISOString(),
          },
          ...prev.history,
        ].slice(0, 40),
      };
    });
  };

  const handleClaimDaily = (grant: DailyRewardGrant) => {
    setSave((prev) => applyDailyReward(prev, grant));
  };

  const handleWatchAdReward = () => {
    soundEngine.playFinish(true);
    setSave((prev) => ({
      ...prev,
      money: Math.round((prev.money + AD_REWARD_MONEY) * 100) / 100,
      adsWatched: prev.adsWatched + 1,
    }));
  };

  const handleToggleMute = useCallback(() => {
    setSave((prev) => ({ ...prev, muted: !prev.muted }));
  }, []);

  const handleChangePlayerSex = useCallback((sex: Sex) => {
    setSave((prev) => {
      if (!prev.character || prev.character.sex === sex) return prev;
      return {
        ...prev,
        character: {
          ...prev.character,
          sex,
        },
      };
    });
  }, []);

  const handleResetCharacter = () => {
    clearSaveState();
    setSave(createInitialSaveState());
    setActiveRace(null);
    setScreen('setup');
  };

  if (screen === 'splash') {
    return <SplashScreen onComplete={handleSplashComplete} />;
  }

  if (screen === 'setup') {
    return <CharacterCreation onComplete={handleCharacterComplete} />;
  }

  if (screen === 'race' && activeRace && save.character) {
    return (
      <RaceView
        race={activeRace.race}
        state={save}
        usedFreePass={activeRace.usedFreePass}
        onToggleMute={handleToggleMute}
        onChangePlayerSex={handleChangePlayerSex}
        onFinishRace={handleFinishRace}
        onExitToHub={() => {
          setActiveRace(null);
          setScreen('hub');
        }}
      />
    );
  }

  return (
    <RaceHub
      state={save}
      onUpdateState={setSave}
      onStartRace={handleStartRace}
      onClaimDaily={handleClaimDaily}
      onWatchAdReward={handleWatchAdReward}
      onToggleMute={handleToggleMute}
      onResetCharacter={handleResetCharacter}
    />
  );
}
