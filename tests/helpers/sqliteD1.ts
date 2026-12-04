/**
 * In-memory D1 backed by node:sqlite with the real migrations applied.
 * Covers prepare/bind/first/all/run and batch (as one transaction).
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

const MIGRATIONS = resolve(__dirname, "../../migrations");

export function sqliteD1() {
  const sqlite = new DatabaseSync(":memory:");
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(resolve(MIGRATIONS, f), "utf8"));
  }
  let statements = 0;

  class Stmt {
    constructor(readonly sql: string, readonly args: SQLInputValue[] = []) {}
    bind(...a: unknown[]) {
      return new Stmt(this.sql, a.map((v) => (v === undefined ? null : (v as SQLInputValue))));
    }
    async first<T>() {
      statements++;
      return ((sqlite.prepare(this.sql).get(...this.args) as T | undefined) ?? null) as T | null;
    }
    async all<T>() {
      statements++;
      return { results: sqlite.prepare(this.sql).all(...this.args) as T[], success: true };
    }
    async run() {
      statements++;
      const r = sqlite.prepare(this.sql).run(...this.args);
      return { success: true, meta: { changes: Number(r.changes) } };
    }
    runSync() {
      statements++;
      sqlite.prepare(this.sql).run(...this.args);
      return { success: true };
    }
  }

  const db = {
    sqlite,
    get statements() {
      return statements;
    },
    prepare: (sql: string) => new Stmt(sql),
    async batch(stmts: Stmt[]) {
      sqlite.exec("BEGIN");
      try {
        const out = stmts.map((s) => s.runSync());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return db as unknown as D1Database & { sqlite: DatabaseSync; statements: number };
}
