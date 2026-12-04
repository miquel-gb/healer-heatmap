import { describe, expect, it, vi } from "vitest";
import fixture from "../fixtures/boss-events-3470.json";
import classesRaw from "../fixtures/classes.json";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { buildBossCatalog, type BossCatalog } from "../../src/shared/bossCatalog";
import { normalizeClasses } from "../../src/server/zones";
import { Budget, BudgetExhaustedError } from "../../src/server/budget";
import { getKillBossEvents, putKillCasts, putKillDetail } from "../../src/server/cache";
import { ensureBossEvents, fetchKillBossEvents, SOURCE_QUERY, toBossEvents } from "../../src/server/steps/bossEvents";
import { parseFight } from "../../src/server/steps/fight";
import type { WclClient } from "../../src/server/wcl/client";
import { sqliteD1 } from "../helpers/sqliteD1";

const classes = normalizeClasses(classesRaw);
const kill = parseFight(fixture.fight, { code: "yH78wTQRhYxZzM3C", fightId: 3 }, classes, 0).detail;
const catalog = buildBossCatalog(parse(readFileSync(resolve(__dirname, "../../config/bosses/3470.yaml"), "utf8")));
const key = "yH78wTQRhYxZzM3C#3";
const pagesBySource = fixture.pages as Record<string, unknown[]>;

/** Fake client: serves the fixture page of the requested source (by dataType). */
function bossClient(opts: { budgetAfter?: number } = {}) {
  let calls = 0;
  const query = vi.fn(async (_q: string, vars: Record<string, unknown>) => {
    if (opts.budgetAfter !== undefined && ++calls > opts.budgetAfter) {
      throw new BudgetExhaustedError({ limitPerHour: 3600, pointsSpentThisHour: 3590, pointsResetIn: 1, pointsLeft: 10, observedAt: 0 }, 50);
    }
    const source = Object.entries(SOURCE_QUERY).find(([, q]) => q.dataType === vars.dataType)![0];
    return { data: pagesBySource[source]![0], rateLimit: null };
  });
  return { client: { query, budget: new Budget() } as unknown as WclClient, query };
}

const events = (source: string) => (pagesBySource[source]![0] as { reportData: { report: { events: { data: unknown[] } } } }).reportData.report.events.data;

describe("toBossEvents", () => {
  const mini = buildBossCatalog({
    encounter: 1,
    abilities: [
      { id: 1, name: "Pulse", kind: "raid_damage", source: "damage" },
      { id: 2, name: "Cast", kind: "raid_damage", source: "cast" },
      { id: 3, name: "Dot", kind: "raid_damage", source: "debuff" },
    ],
  });
  const k = { fightStartMs: 1000, durationMs: 60_000 };
  it("merges hits closer than the window into one occurrence at the first hit", () => {
    const ev = [1000, 1500, 3200, 6000, 6100, 9000].map((timestamp) => ({ timestamp, type: "damage", abilityGameID: 1 }));
    // gaps: 500, 1700, 2800 (same wave, each <= 3 s), 100, 2900 → one wave
    expect(toBossEvents("damage", ev, k, mini)).toEqual([{ abilityId: 1, tMs: 0, kind: "damage" }]);
    const ev2 = [1000, 5000, 5500].map((timestamp) => ({ timestamp, type: "damage", abilityGameID: 1 }));
    expect(toBossEvents("damage", ev2, k, mini).map((e) => e.tMs)).toEqual([0, 4000]);
  });
  it("keeps only the event type of the source and abilities of that source", () => {
    const ev = [
      { timestamp: 2000, type: "begincast", abilityGameID: 2 },
      { timestamp: 2500, type: "cast", abilityGameID: 2 },
      { timestamp: 2500, type: "cast", abilityGameID: 1 }, // id 1 is a damage-source ability
      { timestamp: 3000, type: "removedebuff", abilityGameID: 3 },
    ];
    expect(toBossEvents("cast", ev, k, mini)).toEqual([{ abilityId: 2, tMs: 1500, kind: "cast" }]);
    expect(toBossEvents("debuff", ev, k, mini)).toEqual([]);
    expect(toBossEvents("debuff", [{ timestamp: 99_000, type: "applydebuff", abilityGameID: 3 }], k, mini)).toEqual([
      { abilityId: 3, tMs: 60_000, kind: "debuff" },
    ]);
  });
  it("real fixture: raid damage abilities come in a few waves", () => {
    const ev = toBossEvents("damage", events("damage"), kill, catalog);
    const rite = ev.filter((e) => e.abilityId === 1288772);
    expect(rite.length).toBeGreaterThanOrEqual(2);
    expect(rite.length).toBeLessThanOrEqual(6);
    expect(ev.every((e) => e.tMs >= 0 && e.tMs <= kill.durationMs)).toBe(true);
  });
});

describe("fetchKillBossEvents (real fixture)", () => {
  it("one query per source in the catalog, with the right dataType/hostility and filter", async () => {
    const { client, query } = bossClient();
    const r = await fetchKillBossEvents(client, kill, catalog);
    expect(query).toHaveBeenCalledTimes(2); // cast + damage (no debuff abilities in 3470.yaml)
    const vars = query.mock.calls.map((c) => c[1]);
    expect(vars.map((v) => [v.dataType, v.hostility])).toEqual([
      ["Casts", "Enemies"],
      ["DamageTaken", "Friendlies"],
    ]);
    expect(String(vars[0]!.filter)).toMatch(/^ability\.id IN \(/);
    expect(r.events.length).toBeGreaterThan(10);
    expect(r.events).toEqual([...r.events].sort((a, b) => a.tMs - b.tMs || a.abilityId - b.abilityId));
    expect(new Set(r.events.map((e) => e.kind))).toEqual(new Set(["cast", "damage"]));
  });
});

describe("ensureBossEvents (D1 on node:sqlite)", () => {
  const catalogs = new Map<number, BossCatalog>([[3470, catalog]]);

  it("stores events, then a second run makes 0 requests; boss_ok once casts exist", async () => {
    const db = sqliteD1();
    await putKillDetail(db, kill);
    await putKillCasts(db, kill, [], "v1");
    const { client, query } = bossClient();
    const r1 = await ensureBossEvents(db, client, [kill], { catalogs });
    expect(r1).toMatchObject({ fromCache: 0, fetched: 1, pages: 2, noCatalog: 0, failed: [], partial: false });
    expect(db.sqlite.prepare("SELECT status, boss_catalog FROM kills").get()).toEqual({ status: "boss_ok", boss_catalog: catalog.version });
    const n = (db.sqlite.prepare("SELECT COUNT(*) AS n FROM boss_events").get() as { n: number }).n;
    expect(n).toBe(r1.events.get(key)!.length);

    const r2 = await ensureBossEvents(db, client, [kill], { catalogs });
    expect(r2).toMatchObject({ fromCache: 1, fetched: 0 });
    expect(query).toHaveBeenCalledTimes(2);
    expect(r2.events.get(key)).toEqual(r1.events.get(key));
  });

  it("skips kills of encounters without a catalog", async () => {
    const db = sqliteD1();
    await putKillDetail(db, kill);
    const { client, query } = bossClient();
    const r = await ensureBossEvents(db, client, [kill], { catalogs: new Map() });
    expect(r).toMatchObject({ noCatalog: 1, fetched: 0 });
    expect(query).not.toHaveBeenCalled();
  });

  it("re-fetches when the catalog's fetched abilities change", async () => {
    const db = sqliteD1();
    await putKillDetail(db, kill);
    await ensureBossEvents(db, bossClient().client, [kill], { catalogs });
    const onlyCasts = buildBossCatalog({
      encounter: 3470,
      abilities: catalog.abilities.filter((a) => a.source === "cast").map((a) => ({ ...a, merge_s: a.mergeS })),
    });
    expect((await getKillBossEvents(db, [kill], onlyCasts.version)).size).toBe(0);
    const { client, query } = bossClient();
    const r = await ensureBossEvents(db, client, [kill], { catalogs: new Map([[3470, onlyCasts]]) });
    expect(query).toHaveBeenCalledTimes(1);
    expect(r.events.get(key)!.every((e) => e.kind === "cast")).toBe(true);
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM boss_events WHERE kind = 'damage'").get()).toEqual({ n: 0 });
  });

  it("partial when the budget runs out between sources; nothing stored", async () => {
    const db = sqliteD1();
    await putKillDetail(db, kill);
    const r = await ensureBossEvents(db, bossClient({ budgetAfter: 1 }).client, [kill], { catalogs });
    expect(r).toMatchObject({ fetched: 0, partial: true });
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM boss_events").get()).toEqual({ n: 0 });
    expect(db.sqlite.prepare("SELECT status FROM kills").get()).toEqual({ status: "details_ok" });
  });
});
