// MERGING DUPLICATES: two or more directory profiles that are one organization become one. A steward names the primary; each other
// one stays in the directory with the standing "Merged" and the ID of the one it went into, so an old link still leads somewhere.
// Everything the others knew that the primary did not is brought over: blank details, other names, addresses and websites, sources,
// the people named there and where each was found, relations, other registrations and claims. Nothing the primary already says is
// overwritten. The same rules fold a loaded list's rows for merged profiles into their primary (scripts/load.ts churches).
import { nameKey } from "./store";
import type { Community, Named } from "./profile/community";
import { requireThat, type Contact, type ProfileFields, type ProfileRow } from "./profile/fields";
import type { Steward } from "./profile/directory";

const blank = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const unique = <T>(items: T[], key: (t: T) => string) => [...new Map(items.map((t) => [key(t), t])).values()];
const domain = (u?: string | null) => (u ?? "").toLowerCase().replace(/^https?:\/\/(?:www\.)?/, "").split("/")[0] ?? "";

/** The primary's details, with what only the others say added. Returns the fields and the names of the details it gained. */
export function mergeFields(primary: ProfileFields, others: { name: string; fields: ProfileFields }[]): { fields: ProfileFields; gained: string[] } {
  const next: ProfileFields = { ...primary, topics: [...primary.topics], contacts: [...primary.contacts], sites: [...primary.sites], evidence: [...primary.evidence] }, gained = new Set<string>(), notes: string[] = [];
  for (const { name, fields: o } of others) {
    for (const k of ["city", "street", "postalCode", "website", "mission", "ein", "registration", "contact", "state"] as const) {
      if (blank(next[k]) && !blank(o[k])) { Object.assign(next, { [k]: o[k] }); if (k === "street" && o.postalCode) next.postalCode = o.postalCode; gained.add(k); }
    }
    next.topics = [...new Set([...next.topics, ...o.topics])];
    next.contacts = unique([...next.contacts, ...o.contacts], (c: Contact) => (c.email || c.name).toLowerCase());
    next.sites = unique([...next.sites, ...o.sites], (s) => s.url.toLowerCase());
    // A second address or website is kept in the steward's notes, under the name it came with.
    const also = [o.street && o.street !== next.street && (!doorOf(o.street) || doorOf(o.street) !== doorOf(next.street)) ? `${o.street}${o.city && o.city !== next.city ? ", " + o.city : ""}` : "", o.website && domain(o.website) !== domain(next.website) ? o.website : ""].filter(Boolean);
    if (also.length || nameKey(name) !== nameKey(next.name)) notes.push(`Merged from “${name}”${also.length ? ": " + also.join(" · ") : ""}.`);
    if (o.notes && !next.notes.includes(o.notes)) notes.push(o.notes);
  }
  for (const k of gained) next.evidence.push(...others.flatMap(({ fields: o }) => o.evidence.filter((e) => e.field === k)).slice(0, 1));
  next.evidence = unique(next.evidence, (e) => [e.field, e.source, e.url ?? ""].join("|"));
  if (notes.length) next.notes = [next.notes, ...notes].filter(Boolean).join("\n").slice(0, 4000);
  return { fields: next, gained: [...gained] };
}

/** What sources say about the place: the primary's, with the others' other names, sources, languages and programs added. */
export function mergeCommunity(primary: Community | null, others: { name: string; community: Community | null }[], ownName: string): Community | null {
  const all = [primary, ...others.map((o) => o.community)].filter((c): c is Community => !!c);
  if (!all.length) return null;
  const base: Community = { ...all[0]! };
  for (const o of all.slice(1)) for (const k of ["about", "beliefs", "meetings", "founded", "size", "phone", "email", "point", "working"] as const) if (blank(base[k]) && !blank(o[k])) Object.assign(base, { [k]: o[k] });
  const names = [...all.flatMap((c) => c.otherNames), ...others.map((o) => o.name)];
  base.otherNames = unique(names.filter((n) => nameKey(n) !== nameKey(ownName)), nameKey);
  const languages = [...new Set(all.flatMap((c) => c.languages ?? []))];
  if (languages.length) base.languages = languages;
  base.programs = unique(all.flatMap((c) => c.programs), (p) => p.name.toLowerCase());
  base.platforms = [...new Set(all.flatMap((c) => c.platforms))];
  base.sources = unique(all.flatMap((c) => c.sources), (s) => [s.publisher, s.url ?? "", s.name, s.place ?? ""].join("|"));
  const maps = [...new Set(all.flatMap((c) => c.mapIds ?? []))];
  if (maps.length) base.mapIds = maps;
  base.support = all.some((c) => c.support === "corroborated") || new Set(base.sources.map((s) => s.publisher)).size > 1 ? "corroborated" : all.some((c) => c.support === "attributed") ? "attributed" : "observed";
  return base;
}

/** One person named at two of the profiles: one entry, with every place that named them. */
export interface Affiliation { profile: string; person: string; person_key: string; role: string | null; board: number; confirmed: number; source: string | null; url: string | null; updated_at: string; photo: string | null; duties: string | null; found: string | null }
export function mergeAffiliation(kept: Affiliation, other: Affiliation): Affiliation {
  const found = unique([...(kept.found ? JSON.parse(kept.found) as Named[] : []), ...(other.found ? JSON.parse(other.found) as Named[] : []),
    ...(!kept.found && kept.source ? [{ source: kept.source, ...(kept.role && { role: kept.role }), ...(kept.url && { url: kept.url }) }] : []),
    ...(!other.found && other.source ? [{ source: other.source, ...(other.role && { role: other.role }), ...(other.url && { url: other.url }) }] : [])], (f) => [f.source, f.url ?? "", f.role ?? ""].join("|"));
  return { ...kept, role: kept.role || other.role, board: kept.board || other.board, confirmed: kept.confirmed || other.confirmed, url: kept.url || other.url,
    photo: kept.photo || other.photo, duties: kept.duties || other.duties, source: kept.source || other.source, found: found.length ? JSON.stringify(found) : null };
}

/** Everything about one profile that a merge reads. */
export interface Side {
  id: string; listing: string; name: string; standing: string; updatedAt: string; fields: ProfileFields;
  community: { place: string | null; tradition: string | null; data: Community } | null;
  affiliations: Affiliation[]; facts: { kind: string; at: string; data: string }[]; accepted: boolean;
}
export interface Statement { sql: string; params: unknown[] }
/** The writes that merge `others` into `primary`. The primary's update is first and checks the version that was read. */
/** `name`: the name to keep, one of theirs. The others become other names it is known by. */
export function planMerge(primary: Side, others: Side[], by: Steward, at: string, name?: string): { statements: Statement[]; fields: ProfileFields; gained: string[]; people: number } {
  requireThat(others.length && others.every((o) => o.id !== primary.id), "Choose at least one other organization to merge into this one.");
  requireThat(primary.standing !== "Merged", "This organization was itself merged into another. Open that one.");
  requireThat(others.every((o) => o.standing !== "Merged"), "One of these was already merged into another organization.");
  const eins = new Set([primary, ...others].map((s) => s.fields.ein.replace("-", "")).filter(Boolean));
  requireThat(eins.size <= 1, "These have different tax IDs, so they are different organizations.");
  requireThat(others.filter((o) => o.accepted).length + (primary.accepted ? 1 : 0) <= 1, "More than one of these is linked to an account. Keep the linked one as the primary.");
  const s: Statement[] = [], put = (sql: string, ...params: unknown[]) => s.push({ sql, params });
  requireThat(!name || [primary, ...others].some((s) => s.name === name), "Choose one of their names to keep.");
  const { fields, gained } = mergeFields(primary.fields, others.map((o) => ({ name: o.name, fields: o.fields })));
  if (name && name !== fields.name) { fields.name = name; gained.push("name"); }
  put("UPDATE directory_profiles SET record = ?, name = ?, name_key = ?, state = ?, ein = ?, updated_at = ?, updated_by = ? WHERE id = ? AND updated_at = ? AND standing != 'Merged' RETURNING id",
    JSON.stringify(fields), fields.name, nameKey(fields.name) || fields.name, fields.state ?? "", fields.ein.replace("-", "") || null, at, by.id, primary.id, primary.updatedAt);
  const community = mergeCommunity(primary.community?.data ?? null, [...others.map((o) => ({ name: o.name, community: o.community?.data ?? null })), { name: primary.name, community: null }], fields.name);
  if (community) {
    const from = primary.community ?? others.find((o) => o.community)!.community!;
    put("INSERT OR REPLACE INTO directory_community (profile, place, tradition, at, data) VALUES (?, ?, ?, ?, ?)", primary.id, from.place, from.tradition ?? others.find((o) => o.community?.tradition)?.community?.tradition ?? null, at, JSON.stringify(community));
  }
  const held = new Map(primary.affiliations.map((a) => [a.person, a])), keys = new Map(primary.affiliations.map((a) => [a.person_key, a.person]));
  let people = 0;
  for (const o of others) {
    for (const a of o.affiliations) {
      // The same person, or the same name kept under another directory ID: one entry, at the primary.
      const same = held.get(a.person) ?? held.get(keys.get(a.person_key) ?? "");
      if (same) {
        const m = mergeAffiliation(same, a); held.set(same.person, m);
        put("UPDATE directory_affiliations SET role = ?, board = ?, confirmed = ?, url = ?, photo = ?, duties = ?, source = ?, found = ? WHERE profile = ? AND person = ?", m.role, m.board, m.confirmed, m.url, m.photo, m.duties, m.source, m.found, primary.id, same.person);
        put("DELETE FROM directory_affiliations WHERE profile = ? AND person = ?", o.id, a.person);
        if (same.person !== a.person) put("DELETE FROM directory_people WHERE id = ? AND details = '{}' AND id NOT IN (SELECT person FROM directory_affiliations)", a.person);
      } else {
        put("UPDATE directory_affiliations SET profile = ? WHERE profile = ? AND person = ?", primary.id, o.id, a.person);
        held.set(a.person, { ...a, profile: primary.id }); keys.set(a.person_key, a.person); people++;
      }
    }
    put("UPDATE directory_listings SET profile = ? WHERE profile = ?", primary.id, o.id);
    put("INSERT OR REPLACE INTO directory_listings (listing, profile) VALUES (?, ?)", o.listing, primary.id);
    // Relations: the other's own come over, and any that pointed at it point at the primary. None points at itself.
    put("INSERT OR IGNORE INTO directory_relations (profile, kind, target, name, source) SELECT ?, kind, target, name, source FROM directory_relations WHERE profile = ? AND target != ?", primary.id, o.id, primary.id);
    put("DELETE FROM directory_relations WHERE profile = ?", o.id);
    put("UPDATE OR IGNORE directory_relations SET target = ? WHERE target = ? AND profile != ?", primary.id, o.id, primary.id);
    put("DELETE FROM directory_relations WHERE target = ?", o.id);
    put("DELETE FROM directory_community WHERE profile = ?", o.id);
    put("UPDATE OR IGNORE directory_claims SET profile = ? WHERE profile = ?", primary.id, o.id);
    put("UPDATE OR IGNORE directory_images SET profile = ? WHERE profile = ?", primary.id, o.id);
    put("UPDATE OR IGNORE directory_facts SET profile = ? WHERE profile = ? AND kind != 'ids'", primary.id, o.id);
    // Whatever was merged into the other before now leads to the primary.
    put("UPDATE directory_profiles SET merged_into = ? WHERE merged_into = ?", primary.id, o.id);
    put("UPDATE directory_profiles SET standing = 'Merged', merged_into = ?, updated_at = ?, updated_by = ? WHERE id = ? AND standing != 'Merged'", primary.id, at, by.id, o.id);
  }
  const ids = unique([primary, ...others].flatMap((x) => x.facts.filter((f) => f.kind === "ids").flatMap((f) => JSON.parse(f.data) as { kind: string; number: string; state?: string }[])), (i) => [i.kind, i.number, i.state ?? ""].join("|"));
  if (ids.length) put("INSERT OR REPLACE INTO directory_facts (profile, kind, at, data) VALUES (?, 'ids', ?, ?)", primary.id, at, JSON.stringify(ids));
  put("DELETE FROM directory_relations WHERE profile = ? AND target = ?", primary.id, primary.id);
  return { statements: s, fields, gained, people };
}

/** What a merge reads about each profile, from the directory itself. */
export async function readSides(db: D1Database, ids: string[]): Promise<Side[]> {
  const list = JSON.stringify(ids);
  const [profiles, community, affiliations, facts, claims] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT p.id, p.listing, p.name, p.standing, p.updated_at, p.record FROM json_each(?) j JOIN directory_profiles p ON p.id = j.value").bind(list),
    db.prepare("SELECT profile, place, tradition, data FROM directory_community WHERE profile IN (SELECT value FROM json_each(?))").bind(list),
    db.prepare("SELECT * FROM directory_affiliations WHERE profile IN (SELECT value FROM json_each(?))").bind(list),
    db.prepare("SELECT profile, kind, at, data FROM directory_facts WHERE profile IN (SELECT value FROM json_each(?))").bind(list),
    db.prepare("SELECT profile FROM directory_claims WHERE state = 'accepted' AND profile IN (SELECT value FROM json_each(?))").bind(list),
  ]);
  return sides(profiles!.results, community!.results, affiliations!.results, facts!.results, claims!.results);
}
/** The same, from rows read in bulk (scripts/merge-duplicates.ts). */
export function sides(profiles: Record<string, unknown>[], community: Record<string, unknown>[], affiliations: Record<string, unknown>[], facts: Record<string, unknown>[], claims: Record<string, unknown>[]): Side[] {
  const by = <T extends Record<string, unknown>>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) m.set(r.profile as string, [...m.get(r.profile as string) ?? [], r]); return m; };
  const c = by(community), a = by(affiliations), f = by(facts), accepted = new Set(claims.map((r) => r.profile as string));
  return profiles.map((p) => {
    const id = p.id as string, own = c.get(id)?.[0];
    return { id, listing: p.listing as string, name: p.name as string, standing: p.standing as string, updatedAt: p.updated_at as string, fields: JSON.parse(p.record as string) as ProfileFields,
      community: own ? { place: own.place as string | null, tradition: own.tradition as string | null, data: JSON.parse(own.data as string) as Community } : null,
      affiliations: (a.get(id) ?? []) as unknown as Affiliation[], facts: (f.get(id) ?? []) as unknown as Side["facts"], accepted: accepted.has(id) };
  });
}

/** A steward merges `from` into `into`. All of it is written together, or nothing is. */
export async function mergeProfiles(db: D1Database, args: { into?: unknown; from?: unknown; version?: unknown; name?: unknown }, by: Steward): Promise<{ merged: string[]; into: string; people: number; gained: string[] }> {
  const ID = /^[A-Za-z0-9/_-]{1,80}$/, into = args.into, from = Array.isArray(args.from) ? [...new Set(args.from)] : [];
  requireThat(typeof into === "string" && ID.test(into), "Choose the organization to keep.");
  requireThat(from.length >= 1 && from.length <= 20 && from.every((f) => typeof f === "string" && ID.test(f) && f !== into), "Choose between 1 and 20 other organizations to merge into it.");
  const read = await readSides(db, [into, ...from as string[]]), primary = read.find((s) => s.id === into), others = read.filter((s) => s.id !== into);
  requireThat(primary, "This organization has no profile in the directory yet.", 404);
  requireThat(others.length === from.length, "One of these is no longer in the directory.", 404);
  requireThat(args.version === undefined || args.version === primary.updatedAt, "Somebody changed this organization since you opened it. Open it again.", 409);
  const at = new Date(Math.max(Date.now(), Date.parse(primary.updatedAt) + 1)).toISOString(), plan = planMerge(primary, others, by, at, typeof args.name === "string" ? args.name : undefined);
  const results = await db.batch(plan.statements.map((x) => db.prepare(x.sql).bind(...x.params)));
  requireThat((results[0]?.results?.length ?? 0) === 1, "Somebody changed this organization at the same moment. Open it again.", 409);
  return { merged: others.map((o) => o.id), into: primary.id, people: plan.people, gained: plan.gained };
}

/** The words that tell one name from another: without "church", "inc", "the" and such, with Saint and St alike. */
export const tellingWords = (name: string) => new Set(nameKey(name.replace(/['’]/g, "")).replace(/\bSAINTS?\b|\bSTS?\b/g, "ST").replace(/\b1ST\b/g, "FIRST").split(" ")
  .filter((w) => w.length > 1 && !/^(?:THE|OF|AND|IN|AT|A|INC|CHURCH|CHURCHES|CHR|CH|PARISH|CONGREGATION|COMMUNITY|FELLOWSHIP|MINISTRY|MINISTRIES|ASSEMBLY|CO|COLORADO|LLC|ORG|USA|OF)$/.test(w)));
/** How alike two names are: the share of the shorter one's telling words found in the other. */
export const alikeNames = (a: string, b: string) => { const x = tellingWords(a), y = tellingWords(b); if (!x.size || !y.size) return nameKey(a) === nameKey(b) ? 1 : 0; return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size); };
/** The street's number and first word: "1408 E 36th Ave" and "1408 East 36th Avenue" are one door. */
export const doorOf = (street?: string | null) => { const m = /^\s*(\d+[A-Za-z]?)\s+(?:(?:N|S|E|W|NE|NW|SE|SW|NORTH|SOUTH|EAST|WEST)\.?\s+)?([A-Za-z0-9]+)/i.exec(street ?? ""); return m ? (m[1] + " " + m[2]).toUpperCase() : ""; };
// Places of learning and the like share a building and a name with a church and are not it.
const apart = /\b(?:institute|school|academy|college|seminary|preschool|daycare|foundation|thrift|food bank|bsf|bible study|camp)\b/i;

/** Profiles that may be the same organization as this one: a like name in the same town, the same street door, website or tax ID. */
export async function duplicatesOf(db: D1Database, id: unknown): Promise<{ duplicates: { id: string; name: string; city: string | null; street: string | null; website: string | null; ein: string | null; people: number; why: string }[] }> {
  requireThat(typeof id === "string" && /^[A-Za-z0-9/_-]{1,80}$/.test(id), "Choose an organization in the directory.");
  type Near = { id: string; name: string; ein: string | null; city: string | null; street: string | null; website: string | null; people: number };
  const cols = "p.id, p.name, p.ein, json_extract(p.record, '$.city') AS city, json_extract(p.record, '$.street') AS street, json_extract(p.record, '$.website') AS website";
  const me = await db.prepare(`SELECT ${cols}, p.state FROM directory_profiles p WHERE p.id = ?`).bind(id).first<Near & { state: string }>();
  requireThat(me, "This organization has no profile in the directory yet.", 404);
  const { results } = await db.prepare(`SELECT ${cols}, (SELECT count(*) FROM directory_affiliations a WHERE a.profile = p.id) AS people FROM directory_profiles p
    WHERE p.id != ?1 AND p.standing = 'Listed' AND p.state = ?2 AND ((?3 != '' AND p.ein = ?3) OR (?4 != '' AND json_extract(p.record, '$.city') = ?4 COLLATE NOCASE)) LIMIT 5000`)
    .bind(me.id, me.state, me.ein ?? "", me.city ?? "").all<Near>();
  const site = domain(me.website), sharing = results.filter((r) => site && domain(r.website) === site).length, door = doorOf(me.street), out: (Near & { why: string; score: number })[] = [];
  for (const r of results) {
    const like = alikeNames(me.name, r.name), mixed = apart.test(me.name) !== apart.test(r.name);
    const why = me.ein && r.ein === me.ein ? "Same tax ID"
      : mixed || (me.ein && r.ein) ? ""
      : like >= 1 && nameKey(me.name) === nameKey(r.name) ? "Same name in the same town"
      : door && doorOf(r.street) === door && like >= 0.5 ? "Same street address"
      : site && sharing <= 2 && domain(r.website) === site && like > 0 ? "Same website"
      : like >= 1 && tellingWords(me.name).size >= 1 && (!r.street || !me.street) ? "A like name in the same town" : "";
    if (why) out.push({ ...r, why, score: (why === "Same tax ID" ? 4 : why.startsWith("Same name") ? 3 : why.startsWith("Same street") ? 2 : 1) + like });
  }
  return { duplicates: out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 12).map(({ score: _s, ...d }) => d) };
}

/** Where a merged profile now lives: follows merges made one after another. */
export const resolveMerges = (merged: Map<string, string>) => (id: string) => { let at = id; for (let i = 0; i < 10 && merged.has(at); i++) at = merged.get(at)!; return at; };
export type { ProfileRow };

/** A loaded list's rows, with each row for a merged profile folded into the profile it went into: its listings, details only it has,
 *  sources and other names, and the people it names. Relations to a merged profile point at the one it went into. */
export function foldMerged<P extends { id: string; listing: string; keys: string[]; record: ProfileFields; community: Community; relations: { target: string }[] },
  Q extends { at: { profile: string; key: string; found: Named[]; photo: string; duties: string; role: string; board: boolean; url: string }[] }>(profiles: P[], people: Q[], merged: Map<string, string>): { profiles: P[]; people: Q[]; folded: number } {
  if (!merged.size) return { profiles, people, folded: 0 };
  const home = resolveMerges(merged), byId = new Map(profiles.map((p) => [p.id, p])), out: P[] = [];
  let folded = 0;
  for (const p of profiles) {
    if (!merged.has(p.id)) { out.push(p); continue; }
    folded++;
    const to = home(p.id), t = byId.get(to);
    if (!t) { const moved = { ...p, id: to, keys: [...new Set([p.listing, ...p.keys])] }; byId.set(to, moved); out.push(moved); continue; }
    const into = t as P;
    into.record = mergeFields(into.record, [{ name: p.record.name, fields: p.record }]).fields;
    into.community = mergeCommunity(into.community, [{ name: p.record.name, community: p.community }], into.record.name) ?? into.community;
    into.keys = [...new Set([...into.keys, p.listing, ...p.keys])];
    into.relations = unique([...into.relations, ...p.relations.filter((r) => home(r.target) !== to)], (r) => JSON.stringify(r));
  }
  for (const p of out) p.relations = unique(p.relations.map((r) => ({ ...r, target: home(r.target) })).filter((r) => r.target !== p.id), (r) => JSON.stringify(r));
  const next = people.map((q) => {
    const at = new Map<string, Q["at"][number]>();
    for (const a of q.at.map((a) => ({ ...a, profile: home(a.profile) }))) {
      const was = at.get(a.profile);
      at.set(a.profile, was ? { ...was, role: was.role || a.role, board: was.board || a.board, photo: was.photo || a.photo, duties: was.duties || a.duties, url: was.url || a.url,
        found: unique([...was.found, ...a.found], (f) => [f.source, f.url ?? "", f.role ?? ""].join("|")) } : a);
    }
    return { ...q, at: [...at.values()] };
  });
  // One name at one profile is one person there, even when two IDs came from two merged rows: the first keeps it, with both places.
  const first = new Map<string, Q["at"][number]>();
  for (const q of next) q.at = q.at.filter((a) => {
    const k = a.profile + "|" + a.key, was = first.get(k);
    if (!was) { first.set(k, a); return true; }
    Object.assign(was, { role: was.role || a.role, board: was.board || a.board, photo: was.photo || a.photo, duties: was.duties || a.duties, url: was.url || a.url,
      found: unique([...was.found, ...a.found], (f) => [f.source, f.url ?? "", f.role ?? ""].join("|")) });
    return false;
  });
  return { profiles: out, people: next.filter((q) => q.at.length), folded };
}

// Words a denomination or a kind of place shares with many others: alone they never make two names one.
const COMMON = new Set(("FIRST SECOND THIRD BAPTIST SOUTHERN MISSIONARY CHRISTIAN CHRIST METHODIST UNITED UMC LUTHERAN EVANGELICAL ELCA LCMS PRESBYTERIAN PCA REFORMED APOSTOLIC " +
  "PENTECOSTAL CATHOLIC EPISCOPAL ORTHODOX ADVENTIST SDA SEVENTH DAY GOD JESUS LORD HOLY SPIRIT BIBLE GOSPEL FULL CENTER CENTRE CHAPEL TEMPLE TABERNACLE INTERNATIONAL IGLESIA " +
  "IGLESIAS CRISTIANA CRISTIANO DE DEL LA EL LOS LAS EN Y NAZARENE NAZARENO CONGREGATIONAL UCC AME AFRICAN FRIENDS MENNONITE BRETHREN FAMILY WORSHIP OUTREACH NEW LIFE HOUSE PRAYER " +
  "FREE WORD FAITH GRACE HOPE CALVARY VICTORY TRINITY KINGDOM HARVEST ZION BETHEL STUDENTS YOUTH ENGLISH SPANISH KOREAN FOURSQUARE VINEYARD COGIC ALLIANCE EFC EFCA ABC SBC " +
  "ASSEMBLIES WESLEYAN MORAVIAN UNITARIAN UNIVERSALIST HISPANIC CHINESE VIETNAMESE ETHIOPIAN BAUTISTA ADVENTISTA METODISTA LUTERANA PRESBITERIANA PENTECOSTAL").split(" "));
// Words of a place: a name that shares only these with another is not the same name.
const PLACE = new Set("DENVER METRO NORTH SOUTH EAST WEST NORTHERN CENTRAL GREATER COLORADO SPRINGS FRONT RANGE ROCKY MOUNTAIN MOUNTAINS VALLEY COUNTY CITY".split(" "));
const SHORT: Record<string, string> = { CHR: "CHURCH", MTHDST: "METHODIST", BAPT: "BAPTIST", CVNNT: "COVENANT", GEN: "GENERAL", CNVNTN: "CONVENTION", ADV: "ADVENTIST", EVANGEL: "EVANGELICAL",
  CONGRGATIONAL: "CONGREGATIONAL", FT: "FORT", MT: "MOUNT", ST: "SAINT", STS: "SAINT", SAINTS: "SAINT", CTR: "CENTER", CMNTY: "COMMUNITY", FELLOWSHP: "FELLOWSHIP", INTL: "INTERNATIONAL", "1ST": "FIRST" };
const words = (name: string) => nameKey(name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/-/g, " ")).split(" ").filter(Boolean).map((w) => SHORT[w] ?? w);
const near = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) || (Math.min(a.length, b.length) >= 5 && Math.abs(a.length - b.length) <= 1 && edits(a, b) <= 1);
function edits(a: string, b: string) { const d = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { let prev = d[0]!; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]!; d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return d[b.length]!; }
/** The words that set a name apart from other churches in its town: not the denomination's, not the town's, not "church". */
export const distinctWords = (name: string, town = "") => { const t = new Set(words(town)); return [...new Set(words(name).filter((w) => w.length > 1 && !t.has(w) && !COMMON.has(w) && !/^(?:THE|OF|AND|IN|AT|A|INC|CHURCH|CHURCHES|CH|PARISH|CONGREGATION|COMMUNITY|FELLOWSHIP|MINISTRY|MINISTRIES|ASSEMBLY|CO|COLORADO|LLC|ORG|USA|CHAPTER|SOCIETY|OF)$/.test(w)))]; };
const covers = (small: string[], big: string[]) => small.every((w) => big.some((v) => near(w, v)));
/** Two names of one place: the words that set them apart are the same words (allowing a slip of spelling), or, with none, their
 *  denomination's words are. With `strong` (another sign, such as one website), one name may add words the other lacks. */
export function sameNames(a: string, b: string, town = "", strong = false): boolean {
  const pick = (x: string[], y: string[]) => x.length && y.length ? (covers(x, y) && covers(y, x) ? "same" : covers(x.length <= y.length ? x : y, x.length <= y.length ? y : x) ? "within" : "") : "";
  const x = distinctWords(a, town), y = distinctWords(b, town);
  if (x.length && y.length) {
    if ([x, y].some((s) => s.every((w) => PLACE.has(w)))) return false;
    const k = pick(x, y); return k === "same" || (k === "within" && strong);
  }
  if (x.length || y.length) return false;
  const k = pick(words(a).filter((w) => COMMON.has(w)), words(b).filter((w) => COMMON.has(w)));
  return k === "same" || (k === "within" && strong);
}
/** The denomination's words in two names agree. */
export const sameKind = (a: string, b: string) => { const p = words(a).filter((w) => COMMON.has(w) && !PLACE.has(w)), q = words(b).filter((w) => COMMON.has(w) && !PLACE.has(w)); return covers(p, q) && covers(q, p); };
