/**
 * Control de puntos de WCL a partir de rateLimitData.
 * Cada respuesta del cliente actualiza el estado; antes de lanzar una consulta
 * se comprueba que queden puntos por encima de la reserva.
 */
export interface RateLimitData {
  limitPerHour: number;
  pointsSpentThisHour: number;
  pointsResetIn: number; // segundos
}

export interface BudgetSnapshot extends RateLimitData {
  pointsLeft: number;
  observedAt: number; // epoch ms
}

export class BudgetExhaustedError extends Error {
  constructor(readonly snapshot: BudgetSnapshot, readonly reserve: number) {
    super(
      `Quedan ${snapshot.pointsLeft.toFixed(1)} puntos (reserva ${reserve}); ` +
        `se reinician en ${snapshot.pointsResetIn}s`,
    );
    this.name = "BudgetExhaustedError";
  }
}

export class Budget {
  private last: BudgetSnapshot | null = null;

  constructor(
    /** Puntos que no se gastan nunca (margen para otras peticiones). */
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

  /** Último estado conocido, descontando el reinicio horario si ya pasó. */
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

  /** ¿Se puede gastar `cost` puntos sin bajar de la reserva? Sin datos aún: sí. */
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
