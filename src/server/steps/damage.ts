/**
 * Damage-taken step (milestone 11 extra): each kill's raid damage taken over
 * time, from report.graph (DamageTaken, Friendlies). One request per kill
 * (~3 points, measured 2026-12-04), stored forever in kill_damage.
 * The curve is cosmetic: kills without it are still returned.
 */
import { z } from "zod";
import type { KillDamage, KillDetail } from "../../shared/schema";
import { BudgetExhaustedError } from "../budget";
import { getKillDamage, putKillDamage } from "../cache";
import { mapLimit } from "../concurrency";
import type { WclClient } from "../wcl/client";
import { DAMAGE_GRAPH_QUERY } from "../wcl/queries";
import { killKey } from "./fight";

/** Measured cost of one DAMAGE_GRAPH_QUERY (3.01 points for a 3:44 kill with 20 players). */
export const DAMAGE_GRAPH_COST = 3;

const Series = z.object({
  name: z.string(),
  type: z.string().optional(),
  pointStart: z.number(),
  pointInterval: z.number().positive(),
  data: z.array(z.number().nullable()),
});
const GraphData = z.object({
  reportData: z.object({
    report: z.object({ graph: z.object({ data: z.object({ series: z.array(Series) }) }) }).nullable(),
  }),
});

/**
 * Pure: graph response → damage curve relative to the pull. Uses the "Total"
 * series; without it, sums the per-player series. Values are rounded DTPS.
 */
export function parseDamageGraph(raw: unknown, kill: Pick<KillDetail, "fightStartMs">): KillDamage {
  const report = GraphData.parse(raw).reportData.report;
  const series = report?.graph.data.series ?? [];
  const total = series.find((s) => s.type === "Total" || s.name === "Total");
  const first = total ?? series[0];
  if (!first) return { t0Ms: 0, stepMs: 1000, dtps: [] };
  let values: number[];
  if (total) values = total.data.map((v) => v ?? 0);
  else {
    values = [];
    for (const s of series) s.data.forEach((v, i) => (values[i] = (values[i] ?? 0) + (v ?? 0)));
  }
  return {
    t0Ms: Math.max(0, Math.round(first.pointStart - kill.fightStartMs)),
    stepMs: first.pointInterval,
    dtps: values.map((v) => Math.round(v)),
  };
}

export interface EnsureDamageResult {
  damage: Map<string, KillDamage>;
  fromCache: number;
  fetched: number;
  failed: number;
  partial: boolean;
}

/** Makes sure every kill has its damage curve in D1; fetches only the missing ones. */
export async function ensureKillDamage(
  db: D1Database,
  client: WclClient,
  kills: readonly KillDetail[],
  opts: { concurrency?: number } = {},
): Promise<EnsureDamageResult> {
  const damage = await getKillDamage(db, kills);
  const fromCache = damage.size;
  let fetched = 0;
  let failed = 0;
  let partial = false;
  const missing = kills.filter((k) => !damage.has(killKey(k)));
  await mapLimit(missing, opts.concurrency ?? 3, async (kill) => {
    if (partial) return;
    try {
      const { data } = await client.query(
        DAMAGE_GRAPH_QUERY,
        { code: kill.code, fid: kill.fightId, start: kill.fightStartMs, end: kill.fightStartMs + kill.durationMs },
        { estimatedCost: DAMAGE_GRAPH_COST },
      );
      const d = parseDamageGraph(data, kill);
      await putKillDamage(db, kill, d);
      damage.set(killKey(kill), d);
      fetched++;
    } catch (err) {
      if (err instanceof BudgetExhaustedError) partial = true;
      else failed++;
    }
  });
  return { damage, fromCache, fetched, failed, partial };
}
