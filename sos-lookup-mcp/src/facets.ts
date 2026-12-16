// Filters drawn from the ontology's concept schemes (concepts.ts). Registers use their own words, so a concept stands for
// the exact values that mean it. `facets` holds how many records have each pair of values in each state. It gives the
// counts beside each choice, and it says which index ranges to read, so a rare choice is found as fast as a common one.
import { schemes, type Concept, type SchemeId } from "./concepts";
import type { DirectoryFilters, RegistrySource, FilterList, FilterOption } from "./records";
import { ABROAD, usAreas } from "./countries";
import { irsFileFor } from "./irs";

const places = [...Object.keys(usAreas), ABROAD];

/** Which of a record's two counted values each filter reads. */
const sides: Record<RegistrySource, Partial<Record<SchemeId, "a" | "b">>> = {
  business: { form: "a", standing: "b" },
  nonprofit: { exemption: "a", cause: "b" },
  charity: { donations: "b" },
};
/** The columns behind a and b. `facets` writes a missing value as "". */
export const facetColumns: Record<RegistrySource, { a: string; b: string; index: string }> = {
  business: { a: "type", b: "status", index: "entities_facets" },
  nonprofit: { a: "subsection", b: "substr(ntee, 1, 1)", index: "nonprofits_facets" },
  charity: { a: "status", b: "may_solicit", index: "charities_facets" },
};
export type Pair = { kind: RegistrySource; state: string; a: string; b: string; n: number };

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
/** The one kind of record these filters describe. A business registration has no cause, and an IRS listing no legal form. */
export function kindFor(filters: DirectoryFilters): RegistrySource | "none" | undefined {
  const asked = chosen(filters);
  if (!asked.length) return undefined;
  return (Object.keys(sides) as RegistrySource[]).find((k) => asked.every(([s]) => sides[k][s])) ?? "none";
}
const matches = (pair: Pair, filters: DirectoryFilters, except?: SchemeId) => chosen(filters).every(([scheme, id]) => {
  const side = sides[pair.kind][scheme];
  return scheme === except || (!!side && conceptsFor(scheme, pair[side]).includes(id));
});

export async function pairs(db: D1Database, kind?: RegistrySource): Promise<Pair[]> {
  const { results } = await db.prepare(`SELECT kind, state, a, b, n FROM facets ${kind ? "WHERE kind = ?" : ""} ORDER BY kind, state, a, b`).bind(...(kind ? [kind] : [])).all<Pair>();
  return results;
}
export const pairsFor = (all: Pair[], filters: DirectoryFilters) => all.filter((p) => matches(p, filters));

/** Each filter's choices with the number of records each would leave, given the other choices already made. */
export function filterLists(all: Pair[], { state, source, filters = {} }: { state?: string; source?: RegistrySource; filters?: DirectoryFilters }): FilterList {
  const kind = kindFor(filters) ?? source, total = new Map<string, number>(), add = (key: string, n: number) => total.set(key, (total.get(key) ?? 0) + n);
  for (const p of all) {
    const here = !state || p.state === state;
    if (here && matches(p, filters)) add("source:" + p.kind, p.n);
    if (kind && p.kind !== kind) continue;
    if (matches(p, filters)) { add("state:" + p.state, p.n); if (here) add("total", p.n); }
    if (here) for (const [scheme, side] of Object.entries(sides[p.kind]) as [SchemeId, "a" | "b"][])
      if (matches(p, filters, scheme)) for (const id of conceptsFor(scheme, p[side])) add(scheme + ":" + id, p.n);
  }
  const count = (key: string) => total.get(key) ?? 0;
  const groups = (Object.keys(sides) as RegistrySource[]).filter((k) => !kind || k === kind).flatMap((k) => (Object.keys(sides[k]) as SchemeId[]).map((scheme) => {
    const all = concepts(scheme), level = (c: Concept): number => c.broader ? 1 : 0;
    const ordered = all.filter((c) => !c.broader).flatMap((c) => [c, ...all.filter((n) => n.broader === c.id)]);
    return { id: scheme, source: k, label: schemes[scheme].label, note: schemes[scheme].note,
      options: [...ordered.map((c) => ({ id: c.id, label: c.label, ...(c.note && { note: c.note }), ...(level(c) && { narrower: true }), count: count(scheme + ":" + c.id) })),
        ...extra.map((c) => ({ ...c, count: count(scheme + ":" + c.id) }))].filter((o) => o.count || filters[scheme] === o.id) };
  }));
  return { total: count("total"), groups: groups.filter((g) => g.options.length),
    sources: { business: count("source:business"), nonprofit: count("source:nonprofit"), charity: count("source:charity") },
    states: Object.fromEntries(places.map((s) => [s, count("state:" + s)]).filter(([, n]) => n)) };
}

const key = { business: "", nonprofit: "IRS:", charity: "CHARITY:" }, tables = { business: "entities", nonprofit: "nonprofits", charity: "charities" };
type Count = { a: string | null; b: string | number | null; n: number };
async function countState(db: D1Database, kind: RegistrySource, state: string) {
  const at = new Date().toISOString(), { a, b } = facetColumns[kind], rows: Count[] = [];
  const count = async (where: string, ...values: string[]) => rows.push(...(await db.prepare(`SELECT ${a} AS a, ${b} AS b, count(*) AS n FROM ${tables[kind]} WHERE state = ? ${where} GROUP BY 1, 2`).bind(state, ...values).all<Count>()).results);
  if (kind === "business") {
    // One legal form at a time: all of Florida or Colorado in one count is more than the database allows.
    await count("AND type IS NULL");
    for (let type = ""; ;) {
      const next = await db.prepare("SELECT min(type) AS type FROM entities WHERE state = ? AND type > ?").bind(state, type).first<{ type: string | null }>();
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
export async function countFacets(db: D1Database) {
  const synced = new Map((await db.prepare("SELECT state, last_run FROM sync_state").all<{ state: string; last_run: string | null }>()).results.map((r) => [r.state, r.last_run ?? ""]));
  const counted = new Map((await db.prepare("SELECT kind, state, min(counted) AS at FROM facets GROUP BY kind, state").all<{ kind: string; state: string; at: string }>()).results.map((r) => [r.kind + r.state, r.at]));
  const done: string[] = [], failed: string[] = [];
  for (const kind of Object.keys(sides) as RegistrySource[]) for (const state of places) {
    const last = synced.get(kind === "nonprofit" ? "IRS:" + irsFileFor(state) : key[kind] + state);
    if (last === undefined || (counted.get(kind + state) ?? "") > last) continue;
    const count = () => countState(db, kind, state);
    // D1 refuses work for ten seconds after too much of it. Wait that out, so lookups get through as well.
    await count().catch((e) => /overloaded/.test(String(e)) ? new Promise((r) => setTimeout(r, 12_000)).then(count) : Promise.reject(e))
      .then(() => done.push(kind + " " + state), (e) => failed.push(`${kind} ${state}: ${e instanceof Error ? e.message : e}`));
  }
  return { counted: done, ...(failed.length && { failed }) };
}
