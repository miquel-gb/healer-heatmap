/**
 * What a /api/boss load would cost, from D1 only (never calls WCL): the boss
 * bar shows it before the user clicks, so a load that spends points is never
 * a surprise. Approximate: casts and boss events may need more than one page,
 * and the ranking may need more pages than guessed.
 */
import { BossEventSource, idsBySource } from "../shared/bossCatalog";
import { canonicalCompFilter } from "../shared/compFilter";
import type { BossQuery } from "../shared/schema";
import { candidatesFor, type BossDeps } from "./boss";
import {
  getKillBossEvents,
  getKillCasts,
  getKillDamage,
  getKillDetails,
  getRanking,
  getRecentFailures,
  isFresh,
  rankingFilterKey,
} from "./cache";
import { BOSS_EVENTS_PAGE_COST } from "./steps/bossEvents";
import { CASTS_PAGE_COST } from "./steps/casts";
import { DAMAGE_GRAPH_COST } from "./steps/damage";
import { FIGHT_QUERY_COST, killKey, rankingToRef } from "./steps/fight";

export interface BossEstimate {
  encounter: number;
  /** Stored ranking for this combination: fresh (within the TTL), stale or missing. */
  ranking: "fresh" | "stale" | "missing";
  /** Kills of the stored ranking (up to `top`) with everything already in D1. */
  stored: number;
  /** Estimated WCL points of a load (0 = served from D1). */
  points: number;
}

/** Ranking pages guessed for `want` candidates: WCL filters after paging (≈16 matches per 50-entry page). */
export function rankingPagesGuess(want: number, filtered: boolean): number {
  return Math.ceil(want / (filtered ? 16 : 50));
}

export async function estimateBoss(
  deps: Pick<BossDeps, "db" | "catalogs" | "rankingsTtlHours" | "now">,
  q: BossQuery,
): Promise<BossEstimate> {
  const now = (deps.now ?? Date.now)();
  const filter = canonicalCompFilter(q.comp);
  const want = candidatesFor(q.top);
  const stored = await getRanking(deps.db, {
    encounterId: q.encounter,
    difficulty: q.difficulty,
    metric: q.metric,
    filterKey: rankingFilterKey(filter, q.region),
  });
  const usable = !!stored && (stored.exhausted || stored.requested >= want);
  const fresh = usable && isFresh(stored.fetchedAt, deps.rankingsTtlHours * 3_600_000, now);
  const ranking: BossEstimate["ranking"] = fresh && !q.refresh ? "fresh" : stored ? "stale" : "missing";

  const catalog = deps.catalogs.bosses.get(q.encounter);
  const bossSources = catalog ? BossEventSource.options.filter((s) => idsBySource(catalog, s).length).length : 0;
  const perKill = { fight: FIGHT_QUERY_COST, casts: CASTS_PAGE_COST, boss: bossSources * BOSS_EVENTS_PAGE_COST, damage: DAMAGE_GRAPH_COST };
  const full = perKill.fight + perKill.casts + perKill.boss + perKill.damage;
  let points = ranking === "fresh" ? 0 : rankingPagesGuess(want, !!filter);

  if (!stored) return { encounter: q.encounter, ranking, stored: 0, points: points + q.top * full };

  // The first `top` kills of the stored ranking (a new ranking mostly keeps them)
  const failures = await getRecentFailures(deps.db, stored.entries, now);
  const refs = stored.entries
    .filter((e) => !failures.has(killKey(e)))
    .slice(0, q.top)
    .map(rankingToRef);
  const [details, casts, boss, damage] = await Promise.all([
    getKillDetails(deps.db, refs),
    getKillCasts(deps.db, refs, deps.catalogs.cds.version),
    catalog ? getKillBossEvents(deps.db, refs, catalog.version) : Promise.resolve(new Map()),
    getKillDamage(deps.db, refs),
  ]);
  let complete = 0;
  for (const r of refs) {
    const k = killKey(r);
    const missing =
      (details.has(k) ? 0 : perKill.fight) +
      (casts.has(k) ? 0 : perKill.casts) +
      (boss.has(k) || !catalog ? 0 : perKill.boss) +
      (damage.has(k) ? 0 : perKill.damage);
    points += missing;
    if (!missing) complete++;
  }
  // Fewer stored entries than wanted: the rest are new kills
  if (refs.length < q.top && !stored.exhausted) points += (q.top - refs.length) * full;
  return { encounter: q.encounter, ranking, stored: complete, points };
}
