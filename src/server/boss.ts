/**
 * GET /api/boss orchestration (SPEC §4): ranking → kills that are missing →
 * composition check → healer casts → boss events → compact response.
 *
 * Cache levels: kills (D1, never re-requested), rankings (D1, TTL), browser
 * (milestone 8). Every step is idempotent, so an interrupted load resumes,
 * and a second identical load makes no WCL request at all.
 */
import type { BossCatalog } from "../shared/bossCatalog";
import type { CdCatalog } from "../shared/cdCatalog";
import { canonicalCompFilter, parseCompFilter } from "../shared/compFilter";
import { inferCompMode, matchComposition, specLabel } from "../shared/composition";
import type { BossQuery, BossResponse, KillBossEvent, KillCast, KillDamage, KillDetail, RankingEntry } from "../shared/schema";
import { BudgetExhaustedError } from "./budget";
import {
  acquireLock,
  getPhaseInfo,
  getRanking,
  getRecentFailures,
  isFresh,
  isLocked,
  putKillFailures,
  putRanking,
  rankingFilterKey,
  releaseLock,
  type StoredRanking,
} from "./cache";
import { ensureBossEvents } from "./steps/bossEvents";
import { ensureKillCasts } from "./steps/casts";
import { ensureKillDamage } from "./steps/damage";
import { ensureKillDetails, killKey, rankingToRef } from "./steps/fight";
import { ensureIcons, type IconMap } from "./steps/icons";
import { fetchRankings } from "./steps/rankings";
import type { WclClient } from "./wcl/client";
import { getZones } from "./zones";

export interface BossDeps {
  db: D1Database;
  client: () => WclClient;
  catalogs: { cds: CdCatalog; bosses: ReadonlyMap<number, BossCatalog> };
  rankingsTtlHours: number;
  gameMetaTtlHours: number;
  now?: () => number;
  /** Lock lifetime and how long a second identical load waits for the first one. */
  lockTtlMs?: number;
  lockWaitMs?: number;
  lockPollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** A kill that failed to load is not retried before this. */
  failureRetryMs?: number;
  concurrency?: number;
}

/** Ranking candidates kept per load: extra ones replace kills dropped by the local check. */
export function candidatesFor(top: number): number {
  return Math.min(100, top * 2);
}

/** Counts the WCL requests made through a client (to report them and to test "0 requests"). */
function counting(client: WclClient): { client: WclClient; count: () => number } {
  let n = 0;
  const wrapped = Object.create(client) as WclClient;
  wrapped.query = ((...args: Parameters<WclClient["query"]>) => {
    n++;
    return client.query(...args);
  }) as WclClient["query"];
  return { client: wrapped, count: () => n };
}

export async function loadBoss(deps: BossDeps, q: BossQuery): Promise<BossResponse> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  // Wrapped to count requests; pointsLeft reports the isolate's last known budget
  const lazy: { c: ReturnType<typeof counting> | null } = { c: null };
  const client = () => (lazy.c ??= counting(deps.client())).client;
  const warnings: string[] = [];
  let partial = false;

  const filter = canonicalCompFilter(q.comp);
  const terms = parseCompFilter(filter);
  const mode = q.mode ?? inferCompMode(terms);
  const filterKey = rankingFilterKey(filter, q.region);
  const rk = { encounterId: q.encounter, difficulty: q.difficulty, metric: q.metric, filterKey };

  // ---- lock: one load per combination; a second caller waits for the first
  const lockKey = `boss:${q.encounter}:${q.difficulty}:${q.metric}:${filterKey}`;
  let held = await acquireLock(deps.db, lockKey, deps.lockTtlMs ?? 120_000, now());
  if (!held) {
    const deadline = now() + (deps.lockWaitMs ?? 25_000);
    while (now() < deadline && (await isLocked(deps.db, lockKey, now()))) await sleep(deps.lockPollMs ?? 1000);
    held = await acquireLock(deps.db, lockKey, deps.lockTtlMs ?? 120_000, now());
    if (!held) warnings.push("Another load of this boss is still running: answering with what is stored so far.");
  }

  try {
    // ---- game metadata (classes for spec IDs, encounter name): D1, 24 h
    const zones = await getZones(deps.db, client, { ttlHours: deps.gameMetaTtlHours, now });
    const encounterName =
      zones.expansions.flatMap((e) => e.zones).flatMap((z) => z.encounters).find((e) => e.id === q.encounter)?.name ??
      `Encounter ${q.encounter}`;

    // ---- ranking: D1 with TTL; refresh re-requests it (only the ranking is cheap)
    const want = candidatesFor(q.top);
    const stored = await getRanking(deps.db, rk);
    let ranking: StoredRanking;
    let rankingSource: BossResponse["meta"]["rankingSource"];
    const usable = (s: StoredRanking | null): s is StoredRanking => !!s && (s.exhausted || s.requested >= want);
    if (!q.refresh && usable(stored) && isFresh(stored.fetchedAt, deps.rankingsTtlHours * 3_600_000, now())) {
      ranking = stored;
      rankingSource = "cache";
    } else {
      try {
        const r = await fetchRankings(client(), {
          encounterId: q.encounter,
          difficulty: q.difficulty,
          metric: q.metric,
          filter,
          top: want,
          serverRegion: q.region,
        });
        ranking = { entries: r.entries, requested: want, exhausted: r.exhausted, fetchedAt: now() };
        await putRanking(deps.db, rk, ranking, ranking.fetchedAt);
        rankingSource = "wcl";
      } catch (err) {
        if (!stored) throw err;
        ranking = stored;
        rankingSource = "stale-cache";
        if (err instanceof BudgetExhaustedError) partial = true;
        warnings.push(`Could not refresh the ranking: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // ---- kills: in ranking order until `top` pass the composition check
    const skip = await getRecentFailures(deps.db, ranking.entries, now());
    const matched: Array<{ entry: RankingEntry; kill: KillDetail }> = [];
    let rejected = 0;
    let failed = skip.size;
    let examined = 0;
    const queue = ranking.entries.filter((e) => !skip.has(killKey(e)));
    let i = 0;
    let outOfPoints = false; // stop fetching details, but stored data is still served
    while (matched.length < q.top && i < queue.length && !outOfPoints) {
      const batch = queue.slice(i, i + (q.top - matched.length));
      i += batch.length;
      const r = await ensureKillDetails(deps.db, client(), batch.map(rankingToRef), {
        classes: zones.classes,
        concurrency: deps.concurrency,
        now,
      });
      if (r.failed.length) {
        failed += r.failed.length;
        await putKillFailures(deps.db, r.failed, now() + (deps.failureRetryMs ?? 24 * 3_600_000));
      }
      outOfPoints = r.partial;
      partial ||= r.partial;
      const byKey = new Map(r.kills.map((k) => [killKey(k), k]));
      for (const entry of batch) {
        const kill = byKey.get(killKey(entry));
        if (!kill) continue;
        examined++;
        if (terms.length && !matchComposition(kill.healers, terms, mode).ok) rejected++;
        else if (matched.length < q.top) matched.push({ entry, kill });
      }
    }

    // ---- healer casts (required) and boss events (optional per kill)
    const kills = matched.map((m) => m.kill);
    const casts = await ensureKillCasts(deps.db, client(), kills, { catalog: deps.catalogs.cds, concurrency: deps.concurrency });
    partial ||= casts.partial;
    failed += casts.failed.length;
    const withCasts = matched.filter((m) => casts.casts.has(killKey(m.kill)));
    const boss = await ensureBossEvents(deps.db, client(), withCasts.map((m) => m.kill), {
      catalogs: deps.catalogs.bosses,
      concurrency: deps.concurrency,
    });
    partial ||= boss.partial;
    // Raid damage-taken curve (cosmetic: a kill without it is still shown)
    const damage = partial
      ? { damage: new Map<string, KillDamage>(), partial: true }
      : await ensureKillDamage(deps.db, client(), withCasts.map((m) => m.kill), { concurrency: deps.concurrency });
    partial ||= damage.partial;
    if (boss.noCatalog) warnings.push(`No boss ability catalog for encounter ${q.encounter} (config/bosses).`);

    if (partial) warnings.push("WCL points ran out: partial result. Load again later to complete it.");
    if (withCasts.length < q.top && !partial) {
      warnings.push(`Only ${withCasts.length} kills match this composition (wanted ${q.top}).`);
    }

    const bossCatalog = deps.catalogs.bosses.get(q.encounter) ?? null;
    const icons = await ensureIcons(
      deps.db,
      client,
      [...deps.catalogs.cds.spells.map((s) => s.id), ...(bossCatalog?.abilities ?? []).map((a) => a.id)],
      now(),
    );

    return buildResponse({
      q,
      encounterName,
      filter,
      mode,
      phases: (await getPhaseInfo(deps.db, q.encounter)) ?? [],
      cds: deps.catalogs.cds,
      bossCatalog,
      icons,
      kills: withCasts,
      casts: casts.casts,
      bossEvents: boss.events,
      damage: damage.damage,
      meta: {
        rankingFetchedAt: new Date(ranking.fetchedAt).toISOString(),
        rankingSource,
        candidates: examined,
        rejected,
        failed,
        partial,
        warnings,
        wclRequests: lazy.c?.count() ?? 0,
        pointsLeft: lazy.c?.client.budget.snapshot()?.pointsLeft ?? null,
      },
      now: now(),
    });
  } finally {
    if (held) await releaseLock(deps.db, lockKey);
  }
}

interface BuildInput {
  q: BossQuery;
  encounterName: string;
  filter: string;
  mode: "include" | "exact";
  phases: BossResponse["phases"];
  cds: CdCatalog;
  bossCatalog: BossCatalog | null;
  /** Ability id → icon file (optional: icons are cosmetic). */
  icons?: IconMap;
  kills: Array<{ entry: RankingEntry; kill: KillDetail }>;
  casts: ReadonlyMap<string, KillCast[]>;
  bossEvents: ReadonlyMap<string, KillBossEvent[]>;
  /** Damage-taken curve per kill (optional). */
  damage?: ReadonlyMap<string, KillDamage>;
  meta: Omit<BossResponse["meta"], "metric" | "filter" | "mode" | "top" | "region">;
  now: number;
}

/** Pure: stored data → compact response (indices instead of repeated strings). */
export function buildResponse(x: BuildInput): BossResponse {
  const specs = [...new Set(x.kills.flatMap((m) => m.kill.healers.map(specLabel)))].sort();
  const specIdx = new Map(specs.map((s, i) => [s, i]));
  const icon = (id: number) => x.icons?.[id] || undefined;
  const spells = x.cds.spells.map((s) => ({ id: s.id, name: s.name, spec: s.spec, kind: s.kind, cd: s.cd, icon: icon(s.id) }));
  const spellIdx = (id: number, spec: string) => {
    const exact = spells.findIndex((s) => s.id === id && s.spec === spec);
    return exact >= 0 ? exact : spells.findIndex((s) => s.id === id);
  };
  const abilities = (x.bossCatalog?.abilities ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    kind: a.kind,
    source: a.source,
    show: a.show,
    icon: icon(a.id),
  }));
  const abilityIdx = new Map(abilities.map((a, i) => [`${a.source}:${a.id}`, i]));

  const kills: BossResponse["kills"] = [];
  const casts: BossResponse["casts"] = [];
  const bossEvents: BossResponse["bossEvents"] = [];
  x.kills.forEach(({ entry, kill }, k) => {
    const slot = new Map(kill.healers.map((h, i) => [h.actorId, i]));
    const ev = x.bossEvents.get(killKey(kill));
    const dmg = x.damage?.get(killKey(kill));
    kills.push({
      code: kill.code,
      fid: kill.fightId,
      rank: entry.rank,
      guild: kill.guild ?? entry.guild,
      region: kill.region ?? entry.region,
      date: kill.killDate,
      dur: kill.durationMs,
      healers: kill.healers.map((h) => specIdx.get(specLabel(h))!),
      names: kill.healers.map((h) => h.name),
      phases: kill.phases.map((p) => [p.id, p.startMs] as [number, number]),
      boss: !!ev,
      ...(dmg?.dtps.length ? { dmg: { t0: dmg.t0Ms, step: dmg.stepMs, v: dmg.dtps } } : {}),
    });
    for (const c of x.casts.get(killKey(kill)) ?? []) {
      const h = slot.get(c.actorId);
      if (h === undefined) continue;
      const s = spellIdx(c.spellId, specLabel(kill.healers[h]!));
      if (s >= 0) casts.push([k, h, s, c.tMs]);
    }
    for (const e of ev ?? []) {
      const a = abilityIdx.get(`${e.kind}:${e.abilityId}`);
      if (a !== undefined) bossEvents.push([k, a, e.tMs]);
    }
  });

  return {
    encounter: { id: x.q.encounter, name: x.encounterName, difficulty: x.q.difficulty },
    generatedAt: new Date(x.now).toISOString(),
    phases: x.phases,
    spells,
    specs,
    bossAbilities: abilities,
    kills,
    casts,
    bossEvents,
    meta: { metric: x.q.metric, filter: x.filter, mode: x.mode, top: x.q.top, region: x.q.region ?? null, ...x.meta },
  };
}
