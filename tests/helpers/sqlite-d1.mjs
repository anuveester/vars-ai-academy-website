// A Cloudflare D1-compatible binding backed by a real in-memory SQLite (node:sqlite), so tests run the
// actual migration SQL, UNIQUE/partial indexes, conditional INSERTs and batch() transactions.
// Supports: prepare(sql).bind(...).run() / .first() / .all(), db.batch([...]) (atomic), db.exec(sql).
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const MIGRATIONS = ["0005_create_program_enrollments.sql", "0010_program_enrollment_lifecycle.sql"];

export function createSqliteD1({ migrations = MIGRATIONS } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of migrations) {
    sqlite.exec(readFileSync(new URL("../../functions/migrations/" + file, import.meta.url), "utf8"));
  }
  let failNext = 0; // simulate D1 outages: the next N statements/batches throw

  const exec = (sql, args, mode) => {
    if (failNext > 0) { failNext--; throw new Error("D1_ERROR: simulated outage"); }
    const stmt = sqlite.prepare(sql);
    if (mode === "first") return stmt.get(...args) ?? null;
    if (mode === "all") return { results: stmt.all(...args), success: true };
    const info = stmt.run(...args);
    return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
  };

  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...values) => statement(sql, values.map((v) => (v === undefined ? null : typeof v === "boolean" ? Number(v) : v))),
    run: async () => exec(sql, args, "run"),
    first: async () => exec(sql, args, "first"),
    all: async () => exec(sql, args, "all")
  });

  return {
    prepare: (sql) => statement(sql),
    async batch(statements) {
      if (failNext > 0) { failNext--; throw new Error("D1_ERROR: simulated outage"); }
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => {
          const info = sqlite.prepare(s.sql).run(...s.args);
          return { success: true, meta: { changes: Number(info.changes) } };
        });
        sqlite.exec("COMMIT");
        return out;
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
    },
    exec: async (sql) => sqlite.exec(sql),
    failNext(n = 1) { failNext = n; },
    raw: sqlite
  };
}
