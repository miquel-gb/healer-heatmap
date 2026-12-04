import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { buildCdCatalog, castsFilterExpression, fnv1a } from "../../src/shared/cdCatalog";

describe("buildCdCatalog", () => {
  it("loads config/cds.yaml keyed by Class-Spec labels", () => {
    const c = buildCdCatalog(parse(readFileSync(resolve(__dirname, "../../config/cds.yaml"), "utf8")));
    expect(c.spells.length).toBeGreaterThan(0);
    expect(c.spells.every((s) => /^[A-Za-z]+-[A-Za-z]+$/.test(s.spec))).toBe(true);
    expect(c.ids).toEqual([...c.ids].sort((a, b) => a - b));
    expect(c.version).toMatch(/^[0-9a-f]{8}$/);
  });
  it("version depends only on the set of spell IDs", () => {
    const a = buildCdCatalog({ "Druid-Restoration": [{ id: 2, name: "B", cd: 1, kind: "raid_cd" }], "Paladin-Holy": [{ id: 1, name: "A", cd: 1, kind: "raid_cd" }] });
    const b = buildCdCatalog({ "Paladin-Holy": [{ id: 1, name: "Renamed", cd: 9, kind: "raid_cd" }, { id: 2, name: "B", cd: 1, kind: "raid_cd" }] });
    const c = buildCdCatalog({ "Paladin-Holy": [{ id: 1, name: "A", cd: 1, kind: "raid_cd" }] });
    expect(a.version).toBe(b.version);
    expect(a.version).not.toBe(c.version);
  });
  it("rejects bad keys, kinds and duplicates", () => {
    expect(() => buildCdCatalog({ RestoDruid: [] , "x y": [] })).toThrow();
    expect(() => buildCdCatalog({ "Paladin-Holy": [{ id: 1, name: "A", cd: 1, kind: "nope" }] })).toThrow();
    expect(() =>
      buildCdCatalog({ "Paladin-Holy": [{ id: 1, name: "A", cd: 1, kind: "raid_cd" }, { id: 1, name: "A", cd: 1, kind: "raid_cd" }] }),
    ).toThrow(/twice/);
  });
  it("filter expression and hash", () => {
    expect(castsFilterExpression([740, 115310])).toBe("ability.id IN (740, 115310)");
    expect(() => castsFilterExpression([])).toThrow();
    expect(fnv1a("")).toBe("811c9dc5");
  });
});
