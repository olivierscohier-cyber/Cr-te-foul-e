import { useState } from 'react';
import { Check, Droplets, Footprints, Headphones, Package, Tag, Watch, Zap } from 'lucide-react';
import { EQUIPMENT_CATALOG } from '../game/catalog';
import { buyEquipment, getSellPrice, sellEquipment } from '../game/rules';
import { soundEngine } from '../game/audio';
import type { EquipmentCategory, EquipmentItem, SaveState } from '../game/types';

interface GearShopProps {
  state: SaveState;
  onUpdateState: (next: SaveState) => void;
}

const CATEGORIES: { id: EquipmentCategory; label: string }[] = [
  { id: 'chaussures', label: 'Chaussures' },
  { id: 'hydratation', label: 'Hydratation' },
  { id: 'alimentation', label: 'Alimentation' },
  { id: 'accessoire', label: 'Tech' },
];

export function GearShop({ state, onUpdateState }: GearShopProps) {
  const [category, setCategory] = useState<EquipmentCategory>('chaussures');
  const [feedback, setFeedback] = useState<string | null>(null);

  const items = EQUIPMENT_CATALOG.filter((item) => item.category === category);

  const notify = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((cur) => (cur === msg ? null : cur)), 2400);
  };

  const handleBuy = (item: EquipmentItem, qty = 1) => {
    const res = buyEquipment(state, item.id, qty);
    if (!res.ok) {
      notify(res.message ?? 'Achat impossible');
      return;
    }
    soundEngine.playClick();
    onUpdateState(res.state);
    notify(`${item.name} ajouté${qty > 1 ? ` (×${qty})` : ''}`);
  };

  const handleSell = (item: EquipmentItem) => {
    const res = sellEquipment(state, item.id, 1);
    if (!res.ok) {
      notify(res.message ?? 'Vente impossible');
      return;
    }
    soundEngine.playClick();
    onUpdateState(res.state);
    notify(`${item.name} revendu (+${res.earned} €)`);
  };

  const handleEquip = (item: EquipmentItem) => {
    soundEngine.playClick();
    if (item.category === 'chaussures') {
      onUpdateState({
        ...state,
        inventory: { ...state.inventory, equippedShoesId: item.id },
      });
      notify(`${item.name} équipé`);
    } else if (item.category === 'hydratation') {
      onUpdateState({
        ...state,
        inventory: { ...state.inventory, equippedHydrationId: item.id },
      });
      notify(`${item.name} équipé`);
    }
  };

  const renderIcon = (item: EquipmentItem) => {
    if (item.category === 'chaussures') return <Footprints className="h-4 w-4 text-[#d9532f]" />;
    if (item.category === 'hydratation') return <Droplets className="h-4 w-4 text-[#2b6787]" />;
    if (item.category === 'alimentation') return <Zap className="h-4 w-4 text-[#c98617]" />;
    if (item.id === 'acc_headphones') return <Headphones className="h-4 w-4 text-[#11171a]" />;
    if (item.id === 'acc_gps_watch') return <Watch className="h-4 w-4 text-[#1f5c43]" />;
    return <Package className="h-4 w-4 text-[#2b353c]" />;
  };

  return (
    <div className="space-y-3 landscape-short:space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#11171a] landscape-short:text-xl">
            Boutique &amp; Revente
          </h2>
          <p className="text-xs text-[#556068] hidden sm:inline landscape-short:inline">
            Revente à 50% du prix d’achat
          </p>
        </div>

        {/* Category tabs inline on desktop/landscape, full width below on mobile portrait */}
        <div className="flex w-full gap-1 overflow-x-auto rounded-xl bg-[#e6eaed] p-1 sm:w-auto landscape-short:w-auto no-scrollbar">
          {CATEGORIES.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`min-h-[36px] landscape-short:min-h-[32px] flex-1 sm:flex-initial rounded-lg px-3 text-xs font-bold transition whitespace-nowrap shrink-0 ${
                category === tab.id
                  ? 'bg-white text-[#11171a] shadow-sm'
                  : 'text-[#556068] hover:text-[#11171a]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl bg-[#11171a] px-3.5 py-2 text-xs font-semibold text-white">
          {feedback}
        </div>
      )}

      {/* Dense responsive gear grid */}
      <div className="grid gap-2.5 sm:grid-cols-2 landscape-short:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => {
          const isConsumable = item.category === 'alimentation';
          const owned = !isConsumable && state.inventory.ownedGearIds.includes(item.id);
          const equipped =
            (item.category === 'chaussures' && state.inventory.equippedShoesId === item.id) ||
            (item.category === 'hydratation' && state.inventory.equippedHydrationId === item.id) ||
            (item.id === 'acc_headphones' && state.inventory.hasHeadphones) ||
            (item.id === 'acc_gps_watch' && state.inventory.hasGpsWatch);
          const qty =
            item.id === 'nutri_powder'
              ? state.inventory.powderCount
              : item.id === 'nutri_gel'
                ? state.inventory.gelCount
                : 0;
          const sellPrice = getSellPrice(item);
          const canAfford = state.money >= item.price;

          return (
            <article
              key={item.id}
              className="flex flex-col justify-between rounded-2xl border border-[#dfe4e8] bg-white p-3.5 landscape-short:p-3 transition hover:border-[#c2cbd1]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f1f4f6]">
                      {renderIcon(item)}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-[#11171a]">{item.name}</h3>
                      <p className="truncate text-[11px] font-semibold text-[#1f5c43]">
                        {item.effectLabel}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono-num text-sm font-bold text-[#11171a] whitespace-nowrap">
                    {item.price} €
                  </span>
                </div>
                <p className="mt-2 line-clamp-2 text-xs leading-snug text-[#556068]">
                  {item.description}
                </p>
                {isConsumable && (
                  <p className="mt-1.5 font-mono-num text-[11px] font-semibold text-[#2b353c]">
                    En stock : {qty}
                  </p>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#eef1f3] pt-2.5">
                {isConsumable ? (
                  <>
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => handleBuy(item, 1)}
                      className="min-h-[38px] flex-1 rounded-lg bg-[#11171a] px-2.5 text-xs font-bold text-white transition hover:bg-[#2b353c] disabled:bg-[#dfe4e8] disabled:text-[#7a868e] whitespace-nowrap"
                    >
                      ×1 ({item.price} €)
                    </button>
                    <button
                      type="button"
                      disabled={state.money < item.price * 5}
                      onClick={() => handleBuy(item, 5)}
                      className="min-h-[38px] rounded-lg border border-[#11171a] px-2.5 text-xs font-bold text-[#11171a] transition hover:bg-[#f4f5f6] disabled:border-[#d5dce0] disabled:text-[#8c969e] whitespace-nowrap"
                    >
                      ×5 ({item.price * 5} €)
                    </button>
                    {qty > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSell(item)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#d5dce0] px-2.5 text-xs font-semibold text-[#556068] transition hover:border-red-300 hover:text-red-700 whitespace-nowrap"
                      >
                        <Tag className="h-3 w-3" />+{sellPrice} €
                      </button>
                    )}
                  </>
                ) : owned ? (
                  <>
                    {equipped ? (
                      <span className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#1f5c43]/10 px-2.5 text-xs font-bold text-[#1f5c43]">
                        <Check className="h-3.5 w-3.5" /> Équipé
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleEquip(item)}
                        className="min-h-[38px] flex-1 rounded-lg bg-[#1f5c43] px-2.5 text-xs font-bold text-white transition hover:bg-[#164532] whitespace-nowrap"
                      >
                        Équiper
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSell(item)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#d5dce0] px-2.5 text-xs font-semibold text-[#556068] transition hover:border-red-300 hover:text-red-700 whitespace-nowrap"
                    >
                      <Tag className="h-3 w-3" />+{sellPrice} €
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => handleBuy(item, 1)}
                    className="min-h-[38px] w-full rounded-lg bg-[#11171a] px-3 text-xs font-bold text-white transition hover:bg-[#2b353c] disabled:bg-[#dfe4e8] disabled:text-[#7a868e]"
                  >
                    {canAfford ? `Acheter · ${item.price} €` : `Solde insuffisant (${item.price} €)`}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
