/**
 * D1 reads/writes: game_meta (zones, classes/specs, phase names) and the
 * "kill" level (kills + kill_healers).
 */
import { sortHealers } from "../shared/composition";
import type { KillDetail, KillHealer, KillPhase, PhaseInfo } from "../shared/schema";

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
          "kill_date, duration_ms, comp_signature, phases_json, status, fetched_at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(report_code, fight_id) DO NOTHING",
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
            `duration_ms, comp_signature, phases_json, fetched_at FROM kills WHERE report_code IN (${marks})`,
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
    if (!wanted.has(key)) continue;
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
      phases,
      healers: hs,
      compSignature: r.comp_signature,
      fetchedAt: r.fetched_at,
    });
  }
  return out;
}
