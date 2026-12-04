/**
 * Boss events step (SPEC §3 f, milestone 6): for each kill, the occurrences
 * of the abilities in its encounter's catalog (config/bosses/<id>.yaml),
 * with time relative to the pull. One query per event source used.
 */
import { idsBySource, type BossCatalog, type BossEventSource } from "../../shared/bossCatalog";
import { castsFilterExpression } from "../../shared/cdCatalog";
import type { KillBossEvent, KillDetail } from "../../shared/schema";
import { BudgetExhaustedError } from "../budget";
import { getKillBossEvents, putKillBossEvents } from "../cache";
import { mapLimit } from "../concurrency";
import type { WclClient } from "../wcl/client";
import { BOSS_EVENTS_QUERY } from "../wcl/queries";
import { WclCastEvent } from "../wcl/schemas";
import { fetchEventPages } from "./casts";
import { killKey } from "./fight";

/**
 * WCL query arguments and the event type kept for each source. Verified
 * 2026-12-04: debuffs on players need hostilityType Friendlies (Enemies gives
 * the debuffs on enemy units).
 */
export const SOURCE_QUERY: Record<BossEventSource, { dataType: string; hostility: string; eventType: string }> = {
  cast: { dataType: "Casts", hostility: "Enemies", eventType: "cast" },
  debuff: { dataType: "Debuffs", hostility: "Friendlies", eventType: "applydebuff" },
  damage: { dataType: "DamageTaken", hostility: "Friendlies", eventType: "damage" },
};

/** Measured cost of one BOSS_EVENTS_QUERY page (~1 point). */
export const BOSS_EVENTS_PAGE_COST = 1;

/**
 * Pure: raw events of one source → occurrences of the catalog abilities.
 * Keeps the source's event type only, merges events of the same ability
 * closer than its merge window into one occurrence (time of the first event),
 * clamps to the fight and sorts by time.
 */
export function toBossEvents(
  source: BossEventSource,
  events: readonly unknown[],
  kill: Pick<KillDetail, "fightStartMs" | "durationMs">,
  catalog: Pick<BossCatalog, "abilities">,
): KillBossEvent[] {
  const merge = new Map(catalog.abilities.filter((a) => a.source === source).map((a) => [a.id, a.mergeS * 1000]));
  const byAbility = new Map<number, number[]>();
  for (const raw of events) {
    const e = WclCastEvent.safeParse(raw);
    if (!e.success || e.data.type !== SOURCE_QUERY[source].eventType || e.data.abilityGameID == null) continue;
    if (!merge.has(e.data.abilityGameID)) continue;
    const list = byAbility.get(e.data.abilityGameID) ?? [];
    list.push(e.data.timestamp);
    byAbility.set(e.data.abilityGameID, list);
  }
  const out: KillBossEvent[] = [];
  for (const [abilityId, times] of byAbility) {
    const gap = merge.get(abilityId)!;
    let last = -Infinity;
    for (const t of times.sort((a, b) => a - b)) {
      // a new occurrence starts when the previous event is older than the merge window
      if (t - last > gap) out.push({ abilityId, tMs: Math.min(kill.durationMs, Math.max(0, t - kill.fightStartMs)), kind: source });
      last = t;
    }
  }
  return out.sort((a, b) => a.tMs - b.tMs || a.abilityId - b.abilityId);
}

export async function fetchKillBossEvents(
  client: WclClient,
  kill: Pick<KillDetail, "code" | "fightId" | "fightStartMs" | "durationMs">,
  catalog: BossCatalog,
  opts: { limit?: number; maxPages?: number } = {},
): Promise<{ events: KillBossEvent[]; pages: number; rawPages: Partial<Record<BossEventSource, unknown[]>> }> {
  const out: KillBossEvent[] = [];
  const rawPages: Partial<Record<BossEventSource, unknown[]>> = {};
  let pages = 0;
  for (const source of BossEventSourceOrder) {
    const ids = idsBySource(catalog, source);
    if (!ids.length) continue;
    const q = SOURCE_QUERY[source];
    const r = await fetchEventPages(
      client,
      BOSS_EVENTS_QUERY,
      {
        code: kill.code,
        fid: kill.fightId,
        filter: castsFilterExpression(ids),
        dataType: q.dataType,
        hostility: q.hostility,
        ...(opts.limit ? { limit: opts.limit } : {}),
      },
      { start: kill.fightStartMs, end: kill.fightStartMs + kill.durationMs, label: `${kill.code}#${kill.fightId} ${source}` },
      { maxPages: opts.maxPages, estimatedCost: BOSS_EVENTS_PAGE_COST },
    );
    pages += r.rawPages.length;
    rawPages[source] = r.rawPages;
    out.push(...toBossEvents(source, r.events, kill, catalog));
  }
  return { events: out.sort((a, b) => a.tMs - b.tMs || a.abilityId - b.abilityId), pages, rawPages };
}

const BossEventSourceOrder: BossEventSource[] = ["cast", "debuff", "damage"];

export interface EnsureBossEventsResult {
  /** Events per kill ("code#fightId"); kills failed, skipped or without catalog are absent. */
  events: Map<string, KillBossEvent[]>;
  fromCache: number;
  fetched: number;
  pages: number;
  /** Kills whose encounter has no catalog in config/bosses. */
  noCatalog: number;
  failed: Array<{ code: string; fightId: number; error: string }>;
  partial: boolean;
}

/**
 * Makes sure every kill has its boss events in D1 for its encounter's
 * current catalog version; fetches only what is missing. Idempotent.
 */
export async function ensureBossEvents(
  db: D1Database,
  client: WclClient,
  kills: readonly KillDetail[],
  opts: { catalogs: ReadonlyMap<number, BossCatalog>; concurrency?: number },
): Promise<EnsureBossEventsResult> {
  const events = new Map<string, KillBossEvent[]>();
  const failed: EnsureBossEventsResult["failed"] = [];
  let noCatalog = 0;
  let fromCache = 0;
  let fetched = 0;
  let pages = 0;
  let partial = false;

  const missing: Array<{ kill: KillDetail; catalog: BossCatalog }> = [];
  const byEncounter = new Map<number, KillDetail[]>();
  for (const k of kills) byEncounter.set(k.encounterId, [...(byEncounter.get(k.encounterId) ?? []), k]);
  for (const [enc, list] of byEncounter) {
    const catalog = opts.catalogs.get(enc);
    if (!catalog) {
      noCatalog += list.length;
      continue;
    }
    const stored = await getKillBossEvents(db, list, catalog.version);
    for (const k of list) {
      const s = stored.get(killKey(k));
      if (s) {
        events.set(killKey(k), s);
        fromCache++;
      } else missing.push({ kill: k, catalog });
    }
  }

  await mapLimit(missing, opts.concurrency ?? 3, async ({ kill, catalog }) => {
    if (partial) return;
    try {
      const r = await fetchKillBossEvents(client, kill, catalog);
      pages += r.pages;
      await putKillBossEvents(db, kill, r.events, catalog.version);
      events.set(killKey(kill), r.events);
      fetched++;
    } catch (err) {
      if (err instanceof BudgetExhaustedError) {
        partial = true;
        return;
      }
      failed.push({ code: kill.code, fightId: kill.fightId, error: err instanceof Error ? err.message : String(err) });
    }
  });

  return { events, fromCache, fetched, pages, noCatalog, failed, partial };
}
