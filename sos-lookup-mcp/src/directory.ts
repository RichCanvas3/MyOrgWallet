// Only the workspace's private service binding can page through the synced records.
// Keep separate registrations separate, even if two sources report the same name.
import { addedPage } from "./added";
import { coloradoForms } from "./colorado";
import { ABROAD, countries, placeName, usAreas } from "./countries";
import { conceptLabel, facetColumns, filterLists, isFilter, kindFor, pairs, pairsFor, type Pair } from "./facets";
import { formatEin } from "./irs";
import { filingsFor, officersFor, RefError, resolveOrganization, type Context } from "./organization";
import type { DirectoryEntry, DirectoryFilters, DirectoryPage, DirectoryQuery, FilterList, Profile, RegistrySource } from "./records";
import { charityEntry, registryOf } from "./states/charities";
import { registers } from "./states/registers";
import { matchKey, nameKey } from "./store";

const pageSize = 25;
const sources = {
  business: { table: "entities", key: "name_key", id: "entity_id", fields: "status, type, formed, region, agent, jurisdiction, source_updated AS updated" },
  nonprofit: { table: "nonprofits", key: "match_key", id: "ein", fields: "state AS region, country, dba, subsection, ntee, ruling, file_modified AS updated" },
  charity: { table: "charities", key: "match_key", id: "charity_id", fields: "region, status, may_solicit, register_number, as_of AS updated" },
};
type Position = { state: string; key: string; kind: RegistrySource; id: string };
type Row = Position & {
  name: string; ein: string | null; city: string | null; region: string | null; country?: string | null; updated: string;
  type?: string; status?: string; formed?: string; agent?: string; jurisdiction?: string;
  dba?: string; subsection?: string; ntee?: string; ruling?: string;
  register_number?: string; may_solicit?: number | null;
};

function position(cursor: string): Position {
  try {
    const { state, key, kind, id } = JSON.parse(cursor);
    if (typeof state === "string" && (state === ABROAD || Object.hasOwn(usAreas, state)) && typeof key === "string" &&
        typeof kind === "string" && Object.hasOwn(sources, kind) && typeof id === "string")
      return { state, key, kind: kind as RegistrySource, id };
  } catch { /* invalid cursor */ }
  throw new RefError("Invalid directory page. Start the search again.");
}

// Each table has an index on (state, normalized name) ending in its primary key.
// Seek in that index, including for deep pages of names shared by many companies.
async function readPage(db: D1Database, kind: RegistrySource, states: string[], name: string, after?: Position, country?: string) {
  const { table, key, id, fields } = sources[kind];
  const prefix = kind === "business" ? nameKey(name) : matchKey(name);
  const rows: Row[] = [];
  async function read(inStates: string[], lower = `${key} >= ?`, values = [prefix]) {
    if (!inStates.length || rows.length > pageSize) return;
    const result = await db.prepare(
      `SELECT state, ${key} AS key, '${kind}' AS kind, ${id} AS id, name, ein, city, ${fields}
       FROM ${table} WHERE state IN (${inStates.map(() => "?").join(",")})
       AND ${lower} ${prefix ? `AND ${key} < ?` : ""} ${country ? "AND country = ?" : ""}
       ORDER BY state, ${key}, ${id} LIMIT ?`,
    ).bind(...inStates, ...values, ...(prefix ? [prefix + "~"] : []), ...(country ? [country] : []), pageSize + 1 - rows.length).all<Row>();
    rows.push(...result.results);
  }
  if (after && states.includes(after.state)) {
    // A single lower bound lets SQLite seek straight to the cursor instead of scanning from the prefix.
    if (after.key < prefix) await read([after.state]);
    else if (kind === after.kind) await read([after.state], `(${key}, ${id}) > (?, ?)`, [after.key, after.id]);
    else await read([after.state], `${key} ${kind > after.kind ? ">=" : ">"} ?`, [after.key]);
  }
  await read(states.filter((s) => !after || s > after.state));
  return rows;
}

// One index range for each pair of values the filters allow, each already in name order. Merging their first rows gives the
// page. States are read in order until the page is full.
async function readFiltered(db: D1Database, kind: RegistrySource, wanted: Pair[], name: string, after?: Position) {
  const { table, key, id, fields } = sources[kind], { a, b, index } = facetColumns[kind];
  const prefix = kind === "business" ? nameKey(name) : matchKey(name), rows: Row[] = [];
  const read = ({ state, a: av, b: bv }: Pair) => {
    const from = after?.state === state && after.key >= prefix ? after : undefined;
    return db.prepare(
      `SELECT state, ${key} AS key, '${kind}' AS kind, ${id} AS id, name, ein, city, ${fields}
       FROM ${table} INDEXED BY ${index} WHERE state = ? AND ${a} ${av ? "= ?" : "IS NULL"} AND ${b} ${bv ? "= ?" : "IS NULL"}
       AND ${from ? `(${key}, ${id}) > (?, ?)` : `${key} >= ?`} ${prefix ? `AND ${key} < ?` : ""}
       ORDER BY ${key}, ${id} LIMIT ?`,
    ).bind(state, ...(av ? [av] : []), ...(bv ? [kind === "charity" ? Number(bv) : bv] : []), ...(from ? [from.key, from.id] : [prefix]), ...(prefix ? [prefix + "~"] : []), pageSize + 1);
  };
  const left = wanted.filter((p) => !after || p.state >= after.state);
  while (left.length && rows.length <= pageSize) {
    const batch: Pair[] = [];
    while (left.length && (batch.length < 60 || left[0]!.state === batch.at(-1)!.state)) batch.push(left.shift()!);
    for (const r of await db.batch<Row>(batch.map(read))) rows.push(...r.results);
  }
  return rows;
}

const checked = (filters: DirectoryFilters = {}) => {
  for (const [scheme, id] of Object.entries(filters)) if (id !== undefined && !isFilter(scheme, id)) throw new RefError("Choose a filter from the list.");
  return filters;
};
/** What can be filtered on, with counts, given the choices already made. */
export async function filterOptions(db: D1Database, { state, source, filters }: DirectoryQuery): Promise<FilterList> {
  if (state && !Object.hasOwn(usAreas, state)) throw new RefError("Choose a US state.");
  return filterLists(await pairs(db), { state, source: source === "added" ? undefined : source, filters: checked(filters) });
}

function entry(r: Row): DirectoryEntry {
  if (r.kind === "charity") {
    const registry = registryOf(r.state)!;
    return charityEntry(r.state, {
      name: r.name, registry: registry.label, url: registry.page, number: r.id, registerNumber: r.register_number ?? "",
      ein: r.ein ?? "", city: r.city ?? "", state: r.region ?? "", status: r.status ?? "",
      asOf: r.updated, maySolicit: r.may_solicit == null ? null : !!r.may_solicit,
    });
  }
  const info = registers[r.state]!;
  const ein = r.ein ? formatEin(r.ein) : null;
  const record = { state: r.state, kind: r.kind, id: r.id, updated: r.updated };
  const common = {
    name: r.name, ein, address: (r.region === ABROAD ? placeName({ city: r.city, country: r.country }) : [r.city, r.region].filter(Boolean).join(", ")) || null,
    status: r.status ?? null, formed: r.formed ?? null, entityType: r.type ?? null,
  };
  if (r.kind === "nonprofit") return {
    ...common, ref: "ein:" + ein, status: "Tax-exempt", entityType: exemption(r.subsection),
    source: "IRS exempt organizations", einSource: "IRS",
    record: { ...record, url: "https://apps.irs.gov/app/eos/", ntee: r.ntee, cause: conceptLabel("cause", r.ntee?.[0]), dba: r.dba, ruling: r.ruling },
  };
  const source = info.name + " " + info.office;
  return {
    ...common, ref: info.authority + ":" + r.id, source, einSource: ein ? source : null,
    entityType: r.state === "CO" && r.type ? coloradoForms[r.type] ?? r.type : common.entityType,
    record: { ...record, url: info.page, agent: r.agent, jurisdiction: r.jurisdiction },
  };
}

/** "501(c)(3)", or the concept's own words for a code that is not a 501(c) number, such as 92. */
const exemption = (code?: string | null) => /^(?:0[1-9]|[12]\d)$/.test(code ?? "") ? "501(c)(" + Number(code) + ")" : conceptLabel("exemption", code);

export async function browse(db: D1Database, query: DirectoryQuery): Promise<DirectoryPage> {
  const { state, country, source, name = "", cursor } = query, filters = checked(query.filters), only = kindFor(filters);
  if (country && !Object.hasOwn(countries, country)) throw new RefError("Choose a country.");
  if (state && !Object.hasOwn(usAreas, state)) throw new RefError("Choose a US state.");
  if (source && source !== "added" && !Object.hasOwn(sources, source)) throw new RefError("Choose a directory source.");
  if (name && nameKey(name).length < 2) throw new RefError("Enter at least two letters or digits.");
  if (source === "added") return addedPage(db, { state, country, name, cursor });
  const after = cursor ? position(cursor) : undefined;
  // Outside the United States there are the organizations the IRS exempts, and the added ones.
  const abroad = country && country !== "US" ? country : undefined;
  if (abroad && only) throw new RefError("The filters cover the United States only.");
  const states = state ? [state] : abroad ? [ABROAD] : [...Object.keys(usAreas), ...(country ? [] : [ABROAD])];
  if (only === "none" || (only && source && only !== source)) return { candidates: [], next: null };
  const kinds = source ? [source as RegistrySource] : Object.keys(sources) as RegistrySource[];
  const rows = only ? await readFiltered(db, only, pairsFor(await pairs(db, only), filters).filter((p) => !state || p.state === state), name, after)
    : (await Promise.all(kinds.filter((k) => !abroad || k === "nonprofit").map((k) => readPage(db, k, states, name, after, abroad)))).flat();
  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  rows.sort((a, b) => compare(a.state, b.state) || compare(a.key, b.key) || compare(a.kind, b.kind) || compare(a.id, b.id));
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  // Added organizations come first, on the first page of a search by name or country.
  const extra = (name || abroad) && !after && !source && !only ? (await addedPage(db, { state, country, name })).candidates : [];
  return {
    candidates: [...extra, ...page.map((r) => ({ ...entry(r), held: true }))],
    next: last && rows.length > pageSize
      ? JSON.stringify({ state: last.state, key: last.key, kind: last.kind, id: last.id }) : null,
  };
}

// Resolve once, including the name for registers (such as NJ) that cannot search by number alone.
// A temporarily unavailable filing feed must not hide the registration or the people listed.
export async function profile(ctx: Context, ref: string, name: string): Promise<Profile> {
  const organization = await resolveOrganization(ctx, ref, name);
  const [people, history] = await Promise.all([
    officersFor(ctx, organization).catch(() => null),
    filingsFor(ctx, organization).catch(() => null),
  ]);
  return { organization, people, history };
}
