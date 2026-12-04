/**
 * D1 reads/writes: game_meta (zones, classes/specs, phase names) and the
 * "kill" level (kills + kill_healers).
 */
import { sortHealers } from "../shared/composition";
import type { KillBossEvent, KillCast, KillDetail, KillHealer, KillPhase, PhaseInfo } from "../shared/schema";

export interface MetaRow<T> {
  value: T;
  fetchedAt: number; // epoch ms
}

/** Pure: is a value stored at `fetchedAt` still fresh? */
export function isFresh(fetchedAt: number, ttlMs: number, now: number): boolean {
  return now - fetchedAt < ttlMs;
}

export async function getGameMeta<T>(db: D1Database, key: string): Promise<MetaRow<T> | null> {
  const row = await db
    .prepare("SELECT json, fetched_at FROM game_meta WHERE key = ?")
    .bind(key)
    .first<{ json: string; fetched_at: number }>();
  if (!row) return null;
  return { value: JSON.parse(row.json) as T, fetchedAt: row.fetched_at };
}

export async function putGameMeta(db: D1Database, key: string, value: unknown, fetchedAt: number): Promise<void> {
  await db
    .prepare(
      "INSERT INTO game_meta (key, json, fetched_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at",
    )
    .bind(key, JSON.stringify(value), fetchedAt)
    .run();
}

export const phaseInfoKey = (encounterId: number) => `phases:${encounterId}`;

export async function putPhaseInfo(db: D1Database, encounterId: number, phases: PhaseInfo[], fetchedAt: number): Promise<void> {
  await putGameMeta(db, phaseInfoKey(encounterId), phases, fetchedAt);
}

export async function getPhaseInfo(db: D1Database, encounterId: number): Promise<PhaseInfo[] | null> {
  return (await getGameMeta<PhaseInfo[]>(db, phaseInfoKey(encounterId)))?.value ?? null;
}

/** Kill status after the details step (casts_ok / boss_ok come in milestones 4 and 6). */
export const KILL_STATUS_DETAILS = "details_ok";

/**
 * Stores a kill and its healers atomically. A kill already stored is kept
 * as-is (kill data never changes); its healer rows are rewritten.
 */
export async function putKillDetail(db: D1Database, k: KillDetail): Promise<void> {
  const stmts = [
    db
      .prepare(
        "INSERT INTO kills (report_code, fight_id, zone_id, encounter_id, difficulty, guild, region, " +
          "kill_date, duration_ms, comp_signature, phases_json, status, fetched_at, fight_start_ms) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(report_code, fight_id) DO UPDATE SET " +
          // only rows stored before fight_start_ms existed get completed
          "fight_start_ms = excluded.fight_start_ms WHERE kills.fight_start_ms IS NULL",
      )
      .bind(
        k.code,
        k.fightId,
        k.zoneId,
        k.encounterId,
        k.difficulty,
        k.guild,
        k.region,
        k.killDate,
        k.durationMs,
        k.compSignature,
        JSON.stringify(k.phases.map((p) => ({ id: p.id, start_ms: p.startMs }))),
        KILL_STATUS_DETAILS,
        k.fetchedAt,
        k.fightStartMs,
      ),
    db.prepare("DELETE FROM kill_healers WHERE report_code = ? AND fight_id = ?").bind(k.code, k.fightId),
    ...k.healers.map((h) =>
      db
        .prepare(
          "INSERT INTO kill_healers (report_code, fight_id, actor_id, class_id, spec_id, name, class_slug, spec_slug) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(k.code, k.fightId, h.actorId, h.classId, h.specId, h.name, h.classSlug, h.specSlug),
    ),
  ];
  await db.batch(stmts);
}

interface KillRow {
  report_code: string;
  fight_id: number;
  zone_id: number | null;
  encounter_id: number;
  difficulty: number | null;
  guild: string | null;
  region: string | null;
  kill_date: number;
  duration_ms: number;
  comp_signature: string;
  phases_json: string;
  fetched_at: number;
  fight_start_ms: number | null;
}

interface HealerRow {
  report_code: string;
  fight_id: number;
  actor_id: number;
  class_id: number | null;
  spec_id: number | null;
  name: string;
  class_slug: string | null;
  spec_slug: string | null;
}

const IN_CHUNK = 50; // D1 allows up to 100 bound parameters per statement

/** Stored kill details for the given kills, keyed by "code#fightId". Missing kills are absent. */
export async function getKillDetails(
  db: D1Database,
  refs: ReadonlyArray<{ code: string; fightId: number }>,
): Promise<Map<string, KillDetail>> {
  const wanted = new Set(refs.map((r) => `${r.code}#${r.fightId}`));
  const codes = [...new Set(refs.map((r) => r.code))];
  const kills: KillRow[] = [];
  const healers: HealerRow[] = [];
  for (let i = 0; i < codes.length; i += IN_CHUNK) {
    const chunk = codes.slice(i, i + IN_CHUNK);
    const marks = chunk.map(() => "?").join(", ");
    const [k, h] = await Promise.all([
      db
        .prepare(
          "SELECT report_code, fight_id, zone_id, encounter_id, difficulty, guild, region, kill_date, " +
            `duration_ms, comp_signature, phases_json, fetched_at, fight_start_ms FROM kills WHERE report_code IN (${marks})`,
        )
        .bind(...chunk)
        .all<KillRow>(),
      db
        .prepare(
          "SELECT report_code, fight_id, actor_id, class_id, spec_id, name, class_slug, spec_slug " +
            `FROM kill_healers WHERE report_code IN (${marks})`,
        )
        .bind(...chunk)
        .all<HealerRow>(),
    ]);
    kills.push(...k.results);
    healers.push(...h.results);
  }

  const byKill = new Map<string, KillHealer[]>();
  for (const h of healers) {
    const key = `${h.report_code}#${h.fight_id}`;
    const list = byKill.get(key) ?? [];
    list.push({
      actorId: h.actor_id,
      name: h.name,
      classSlug: h.class_slug ?? "?",
      specSlug: h.spec_slug ?? "?",
      classId: h.class_id,
      specId: h.spec_id,
    });
    byKill.set(key, list);
  }

  const out = new Map<string, KillDetail>();
  for (const r of kills) {
    const key = `${r.report_code}#${r.fight_id}`;
    // Rows without fight_start_ms predate milestone 4: treat as missing so they are completed
    if (!wanted.has(key) || r.fight_start_ms == null) continue;
    const phases = (JSON.parse(r.phases_json || "[]") as Array<{ id: number; start_ms: number }>).map(
      (p): KillPhase => ({ id: p.id, startMs: p.start_ms }),
    );
    const hs = sortHealers(byKill.get(key) ?? []);
    out.set(key, {
      code: r.report_code,
      fightId: r.fight_id,
      zoneId: r.zone_id,
      encounterId: r.encounter_id,
      difficulty: r.difficulty,
      guild: r.guild,
      region: r.region,
      killDate: r.kill_date,
      durationMs: r.duration_ms,
      fightStartMs: r.fight_start_ms,
      phases,
      healers: hs,
      compSignature: r.comp_signature,
      fetchedAt: r.fetched_at,
    });
  }
  return out;
}

/** Kill status once its healer casts are stored. */
export const KILL_STATUS_CASTS = "casts_ok";

/** Rows per multi-row INSERT into casts (6 params each, D1 limit 100). */
const CASTS_PER_INSERT = 16;

/**
 * Replaces the stored casts of a kill and records the catalog version they
 * were fetched with, atomically.
 */
export async function putKillCasts(
  db: D1Database,
  kill: { code: string; fightId: number },
  casts: readonly KillCast[],
  catalogVersion: string,
): Promise<void> {
  const stmts = [db.prepare("DELETE FROM casts WHERE report_code = ? AND fight_id = ?").bind(kill.code, kill.fightId)];
  for (let i = 0; i < casts.length; i += CASTS_PER_INSERT) {
    const chunk = casts.slice(i, i + CASTS_PER_INSERT);
    stmts.push(
      db
        .prepare(
          "INSERT INTO casts (report_code, fight_id, actor_id, spell_id, t_ms, target_id) VALUES " +
            chunk.map(() => "(?, ?, ?, ?, ?, ?)").join(", "),
        )
        .bind(...chunk.flatMap((c) => [kill.code, kill.fightId, c.actorId, c.spellId, c.tMs, c.targetId])),
    );
  }
  stmts.push(
    db
      .prepare(
        "UPDATE kills SET casts_catalog = ?, " +
          `status = CASE WHEN status = '${KILL_STATUS_DETAILS}' THEN '${KILL_STATUS_CASTS}' ELSE status END ` +
          "WHERE report_code = ? AND fight_id = ?",
      )
      .bind(catalogVersion, kill.code, kill.fightId),
  );
  await db.batch(stmts);
}

/**
 * Stored casts of the given kills, only for kills whose casts were fetched
 * with `catalogVersion` (others are absent = must be fetched). Casts sorted by time.
 */
export async function getKillCasts(
  db: D1Database,
  refs: ReadonlyArray<{ code: string; fightId: number }>,
  catalogVersion: string,
): Promise<Map<string, KillCast[]>> {
  const wanted = new Set(refs.map((r) => `${r.code}#${r.fightId}`));
  const codes = [...new Set(refs.map((r) => r.code))];
  const out = new Map<string, KillCast[]>();
  for (let i = 0; i < codes.length; i += IN_CHUNK) {
    const chunk = codes.slice(i, i + IN_CHUNK);
    const marks = chunk.map(() => "?").join(", ");
    const [kills, casts] = await Promise.all([
      db
        .prepare(`SELECT report_code, fight_id FROM kills WHERE casts_catalog = ? AND report_code IN (${marks})`)
        .bind(catalogVersion, ...chunk)
        .all<{ report_code: string; fight_id: number }>(),
      db
        .prepare(
          "SELECT report_code, fight_id, actor_id, spell_id, t_ms, target_id FROM casts " +
            `WHERE report_code IN (${marks}) ORDER BY t_ms`,
        )
        .bind(...chunk)
        .all<{ report_code: string; fight_id: number; actor_id: number; spell_id: number; t_ms: number; target_id: number | null }>(),
    ]);
    for (const k of kills.results) {
      const key = `${k.report_code}#${k.fight_id}`;
      if (wanted.has(key)) out.set(key, []);
    }
    for (const c of casts.results) {
      out.get(`${c.report_code}#${c.fight_id}`)?.push({
        actorId: c.actor_id,
        spellId: c.spell_id,
        tMs: c.t_ms,
        targetId: c.target_id,
      });
    }
  }
  return out;
}

/** Kill status once both its casts and its boss events are stored. */
export const KILL_STATUS_BOSS = "boss_ok";

/** Rows per multi-row INSERT into boss_events (5 params each). */
const BOSS_EVENTS_PER_INSERT = 20;

/** Replaces the stored boss events of a kill and records the boss catalog version, atomically. */
export async function putKillBossEvents(
  db: D1Database,
  kill: { code: string; fightId: number },
  events: readonly KillBossEvent[],
  catalogVersion: string,
): Promise<void> {
  const stmts = [db.prepare("DELETE FROM boss_events WHERE report_code = ? AND fight_id = ?").bind(kill.code, kill.fightId)];
  for (let i = 0; i < events.length; i += BOSS_EVENTS_PER_INSERT) {
    const chunk = events.slice(i, i + BOSS_EVENTS_PER_INSERT);
    stmts.push(
      db
        .prepare(
          "INSERT INTO boss_events (report_code, fight_id, ability_id, t_ms, kind) VALUES " +
            chunk.map(() => "(?, ?, ?, ?, ?)").join(", "),
        )
        .bind(...chunk.flatMap((e) => [kill.code, kill.fightId, e.abilityId, e.tMs, e.kind])),
    );
  }
  stmts.push(
    db
      .prepare(
        "UPDATE kills SET boss_catalog = ?, " +
          `status = CASE WHEN casts_catalog IS NOT NULL THEN '${KILL_STATUS_BOSS}' ELSE status END ` +
          "WHERE report_code = ? AND fight_id = ?",
      )
      .bind(catalogVersion, kill.code, kill.fightId),
  );
  await db.batch(stmts);
}

/**
 * Stored boss events of the given kills, only for kills fetched with
 * `catalogVersion` (others are absent = must be fetched). Sorted by time.
 */
export async function getKillBossEvents(
  db: D1Database,
  refs: ReadonlyArray<{ code: string; fightId: number }>,
  catalogVersion: string,
): Promise<Map<string, KillBossEvent[]>> {
  const wanted = new Set(refs.map((r) => `${r.code}#${r.fightId}`));
  const codes = [...new Set(refs.map((r) => r.code))];
  const out = new Map<string, KillBossEvent[]>();
  for (let i = 0; i < codes.length; i += IN_CHUNK) {
    const chunk = codes.slice(i, i + IN_CHUNK);
    const marks = chunk.map(() => "?").join(", ");
    const [kills, events] = await Promise.all([
      db
        .prepare(`SELECT report_code, fight_id FROM kills WHERE boss_catalog = ? AND report_code IN (${marks})`)
        .bind(catalogVersion, ...chunk)
        .all<{ report_code: string; fight_id: number }>(),
      db
        .prepare(`SELECT report_code, fight_id, ability_id, t_ms, kind FROM boss_events WHERE report_code IN (${marks}) ORDER BY t_ms`)
        .bind(...chunk)
        .all<{ report_code: string; fight_id: number; ability_id: number; t_ms: number; kind: KillBossEvent["kind"] }>(),
    ]);
    for (const k of kills.results) {
      const key = `${k.report_code}#${k.fight_id}`;
      if (wanted.has(key)) out.set(key, []);
    }
    for (const e of events.results) {
      out.get(`${e.report_code}#${e.fight_id}`)?.push({ abilityId: e.ability_id, tMs: e.t_ms, kind: e.kind });
    }
  }
  return out;
}
