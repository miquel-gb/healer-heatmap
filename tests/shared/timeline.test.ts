import { describe, expect, it } from "vitest";
import type { BossResponse } from "../../src/shared/schema";
import {
  abilityTracks,
  buildHeatmap,
  fmtTime,
  killUrl,
  ordinal,
  orderKills,
  phaseBands,
  quantile,
  spread,
  usesNear,
} from "../../src/shared/timeline";

/** Small response: 3 kills; specs: 0 Paladin-Holy, 1 Shaman-Restoration. */
function resp(): BossResponse {
  return {
    encounter: { id: 1, name: "Boss", difficulty: 5 },
    generatedAt: "",
    phases: [
      { id: 1, name: "P1", intermission: false },
      { id: 2, name: "Int", intermission: true },
    ],
    spells: [
      { id: 31821, name: "Aura Mastery", spec: "Paladin-Holy", kind: "raid_cd", cd: 180 },
      { id: 98008, name: "Spirit Link Totem", spec: "Shaman-Restoration", kind: "raid_cd", cd: 180 },
      { id: 740, name: "Tranquility", spec: "Druid-Restoration", kind: "raid_cd", cd: 180 },
      { id: 114052, name: "Ascendance", spec: "Shaman-Restoration", kind: "raid_cd", cd: 180 },
    ],
    specs: ["Paladin-Holy", "Shaman-Restoration"],
    bossAbilities: [
      { id: 10, name: "Nova", kind: "raid_damage", source: "cast", show: true },
      { id: 20, name: "Rare", kind: "raid_damage", source: "damage", show: true },
    ],
    kills: [
      { code: "A", fid: 1, rank: 2, guild: "g", region: "EU", date: 300, dur: 100_000, healers: [0, 1], names: ["p", "s"], phases: [[1, 0], [2, 40_000]], boss: true },
      { code: "B", fid: 2, rank: 1, guild: "g", region: "EU", date: 100, dur: 120_000, healers: [0], names: ["p"], phases: [[1, 0], [2, 50_000]], boss: true },
      { code: "C", fid: 3, rank: 3, guild: "g", region: "US", date: 200, dur: 90_000, healers: [0, 0], names: ["p1", "p2"], phases: [[1, 0], [2, 60_000]], boss: true },
    ],
    casts: [
      [0, 0, 0, 12_000],
      [1, 0, 0, 14_000],
      [2, 0, 0, 11_000],
      [2, 1, 0, 13_000], // second paladin, same bin → counts once for kill 2
      [0, 1, 1, 61_000],
    ],
    bossEvents: [
      [0, 0, 10_000],
      [0, 0, 70_000],
      [1, 0, 12_000],
      [1, 0, 75_000],
      [2, 0, 11_000],
      [0, 1, 5_000],
    ],
    meta: {
      metric: "speed", filter: "", mode: "include", top: 25, region: null, rankingFetchedAt: "", rankingSource: "cache",
      candidates: 3, rejected: 0, failed: 0, partial: false, warnings: [], wclRequests: 0, pointsLeft: null,
    },
  };
}

describe("quantile / spread / fmtTime / ordinal", () => {
  it("interpolates", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10], 0.25)).toBe(10);
    expect(Number.isNaN(quantile([], 0.5))).toBe(true);
    expect(spread([3, 1, 2])).toEqual({ n: 3, median: 2, p25: 1.5, p75: 2.5 });
  });
  it("formats", () => {
    expect(fmtTime(102_999)).toBe("1:42");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
    expect(killUrl("A", 1)).toBe("https://www.warcraftlogs.com/reports/A#fight=1");
  });
});

describe("buildHeatmap", () => {
  const h = buildHeatmap(resp(), 5);
  it("covers the longest kill", () => {
    expect(h).toMatchObject({ binMs: 5000, bins: 24 });
  });
  it("one row per cast CD of a present spec, grouped by spec; never-cast CDs dropped", () => {
    expect(h.rows.map((r) => r.name)).toEqual(["Aura Mastery", "Spirit Link Totem"]);
  });
  it("percent of kills with the spec, once per kill and bin", () => {
    const am = h.rows[0]!;
    expect(am.n).toBe(3);
    expect(am.casts).toBe(4);
    expect(am.cells.map((c) => [c.bin, c.kills, c.pct])).toEqual([[2, [0, 1, 2], 1]]);
    const slt = h.rows[1]!;
    expect(slt.n).toBe(1); // only kill 0 has a shaman
    expect(slt.cells).toEqual([{ bin: 12, kills: [0], pct: 1 }]);
  });
  it("bin size changes the grouping", () => {
    const h2 = buildHeatmap(resp(), 2);
    expect(h2.rows[0]!.cells.map((c) => c.bin)).toEqual([5, 6, 7]);
    expect(h2.rows[0]!.cells.map((c) => c.kills)).toEqual([[2], [0, 2], [1]]); // 11 s | 12 s, 13 s | 14 s
  });
});

describe("phaseBands", () => {
  it("median start and IQR per phase, end at the next phase", () => {
    const b = phaseBands(resp());
    expect(b.map((x) => [x.id, x.name, x.intermission, x.median, x.end])).toEqual([
      [1, "P1", false, 0, 50_000],
      [2, "Int", true, 50_000, 100_000],
    ]);
    expect([b[1]!.p25, b[1]!.p75]).toEqual([45_000, 55_000]);
  });
});

describe("abilityTracks / usesNear", () => {
  it("n-th use spread across kills; rare uses dropped", () => {
    const t = abilityTracks(resp());
    expect(t).toHaveLength(1); // "Rare" happens in 1 of 3 kills
    expect(t[0]!.uses.map((u) => [u.nth, u.n, u.median])).toEqual([
      [1, 3, 11_000],
      [2, 2, 72_500],
    ]);
    expect(abilityTracks(resp(), 0).map((x) => x.name)).toEqual(["Nova", "Rare"]);
  });
  it("finds uses near a window", () => {
    const t = abilityTracks(resp());
    expect(usesNear(t, 15_000, 20_000)).toEqual([{ name: "Nova", nth: 1, median: 11_000 }]);
    expect(usesNear(t, 30_000, 35_000)).toEqual([]);
  });
});

describe("orderKills", () => {
  it("by rank or by date (oldest first)", () => {
    expect(orderKills(resp(), "rank")).toEqual([1, 0, 2]);
    expect(orderKills(resp(), "date")).toEqual([1, 2, 0]);
  });
});
