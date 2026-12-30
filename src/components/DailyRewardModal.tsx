import { useState } from 'react';
import { Gift, Mountain, ShoppingBag, Ticket, X, Zap } from 'lucide-react';
import { getEquipmentById, getRaceById } from '../game/catalog';
import { canClaimDailyReward, rollDailyReward } from '../game/rules';
import { soundEngine } from '../game/audio';
import type { DailyRewardGrant, SaveState } from '../game/types';

interface DailyRewardModalProps {
  state: SaveState;
  onClaim: (grant: DailyRewardGrant) => void;
  onClose: () => void;
}

export function DailyRewardModal({ state, onClaim, onClose }: DailyRewardModalProps) {
  const claimable = canClaimDailyReward(state);
  const [stage, setStage] = useState<'ready' | 'opened'>(claimable ? 'ready' : 'opened');
  const [grant, setGrant] = useState<DailyRewardGrant | null>(null);

  const handleOpen = () => {
    if (!claimable) return;
    soundEngine.playFinish(true);
    const rolled = rollDailyReward(state);
    setGrant(rolled);
    setStage('opened');
    onClaim(rolled);
  };

  const giftedItem = grant?.itemId ? getEquipmentById(grant.itemId) : undefined;
  const giftedRace = grant?.freeRaceId ? getRaceById(grant.freeRaceId) : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#11171a]/75 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Récompense quotidienne"
    >
      <div className="animate-reward-pop relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 text-center shadow-2xl landscape-short:max-w-lg landscape-short:p-4">
        <button
          type="button"
          aria-label="Fermer"
          onClick={onClose}
          className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-[#556068] transition hover:bg-[#f4f5f6] hover:text-[#11171a]"
        >
          <X className="h-5 w-5" />
        </button>

        <p className="text-xs font-semibold tracking-wider text-[#d9532f]">
          Série actuelle : {state.dailyReward.streak} jour{state.dailyReward.streak > 1 ? 's' : ''}
        </p>
        <h2 className="font-display mt-0.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#11171a]">
          Récompense quotidienne
        </h2>

        {!claimable && !grant ? (
          <div className="my-4 space-y-3">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#f1f4f6]">
              <Gift className="h-8 w-8 text-[#7a868e]" />
            </div>
            <p className="text-xs sm:text-sm text-[#556068]">
              Tu as déjà récupéré ta récompense aujourd’hui. Reviens demain pour améliorer ta série et débloquer de plus gros coffres !
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] w-full rounded-xl bg-[#11171a] text-sm font-bold text-white"
            >
              Retour aux courses
            </button>
          </div>
        ) : stage === 'ready' ? (
          <div className="my-4 space-y-3.5">
            <div className="animate-gentle-float mx-auto grid max-w-xs grid-cols-3 gap-2.5 py-1">
              <div className="flex flex-col items-center gap-1 rounded-2xl border border-[#e5e8eb] bg-[#fafbfc] p-2.5">
                <Zap className="h-7 w-7 text-[#c98617]" />
                <span className="text-[11px] font-semibold text-[#2b353c]">Boîte Gel</span>
              </div>
              <div className="flex flex-col items-center gap-1 rounded-2xl border border-[#e5e8eb] bg-[#fafbfc] p-2.5">
                <ShoppingBag className="h-7 w-7 text-[#1f5c43]" />
                <span className="text-[11px] font-semibold text-[#2b353c]">Sac Jogging</span>
              </div>
              <div className="flex flex-col items-center gap-1 rounded-2xl border border-[#e5e8eb] bg-[#fafbfc] p-2.5">
                <Mountain className="h-7 w-7 text-[#2b6787]" />
                <span className="text-[11px] font-semibold text-[#2b353c]">Montagne</span>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-[#556068]">
              Ouvre ton coffre du jour (1 max / jour). Plus ta série augmente, plus les lots sont prestigieux !
            </p>

            <button
              type="button"
              onClick={handleOpen}
              className="min-h-[46px] w-full rounded-xl bg-[#d9532f] text-sm sm:text-base font-bold text-white shadow-sm transition hover:bg-[#b8401f]"
            >
              Ouvrir ma récompense
            </button>
          </div>
        ) : grant ? (
          <div className="animate-reward-pop my-4 space-y-3">
            <div
              className={`mx-auto flex h-16 w-16 items-center justify-center rounded-2xl ${
                grant.kind === 'gel_box'
                  ? 'bg-[#c98617]/15 text-[#c98617]'
                  : grant.kind === 'jogging_bag'
                    ? 'bg-[#1f5c43]/15 text-[#1f5c43]'
                    : 'bg-[#2b6787]/15 text-[#2b6787]'
              }`}
            >
              {grant.kind === 'gel_box' && <Zap className="h-8 w-8" />}
              {grant.kind === 'jogging_bag' && <ShoppingBag className="h-8 w-8" />}
              {grant.kind === 'mountain_pass' && <Mountain className="h-8 w-8" />}
            </div>

            <div>
              <h3 className="font-display text-2xl font-bold text-[#11171a]">{grant.title}</h3>
              <p className="text-xs text-[#556068]">{grant.subtitle}</p>
            </div>

            <div className="space-y-1.5 rounded-2xl bg-[#f4f5f6] p-3 text-sm font-bold text-[#11171a]">
              {grant.money ? <p className="font-mono-num text-[#1f5c43]">+{grant.money} €</p> : null}
              {grant.tickets ? (
                <p className="inline-flex items-center gap-1.5 font-mono-num text-[#d9532f]">
                  <Ticket className="h-4 w-4" /> +{grant.tickets} ticket{grant.tickets > 1 ? 's' : ''}
                </p>
              ) : null}
              {giftedItem ? <p className="text-[#1f5c43]">Équipement : {giftedItem.name}</p> : null}
              {grant.gelBonus ? (
                <p>
                  +{grant.gelBonus} Gel{grant.gelBonus > 1 ? 's' : ''} énergétique
                  {grant.gelBonus > 1 ? 's' : ''}
                </p>
              ) : null}
              {grant.powderBonus ? (
                <p>
                  +{grant.powderBonus} Poudre{grant.powderBonus > 1 ? 's' : ''} énergétique
                  {grant.powderBonus > 1 ? 's' : ''}
                </p>
              ) : null}
              {giftedRace ? <p className="text-[#2b6787]">Accès gratuit 1× : {giftedRace.name}</p> : null}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] w-full rounded-xl bg-[#11171a] text-sm font-bold text-white"
            >
              Super, merci !
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
