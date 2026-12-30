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
