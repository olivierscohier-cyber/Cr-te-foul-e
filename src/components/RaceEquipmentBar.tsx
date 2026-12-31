import { Droplets, Flame, Zap } from 'lucide-react';

interface RaceEquipmentBarProps {
  hydrationChargesLeft: number;
  hydrationTimer: number;
  powderLeft: number;
  gelLeft: number;
  boostTimer: number;
  activeBoostKind: 'powder' | 'gel' | null;
  disabled?: boolean;
  onUseHydration: () => void;
  onUsePowder: () => void;
  onUseGel: () => void;
}

interface EquipmentButtonSpec {
  id: 'hydration' | 'powder' | 'gel';
  testId: string;
  label: string;
  shortTag: string;
  ariaLabel: string;
  count: number;
  activeTimer: number;
  icon: typeof Droplets;
  readyBorder: string;
  readyIcon: string;
  readyBadge: string;
  activeRing: string;
  activeBg: string;
  activeIcon: string;
  activeBadge: string;
  rightOffsetPx: number;
  bottomOffsetPx: number;
  onPress: () => void;
}

/**
 * Right-Thumb Circular Equipment Arc (`56px × 56px` tactile buttons).
 * - Positioned in a natural ergonomic thumb arc immediately to the left of the vertical pace gauge,
 *   keeping the central runner view completely open on mobile landscape and desktop.
 * - Distinct, glanceable visual states:
 *     • Active  : glowing colored border, tinted dark glass fill, live countdown indicator
 *     • Ready   : dark translucent `rgba(15, 20, 25, 0.65)` fill, crisp colored border, large icon, numeric stock badge
 *     • Empty   : dimmed greyed surface & border, disabled state, muted `0` badge
 * - Stops pointer propagation so tapping an equipment button never hijacks the vertical pace gauge.
 */
export function RaceEquipmentBar({
  hydrationChargesLeft,
  hydrationTimer,
  powderLeft,
  gelLeft,
  boostTimer,
  activeBoostKind,
  disabled = false,
  onUseHydration,
  onUsePowder,
  onUseGel,
}: RaceEquipmentBarProps) {
  const items: EquipmentButtonSpec[] = [
    {
      id: 'hydration',
      testId: 'equip-btn-hydration',
      label: 'Gourde',
      shortTag: 'EAU',
      ariaLabel: `Utiliser hydratation (${hydrationChargesLeft} restant)`,
      count: hydrationChargesLeft,
      activeTimer: hydrationTimer,
      icon: Droplets,
      readyBorder: 'border-sky-400/75 hover:border-sky-300',
      readyIcon: 'text-sky-300',
      readyBadge: 'bg-sky-500 text-white border-sky-200/80',
      activeRing: 'border-2 border-sky-300 ring-4 ring-sky-400/35 shadow-[0_0_20px_rgba(56,189,248,0.5)]',
      activeBg: 'bg-sky-950/80',
      activeIcon: 'text-sky-200',
      activeBadge: 'bg-sky-400 text-[#0c1a24] border-white',
      rightOffsetPx: 78,
      bottomOffsetPx: 152,
      onPress: onUseHydration,
    },
    {
      id: 'powder',
      testId: 'equip-btn-powder',
      label: 'Poudre',
      shortTag: 'POUDRE',
      ariaLabel: `Utiliser poudre énergétique (${powderLeft} restant)`,
      count: powderLeft,
      activeTimer: boostTimer > 0 && activeBoostKind === 'powder' ? boostTimer : 0,
      icon: Zap,
      readyBorder: 'border-amber-300/75 hover:border-amber-200',
      readyIcon: 'text-amber-300',
      readyBadge: 'bg-amber-500 text-[#11171a] border-amber-100/85',
      activeRing: 'border-2 border-amber-300 ring-4 ring-amber-400/35 shadow-[0_0_20px_rgba(251,191,36,0.5)]',
      activeBg: 'bg-amber-950/80',
      activeIcon: 'text-amber-200',
      activeBadge: 'bg-amber-300 text-[#11171a] border-white',
      rightOffsetPx: 94,
      bottomOffsetPx: 88,
      onPress: onUsePowder,
    },
    {
      id: 'gel',
      testId: 'equip-btn-gel',
      label: 'Gel',
      shortTag: 'GEL',
      ariaLabel: `Utiliser gel énergétique (${gelLeft} restant)`,
      count: gelLeft,
      activeTimer: boostTimer > 0 && activeBoostKind === 'gel' ? boostTimer : 0,
      icon: Flame,
      readyBorder: 'border-[#f4a261]/85 hover:border-orange-300',
      readyIcon: 'text-[#f4a261]',
      readyBadge: 'bg-[#d9532f] text-white border-orange-200/85',
      activeRing: 'border-2 border-[#f4a261] ring-4 ring-[#d9532f]/40 shadow-[0_0_20px_rgba(244,162,97,0.55)]',
      activeBg: 'bg-[#3b1a10]/85',
      activeIcon: 'text-orange-200',
      activeBadge: 'bg-[#f4a261] text-[#11171a] border-white',
      rightOffsetPx: 78,
      bottomOffsetPx: 24,
      onPress: onUseGel,
    },
  ];

  return (
    <div
      data-testid="race-equipment-arc"
      className="pointer-events-none fixed inset-0 z-20 select-none"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.activeTimer > 0;
        const isEmpty = item.count <= 0;
        const visualState = isActive ? 'active' : isEmpty ? 'empty' : 'ready';

        return (
          <button
            key={item.id}
            type="button"
            tabIndex={-1}
            data-testid={item.testId}
            data-state={visualState}
            aria-label={item.ariaLabel}
            disabled={disabled || isEmpty}
            onPointerDown={(e) => {
              // Isolate taps from the underlying right-hand vertical pace touch zone
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              e.currentTarget.blur();
              item.onPress();
            }}
            className={`pointer-events-auto absolute flex h-[56px] w-[56px] flex-col items-center justify-center rounded-full touch-manipulation transition-all duration-150 active:scale-92 ${
              isActive
                ? `${item.activeBg} ${item.activeRing}`
                : isEmpty
                  ? 'border border-white/15 bg-[rgba(15,20,25,0.46)] opacity-60'
                  : `border-[1.5px] bg-[rgba(15,20,25,0.65)] shadow-[0_6px_18px_rgba(0,0,0,0.42)] hover:bg-[rgba(22,30,37,0.78)] ${item.readyBorder}`
            }`}
            style={{
              right: `calc(${item.rightOffsetPx}px + env(safe-area-inset-right, 0px))`,
              bottom: `calc(${item.bottomOffsetPx}px + env(safe-area-inset-bottom, 0px))`,
            }}
          >
            <Icon
              className={`h-6 w-6 shrink-0 transition-transform ${
                isActive
                  ? `${item.activeIcon} scale-105`
                  : isEmpty
                    ? 'text-white/30'
                    : item.readyIcon
              }`}
            />
            <span
              className={`mt-0.5 text-[8px] font-extrabold tracking-wider leading-none ${
                isActive
                  ? 'text-white'
                  : isEmpty
                    ? 'text-white/30'
                    : 'text-white/80'
              }`}
            >
              {isActive ? `${Math.ceil(item.activeTimer)}s` : item.shortTag}
            </span>

            {/* Prominent numeric stock badge at top-right rim */}
            <span
              data-testid={`${item.testId}-badge`}
              className={`font-mono-num absolute -right-1 -top-1 flex h-[22px] min-w-[22px] items-center justify-center rounded-full border px-1 text-[11px] font-extrabold leading-none shadow-md ${
                isActive
                  ? item.activeBadge
                  : isEmpty
                    ? 'border-white/20 bg-[#232a30] text-white/45'
                    : item.readyBadge
              }`}
            >
              {item.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
