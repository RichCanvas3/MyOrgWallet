// One D1 database holds at most 10 GB, so the directory is kept in several, and this says which one has what.
//   sos-lists (LISTS): the IRS, charity, state nonprofit and faith lists, websites, sync positions, counts, added organizations.
//   sos-mcp (DB): business registrations (`entities`), for every state without a database of its own.
// The lists stay together because queries join them. Business registrations are only ever joined by state.
//
// To give a state its own database: create it, run schema-business.sql on it, bind it in wrangler.toml, name the binding
// in `own`, and load that state's register.

/** The binding of each state whose business registrations have their own database, such as { TX: "BUSINESS_TX" }. */
const own: Record<string, string> = {};
export const bindingOf = (state: string) => own[state] ?? "DB";

/** The lists database, which also knows where each state's business registrations are. `prepare` and `batch` are the lists'. */
export type Directory = D1Database & {
  business(state: string): D1Database;
  /** Every database with business registrations. */
  registers: D1Database[];
};

export function directoryOf(lists: D1Database, shared: D1Database, shards: Record<string, D1Database> = {}): Directory {
  return {
    prepare: (sql: string) => lists.prepare(sql),
    batch: (statements: D1PreparedStatement[]) => lists.batch(statements),
    business: (state: string) => shards[state] ?? shared,
    registers: [...new Set([shared, ...Object.values(shards)])],
  } as unknown as Directory;
}

export interface Databases { LISTS: D1Database; DB: D1Database }
export const open = (env: Databases): Directory => directoryOf(env.LISTS, env.DB, Object.fromEntries(Object.entries(own).map(([state, binding]) => {
  const db = (env as unknown as Record<string, D1Database | undefined>)[binding];
  if (!db) throw Error(`The ${binding} database is not bound`);
  return [state, db];
})));

/** States grouped by the database that has them, each group in the order given. */
export function byDatabase(db: Directory, states: string[]): [D1Database, string[]][] {
  const groups = new Map<D1Database, string[]>();
  for (const s of states) { const at = db.business(s); groups.set(at, [...groups.get(at) ?? [], s]); }
  return [...groups];
}
