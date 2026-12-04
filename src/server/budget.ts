/**
 * WCL points budget, driven by rateLimitData.
 * Every client response updates the state; before sending a query we check
 * that enough points remain above the reserve.
 */
export interface RateLimitData {
  limitPerHour: number;
  pointsSpentThisHour: number;
  pointsResetIn: number; // seconds
}

export interface BudgetSnapshot extends RateLimitData {
  pointsLeft: number;
  observedAt: number; // epoch ms
}

export class BudgetExhaustedError extends Error {
  constructor(readonly snapshot: BudgetSnapshot, readonly reserve: number) {
    super(
      `${snapshot.pointsLeft.toFixed(1)} points left (reserve ${reserve}); ` +
        `reset in ${snapshot.pointsResetIn}s`,
    );
    this.name = "BudgetExhaustedError";
  }
}

export class Budget {
  private last: BudgetSnapshot | null = null;

  constructor(
    /** Points that are never spent (headroom for other requests). */
    readonly reserve = 50,
    private readonly now: () => number = Date.now,
  ) {}

  update(rl: RateLimitData): BudgetSnapshot {
    this.last = {
      ...rl,
      pointsLeft: Math.max(0, rl.limitPerHour - rl.pointsSpentThisHour),
      observedAt: this.now(),
    };
    return this.last;
  }

  /** Last known state, accounting for the hourly reset if it already happened. */
  snapshot(): BudgetSnapshot | null {
    if (!this.last) return null;
    const elapsedS = (this.now() - this.last.observedAt) / 1000;
    if (elapsedS >= this.last.pointsResetIn) {
      return {
        ...this.last,
        pointsSpentThisHour: 0,
        pointsLeft: this.last.limitPerHour,
        pointsResetIn: 3600,
      };
    }
    return { ...this.last, pointsResetIn: Math.max(0, Math.round(this.last.pointsResetIn - elapsedS)) };
  }

  /** Can `cost` points be spent without dropping below the reserve? No data yet: yes. */
  canSpend(cost = 0): boolean {
    const s = this.snapshot();
    if (!s) return true;
    return s.pointsLeft - cost >= this.reserve;
  }

  assertCanSpend(cost = 0): void {
    const s = this.snapshot();
    if (s && !this.canSpend(cost)) throw new BudgetExhaustedError(s, this.reserve);
  }
}
