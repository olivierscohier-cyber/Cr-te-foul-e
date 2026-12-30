import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { computeThumbstickAxis } from '../game/controls';

interface SteerGamepadProps {
  onAxisChange: (axis: number) => void;
  compact?: boolean;
}

/**
 * Tactile horizontal gamepad / thumbstick for effortless left-right steering.
 * Supports smooth thumb dragging (proportional analog control) AND direct left/right tap-and-hold,
 * with pointer capture so sliding off the pad never drops steering mid-dodge.
 */
export function SteerGamepad({ onAxisChange, compact = false }: SteerGamepadProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [axis, setAxis] = useState(0);
  const [active, setActive] = useState(false);

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const maxRadius = Math.max(24, rect.width / 2 - 22);
    const nextAxis = computeThumbstickAxis(clientX - centerX, maxRadius);
    setAxis(nextAxis);
    onAxisChange(nextAxis);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    pointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic pointer event lacks capture support
    }
    setActive(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateFromClientX(e.clientX);
  };

  const releaseStick = (e?: React.PointerEvent<HTMLDivElement>) => {
    if (e && pointerIdRef.current !== null && pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    setActive(false);
    setAxis(0);
    onAxisChange(0);
  };

  // Visual knob offset in px
  const maxVisualShift = compact ? 34 : 42;
  const knobX = axis * maxVisualShift;
  const leftLit = axis < -0.15;
  const rightLit = axis > 0.15;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label="Manette de direction gauche et droite"
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(axis * 100)}
      data-testid="steer-gamepad"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={releaseStick}
      onPointerCancel={releaseStick}
      onLostPointerCapture={() => releaseStick()}
      className={`relative flex select-none touch-none items-center justify-between rounded-full border transition-colors ${
        active
          ? 'border-[#f4a261]/80 bg-[#11171a]/95'
          : 'border-white/25 bg-[#11171a]/88'
      } ${compact ? 'h-12 w-[132px] px-2.5' : 'h-14 w-[156px] px-3'} shadow-[inset_0_2px_8px_rgba(0,0,0,0.45),0_4px_14px_rgba(0,0,0,0.35)]`}
    >
      {/* Subtle center groove */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-5 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-white/10"
      />
      {/* Directional active rail fill */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[#d9532f] transition-opacity duration-75"
        style={{
          left: axis < 0 ? `calc(50% + ${knobX}px)` : '50%',
          width: `${Math.abs(knobX)}px`,
          opacity: Math.abs(axis) > 0.05 ? 0.9 : 0,
        }}
      />

      {/* Left direction cue */}
      <span
        aria-hidden="true"
        className={`pointer-events-none relative z-10 flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
          leftLit ? 'text-[#f4a261]' : 'text-white/55'
        }`}
      >
        <ChevronLeft className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
      </span>

      {/* Right direction cue */}
      <span
        aria-hidden="true"
        className={`pointer-events-none relative z-10 flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
          rightLit ? 'text-[#f4a261]' : 'text-white/55'
        }`}
      >
        <ChevronRight className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
      </span>

      {/* Draggable tactile thumbstick knob */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 top-1/2 z-20 flex items-center justify-center rounded-full border-2 shadow-lg transition-transform ${
          active
            ? 'scale-105 border-[#f4a261] bg-[#d9532f] duration-0'
            : 'border-white/75 bg-white/95 duration-150'
        } ${compact ? 'h-9 w-9' : 'h-11 w-11'}`}
        style={{
          transform: `translate(calc(-50% + ${knobX.toFixed(1)}px), -50%)`,
        }}
      >
        <div
          className={`h-3.5 w-3.5 rounded-full border ${
            active ? 'border-white/60 bg-white/30' : 'border-[#11171a]/25 bg-[#11171a]/15'
          }`}
        />
      </div>
    </div>
  );
}
