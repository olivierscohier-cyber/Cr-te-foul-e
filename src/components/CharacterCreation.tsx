import { useState } from 'react';
import { ArrowRight, Check, Minus, Plus, RotateCcw, ShoppingBag, Sparkles, User } from 'lucide-react';
import { GAME_ASSETS } from '../game/assets';
import {
  EQUIPMENT_CATALOG,
  MENTAL_MAX_TOTAL,
  MENTAL_META,
  PHYSICAL_MAX_TOTAL,
  PHYSICAL_META,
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

export function CharacterCreation({ onComplete }: CharacterCreationProps) {
  const defaults = createDefaultStats();
  const [name, setName] = useState('');
  const [sex, setSex] = useState<Sex>('homme');
  const [mental, setMental] = useState<MentalStats>(defaults.mental);
  const [physical, setPhysical] = useState<PhysicalStats>(defaults.physical);
  const [terrains, setTerrains] = useState<TerrainStats>(defaults.terrains);
  const [draftState, setDraftState] = useState<SaveState>(() => createInitialSaveState());
  const [error, setError] = useState<string | null>(null);

  const mentalUsed = sumRecord(mental);
  const physicalUsed = sumRecord(physical);
  const terrainUsed = sumRecord(terrains);

  const updateMental = (key: MentalStatKey, delta: number) => {
    setError(null);
    setMental((prev) => {
      const next = prev[key] + delta;
      if (next < 0 || next > STAT_MAX_SINGLE) return prev;
      if (delta > 0 && sumRecord(prev) >= MENTAL_MAX_TOTAL) return prev;
      return { ...prev, [key]: next };
    });
  };

  const updatePhysical = (key: PhysicalStatKey, delta: number) => {
    setError(null);
    setPhysical((prev) => {
      const next = prev[key] + delta;
      if (next < 0 || next > STAT_MAX_SINGLE) return prev;
      if (delta > 0 && sumRecord(prev) >= PHYSICAL_MAX_TOTAL) return prev;
      return { ...prev, [key]: next };
    });
  };

  const updateTerrain = (key: TerrainType, delta: number) => {
    setError(null);
    setTerrains((prev) => {
      const next = prev[key] + delta;
      if (next < 0 || next > STAT_MAX_SINGLE) return prev;
      if (delta > 0 && sumRecord(prev) >= TERRAIN_MAX_TOTAL) return prev;
      return { ...prev, [key]: next };
    });
  };

  const handleResetStats = () => {
    const d = createDefaultStats();
    setMental(d.mental);
    setPhysical(d.physical);
    setTerrains(d.terrains);
    setError(null);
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
      return;
    }
    const validation = validateCharacterStats(mental, physical, terrains);
    if (!validation.valid) {
      setError(validation.reason ?? 'Répartition invalide.');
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

  const starterItems = EQUIPMENT_CATALOG.filter((item) => item.price <= STARTING_MONEY || item.category === 'chaussures');

  return (
    <div className="min-h-screen bg-[#f4f5f6] text-[#11171a]">
      {/* Hero Banner */}
      <section className="relative h-56 w-full overflow-hidden bg-[#182026] sm:h-64">
        <img
          src={GAME_ASSETS.heroAlpine}
          alt="Sentier de trail alpin au lever du jour"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-center"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#11171a]/85 via-[#11171a]/40 to-[#11171a]/15"
        />
        <div className="absolute inset-x-0 bottom-0 mx-auto max-w-5xl px-5 pb-6 sm:px-8">
          <p className="text-xs font-semibold tracking-wider text-white/80">Crête &amp; Foulée · Création de profil</p>
          <h1 className="font-display mt-1 text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
            Configure ton coureur
          </h1>
        </div>
      </section>

      <form onSubmit={handleSubmit} className="mx-auto max-w-5xl px-4 pb-28 pt-6 sm:px-8">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left column: Identity + Mental + Physical */}
          <div className="space-y-6 lg:col-span-7">
            {/* Identity */}
            <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5 sm:p-6">
              <div className="mb-4 flex items-center gap-2.5">
                <User className="h-5 w-5 text-[#d9532f]" />
                <h2 className="font-display text-2xl font-bold tracking-tight">Identité</h2>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="runner-name" className="mb-1.5 block text-sm font-medium text-[#2b353c]">
                    Nom du personnage
                  </label>
                  <input
                    id="runner-name"
                    type="text"
                    maxLength={24}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setError(null);
                    }}
                    placeholder="Ex. Camille, Théo…"
                    className="min-h-[44px] w-full rounded-xl border border-[#cbd3d9] bg-[#f8f9fa] px-3.5 text-base font-medium text-[#11171a] outline-none transition focus:border-[#d9532f] focus:bg-white"
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-sm font-medium text-[#2b353c]">Sexe</span>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#eef1f3] p-1">
                    {([
                      { id: 'homme', label: 'Homme' },
                      { id: 'femme', label: 'Femme' },
                      { id: 'autre', label: 'Autre' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSex(opt.id)}
                        className={`min-h-[36px] rounded-lg text-sm font-semibold transition whitespace-nowrap ${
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

            {/* Mental (20 pts) */}
            <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">Mentales</h2>
                  <p className="text-xs text-[#556068]">Max {MENTAL_MAX_TOTAL} points au total · 20 par jauge</p>
                </div>
                <span className="font-mono-num text-sm font-bold text-[#11171a]">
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

            {/* Physical (20 pts) */}
            <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">Physiques</h2>
                  <p className="text-xs text-[#556068]">Max {PHYSICAL_MAX_TOTAL} points au total · 20 par jauge</p>
                </div>
                <span className="font-mono-num text-sm font-bold text-[#11171a]">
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

            {/* Terrains (60 pts) */}
            <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">Terrains préférés</h2>
                  <p className="text-xs text-[#556068]">
                    Plus le score est élevé, moins le terrain consomme d’énergie
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleResetStats}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#d5dce0] px-2.5 text-xs font-semibold text-[#2b353c] transition hover:bg-[#f4f5f6] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Réinitialiser
                  </button>
                  <span className="font-mono-num text-sm font-bold text-[#11171a]">
                    {terrainUsed}/{TERRAIN_MAX_TOTAL} pts
                  </span>
                </div>
              </div>
              <div className="divide-y divide-[#eef1f3]">
                {(Object.keys(TERRAIN_META) as TerrainType[]).map((key) => (
                  <StatStepperRow
                    key={key}
                    label={TERRAIN_META[key].label}
                    colorSwatch={TERRAIN_META[key].color}
                    value={terrains[key]}
                    canAdd={terrainUsed < TERRAIN_MAX_TOTAL && terrains[key] < STAT_MAX_SINGLE}
                    onDecrement={() => updateTerrain(key, -1)}
                    onIncrement={() => updateTerrain(key, 1)}
                  />
                ))}
              </div>
            </section>
          </div>

          {/* Right column: Starting Equipment (100€) */}
          <div className="lg:col-span-5">
            <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5 sm:p-6 lg:sticky lg:top-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-5 w-5 text-[#1f5c43]" />
                  <h2 className="font-display text-2xl font-bold tracking-tight">Matériel de départ</h2>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-medium text-[#556068]">Budget restant</p>
                  <p className="font-mono-num text-xl font-bold text-[#1f5c43]">{draftState.money} €</p>
                </div>
              </div>
              <p className="mb-4 text-xs leading-relaxed text-[#556068]">
                Tu disposes de {STARTING_MONEY} € au départ. Les équipements plus chers pourront être achetés dans la boutique après tes premières courses.
              </p>

              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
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
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                        owned
                          ? 'border-[#1f5c43]/40 bg-[#1f5c43]/5'
                          : 'border-[#e5e8eb] bg-[#fafbfc]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[#11171a]">{item.name}</span>
                          {qty > 0 && (
                            <span className="font-mono-num text-xs font-bold text-[#1f5c43]">×{qty}</span>
                          )}
                        </div>
                        <p className="text-xs text-[#556068]">{item.effectLabel}</p>
                      </div>

                      <button
                        type="button"
                        disabled={owned || !canAfford}
                        onClick={() => handleBuy(item.id)}
                        className={`min-h-[40px] shrink-0 rounded-lg px-3 text-xs font-bold transition whitespace-nowrap ${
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

              {error && (
                <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#d9532f] px-5 text-base font-bold text-white shadow-sm transition hover:bg-[#b8401f] active:scale-[0.99]"
              >
                <Sparkles className="h-4 w-4" />
                Valider mon coureur
                <ArrowRight className="h-4 w-4" />
              </button>
            </section>
          </div>
        </div>
      </form>
    </div>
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
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {colorSwatch && (
            <span
              className="h-3 w-3 shrink-0 rounded-sm border border-black/15"
              style={{ backgroundColor: colorSwatch }}
              aria-hidden="true"
            />
          )}
          <span className="truncate text-sm font-semibold text-[#11171a]">{label}</span>
        </div>
        {hint && <p className="mt-0.5 text-xs text-[#5e6a72]">{hint}</p>}
        <div className="mt-2 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-[#e9ecef]">
          <div
            className="h-full rounded-full bg-[#1f5c43] transition-[width] duration-150"
            style={{ width: `${(value / STAT_MAX_SINGLE) * 100}%` }}
          />
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          aria-label={`Diminuer ${label}`}
          disabled={value <= 0}
          onClick={onDecrement}
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#cfd6db] bg-white text-[#11171a] transition hover:bg-[#f4f5f6] disabled:opacity-35"
        >
          <Minus className="h-4 w-4" />
        </button>
        <span className="font-mono-num w-6 text-center text-sm font-bold text-[#11171a]">{value}</span>
        <button
          type="button"
          aria-label={`Augmenter ${label}`}
          disabled={!canAdd}
          onClick={onIncrement}
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#11171a] bg-[#11171a] text-white transition hover:bg-[#2b353c] disabled:border-[#cfd6db] disabled:bg-[#e9ecef] disabled:text-[#7a868e]"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
