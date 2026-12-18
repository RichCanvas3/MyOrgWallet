// HOW AN ORGANIZATION IS MADE UP AND WHO IT BELONGS WITH, read for its page: its locations, the organization over it, networks and
// traditions, everyone named there, and where each statement came from. Loaded by scripts/load.ts churches. Stewards see all of it.
// Another system is given only who an organization belongs with (`relationsOf`).
import { chartPeople } from "./people";
import type { Area, Community, RelationKind, ShownRelation, Structure } from "./profile/community";
import { requireThat } from "./profile/fields";
import { PART_OF } from "./sites";

type Row = { kind: RelationKind; target: string; name: string; source: string | null; id: string | null; now: string | null; city: string | null; state: string | null; inverse: number };
const shown = (r: Row): ShownRelation => ({ kind: r.kind, inverse: !!r.inverse, target: r.target, name: r.now ?? r.name, ...(r.id && { id: r.id }), ...(r.city && { city: r.city }), ...(r.state && { state: r.state }), ...(r.source && { source: r.source }) });

export async function structure(db: D1Database, id: unknown): Promise<Structure> {
  requireThat(typeof id === "string" && /^[A-Za-z0-9/_-]{1,80}$/.test(id), "Choose an organization in the directory.");
  const about = "p.id, p.name AS now, json_extract(p.record, '$.city') AS city, p.state";
  const [own, links, towards, census] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT place, data FROM directory_community WHERE profile = ?").bind(id),
    db.prepare(`SELECT r.kind, r.target, r.name, r.source, ${about}, 0 AS inverse FROM directory_relations r LEFT JOIN directory_profiles p ON p.id = r.target WHERE r.profile = ?`).bind(id),
    // "Shares a website" is kept from both sides already.
    db.prepare(`SELECT r.kind, r.profile AS target, r.name, r.source, ${about}, 1 AS inverse FROM directory_relations r JOIN directory_profiles p ON p.id = r.profile WHERE r.target = ? AND r.kind != 'shares-website' ORDER BY p.name_key LIMIT 200`).bind(id),
    db.prepare("SELECT c.name, c.data FROM directory_profiles p JOIN census_places c ON c.state = p.state AND c.key = upper(json_extract(p.record, '$.city')) WHERE p.id = ?").bind(id),
  ]);
  const community = own!.results[0] as { place: string | null; data: string } | undefined, relations = [...links!.results, ...towards!.results].map((r) => shown(r as unknown as Row));
  // An organization over its sites, chapters or other parts (src/sites.ts says which kinds), and the parts beside this one.
  const over = relations.find((r) => PART_OF.has(r.kind) && !r.inverse && r.id), top = over?.id ?? (relations.some((r) => PART_OF.has(r.kind) && r.inverse) ? id : null);
  const { results: sites } = top ? await db.prepare(`SELECT p.id, p.name, json_extract(p.record, '$.city') AS city FROM directory_relations r JOIN directory_profiles p ON p.id = r.profile WHERE r.target = ? AND r.kind IN (${[...PART_OF].map((k) => `'${k}'`).join(", ")}) AND p.standing = 'Listed' ORDER BY p.name_key LIMIT 60`).bind(top).all<{ id: string; name: string; city: string | null }>() : { results: [] };
  const people = await chartPeople(db, [...new Set([id, ...(top ? [top] : []), ...sites.map((s) => s.id)])]);
  const { results: nearby } = community?.place ? await db.prepare("SELECT p.id, p.name, c.tradition FROM directory_community c JOIN directory_profiles p ON p.id = c.profile WHERE c.place = ? AND c.profile != ? ORDER BY p.name_key LIMIT 80").bind(community.place, id).all<{ id: string; name: string; tradition: string | null }>() : { results: [] };
  const family = new Set([id, top, ...sites.map((s) => s.id)]);
  const name = top === id ? "" : over?.name ?? "";
  const town = census!.results[0] as { name: string; data: string } | undefined;
  return {
    ...(town && { area: { name: town.name, ...JSON.parse(town.data) } as Area }),
    ...(community && { community: JSON.parse(community.data) as Community }), relations, people: people.get(id) ?? [],
    ...(top && sites.length > 1 && { whole: { id: top, name, units: [...(people.get(top)?.length ? [{ id: top, name: name || "Whole organization", people: people.get(top)! }] : []), ...sites.map((s) => ({ id: s.id, name: s.name, ...(s.city && { city: s.city }), people: people.get(s.id) ?? [] }))] } }),
    nearby: nearby.filter((n) => !family.has(n.id)).slice(0, 12).map((n) => ({ id: n.id, name: n.name, ...(n.tradition && { tradition: n.tradition }) })),
  };
}

/** What another system may have: the kind and name of each relationship, with a directory ID where there is one. */
export async function relationsOf(db: D1Database, profiles: string[]): Promise<Map<string, { kind: string; name: string; id?: string }[]>> {
  const { results } = await db.prepare("SELECT r.profile, r.kind, coalesce(p.name, r.name) AS name, p.id FROM json_each(?) j CROSS JOIN directory_relations r ON r.profile = j.value LEFT JOIN directory_profiles p ON p.id = r.target").bind(JSON.stringify(profiles)).all<{ profile: string; kind: string; name: string; id: string | null }>();
  const out = new Map<string, { kind: string; name: string; id?: string }[]>();
  for (const r of results) out.set(r.profile, [...out.get(r.profile) ?? [], { kind: r.kind, name: r.name, ...(r.id && { id: r.id }) }]);
  return out;
}
