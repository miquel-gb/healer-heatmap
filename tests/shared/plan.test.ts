import { describe, expect, it } from "vitest";
import { buildPlan, mrtNote, specDisplay, type PlanOptions } from "../../src/shared/plan";
import type { BossResponse } from "../../src/shared/schema";
import { buildTimeAxis, type TimeMode } from "../../src/shared/timeAxis";
import { abilityTracks, buildHeatmap } from "../../src/shared/timeline";
import { resp } from "../helpers/bossResponse";

const RAID: PlanOptions = { minShare: 0.5, kinds: new Set(["raid_cd"]), minKills: 1 };

function plan(r: BossResponse, mode: TimeMode = "absolute", opts: PlanOptions = RAID) {
  const axis = buildTimeAxis(r, mode, 5);
  return { axis, entries: buildPlan(r, buildHeatmap(r, axis), abilityTracks(r, axis), opts) };
}

describe("buildPlan", () => {
  it("one entry per used window: median time, share and closest boss ability", () => {
    const { entries } = plan(resp());
    expect(entries.map((e) => [e.name, e.x, e.kills, e.share])).toEqual([
      ["Aura Mastery", 12_500, 3, 1], // 11, 12, 13, 14 s in the three paladin kills
      ["Spirit Link Totem", 61_000, 1, 1],
    ]);
    expect(entries[0]!.near).toEqual({ name: "Nova", nth: 1, deltaMs: 1500 });
    expect(entries[1]!.near).toBeNull(); // 2nd Nova ≈ 72.5 s is too far
  });

  it("filters by share and by kind", () => {
    const r = resp();
    r.casts = r.casts.filter(([k, , s]) => !(s === 0 && k === 2)); // Aura Mastery in 2 of 3 kills
    expect(plan(r, "absolute", { ...RAID, minShare: 0.7 }).entries.map((e) => e.name)).toEqual(["Spirit Link Totem"]);
    expect(plan(resp(), "absolute", { ...RAID, kinds: new Set(["external"]) }).entries).toEqual([]);
  });

  it("needs a minimum number of kills, and can be limited to some specs", () => {
    // Spirit Link Totem: 1 kill (the only one with a shaman)
    expect(plan(resp(), "absolute", { ...RAID, minKills: 3 }).entries.map((e) => e.name)).toEqual(["Aura Mastery"]);
    expect(plan(resp(), "absolute", { ...RAID, specs: new Set(["Shaman-Restoration"]) }).entries.map((e) => e.name)).toEqual([
      "Spirit Link Totem",
    ]);
  });

  it("the same CD twice within its cooldown keeps the most used window", () => {
    const r = resp();
    r.casts.push([0, 0, 0, 40_000], [1, 0, 0, 41_000]);
    expect(plan(r).entries.filter((e) => e.name === "Aura Mastery").map((e) => e.x)).toEqual([12_500]);
    r.spells[0]!.cd = 10;
    expect(plan(r).entries.filter((e) => e.name === "Aura Mastery").map((e) => e.x)).toEqual([12_500, 40_500]);
  });

  it("phase axis: time into the phase", () => {
    const slt = plan(resp(), "phase").entries.find((e) => e.name === "Spirit Link Totem")!;
    expect([slt.segment, slt.offsetMs]).toEqual([1, 21_000]); // 61 s, Int started at 40 s in kill A
  });
});

describe("mrtNote", () => {
  it("MRT timer lines with spell icons, player names and details", () => {
    const { axis, entries } = plan(resp());
    expect(mrtNote(axis, entries, { names: { "Paladin-Holy": "Pala" }, details: true, title: "Boss" })).toBe(
      [
        "Boss",
        "{time:0:12}{spell:31821} Pala - Aura Mastery (1st Nova · 100%)",
        "{time:1:01}{spell:98008} Restoration Shaman - Spirit Link Totem (100%)",
      ].join("\n"),
    );
    expect(mrtNote(axis, entries, { names: {}, details: false })).toBe(
      "{time:0:12}{spell:31821} Holy Paladin - Aura Mastery\n{time:1:01}{spell:98008} Restoration Shaman - Spirit Link Totem",
    );
  });
  it("phase timers carry the WCL phase id", () => {
    const { axis, entries } = plan(resp(), "phase");
    expect(mrtNote(axis, entries, { names: {}, details: false }).split("\n")[1]).toBe(
      "{time:0:21,p2}{spell:98008} Restoration Shaman - Spirit Link Totem",
    );
  });
  it("spec display names", () => {
    expect(specDisplay("Priest-Discipline")).toBe("Discipline Priest");
  });
});
