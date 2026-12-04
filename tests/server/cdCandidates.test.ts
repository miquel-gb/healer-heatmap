import { describe, expect, it } from "vitest";
import fixture from "../fixtures/discover-cds-kill.json";
import classesRaw from "../fixtures/classes.json";
import { normalizeClasses } from "../../src/server/zones";
import { parseFight } from "../../src/server/steps/fight";
import { WclFightReport } from "../../src/server/wcl/schemas";
import { candidatesYaml, cdCandidates, guessKind, roundCd, type SampledKill } from "../../src/tools/cdCandidates";

const classes = normalizeClasses(classesRaw);
// Real kill maX38LnWgwcDBRFh#1 (Resto Druid + Disc): healers' casts only (trimmed fixture)
const detail = parseFight(fixture.fight, { code: "maX38LnWgwcDBRFh", fightId: 1 }, classes, 0).detail;
const actors = WclFightReport.parse(fixture.fight).reportData.report!.masterData!.actors;
const kill: SampledKill = {
  code: detail.code,
  fightId: detail.fightId,
  fightStartMs: detail.fightStartMs,
  durationMs: detail.durationMs,
  healers: detail.healers,
  actorClass: new Map(actors.map((a) => [a.id, a.subType ?? "?"])),
  events: fixture.events,
};
const abilities = new Map(fixture.abilities.map((a) => [a.gameID, { name: a.name, icon: a.icon }]));

describe("cdCandidates (real kill)", () => {
  const cands = cdCandidates([kill], { abilities, catalogIds: new Set([740]) });
  const find = (spec: string, name: string) => cands.find((c) => c.spec === spec && c.name === name);

  it("covers the kill's healer specs", () => {
    expect(detail.compSignature).toBe("Druid-Restoration|Priest-Discipline");
    expect(new Set(cands.map((c) => c.spec))).toEqual(new Set(["Druid-Restoration", "Priest-Discipline"]));
  });
  it("accepts raid cooldowns and marks catalog spells", () => {
    const tranq = find("Druid-Restoration", "Tranquility");
    expect(tranq).toMatchObject({ spellId: 740, presence: 1, rejected: [], inCatalog: true, kind: "raid_cd" });
    expect(find("Priest-Discipline", "Evangelism")?.rejected).toEqual([]);
  });
  it("rejects spammable spells and periodic tick IDs", () => {
    expect(find("Druid-Restoration", "Rejuvenation")?.rejected[0]).toMatch(/^recast after/);
    expect(cands.find((c) => c.spellId === 157982)?.rejected[0]).toMatch(/^recast after/); // Tranquility ticks
  });
  it("YAML proposal lists only accepted spells, per spec", () => {
    const yaml = candidatesYaml(cands);
    expect(yaml).toContain("Druid-Restoration:\n");
    expect(yaml).toContain("{id: 740, name: \"Tranquility\"");
    expect(yaml).not.toContain("Rejuvenation\"");
  });
});

describe("cdCandidates (synthetic)", () => {
  const healer = (actorId: number, classSlug: string, specSlug: string) => ({
    actorId, name: `h${actorId}`, classSlug, specSlug, classId: 1, specId: 1,
  });
  const cast = (sourceID: number, abilityGameID: number, timestamp: number, targetID = -1) => ({ type: "cast", sourceID, abilityGameID, timestamp, targetID });
  const k = (events: unknown[], code = "a"): SampledKill => ({
    code, fightId: 1, fightStartMs: 0, durationMs: 300_000,
    healers: [healer(1, "Paladin", "Holy")],
    actorClass: new Map([[1, "Paladin"], [2, "Mage"]]),
    events,
  });

  it("presence counts healer-kills; low presence is rejected", () => {
    const c = cdCandidates([k([cast(1, 10, 1000)]), k([], "b"), k([], "c")], { abilities: new Map() });
    expect(c[0]).toMatchObject({ spellId: 10, samples: 3, rejected: ["presence 33%"], name: "#10", minIntervalS: null });
  });
  it("spells cast by several classes are rejected (potions, trinkets)", () => {
    const c = cdCandidates([k([cast(1, 20, 1000), cast(2, 20, 5000)])], { abilities: new Map() });
    expect(c[0]!.rejected).toEqual(["shared by Mage, Paladin"]);
  });
  it("min interval and uses per kill", () => {
    const c = cdCandidates([k([cast(1, 30, 0), cast(1, 30, 125_000), cast(1, 30, 300_000), { type: "begincast", sourceID: 1, abilityGameID: 30, timestamp: 1 }])], {
      abilities: new Map(),
    });
    expect(c[0]).toMatchObject({ usesPerKill: 3, minIntervalS: 125, rejected: [] });
    expect(cdCandidates([k([cast(1, 30, 0), cast(1, 30, 30_000)])], { abilities: new Map() })[0]!.rejected).toEqual(["recast after 30s"]);
  });
  it("guessKind", () => {
    expect(guessKind([{ source: 1, target: null }, { source: 1, target: -1 }])).toBe("raid_cd");
    expect(guessKind([{ source: 1, target: 1 }])).toBe("personal");
    expect(guessKind([{ source: 1, target: 5 }, { source: 1, target: 6 }, { source: 1, target: -1 }])).toBe("external");
  });
  it("roundCd", () => {
    expect([roundCd(181), roundCd(191), roundCd(142), roundCd(87), roundCd(57), roundCd(3)]).toEqual([180, 180, 150, 90, 60, 10]);
  });
});
