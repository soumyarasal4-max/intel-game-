/**
 * Shared pose steering math: One Euro smoothing, exponential smoothing,
 * configurable deadzone, and non-linear response curve.
 */

export class OneEuroFilter {
  private prevX: number | null = null;
  private prevDx = 0;
  private prevTime = 0;

  constructor(
    private minCutoff = 1.6,
    private beta = 0.08,
    private dCutoff = 1.0
  ) {}

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / Math.max(1e-4, dt));
  }

  public reset() {
    this.prevX = null;
    this.prevDx = 0;
    this.prevTime = 0;
  }

  public filter(x: number, timestampMs: number): number {
    if (this.prevX === null) {
      this.prevX = x;
      this.prevTime = timestampMs;
      return x;
    }
    const dt = Math.max(0.004, (timestampMs - this.prevTime) / 1000);
    this.prevTime = timestampMs;

    const dx = (x - this.prevX) / dt;
    const ad = this.alpha(this.dCutoff, dt);
    const edx = ad * dx + (1 - ad) * this.prevDx;
    this.prevDx = edx;

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const a = this.alpha(cutoff, dt);
    const filtered = a * x + (1 - a) * this.prevX;
    this.prevX = filtered;
    return filtered;
  }
}

export function exponentialSmooth(prev: number, next: number, alpha = 0.35): number {
  const a = Math.max(0.01, Math.min(1, alpha));
  return prev * (1 - a) + next * a;
}

export function applyDeadzoneAndCurve(
  value: number,
  deadzone = 0.065,
  exponent = 1.22
): number {
  const clamped = Math.max(-1, Math.min(1, value));
  const dz = Math.max(0, Math.min(0.45, deadzone));
  const absVal = Math.abs(clamped);
  if (absVal <= dz) return 0;
  const normalized = (absVal - dz) / (1 - dz);
  return Math.sign(clamped) * Math.pow(Math.min(1, normalized), exponent);
}

export interface PoseSteerParams {
  combinedRaw: number;
  neutralOffset: number;
  neutralShoulderWidth: number;
  shoulderWidth: number;
  seatedFriendly: boolean;
  sensitivityMultiplier: number;
  largeDeadzone: boolean;
  filter: OneEuroFilter;
  timestampMs: number;
}

export function computeSteerCommand(params: PoseSteerParams): number {
  const safeWidth = Math.max(0.08, params.shoulderWidth);
  const distanceScale = Math.max(0.75, Math.min(1.35, params.neutralShoulderWidth / safeWidth));
  const centered = (params.combinedRaw - params.neutralOffset) * Math.sqrt(distanceScale);
  const baseSens = params.seatedFriendly ? 2.8 : 1.95;
  const sensitivity = baseSens * Math.max(0.55, Math.min(2.3, params.sensitivityMultiplier));
  const clamped = Math.max(-1, Math.min(1, centered * sensitivity));
  const smoothed = params.filter.filter(clamped, params.timestampMs);
  const deadzone = params.largeDeadzone ? 0.135 : 0.065;
  return applyDeadzoneAndCurve(smoothed, deadzone, 1.22);
}
