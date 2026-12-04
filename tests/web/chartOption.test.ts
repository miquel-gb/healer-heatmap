import { describe, expect, it } from "vitest";
import { buildTimeAxis } from "../../src/shared/timeAxis";
import { abilityTracks, buildHeatmap, phaseBands } from "../../src/shared/timeline";
import {
  chartLayout,
  classOf,
  guidesPatch,
  heatmapRowAt,
  killMarksPatch,
  rowHighlightPatch,
  rowLabel,
  selectionAt,
  selectionPatch,
  shorten,
  specGroups,
  trackAt,
} from "../../src/web/chartOption";
import { resp } from "../helpers/bossResponse";

function input() {
  const r = resp();
  const axis = buildTimeAxis(r, "absolute", 5);
  return { r, heatmap: buildHeatmap(r, axis), phases: phaseBands(r, axis), tracks: abilityTracks(r, axis) };
}

describe("heatmap helpers", () => {
  it("groups rows by spec", () => {
    expect(classOf("Druid-Restoration")).toBe("Druid");
    expect(specGroups(input().heatmap)).toEqual([
      { spec: "Paladin-Holy", from: 0, to: 0 },
      { spec: "Shaman-Restoration", from: 1, to: 1 },
    ]);
  });
  it("finds the row under the pointer", () => {
    const x = input();
    const g = chartLayout(x).grids[2]!;
    expect(heatmapRowAt(chartLayout(x), 2, g.top + 1)).toBe(0);
    expect(heatmapRowAt(chartLayout(x), 2, g.top + 25)).toBe(1);
    expect(heatmapRowAt(chartLayout(x), 2, g.top - 1)).toBeNull();
    expect(heatmapRowAt(chartLayout(x), 2, g.top + g.height)).toBeNull();
  });
  it("patches: highlighted row and the casts of one kill", () => {
    expect(rowHighlightPatch(3)).toEqual({ series: [{ id: "rowHighlight", data: [[0, 3]] }] });
    expect(rowHighlightPatch(null).series[0]!.data).toEqual([]);
    // kill 0: Aura Mastery at 12 s (row 0), Spirit Link Totem at 61 s (row 1)
    expect(killMarksPatch(input(), 0).series[0]!.data).toEqual([[0, 0]]); // veil on
    expect(killMarksPatch(input(), 0).series[1]!.data).toEqual([
      [12_000, 0],
      [61_000, 1],
    ]);
    expect(killMarksPatch(input(), null).series.map((x) => x.data)).toEqual([[], []]);
  });
  it("shortens long names", () => {
    expect(shorten("Invoke Yu'lon, the Jade Serpent", 24)).toBe("Invoke Yu'lon, the Jade…");
    expect(shorten("Tranquility", 24)).toBe("Tranquility");
  });
});

describe("damage track", () => {
  it("adds a 4th grid between the boss abilities and the heatmap only when there is damage", async () => {
    const { damageCurve } = await import("../../src/shared/damage");
    const { buildChartOption } = await import("../../src/web/chartOption");
    const x = input();
    expect(chartLayout(x).grids).toHaveLength(3);
    x.r.kills[0]!.dmg = { t0: 0, step: 1000, v: Array(100).fill(1000) };
    const withDmg = { ...x, damage: damageCurve(x.r, x.heatmap.axis) };
    const [, g1, g2, g3] = chartLayout(withDmg).grids;
    expect(g3!.top).toBeGreaterThan(g1!.top + g1!.height);
    expect(g2!.top).toBeGreaterThan(g3!.top + g3!.height);
    const opt = buildChartOption(withDmg) as { series: Array<{ id?: string; xAxisIndex?: number }>; xAxis: unknown[] };
    expect(opt.xAxis).toHaveLength(4);
    expect(opt.series.at(-1)).toMatchObject({ id: "damage", xAxisIndex: 3 });
    // series indices before it are unchanged (visualMap targets series 2 = heatmap)
    expect((opt.series[2] as { name?: string }).name).toBe("heatmap");
  });
});

describe("linked selection and guides", () => {
  it("a heatmap cell click selects the CD, the bin and its kills; a label click only the CD", () => {
    const x = input();
    // row 0 = Aura Mastery, bin 2 (10–15 s): kills 0, 1, 2
    expect(selectionAt(x, { componentType: "series", seriesName: "heatmap", value: [10_000, 0, 100, 15_000, 2] })).toEqual({
      spellIdx: 0,
      bin: 2,
      kills: [0, 1, 2],
    });
    expect(selectionAt(x, { componentType: "yAxis", yAxisIndex: 2, value: rowLabel(x.heatmap.rows[1]!) })).toEqual({ spellIdx: 1, bin: null, kills: null });
    expect(selectionAt(x, { componentType: "series", seriesName: "boss", value: [1, 0] })).toBeUndefined();
  });
  it("outlines the selected cell", () => {
    const x = input();
    expect(selectionPatch(x, { spellIdx: 0, bin: 2, kills: [0] }).series[0]!.data).toEqual([[10_000, 0, 15_000]]);
    expect(selectionPatch(x, { spellIdx: 0, bin: null, kills: null }).series[0]!.data).toEqual([]);
    expect(selectionPatch(x, null).series[0]!.data).toEqual([]);
  });
  it("hovering a boss ability (dot or label) draws a guide at each of its uses", () => {
    const x = input();
    const nova = x.tracks.findIndex((t) => t.name === "Nova");
    expect(trackAt(x, { componentType: "series", seriesName: "boss", value: [11_000, nova] })).toBe(nova);
    expect(trackAt(x, { componentType: "yAxis", yAxisIndex: 1, value: "Nova" })).toBe(nova);
    expect(trackAt(x, { componentType: "yAxis", yAxisIndex: 2, value: "Nova" })).toBeNull();
    expect(guidesPatch(x, nova).series[0]!.data).toEqual(x.tracks[nova]!.uses.map((u) => [u.median, nova]));
    expect(guidesPatch(x, null).series[0]!.data).toEqual([]);
  });
});
