import { useEffect, useState } from 'react';
import { ArrowRight, Flag, PlayCircle, ShoppingBag, Ticket, X } from 'lucide-react';
import { GAME_ASSETS } from '../game/assets';
import { AD_REWARD_MONEY, TICKET_SELL_PRICE } from '../game/catalog';
import type { RaceDefinition, SaveState } from '../game/types';

interface RecoveryModalProps {
  state: SaveState;
  targetRace: RaceDefinition;
  onWatchAdReward: () => void;
  onRunFirstRace: () => void;
  onOpenShop: () => void;
  onSellTicket: () => void;
  onClose: () => void;
}

export function RecoveryModal({
  state,
  targetRace,
  onWatchAdReward,
  onRunFirstRace,
  onOpenShop,
  onSellTicket,
  onClose,
}: RecoveryModalProps) {
  const [adActive, setAdActive] = useState(false);
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    if (!adActive) return;
    if (countdown <= 0) return;
    const t = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [adActive, countdown]);

  const startAd = () => {
    setCountdown(5);
    setAdActive(true);
  };

  const claimAd = () => {
    setAdActive(false);
    onWatchAdReward();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#11171a]/80 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Fonds insuffisants"
    >
      <div className="animate-reward-pop relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white shadow-2xl landscape-short:max-w-2xl">
        <button
          type="button"
          aria-label="Fermer"
          onClick={onClose}
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#11171a] shadow-sm transition hover:bg-white"
        >
          <X className="h-5 w-5" />
        </button>

        {adActive ? (
          <div className="landscape-short:grid landscape-short:grid-cols-2">
            <div className="relative h-48 w-full overflow-hidden bg-[#11171a] sm:h-56 landscape-short:h-full landscape-short:min-h-[220px]">
              <img
                src={GAME_ASSETS.courtBrawlAd}
                alt="CourtBrawl AR — Publicité sponsor"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/20"
              />
              <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                <p className="text-[11px] font-semibold tracking-widest text-[#f4a261]">
                  Sponsor officiel
                </p>
                <h3 className="font-display text-3xl font-extrabold tracking-tight">CourtBrawl AR</h3>
                <p className="mt-1 text-xs text-white/85">
                  Affronte tes amis en réalité augmentée sur le playground.
                </p>
              </div>
            </div>
            <div className="flex flex-col items-center justify-center p-5 text-center">
              {countdown > 0 ? (
                <p className="font-mono-num text-sm font-semibold text-[#556068]">
                  Récompense disponible dans {countdown} s…
                </p>
              ) : (
                <button
                  type="button"
                  onClick={claimAd}
                  className="min-h-[46px] w-full rounded-xl bg-[#1f5c43] px-4 text-sm font-bold text-white transition hover:bg-[#164532]"
                >
                  Récupérer +{AD_REWARD_MONEY} € et continuer
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="p-5 landscape-short:p-4">
            <p className="text-xs font-semibold text-[#d9532f]">Budget insuffisant</p>
            <h2 className="font-display mt-0.5 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#11171a]">
              Il te manque {Math.max(0, targetRace.entryFee - state.money)} €
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#556068]">
              Pour t’inscrire à <strong className="text-[#11171a]">{targetRace.name}</strong> ({targetRace.entryFee} €), choisis une solution :
            </p>

            <div className="mt-3.5 grid gap-2 landscape-short:grid-cols-2">
              <button
                type="button"
                onClick={startAd}
                className="flex min-h-[52px] w-full items-center justify-between gap-2.5 rounded-2xl border border-[#dfe4e8] bg-[#fafbfc] px-3.5 py-2 text-left transition hover:border-[#d9532f] hover:bg-white"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <PlayCircle className="h-5 w-5 shrink-0 text-[#d9532f]" />
                  <div className="min-w-0">
                    <p className="truncate text-xs sm:text-sm font-bold text-[#11171a]">
                      Pub · CourtBrawl AR
                    </p>
                    <p className="truncate text-[11px] text-[#556068]">
                      Spot 5s · +{AD_REWARD_MONEY} € immédiats
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#7a868e]" />
              </button>

              <button
                type="button"
                onClick={onRunFirstRace}
                className="flex min-h-[52px] w-full items-center justify-between gap-2.5 rounded-2xl border border-[#dfe4e8] bg-[#fafbfc] px-3.5 py-2 text-left transition hover:border-[#1f5c43] hover:bg-white"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Flag className="h-5 w-5 shrink-0 text-[#1f5c43]" />
                  <div className="min-w-0">
                    <p className="truncate text-xs sm:text-sm font-bold text-[#11171a]">
                      Refaire la 1ère course
                    </p>
                    <p className="truncate text-[11px] text-[#556068]">
                      Gratuite · Top 10 récompensé
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#7a868e]" />
              </button>

              <button
                type="button"
                onClick={onOpenShop}
                className="flex min-h-[52px] w-full items-center justify-between gap-2.5 rounded-2xl border border-[#dfe4e8] bg-[#fafbfc] px-3.5 py-2 text-left transition hover:border-[#2b353c] hover:bg-white"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <ShoppingBag className="h-5 w-5 shrink-0 text-[#2b6787]" />
                  <div className="min-w-0">
                    <p className="truncate text-xs sm:text-sm font-bold text-[#11171a]">
                      Revendre du matériel
                    </p>
                    <p className="truncate text-[11px] text-[#556068]">
                      Revente à 50% en boutique
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#7a868e]" />
              </button>

              <button
                type="button"
                disabled={state.tickets < 1}
                onClick={onSellTicket}
                className="flex min-h-[52px] w-full items-center justify-between gap-2.5 rounded-2xl border border-[#dfe4e8] bg-[#fafbfc] px-3.5 py-2 text-left transition hover:border-[#c98617] hover:bg-white disabled:opacity-45"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Ticket className="h-5 w-5 shrink-0 text-[#c98617]" />
                  <div className="min-w-0">
                    <p className="truncate text-xs sm:text-sm font-bold text-[#11171a]">
                      Revendre 1 ticket
                    </p>
                    <p className="truncate text-[11px] text-[#556068]">
                      +{TICKET_SELL_PRICE} € · ({state.tickets} dispo)
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#7a868e]" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
