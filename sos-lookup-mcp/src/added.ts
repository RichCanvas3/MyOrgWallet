// Organizations a workspace steward added to the directory because no table here held them. They can be in any country,
// or in none. Reached only through the workspace's private binding, never through the public /mcp.
import { byDatabase, type Directory } from "./shards";
import { countries, placeName, usAreas } from "./countries";
import { formatEin } from "./irs";
import { RefError } from "./organization";
import { entryKey, type DirectoryEntry, type DirectoryPage, type NewOrganization } from "./records";
import { registers } from "./states/registers";
import { nameKey } from "./store";

const pageSize = 25;
type Row = {
  id: string; source_key: string; name: string; name_key: string; kind: string | null; country: string | null;
  region: string | null; city: string | null; website: string | null; ein: string | null; source: string; sources: string; added_at: string;
};

const registryRef = /^(RA\d+:|lei:|ein:)/;
function entry(r: Row): DirectoryEntry {
  const place = { city: r.city, region: r.region, country: r.country };
  return {
    ref: registryRef.test(r.source_key) ? r.source_key : null, key: r.source_key,
    name: r.name, status: null, entityType: r.kind, formed: null, address: placeName(place),
    ein: r.ein && formatEin(r.ein), einSource: r.ein ? r.source : null, source: r.source,
    place, website: r.website, sources: JSON.parse(r.sources), added: { id: r.id, at: r.added_at },
  };
}

type Query = { state?: string; country?: string; name?: string; cursor?: string; };
/** Added organizations in name order. The table is small, so any part of the name can match. */
export async function addedPage(db: D1Database, { state, country, name, cursor }: Query): Promise<DirectoryPage> {
  const where: string[] = [], values: unknown[] = [];
  const and = (sql: string, ...v: unknown[]) => { where.push(sql); values.push(...v); };
  if (state) and("country = 'US' AND region = ?", state);
  else if (country) and("country = ?", country);
  if (name) and("instr(name_key, ?) > 0", nameKey(name));
  if (cursor) {
    const last = (() => { try { return JSON.parse(cursor) as unknown; } catch { return null; } })(), [key, id] = Array.isArray(last) ? last : [];
    if (typeof key !== "string" || typeof id !== "string") throw new RefError("Invalid directory page. Start the search again.");
    and("(name_key, id) > (?, ?)", key, id);
  }
  const { results } = await db.prepare(
    `SELECT * FROM added_organizations ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY name_key, id LIMIT ?`,
  ).bind(...values, pageSize + 1).all<Row>();
  const page = results.slice(0, pageSize), last = page.at(-1);
  return { candidates: page.map(entry), next: last && results.length > pageSize ? JSON.stringify([last.name_key, last.id]) : null };
}

/** The added organization with this key. */
export async function addedEntry(db: D1Database, key: string): Promise<DirectoryEntry | null> {
  const row = await db.prepare("SELECT * FROM added_organizations WHERE source_key = ?").bind(key).first<Row>();
  return row && entry(row);
}

type Known = { ref: string | null; ein: string | null; charity?: { state: string; id: string } };
const homes = new Map(Object.values(registers).map((r) => [r.authority, r.state]));
/** Whether a register, the IRS list or a charity registry kept here has each one, by its number or EIN. A name alone does not say. */
async function inTables(db: Directory, entries: Known[]): Promise<boolean[]> {
  const business = entries.map((e) => { const [authority, ...id] = (e.ref ?? "").split(":"), state = homes.get(authority!); return state ? [state, id.join(":")] : null; });
  const eins = entries.map((e) => (e.ein ?? (e.ref?.startsWith("ein:") ? e.ref.slice(4) : "")).replace(/\D/g, "") || null);
  // CROSS JOIN keeps the short list outside, so each one is a single indexed read.
  const look = (table: string, id: string, pairs: unknown[], at: D1Database = db) => at.prepare(`SELECT t.state || ':' || t.${id} k FROM json_each(?) j CROSS JOIN ${table} t ON t.state = j.value ->> 0 AND t.${id} = j.value ->> 1`).bind(JSON.stringify(pairs));
  const wanted = business.flatMap((b) => b ? [b] : []);
  const registered = Promise.all(byDatabase(db, [...new Set(wanted.map((b) => b[0]!))]).map(([at, states]) => look("entities", "entity_id", wanted.filter((b) => states.includes(b[0]!)), at).all<{ k: string }>()));
  const [[b, c, d, gone], a] = await Promise.all([db.batch<{ k: string }>([
    look("charities", "charity_id", entries.flatMap((e) => e.charity ? [[e.charity.state, e.charity.id]] : [])),
    db.prepare("SELECT t.ein k FROM json_each(?) j CROSS JOIN nonprofits t ON t.ein = j.value").bind(JSON.stringify(eins.filter(Boolean))),
    look("state_nonprofits", "number", business.filter(Boolean)),
    db.prepare("SELECT t.ein k FROM json_each(?) j CROSS JOIN revocations t ON t.ein = j.value").bind(JSON.stringify(eins.filter(Boolean))),
  ]), registered.then((r) => ({ results: r.flatMap((x) => x.results) }))]);
  const [numbers, charities, exempt] = [a, b, c].map((r) => new Set(r!.results.map((x) => x.k)));
  for (const r of d!.results) numbers!.add(r.k);
  for (const r of gone!.results) exempt!.add(r.k);
  return entries.map((e, i) => !!((business[i] && numbers!.has(business[i].join(":"))) || (e.charity && charities!.has(e.charity.state + ":" + e.charity.id)) || (eins[i] && exempt!.has(eins[i]!))));
}

/** Marks what the directory already has: `held` from a table kept here, `added` by a steward. What has neither can be added. */
export async function flagHeld(db: Directory, entries: DirectoryEntry[]): Promise<DirectoryEntry[]> {
  if (!entries.length) return entries;
  const held = await inTables(db, entries.map((e) => ({ ref: e.ref, ein: e.ein, ...(e.record?.kind === "charity" && { charity: e.record }) })));
  const { results } = await db.prepare("SELECT id, source_key, added_at FROM added_organizations WHERE source_key IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(entries.map(entryKey).filter(Boolean))).all<Pick<Row, "id" | "source_key" | "added_at">>();
  const added = new Map(results.map((r) => [r.source_key, { id: r.id, at: r.added_at }]));
  return entries.map((e, i) => { const by = added.get(entryKey(e) ?? ""); return { ...e, ...(held[i] && { held: true }), ...(by && { added: by }) }; });
}

/** Adds once: the same record, or the same name in the same place, gives back the one already there. */
export async function addOrganization(db: Directory, o: NewOrganization, by: string): Promise<{ organization: DirectoryEntry; existed: boolean }> {
  const key = nameKey(o.name);
  if (o.country && !Object.hasOwn(countries, o.country)) throw new RefError("Choose a country from the list.");
  if (o.country === "US" && o.region && !Object.hasOwn(usAreas, o.region)) throw new RefError("Choose a US state from the list.");
  if (o.region && !o.country) throw new RefError("Choose a country for that state or province.");
  if (o.ein && !/^\d{9}$/.test(o.ein)) throw new RefError("An EIN has nine digits.");
  const same = () => db.prepare(
    `SELECT * FROM added_organizations WHERE source_key = ?1
     OR (?2 <> '' AND name_key = ?2 AND country IS ?3 AND region IS ?4 AND city IS ?5) ORDER BY source_key = ?1 DESC LIMIT 1`,
  ).bind(o.key, key, o.country ?? null, o.region ?? null, o.city ?? null).first<Row>();
  const already = await same();
  if (already) return { organization: entry(already), existed: true };
  const registry = /^(?:RA\d+|lei|ein):/.test(o.key) ? { ref: o.key } : {}, charity = /^charity:([A-Z]{2}):(.+)$/.exec(o.key);
  if ((await inTables(db, [{ ref: null, ...registry, ein: o.ein ?? null, ...(charity && { charity: { state: charity[1]!, id: charity[2]! } }) }]))[0]) throw new RefError("That organization is already in the directory.");
  await db.prepare(
    `INSERT INTO added_organizations (id, source_key, name, name_key, kind, country, region, city, website, ein, source, sources, added_by, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source_key) DO NOTHING`,
  ).bind(crypto.randomUUID(), o.key, o.name, key, o.kind ?? null, o.country ?? null, o.region ?? null, o.city ?? null,
    o.website ?? null, o.ein ?? null, o.source, JSON.stringify(o.sources), by, new Date().toISOString()).run();
  return { organization: entry((await same())!), existed: false };
}

/** Takes an added organization out of the directory. */
export async function removeOrganization(db: D1Database, id: string) {
  await db.prepare("DELETE FROM added_organizations WHERE id = ?").bind(id).run();
  return { removed: id };
}
