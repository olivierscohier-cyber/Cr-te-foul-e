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
import type { MentalStatKey, PhysicalStatKey, SaveState, TerrainType } from '../game/types';

interface AthleteProfileProps {
  state: SaveState;
  onUpdateState: (next: SaveState) => void;
  onResetCharacter: () => void;
}

export function AthleteProfile({ state, onUpdateState, onResetCharacter }: AthleteProfileProps) {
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

  const equippedShoes = getEquipmentById(state.inventory.equippedShoesId);
  const equippedHydro = getEquipmentById(state.inventory.equippedHydrationId);

  return (
    <div className="space-y-6">
      {/* Athlete summary banner */}
      <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#556068]">
              {char.sex === 'femme' ? 'Coureuse' : char.sex === 'homme' ? 'Coureur' : 'Athlète'}
              {' · '}
              {state.history.length} course{state.history.length > 1 ? 's' : ''} terminée{state.history.length > 1 ? 's' : ''}
            </p>
            <h2 className="font-display text-4xl font-extrabold tracking-tight text-[#11171a]">
              {char.name}
            </h2>
            <p className="mt-1 text-xs text-[#556068]">
              {equippedShoes ? equippedShoes.name : 'Chaussures de base'}
              {' · '}
              {equippedHydro ? equippedHydro.name : 'Sans flasque'}
              {state.inventory.hasHeadphones ? ' · Écouteurs' : ''}
              {state.inventory.hasGpsWatch ? ' · Montre GPS' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl bg-[#f4f5f6] px-4 py-2.5 text-right">
              <p className="text-[11px] font-medium text-[#556068]">Tickets (XP)</p>
              <p className="font-mono-num text-2xl font-bold text-[#d9532f]">{state.tickets}</p>
            </div>
            <button
              type="button"
              disabled={state.tickets < 1}
              onClick={handleSellTicket}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#cfd6db] bg-white px-3.5 text-xs font-bold text-[#11171a] transition hover:bg-[#f4f5f6] disabled:opacity-40 whitespace-nowrap"
            >
              <Ticket className="h-4 w-4 text-[#d9532f]" />
              Vendre 1 ticket (+{TICKET_SELL_PRICE} €)
            </button>
          </div>
        </div>
      </section>

      {message && (
        <div className="rounded-xl bg-[#11171a] px-4 py-2.5 text-sm font-medium text-white">
          {message}
        </div>
      )}

      {/* Upgrade sections */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5">
            <h3 className="font-display mb-3 text-2xl font-bold tracking-tight">Mentales</h3>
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

          <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5">
            <h3 className="font-display mb-3 text-2xl font-bold tracking-tight">Physiques</h3>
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

        <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5">
          <h3 className="font-display mb-3 text-2xl font-bold tracking-tight">Terrains préférés</h3>
          <div className="divide-y divide-[#eef1f3]">
            {(Object.keys(TERRAIN_META) as TerrainType[]).map((key) => (
              <UpgradeRow
                key={key}
                label={TERRAIN_META[key].label}
                value={char.terrains[key]}
                colorSwatch={TERRAIN_META[key].color}
                tickets={state.tickets}
                onUpgrade={() => handleUpgrade('terrains', key, TERRAIN_META[key].label)}
              />
            ))}
          </div>
        </section>
      </div>

      {/* Race history */}
      <section className="rounded-2xl border border-[#dfe4e8] bg-white p-5 sm:p-6">
        <div className="mb-3 flex items-center gap-2">
          <Trophy className="h-5 w-5 text-[#c98617]" />
          <h3 className="font-display text-2xl font-bold tracking-tight">Historique des courses</h3>
        </div>
        {state.history.length === 0 ? (
          <p className="py-4 text-sm text-[#556068]">
            Aucune course terminée pour l’instant. Lance la Course du Village pour ouvrir ton palmarès !
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e5e8eb] text-xs font-semibold text-[#556068]">
                <tr>
                  <th className="py-2 pr-4">Course</th>
                  <th className="py-2 pr-4">Classement</th>
                  <th className="py-2 pr-4">Temps</th>
                  <th className="py-2 text-right">Gains</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f3f5]">
                {state.history.slice(0, 12).map((rec, i) => (
                  <tr key={`${rec.raceId}-${i}`}>
                    <td className="py-2.5 pr-4 font-semibold text-[#11171a]">{rec.raceName}</td>
                    <td className="font-mono-num py-2.5 pr-4 font-bold text-[#2b353c]">
                      {rec.position === 1 && <Award className="mr-1 inline h-4 w-4 text-[#c98617]" />}
                      {rec.position}e / {rec.totalParticipants}
                    </td>
                    <td className="font-mono-num py-2.5 pr-4 text-[#556068]">
                      {formatRaceTime(rec.timeSeconds)}
                    </td>
                    <td className="font-mono-num py-2.5 text-right font-semibold text-[#1f5c43]">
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

      {/* Reset option */}
      <div className="flex justify-end">
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#d5dce0] px-4 text-xs font-semibold text-[#556068] transition hover:border-red-300 hover:text-red-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Recommencer un nouveau coureur
          </button>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2">
            <span className="text-xs font-semibold text-red-800">Effacer la progression ?</span>
            <button
              type="button"
              onClick={onResetCharacter}
              className="min-h-[34px] rounded-lg bg-red-700 px-3 text-xs font-bold text-white"
            >
              Confirmer
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="min-h-[34px] rounded-lg bg-white px-3 text-xs font-semibold text-[#2b353c]"
            >
              Annuler
            </button>
          </div>
        )}
      </div>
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
          <span className="font-mono-num text-xs font-bold text-[#556068]">{value}/20</span>
        </div>
        <div className="mt-1.5 h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-[#e9ecef]">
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
        className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg bg-[#11171a] px-3 text-xs font-bold text-white transition hover:bg-[#2b353c] disabled:bg-[#e5e8eb] disabled:text-[#7a868e] whitespace-nowrap"
      >
        {maxed ? (
          'Max'
        ) : (
          <>
            <Plus className="h-3.5 w-3.5" />
            {cost} tkt
          </>
        )}
      </button>
    </div>
  );
}
