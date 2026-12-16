// Organizations a workspace steward added to MyOrgWallet, from a registry record or a web find. They can be in any
// country, or in none. Reached only through the workspace's private binding, never through the public /mcp.
import { countries, placeName } from "./countries";
import { formatEin } from "./irs";
import { RefError } from "./organization";
import { entryKey, type DirectoryEntry, type DirectoryPage, type NewOrganization } from "./records";
import { registers } from "./states/registers";
import { nameKey } from "./store";

const pageSize = 25;
type Row = {
  id: string; source_key: string; from_registry: number; name: string; name_key: string; kind: string | null; country: string | null;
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

type Query = { state?: string; country?: string; name?: string; cursor?: string; unlisted?: boolean };
/** Added organizations in name order. The table is small, so any part of the name can match. */
export async function addedPage(db: D1Database, { state, country, name, cursor, unlisted }: Query): Promise<DirectoryPage> {
  const where: string[] = [], values: unknown[] = [];
  const and = (sql: string, ...v: unknown[]) => { where.push(sql); values.push(...v); };
  if (state) and("country = 'US' AND region = ?", state);
  else if (country) and("country = ?", country);
  if (name) and("instr(name_key, ?) > 0", nameKey(name));
  if (unlisted) and("from_registry = 0");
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

export async function flagAdded(db: D1Database, entries: DirectoryEntry[]): Promise<DirectoryEntry[]> {
  const keys = [...new Set(entries.map(entryKey).filter((k) => k !== null))];
  if (!keys.length) return entries;
  const { results } = await db.prepare("SELECT id, source_key, added_at FROM added_organizations WHERE source_key IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(keys)).all<Pick<Row, "id" | "source_key" | "added_at">>();
  const found = new Map(results.map((r) => [r.source_key, { id: r.id, at: r.added_at }]));
  return entries.map((e) => { const added = found.get(entryKey(e) ?? ""); return added ? { ...e, added } : e; });
}

/** Adds once: the same record, or the same name in the same place, gives back the one already there. */
export async function addOrganization(db: D1Database, o: NewOrganization, by: string): Promise<{ organization: DirectoryEntry; existed: boolean }> {
  const key = nameKey(o.name);
  if (o.country && !Object.hasOwn(countries, o.country)) throw new RefError("Choose a country from the list.");
  if (o.country === "US" && o.region && !Object.hasOwn(registers, o.region)) throw new RefError("Choose a US state from the list.");
  if (o.region && !o.country) throw new RefError("Choose a country for that state or province.");
  if (o.ein && !/^\d{9}$/.test(o.ein)) throw new RefError("An EIN has nine digits.");
  const same = () => db.prepare(
    `SELECT * FROM added_organizations WHERE source_key = ?1
     OR (?2 <> '' AND name_key = ?2 AND country IS ?3 AND region IS ?4 AND city IS ?5) ORDER BY source_key = ?1 DESC LIMIT 1`,
  ).bind(o.key, key, o.country ?? null, o.region ?? null, o.city ?? null).first<Row>();
  const already = await same();
  if (already) return { organization: entry(already), existed: true };
  await db.prepare(
    `INSERT INTO added_organizations (id, source_key, from_registry, name, name_key, kind, country, region, city, website, ein, source, sources, added_by, added_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source_key) DO NOTHING`,
  ).bind(crypto.randomUUID(), o.key, o.fromRegistry ? 1 : 0, o.name, key, o.kind ?? null, o.country ?? null, o.region ?? null, o.city ?? null,
    o.website ?? null, o.ein ?? null, o.source, JSON.stringify(o.sources), by, new Date().toISOString()).run();
  return { organization: entry((await same())!), existed: false };
}

/** Takes it off the added list. The registry record it came from is untouched. */
export async function removeOrganization(db: D1Database, id: string) {
  await db.prepare("DELETE FROM added_organizations WHERE id = ?").bind(id).run();
  return { removed: id };
}
