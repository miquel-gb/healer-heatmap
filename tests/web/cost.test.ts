import { describe, expect, it } from "vitest";
import { costLabel, costLevel } from "../../src/web/cost";

describe("cost hints", () => {
  it("labels", () => {
    expect([costLabel(0), costLabel(0.4), costLabel(46.6)]).toEqual(["free", "≈1 pts", "≈47 pts"]);
  });
  it("levels against the points left", () => {
    expect(costLevel(0, 10)).toBe("free");
    expect(costLevel(50, null)).toBe("ok");
    expect(costLevel(50, 1000)).toBe("ok");
    expect(costLevel(300, 1000)).toBe("high");
    expect(costLevel(1200, 1000)).toBe("over");
  });
});
