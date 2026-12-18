// Filters drawn from the ontology's concept schemes (concepts.ts). Registers use their own words, so a concept stands for
// the exact values that mean it. `facets` holds how many records have each pair of values in each state. It gives the
// counts beside each choice, and it says which index ranges to read, so a rare choice is found as fast as a common one.
import type { Directory } from "./shards";
import { schemes, type Concept, type SchemeId } from "./concepts";
import type { DirectoryFilters, RegistrySource, FilterList, FilterOption } from "./records";
import { ABROAD, usAreas } from "./countries";
import { irsFileFor } from "./irs";

const places = [...Object.keys(usAreas), ABROAD];

/** The columns each kind of record is counted by, in the order of its index. `facets` keeps the first as a and the rest, joined with "|", as b. */
export const facetColumns: Record<RegistrySource, { columns: string[]; index: string; names: string }> = {
  business: { columns: ["type", "status"], index: "entities_facets", names: "entities_names" },
  nonprofit: { columns: ["subsection", "cause", "faith"], index: "nonprofits_kinds", names: "nonprofits_match" },
  charity: { columns: ["status", "may_solicit", "cause", "faith"], index: "charities_kinds", names: "charities_match" },
  state: { columns: ["nature", "status", "cause", "faith", "also_business"], index: "state_nonprofits_kinds", names: "state_nonprofits_match" },
  faith: { columns: ["faith", "place"], index: "faith_places_kinds", names: "faith_places_match" },
  revoked: { columns: ["cause", "faith"], index: "revocations_kinds", names: "revocations_match" },
};
/** Which of those columns each filter reads. */
const sides: Record<RegistrySource, Partial<Record<SchemeId, number>>> = {
  business: { form: 0, standing: 1 },
  nonprofit: { exemption: 0, cause: 1, faith: 2 },
  charity: { donations: 1, cause: 2, faith: 3 },
  state: { nature: 0, standing: 1, cause: 2, faith: 3 },
  faith: { faith: 0, place: 1 },
  revoked: { cause: 0, faith: 1 },
};
export const allKinds = Object.keys(sides) as RegistrySource[];
export type Pair = { kind: RegistrySource; state: string; a: string; b: string; n: number };
/** The value of each counted column. "" where the source gives none. */
export const valuesOf = (p: Pair) => p.kind === "business" ? [p.a, p.b] : [p.a, ...p.b.split("|")];
/** A state's nonprofit that is also a business registration here. Reading both kinds shows it once. */
export const twice = (p: Pair, kinds: RegistrySource[]) => p.kind === "state" && kinds.includes("business") && valuesOf(p)[4] === "1";

// "unstated": the source gives no value. "other": it gives one that no concept lists.
const extra: FilterOption[] = [{ id: "other", label: "Other", count: 0 }, { id: "unstated", label: "Not stated", count: 0 }];
const concepts = (scheme: SchemeId): Concept[] => schemes[scheme].concepts;
const index = Object.fromEntries(Object.keys(schemes).map((s) => [s, new Map(concepts(s as SchemeId).flatMap((c) => c.values.map((v) => [v.toUpperCase(), c] as const)))])) as Record<SchemeId, Map<string, Concept>>;
/** The concept a register's value means, then each broader one. */
export function conceptsFor(scheme: SchemeId, value: string): string[] {
  if (!value) return ["unstated"];
  let at = index[scheme].get(value.toUpperCase());
  if (!at) return ["other"];
  const out: string[] = [];
  for (; at; at = concepts(scheme).find((c) => c.id === at!.broader)) out.push(at.id);
  return out;
}
export const isFilter = (scheme: string, id: unknown): boolean => Object.hasOwn(schemes, scheme) && typeof id === "string" && [...concepts(scheme as SchemeId), ...extra].some((c) => c.id === id);
export const conceptLabel = (scheme: SchemeId, value?: string | null) => (value && index[scheme].get(value.toUpperCase())?.label) || null;

const chosen = (filters: DirectoryFilters) => Object.entries(filters).filter(([, v]) => v) as [SchemeId, string][];
/** The kinds of record every one of these filters describes. A business registration has no cause, and an IRS listing no legal form. */
export const kindsFor = (filters: DirectoryFilters, source?: RegistrySource) =>
  allKinds.filter((k) => (!source || k === source) && chosen(filters).every(([s]) => sides[k][s] !== undefined));
const matches = (pair: Pair, filters: DirectoryFilters, except?: SchemeId) => chosen(filters).every(([scheme, id]) => {
  const side = sides[pair.kind][scheme];
  return scheme === except || (side !== undefined && conceptsFor(scheme, valuesOf(pair)[side] ?? "").includes(id));
});

export async function pairs(db: D1Database, kind?: RegistrySource): Promise<Pair[]> {
  const { results } = await db.prepare(`SELECT kind, state, a, b, n FROM facets ${kind ? "WHERE kind = ?" : ""} ORDER BY kind, state, a, b`).bind(...(kind ? [kind] : [])).all<Pair>();
  return results;
}
export const pairsFor = (all: Pair[], filters: DirectoryFilters) => all.filter((p) => matches(p, filters));
/** The columns these filters narrow for a kind, each with the values that fit. */
export const narrowed = (kind: RegistrySource, filters: DirectoryFilters, wanted: Pair[]) => chosen(filters).map(([scheme]) => {
  const side = sides[kind][scheme]!;
  return { column: facetColumns[kind].columns[side]!, values: [...new Set(wanted.map((p) => valuesOf(p)[side] ?? ""))] };
});

/** Each filter's choices with the number of records each would leave, given the other choices already made. */
export function filterLists(all: Pair[], { state, source, filters = {} }: { state?: string; source?: RegistrySource; filters?: DirectoryFilters }): FilterList {
  const kinds = kindsFor(filters, source), total = new Map<string, number>(), add = (key: string, n: number) => total.set(key, (total.get(key) ?? 0) + n);
  // Many pairs share a value, so each value is looked up once.
  const known = new Map<string, string[]>(), means = (scheme: SchemeId, value: string) => { const k = scheme + ":" + value; let c = known.get(k); if (!c) known.set(k, c = conceptsFor(scheme, value)); return c; };
  const asked = chosen(filters), also = new Map<string, RegistrySource[]>();
  // One more choice can leave fewer kinds of record, and then a nonprofit is no longer beside its business registration.
  const kindsWith = (scheme: SchemeId) => { let k = also.get(scheme); if (!k) also.set(scheme, k = kindsFor({ ...filters, [scheme]: "any" }, source)); return k; };
  for (const p of all) {
    const here = !state || p.state === state, values = valuesOf(p), mine = sides[p.kind];
    const misses = asked.filter(([scheme, id]) => mine[scheme] === undefined || !means(scheme, values[mine[scheme]] ?? "").includes(id));
    if (here && !misses.length) add("source:" + p.kind, p.n);
    if (!kinds.includes(p.kind)) continue;
    if (!misses.length && !twice(p, kinds)) { add("state:" + p.state, p.n); if (here) add("total", p.n); }
    if (here) for (const [scheme, side] of Object.entries(mine) as [SchemeId, number][])
      if ((!misses.length || (misses.length === 1 && misses[0]![0] === scheme)) && !twice(p, kindsWith(scheme))) for (const id of means(scheme, values[side] ?? "")) add(scheme + ":" + id, p.n);
  }
  const count = (key: string) => total.get(key) ?? 0;
  const groups = (Object.keys(schemes) as SchemeId[]).flatMap((scheme) => {
    const of = kinds.filter((k) => sides[k][scheme] !== undefined);
    if (!of.length) return [];
    const all = concepts(scheme), ordered = all.filter((c) => !c.broader).flatMap((c) => [c, ...all.filter((n) => n.broader === c.id)]);
    return [{ id: scheme, ...(of.length === 1 && { source: of[0]! }), label: schemes[scheme].label, note: schemes[scheme].note,
      options: [...ordered.map((c) => ({ id: c.id, label: c.label, ...(c.note && { note: c.note }), ...(c.broader && { narrower: true }), count: count(scheme + ":" + c.id) })),
        ...extra.map((c) => ({ ...c, count: count(scheme + ":" + c.id) }))].filter((o) => o.count || filters[scheme] === o.id) }];
  });
  return { total: count("total"), groups: groups.filter((g) => g.options.length),
    sources: Object.fromEntries(allKinds.map((k) => [k, count("source:" + k)])) as Record<RegistrySource, number>,
    states: Object.fromEntries(places.map((s) => [s, count("state:" + s)]).filter(([, n]) => n)) };
}

const key: Record<RegistrySource, string> = { business: "", nonprofit: "IRS:", charity: "CHARITY:", state: "NONPROFITS:", faith: "FAITH:", revoked: "REVOKED:" };
export const tables: Record<RegistrySource, string> = { business: "entities", nonprofit: "nonprofits", charity: "charities", state: "state_nonprofits", faith: "faith_places", revoked: "revocations" };
type Count = { a: string | null; b: string | number | null; n: number };
async function countState(db: Directory, kind: RegistrySource, state: string) {
  const at = new Date().toISOString(), [a, ...more] = facetColumns[kind].columns, b = kind === "business" ? more[0] : more.map((c) => `coalesce(${c}, '')`).join(" || '|' || "), rows: Count[] = [], from = kind === "business" ? db.business(state) : db;
  const count = async (where: string, ...values: string[]) => rows.push(...(await from.prepare(`SELECT ${a} AS a, ${b} AS b, count(*) AS n FROM ${tables[kind]} WHERE state = ? ${where} GROUP BY 1, 2`).bind(state, ...values).all<Count>()).results);
  if (kind === "business") {
    // One legal form at a time: all of Florida or Colorado in one count is more than the database allows.
    await count("AND type IS NULL");
    for (let type = ""; ;) {
      const next = await from.prepare("SELECT min(type) AS type FROM entities WHERE state = ? AND type > ?").bind(state, type).first<{ type: string | null }>();
      if (!next?.type) break;
      await count("AND type = ?", type = next.type);
    }
  } else await count("");
  const values = JSON.stringify(rows.map((r) => [r.a ?? "", r.b == null ? "" : String(r.b), r.n]));
  await db.batch([
    db.prepare("DELETE FROM facets WHERE kind = ? AND state = ?").bind(kind, state),
    db.prepare("INSERT INTO facets (kind, state, a, b, n, counted) SELECT ?, ?, value ->> 0, value ->> 1, sum(value ->> 2), ? FROM json_each(?) GROUP BY 3, 4").bind(kind, state, at, values),
  ]);
}
/** Counts again each state whose records changed since it was last counted. One that fails is tried again next time. */
export async function countFacets(db: Directory) {
  const synced = new Map((await db.prepare("SELECT state, last_run FROM sync_state").all<{ state: string; last_run: string | null }>()).results.map((r) => [r.state, r.last_run ?? ""]));
  const counted = new Map((await db.prepare("SELECT kind, state, min(counted) AS at FROM facets GROUP BY kind, state").all<{ kind: string; state: string; at: string }>()).results.map((r) => [r.kind + r.state, r.at]));
  const done: string[] = [], failed: string[] = [];
  for (const kind of Object.keys(sides) as RegistrySource[]) for (const state of places) {
    const last = synced.get(kind === "nonprofit" ? "IRS:" + irsFileFor(state) : kind === "faith" ? "FAITH:PLACES" : kind === "revoked" ? "REVOKED:ALL" : key[kind] + state);
    if (last === undefined || (counted.get(kind + state) ?? "") > last) continue;
    // The places, and the ended exemptions, are one load for every state. A state with none has no counts to renew.
    if ((kind === "faith" || kind === "revoked") && !counted.has(kind + state) && !await db.prepare("SELECT 1 FROM " + tables[kind] + " WHERE state = ? LIMIT 1").bind(state).first()) continue;
    const count = () => countState(db, kind, state);
    // D1 refuses work for ten seconds after too much of it. Wait that out, so lookups get through as well.
    await count().catch((e) => /overloaded/.test(String(e)) ? new Promise((r) => setTimeout(r, 12_000)).then(count) : Promise.reject(e))
      .then(() => done.push(kind + " " + state), (e) => failed.push(`${kind} ${state}: ${e instanceof Error ? e.message : e}`));
  }
  return { counted: done, ...(failed.length && { failed }) };
}
