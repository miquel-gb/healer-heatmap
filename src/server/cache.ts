/**
 * Lecturas/escrituras en D1. De momento: game_meta (zonas, clases/specs).
 */
export interface MetaRow<T> {
  value: T;
  fetchedAt: number; // epoch ms
}

/** Pura: ¿sigue vigente un dato guardado en `fetchedAt`? */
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
