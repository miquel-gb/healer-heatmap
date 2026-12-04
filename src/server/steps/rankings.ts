/**
 * Ranking step: top kills of a boss for a metric + composition filter.
 *
 * Observed behaviour (Dec 2026): WCL applies `filter` AFTER paging, so each
 * page holds the matches among 50 unfiltered entries (e.g. 16 of 50) while
 * `hasMorePages` stays true. Hence we keep paging until `top` kills.
 * The website shows the matches among the first 500 unfiltered entries per
 * page, i.e. 10 API pages = 1 website page (same kills, same order).
 */
import type { RankingEntry, RankingMetric } from "../../shared/schema";
import type { WclClient } from "../wcl/client";
import { RANKINGS_QUERY } from "../wcl/queries";
import { WclFightRankings, type WclFightRankingEntry } from "../wcl/schemas";

export class RankingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RankingsError";
  }
}

export interface RankingsRequest {
  encounterId: number;
  difficulty: number;
  metric: RankingMetric;
  /** Canonical composition filter ("" = none). */
  filter: string;
  top: number;
  /** Hard stop on pages (each costs ~1 point). */
  maxPages?: number;
  serverRegion?: string;
}

export interface RankingsResult {
  entries: RankingEntry[];
  pagesFetched: number;
  /** true when WCL has no more pages (fewer than `top` matches exist). */
  exhausted: boolean;
  encounterName: string | null;
}

/** Pure: raw fightRankings JSON → page data, throwing on `{error}`. */
export function parseRankingsPage(raw: unknown): { hasMorePages: boolean; rankings: WclFightRankingEntry[] } {
  const parsed = WclFightRankings.parse(raw);
  if ("error" in parsed) throw new RankingsError(`WCL fightRankings: ${parsed.error}`);
  return { hasMorePages: parsed.hasMorePages, rankings: parsed.rankings };
}

/** Pure: appends new entries (deduplicated by report+fight) up to `top`, numbering ranks. */
export function appendEntries(acc: RankingEntry[], page: WclFightRankingEntry[], top: number): RankingEntry[] {
  const seen = new Set(acc.map((e) => `${e.code}#${e.fightId}`));
  const out = acc.slice();
  for (const r of page) {
    if (out.length >= top) break;
    const key = `${r.report.code}#${r.report.fightID}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      rank: out.length + 1,
      code: r.report.code,
      fightId: r.report.fightID,
      guild: r.guild?.name ?? null,
      server: r.server?.name ?? null,
      region: r.server?.region ?? null,
      startTime: r.startTime,
      duration: r.duration,
      deaths: r.deaths ?? null,
      healers: r.healers ?? null,
    });
  }
  return out;
}

export async function fetchRankings(client: WclClient, req: RankingsRequest): Promise<RankingsResult> {
  const maxPages = req.maxPages ?? 10;
  let entries: RankingEntry[] = [];
  let page = 1;
  let exhausted = false;
  let encounterName: string | null = null;
  for (; page <= maxPages && entries.length < req.top; page++) {
    type Data = { worldData: { encounter: { name?: string; fightRankings: unknown } | null } };
    const { data } = await client.query<Data>(
      RANKINGS_QUERY,
      {
        enc: req.encounterId,
        diff: req.difficulty,
        metric: req.metric,
        page,
        filter: req.filter || null,
        region: req.serverRegion ?? null,
      },
      { estimatedCost: 1 },
    );
    if (!data.worldData.encounter) throw new RankingsError(`Unknown encounter ${req.encounterId}`);
    encounterName = data.worldData.encounter.name ?? encounterName;
    const parsed = parseRankingsPage(data.worldData.encounter.fightRankings);
    entries = appendEntries(entries, parsed.rankings, req.top);
    if (!parsed.hasMorePages) {
      exhausted = true;
      page++;
      break;
    }
  }
  return { entries, pagesFetched: page - 1, exhausted, encounterName };
}

/** Link to the fight on the WCL website. */
export function reportUrl(code: string, fightId: number): string {
  return `https://www.warcraftlogs.com/reports/${code}#fight=${fightId}`;
}
