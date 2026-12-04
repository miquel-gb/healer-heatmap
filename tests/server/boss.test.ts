import { describe, expect, it, vi } from "vitest";
import zonesFx from "../fixtures/zones.json";
import classesFx from "../fixtures/classes.json";
import rankingsFx from "../fixtures/rankings-speed-holypaladin.json";
import fightFx from "../fixtures/fight-holypaladin-kill.json";
import fightOtherFx from "../fixtures/fight.json";
import castsFx from "../fixtures/casts-paged-holypaladin.json";
import castsOtherFx from "../fixtures/casts-cds.json";
import bossFx from "../fixtures/boss-events-3470.json";
import { buildBossCatalog } from "../../src/shared/bossCatalog";
import { buildCdCatalog } from "../../src/shared/cdCatalog";
import { BossQuery, BossResponse } from "../../src/shared/schema";
import { candidatesFor, loadBoss, type BossDeps } from "../../src/server/boss";
import { Budget, BudgetExhaustedError } from "../../src/server/budget";
import { acquireLock } from "../../src/server/cache";
import { SOURCE_QUERY } from "../../src/server/steps/bossEvents";
import type { WclClient } from "../../src/server/wcl/client";
import { sqliteD1 } from "../helpers/sqliteD1";
import iconsFx from "../fixtures/ability-icons.json";
import damageFx from "../fixtures/damage-graph.json";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

const H = 3_600_000;
const page1 = rankingsFx.worldData.encounter.fightRankings;
const cds = buildCdCatalog(parse(readFileSync(resolve(__dirname, "../../config/cds.yaml"), "utf8")));
const boss3470 = buildBossCatalog(parse(readFileSync(resolve(__dirname, "../../config/bosses/3470.yaml"), "utf8")));

type Kind = "zones" | "rankings" | "fight" | "casts" | "boss" | "icons" | "damage";
const kindOf = (q: string): Kind =>
  q.includes("query ZonesAndClasses") ? "zones"
  : q.includes("query Rankings") ? "rankings"
  : q.includes("query Fight") ? "fight"
  : q.includes("query Casts") ? "casts"
  : q.includes("query BossEvents") ? "boss"
  : q.includes("query AbilityIcons") ? "icons"
  : q.includes("query DamageGraph") ? "damage"
  : (() => { throw new Error(`unexpected query ${q.slice(0, 40)}`); })();

const castsPage = (fx: { pages?: unknown[] } | unknown) => {
  const pages = (fx as { pages?: unknown[] }).pages ?? [fx];
  const data = pages.flatMap((p) => (p as { reportData: { report: { events: { data: unknown[] } } } }).reportData.report.events.data);
  return { reportData: { report: { events: { data, nextPageTimestamp: null } } } };
};

interface FakeOpts {
  /** Ranking pages served (defaults to the real filtered page 1, then no more pages). */
  rankings?: () => unknown;
  /** Codes answered with the 2-healer fight.json (Priest-Holy + Shaman-Restoration). */
  other?: Set<string>;
  /** Codes whose report is private (report: null). */
  missing?: Set<string>;
  budgetAfter?: number;
}

function fakeWcl(o: FakeOpts = {}) {
  const calls: Kind[] = [];
  let n = 0;
  const query = vi.fn(async (q: string, vars: Record<string, unknown> = {}) => {
    const kind = kindOf(q);
    if (o.budgetAfter !== undefined && ++n > o.budgetAfter) {
      throw new BudgetExhaustedError({ limitPerHour: 3600, pointsSpentThisHour: 3560, pointsResetIn: 900, pointsLeft: 40, observedAt: 0 }, 50);
    }
    calls.push(kind);
    const code = String(vars.code ?? "");
    switch (kind) {
      case "zones":
        return { data: { ...zonesFx, ...classesFx }, rateLimit: null };
      case "rankings": {
        const fr = Number(vars.page) === 1 ? (o.rankings?.() ?? page1) : { page: Number(vars.page), hasMorePages: false, count: 0, rankings: [] };
        return { data: { worldData: { encounter: { name: "Nek'zali", fightRankings: fr } } }, rateLimit: null };
      }
      case "fight": {
        if (o.missing?.has(code)) return { data: { reportData: { report: null } }, rateLimit: null };
        const data = structuredClone(o.other?.has(code) ? fightOtherFx : fightFx) as typeof fightFx;
        data.reportData.report.fights[0]!.id = Number(vars.fid);
        return { data, rateLimit: null };
      }
      case "casts":
        return { data: castsPage(o.other?.has(code) ? castsOtherFx : castsFx), rateLimit: null };
      case "icons":
        return { data: iconsFx, rateLimit: null };
      case "damage":
        return { data: damageFx.graph, rateLimit: null };
      case "boss": {
        const source = Object.entries(SOURCE_QUERY).find(([, s]) => s.dataType === vars.dataType)![0];
        return { data: (bossFx.pages as Record<string, unknown[]>)[source]![0], rateLimit: null };
      }
    }
  });
  const client = { query, budget: new Budget() } as unknown as WclClient;
  return { client, query, calls };
}

function deps(db: D1Database, client: WclClient, extra: Partial<BossDeps> = {}): BossDeps {
  let t = Date.parse("2026-12-04T12:00:00Z");
  return {
    db,
    client: () => client,
    catalogs: { cds, bosses: new Map([[3470, boss3470]]) },
    rankingsTtlHours: 3,
    gameMetaTtlHours: 24,
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
    ...extra,
  };
}

const q = (p: Record<string, unknown> = {}) => BossQuery.parse({ encounter: 3470, difficulty: 5, top: 5, ...p });

describe("BossQuery", () => {
  it("defaults and coercion from URL params", () => {
    expect(BossQuery.parse({ encounter: "3470", difficulty: "5" })).toMatchObject({ metric: "speed", comp: "", top: 25, refresh: false });
    expect(BossQuery.parse({ encounter: "1", difficulty: "5", refresh: "1", region: "eu" })).toMatchObject({ refresh: true, region: "EU" });
    expect(() => BossQuery.parse({ encounter: "x", difficulty: "5" })).toThrow();
    expect(() => BossQuery.parse({ encounter: "1", difficulty: "5", metric: "progress" })).toThrow();
  });
});

describe("loadBoss", () => {
  it("first load fetches everything and returns a valid compact response", async () => {
    const db = sqliteD1();
    const w = fakeWcl();
    const r = await loadBoss(deps(db, w.client), q());
    expect(() => BossResponse.parse(r)).not.toThrow();
    expect(r.kills).toHaveLength(5);
    expect(r.kills.map((k) => k.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(r.encounter).toEqual({ id: 3470, name: "Nek'zali the Soulcoiler", difficulty: 5 });
    expect(r.meta).toMatchObject({ rankingSource: "wcl", partial: false, rejected: 0, failed: 0, candidates: 5 });
    expect(r.meta.wclRequests).toBe(w.query.mock.calls.length);
    // 1 zones + 1 ranking page + per kill: fight, casts, boss casts, boss damage
    expect(w.calls.filter((c) => c === "fight")).toHaveLength(5);
    expect(w.calls.filter((c) => c === "boss")).toHaveLength(10);
    expect(r.phases.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(r.casts.length).toBe(5 * 4);
    expect(r.bossEvents.length).toBeGreaterThan(5 * 10);
    expect(r.kills.every((k) => k.boss && k.phases[0]![1] === 0)).toBe(true);
    // + one damage-taken graph per kill
    expect(w.calls.filter((c) => c === "damage")).toHaveLength(5);
    expect(r.kills.every((k) => k.dmg?.v.length === 241)).toBe(true);
  });

  it("indices are consistent: each cast's spell belongs to the healer slot's spec", async () => {
    const r = await loadBoss(deps(sqliteD1(), fakeWcl().client), q());
    for (const [k, h, s] of r.casts) {
      expect(r.spells[s]!.spec).toBe(r.specs[r.kills[k]!.healers[h]!]);
    }
    for (const [, a] of r.bossEvents) expect(r.bossAbilities[a]).toBeDefined();
    expect(r.specs).toEqual(["Paladin-Holy", "Priest-Holy", "Shaman-Restoration"]);
  });

  it("a second identical load makes 0 WCL requests (acceptance criterion)", async () => {
    const db = sqliteD1();
    const w = fakeWcl();
    const first = await loadBoss(deps(db, w.client), q());
    const before = w.query.mock.calls.length;
    const second = await loadBoss(deps(db, w.client), q());
    expect(w.query.mock.calls.length).toBe(before);
    expect(second.meta).toMatchObject({ wclRequests: 0, rankingSource: "cache", pointsLeft: null });
    expect({ ...second, generatedAt: "", meta: null }).toEqual({ ...first, generatedAt: "", meta: null });
  });

  it("refresh re-requests only the ranking, then only the kills that are new", async () => {
    const db = sqliteD1();
    const w = fakeWcl();
    await loadBoss(deps(db, w.client), q());
    w.calls.length = 0;
    await loadBoss(deps(db, w.client), q({ refresh: "1" }));
    expect(w.calls).toEqual(["rankings"]);

    // A new kill enters at the top of the ranking
    const fresh = structuredClone(page1);
    fresh.rankings.unshift({ ...fresh.rankings[0]!, report: { ...fresh.rankings[0]!.report, code: "NEWKILL000000001", fightID: 7 } });
    const w2 = fakeWcl({ rankings: () => fresh });
    const r = await loadBoss(deps(db, w2.client), q({ refresh: "1" }));
    expect(w2.calls).toEqual(["rankings", "fight", "casts", "boss", "boss", "damage"]);
    expect(r.kills[0]!.code).toBe("NEWKILL000000001");
    expect(r.kills).toHaveLength(5);
  });

  it("the ranking expires after its TTL", async () => {
    const db = sqliteD1();
    let t = Date.parse("2026-12-04T12:00:00Z");
    const w = fakeWcl();
    await loadBoss(deps(db, w.client, { now: () => t }), q());
    w.calls.length = 0;
    t += 3 * H + 1;
    const r = await loadBoss(deps(db, w.client, { now: () => t }), q());
    expect(w.calls).toEqual(["rankings"]);
    expect(r.meta.rankingSource).toBe("wcl");
  });

  it("exact composition: kills with extra/missing healers are dropped and replaced by the next candidates", async () => {
    const db = sqliteD1();
    const codes = page1.rankings.map((e) => e.report.code);
    const other = new Set([codes[0]!, codes[2]!]); // these two have Priest-Holy + Shaman-Restoration only
    const w = fakeWcl({ other });
    const r = await loadBoss(deps(db, w.client), q({ comp: "6.1.1,7.2.1,9.3.1" }));
    expect(r.meta).toMatchObject({ mode: "exact", rejected: 2, candidates: 7, filter: "6.1.1,7.2.1,9.3.1" });
    expect(r.kills.map((k) => k.code)).not.toContain(codes[0]);
    expect(r.kills).toHaveLength(5);
    expect(r.kills.map((k) => k.rank)).toEqual([2, 4, 5, 6, 7]);
  });

  it("include vs exact on the same data", async () => {
    const db = sqliteD1();
    const w = fakeWcl();
    expect((await loadBoss(deps(db, w.client), q({ comp: "6.1.1" }))).kills).toHaveLength(0); // exact: 2 extra healers
    const inc = await loadBoss(deps(db, w.client), q({ comp: "6.1.1", mode: "include" }));
    expect(inc.kills).toHaveLength(5);
    expect(inc.meta.warnings).toEqual([]);
  });

  it("warns when fewer kills than `top` match", async () => {
    const r = await loadBoss(deps(sqliteD1(), fakeWcl().client), q({ comp: "13.2.1" }));
    expect(r.kills).toHaveLength(0);
    expect(r.meta.warnings[0]).toMatch(/Only 0 kills/);
  });

  it("a kill that fails is remembered and not requested again", async () => {
    const db = sqliteD1();
    const bad = page1.rankings[1]!.report.code;
    const w = fakeWcl({ missing: new Set([bad]) });
    const r1 = await loadBoss(deps(db, w.client), q());
    expect(r1.meta.failed).toBe(1);
    expect(r1.kills).toHaveLength(5);
    expect(r1.kills.map((k) => k.code)).not.toContain(bad);
    const before = w.query.mock.calls.length;
    const r2 = await loadBoss(deps(db, w.client), q());
    expect(w.query.mock.calls.length).toBe(before);
    expect(r2.meta.failed).toBe(1);
  });

  it("partial result when points run out, completed by the next load", async () => {
    const db = sqliteD1();
    const r1 = await loadBoss(deps(db, fakeWcl({ budgetAfter: 6 }).client), q());
    expect(r1.meta.partial).toBe(true);
    expect(r1.kills.length).toBeLessThan(5);
    expect(r1.meta.warnings.join(" ")).toMatch(/points ran out/);
    const w = fakeWcl();
    const r2 = await loadBoss(deps(db, w.client), q());
    expect(r2.meta.partial).toBe(false);
    expect(r2.kills).toHaveLength(5);
    expect(w.calls.filter((c) => c === "fight").length).toBeLessThan(5); // stored kills reused
  });

  it("serves a stale ranking with a warning when WCL cannot refresh it", async () => {
    const db = sqliteD1();
    let t = Date.parse("2026-12-04T12:00:00Z");
    await loadBoss(deps(db, fakeWcl().client, { now: () => t }), q());
    t += 4 * H;
    const r = await loadBoss(deps(db, fakeWcl({ budgetAfter: 0 }).client, { now: () => t }), q());
    expect(r.meta.rankingSource).toBe("stale-cache");
    expect(r.kills).toHaveLength(5);
    expect(r.meta.partial).toBe(true);
  });

  it("no stored ranking and WCL fails → error", async () => {
    await expect(loadBoss(deps(sqliteD1(), fakeWcl({ budgetAfter: 0 }).client), q())).rejects.toBeInstanceOf(BudgetExhaustedError);
  });

  it("asks for more ranking entries when a larger top is requested", async () => {
    const db = sqliteD1();
    const w = fakeWcl();
    await loadBoss(deps(db, w.client), q({ top: 3 }));
    w.calls.length = 0;
    await loadBoss(deps(db, w.client), q({ top: 5 }));
    expect(w.calls[0]).toBe("rankings");
    expect(candidatesFor(5)).toBe(10);
  });

  it("waits for a concurrent load of the same combination (lock) and then answers from D1", async () => {
    const db = sqliteD1();
    const d = deps(db, fakeWcl().client);
    const t0 = d.now!();
    const key = "boss:3470:5:speed:";
    expect(await acquireLock(db, key, 5_000, t0)).toBe(true);
    const w = fakeWcl();
    const r = await loadBoss({ ...d, client: () => w.client, lockPollMs: 1000 }, q());
    expect(r.meta.warnings).toEqual([]); // the lock expired while waiting, then it was taken
    expect(r.kills).toHaveLength(5);
    // released afterwards
    expect(await acquireLock(db, key, 5_000, d.now!())).toBe(true);
  });

  it("gives up waiting after lockWaitMs and answers with a warning", async () => {
    const db = sqliteD1();
    const d = deps(db, fakeWcl().client, { lockWaitMs: 3000 });
    await acquireLock(db, "boss:3470:5:speed:", 60_000, d.now!());
    const r = await loadBoss(d, q());
    expect(r.meta.warnings[0]).toMatch(/still running/);
  });

  it("no boss catalog for the encounter: kills without boss events", async () => {
    const r = await loadBoss(deps(sqliteD1(), fakeWcl().client, { catalogs: { cds, bosses: new Map() } }), q());
    expect(r.kills.every((k) => !k.boss)).toBe(true);
    expect(r.bossAbilities).toEqual([]);
    expect(r.meta.warnings.join(" ")).toMatch(/No boss ability catalog/);
  });
});

describe("estimateBoss", () => {
  it("full cost before the first load, 0 after it, the ranking again once it expires", async () => {
    const { estimateBoss, rankingPagesGuess } = await import("../../src/server/estimate");
    const db = sqliteD1();
    const w = fakeWcl();
    const d = deps(db, w.client);
    const before = await estimateBoss(d, q());
    // per kill: fight 3 + casts 1 + 2 boss sources + damage 3 = 9
    expect(before).toEqual({ encounter: 3470, ranking: "missing", stored: 0, points: rankingPagesGuess(10, false) + 5 * 9 });
    await loadBoss(d, q());
    const calls = w.query.mock.calls.length;
    expect(await estimateBoss(d, q())).toEqual({ encounter: 3470, ranking: "fresh", stored: 5, points: 0 });
    expect(await estimateBoss({ ...d, now: () => Date.parse("2026-12-05T12:00:00Z") }, q())).toMatchObject({ ranking: "stale", stored: 5, points: 1 });
    expect(w.query.mock.calls.length).toBe(calls); // never asks WCL
  });
});
