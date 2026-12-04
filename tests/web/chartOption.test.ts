import { describe, expect, it } from "vitest";
import { buildTimeAxis } from "../../src/shared/timeAxis";
import { abilityTracks, buildHeatmap, phaseBands } from "../../src/shared/timeline";
import { chartLayout, specGroups, classOf, heatmapRowAt, killMarksPatch, rowHighlightPatch, shorten } from "../../src/web/chartOption";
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
