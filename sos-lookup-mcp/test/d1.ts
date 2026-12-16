// A small D1 stand-in on Node's built-in SQLite, so tests run the real schema and SQL.
import { directoryOf, type Directory } from "../src/shards";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

/** As live: the lists in one database and business registrations in others, with Florida's apart from the rest, so a query sent to the wrong one fails. */
export const testDb = (): Directory => directoryOf(one("lists"), one("business"), { FL: one("business") });
function one(schema: string): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL(`../schema-${schema}.sql`, import.meta.url), "utf8"));
  const prepare = (sql: string) => {
    const make = (params: unknown[]) => ({
      bind: (...p: unknown[]) => make(p),
      first: async () => (db.prepare(sql).get(...(params as never[])) as unknown) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...(params as never[])) }),
      run: async () => db.prepare(sql).run(...(params as never[])),
    });
    return make([]);
  };
  // D1 takes batches in turn. One SQLite connection has to be made to.
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>) => { const next = turn.then(run); turn = next.catch(() => {}); return next; };
  return {
    prepare,
    batch: (statements: { all(): Promise<unknown> }[]) => inTurn(async () => {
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
    }),
  } as unknown as D1Database;
}
