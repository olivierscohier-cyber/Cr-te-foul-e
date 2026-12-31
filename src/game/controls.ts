/**
 * Pure analog steering & gamepad math helpers for smooth touch thumbstick,
 * keyboard, and hardware gamepad control.
 */

export const DEFAULT_STICK_DEADZONE = 0.08;

/**
 * Converts a horizontal pointer delta (`dx` in px) relative to the gamepad center
 * into a smooth, clamped analog steering axis in `[-1, 1]` with deadzone and gentle
 * precision curve (fine lane adjustments near center, snappy dodges near the edge).
 */
export function computeThumbstickAxis(
  dx: number,
  maxRadius: number,
  deadzone = DEFAULT_STICK_DEADZONE,
): number {
  if (!(maxRadius > 0) || !Number.isFinite(dx)) return 0;
  const raw = Math.max(-1, Math.min(1, dx / maxRadius));
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const rescaled = (abs - deadzone) / (1 - deadzone);
  // Gentle quadratic blend (0.65 linear + 0.35 squared) for tactile precision
  const curved = rescaled * (0.65 + 0.35 * rescaled);
  return Math.sign(raw) * Math.min(1, curved);
}

/**
 * Combines touch gamepad axis, keyboard left/right keys, and optional hardware
 * controller axis into a single clamped horizontal steering value `[-1, 1]`.
 */
export function resolveCombinedSteerInput(
  touchAxis: number,
  keyLeft: boolean,
  keyRight: boolean,
  hardwareGamepadAxis = 0,
): number {
  const keyAxis = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
  const hwAxis = Math.abs(hardwareGamepadAxis) > 0.12 ? hardwareGamepadAxis : 0;
  const sum = touchAxis + keyAxis + hwAxis;
  return Math.max(-1, Math.min(1, sum));
}

/**
 * Converts a horizontal relative finger movement (`deltaXPx`) inside the left-thumb
 * trackpad zone into a smooth lateral trail displacement delta (where full trail width
 * spans `[-0.88, +0.88]`, total 1.76 units).
 * Dragging ~38% of the half-screen width sweeps across the entire trail comfortably
 * without lifting or aiming at a fixed button.
 */
export function computeRelativeTrackpadDelta(
  deltaXPx: number,
  zoneWidthPx: number,
  sensitivity = 1.0,
): number {
  if (!Number.isFinite(deltaXPx) || !(zoneWidthPx > 0)) return 0;
  // Effective full-trail sweep distance in CSS pixels (ergonomic thumb sweep: 95..185px)
  const sweepPx = Math.max(95, Math.min(185, zoneWidthPx * 0.44));
  const rawDelta = (deltaXPx / sweepPx) * 1.76 * sensitivity;
  return Math.max(-0.9, Math.min(0.9, rawDelta));
}

/**
 * Maps a vertical pointer Y coordinate along the right-hand pace gauge track
 * into a target runner effort percentage `[0, 100]`:
 *  - Bottom (`clientY >= trackTop + trackHeight`) => `0%` (slow walk / strong braking)
 *  - Middle (`clientY == trackTop + trackHeight / 2`) => `50%` (endurance cruise)
 *  - Top (`clientY <= trackTop`) => `100%` (full sprint)
 */
export function computeVerticalPaceEffort(
  clientY: number,
  trackTop: number,
  trackHeight: number,
): number {
  if (!Number.isFinite(clientY) || !Number.isFinite(trackTop) || !(trackHeight > 0)) {
    return 50;
  }
  const t = 1 - (clientY - trackTop) / trackHeight;
  return Math.round(Math.max(0, Math.min(100, t * 100)));
}

/**
 * Converts a lateral trail position (`laneX` in `[-maxLaneX, +maxLaneX]`) into a
 * clamped percentage `[0, 100]` along the harmonized horizontal steering pill:
 *  - `-maxLaneX` => `0%` (left edge of track)
 *  - `0`         => `50%` (center graduation)
 *  - `+maxLaneX` => `100%` (right edge of track)
 */
export function computeSteerPillPercent(laneX: number, maxLaneX = 0.86): number {
  if (!Number.isFinite(laneX) || !(maxLaneX > 0)) return 50;
  const normalized = Math.max(-1, Math.min(1, laneX / maxLaneX));
  return Math.round(((normalized + 1) * 0.5) * 1000) / 10;
}


