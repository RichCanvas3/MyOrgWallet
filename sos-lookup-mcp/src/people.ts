// THE PEOPLE DIRECTORY: everyone a source names at an organization in the directory, or a steward saved there. A person has one
// directory ID that never changes, and an affiliation with each organization. Their email, phone and LinkedIn stay in MyOrgWallet.
// Another system is given the ID and the name and nothing else (`shared`). A role is evidence, never authority to act.
import type { Contact, ProfileRow } from "./profile/fields";
import { boardRole, personKey } from "./profile/person-record";
import type { Dossier } from "./profile/organization-research";
import type { ChartPerson, Named } from "./profile/community";
import type { DirectoryPerson, PeopleQuery, SharedPerson } from "./profile/directory";
import { nameKey } from "./store";

type Found = Contact & { confirmed: boolean; source?: string; url?: string };
const profileOf = (url?: string) => url?.toLowerCase().replace(/^https:\/\/(?:www\.)?linkedin\.com\/in\//, "").replace(/\/$/, "") || null;
// A steward's save replaces the email, phone and LinkedIn; the social profiles a search found, the church office's address, and where
// each was found, stay.
const SOCIAL = ["facebook", "instagram", "x", "office"] as const;
const socialOf = (d: Record<string, unknown>) => {
  const kept: Record<string, unknown> = Object.fromEntries(SOCIAL.filter((k) => d[k]).map((k) => [k, d[k]]));
  const from = Object.fromEntries(Object.entries((d.from ?? {}) as Record<string, string>).filter(([k]) => (SOCIAL as readonly string[]).includes(k)));
  return Object.keys(from).length ? { ...kept, from } : kept;
};
const newId = () => "person-" + crypto.randomUUID();

/** People a settled report names at the organization itself. A registered agent receives legal mail and is not one of its people. */
export function peopleIn(d: Dossier): Found[] {
  if (!d.resolved) return [];
  const out = new Map<string, Found>();
  for (const p of d.people) {
    if (p.related || !p.name || /registered agent/i.test(p.role)) continue;
    const at = d.sources.find((s) => p.refs.includes(s.id)), via = d.channels.filter((c) => c.name === p.name), pick = (k: "email" | "phone" | "linkedin") => via.find((c) => c[k])?.[k] ?? "";
    const found: Found = { name: p.name, role: p.role, email: pick("email").toLowerCase(), phone: pick("phone"), ...(pick("linkedin") && { linkedin: pick("linkedin") }), confirmed: false, ...(at && { source: at.label, url: at.url }) };
    if (!out.has(personKey(found))) out.set(personKey(found), found);
  }
  return [...out.values()];
}

/** Brings one organization's people up to date. `contacts` is the whole saved list, so a contact taken off it leaves; `found` only adds. */
export async function keepPeople(db: D1Database, profile: string, { contacts, found = [] }: { contacts?: Contact[]; found?: Found[] }) {
  const at = new Date().toISOString();
  const { results: here } = await db.prepare("SELECT a.person, a.person_key, a.confirmed, p.name, p.details FROM directory_affiliations a JOIN directory_people p ON p.id = a.person WHERE a.profile = ?")
    .bind(profile).all<{ person: string; person_key: string; confirmed: number; name: string; details: string }>();
  const known = new Map(here.map((r) => [r.person_key, r])), statements: D1PreparedStatement[] = [], kept = new Set<string>(), used = new Set(here.map((r) => r.person));
  const saved = (contacts ?? []).filter((c) => c.name).map((c): Found => ({ ...c, confirmed: true, ...(c.board?.source && { source: c.board.source }), ...(c.board?.url && { url: c.board.url }) }));
  for (const c of [...saved, ...found]) {
    const key = personKey(c);
    if (kept.has(key)) continue;
    kept.add(key);
    const held = known.get(key), email = c.email?.toLowerCase() || null, linkedin = profileOf(c.linkedin);
    // What a steward confirmed stands over what a source says.
    if (held?.confirmed && !c.confirmed) continue;
    // The same work email or LinkedIn profile at another organization is the same person. A shared name is not enough.
    const elsewhere = held || (!email && !linkedin) ? null : await db.prepare("SELECT id, details FROM directory_people WHERE (email = ?1 AND ?1 IS NOT NULL OR linkedin = ?2 AND ?2 IS NOT NULL) AND name_key = ?3 LIMIT 1")
      .bind(email, linkedin, nameKey(c.name)).first<{ id: string; details: string }>();
    const same = elsewhere && !used.has(elsewhere.id) ? elsewhere : null, id = held?.person ?? same?.id ?? newId();
    used.add(id);
    const before = JSON.parse(held?.details ?? same?.details ?? "{}") as Record<string, string>;
    const details = { ...(c.confirmed && held ? socialOf(before) : before), ...(email && { email }), ...(c.phone && { phone: c.phone }), ...(c.linkedin && { linkedin: c.linkedin }), ...Object.fromEntries(SOCIAL.filter((k) => c[k]).map((k) => [k, c[k]])) };
    statements.push(
      db.prepare(`INSERT INTO directory_people (id, name, name_key, email, linkedin, details, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, name_key = excluded.name_key, email = excluded.email, linkedin = excluded.linkedin, details = excluded.details, updated_at = excluded.updated_at`)
        .bind(id, c.name, nameKey(c.name), details.email ?? null, profileOf(details.linkedin), JSON.stringify(details), at),
      db.prepare("INSERT OR REPLACE INTO directory_affiliations (profile, person, person_key, role, board, confirmed, source, url, updated_at, photo, duties, found) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, max(photo), max(duties), max(found) FROM directory_affiliations WHERE profile = ?1 AND person = ?2")
        .bind(profile, id, key, c.role ?? null, c.board || boardRole(c.role) ? 1 : 0, c.confirmed ? 1 : 0, c.source ?? null, c.url ?? null, at),
    );
  }
  if (contacts) for (const r of here) if (r.confirmed && !kept.has(r.person_key)) statements.push(
    db.prepare("DELETE FROM directory_affiliations WHERE profile = ? AND person = ?").bind(profile, r.person),
    db.prepare("DELETE FROM directory_people WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM directory_affiliations WHERE person = ?1)").bind(r.person),
  );
  if (statements.length) await db.batch(statements);
}

type Row = { id: string; name: string; details: string; updated_at: string; at: string };
/** People by part of a name, or everyone at one organization, for stewards. */
export async function people(db: D1Database, { name = "", profile = "", id = "", cursor = "" }: PeopleQuery): Promise<{ people: DirectoryPerson[]; next: string | null }> {
  const size = 50, [lastKey = "", lastId = ""] = cursor ? JSON.parse(cursor) as string[] : [];
  const { results } = await db.prepare(`SELECT p.id, p.name, p.name_key, p.details, p.updated_at, (SELECT json_group_array(json_object('id', o.id, 'name', o.name, 'key', a.person_key, 'role', a.role, 'board', a.board, 'confirmed', a.confirmed, 'source', a.source, 'url', a.url, 'photo', a.photo, 'duties', a.duties, 'found', json(a.found)))
      FROM directory_affiliations a JOIN directory_profiles o ON o.id = a.profile WHERE a.person = p.id) AS at
    FROM directory_people p WHERE (?1 = '' OR instr(p.name_key, ?1) > 0) AND (?2 = '' OR p.id IN (SELECT person FROM directory_affiliations WHERE profile = ?2)) AND (?6 = '' OR p.id = ?6) AND (p.name_key, p.id) > (?3, ?4) ORDER BY p.name_key, p.id LIMIT ?5`)
    .bind(nameKey(name), profile, lastKey, lastId, size + 1, id).all<Row & { name_key: string }>();
  const page = results.slice(0, size), last = page.at(-1);
  return { next: results.length > size && last ? JSON.stringify([last.name_key, last.id]) : null, people: page.map((r) => ({ id: r.id, name: r.name, ...JSON.parse(r.details), updatedAt: r.updated_at,
    organizations: (JSON.parse(r.at) as Record<string, unknown>[]).map((o) => ({ id: String(o.id), name: String(o.name), key: String(o.key), board: !!o.board, confirmed: !!o.confirmed, ...(o.role ? { role: String(o.role) } : {}), ...(o.source ? { source: String(o.source) } : {}), ...(o.url ? { url: String(o.url) } : {}), ...(o.photo ? { photo: String(o.photo) } : {}), ...(o.duties ? { duties: String(o.duties) } : {}), ...(Array.isArray(o.found) ? { found: o.found as Named[] } : {}) })) })) };
}
/** Each organization's people as another system may have them: the directory ID and the name. */
export async function shared(db: D1Database, profiles: string[]): Promise<Map<string, SharedPerson[]>> {
  const { results } = await db.prepare("SELECT a.profile, p.id, p.name FROM json_each(?) j CROSS JOIN directory_affiliations a ON a.profile = j.value JOIN directory_people p ON p.id = a.person ORDER BY p.name_key, p.id")
    .bind(JSON.stringify(profiles)).all<SharedPerson & { profile: string }>();
  const out = new Map<string, SharedPerson[]>();
  for (const { profile, id, name } of results) out.set(profile, [...out.get(profile) ?? [], { id, name }]);
  return out;
}
/** The directory ID of each person on this record, by their key there. */
export async function personIds(db: D1Database, profile: ProfileRow["id"]): Promise<Record<string, string>> {
  const { results } = await db.prepare("SELECT person_key, person FROM directory_affiliations WHERE profile = ?").bind(profile).all<{ person_key: string; person: string }>();
  return Object.fromEntries(results.map((r) => [r.person_key, r.person]));
}
/** Everyone named at each of these organizations, for its chart. */
export async function chartPeople(db: D1Database, profiles: string[]): Promise<Map<string, ChartPerson[]>> {
  const { results } = await db.prepare("SELECT a.profile, a.person_key, a.role, a.board, a.confirmed, a.photo, a.source, a.url, a.duties, a.found, p.id, p.name FROM json_each(?) j CROSS JOIN directory_affiliations a ON a.profile = j.value JOIN directory_people p ON p.id = a.person ORDER BY p.name_key, p.id LIMIT 600")
    .bind(JSON.stringify(profiles)).all<{ profile: string; person_key: string; role: string | null; board: number; confirmed: number; photo: string | null; source: string | null; url: string | null; duties: string | null; found: string | null; id: string; name: string }>();
  const out = new Map<string, ChartPerson[]>();
  for (const r of results) out.set(r.profile, [...out.get(r.profile) ?? [], { id: r.id, key: r.person_key, name: r.name, board: !!r.board, confirmed: !!r.confirmed, ...(r.role && { role: r.role }), ...(r.photo && { photo: r.photo }), ...(r.source && { source: r.source }), ...(r.url && { url: r.url }), ...(r.duties && { duties: r.duties }), ...(r.found && { found: JSON.parse(r.found) as Named[] }) }]);
  return out;
}
