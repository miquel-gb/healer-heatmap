import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import zones from "../fixtures/zones.json";
import { buildBossCatalog, idsBySource } from "../../src/shared/bossCatalog";

const base = {
  encounter: 1,
  difficulty: 5,
  abilities: [
    { id: 10, name: "A", kind: "raid_damage", source: "cast" },
    { id: 20, name: "B", kind: "tank", source: "damage", show: false },
    { id: 30, name: "C", kind: "raid_damage", source: "debuff", merge_s: 5 },
  ],
};

describe("buildBossCatalog", () => {
  it("applies defaults (show true, merge window per source)", () => {
    const c = buildBossCatalog(base);
    expect(c.abilities.map((a) => [a.id, a.show, a.mergeS])).toEqual([
      [10, true, 1],
      [20, false, 3],
      [30, true, 5],
    ]);
    expect(idsBySource(c, "damage")).toEqual([20]);
  });
  it("version changes with what is fetched, not with names/kind/show", () => {
    const v = buildBossCatalog(base).version;
    const renamed = { ...base, abilities: base.abilities.map((a) => ({ ...a, name: "x", show: false, kind: "mechanic" })) };
    expect(buildBossCatalog(renamed).version).toBe(v);
    const otherSource = { ...base, abilities: [{ ...base.abilities[0]!, source: "damage" }, ...base.abilities.slice(1)] };
    expect(buildBossCatalog(otherSource).version).not.toBe(v);
  });
  it("rejects duplicates and bad values", () => {
    expect(() => buildBossCatalog({ ...base, abilities: [base.abilities[0], base.abilities[0]] })).toThrow(/twice/);
    expect(() => buildBossCatalog({ ...base, abilities: [{ ...base.abilities[0], source: "nope" }] })).toThrow();
  });
});

describe("config/bosses/*.yaml", () => {
  const dir = resolve(__dirname, "../../config/bosses");
  const files = readdirSync(dir).filter((f) => f.endsWith(".yaml"));
  const encounters = new Set(zones.worldData.expansions.flatMap((e) => (e.zones ?? []).flatMap((z) => (z.encounters ?? []).map((x) => x.id))));
  it.each(files)("%s is valid, named after a real encounter and shows something", (f) => {
    const c = buildBossCatalog(parse(readFileSync(resolve(dir, f), "utf8")));
    expect(f).toBe(`${c.encounterId}.yaml`);
    expect(encounters.has(c.encounterId)).toBe(true);
    expect(c.abilities.some((a) => a.show)).toBe(true);
  });
});
