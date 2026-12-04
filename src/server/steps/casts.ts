/**
 * Healer cooldown casts step (SPEC §3 d, milestone 4): for each kill, the
 * casts of catalog spells by its healers, with time relative to the pull.
 * Pages through events while WCL returns nextPageTimestamp.
 */
import { castsFilterExpression, type CdCatalog } from "../../shared/cdCatalog";
import type { KillCast, KillDetail } from "../../shared/schema";
import { BudgetExhaustedError } from "../budget";
import { getKillCasts, putKillCasts } from "../cache";
import { mapLimit } from "../concurrency";
import type { WclClient } from "../wcl/client";
import { CASTS_QUERY } from "../wcl/queries";
import { WclCastEvent, WclEventsPage } from "../wcl/schemas";
import { killKey } from "./fight";

/** Measured cost of one CASTS_QUERY page (docs/wcl-findings.md). */
export const CASTS_PAGE_COST = 1;
/** Safety stop: a fight never needs this many pages of filtered casts. */
export const MAX_CAST_PAGES = 20;

export class CastsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CastsError";
  }
}

/** Pure: one raw events page → its events and the next page start (null = last page). */
export function parseEventsPage(raw: unknown): { events: unknown[]; next: number | null } {
  const report = WclEventsPage.parse(raw).reportData.report;
  if (!report) throw new CastsError("Report not found (private or deleted?)");
  return { events: report.events?.data ?? [], next: report.events?.nextPageTimestamp ?? null };
}

/**
 * Pure: raw cast events → casts of the kill's healers. Keeps only completed
 * casts (`type == "cast"`, no `begincast`) of catalog spells by healers,
 * drops exact duplicates (page boundaries) and sorts by time.
 */
export function toKillCasts(
  events: readonly unknown[],
  kill: Pick<KillDetail, "fightStartMs" | "durationMs" | "healers">,
  spellIds: ReadonlySet<number>,
): KillCast[] {
  const healers = new Set(kill.healers.map((h) => h.actorId));
  const seen = new Set<string>();
  const out: KillCast[] = [];
  for (const raw of events) {
    const e = WclCastEvent.safeParse(raw);
    if (!e.success) continue;
    const { type, sourceID, abilityGameID, timestamp, targetID } = e.data;
    if (type !== "cast" || sourceID == null || abilityGameID == null) continue;
    if (!healers.has(sourceID) || !spellIds.has(abilityGameID)) continue;
    const tMs = Math.min(kill.durationMs, Math.max(0, timestamp - kill.fightStartMs));
    const key = `${sourceID}|${abilityGameID}|${timestamp}|${targetID ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ actorId: sourceID, spellId: abilityGameID, tMs, targetId: targetID == null || targetID < 0 ? null : targetID });
  }
  return out.sort((a, b) => a.tMs - b.tMs || a.actorId - b.actorId || a.spellId - b.spellId);
}

export interface FetchCastsOptions {
  /** Events per page (WCL max 10000). Small values only for tests/fixtures. */
  limit?: number;
  maxPages?: number;
}

/**
 * Pages through an events query from `start` to `end` following
 * nextPageTimestamp. `vars` must not contain start/end. Returns raw pages.
 */
export async function fetchEventPages(
  client: WclClient,
  query: string,
  vars: Record<string, unknown>,
  range: { start: number; end: number; label: string },
  opts: { maxPages?: number; estimatedCost?: number } = {},
): Promise<{ events: unknown[]; rawPages: unknown[] }> {
  const maxPages = opts.maxPages ?? MAX_CAST_PAGES;
  const events: unknown[] = [];
  const rawPages: unknown[] = [];
  let start: number | null = range.start;
  while (start != null) {
    if (rawPages.length >= maxPages) throw new CastsError(`More than ${maxPages} pages of events for ${range.label}`);
    const { data } = await client.query(query, { ...vars, start, end: range.end }, { estimatedCost: opts.estimatedCost ?? CASTS_PAGE_COST });
    rawPages.push(data);
    const page = parseEventsPage(data);
    events.push(...page.events);
    // Guard against a server that does not advance
    start = page.next != null && page.next > start && page.next < range.end ? page.next : null;
  }
  return { events, rawPages };
}

/** Fetches every page of the kill's catalog casts. */
export async function fetchKillCasts(
  client: WclClient,
  kill: Pick<KillDetail, "code" | "fightId" | "fightStartMs" | "durationMs" | "healers">,
  catalog: Pick<CdCatalog, "ids">,
  opts: FetchCastsOptions = {},
): Promise<{ casts: KillCast[]; pages: number; rawPages: unknown[] }> {
  // Healers are filtered locally: adding `source.id IN (...)` made WCL return no events (docs/wcl-findings.md)
  const filter = castsFilterExpression(catalog.ids);
  const { events, rawPages } = await fetchEventPages(
    client,
    CASTS_QUERY,
    { code: kill.code, fid: kill.fightId, filter, ...(opts.limit ? { limit: opts.limit } : {}) },
    { start: kill.fightStartMs, end: kill.fightStartMs + kill.durationMs, label: `${kill.code}#${kill.fightId}` },
    { maxPages: opts.maxPages },
  );
  return { casts: toKillCasts(events, kill, new Set(catalog.ids)), pages: rawPages.length, rawPages };
}

export interface EnsureCastsOptions extends FetchCastsOptions {
  catalog: CdCatalog;
  concurrency?: number;
}

export interface EnsureCastsResult {
  /** Casts per kill ("code#fightId"); kills that failed or were skipped are absent. */
  casts: Map<string, KillCast[]>;
  fromCache: number;
  fetched: number;
  pages: number;
  failed: Array<{ code: string; fightId: number; error: string }>;
  partial: boolean;
}

/**
 * Makes sure every kill has its casts in D1 for the current catalog version:
 * reads what is stored and fetches only kills without casts (or with casts
 * from an older catalog). Idempotent: a second identical run makes 0 requests.
 */
export async function ensureKillCasts(
  db: D1Database,
  client: WclClient,
  kills: readonly KillDetail[],
  opts: EnsureCastsOptions,
): Promise<EnsureCastsResult> {
  const stored = await getKillCasts(db, kills, opts.catalog.version);
  const missing = kills.filter((k) => !stored.has(killKey(k)));
  const failed: EnsureCastsResult["failed"] = [];
  let partial = false;
  let fetched = 0;
  let pages = 0;

  await mapLimit(missing, opts.concurrency ?? 3, async (kill) => {
    if (partial) return;
    try {
      const r = await fetchKillCasts(client, kill, opts.catalog, opts);
      pages += r.pages;
      await putKillCasts(db, kill, r.casts, opts.catalog.version);
      stored.set(killKey(kill), r.casts);
      fetched++;
    } catch (err) {
      if (err instanceof BudgetExhaustedError) {
        partial = true;
        return;
      }
      failed.push({ code: kill.code, fightId: kill.fightId, error: err instanceof Error ? err.message : String(err) });
    }
  });

  return { casts: stored, fromCache: kills.length - missing.length, fetched, pages, failed, partial };
}
