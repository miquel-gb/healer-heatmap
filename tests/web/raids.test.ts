import { describe, expect, it } from "vitest";
import zonesFx from "../fixtures/zones.json";
import { defaultRaid, listRaids } from "../../src/web/raids";

// Same shape as /api/zones (web tests must not import src/server)
const expansions = zonesFx.worldData.expansions.map((e) => ({
  id: e.id,
  name: e.name,
  zones: (e.zones ?? []).map((x) => ({
    id: x.id,
    name: x.name,
    frozen: !!x.frozen,
    difficulties: (x.difficulties ?? []).map((d) => ({ id: d.id, name: d.name, sizes: d.sizes ?? [] })),
    encounters: (x.encounters ?? []).map((n) => ({ id: n.id, name: n.name })),
  })),
}));
const z = { expansions, classes: [], meta: { fetchedAt: "", source: "cache" as const, ttlHours: 24 } };

describe("raid list (real zones)", () => {
  const raids = listRaids(z);
  it("keeps raids only, current first", () => {
    const names = raids.map((r) => r.name);
    expect(names).toContain("The Venomous Abyss");
    expect(names.some((n) => /Mythic\+|Arena|Delves|Complete Raid|Dummy/.test(n))).toBe(false);
    const firstFrozen = raids.findIndex((r) => r.frozen);
    expect(raids.slice(firstFrozen).every((r) => r.frozen)).toBe(true);
  });
  it("defaults to the current raid, not its PTR copy", () => {
    expect(defaultRaid(raids)?.id).toBe(53);
    expect(defaultRaid([])).toBeNull();
  });
});
