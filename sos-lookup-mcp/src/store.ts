// The D1 copy of Secretary of State entities and each state's sync position.
import { byDatabase, type Directory } from "./shards";
import { homeOf } from "./states/registers";
import type { Entity } from "./types";

/** Uppercase, accents and punctuation removed, "&" read as "AND": the form names are matched in. */
export function nameKey(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/&/g, " AND ")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

const legalSuffixes = new Set([
  "INC", "INCORPORATED", "CORP", "CORPORATION", "CO", "COMPANY", "LLC", "LTD", "LIMITED", "PC", "PLLC", "LLP",
  "LP", "LLLP", "PBC", "NFP",
]);
/**
 * The name without what differs between registries: the status note Colorado appends to inactive names, a leading
 * "THE", legal suffixes and spaced initials ("L L C"). Used to match Secretary of State names to IRS names.
 */
export function matchKey(name: string) {
  const words = nameKey(
    name.replace(/,\s*(?:Dissolved|Delinquent|Colorado Authority Relinquished|Withdrawn|Merged|Converted)\b.*$/i, ""),
  )
    .replace(/\b([A-Z]) (?=[A-Z]\b)/g, "$1")
    .split(" ")
    .filter(Boolean);
  if (words[0] === "THE" && words.length > 1) words.shift();
  while (words.length > 1 && legalSuffixes.has(words.at(-1)!)) words.pop();
  return words.join(" ");
}

const upsert = `INSERT INTO entities (state, entity_id, name, name_key, status, type, jurisdiction, formed,
  address1, address2, city, region, postal, country, agent, source_updated, ein, people, home)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (state, entity_id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key,
  status = excluded.status, type = excluded.type, jurisdiction = excluded.jurisdiction, formed = excluded.formed,
  address1 = excluded.address1, address2 = excluded.address2, city = excluded.city, region = excluded.region,
  postal = excluded.postal, country = excluded.country, agent = excluded.agent,
  source_updated = excluded.source_updated, ein = excluded.ein, people = excluded.people, home = excluded.home
  WHERE excluded.source_updated >= entities.source_updated`;

/** The rows may be of several states. Each goes to the database that has its state. */
export async function writeEntities(all: Directory, rows: Entity[], size = 400) {
  for (const [db, states] of byDatabase(all, [...new Set(rows.map((r) => r.state))])) await writeTo(db, rows.filter((r) => states.includes(r.state)), size);
}
async function writeTo(db: D1Database, rows: Entity[], size: number) {
  const statement = db.prepare(upsert);
  // D1 runs each batch as one transaction; keep batches small enough to stay well inside its limits.
  for (let i = 0; i < rows.length; i += size)
    await db.batch(
      rows.slice(i, i + size).map((e) =>
        statement.bind(
          e.state, e.entityId, e.name, nameKey(e.name), e.status, e.type, e.jurisdiction, e.formed,
          e.address1, e.address2, e.city, e.region, e.postal, e.country, e.agent, e.sourceUpdated,
          e.ein ?? null, e.people?.length ? JSON.stringify(e.people) : null, homeOf(e),
        ),
      ),
    );
}

export type Stored = {
  state: string;
  entity_id: string;
  name: string;
  status: string | null;
  type: string | null;
  jurisdiction: string | null;
  formed: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  region: string | null;
  postal: string | null;
  country: string | null;
  agent: string | null;
  source_updated: string;
  ein?: string | null;
  /** JSON: [{ name, role }] */
  people?: string | null;
  home?: string | null;
};

/** An entity from the source, in the stored shape. */
export const asStored = (e: Entity): Stored => ({
  state: e.state, entity_id: e.entityId, name: e.name, status: e.status, type: e.type, jurisdiction: e.jurisdiction,
  formed: e.formed, address1: e.address1, address2: e.address2, city: e.city, region: e.region, postal: e.postal,
  country: e.country, agent: e.agent, source_updated: e.sourceUpdated,
});

/** Search order: exact names (with or without "THE") first, then good standing, then shorter names. */
export function rankEntities(rows: Stored[], name: string) {
  const key = nameKey(name);
  const exact = (r: Stored) => [key, "THE " + key].includes(nameKey(r.name));
  return rows.sort(
    (a, b) =>
      Number(exact(b)) - Number(exact(a)) ||
      Number(b.status === "Good Standing") - Number(a.status === "Good Standing") ||
      nameKey(a.name).length - nameKey(b.name).length ||
      a.entity_id.localeCompare(b.entity_id),
  );
}

export async function getEntity(db: Directory, state: string, entityId: string) {
  return db.business(state)
    .prepare("SELECT * FROM entities WHERE state = ? AND entity_id = ?")
    .bind(state, entityId)
    .first<Stored>();
}

/** Names that start with the key, with or without "THE". Two reads of one index: written as a single OR, SQLite reads
 *  every row the state has, which for Florida is millions. */
export const named = (index: "entities_names" | "entities_homes", column: "state" | "home") => {
  const range = `SELECT * FROM entities INDEXED BY ${index} WHERE ${column} = ? AND name_key >= ? AND name_key < ?`;
  return `SELECT * FROM (${range} UNION ALL ${range})`;
};
// Keys hold only A-Z, 0-9 and spaces, so "~" sorts after every key that starts with the query.
const ranges = (within: string, key: string) => [within, key, key + "~", within, "THE " + key, "THE " + key + "~"];

/** Exact name matches first, then names that start with the query; good standing before other statuses. */
export async function searchEntities(db: Directory, state: string, name: string, limit: number) {
  const key = nameKey(name);
  if (key.length < 2) return [];
  const { results } = await db.business(state)
    .prepare(
      `${named("entities_names", "state")}
       ORDER BY (name_key IN (?, ?)) DESC, (status IN ('Good Standing', 'Active')) DESC, length(name_key), entity_id LIMIT ?`,
    )
    .bind(...ranges(state, key), key, "THE " + key, limit)
    .all<Stored>();
  return results;
}

/** Organizations formed in this state that registered in another one, by the start of the name. */
export async function formedIn(db: Directory, home: string, name: string, limit = 100) {
  const key = nameKey(name);
  if (key.length < 4) return [];
  const rows = (await Promise.all(db.registers.map((r) => r
    .prepare(`${named("entities_homes", "home")} ORDER BY length(name_key), state, entity_id LIMIT ?`)
    .bind(...ranges(home, key), limit)
    .all<Stored & { name_key: string }>()))).flatMap((r) => r.results);
  return rows.sort((a, b) => a.name_key.length - b.name_key.length || (a.state < b.state ? -1 : a.state > b.state ? 1 : a.entity_id < b.entity_id ? -1 : 1)).slice(0, limit);
}

export type SyncState = {
  state: string;
  phase: "backfill" | "incremental";
  backfill_started: string | null;
  cursor_id: string | null;
  high_water: string | null;
  rows_written: number;
  last_run: string | null;
  last_error: string | null;
};

export async function readSync(db: D1Database, state: string) {
  return db.prepare("SELECT * FROM sync_state WHERE state = ?").bind(state).first<SyncState>();
}

export async function saveSync(db: D1Database, s: SyncState) {
  await db
    .prepare(
      `INSERT INTO sync_state (state, phase, backfill_started, cursor_id, high_water, rows_written, last_run, last_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (state) DO UPDATE SET phase = excluded.phase, backfill_started = excluded.backfill_started,
       cursor_id = excluded.cursor_id, high_water = excluded.high_water, rows_written = excluded.rows_written,
       last_run = excluded.last_run, last_error = excluded.last_error`,
    )
    .bind(s.state, s.phase, s.backfill_started, s.cursor_id, s.high_water, s.rows_written, s.last_run, s.last_error)
    .run();
}

export type StoredNonprofit = {
  ein: string; name: string; dba: string | null; match_key: string; street: string | null; city: string | null; state: string;
  country: string | null; zip: string | null; subsection: string | null; ntee: string | null; ruling: string | null;
  deductibility: string | null; file_modified: string;
};

/** IRS-listed nonprofits in a state whose names match any of the given names. */
export async function nonprofitsNamed(db: D1Database, state: string, names: string[]) {
  const keys = [...new Set(names.map(matchKey).filter((k) => k.length >= 2))].slice(0, 25);
  if (!keys.length) return [];
  const { results } = await db
    .prepare(`SELECT * FROM nonprofits WHERE state = ? AND match_key IN (${keys.map(() => "?").join(",")}) LIMIT 50`)
    .bind(state, ...keys)
    .all<StoredNonprofit>();
  return results;
}

export async function nonprofitByEin(db: D1Database, ein: string) {
  return db.prepare("SELECT * FROM nonprofits WHERE ein = ?").bind(ein).first<StoredNonprofit>();
}

/**
 * IRS-listed nonprofits in a state, narrowed by city, by NTEE code (a letter such as "P", or a longer prefix) and by
 * words in the name. Every filter is optional but the state. `total` is how many match, so a caller can page.
 */
export async function findNonprofits(db: D1Database, q: { state: string; city?: string; ntee?: string; keyword?: string; limit: number; offset: number }) {
  const where = ["state = ?"], args: (string | number)[] = [q.state];
  if (q.city) { where.push("upper(city) = ?"); args.push(q.city.toUpperCase()); }
  // Most churches have no code. The IRS marks them as churches instead.
  if (q.ntee) { const code = q.ntee.toUpperCase().replace(/[^A-Z0-9]/g, ""); where.push(code === "X" ? "(ntee LIKE ? OR church = 1)" : "ntee LIKE ?"); args.push(code + "%"); }
  for (const word of (q.keyword ?? "").toUpperCase().split(/\s+/).map((w) => w.replace(/[^A-Z0-9&'-]/g, "")).filter((w) => w.length >= 2).slice(0, 5)) {
    where.push("(upper(name) LIKE ? OR upper(coalesce(dba, '')) LIKE ?)");
    args.push("%" + word + "%", "%" + word + "%");
  }
  const sql = " FROM nonprofits WHERE " + where.join(" AND ");
  const [rows, count] = await Promise.all([
    db.prepare("SELECT ein, name, dba, city, state, subsection, ntee, ruling" + sql + " ORDER BY name, ein LIMIT ? OFFSET ?").bind(...args, q.limit, q.offset)
      .all<Pick<StoredNonprofit, "ein" | "name" | "dba" | "city" | "state" | "subsection" | "ntee" | "ruling">>(),
    db.prepare("SELECT count(*) AS n" + sql).bind(...args).first<{ n: number }>(),
  ]);
  return { rows: rows.results, total: count?.n ?? rows.results.length };
}
