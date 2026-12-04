/**
 * Kill details step (SPEC §4 steps 4–5): fight duration, phases and healer
 * composition, stored once per kill in D1 and never requested again.
 */
import type { SpecLookupClass } from "../../shared/compFilter";
import { compSignature } from "../../shared/composition";
import type { KillDetail, KillPhase, PhaseInfo, RankingEntry } from "../../shared/schema";
import { BudgetExhaustedError } from "../budget";
import { getKillDetails, putKillDetail, putPhaseInfo } from "../cache";
import { mapLimit } from "../concurrency";
import type { WclClient } from "../wcl/client";
import { FIGHT_QUERY } from "../wcl/queries";
import { WclFightReport } from "../wcl/schemas";
import { extractHealers } from "./composition";

/** Measured cost of FIGHT_QUERY (docs/wcl-findings.md). */
export const FIGHT_QUERY_COST = 3;

export class FightError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FightError";
  }
}

/** What the ranking already tells us about the kill (not in the fight query). */
export interface KillRef {
  code: string;
  fightId: number;
  guild?: string | null;
  region?: string | null;
  /** Pull time (epoch ms) from the ranking; fallback when the report has no startTime. */
  startTime?: number;
}

export interface ParsedFight {
  detail: KillDetail;
  /** Phase names of this encounter ([] if the boss has no phases). */
  phaseInfo: PhaseInfo[];
}

/**
 * Pure: phase transitions (report-relative) → phases relative to the pull,
 * sorted, deduplicated by consecutive id, clamped to [0, duration].
 */
export function relativePhases(
  transitions: ReadonlyArray<{ id: number; startTime: number }>,
  fightStart: number,
  durationMs: number,
): KillPhase[] {
  const out: KillPhase[] = [];
  for (const t of transitions.slice().sort((a, b) => a.startTime - b.startTime)) {
    const startMs = Math.min(durationMs, Math.max(0, t.startTime - fightStart));
    if (out.at(-1)?.id === t.id) continue;
    out.push({ id: t.id, startMs });
  }
  return out;
}

/** Pure: raw FIGHT_QUERY data → kill detail. Throws FightError if it is not a kill of a known encounter. */
export function parseFight(
  raw: unknown,
  ref: KillRef,
  classes: readonly SpecLookupClass[],
  fetchedAt: number,
): ParsedFight {
  const report = WclFightReport.parse(raw).reportData.report;
  if (!report) throw new FightError(`Report ${ref.code} not found (private or deleted?)`);
  const fight = report.fights.find((f) => f.id === ref.fightId);
  if (!fight) throw new FightError(`Fight ${ref.fightId} not found in ${ref.code}`);
  if (fight.kill === false) throw new FightError(`Fight ${ref.code}#${ref.fightId} is not a kill`);
  if (!fight.encounterID) throw new FightError(`Fight ${ref.code}#${ref.fightId} is not a boss encounter`);

  const durationMs = fight.endTime - fight.startTime;
  const killDate =
    report.startTime != null ? report.startTime + fight.startTime : (ref.startTime ?? fight.startTime);
  const healers = extractHealers(report.playerDetails, classes);
  const enc = report.phases.find((p) => p.encounterID === fight.encounterID);
  const phaseInfo = (enc?.phases ?? []).map((p) => ({ id: p.id, name: p.name, intermission: !!p.isIntermission }));

  return {
    detail: {
      code: ref.code,
      fightId: ref.fightId,
      zoneId: report.zone?.id ?? null,
      encounterId: fight.encounterID,
      difficulty: fight.difficulty ?? null,
      guild: ref.guild ?? null,
      region: ref.region ?? null,
      killDate,
      durationMs,
      fightStartMs: fight.startTime,
      phases: relativePhases(fight.phaseTransitions, fight.startTime, durationMs),
      healers,
      compSignature: compSignature(healers),
      fetchedAt,
    },
    phaseInfo,
  };
}

export async function fetchFight(
  client: WclClient,
  ref: KillRef,
  classes: readonly SpecLookupClass[],
  now: () => number = Date.now,
): Promise<ParsedFight> {
  const { data } = await client.query(FIGHT_QUERY, { code: ref.code, fid: ref.fightId }, { estimatedCost: FIGHT_QUERY_COST });
  return parseFight(data, ref, classes, now());
}

export function rankingToRef(e: RankingEntry): KillRef {
  return { code: e.code, fightId: e.fightId, guild: e.guild, region: e.region, startTime: e.startTime };
}

export interface EnsureKillsOptions {
  classes: readonly SpecLookupClass[];
  /** Parallel WCL requests (SPEC §4: 3–4). */
  concurrency?: number;
  now?: () => number;
}

export interface EnsureKillsResult {
  /** Details in the order of `refs`; kills that failed or were skipped are missing. */
  kills: KillDetail[];
  fromCache: number;
  fetched: number;
  failed: Array<{ code: string; fightId: number; error: string }>;
  /** true when the points budget ran out before every kill was fetched. */
  partial: boolean;
}

/**
 * Makes sure every kill has its details in D1: reads what is stored, fetches
 * only the missing ones from WCL (bounded concurrency) and stores them.
 * Idempotent: a second call with the same refs makes no WCL requests.
 */
export async function ensureKillDetails(
  db: D1Database,
  client: WclClient,
  refs: readonly KillRef[],
  opts: EnsureKillsOptions,
): Promise<EnsureKillsResult> {
  const now = opts.now ?? Date.now;
  const stored = await getKillDetails(db, refs);
  const missing = refs.filter((r) => !stored.has(killKey(r)));
  const failed: EnsureKillsResult["failed"] = [];
  let partial = false;
  let fetched = 0;
  const phaseInfoSaved = new Set<number>();

  await mapLimit(missing, opts.concurrency ?? 3, async (ref) => {
    if (partial) return;
    try {
      const { detail, phaseInfo } = await fetchFight(client, ref, opts.classes, now);
      await putKillDetail(db, detail);
      if (phaseInfo.length && !phaseInfoSaved.has(detail.encounterId)) {
        phaseInfoSaved.add(detail.encounterId);
        await putPhaseInfo(db, detail.encounterId, phaseInfo, now());
      }
      stored.set(killKey(ref), detail);
      fetched++;
    } catch (err) {
      if (err instanceof BudgetExhaustedError) {
        partial = true;
        return;
      }
      failed.push({ code: ref.code, fightId: ref.fightId, error: err instanceof Error ? err.message : String(err) });
    }
  });

  const kills = refs.map((r) => stored.get(killKey(r))).filter((k): k is KillDetail => !!k);
  return { kills, fromCache: refs.length - missing.length, fetched, failed, partial };
}

export function killKey(r: { code: string; fightId: number }): string {
  return `${r.code}#${r.fightId}`;
}
