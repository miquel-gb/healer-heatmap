import { describe, expect, it, vi } from "vitest";
import zonesFixture from "../fixtures/zones.json";
import classesFixture from "../fixtures/classes.json";
import { getZones, normalizeClasses, normalizeZones } from "../../src/server/zones";
import { isFresh } from "../../src/server/cache";
import { ZonesResponse } from "../../src/shared/schema";
import type { WclClient } from "../../src/server/wcl/client";
import { fakeD1 } from "../helpers/fakeD1";

const H = 3_600_000;

function fakeClient(impl?: () => Promise<unknown>) {
  const query = vi.fn(impl ?? (async () => ({ data: { ...zonesFixture, ...classesFixture }, rateLimit: null })));
  return { client: { query } as unknown as WclClient, query };
}

describe("normalizeZones / normalizeClasses (real fixtures)", () => {
  it("parses zones, newest first, with raids, bosses and difficulties", () => {
    const exps = normalizeZones(zonesFixture);
    expect(exps.length).toBeGreaterThan(0);
    expect(exps.map((e) => e.id)).toEqual([...exps.map((e) => e.id)].sort((a, b) => b - a));
    const raid = exps.flatMap((e) => e.zones).find((z) => z.id === 53);
    expect(raid?.name).toBe("The Venomous Abyss");
    expect(raid?.encounters.some((e) => e.id === 3470)).toBe(true);
    expect(raid?.difficulties.map((d) => d.name)).toEqual(expect.arrayContaining(["Mythic", "Heroic"]));
  });

  it("classes/specs contain the IDs from the real filter examples (SPEC §3)", () => {
    const cls = normalizeClasses(classesFixture);
    const id = (cls_: string, spec: string) => {
      const c = cls.find((x) => x.slug === cls_)!;
      return [c.id, c.specs.find((s) => s.slug === spec)!.id];
    };
    expect(id("Paladin", "Holy")).toEqual([6, 1]);
    expect(id("Monk", "Mistweaver")).toEqual([5, 2]);
    expect(id("Priest", "Holy")).toEqual([7, 2]);
    expect(id("Evoker", "Preservation")).toEqual([13, 2]);
  });

  it("tolerates null lists", () => {
    const exps = normalizeZones({
      worldData: { expansions: [{ id: 1, name: "X", zones: [{ id: 2, name: "Z", frozen: null, difficulties: null, encounters: null }] }] },
    });
    expect(exps[0]!.zones[0]).toEqual({ id: 2, name: "Z", frozen: false, difficulties: [], encounters: [] });
  });
});

describe("isFresh", () => {
  it("respects the TTL", () => {
    expect(isFresh(0, 24 * H, 24 * H - 1)).toBe(true);
    expect(isFresh(0, 24 * H, 24 * H)).toBe(false);
  });
});

describe("getZones (D1 cache)", () => {
  it("first call fetches from WCL and stores; the second comes from D1 without spending points", async () => {
    const db = fakeD1();
    const { client, query } = fakeClient();
    let now = 1_000;
    const r1 = await getZones(db, () => client, { ttlHours: 24, now: () => now });
    expect(r1.meta.source).toBe("wcl");
    expect(ZonesResponse.parse(r1)).toBeTruthy();
    expect(db.meta.has("zones") && db.meta.has("classes")).toBe(true);
    now += 23 * H;
    const r2 = await getZones(db, () => client, { ttlHours: 24, now: () => now });
    expect(r2.meta.source).toBe("cache");
    expect(r2.expansions).toEqual(r1.expansions);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("fetches again once expired", async () => {
    const db = fakeD1();
    const { client, query } = fakeClient();
    let now = 0;
    await getZones(db, () => client, { ttlHours: 24, now: () => now });
    now = 25 * H;
    const r = await getZones(db, () => client, { ttlHours: 24, now: () => now });
    expect(r.meta.source).toBe("wcl");
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("serves the expired cache with a warning if WCL fails; without cache it rethrows", async () => {
    const db = fakeD1();
    let now = 0;
    await getZones(db, () => fakeClient().client, { ttlHours: 24, now: () => now });
    now = 48 * H;
    const failing = fakeClient(async () => {
      throw new Error("down");
    }).client;
    const r = await getZones(db, () => failing, { ttlHours: 24, now: () => now });
    expect(r.meta.source).toBe("stale-cache");
    expect(r.meta.warning).toContain("down");
    await expect(getZones(fakeD1(), () => failing, { ttlHours: 24 })).rejects.toThrow("down");
  });
});

describe("healerSpecsFrom", () => {
  it("resolves catalog labels to WCL IDs and names", async () => {
    const { healerSpecsFrom } = await import("../../src/server/zones");
    const cls = normalizeClasses(classesFixture);
    const hs = healerSpecsFrom(cls, ["Paladin-Holy", "Evoker-Preservation", "Paladin-Holy", "Nope-X"]);
    expect(hs).toEqual([
      { label: "Evoker-Preservation", classId: 13, specId: 2, className: "Evoker", specName: "Preservation" },
      { label: "Paladin-Holy", classId: 6, specId: 1, className: "Paladin", specName: "Holy" },
    ]);
  });
});
