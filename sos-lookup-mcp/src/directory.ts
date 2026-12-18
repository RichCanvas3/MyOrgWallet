// Only the workspace's private service binding can page through the synced records.
// Keep separate registrations separate, even if two sources report the same name.
import { byDatabase, type Directory } from "./shards";
import { addedEntry, addedPage } from "./added";
import { coloradoForms } from "./colorado";
import { ABROAD, countries, placeName, usAreas } from "./countries";
import { allKinds, conceptLabel, facetColumns, filterLists, isFilter, kindsFor, narrowed, pairs, pairsFor, tables, twice, valuesOf, type Pair } from "./facets";
import { formatEin } from "./irs";
import { filingsFor, officersFor, RefError, resolveOrganization, type Context } from "./organization";
import { entryKey, type DirectoryEntry, type DirectoryFilters, type DirectoryPage, type DirectoryQuery, type FilterList, type Profile, type RegistrySource } from "./records";
import { charityEntry, registryOf } from "./states/charities";
import { registers } from "./states/registers";
import { heldWhole, stateListOf } from "./states/nonprofits";
import { matchKey, nameKey } from "./store";
import { ownersAt, wantedDomain, websitesOf, type Website } from "./websites";

const pageSize = 25;
const sources: Record<RegistrySource, { key: string; id: string; fields: string }> = {
  business: { key: "name_key", id: "entity_id", fields: "status, type, formed, region, agent, jurisdiction, source_updated AS updated" },
  nonprofit: { key: "match_key", id: "ein", fields: "state AS region, country, dba, subsection, ntee, church, cause, faith, ruling, file_modified AS updated" },
  charity: { key: "match_key", id: "charity_id", fields: "region, status, may_solicit, register_number, cause, cause_from, faith, as_of AS updated" },
  state: { key: "match_key", id: "number", fields: "region, status, type, formed, home, nature, nature_from, cause, cause_from, faith, as_of AS updated" },
  faith: { key: "match_key", id: "id", fields: "state AS region, faith, place, as_of AS updated" },
  revoked: { key: "match_key", id: "ein", fields: "state AS region, dba, subsection, cause, faith, revoked, as_of AS updated" },
};
const select = (kind: RegistrySource) => `SELECT state, ${sources[kind].key} AS key, '${kind}' AS kind, ${sources[kind].id} AS id, name, ein, city, ${sources[kind].fields} FROM ${tables[kind]}`;
type Position = { state: string; key: string; kind: RegistrySource; id: string };
type Row = Position & {
  name: string; ein: string | null; city: string | null; region: string | null; country?: string | null; updated: string;
  type?: string; status?: string; formed?: string; agent?: string; jurisdiction?: string; home?: string | null;
  dba?: string; subsection?: string; ntee?: string; church?: number | null; ruling?: string;
  register_number?: string; may_solicit?: number | null;
  nature?: string | null; nature_from?: string | null; cause?: string | null; cause_from?: string | null; faith?: string | null; place?: string; revoked?: string | null;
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
async function readPage(db: Directory, kind: RegistrySource, states: string[], name: string, after?: Position, country?: string, once = false) {
  const { key, id } = sources[kind];
  // With business registrations beside them, a nonprofit that is one of those is not shown again.
  if (once) states = states.filter((s) => !heldWhole.includes(s));
  const prefix = kind === "business" ? nameKey(name) : matchKey(name);
  const rows: Row[] = [];
  async function read(inStates: string[], lower = `${key} >= ?`, values = [prefix]) {
    if (!inStates.length || rows.length > pageSize) return;
    const limit = pageSize + 1 - rows.length, parts = kind === "business" ? byDatabase(db, inStates) : [[db, inStates] as const];
    const found = (await Promise.all(parts.map(([at, states]) => at.prepare(
      `${select(kind)} WHERE state IN (${states.map(() => "?").join(",")}) ${once ? "AND also_business = 0" : ""}
       AND ${lower} ${prefix ? `AND ${key} < ?` : ""} ${country ? "AND country = ?" : ""}
       ORDER BY state, ${key}, ${id} LIMIT ?`,
    ).bind(...states, ...values, ...(prefix ? [prefix + "~"] : []), ...(country ? [country] : []), limit).all<Row>()))).flatMap((r) => r.results);
    if (parts.length > 1) found.sort((a, b) => compare(a.state, b.state) || compare(a.key, b.key) || compare(a.id, b.id));
    rows.push(...found.slice(0, limit));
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

/** Where a kind's own order takes up after the last row shown, which may have been another kind. */
const from = (kind: RegistrySource, after: Position): { sql: string; values: string[] } => {
  const { key, id } = sources[kind];
  return kind === after.kind ? { sql: `(${key}, ${id}) > (?, ?)`, values: [after.key, after.id] } : { sql: `${key} ${kind > after.kind ? ">=" : ">"} ?`, values: [after.key] };
};
// A choice few records have is read from one index range for each set of values that fits it, and their first rows are
// merged. A choice many have is found by reading the state in name order until the page is full. The counts say which.
async function readFiltered(db: Directory, kind: RegistrySource, filters: DirectoryFilters, all: Pair[], wanted: Pair[], name: string, after?: Position) {
  const { key, id } = sources[kind], { columns, index, names } = facetColumns[kind], prefix = kind === "business" ? nameKey(name) : matchKey(name), rows: Row[] = [];
  const size = (pairs: Pair[], state: string) => pairs.reduce((n, p) => n + (p.state === state ? p.n : 0), 0);
  const range = (state: string) => after?.state === state && after.key >= prefix ? from(kind, after) : { sql: `${key} >= ?`, values: [prefix] };
  const tail = `${prefix ? `AND ${key} < ?` : ""} ORDER BY ${key}, ${id} LIMIT ${pageSize + 1}`, end = prefix ? [prefix + "~"] : [];
  const at = (state: string) => kind === "business" ? db.business(state) : db;
  const statements = (state: string) => {
    const db = at(state);
    const here = wanted.filter((p) => p.state === state), { sql, values } = range(state);
    if (here.length > 1 && size(here, state) > size(all, state) / 20) {
      const limits = narrowed(kind, filters, here), once = kind === "state" && !here.some((p) => valuesOf(p)[4] === "1");
      return [db.prepare(`${select(kind)} INDEXED BY ${names} WHERE state = ? ${limits.map((l) => `AND coalesce(${l.column} || '', '') IN (SELECT value FROM json_each(?))`).join(" ")} ${once ? "AND also_business = 0" : ""} AND ${sql} ${tail}`)
        .bind(state, ...limits.map((l) => JSON.stringify(l.values)), ...values, ...end)];
    }
    return here.map((p) => {
      const each = valuesOf(p), numeric = (c: string) => c === "may_solicit" || c === "also_business";
      return db.prepare(`${select(kind)} INDEXED BY ${index} WHERE state = ? ${columns.map((c, i) => `AND ${c} ${each[i] ? "= ?" : "IS NULL"}`).join(" ")} AND ${sql} ${tail}`)
        .bind(state, ...columns.flatMap((c, i) => each[i] ? [numeric(c) ? Number(each[i]) : each[i]] : []), ...values, ...end);
    });
  };
  const left = [...new Set(wanted.map((p) => p.state))].filter((s) => !after || s >= after.state).sort();
  while (left.length && rows.length <= pageSize) {
    const here = at(left[0]!), batch = statements(left.shift()!);
    while (left.length && batch.length < 60 && at(left[0]!) === here) batch.push(...statements(left.shift()!));
    for (let i = 0; i < batch.length; i += 100) for (const r of await here.batch<Row>(batch.slice(i, i + 100))) rows.push(...r.results);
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

const faithLabel = (r: Row) => conceptLabel("faith", r.faith);
function entry(r: Row): DirectoryEntry {
  if (r.kind === "charity") {
    const registry = registryOf(r.state)!, e = charityEntry(r.state, {
      name: r.name, registry: registry.label, url: registry.page, number: r.id, registerNumber: r.register_number ?? "",
      ein: r.ein ?? "", city: r.city ?? "", state: r.region ?? "", status: r.status ?? "",
      asOf: r.updated, maySolicit: r.may_solicit == null ? null : !!r.may_solicit,
    });
    return { ...e, record: { ...e.record!, ...(r.cause && { cause: conceptLabel("cause", r.cause), causeFrom: r.cause_from }), ...(r.faith && { faith: faithLabel(r) }) } };
  }
  if (r.kind === "faith") return {
    ref: r.ein ? "ein:" + formatEin(r.ein) : null, key: r.id, name: r.name, status: null, formed: null, entityType: conceptLabel("place", r.place), address: [r.city, r.state].filter(Boolean).join(", "),
    ein: r.ein ? formatEin(r.ein) : null, einSource: r.ein ? "IRS organization with this name in this town" : null, source: r.id.startsWith("nces:") ? "Federal private school survey" : r.id.startsWith("church:") ? "Colorado church directory" : "Overture Maps",
    record: { state: r.state, kind: r.kind, id: r.id, updated: r.updated, url: r.id.startsWith("nces:") ? "https://nces.ed.gov/surveys/pss/" : r.id.startsWith("church:") ? "https://agenticprimitives-demo-directory.pages.dev/" : "https://overturemaps.org/", faith: faithLabel(r) },
  };
  // Without a ref: no live register can say more about it than this.
  if (r.kind === "revoked") return {
    ref: null, key: "revoked:" + r.id, name: r.name, status: "Tax exemption revoked", formed: null, entityType: r.subsection && r.subsection !== "00" ? "Formerly " + exemption(r.subsection) : null,
    address: [r.city, r.state].filter(Boolean).join(", "), ein: formatEin(r.id), einSource: "IRS", source: "IRS revoked exemptions",
    record: { state: r.state, kind: r.kind, id: r.id, updated: r.updated, url: "https://apps.irs.gov/app/eos/", dba: r.dba, revoked: r.revoked, cause: conceptLabel("cause", r.cause), causeFrom: r.cause ? "name" : null, faith: faithLabel(r) },
  };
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
    record: { ...record, url: "https://apps.irs.gov/app/eos/", ntee: r.ntee, cause: conceptLabel("cause", r.cause), causeFrom: r.cause ? r.ntee || r.church ? "irs" : "name" : null, faith: faithLabel(r), dba: r.dba, ruling: r.ruling },
  };
  if (r.kind === "state") {
    const list = stateListOf(r.state)!, real = !r.id.startsWith("TAX:");
    return {
      ...common, ref: real ? info.authority + ":" + r.id : ein ? "ein:" + ein : null, source: list.label, einSource: ein ? list.label : null,
      entityType: r.state === "CO" && r.type ? coloradoForms[r.type] ?? r.type : common.entityType,
      record: { ...record, url: list.page, jurisdiction: r.home, nature: conceptLabel("nature", r.nature), natureFrom: r.nature_from, cause: conceptLabel("cause", r.cause), causeFrom: r.cause_from, faith: faithLabel(r) },
    };
  }
  const source = info.name + " " + info.office;
  return {
    ...common, ref: info.authority + ":" + r.id, source, einSource: ein ? source : null,
    entityType: r.state === "CO" && r.type ? coloradoForms[r.type] ?? r.type : common.entityType,
    record: { ...record, url: info.page, agent: r.agent, jurisdiction: r.jurisdiction },
  };
}

/** "501(c)(3)", or the concept's own words for a code that is not a 501(c) number, such as 92. */
const exemption = (code?: string | null) => /^(?:0[1-9]|[12]\d)$/.test(code ?? "") ? "501(c)(" + Number(code) + ")" : conceptLabel("exemption", code);

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
/** Whose website a listing's is: its EIN's, or its own. */
const ownersOf = (e: DirectoryEntry) => [...(e.ein ? ["ein:" + e.ein.replace("-", "")] : []), ...(e.record?.kind === "charity" ? [`charity:${e.record.state}:${e.record.id}`] : e.record?.kind === "faith" ? [e.record.id] : [])];
/** Adds each listing's website, and how it meets the one asked for. */
export async function withWebsites(db: D1Database, entries: DirectoryEntry[], typed = ""): Promise<DirectoryEntry[]> {
  const found = entries.length ? await websitesOf(db, entries.flatMap(ownersOf)) : new Map<string, Website>(), wanted = typed && wantedDomain(typed);
  return entries.map((e) => {
    const site = ownersOf(e).map((o) => found.get(o)).find(Boolean), domain = site?.domain;
    return { ...e, ...(site && !e.website && { website: site.url, websiteSource: site.source }),
      ...(wanted && domain && domain.startsWith(wanted) && { websiteMatch: domain === wanted ? "same" as const : "similar" as const }) };
  });
}
/** The listings with this website, in every list that has them, nearest first. */
async function atWebsite(db: D1Database, typed: string, fits: (r: Row) => boolean): Promise<DirectoryEntry[]> {
  const owners = (await ownersAt(db, typed)).map((w) => w.owner), eins = JSON.stringify(owners.flatMap((o) => o.startsWith("ein:") ? [o.slice(4)] : []));
  if (!owners.length) return [];
  const charities = JSON.stringify(owners.flatMap((o) => { const m = /^charity:([A-Z]{2}):(.+)$/.exec(o); return m ? [[m[1], m[2]]] : []; })), places = JSON.stringify(owners.filter((o) => /^(overture|nces|church):/.test(o)));
  const read = (kind: RegistrySource, where: string, value: string) => db.prepare(select(kind).replace(" FROM ", " FROM (SELECT value AS wanted FROM json_each(?)) CROSS JOIN ") + " " + where).bind(value);
  const rows = (await db.batch<Row>([
    read("nonprofit", "WHERE ein = wanted", eins), read("state", "INDEXED BY state_nonprofits_ein WHERE ein = wanted", eins), read("charity", "INDEXED BY charities_ein WHERE ein = wanted", eins),
    read("charity", "WHERE state = wanted ->> 0 AND charity_id = wanted ->> 1", charities), read("faith", "WHERE faith_places.id = wanted", places), read("revoked", "WHERE ein = wanted", eins),
  ])).flatMap((r) => r.results).filter(fits);
  const unique = [...new Map(rows.map((r) => [r.kind + r.state + r.id, r])).values()].map((r) => ({ ...entry(r), held: true }));
  const rank = new Map(owners.map((o, i) => [o, i])), at = (e: DirectoryEntry) => Math.min(...ownersOf(e).map((o) => rank.get(o) ?? 1e9));
  return (await withWebsites(db, unique.sort((a, b) => at(a) - at(b)), typed)).slice(0, pageSize);
}

const authorities = new Map(Object.values(registers).map((r) => [r.authority, r.state]));
/** The one listing `entryKey` names, with its website, from the tables kept here. */
export async function entryOf(db: Directory, key: string): Promise<DirectoryEntry | null> {
  const [head = "", ...more] = key.split(":"), id = more.join(":"), read = (kind: RegistrySource, where: string, ...v: string[]) => (kind === "business" ? db.business(v[0]!) : db).prepare(`${select(kind)} WHERE ${where}`).bind(...v).first<Row>();
  const listed = /^(charity|state):([A-Z]{2}):(.+)$/.exec(key), state = authorities.get(head);
  const row = head === "ein" ? await read("nonprofit", "ein = ?", id.replace("-", ""))
    : listed ? await read(listed[1] as RegistrySource, `state = ? AND ${sources[listed[1] as RegistrySource].id} = ?`, listed[2]!, listed[3]!)
    : head === "revoked" ? await read("revoked", "ein = ?", id)
    : head === "overture" || head === "nces" || head === "church" ? await read("faith", "id = ?", key)
    : state ? await read("business", "state = ? AND entity_id = ?", state, id) ?? await read("state", "state = ? AND number = ?", state, id) : null;
  const found = row ? entry(row) : await addedEntry(db, key);
  return found && (await withWebsites(db, [found]))[0]!;
}

const PART_OF = ["site-of", "parent", "chapter", "subsidiary"];
/** Each listing's profile in the directory, the organization it is part of, and how many parts it has. */
async function inDirectory(db: Directory, entries: DirectoryEntry[]): Promise<DirectoryEntry[]> {
  // A listing's own key, or its EIN's (the IRS listing, which is how the directory knows most organizations), without the dash.
  const keysOf = (e: DirectoryEntry) => [entryKey(e), e.ein && "ein:" + e.ein].filter((k): k is string => !!k).map((k) => k.replace(/^ein:(\d\d)-/, "ein:$1"));
  const keys = [...new Set(entries.flatMap(keysOf))];
  if (!keys.length) return entries;
  const kinds = PART_OF.map(() => "?").join(",");
  const { results } = await db.prepare(`SELECT l.listing, p.id, p.name,
      (SELECT json_object('id', t.id, 'name', t.name, 'kind', r.kind) FROM directory_relations r JOIN directory_profiles t ON t.id = r.target WHERE r.profile = p.id AND r.kind IN (${kinds}) AND t.standing = 'Listed' LIMIT 1) AS part,
      (SELECT count(*) FROM directory_relations r JOIN directory_profiles s ON s.id = r.profile WHERE r.target = p.id AND r.kind IN (${kinds}) AND s.standing = 'Listed') AS parts
    FROM json_each(?) j JOIN directory_listings l ON l.listing = j.value JOIN directory_profiles p ON p.id = l.profile WHERE p.standing = 'Listed'`)
    .bind(...PART_OF, ...PART_OF, JSON.stringify(keys)).all<{ listing: string; id: string; name: string; part: string | null; parts: number }>();
  const by = new Map(results.map((r) => [r.listing, r]));
  return entries.map((e) => {
    const r = keysOf(e).map((k) => by.get(k)).find(Boolean);
    return r ? { ...e, directory: { id: r.id, name: r.name, ...(r.part && { partOf: JSON.parse(r.part) }), ...(r.parts > 1 && { parts: r.parts }) } } : e;
  });
}
/** On the first page of a search by name, what the registers' own names would miss: organizations the directory keeps under that name
 *  (the IRS's "Calvary Bible Evangelical Free Church" is "Calvary Bible Church" here), and names written without the space typed
 *  ("Rich Canvas" finds "RichCanvas LLC"). */
async function alsoNamed(db: Directory, name: string, state: string | undefined, kinds: RegistrySource[], states: string[], fits: (e: DirectoryEntry) => boolean): Promise<DirectoryEntry[]> {
  const typed = nameKey(name), joined = typed.replace(/ /g, ""), keys = [...new Set([typed, joined])].filter((k) => k.length >= 3);
  const profiles = (await Promise.all(keys.map((k) => db.prepare(`SELECT listing FROM directory_profiles ${state ? "INDEXED BY directory_profiles_states" : "INDEXED BY directory_profiles_names"}
      WHERE ${state ? "state = ? AND " : ""}name_key >= ? AND name_key < ? AND standing = 'Listed' ORDER BY name_key LIMIT 15`)
    .bind(...(state ? [state] : []), k, k + "~").all<{ listing: string }>()))).flatMap((r) => r.results.map((x) => x.listing));
  const fromProfiles = (await Promise.all([...new Set(profiles)].map((l) => entryOf(db, l).catch(() => null)))).filter((e): e is DirectoryEntry => !!e)
    .map((e) => ({ ...e, similar: "directory name" as const }));
  const spaced = joined !== typed && joined.length >= 4
    ? (await Promise.all(kinds.map((k) => readPage(db, k, states, joined)))).flat().slice(0, 10).map((r) => ({ ...entry(r), held: true, similar: "spacing" as const }))
    : [];
  return [...fromProfiles, ...spaced].filter(fits);
}

export async function browse(db: Directory, query: DirectoryQuery): Promise<DirectoryPage> {
  const { state, country, source, name = "", cursor, website = "" } = query, filters = checked(query.filters), filtered = Object.values(filters).some(Boolean);
  if (country && !Object.hasOwn(countries, country)) throw new RefError("Choose a country.");
  if (state && !Object.hasOwn(usAreas, state)) throw new RefError("Choose a US state.");
  if (source && source !== "added" && !Object.hasOwn(sources, source)) throw new RefError("Choose a directory source.");
  if (name && nameKey(name).length < 2) throw new RefError("Enter at least two letters or digits.");
  if (website && wantedDomain(website).length < 3) throw new RefError("Enter at least three letters of a website.");
  if (source === "added") return addedPage(db, { state, country, name, cursor });
  const after = cursor ? position(cursor) : undefined;
  // Outside the United States there are the organizations the IRS exempts, and the added ones.
  const abroad = country && country !== "US" ? country : undefined;
  if (abroad && filtered) throw new RefError("The filters cover the United States only.");
  const states = state ? [state] : abroad ? [ABROAD] : [...Object.keys(usAreas), ...(country ? [] : [ABROAD])];
  const kinds = kindsFor(filters, source as RegistrySource | undefined).filter((k) => !abroad || k === "nonprofit");
  let rows: Row[];
  if (filtered) {
    const all = (kinds.length === 1 ? await pairs(db, kinds[0]) : await pairs(db)).filter((p) => kinds.includes(p.kind) && (!state || p.state === state));
    const wanted = pairsFor(all, filters).filter((p) => !twice(p, kinds));
    rows = (await Promise.all(kinds.map((k) => readFiltered(db, k, filters, all.filter((p) => p.kind === k), wanted.filter((p) => p.kind === k), name, after)))).flat();
  } else rows = (await Promise.all(kinds.map((k) => readPage(db, k, states, name, after, abroad, k === "state" && kinds.includes("business"))))).flat();
  rows.sort((a, b) => compare(a.state, b.state) || compare(a.key, b.key) || compare(a.kind, b.kind) || compare(a.id, b.id));
  const page = rows.slice(0, pageSize), last = page.at(-1);
  // Added organizations come first, on the first page of a search by name or country.
  const extra = (name || abroad) && !after && !source && !filtered ? (await addedPage(db, { state, country, name })).candidates : [];
  // A website puts its organizations first. It hides nothing: the list goes on below them as it would have.
  const first = website && !after ? await atWebsite(db, website, (r) => kinds.includes(r.kind) && (!state || r.state === state) && (!abroad || r.country === abroad)) : [];
  const shown = new Set(first.map((e) => e.record!.kind + e.record!.state + e.record!.id));
  const rest = await withWebsites(db, page.filter((r) => !shown.has(r.kind + r.state + r.id)).map((r) => ({ ...entry(r), held: true })), website);
  const near = name && !after && !filtered && !website
    ? await alsoNamed(db, name, state, kinds, states, (e) => kinds.includes(e.record?.kind as RegistrySource) && (!abroad || e.record?.state === ABROAD)) : [];
  const listed = new Set([...first, ...extra, ...rest].map((e) => entryKey(e)));
  const added = near.filter((e) => { const k = entryKey(e); if (!k || listed.has(k)) return false; listed.add(k); return true; });
  return {
    candidates: await inDirectory(db, [...first, ...extra, ...await withWebsites(db, added), ...rest]),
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
