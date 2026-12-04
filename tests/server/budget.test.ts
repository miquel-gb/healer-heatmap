import { describe, expect, it } from "vitest";
import { Budget, BudgetExhaustedError } from "../../src/server/budget";

describe("Budget", () => {
  it("allows spending when there is no data yet", () => {
    expect(new Budget(50).canSpend(100)).toBe(true);
  });
  it("computes points left and respects the reserve", () => {
    let now = 0;
    const b = new Budget(50, () => now);
    const s = b.update({ limitPerHour: 3600, pointsSpentThisHour: 3500, pointsResetIn: 600 });
    expect(s.pointsLeft).toBe(100);
    expect(b.canSpend(50)).toBe(true);
    expect(b.canSpend(51)).toBe(false);
    expect(() => b.assertCanSpend(60)).toThrow(BudgetExhaustedError);
    now = 300_000;
    expect(b.snapshot()!.pointsResetIn).toBe(300);
  });
  it("returns to the full limit after the hourly reset", () => {
    let now = 0;
    const b = new Budget(50, () => now);
    b.update({ limitPerHour: 3600, pointsSpentThisHour: 3600, pointsResetIn: 10 });
    expect(b.canSpend()).toBe(false);
    now = 11_000;
    expect(b.snapshot()!.pointsLeft).toBe(3600);
    expect(b.canSpend(1000)).toBe(true);
  });
});
