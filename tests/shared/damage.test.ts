import { describe, expect, it } from "vitest";
import { damageCurve, damagePeaks, fmtDps, killsWithDamage, type DamageBin } from "../../src/shared/damage";
import { buildTimeAxis } from "../../src/shared/timeAxis";
import { resp } from "../helpers/bossResponse";

/** Kill A (100 s) at 1000/s, kill B (120 s) at 3000/s; kill C has no curve. 1 sample per second. */
function withDamage() {
  const r = resp();
  r.kills[0]!.dmg = { t0: 0, step: 1000, v: Array(100).fill(1000) };
  r.kills[1]!.dmg = { t0: 0, step: 1000, v: Array(120).fill(3000) };
  return r;
}

describe("damageCurve", () => {
  it("absolute: mean over the kills covering each bin", () => {
    const r = withDamage();
    const c = damageCurve(r, buildTimeAxis(r, "absolute", 10));
    expect(killsWithDamage(r)).toBe(2);
    expect(c[0]).toMatchObject({ bin: 0, from: 0, to: 10_000, mean: 2000, p25: 1500, p75: 2500, kills: 2 });
    // 100–120 s: only kill B is still alive
    expect(c.at(-1)).toMatchObject({ bin: 11, mean: 3000, kills: 1 });
  });

  it("per-kill mean inside a bin, then across kills", () => {
    const r = withDamage();
    r.kills[0]!.dmg!.v[0] = 11_000; // first 10 s of kill A: (11000 + 9·1000) / 10 = 2000
    expect(damageCurve(r, buildTimeAxis(r, "absolute", 10))[0]!.mean).toBe(2500);
  });

  it("percent and phase axes map each kill's own time", () => {
    const r = withDamage();
    const pct = damageCurve(r, buildTimeAxis(r, "percent", 10));
    expect(pct.every((b) => b.kills === 2)).toBe(true); // both kills cover 0–100 %
    const ph = buildTimeAxis(r, "phase", 10);
    const int = ph.segments.findIndex((s) => s.name === "Int");
    const inInt = damageCurve(r, ph).filter((b) => ph.binOf(b.from) >= 0 && b.from >= ph.segments[int]!.from);
    expect(inInt[0]).toMatchObject({ mean: 2000, kills: 2 }); // Int starts at 40 s (A) and 50 s (B)
  });

  it("no curves → empty", () => {
    const r = resp();
    expect(damageCurve(r, buildTimeAxis(r, "absolute", 5))).toEqual([]);
  });

  it("formats DTPS", () => {
    expect([fmtDps(1_234_567), fmtDps(12_345_678), fmtDps(850_400), fmtDps(12)]).toEqual(["1.23M", "12.3M", "850K", "12"]);
  });
});

describe("damagePeaks", () => {
  const curve = (means: number[], kills: number[] = means.map(() => 4)): DamageBin[] =>
    means.map((mean, bin) => ({ bin, from: bin * 5, to: bin * 5 + 5, mean, p25: mean, p75: mean, kills: kills[bin]! }));

  it("highest local maxima first, kept apart", () => {
    //            0  1  2  3  4  5  6  7  8  9
    const c = curve([1, 5, 2, 1, 9, 8, 1, 1, 4, 1]);
    expect(damagePeaks(c, 5, 3).map((d) => d.bin)).toEqual([4, 1, 8]);
    expect(damagePeaks(c, 2, 3).map((d) => d.bin)).toEqual([4, 1]);
    expect(damagePeaks(c, 5, 4).map((d) => d.bin)).toEqual([4, 8]); // 1 is 3 bins from 4
  });

  it("ignores bins covered by few kills (the tail of one long kill)", () => {
    const c = curve([1, 5, 2, 1, 20], [4, 4, 4, 4, 1]);
    expect(damagePeaks(c).map((d) => d.bin)).toEqual([1]);
    expect(damagePeaks([])).toEqual([]);
  });
});
