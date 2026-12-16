// A small D1 stand-in on Node's built-in SQLite, so tests run the real schema and SQL.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export function testDb(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const prepare = (sql: string) => {
    const make = (params: unknown[]) => ({
      bind: (...p: unknown[]) => make(p),
      first: async () => (db.prepare(sql).get(...(params as never[])) as unknown) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...(params as never[])) }),
      run: async () => db.prepare(sql).run(...(params as never[])),
    });
    return make([]);
  };
  return {
    prepare,
    batch: async (statements: { all(): Promise<unknown> }[]) => {
      const results: unknown[] = [];
      db.exec("BEGIN");
      try {
        for (const s of statements) results.push(await s.all());
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return results;
    },
  } as unknown as D1Database;
}
