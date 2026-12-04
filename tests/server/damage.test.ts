import { describe, expect, it } from "vitest";
import fx from "../fixtures/damage-graph.json";
import { getKillDamage } from "../../src/server/cache";
import { ensureKillDamage, parseDamageGraph } from "../../src/server/steps/damage";
import { Budget, BudgetExhaustedError } from "../../src/server/budget";
import type { WclClient } from "../../src/server/wcl/client";
import type { KillDetail } from "../../src/shared/schema";
import { sqliteD1 } from "../helpers/sqliteD1";

const fight = fx.fight.reportData.report.fights[0]!;
const kill = { code: "rj3yAQRvGxnC4VzF", fightId: 1, fightStartMs: fight.startTime, durationMs: fight.endTime - fight.startTime } as KillDetail;

describe("parseDamageGraph", () => {
  it("takes the Total series, relative to the pull, as rounded DTPS", () => {
    const d = parseDamageGraph(fx.graph, kill);
    expect(d.t0Ms).toBe(0);
    expect(d.stepMs).toBeCloseTo(937.26, 1);
    expect(d.dtps).toHaveLength(241);
    // the curve integrates to the raid's total damage taken (sum of the player totals)
    const players = fx.graph.reportData.report.graph.data.series.filter((s) => s.type !== "Total");
    const total = players.reduce((a, s) => a + (s.total ?? 0), 0);
    const area = (d.dtps.reduce((a, v) => a + v, 0) * d.stepMs) / 1000;
    expect(Math.abs(area - total) / total).toBeLessThan(0.02);
  });

  it("without a Total series, sums the players; no data → empty curve", () => {
    const raw = structuredClone(fx.graph);
    const series = raw.reportData.report.graph.data.series;
    const total = series.pop()!;
    const d = parseDamageGraph(raw, kill);
    expect(d.dtps[10]).toBeCloseTo(total.data[10]!, -1);
    expect(parseDamageGraph({ reportData: { report: { graph: { data: { series: [] } } } } }, kill).dtps).toEqual([]);
  });
});

describe("ensureKillDamage", () => {
  const client = (fail = false) => {
    let n = 0;
    const c = {
      budget: new Budget(),
      query: async () => {
        n++;
        if (fail) throw new BudgetExhaustedError({ limitPerHour: 3600, pointsSpentThisHour: 3600, pointsResetIn: 60, pointsLeft: 0, observedAt: 0 }, 3);
        return { data: fx.graph, rateLimit: null };
      },
    } as unknown as WclClient;
    return { c, n: () => n };
  };

  it("fetches once and serves from D1 afterwards", async () => {
    const db = sqliteD1();
    const a = client();
    const r1 = await ensureKillDamage(db, a.c, [kill]);
    expect([r1.fetched, r1.fromCache, a.n()]).toEqual([1, 0, 1]);
    const r2 = await ensureKillDamage(db, a.c, [kill]);
    expect([r2.fetched, r2.fromCache, a.n()]).toEqual([0, 1, 1]);
    expect((await getKillDamage(db, [kill])).get("rj3yAQRvGxnC4VzF#1")!.dtps).toHaveLength(241);
  });

  it("out of points: partial, nothing stored", async () => {
    const db = sqliteD1();
    const r = await ensureKillDamage(db, client(true).c, [kill]);
    expect(r).toMatchObject({ partial: true, fetched: 0 });
    expect((await getKillDamage(db, [kill])).size).toBe(0);
  });
});
