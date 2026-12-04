import { describe, expect, it } from "vitest";
import fixture from "../fixtures/discover-boss-kill.json";
import damageTaken from "../fixtures/damage-taken.json";
import { bossCandidates, bossCandidatesYaml, countWaves, type BossSample } from "../../src/tools/bossCandidates";
import { damageRows } from "../../src/tools/discoverBossAbilities";
import { buildBossCatalog } from "../../src/shared/bossCatalog";
import { parse } from "yaml";

const names = new Map(fixture.abilities as Array<[number, string]>);

describe("damageRows (real DamageTaken table)", () => {
  it("one row per player and ability", () => {
    const rows = damageRows(damageTaken.reportData.report.table);
    expect(rows.length).toBeGreaterThan(20);
    expect(rows[0]).toMatchObject({ abilityId: 1288772, name: "Soulcoil Rite" });
    expect(rows.every((r) => r.total >= 0 && r.playerId > 0)).toBe(true);
    expect(damageRows(null)).toEqual([]);
  });
});

describe("bossCandidates (real kill of boss 3470)", () => {
  const cands = bossCandidates([fixture.sample as BossSample], { abilityNames: names });
  it("the biggest raid-wide damage is shown as raid_damage", () => {
    const shown = cands.filter((c) => c.show);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((c) => c.kind === "raid_damage")).toBe(true);
    expect(cands[0]!.damageShare).toBeGreaterThan(0.1);
  });
  it("tank damage is classified as tank, enemy-only casts as hidden mechanics", () => {
    expect(cands.find((c) => c.name === "Hollowing Strikes")?.kind).toBe("tank"); // only the tank takes it (Melee also hits dps here: adds)
    const mech = cands.filter((c) => c.kind === "mechanic");
    expect(mech.length).toBeGreaterThan(0);
    expect(mech.every((c) => !c.show && c.source === "cast")).toBe(true);
    // one mechanic per name
    expect(new Set(mech.map((c) => c.name)).size).toBe(mech.length);
  });
  it("writes a YAML that loads as a boss catalog", () => {
    const yaml = bossCandidatesYaml({ id: 3470, name: "Nek'zali", difficulty: 5 }, cands);
    const c = buildBossCatalog(parse(yaml));
    expect(c.encounterId).toBe(3470);
    expect(c.abilities.length).toBe(cands.length);
  });
});

describe("bossCandidates (synthetic)", () => {
  const sample = (i: number, extra: Partial<BossSample> = {}): BossSample => ({
    code: `k${i}`,
    fightId: 1,
    fightStartMs: 0,
    durationMs: 300_000,
    players: [1, 2, 3, 4],
    tanks: [1],
    casts: [
      { type: "cast", abilityGameID: 100, timestamp: 10_000 },
      { type: "cast", abilityGameID: 100, timestamp: 10_200 }, // same wave
      { type: "cast", abilityGameID: 100, timestamp: 70_000 },
      { type: "cast", abilityGameID: 300, timestamp: 5_000 },
    ],
    damage: [
      // "Nova" (cast 100, damage 101) hits everyone
      ...[1, 2, 3, 4].map((p) => ({ abilityId: 101, name: "Nova", playerId: p, total: 1000 })),
      // "Smash" hits only the tank
      { abilityId: 200, name: "Smash", playerId: 1, total: 800 },
      // "Bolt" hits one dps
      { abilityId: 400, name: "Bolt", playerId: 3, total: 500 },
    ],
    ...extra,
  });
  const names = new Map([
    [100, "Nova"],
    [300, "Summon Adds"],
  ]);
  const c = bossCandidates([sample(1), sample(2)], { abilityNames: names });
  const by = (n: string) => c.find((x) => x.name === n)!;

  it("links damage to the same-named cast and counts waves", () => {
    expect(by("Nova")).toMatchObject({ id: 100, source: "cast", damageId: 101, kind: "raid_damage", show: true, usesPerKill: 2, raidHit: 1 });
  });
  it("kinds by who is hit; no cast → timed from damage", () => {
    expect(by("Smash")).toMatchObject({ kind: "tank", source: "damage", id: 200, show: false });
    expect(by("Bolt")).toMatchObject({ kind: "targeted", source: "damage" });
    expect(by("Summon Adds")).toMatchObject({ kind: "mechanic", source: "cast", show: false, usesPerKill: 1 });
  });
  it("drops abilities seen in too few kills", () => {
    const rare = bossCandidates([sample(1), sample(2, { damage: [] , casts: [] }), sample(3, { damage: [], casts: [] })], { abilityNames: names });
    expect(rare).toEqual([]);
  });
  it("countWaves", () => {
    expect(countWaves([0, 500, 1200, 5000], 1000)).toBe(2);
    expect(countWaves([], 1000)).toBe(0);
  });
});
