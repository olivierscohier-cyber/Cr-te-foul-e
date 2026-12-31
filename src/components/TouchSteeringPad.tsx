import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { computeRelativeTrackpadDelta, computeSteerPillPercent } from '../game/controls';

interface TouchSteeringPadProps {
  laneX: number; // -0.88..+0.88 runner lateral coordinate
  disabled?: boolean;
  onRelativeDelta: (deltaLaneX: number) => void;
}

/**
 * Ergonomic Left-Thumb Harmonized Horizontal Steering Pill + Enlarged Relative Touch Zone.
 * - Visual control: generous 268–296px × 52px translucent pill (`rgba(15, 20, 25, 0.65)`)
 *   matching the right-hand vertical pace gauge, with fine luminous border, center graduations,
 *   emerald fill indicator, and circular green/white thumb handle following the left thumb.
 * - Positioned comfortably 24px from the bottom and left safe edges so the central viewport
 *   around the runner remains 100% unobstructed.
 * - Entire lower-left zone around and inside the pill responds to relative horizontal gliding
 *   so the player never misses steering even when sliding slightly outside the pill.
 * - Strictly isolates its own `pointerId` via Pointer Capture for conflict-free multi-touch.
 */
export function TouchSteeringPad({
  laneX,
  disabled = false,
  onRelativeDelta,
}: TouchSteeringPadProps) {
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const lastClientXRef = useRef<number>(0);
  const [active, setActive] = useState(false);
  const [dragDir, setDragDir] = useState<-1 | 0 | 1>(0);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (pointerIdRef.current !== null && pointerIdRef.current !== e.pointerId) return;
    const zone = zoneRef.current;
    if (!zone) return;

    e.stopPropagation();
    pointerIdRef.current = e.pointerId;
    lastClientXRef.current = e.clientX;
    setActive(true);
    setDragDir(0);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in automated tests may not support capture
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || pointerIdRef.current !== e.pointerId) return;
    const zone = zoneRef.current;
    if (!zone) return;

    e.stopPropagation();
    const dx = e.clientX - lastClientXRef.current;
    lastClientXRef.current = e.clientX;

    const rect = zone.getBoundingClientRect();
    const deltaLaneX = computeRelativeTrackpadDelta(dx, rect.width);
    if (Math.abs(deltaLaneX) > 0) {
      onRelativeDelta(deltaLaneX);
    }

    if (dx < -1.0) setDragDir(-1);
    else if (dx > 1.0) setDragDir(1);
  };

  const releasePointer = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (e && pointerIdRef.current !== null && pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    setActive(false);
    setDragDir(0);
  };

  const pillPercent = computeSteerPillPercent(laneX); // 0..100 (50 = center)
  // Keep the 38px circular thumb handle nested neatly inside the 52px tall pill track
  const fillLeftPct = Math.min(50, pillPercent);
  const fillWidthPct = Math.abs(pillPercent - 50);

  return (
    <div
      ref={zoneRef}
      role="slider"
      tabIndex={0}
      aria-label="Barre tactile de direction pouce gauche — glisser à gauche ou à droite"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pillPercent)}
      data-testid="touch-steer-zone"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={releasePointer}
      onPointerCancel={releasePointer}
      onLostPointerCapture={() => releasePointer()}
      className="pointer-events-auto relative h-full w-full select-none touch-none overflow-visible"
    >
      {/* Harmonized Horizontal Steering Pill anchored 24px from bottom & left safe edges */}
      <div
        data-testid="touch-steer-pill"
        data-active={active ? 'true' : 'false'}
        className={`pointer-events-none absolute flex h-[52px] w-[268px] max-w-[calc(100%-32px)] items-center rounded-full border transition-all duration-100 md:w-[292px] ${
          active
            ? 'border-white/60 bg-[rgba(15,20,25,0.74)] shadow-[0_6px_22px_rgba(0,0,0,0.45),0_0_16px_rgba(46,160,110,0.28)]'
            : 'border-white/28 bg-[rgba(15,20,25,0.65)] shadow-[0_6px_18px_rgba(0,0,0,0.38)]'
        }`}
        style={{
          left: 'calc(24px + env(safe-area-inset-left, 0px))',
          bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        {/* Subtle inner groove spanning track interior */}
        <div
          aria-hidden="true"
          className="absolute inset-x-4 top-1/2 h-2 -translate-y-1/2 rounded-full bg-white/10"
        />

        {/* Emerald active deviation fill from center graduation toward runner thumb position */}
        <div
          aria-hidden="true"
          className="absolute inset-x-6 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full"
        >
          <div
            className="absolute inset-y-0 rounded-full transition-[left,width] duration-75"
            style={{
              left: `${fillLeftPct}%`,
              width: `${fillWidthPct}%`,
              background:
                'linear-gradient(90deg, rgba(46,160,110,0.82) 0%, rgba(110,231,183,0.92) 50%, rgba(46,160,110,0.82) 100%)',
              opacity: active ? 0.95 : 0.72,
            }}
          />
        </div>

        {/* Left & Right directional edge chevrons */}
        <ChevronLeft
          aria-hidden="true"
          className={`absolute left-2.5 h-4 w-4 transition-all duration-100 ${
            active && dragDir < 0
              ? '-translate-x-0.5 text-emerald-300'
              : 'text-white/50'
          }`}
        />
        <ChevronRight
          aria-hidden="true"
          className={`absolute right-2.5 h-4 w-4 transition-all duration-100 ${
            active && dragDir > 0
              ? 'translate-x-0.5 text-emerald-300'
              : 'text-white/50'
          }`}
        />

        {/* Crisp center & quarter graduations */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-6 inset-y-0">
          <span className="absolute left-[12.5%] top-1/2 h-2 w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/25" />
          <span className="absolute left-[25%] top-1/2 h-3 w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/40" />
          <span className="absolute left-1/2 top-1/2 h-5 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70" />
          <span className="absolute left-[75%] top-1/2 h-3 w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/40" />
          <span className="absolute left-[87.5%] top-1/2 h-2 w-[1.5px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/25" />
        </div>

        {/* Circular Green/White Thumb Handle inside padded track travel */}
        <div className="pointer-events-none absolute inset-x-[26px] top-1/2 -translate-y-1/2">
          <div
            data-testid="touch-steer-thumb"
            aria-hidden="true"
            className={`absolute top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#2ea06e] shadow-[0_2px_12px_rgba(0,0,0,0.5)] transition-transform ${
              active
                ? 'scale-110 ring-4 ring-emerald-300/30 duration-0'
                : 'scale-100 duration-100'
            }`}
            style={{ left: `${pillPercent}%` }}
          >
            <span className="h-2.5 w-2.5 rounded-full bg-white shadow-sm" />
          </div>
        </div>
      </div>
    </div>
  );
}
