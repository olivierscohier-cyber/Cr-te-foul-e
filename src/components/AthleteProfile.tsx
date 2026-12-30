import { useState } from 'react';
import { Award, Plus, RotateCcw, Ticket, Trophy } from 'lucide-react';
import {
  MENTAL_META,
  PHYSICAL_META,
  STAT_MAX_SINGLE,
  TERRAIN_META,
  TICKET_SELL_PRICE,
  getEquipmentById,
} from '../game/catalog';
import { formatRaceTime, getStatUpgradeCost, sellTickets, upgradeStat } from '../game/rules';
import { soundEngine } from '../game/audio';
import type { MentalStatKey, PhysicalStatKey, SaveState, Sex, TerrainType } from '../game/types';

interface AthleteProfileProps {
  state: SaveState;
  onUpdateState: (next: SaveState) => void;
  onResetCharacter: () => void;
}

type ProfileSubTab = 'stats' | 'terrains' | 'history';

export function AthleteProfile({ state, onUpdateState, onResetCharacter }: AthleteProfileProps) {
  const [subTab, setSubTab] = useState<ProfileSubTab>('stats');
  const [message, setMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const char = state.character;
  if (!char) return null;

  const notify = (msg: string) => {
    setMessage(msg);
    window.setTimeout(() => setMessage((cur) => (cur === msg ? null : cur)), 2400);
  };

  const handleUpgrade = (group: 'mental' | 'physical' | 'terrains', key: string, label: string) => {
    const res = upgradeStat(state, group, key);
    if (!res.ok) {
      notify(res.message ?? 'Amélioration impossible');
      return;
    }
    soundEngine.playClick();
    onUpdateState(res.state);
    notify(`${label} amélioré !`);
  };

  const handleSellTicket = () => {
    const res = sellTickets(state, 1);
    if (!res.ok) {
      notify(res.message ?? 'Aucun ticket');
      return;
    }
    soundEngine.playClick();
    onUpdateState(res.state);
    notify(`1 ticket revendu (+${TICKET_SELL_PRICE} €)`);
  };

  const handleChangeSex = (nextSex: Sex) => {
    if (char.sex === nextSex) return;
    soundEngine.playClick();
    onUpdateState({
      ...state,
      character: {
        ...char,
        sex: nextSex,
      },
    });
    notify(`Modèle 3D : ${nextSex === 'femme' ? 'Femme (_female)' : 'Homme (_male)'}`);
  };

  const equippedShoes = getEquipmentById(state.inventory.equippedShoesId);
  const equippedHydro = getEquipmentById(state.inventory.equippedHydrationId);

  return (
    <div className="space-y-3 landscape-short:space-y-2">
      {/* Compact Athlete Summary Row */}
      <section className="rounded-2xl border border-[#dfe4e8] bg-white px-4 py-3 landscape-short:py-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#11171a] sm:text-3xl landscape-short:text-xl">
                {char.name}
              </h2>
              <span className="text-xs font-medium text-[#556068]">
                {char.sex === 'femme' ? 'Coureuse' : char.sex === 'homme' ? 'Coureur' : 'Athlète'} ·{' '}
                {state.history.length} course{state.history.length > 1 ? 's' : ''}
              </span>
            </div>
            <p className="truncate text-[11px] text-[#556068]">
              {equippedShoes ? equippedShoes.name : 'Chaussures de base'} ·{' '}
              {equippedHydro ? equippedHydro.name : 'Sans flasque'}
              {state.inventory.hasHeadphones ? ' · Écouteurs' : ''}
              {state.inventory.hasGpsWatch ? ' · Montre GPS' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              className="inline-flex items-center rounded-lg border border-[#cfd6db] bg-[#f4f5f6] p-0.5"
              role="group"
              aria-label="Modèle coureur"
            >
              <button
                type="button"
                data-testid="profile-gender-homme"
                onClick={() => handleChangeSex('homme')}
                className={`min-h-[30px] rounded-md px-2.5 text-xs font-bold transition ${
                  char.sex !== 'femme'
                    ? 'bg-[#11171a] text-white shadow-sm'
                    : 'text-[#556068] hover:text-[#11171a]'
                }`}
              >
                Homme
              </button>
              <button
                type="button"
                data-testid="profile-gender-femme"
                onClick={() => handleChangeSex('femme')}
                className={`min-h-[30px] rounded-md px-2.5 text-xs font-bold transition ${
                  char.sex === 'femme'
                    ? 'bg-[#d9532f] text-white shadow-sm'
                    : 'text-[#556068] hover:text-[#11171a]'
                }`}
              >
                Femme
              </button>
            </div>
            <span className="font-mono-num inline-flex items-center gap-1 rounded-lg bg-[#f4f5f6] px-2.5 py-1.5 text-sm font-bold text-[#d9532f]">
              <Ticket className="h-4 w-4" />
              {state.tickets} tkt
            </span>
            <button
              type="button"
              disabled={state.tickets < 1}
              onClick={handleSellTicket}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#cfd6db] bg-white px-2.5 text-xs font-bold text-[#11171a] transition hover:bg-[#f4f5f6] disabled:opacity-40 whitespace-nowrap"
            >
              Vendre 1 (+{TICKET_SELL_PRICE} €)
            </button>
          </div>
        </div>
      </section>

      {/* Segmented Sub-Tabs so each section fits cleanly in 1 viewport */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#e6eaed] p-1">
        {(
          [
            { id: 'stats', label: 'Attributs' },
            { id: 'terrains', label: 'Terrains (7)' },
            { id: 'history', label: `Palmarès (${state.history.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`min-h-[36px] landscape-short:min-h-[32px] rounded-lg px-2 text-xs font-bold transition whitespace-nowrap ${
              subTab === t.id
                ? 'bg-white text-[#11171a] shadow-sm'
                : 'text-[#556068] hover:text-[#11171a]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {message && (
        <div className="rounded-xl bg-[#11171a] px-3.5 py-2 text-xs font-semibold text-white">
          {message}
        </div>
      )}

      {/* TAB 1: MENTAL + PHYSICAL SIDE-BY-SIDE */}
      {subTab === 'stats' && (
        <div className="grid gap-3 sm:grid-cols-2 landscape-short:grid-cols-2">
          <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4 landscape-short:p-3">
            <h3 className="font-display mb-1.5 text-xl font-bold tracking-tight">Mentales</h3>
            <div className="divide-y divide-[#eef1f3]">
              {(Object.keys(MENTAL_META) as MentalStatKey[]).map((key) => (
                <UpgradeRow
                  key={key}
                  label={MENTAL_META[key].label}
                  value={char.mental[key]}
                  tickets={state.tickets}
                  onUpgrade={() => handleUpgrade('mental', key, MENTAL_META[key].label)}
                />
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4 landscape-short:p-3">
            <h3 className="font-display mb-1.5 text-xl font-bold tracking-tight">Physiques</h3>
            <div className="divide-y divide-[#eef1f3]">
              {(Object.keys(PHYSICAL_META) as PhysicalStatKey[]).map((key) => (
                <UpgradeRow
                  key={key}
                  label={PHYSICAL_META[key].label}
                  value={char.physical[key]}
                  tickets={state.tickets}
                  onUpgrade={() => handleUpgrade('physical', key, PHYSICAL_META[key].label)}
                />
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ALL 7 TERRAINS IN 2-COLUMN COMPACT GRID */}
      {subTab === 'terrains' && (
        <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4 landscape-short:p-3">
          <h3 className="font-display mb-1.5 text-xl font-bold tracking-tight">Terrains préférés</h3>
          <div className="grid gap-x-5 divide-y divide-[#eef1f3] sm:grid-cols-2 sm:divide-y-0 landscape-short:grid-cols-2 landscape-short:divide-y-0">
            {(Object.keys(TERRAIN_META) as TerrainType[]).map((key) => (
              <div
                key={key}
                className="sm:border-b sm:border-[#eef1f3] landscape-short:border-b landscape-short:border-[#eef1f3]"
              >
                <UpgradeRow
                  label={TERRAIN_META[key].label}
                  value={char.terrains[key]}
                  colorSwatch={TERRAIN_META[key].color}
                  tickets={state.tickets}
                  onUpgrade={() => handleUpgrade('terrains', key, TERRAIN_META[key].label)}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 3: HISTORY + RESET */}
      {subTab === 'history' && (
        <div className="space-y-3">
          <section className="rounded-2xl border border-[#dfe4e8] bg-white p-3.5 sm:p-4">
            <div className="mb-2 flex items-center gap-2">
              <Trophy className="h-4 w-4 text-[#c98617]" />
              <h3 className="font-display text-xl font-bold tracking-tight">Historique des courses</h3>
            </div>
            {state.history.length === 0 ? (
              <p className="py-3 text-xs sm:text-sm text-[#556068]">
                Aucune course terminée pour l’instant. Lance la Course du Village pour ouvrir ton palmarès !
              </p>
            ) : (
              <div className="max-h-[260px] overflow-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-[#e5e8eb] text-[11px] font-semibold text-[#556068]">
                    <tr>
                      <th className="py-1.5 pr-3">Course</th>
                      <th className="py-1.5 pr-3">Place</th>
                      <th className="py-1.5 pr-3">Temps</th>
                      <th className="py-1.5 text-right">Gains</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f3f5]">
                    {state.history.slice(0, 12).map((rec, i) => (
                      <tr key={`${rec.raceId}-${i}`}>
                        <td className="py-2 pr-3 font-semibold text-[#11171a]">{rec.raceName}</td>
                        <td className="font-mono-num py-2 pr-3 font-bold text-[#2b353c]">
                          {rec.position === 1 && <Award className="mr-1 inline h-3.5 w-3.5 text-[#c98617]" />}
                          {rec.position}e / {rec.totalParticipants}
                        </td>
                        <td className="font-mono-num py-2 pr-3 text-[#556068]">
                          {formatRaceTime(rec.timeSeconds)}
                        </td>
                        <td className="font-mono-num py-2 text-right font-semibold text-[#1f5c43]">
                          {rec.earnedMoney > 0 || rec.earnedTickets > 0
                            ? `+${rec.earnedMoney} € · +${rec.earnedTickets} tkt`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="flex justify-end">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#d5dce0] bg-white px-3.5 text-xs font-semibold text-[#556068] transition hover:border-red-300 hover:text-red-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Recommencer un nouveau coureur
              </button>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5">
                <span className="text-xs font-semibold text-red-800">Effacer la progression ?</span>
                <button
                  type="button"
                  onClick={onResetCharacter}
                  className="min-h-[32px] rounded-lg bg-red-700 px-3 text-xs font-bold text-white"
                >
                  Confirmer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[32px] rounded-lg bg-white px-3 text-xs font-semibold text-[#2b353c]"
                >
                  Annuler
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface UpgradeRowProps {
  label: string;
  value: number;
  colorSwatch?: string;
  tickets: number;
  onUpgrade: () => void;
}

function UpgradeRow({ label, value, colorSwatch, tickets, onUpgrade }: UpgradeRowProps) {
  const cost = getStatUpgradeCost(value);
  const maxed = value >= STAT_MAX_SINGLE;
  const canAfford = tickets >= cost;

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
          <span className="font-mono-num text-[11px] font-bold text-[#556068]">{value}/20</span>
        </div>
        <div className="mt-1 h-1.5 w-full max-w-[170px] overflow-hidden rounded-full bg-[#e9ecef]">
          <div
            className="h-full rounded-full bg-[#1f5c43] transition-[width] duration-150"
            style={{ width: `${(value / STAT_MAX_SINGLE) * 100}%` }}
          />
        </div>
      </div>

      <button
        type="button"
        disabled={maxed || !canAfford}
        onClick={onUpgrade}
        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[#11171a] px-2.5 text-xs font-bold text-white transition hover:bg-[#2b353c] disabled:bg-[#e5e8eb] disabled:text-[#7a868e] whitespace-nowrap"
      >
        {maxed ? (
          'Max'
        ) : (
          <>
            <Plus className="h-3 w-3" />
            {cost} tkt
          </>
        )}
      </button>
    </div>
  );
}
