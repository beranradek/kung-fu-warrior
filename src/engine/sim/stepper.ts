export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;

/**
 * Fixed-step accumulator. Give it the real frame time; it calls `step` zero or more times
 * and returns the interpolation factor (0..1) between the last two simulation states.
 */
export class FixedStepper {
  private accumulator = 0;
  readonly dt: number;
  readonly maxSteps: number;

  constructor(dt = TICK_DT, maxSteps = 5) {
    this.dt = dt;
    this.maxSteps = maxSteps;
  }

  advance(frameSeconds: number, step: () => void): number {
    // The clamp prevents the "spiral of death" after a long pause (for example a hidden tab).
    this.accumulator += Math.min(Math.max(frameSeconds, 0), this.dt * this.maxSteps);
    let steps = 0;
    while (this.accumulator >= this.dt - 1e-9 && steps < this.maxSteps) {
      step();
      this.accumulator -= this.dt;
      steps++;
    }
    return Math.max(0, this.accumulator) / this.dt;
  }

  reset(): void {
    this.accumulator = 0;
  }
}
