import { describe, expect, it } from "vitest";
import { cdAssociations, stripRows } from "../../src/shared/analysis";
import type { BossResponse } from "../../src/shared/schema";
import { buildTimeAxis, killPhaseSpans } from "../../src/shared/timeAxis";
import { abilityTracks, buildHeatmap, phaseBands } from "../../src/shared/timeline";
import { resp } from "../helpers/bossResponse";

// resp(): kills A (100 s, Int at 40 s), B (120 s, Int at 50 s), C (90 s, Int at 60 s)

describe("absolute axis", () => {
  it("is ms since the pull", () => {
    const a = buildTimeAxis(resp(), "absolute", 5);
    expect([a.toX(0, 61_000), a.binOf(61_000), a.fmt(61_000), a.segments, a.ticks]).toEqual([61_000, 12, "1:01", [], null]);
  });
});

describe("percent axis", () => {
  const r = resp();
  const a = buildTimeAxis(r, "percent", 5);
  it("maps each kill to 0–100 % with bins of about binS in a median kill", () => {
    expect(a.max).toBe(100);
    expect(a.bins).toHaveLength(20); // median 100 s / 5 s
    expect([a.toX(0, 61_000), a.toX(1, 60_000), a.binOf(61), a.fmt(61), a.nearWindow]).toEqual([61, 50, 12, "61%", 5]);
  });
  it("phase bands in % of each kill", () => {
    const b = phaseBands(r, a);
    expect(b.map((x) => [x.id, ...[x.median, x.end].map((v) => Math.round(v * 100) / 100)])).toEqual([
      [1, 0, 41.67],
      [2, 41.67, 100],
    ]);
  });
});

describe("phase axis", () => {
  const r = resp();
  const a = buildTimeAxis(r, "phase", 5);
  it("one column per phase, as wide as its longest kill, one bin apart", () => {
    expect(a.segments.map((s) => [s.id, s.name, s.from, s.to, s.kills])).toEqual([
      [1, "P1", 0, 60_000, 3],
      [2, "Int", 65_000, 135_000, 3],
    ]);
    expect(a.max).toBe(135_000);
    expect(a.bins).toHaveLength(12 + 14);
    expect(a.ticks).toEqual([0, 30_000, 60_000, 65_000, 95_000, 125_000]);
  });
  it("maps time since the phase started", () => {
    expect([a.toX(0, 61_000), a.segmentOf(0, 61_000), a.binOf(86_000), a.fmt(86_000), a.fmtLong(86_000)]).toEqual([
      86_000, 1, 16, "0:21", "Int +0:21",
    ]);
    expect(a.toX(1, 45_000)).toBe(45_000); // still P1 in kill B
  });
  it("exact phase bands and per-phase n-th ability uses", () => {
    expect(phaseBands(r, a).map((b) => [b.id, b.median, b.end, b.p25, b.p75])).toEqual([
      [1, 0, 60_000, 0, 0],
      [2, 65_000, 135_000, 65_000, 65_000],
    ]);
    const nova = abilityTracks(r, a)[0]!;
    expect(nova.uses.map((u) => [u.segment, u.nth, u.n, u.median])).toEqual([
      [0, 1, 3, 11_000],
      [1, 1, 2, 92_500], // 70 s in A (+30 s), 75 s in B (+25 s)
    ]);
  });
  it("heatmap bins never straddle phases", () => {
    const h = buildHeatmap(r, a);
    expect(h.rows.map((x) => x.cells.map((c) => c.bin))).toEqual([[2], [16]]);
  });
  it("repeated phases get their own column; kills without phases fall back to one", () => {
    const k = { ...r.kills[0]!, phases: [[1, 0], [2, 40_000], [1, 60_000]] as Array<[number, number]> };
    expect(killPhaseSpans(k, 1).map((s) => [s.key, s.start, s.end])).toEqual([
      ["1#1", 0, 40_000],
      ["2#1", 40_000, 60_000],
      ["1#2", 60_000, 100_000],
    ]);
    const bare: BossResponse = { ...r, phases: [], kills: r.kills.map((x) => ({ ...x, phases: [] })) };
    const b = buildTimeAxis(bare, "phase", 5);
    expect(b.segments.map((s) => [s.name, s.from, s.to])).toEqual([["Whole fight", 0, 120_000]]);
    expect(b.toX(0, 61_000)).toBe(61_000);
  });
});

describe("cdAssociations", () => {
  const r = resp();
  it("closest mechanic use within the window, with share and delay", () => {
    const [am, slt] = cdAssociations(r, [0, 1], new Set([0, 1]));
    expect(am).toMatchObject({ name: "Aura Mastery", casts: 4, unmatched: 0 });
    expect(am!.top).toHaveLength(1);
    expect(am!.top[0]).toMatchObject({ name: "Nova", nth: 1, casts: 4, share: 1, kills: 3 });
    expect(am!.top[0]!.delay.median).toBe(2000);
    // SLT at 61 s: next Nova at 70 s is 9 s later (beyond the 5 s pre-cast window)
    expect(slt).toMatchObject({ casts: 1, unmatched: 1, top: [] });
  });
  it("only the chosen abilities count", () => {
    const [am] = cdAssociations(r, [0], new Set([1]));
    expect(am!.unmatched).toBe(3);
    expect(am!.top[0]).toMatchObject({ name: "Rare", nth: 1, casts: 1, share: 0.25 });
    expect(am!.top[0]!.delay.median).toBe(7000);
  });
  it("a cast before the mechanic gives a negative delay", () => {
    const [slt] = cdAssociations(r, [1], new Set([0]), { beforeMs: 10_000, afterMs: 15_000 });
    expect(slt!.top[0]).toMatchObject({ nth: 2, casts: 1 });
    expect(slt!.top[0]!.delay.median).toBe(-9000);
  });
});

describe("stripRows", () => {
  it("one row per kill in order with its casts, boss uses and phases", () => {
    const r = resp();
    const rows = stripRows(r, buildTimeAxis(r, "absolute", 5), [1, 0], 0, 0);
    expect(rows.map((x) => x.kill)).toEqual([1, 0]);
    expect(rows[0]).toEqual({
      kill: 1,
      casts: [{ x: 14_000, slot: 0, t: 14_000 }],
      boss: [
        { x: 12_000, t: 12_000 },
        { x: 75_000, t: 75_000 },
      ],
      phases: [
        { id: 1, from: 0, to: 49_999 },
        { id: 2, from: 50_000, to: 119_999 },
      ],
    });
  });
});
