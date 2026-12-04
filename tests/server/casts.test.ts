import { describe, expect, it, vi } from "vitest";
import paged from "../fixtures/casts-paged-holypaladin.json";
import single from "../fixtures/casts-cds.json";
import oldFight from "../fixtures/fight.json";
import classesRaw from "../fixtures/classes.json";
import { buildCdCatalog } from "../../src/shared/cdCatalog";
import { normalizeClasses } from "../../src/server/zones";
import { Budget, BudgetExhaustedError } from "../../src/server/budget";
import { getKillCasts, putKillDetail } from "../../src/server/cache";
import { CastsError, ensureKillCasts, fetchKillCasts, parseEventsPage, toKillCasts } from "../../src/server/steps/casts";
import { parseFight } from "../../src/server/steps/fight";
import type { WclClient } from "../../src/server/wcl/client";
import { sqliteD1 } from "../helpers/sqliteD1";

const classes = normalizeClasses(classesRaw);
// Test catalog: the spells of config/cds.yaml at the time the fixtures were recorded
const catalog = buildCdCatalog({
  "Shaman-Restoration": [
    { id: 98008, name: "Spirit Link Totem", cd: 180, kind: "raid_cd" },
    { id: 108280, name: "Healing Tide Totem", cd: 180, kind: "raid_cd" },
  ],
  "Paladin-Holy": [{ id: 31821, name: "Aura Mastery", cd: 180, kind: "raid_cd" }],
  "Priest-Holy": [{ id: 64843, name: "Divine Hymn", cd: 180, kind: "raid_cd" }],
});
const kill = parseFight(paged.fight, { code: "yH78wTQRhYxZzM3C", fightId: 3 }, classes, 0).detail;

/** Fake client serving events pages keyed by the requested startTime. */
function pagesClient(pages: unknown[], opts: { budgetAfter?: number } = {}) {
  const byStart = new Map<number, unknown>();
  let start = kill.fightStartMs;
  for (const p of pages) {
    byStart.set(start, p);
    start = parseEventsPage(p).next ?? -1;
  }
  let calls = 0;
  const query = vi.fn(async (_q: string, vars: Record<string, unknown>) => {
    if (opts.budgetAfter !== undefined && ++calls > opts.budgetAfter) {
      throw new BudgetExhaustedError({ limitPerHour: 3600, pointsSpentThisHour: 3590, pointsResetIn: 1, pointsLeft: 10, observedAt: 0 }, 50);
    }
    const page = byStart.get(Number(vars.start));
    if (!page) throw new Error(`unexpected start ${String(vars.start)}`);
    return { data: page, rateLimit: null };
  });
  return { client: { query, budget: new Budget() } as unknown as WclClient, query };
}

describe("parseEventsPage (real fixtures)", () => {
  it("reads data and nextPageTimestamp", () => {
    expect(parseEventsPage(paged.pages[0])).toMatchObject({ next: 850555 });
    expect(parseEventsPage(paged.pages[0]).events).toHaveLength(2);
    expect(parseEventsPage(paged.pages[1]).next).toBeNull();
    expect(() => parseEventsPage({ reportData: { report: null } })).toThrow(CastsError);
  });
});

describe("toKillCasts", () => {
  const ids = new Set(catalog.ids);
  it("keeps healer casts of catalog spells, relative to the pull", () => {
    const ev = [...parseEventsPage(paged.pages[0]).events, ...parseEventsPage(paged.pages[1]).events];
    const c = toKillCasts(ev, kill, ids);
    expect(c.map((x) => x.tMs)).toEqual([35191, 181144, 196855, 213317]);
    expect(c[0]).toEqual({ actorId: 18, spellId: 64843, tMs: 35191, targetId: null });
  });
  it("drops begincast, non-healers, unknown spells and duplicates", () => {
    const t = kill.fightStartMs + 1000;
    const healer = kill.healers[0]!.actorId;
    const ev = [
      { timestamp: t, type: "begincast", sourceID: healer, abilityGameID: 31821 },
      { timestamp: t, type: "cast", sourceID: 9999, abilityGameID: 31821 },
      { timestamp: t, type: "cast", sourceID: healer, abilityGameID: 1 },
      { timestamp: t, type: "cast", sourceID: healer, abilityGameID: 31821, targetID: 7 },
      { timestamp: t, type: "cast", sourceID: healer, abilityGameID: 31821, targetID: 7 },
      { garbage: true },
    ];
    expect(toKillCasts(ev, kill, ids)).toEqual([{ actorId: healer, spellId: 31821, tMs: 1000, targetId: 7 }]);
  });
});

describe("fetchKillCasts pagination (real 2-page fixture, limit 2)", () => {
  it("follows nextPageTimestamp until null and joins the pages", async () => {
    const { client, query } = pagesClient(paged.pages);
    const r = await fetchKillCasts(client, kill, catalog);
    expect(r.pages).toBe(2);
    expect(r.casts).toHaveLength(4);
    expect(query.mock.calls.map((c) => c[1].start)).toEqual([kill.fightStartMs, 850555]);
    expect(query.mock.calls[0]![1]).toMatchObject({
      end: kill.fightStartMs + kill.durationMs,
      filter: "ability.id IN (31821, 64843, 98008, 108280)",
    });
  });
  it("single-page real response (casts-cds.json belongs to the kill in fight.json)", async () => {
    const k = parseFight(oldFight, { code: "x", fightId: 3, startTime: 0 }, classes, 0).detail;
    const query = vi.fn(async () => ({ data: single, rateLimit: null }));
    const r = await fetchKillCasts({ query } as unknown as WclClient, k, catalog);
    expect(r.pages).toBe(1);
    expect(r.casts.map((c) => [c.actorId, c.spellId, c.tMs])).toEqual([
      [69, 64843, 848497 - 812820],
      [15, 108280, 849859 - 812820],
      [15, 98008, 997775 - 812820],
      [15, 108280, 1000129 - 812820],
    ]);
  });
  it("stops at maxPages", async () => {
    let n = 0;
    const query = vi.fn(async () => ({
      data: { reportData: { report: { events: { data: [], nextPageTimestamp: kill.fightStartMs + ++n } } } },
      rateLimit: null,
    }));
    const client = { query } as unknown as WclClient;
    await expect(fetchKillCasts(client, kill, catalog, { maxPages: 3 })).rejects.toThrow(/More than 3 pages/);
    expect(query).toHaveBeenCalledTimes(3);
  });
  it("stops when the server does not advance", async () => {
    const query = vi.fn(async () => ({
      data: { reportData: { report: { events: { data: [], nextPageTimestamp: kill.fightStartMs } } } },
      rateLimit: null,
    }));
    const r = await fetchKillCasts({ query } as unknown as WclClient, kill, catalog);
    expect(r.pages).toBe(1);
  });
});

describe("ensureKillCasts (D1 on node:sqlite)", () => {
  async function dbWithKill() {
    const db = sqliteD1();
    await putKillDetail(db, kill);
    return db;
  }

  it("stores casts, marks the kill casts_ok and a second run makes 0 requests", async () => {
    const db = await dbWithKill();
    const { client, query } = pagesClient(paged.pages);
    const r1 = await ensureKillCasts(db, client, [kill], { catalog });
    expect(r1).toMatchObject({ fromCache: 0, fetched: 1, pages: 2, failed: [], partial: false });
    expect(query).toHaveBeenCalledTimes(2);
    const row = db.sqlite.prepare("SELECT status, casts_catalog FROM kills").get();
    expect(row).toEqual({ status: "casts_ok", casts_catalog: catalog.version });
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM casts").get()).toEqual({ n: 4 });

    const r2 = await ensureKillCasts(db, client, [kill], { catalog });
    expect(r2).toMatchObject({ fromCache: 1, fetched: 0 });
    expect(query).toHaveBeenCalledTimes(2);
    expect(r2.casts.get("yH78wTQRhYxZzM3C#3")).toEqual(r1.casts.get("yH78wTQRhYxZzM3C#3"));
  });

  it("a kill with no casts is cached as empty", async () => {
    const db = await dbWithKill();
    const empty = { reportData: { report: { events: { data: [], nextPageTimestamp: null } } } };
    const { client, query } = pagesClient([empty]);
    await ensureKillCasts(db, client, [kill], { catalog });
    const stored = await getKillCasts(db, [kill], catalog.version);
    expect(stored.get("yH78wTQRhYxZzM3C#3")).toEqual([]);
    await ensureKillCasts(db, client, [kill], { catalog });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("re-fetches when the catalog changes, replacing the old rows", async () => {
    const db = await dbWithKill();
    await ensureKillCasts(db, pagesClient(paged.pages).client, [kill], { catalog });
    const smaller = buildCdCatalog({ "Paladin-Holy": [{ id: 31821, name: "Aura Mastery", cd: 180, kind: "raid_cd" }] });
    expect((await getKillCasts(db, [kill], smaller.version)).size).toBe(0);
    const { client, query } = pagesClient(paged.pages);
    const r = await ensureKillCasts(db, client, [kill], { catalog: smaller });
    expect(query).toHaveBeenCalledTimes(2);
    expect(r.casts.get("yH78wTQRhYxZzM3C#3")?.map((c) => c.spellId)).toEqual([31821]);
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM casts").get()).toEqual({ n: 1 });
  });

  it("partial when the budget runs out mid-pagination; nothing half-stored", async () => {
    const db = await dbWithKill();
    const { client } = pagesClient(paged.pages, { budgetAfter: 1 });
    const r = await ensureKillCasts(db, client, [kill], { catalog });
    expect(r).toMatchObject({ fetched: 0, partial: true });
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM casts").get()).toEqual({ n: 0 });
    expect((await getKillCasts(db, [kill], catalog.version)).size).toBe(0);
  });

  it("stores many casts across multi-row INSERT chunks", async () => {
    const db = await dbWithKill();
    const healer = kill.healers[0]!.actorId;
    const data = Array.from({ length: 40 }, (_, i) => ({
      timestamp: kill.fightStartMs + i * 1000,
      type: "cast",
      sourceID: healer,
      abilityGameID: 31821,
      targetID: -1,
    }));
    const { client } = pagesClient([{ reportData: { report: { events: { data, nextPageTimestamp: null } } } }]);
    await ensureKillCasts(db, client, [kill], { catalog });
    expect((await getKillCasts(db, [kill], catalog.version)).get("yH78wTQRhYxZzM3C#3")).toHaveLength(40);
  });
});
