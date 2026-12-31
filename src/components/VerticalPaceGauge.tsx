import { useRef, useState } from 'react';
import { computeVerticalPaceEffort } from '../game/controls';

interface VerticalPaceGaugeProps {
  effort: number; // 0..100
  paceLabel: string;
  isBraking: boolean;
  isPowerHiking: boolean;
  disabled?: boolean;
  onEffortChange: (nextEffort: number) => void;
}

/**
 * Ergonomic Right-Thumb Vertical Pace / Acceleration / Braking Touch Zone.
 * - Entire right half below the top HUD acts as a generous `touch-action: none` vertical pad.
 * - Sliding the right thumb up/down anywhere in this zone adjusts runner target effort in real time:
 *     0% bottom = slow walk / strong downhill brake
 *    50% middle = steady endurance cruise
 *   100% top    = full sprint
 * - Independently tracks its own `pointerId` via Pointer Capture so it works simultaneously
 *   with the left-thumb steering trackpad with zero multi-touch conflict.
 */
export function VerticalPaceGauge({
  effort,
  paceLabel,
  isBraking,
  isPowerHiking,
  disabled = false,
  onEffortChange,
}: VerticalPaceGaugeProps) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [active, setActive] = useState(false);

  const applyClientY = (clientY: number) => {
    const rail = railRef.current;
    if (!rail) return;
    const rect = rail.getBoundingClientRect();
    const next = computeVerticalPaceEffort(clientY, rect.top, rect.height);
    onEffortChange(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (pointerIdRef.current !== null && pointerIdRef.current !== e.pointerId) return;

    e.stopPropagation();
    pointerIdRef.current = e.pointerId;
    setActive(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic pointer event lacks capture support
    }

    applyClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    applyClientY(e.clientY);
  };

  const releasePointer = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (e && pointerIdRef.current !== null && pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    setActive(false);
  };

  const clampedEffort = Math.max(0, Math.min(100, Math.round(effort)));
  const zoneTag =
    clampedEffort >= 80
      ? 'Sprint'
      : clampedEffort <= 18
        ? isBraking
          ? 'Frein'
          : 'Marche'
        : isPowerHiking
          ? 'Côte'
          : 'Endur.';

  const accentHex =
    clampedEffort >= 80
      ? '#ef4444'
      : clampedEffort >= 62
        ? '#f4a261'
        : clampedEffort <= 18
          ? '#38bdf8'
          : '#2ea06e';

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Jauge tactile verticale d'allure pouce droit"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clampedEffort}
      aria-valuetext={`${clampedEffort}% · ${paceLabel}`}
      data-testid="touch-pace-zone"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={() => releasePointer()}
      className="pointer-events-auto relative h-full w-full select-none touch-none overflow-visible"
    >
      {/* Translucent Vertical Pace Gauge Rail anchored 24px from bottom & right safe edges */}
      <div
        className="pointer-events-none absolute flex flex-col items-center gap-1.5"
        style={{
          right: 'calc(24px + env(safe-area-inset-right, 0px))',
          bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {/* Live floating pace badge positioned neatly above the gauge header while actively sliding */}
        {active && (
          <div
            data-testid="touch-pace-active-readout"
            className="absolute -top-12 right-0 rounded-lg border border-white/30 bg-[rgba(15,20,25,0.82)] px-2.5 py-1 text-right text-white shadow-lg"
          >
            <div className="font-mono-num text-sm font-extrabold leading-none">
              {clampedEffort}%
            </div>
            <div className="mt-0.5 text-[10px] font-semibold text-white/80 whitespace-nowrap">
              {paceLabel}
            </div>
          </div>
        )}

        {/* Compact readout header above rail */}
        <div
          className="flex flex-col items-center leading-none"
          style={{ textShadow: '0 1px 3px rgba(0,0,0,0.7)' }}
        >
          <span
            data-testid="hud-effort-pct"
            className="font-mono-num text-xs font-extrabold text-white"
          >
            {clampedEffort}%
          </span>
          <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-white/75">
            {zoneTag}
          </span>
        </div>

        {/* Translucent vertical track matching the horizontal steering pill */}
        <div
          ref={railRef}
          data-testid="vertical-pace-rail"
          className={`relative h-[44dvh] min-h-[148px] max-h-[240px] w-8 rounded-full border transition-all duration-100 ${
            active
              ? 'border-white/60 bg-[rgba(15,20,25,0.74)] shadow-[0_6px_22px_rgba(0,0,0,0.45)]'
              : 'border-white/28 bg-[rgba(15,20,25,0.65)] shadow-[0_6px_18px_rgba(0,0,0,0.38)]'
          }`}
        >
          {/* Subtle full-spectrum vertical gradient backdrop */}
          <div
            aria-hidden="true"
            className="absolute inset-1 rounded-full opacity-25"
            style={{
              background:
                'linear-gradient(to top, #38bdf8 0%, #2ea06e 48%, #f4a261 78%, #ef4444 100%)',
            }}
          />

          {/* Active bottom-up fill */}
          <div
            aria-hidden="true"
            className="absolute inset-x-1 bottom-1 rounded-full transition-[height] duration-75"
            style={{
              height: `calc(${clampedEffort}% - ${clampedEffort > 4 ? 4 : 0}px)`,
              background:
                'linear-gradient(to top, #38bdf8 0%, #2ea06e 50%, #f4a261 80%, #ef4444 100%)',
              opacity: active ? 0.92 : 0.74,
            }}
          />

          {/* Quarter & 50% Endurance reference graduations */}
          <div
            aria-hidden="true"
            className="absolute inset-x-2 top-1/4 h-[1.5px] -translate-y-1/2 rounded-full bg-white/35"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-1 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-white/70"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-2 top-3/4 h-[1.5px] -translate-y-1/2 rounded-full bg-white/35"
          />

          {/* Draggable glowing cursor handle synced to effort% */}
          <div
            data-testid="vertical-pace-thumb"
            aria-hidden="true"
            className={`absolute left-1/2 flex h-7 w-7 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full border-2 border-white shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-transform ${
              active ? 'scale-115 duration-0' : 'scale-100 duration-100'
            }`}
            style={{
              bottom: `${clampedEffort}%`,
              backgroundColor: accentHex,
            }}
          >
            <span className="h-2 w-2 rounded-full bg-white" />
          </div>
        </div>

        {/* Bottom anchor cue */}
        <span
          className="text-[9px] font-semibold uppercase tracking-wider text-white/65"
          style={{ textShadow: '0 1px 3px rgba(0,0,0,0.7)' }}
        >
          Frein
        </span>
      </div>
    </div>
  );
}
