import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Minus,
  Plus,
  RotateCcw,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  User,
} from 'lucide-react';
import { GAME_ASSETS } from '../game/assets';
import {
  EQUIPMENT_CATALOG,
  MENTAL_MAX_TOTAL,
  MENTAL_META,
  PHYSICAL_MAX_TOTAL,
  PHYSICAL_META,
  RACES_CATALOG,
  STARTING_MONEY,
  STAT_MAX_SINGLE,
  TERRAIN_MAX_TOTAL,
  TERRAIN_META,
} from '../game/catalog';
import {
  buyEquipment,
  createDefaultStats,
  createInitialSaveState,
  sumRecord,
  validateCharacterStats,
} from '../game/rules';
import type {
  CharacterData,
  MentalStatKey,
  MentalStats,
  PhysicalStatKey,
  PhysicalStats,
  SaveState,
  Sex,
  TerrainStats,
  TerrainType,
} from '../game/types';

interface CharacterCreationProps {
  onComplete: (nextState: SaveState) => void;
}

type WizardStep = 0 | 1 | 2;
type TalentSubTab = 'core' | 'terrains';

interface RunnerPreset {
  id: string;
  label: string;
  tagline: string;
  mental: MentalStats;
  physical: PhysicalStats;
  terrains: TerrainStats;
}

const RUNNER_PRESETS: RunnerPreset[] = [
  {
    id: 'balanced',
    label: 'Équilibré',
    tagline: 'Polyvalent sur tous les profils',
    ...createDefaultStats(),
  },
  {
    id: 'climber',
    label: 'Grimpeur',
    tagline: 'Fort en montée & roche',
    mental: { concentre: 9, content: 7, impulsif: 4 },
    physical: { endurant: 7, resistant: 9, recuperation: 4 },
    terrains: { foret: 7, route: 4, roche: 12, neige: 7, montee: 14, descente: 11, plaine: 5 },
  },
  {
    id: 'sprinter',
    label: 'Rapide',
    tagline: 'Explosif sur route & plaine',
    mental: { concentre: 7, content: 4, impulsif: 9 },
    physical: { endurant: 5, resistant: 6, recuperation: 9 },
    terrains: { foret: 11, route: 14, roche: 5, neige: 4, montee: 6, descente: 9, plaine: 11 },
  },
  {
    id: 'endurance',
    label: 'Ultra',
    tagline: 'Économe sur les longues distances',
    mental: { concentre: 10, content: 7, impulsif: 3 },
    physical: { endurant: 10, resistant: 5, recuperation: 5 },
    terrains: { foret: 10, route: 9, roche: 9, neige: 7, montee: 9, descente: 8, plaine: 8 },
  },
];

export function CharacterCreation({ onComplete }: CharacterCreationProps) {
  const defaults = createDefaultStats();
  const [step, setStep] = useState<WizardStep>(0);
  const [talentTab, setTalentTab] = useState<TalentSubTab>('core');
  const [activePresetId, setActivePresetId] = useState<string>('balanced');
  const [name, setName] = useState('');
  const [sex, setSex] = useState<Sex>('homme');
  const [mental, setMental] = useState<MentalStats>(defaults.mental);
  const [physical, setPhysical] = useState<PhysicalStats>(defaults.physical);
  const [terrains, setTerrains] = useState<TerrainStats>(defaults.terrains);
  const [draftState, setDraftState] = useState<SaveState>(() => createInitialSaveState());
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const mentalUsed = sumRecord(mental);
  const physicalUsed = sumRecord(physical);
  const terrainUsed = sumRecord(terrains);

  const applyPreset = (preset: RunnerPreset) => {
    setActivePresetId(preset.id);
    setMental({ ...preset.mental });
    setPhysical({ ...preset.physical });
    setTerrains({ ...preset.terrains });
    setError(null);
  };

  const updateMental = (key: MentalStatKey, delta: number) => {
    setError(null);
    setActivePresetId('custom');
    setMental((prev) => {
      const next = prev[key] + delta;
      if (next < 0 || next > STAT_MAX_SINGLE) return prev;
      if (delta > 0 && sumRecord(prev) >= MENTAL_MAX_TOTAL) return prev;
      return { ...prev, [key]: next };
    });
  };

  const updatePhysical = (key: PhysicalStatKey, delta: number) => {
    setError(null);
    setActivePresetId('custom');
    setPhysical((prev) => {
      const next = prev[key] + delta;
      if (next < 0 || next > STAT_MAX_SINGLE) return prev;
      if (delta > 0 && sumRecord(prev) >= PHYSICAL_MAX_TOTAL) return prev;
      return { ...prev, [key]: next };
    });
  };

  const updateTerrain = (key: TerrainType, delta: number) => {
    setError(null);
    setActivePresetId('custom');
    setTerrains((prev) => {
      const next = prev[key] + delta;
      if (next < 0 || next > STAT_MAX_SINGLE) return prev;
      if (delta > 0 && sumRecord(prev) >= TERRAIN_MAX_TOTAL) return prev;
      return { ...prev, [key]: next };
    });
  };

  const handleResetStats = () => {
    applyPreset(RUNNER_PRESETS[0]);
  };

  const handleBuy = (itemId: string) => {
    const res = buyEquipment(draftState, itemId, 1);
    if (!res.ok) {
      setError(res.message ?? 'Achat impossible.');
      return;
    }
    setError(null);
    setDraftState(res.state);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Veuillez saisir le nom de votre personnage.');
      setStep(0);
      window.setTimeout(() => nameInputRef.current?.focus(), 0);
      return;
    }
    const validation = validateCharacterStats(mental, physical, terrains);
    if (!validation.valid) {
      setError(validation.reason ?? 'Répartition invalide.');
      setStep(1);
      return;
    }

    const character: CharacterData = {
      name: trimmed,
      sex,
      mental,
      physical,
      terrains,
    };

    onComplete({
      ...draftState,
      character,
    });
  };

  const starterItems = EQUIPMENT_CATALOG.filter(
    (item) => item.price <= STARTING_MONEY || item.category === 'chaussures',
  );

  const STEPS: { id: WizardStep; label: string; icon: typeof User }[] = [
    { id: 0, label: '1. Identité', icon: User },
    { id: 1, label: '2. Talents', icon: SlidersHorizontal },
    { id: 2, label: '3. Matériel', icon: ShoppingBag },
  ];

  return (
    <form
      onSubmit={handleSubmit}
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#f4f5f6] text-[#11171a]"
    >
      {/* Compact Header + Stepper */}
      <header className="shrink-0 border-b border-[#dfe4e8] bg-white px-3 py-2 sm:px-6 landscape-short:py-1.5">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between landscape-short:flex-row landscape-short:items-center landscape-short:justify-between">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="font-display text-lg font-extrabold tracking-tight text-[#11171a] sm:text-xl">
                Crête &amp; Foulée
              </span>
              <span className="ml-2 text-xs font-medium text-[#5e6a72] hidden sm:inline landscape-short:inline">
                Création de profil
              </span>
            </div>
            <span className="font-mono-num text-sm font-bold text-[#1f5c43] sm:hidden landscape-short:hidden">
              Budget : {draftState.money} €
            </span>
          </div>

          {/* 3-Step Tab Bar */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#eef1f3] p-1 sm:w-auto sm:min-w-[330px] landscape-short:w-auto landscape-short:min-w-[310px]">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const active = step === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(s.id);
                  }}
                  className={`inline-flex min-h-[36px] landscape-short:min-h-[32px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition whitespace-nowrap ${
                    active
                      ? 'bg-white text-[#11171a] shadow-sm'
                      : 'text-[#556068] hover:text-[#11171a]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#d9532f]' : ''}`} />
                  {s.label}
                </button>
              );
            })}
          </div>

          <span className="font-mono-num hidden text-sm font-bold text-[#1f5c43] sm:inline landscape-short:inline whitespace-nowrap">
            {draftState.money} €
          </span>
        </div>
      </header>

      {/* Main Content Area — fits cleanly in viewport with minimal or zero scroll */}
      <main className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6 sm:py-4 landscape-short:py-2">
        <div className="mx-auto max-w-5xl">
          {/* STEP 1: IDENTITY + QUICK PRESET */}
          {step === 0 && (
            <div className="space-y-3 landscape-short:space-y-2">
              {/* Compact hero banner (hidden on short landscape screens to keep 0 scroll) */}
              <section className="relative h-28 w-full overflow-hidden rounded-2xl bg-[#182026] sm:h-36 landscape-short:hidden">
                <img
                  src={GAME_ASSETS.heroAlpine}
                  alt="Sentier de trail alpin au lever du jour"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-center"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#11171a]/88 via-[#11171a]/35 to-transparent"
                />
                <div className="absolute inset-x-0 bottom-0 px-4 pb-3 sm:px-5">
                  <p className="text-[11px] font-semibold tracking-wider text-white/80">
                    Saison de trail · {RACES_CATALOG.length} courses
                  </p>
                  <h1 className="font-display text-3xl font-extrabold leading-none tracking-tight text-white sm:text-4xl">
                    Configure ton coureur
                  </h1>
                </div>
              </section>

              {/* Identity Form Card */}
              <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-5 landscape-short:p-3">
                <div className="grid gap-3 sm:grid-cols-2 landscape-short:grid-cols-2">
                  <div>
                    <label htmlFor="runner-name" className="mb-1 block text-xs font-semibold text-[#2b353c]">
                      Nom du personnage
                    </label>
                    <input
                      ref={nameInputRef}
                      id="runner-name"
                      type="text"
                      maxLength={24}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        setError(null);
                      }}
                      placeholder="Ex. Camille, Théo…"
                      className="min-h-[42px] landscape-short:min-h-[38px] w-full rounded-xl border border-[#cbd3d9] bg-[#f8f9fa] px-3.5 text-sm font-medium text-[#11171a] outline-none transition focus:border-[#d9532f] focus:bg-white"
                    />
                  </div>

                  <div>
                    <span className="mb-1 block text-xs font-semibold text-[#2b353c]">Sexe</span>
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#eef1f3] p-1">
                      {(
                        [
                          { id: 'homme', label: 'Homme' },
                          { id: 'femme', label: 'Femme' },
                          { id: 'autre', label: 'Autre' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSex(opt.id)}
                          className={`min-h-[34px] landscape-short:min-h-[30px] rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                            sex === opt.id
                              ? 'bg-white text-[#11171a] shadow-sm'
                              : 'text-[#556068] hover:text-[#11171a]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Quick Runner Profile Presets */}
              <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-5 landscape-short:p-3">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h2 className="font-display text-lg font-bold tracking-tight text-[#11171a]">
                    Profil de départ
                  </h2>
                  <span className="text-[11px] text-[#556068]">Personnalisable à l’étape 2</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 landscape-short:grid-cols-4">
                  {RUNNER_PRESETS.map((preset) => {
                    const selected = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                          selected
                            ? 'border-[#d9532f] bg-[#d9532f]/5'
                            : 'border-[#e5e8eb] bg-[#fafbfc] hover:border-[#c2cbd1]'
                        }`}
                      >
                        <span className="text-xs font-bold text-[#11171a]">{preset.label}</span>
                        <span className="mt-0.5 text-[11px] leading-snug text-[#556068]">
                          {preset.tagline}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* STEP 2: TALENTS (CORE vs TERRAINS sub-toggle so everything fits on 1 screen) */}
          {step === 1 && (
            <div className="space-y-3 landscape-short:space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-[#e6eaed] p-1">
                  <button
                    type="button"
                    onClick={() => setTalentTab('core')}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition whitespace-nowrap ${
                      talentTab === 'core'
                        ? 'bg-white text-[#11171a] shadow-sm'
                        : 'text-[#556068] hover:text-[#11171a]'
                    }`}
                  >
                    Mental &amp; Physique ({mentalUsed + physicalUsed}/40)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTalentTab('terrains')}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition whitespace-nowrap ${
                      talentTab === 'terrains'
                        ? 'bg-white text-[#11171a] shadow-sm'
                        : 'text-[#556068] hover:text-[#11171a]'
                    }`}
                  >
                    Terrains ({terrainUsed}/{TERRAIN_MAX_TOTAL})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleResetStats}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#d5dce0] bg-white px-2.5 text-xs font-semibold text-[#2b353c] transition hover:bg-[#f4f5f6] whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Réinitialiser
                </button>
              </div>

              {talentTab === 'core' ? (
                <div className="grid gap-3 sm:grid-cols-2 landscape-short:grid-cols-2">
                  <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4 landscape-short:p-3">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <h2 className="font-display text-xl font-bold tracking-tight">Mentales</h2>
                      <span className="font-mono-num text-xs font-bold text-[#11171a]">
                        {mentalUsed}/{MENTAL_MAX_TOTAL} pts
                      </span>
                    </div>
                    <div className="divide-y divide-[#eef1f3]">
                      {(Object.keys(MENTAL_META) as MentalStatKey[]).map((key) => (
                        <StatStepperRow
                          key={key}
                          label={MENTAL_META[key].label}
                          hint={MENTAL_META[key].hint}
                          value={mental[key]}
                          canAdd={mentalUsed < MENTAL_MAX_TOTAL && mental[key] < STAT_MAX_SINGLE}
                          onDecrement={() => updateMental(key, -1)}
                          onIncrement={() => updateMental(key, 1)}
                        />
                      ))}
                    </div>
                  </section>

                  <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4 landscape-short:p-3">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <h2 className="font-display text-xl font-bold tracking-tight">Physiques</h2>
                      <span className="font-mono-num text-xs font-bold text-[#11171a]">
                        {physicalUsed}/{PHYSICAL_MAX_TOTAL} pts
                      </span>
                    </div>
                    <div className="divide-y divide-[#eef1f3]">
                      {(Object.keys(PHYSICAL_META) as PhysicalStatKey[]).map((key) => (
                        <StatStepperRow
                          key={key}
                          label={PHYSICAL_META[key].label}
                          hint={PHYSICAL_META[key].hint}
                          value={physical[key]}
                          canAdd={physicalUsed < PHYSICAL_MAX_TOTAL && physical[key] < STAT_MAX_SINGLE}
                          onDecrement={() => updatePhysical(key, -1)}
                          onIncrement={() => updatePhysical(key, 1)}
                        />
                      ))}
                    </div>
                  </section>
                </div>
              ) : (
                <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4 landscape-short:p-3">
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-xl font-bold tracking-tight">Terrains préférés</h2>
                    <span className="text-xs text-[#556068]">
                      Score élevé = moins d’énergie consommée ·{' '}
                      <strong className="font-mono-num text-[#11171a]">
                        {terrainUsed}/{TERRAIN_MAX_TOTAL} pts
                      </strong>
                    </span>
                  </div>
                  <div className="grid gap-x-5 divide-y divide-[#eef1f3] sm:grid-cols-2 sm:divide-y-0 landscape-short:grid-cols-2 landscape-short:divide-y-0">
                    {(Object.keys(TERRAIN_META) as TerrainType[]).map((key) => (
                      <div key={key} className="sm:border-b sm:border-[#eef1f3] landscape-short:border-b landscape-short:border-[#eef1f3]">
                        <StatStepperRow
                          label={TERRAIN_META[key].label}
                          colorSwatch={TERRAIN_META[key].color}
                          value={terrains[key]}
                          canAdd={terrainUsed < TERRAIN_MAX_TOTAL && terrains[key] < STAT_MAX_SINGLE}
                          onDecrement={() => updateTerrain(key, -1)}
                          onIncrement={() => updateTerrain(key, 1)}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* STEP 3: STARTING EQUIPMENT */}
          {step === 2 && (
            <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4 landscape-short:p-3">
              <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-bold tracking-tight">Matériel de départ</h2>
                  <p className="text-xs text-[#556068]">
                    {STARTING_MONEY} € offerts au départ · Le reste est disponible en boutique après tes courses.
                  </p>
                </div>
                <span className="font-mono-num text-base font-bold text-[#1f5c43]">
                  Reste : {draftState.money} €
                </span>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 landscape-short:grid-cols-2 lg:grid-cols-3">
                {starterItems.map((item) => {
                  const isConsumable = item.category === 'alimentation';
                  const owned = !isConsumable && draftState.inventory.ownedGearIds.includes(item.id);
                  const qty =
                    item.id === 'nutri_powder'
                      ? draftState.inventory.powderCount
                      : item.id === 'nutri_gel'
                        ? draftState.inventory.gelCount
                        : 0;
                  const canAfford = draftState.money >= item.price;

                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border p-2.5 transition ${
                        owned
                          ? 'border-[#1f5c43]/40 bg-[#1f5c43]/5'
                          : 'border-[#e5e8eb] bg-[#fafbfc]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-[#11171a]">{item.name}</span>
                          {qty > 0 && (
                            <span className="font-mono-num text-xs font-bold text-[#1f5c43]">×{qty}</span>
                          )}
                        </div>
                        <p className="truncate text-[11px] text-[#556068]">{item.effectLabel}</p>
                      </div>

                      <button
                        type="button"
                        disabled={owned || !canAfford}
                        onClick={() => handleBuy(item.id)}
                        className={`min-h-[36px] shrink-0 rounded-lg px-2.5 text-xs font-bold transition whitespace-nowrap ${
                          owned
                            ? 'bg-[#1f5c43] text-white'
                            : canAfford
                              ? 'bg-[#11171a] text-white hover:bg-[#2b353c]'
                              : 'bg-[#e5e8eb] text-[#7a868e] cursor-not-allowed'
                        }`}
                      >
                        {owned ? (
                          <span className="inline-flex items-center gap-1">
                            <Check className="h-3.5 w-3.5" /> Acquis
                          </span>
                        ) : (
                          `${item.price} €`
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Pinned Slim Bottom Action Bar */}
      <footer className="shrink-0 border-t border-[#dfe4e8] bg-white px-3 py-2.5 sm:px-6 landscape-short:py-1.5 pb-safe">
        <div className="mx-auto flex max-w-5xl flex-col gap-2">
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s > 0 ? ((s - 1) as WizardStep) : 0))}
                className="inline-flex min-h-[44px] landscape-short:min-h-[38px] items-center gap-1.5 rounded-xl border border-[#cfd6db] bg-white px-3.5 text-xs font-bold text-[#11171a] transition hover:bg-[#f4f5f6] whitespace-nowrap"
              >
                <ArrowLeft className="h-4 w-4" />
                Précédent
              </button>
            ) : (
              <span className="text-xs text-[#5e6a72] hidden sm:inline">
                Étape 1/3 · Identité &amp; profil
              </span>
            )}

            <div className="flex flex-1 items-center justify-end gap-2">
              {step < 2 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s < 2 ? ((s + 1) as WizardStep) : 2))}
                  className="inline-flex min-h-[44px] landscape-short:min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[#11171a] px-4 text-xs font-bold text-white transition hover:bg-[#2b353c] whitespace-nowrap"
                >
                  Suivant
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="submit"
                className={`inline-flex min-h-[44px] landscape-short:min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-4 text-xs sm:text-sm font-bold text-white shadow-sm transition active:scale-[0.99] whitespace-nowrap ${
                  step === 2
                    ? 'flex-1 sm:flex-initial bg-[#d9532f] hover:bg-[#b8401f]'
                    : 'bg-[#d9532f] hover:bg-[#b8401f]'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                Valider mon coureur
              </button>
            </div>
          </div>
        </div>
      </footer>
    </form>
  );
}

interface StatStepperRowProps {
  label: string;
  hint?: string;
  colorSwatch?: string;
  value: number;
  canAdd: boolean;
  onDecrement: () => void;
  onIncrement: () => void;
}

function StatStepperRow({
  label,
  hint,
  colorSwatch,
  value,
  canAdd,
  onDecrement,
  onIncrement,
}: StatStepperRowProps) {
  return (
    <div className="flex items-center justify-between gap-2.5 py-2 landscape-short:py-1.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {colorSwatch && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm border border-black/15"
              style={{ backgroundColor: colorSwatch }}
              aria-hidden="true"
            />
          )}
          <span className="truncate text-xs sm:text-sm font-semibold text-[#11171a]">{label}</span>
        </div>
        {hint && <p className="truncate text-[11px] text-[#5e6a72]">{hint}</p>}
        <div className="mt-1 h-1.5 w-full max-w-[150px] overflow-hidden rounded-full bg-[#e9ecef]">
          <div
            className="h-full rounded-full bg-[#1f5c43] transition-[width] duration-150"
            style={{ width: `${(value / STAT_MAX_SINGLE) * 100}%` }}
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          aria-label={`Diminuer ${label}`}
          disabled={value <= 0}
          onClick={onDecrement}
          className="flex h-9 w-9 landscape-short:h-8 landscape-short:w-8 items-center justify-center rounded-lg border border-[#cfd6db] bg-white text-[#11171a] transition hover:bg-[#f4f5f6] disabled:opacity-35"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="font-mono-num w-5 text-center text-xs sm:text-sm font-bold text-[#11171a]">
          {value}
        </span>
        <button
          type="button"
          aria-label={`Augmenter ${label}`}
          disabled={!canAdd}
          onClick={onIncrement}
          className="flex h-9 w-9 landscape-short:h-8 landscape-short:w-8 items-center justify-center rounded-lg border border-[#11171a] bg-[#11171a] text-white transition hover:bg-[#2b353c] disabled:border-[#cfd6db] disabled:bg-[#e9ecef] disabled:text-[#7a868e]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
