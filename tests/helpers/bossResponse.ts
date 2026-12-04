import type { BossResponse } from "../../src/shared/schema";

/** Small response: 3 kills; specs: 0 Paladin-Holy, 1 Shaman-Restoration. */
export function resp(): BossResponse {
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
