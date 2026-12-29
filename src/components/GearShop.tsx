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
    if (item.category === 'chaussures') return <Footprints className="h-5 w-5 text-[#d9532f]" />;
    if (item.category === 'hydratation') return <Droplets className="h-5 w-5 text-[#2b6787]" />;
    if (item.category === 'alimentation') return <Zap className="h-5 w-5 text-[#c98617]" />;
    if (item.id === 'acc_headphones') return <Headphones className="h-5 w-5 text-[#11171a]" />;
    if (item.id === 'acc_gps_watch') return <Watch className="h-5 w-5 text-[#1f5c43]" />;
    return <Package className="h-5 w-5 text-[#2b353c]" />;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#11171a]">Boutique &amp; Revente</h2>
          <p className="text-sm text-[#556068]">Équipe-toi pour les longs cols ou revends à moitié prix</p>
        </div>
        <div className="text-right">
          <span className="text-xs font-medium text-[#556068]">Solde disponible</span>
          <p className="font-mono-num text-2xl font-bold text-[#1f5c43]">{state.money} €</p>
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex gap-1.5 overflow-x-auto rounded-xl bg-[#e6eaed] p-1">
        {CATEGORIES.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategory(tab.id)}
            className={`min-h-[40px] flex-1 rounded-lg px-3 text-sm font-semibold transition whitespace-nowrap shrink-0 ${
              category === tab.id
                ? 'bg-white text-[#11171a] shadow-sm'
                : 'text-[#556068] hover:text-[#11171a]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="rounded-xl bg-[#11171a] px-4 py-2.5 text-sm font-medium text-white">
          {feedback}
        </div>
      )}

      {/* Gear grid */}
      <div className="grid gap-4 md:grid-cols-2">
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
              className="flex flex-col justify-between rounded-2xl border border-[#dfe4e8] bg-white p-5 transition hover:border-[#c2cbd1]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#f1f4f6]">
                      {renderIcon(item)}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#11171a]">{item.name}</h3>
                      <p className="text-xs font-medium text-[#1f5c43]">{item.effectLabel}</p>
                    </div>
                  </div>
                  <span className="font-mono-num text-lg font-bold text-[#11171a] whitespace-nowrap">
                    {item.price} €
                  </span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[#556068]">{item.description}</p>
                {isConsumable && (
                  <p className="mt-2 font-mono-num text-xs font-semibold text-[#2b353c]">
                    En stock : {qty}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#eef1f3] pt-3.5">
                {isConsumable ? (
                  <>
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => handleBuy(item, 1)}
                      className="min-h-[42px] flex-1 rounded-xl bg-[#11171a] px-3 text-xs font-bold text-white transition hover:bg-[#2b353c] disabled:bg-[#dfe4e8] disabled:text-[#7a868e] whitespace-nowrap"
                    >
                      Acheter ×1 ({item.price} €)
                    </button>
                    <button
                      type="button"
                      disabled={state.money < item.price * 5}
                      onClick={() => handleBuy(item, 5)}
                      className="min-h-[42px] rounded-xl border border-[#11171a] px-3 text-xs font-bold text-[#11171a] transition hover:bg-[#f4f5f6] disabled:border-[#d5dce0] disabled:text-[#8c969e] whitespace-nowrap"
                    >
                      ×5 ({item.price * 5} €)
                    </button>
                    {qty > 0 && (
                      <button
                        type="button"
                        onClick={() => handleSell(item)}
                        className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-[#d5dce0] px-3 text-xs font-semibold text-[#556068] transition hover:border-red-300 hover:text-red-700 whitespace-nowrap"
                      >
                        <Tag className="h-3.5 w-3.5" />
                        Vendre +{sellPrice} €
                      </button>
                    )}
                  </>
                ) : owned ? (
                  <>
                    {equipped ? (
                      <span className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1f5c43]/10 px-3 text-xs font-bold text-[#1f5c43]">
                        <Check className="h-4 w-4" /> Équipé
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleEquip(item)}
                        className="min-h-[42px] flex-1 rounded-xl bg-[#1f5c43] px-3 text-xs font-bold text-white transition hover:bg-[#164532] whitespace-nowrap"
                      >
                        Équiper
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSell(item)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#d5dce0] px-3 text-xs font-semibold text-[#556068] transition hover:border-red-300 hover:text-red-700 whitespace-nowrap"
                    >
                      <Tag className="h-3.5 w-3.5" />
                      Revendre (+{sellPrice} €)
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => handleBuy(item, 1)}
                    className="min-h-[42px] w-full rounded-xl bg-[#11171a] px-4 text-sm font-bold text-white transition hover:bg-[#2b353c] disabled:bg-[#dfe4e8] disabled:text-[#7a868e]"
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
