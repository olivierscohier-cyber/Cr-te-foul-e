/**
 * Pure analog steering & gamepad math helpers for smooth touch thumbstick,
 * keyboard, and hardware gamepad control.
 */

export const DEFAULT_STICK_DEADZONE = 0.08;
export const STEER_RESPONSE_EXPONENT = 1.6;
export const MAX_LATERAL_SPEED_MPS = 3.0; // Gentle, realistic lateral speed (2.8–3.2 m/s, ~45% softer than instant snapping)

/**
 * Applies a central deadzone (default 8%) and progressive quadratic-style response curve
 * (`Math.sign(x) * Math.pow(Math.abs(x), 1.6)`) to a normalized steering input in `[-1, 1]`.
 * Ignores tiny involuntary thumb tremors while keeping micro-adjustments ultra-precise.
 */
export function applySteerDeadzoneAndCurve(
  rawInput: number,
  deadzone = DEFAULT_STICK_DEADZONE,
  exponent = STEER_RESPONSE_EXPONENT,
): number {
  if (!Number.isFinite(rawInput)) return 0;
  const clamped = Math.max(-1, Math.min(1, rawInput));
  const abs = Math.abs(clamped);
  const safeDeadzone = Math.max(0, Math.min(0.5, deadzone));
  if (abs <= safeDeadzone) return 0;
  const rescaled = (abs - safeDeadzone) / (1 - safeDeadzone);
  const curved = Math.pow(rescaled, exponent);
  return Math.sign(clamped) * Math.min(1, curved);
}

/**
 * Computes the runner's maximum lateral speed in meters/second (~2.85 to 3.15 m/s,
 * ~3.0 m/s for a starter athlete), scaled subtly by concentration stat.
 */
export function computeMaxLateralSpeedMps(concentreStat = 10): number {
  const focusNorm = Math.max(0, Math.min(1, (Number.isFinite(concentreStat) ? concentreStat : 10) / 20));
  return 2.85 + focusNorm * 0.3; // 2.85..3.15 m/s
}

/**
 * Converts a horizontal pointer delta (`dx` in px) relative to the steering anchor
 * into a smooth, clamped analog steering axis in `[-1, 1]` with an 8% central deadzone
 * and progressive `Math.sign(input) * Math.pow(Math.abs(input), 1.6)` response curve.
 */
export function computeThumbstickAxis(
  dx: number,
  maxRadius: number,
  deadzone = DEFAULT_STICK_DEADZONE,
): number {
  if (!(maxRadius > 0) || !Number.isFinite(dx)) return 0;
  return applySteerDeadzoneAndCurve(dx / maxRadius, deadzone, STEER_RESPONSE_EXPONENT);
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
 */
export function computeRelativeTrackpadDelta(
  deltaXPx: number,
  zoneWidthPx: number,
  sensitivity = 1.0,
): number {
  if (!Number.isFinite(deltaXPx) || !(zoneWidthPx > 0)) return 0;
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


