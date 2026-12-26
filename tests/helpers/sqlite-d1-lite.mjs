// A small D1-compatible binding over a real in-memory SQLite (node:sqlite), so tests run the actual
// migration SQL. Supports prepare(sql).bind(...).run() / .first() / .all() and prepare(sql).first()/.all().
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function createSqliteD1(migrations) {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of migrations) {
    sqlite.exec(readFileSync(new URL("../../functions/migrations/" + file, import.meta.url), "utf8"));
  }
  const statement = (sql, args = []) => ({
    bind: (...next) => statement(sql, next),
    async run() {
      const info = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(info.changes) } };
    },
    async first() { return sqlite.prepare(sql).get(...args) ?? null; },
    async all() { return { results: sqlite.prepare(sql).all(...args) }; }
  });
  return { prepare: (sql) => statement(sql), sqlite };
}
