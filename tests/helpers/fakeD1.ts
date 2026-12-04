/** Minimal in-memory D1: only covers the game_meta statements used by cache.ts. */
export function fakeD1() {
  const meta = new Map<string, { json: string; fetched_at: number }>();
  const db = {
    meta,
    prepare(sql: string) {
      let args: unknown[] = [];
      const stmt = {
        bind(...a: unknown[]) {
          args = a;
          return stmt;
        },
        async first<T>() {
          if (!sql.startsWith("SELECT json, fetched_at FROM game_meta")) throw new Error(`Unsupported SQL: ${sql}`);
          return (meta.get(String(args[0])) ?? null) as T | null;
        },
        async run() {
          if (!sql.startsWith("INSERT INTO game_meta")) throw new Error(`Unsupported SQL: ${sql}`);
          meta.set(String(args[0]), { json: String(args[1]), fetched_at: Number(args[2]) });
          return { success: true };
        },
      };
      return stmt;
    },
  };
  return db as unknown as D1Database & { meta: typeof meta };
}
