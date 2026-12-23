// DIRECTORY PROFILES: what MyOrgWallet keeps about an organization beyond the registers' rows. One directory, with no stages: an
// organization is Listed or Closed. A profile is made the first time a steward opens a listing, or by a list that was loaded, and every
// listing with the same EIN shares it. Reached only through the workspace's private binding. `published` and `publishedPage` are the
// parts another system may read, and are what the public /mcp answers with.
import { entryOf } from "./directory";
import { entryKey, type DirectoryEntry } from "./records";
import { nameKey } from "./store";
import type { Directory } from "./shards";
import { relationsOf } from "./community";
import { keepPeople, peopleIn, personIds, shared } from "./people";
import { acceptResearch, researchSeed } from "./profile/accept-research";
import { contactFields, profileFields, Refusal, requireThat, researchIdentity, standings, stillMatches, type ProfileFields, type ProfileRow, type ProfileStanding } from "./profile/fields";
import type { ProfileDiscussion, ProfileQuery, ProfileSummary, PublishedProfile, Steward } from "./profile/directory";
import { validImage, type LeadImage } from "./profile/lead-image";
import type { DiscussionEntry } from "./profile/lead-discussion";
import { mergeChecks, validChecks, type Checks } from "./profile/organization-alerts";
import { mergeFinances, validFinances, type Finances } from "./profile/organization-finances";
import { otherIds, type OtherId } from "./profile/organization-ids";
import { researchHistory, type HistoryEntry, type Seed } from "./profile/organization-research";
import { validWork } from "./profile/organization-work";
import { isPersonKey, personKey } from "./profile/person-record";
import { REGISTER_NUMBER } from "./profile/registers";
import { researchKeys } from "./profile/research-keys";
import { workPhases } from "./work-concepts";

type Row = { merged_into?: string | null; id: string; listing: string; name: string; state: string; phase: string | null; collection: string | null; standing: ProfileStanding; record: string; research: string; updated_at: string; ids?: string | null };
/** The seven phases of the shared organizations ontology (Skills, domains/organizations, orgn:WorkPhase). */
export const PHASES = workPhases.map((p) => p.id);
const ID = /^[A-Za-z0-9/_-]{1,80}$/;
const idOf = (v: unknown): string => { requireThat(typeof v === "string" && ID.test(v), "Choose an organization in the directory."); return v; };
const rowOf = (r: Row): ProfileRow => ({ ...(JSON.parse(r.record) as ProfileFields), id: r.id, listing: r.listing, status: r.standing, updatedAt: r.updated_at, collection: r.collection,
  otherIds: r.ids ? JSON.parse(r.ids) as OtherId[] : [], research: JSON.parse(r.research) as HistoryEntry[] });
const SELECT = "SELECT p.*, f.data AS ids FROM directory_profiles p LEFT JOIN directory_facts f ON f.profile = p.id AND f.kind = 'ids'";
const phaseOf = (topics: string[]) => topics.find((t) => PHASES.includes(t)) ?? null;

async function known(db: D1Database, id: unknown): Promise<string> {
  const row = await db.prepare("SELECT id FROM directory_profiles WHERE id = ?").bind(idOf(id)).first<{ id: string }>();
  requireThat(row, "This organization has no profile in the directory yet.", 404);
  return row.id;
}
export async function readProfile(db: D1Database, id: unknown): Promise<ProfileRow | null> {
  const row = await db.prepare(SELECT + " WHERE p.id = ?").bind(idOf(id)).first<Row>();
  if (!row) return null;
  const [into, { results: merged }] = await Promise.all([
    row.merged_into ? db.prepare("SELECT id, name FROM directory_profiles WHERE id = ?").bind(row.merged_into).first<{ id: string; name: string }>() : null,
    db.prepare("SELECT id, name FROM directory_profiles WHERE merged_into = ? ORDER BY name_key LIMIT 50").bind(row.id).all<{ id: string; name: string }>(),
  ]);
  return { ...rowOf(row), mergedInto: into ?? (row.merged_into ? { id: row.merged_into, name: "" } : null), merged };
}

const insert = (db: D1Database, id: string, listing: string, fields: ProfileFields, collection: string | null, by: string, at: string) =>
  db.prepare("INSERT OR IGNORE INTO directory_profiles (id, listing, name, name_key, state, ein, phase, collection, record, created_at, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10, ?11)")
    .bind(id, listing, fields.name, nameKey(fields.name) || fields.name, fields.state ?? "", fields.ein.replace("-", "") || null, phaseOf(fields.topics), collection, JSON.stringify(fields), at, by);

/** The profile a listing's details begin with: only what its register says. */
function fieldsOf(e: DirectoryEntry): ProfileFields {
  const business = /^(RA\d{6}):(.+)$/.exec(e.ref ?? ""), registration = business && REGISTER_NUMBER.test(business[2]!) ? { authority: business[1]!, number: business[2]! } : null;
  // A register prints "BOULDER, CO 80301" after the street. Only the city and the state are taken.
  const printed = /(?:^|,\s*)([A-Za-z][A-Za-z .'-]{1,60}),\s*([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/.exec(e.address ?? "");
  const city = e.place?.city ?? printed?.[1] ?? "", state = (!e.place?.country || e.place.country === "US" ? e.place?.region : "") || printed?.[2] || (e.record?.state ?? "");
  const evidence = ["name", ...(city ? ["city"] : []), ...(state ? ["state"] : []), ...(e.website ? ["website"] : []), ...(e.ein ? ["ein"] : []), ...(registration ? ["registration"] : [])]
    .map((field) => ({ field, source: (field === "website" ? e.websiteSource : field === "ein" ? e.einSource : null) ?? e.source }));
  const raw = { name: e.name.slice(0, 200), city: /\d/.test(city) ? "" : city, state: /^[A-Z]{2}$/.test(state) ? state : "", website: e.website ?? "", ein: e.ein ?? "", registration, source: e.source.slice(0, 120), evidence };
  // An odd value in a register leaves that detail out rather than keeping the organization from opening.
  try { return profileFields(raw); } catch { return profileFields({ ...raw, city: "", website: "", ein: /^(?!00)\d{2}-?\d{7}$/.test(e.ein ?? "") ? e.ein : "", evidence: [] }); }
}
async function digest(text: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}
/** Opens a listing of the directory, making its profile the first time. */
export async function openListing(db: Directory, key: unknown, by: Steward): Promise<ProfileRow> {
  requireThat(typeof key === "string" && key.length > 2 && key.length <= 200, "Choose an organization in the directory.");
  const entry = await entryOf(db, key);
  requireThat(entry, "This organization is no longer in the directory.", 404);
  const ein = (entry.ein ?? "").replace(/\D/g, ""), own = entryKey(entry) ?? key;
  const listing = /^(?!00)\d{9}$/.test(ein) ? "ein:" + ein : own, id = listing.startsWith("ein:") ? "ein-" + listing.slice(4) : "d-" + await digest(listing);
  // A list that was loaded may have found this listing to be one of several of the same organization.
  const same = await db.prepare("SELECT profile FROM directory_listings WHERE listing IN (?, ?, ?) LIMIT 1").bind(key, own, listing).first<{ profile: string }>();
  const held = (same && await readProfile(db, same.profile)) ?? await readProfile(db, id) ?? (listing === own ? null : await readProfile(db, "d-" + await digest(own)));
  if (held) return held;
  await insert(db, id, listing, fieldsOf(entry), null, by.id, new Date().toISOString()).run();
  return (await readProfile(db, id))!;
}

/** Saves an edit. `version` is the one the steward was looking at, so nobody's later edit is lost. */
export async function recordProfile(db: D1Database, args: Record<string, unknown>, by: Steward): Promise<{ saved: ProfileRow }> {
  const before = await readProfile(db, args.candidate);
  requireThat(before, "This organization has no profile in the directory yet.", 404);
  requireThat(args.version === before.updatedAt, "Somebody changed this organization since you opened it. Open it again.", 409);
  requireThat(before.status !== "Merged", "This organization was merged into another. Make changes there.");
  const { id, listing: _l, status: _s, updatedAt: _u, collection: _c, otherIds: _o, mergedInto: _m, merged: _d, research, ...fields } = before;
  const peopleOnly = Object.keys(args).every((k) => ["candidate", "version", "contact", "contacts"].includes(k));
  const next = peopleOnly ? { ...fields, ...contactFields(args, fields) } : profileFields(args, fields);
  const changed = researchIdentity(fields) !== researchIdentity(next) || JSON.stringify(researchKeys(before)) !== JSON.stringify(researchKeys({ ...before, ...next }));
  const reports = changed ? research.map((r) => stillMatches(fields, next, r) ? r : { ...r, identityChanged: true }) : research;
  await replace(db, before, next, reports, by);
  if ("contacts" in args || "contact" in args) await keepPeople(db, id, { contacts: next.contacts });
  return { saved: (await readProfile(db, id))! };
}
/** A time later than the last one, so two saves in one millisecond are two versions. */
const later = (than: string) => new Date(Math.max(Date.now(), Date.parse(than) + 1)).toISOString();
async function replace(db: D1Database, before: ProfileRow, next: ProfileFields, research: HistoryEntry[], by: Steward, standing: ProfileStanding = before.status) {
  const row = await db.prepare(`UPDATE directory_profiles SET name = ?, name_key = ?, state = ?, ein = ?, phase = ?, standing = ?, record = ?, research = ?, updated_at = ?, updated_by = ? WHERE id = ? AND updated_at = ? RETURNING id`)
    .bind(next.name, nameKey(next.name) || next.name, next.state ?? "", next.ein.replace("-", "") || null, phaseOf(next.topics), standing, JSON.stringify(next), JSON.stringify(research), later(before.updatedAt), by.id, before.id, before.updatedAt).first();
  requireThat(row, "Somebody changed this organization at the same moment. Open it again.", 409);
}
export async function markProfile(db: D1Database, args: { candidate?: unknown; status?: unknown; version?: unknown }, by: Steward): Promise<{ marked: ProfileStanding }> {
  const before = await readProfile(db, args.candidate), status = args.status as ProfileStanding;
  requireThat(before, "This organization has no profile in the directory yet.", 404);
  requireThat((standings as readonly string[]).includes(status), "Choose Listed or Closed.");
  requireThat(before.status !== "Merged", "This organization was merged into another. Open that one.");
  requireThat(args.version === before.updatedAt, "Somebody changed this organization since you opened it. Open it again.", 409);
  const { id: _i, listing: _l, status: _s, updatedAt: _u, collection: _c, otherIds: _o, mergedInto: _m, merged: _d, research, ...fields } = before;
  await replace(db, before, fields, research, by, status);
  return { marked: status };
}

export async function profileResearchSeed(db: D1Database, args: Record<string, unknown>): Promise<Seed> {
  const row = await readProfile(db, args.candidate);
  requireThat(row, "This organization has no profile in the directory yet.", 404);
  return researchSeed(row, args);
}
/** Keeps a finished report. The record may have gained a contact while it ran, so it is read again here. */
export async function keepResearch(db: D1Database, args: Record<string, unknown>, result: unknown, by: Steward): Promise<{ research: HistoryEntry[] }> {
  for (let again = 2; ; again--) {
    const row = await readProfile(db, args.candidate);
    requireThat(row, "This organization has no profile in the directory yet.", 404);
    const dossier = acceptResearch(researchSeed(row, args), result), { id: _i, listing: _l, status: _s, updatedAt: _u, collection: _c, otherIds: _o, mergedInto: _m, merged: _d, research, ...fields } = row;
    const next = researchHistory(research, { ...dossier, id: crypto.randomUUID(), at: new Date().toISOString(), by: by.label });
    try { await replace(db, row, fields, next, by); } catch (e) { if (again && e instanceof Refusal && e.status === 409) continue; throw e; }
    await keepPeople(db, row.id, { found: peopleIn(dossier) });
    return { research: next };
  }
}

// ── The discussion ──
const TURNS = 200, SIZE = 120_000, KINDS = ["you", "agent", "saved", "skipped"];
const KEYS = new Set(["who", "words", "sources", "offers", "runRef", "skip", "revisit", "confirm", "undo", "read", "work", "facts", "match", "sites", "finance", "checks", "ids"]);
/** The person the discussion is about, or empty for the organization itself. */
function about(person: unknown): string {
  if (person === undefined || person === "") return "";
  requireThat(isPersonKey(person), "Choose a person on this record.");
  return person;
}
function checked(entries: unknown): DiscussionEntry[] {
  const refuse = (): never => { throw new Refusal("This part of the discussion cannot be kept.", 422); };
  if (!Array.isArray(entries) || !entries.length || entries.length > 12) return refuse();
  for (const e of entries as DiscussionEntry[]) {
    if (!e || typeof e !== "object" || Object.keys(e).some((k) => !KEYS.has(k)) || !KINDS.includes(e.who) || typeof e.words !== "string" || e.words.length > 40_000) refuse();
    if (e.skip && (!Array.isArray(e.skip) || e.skip.length > 120 || e.skip.some((s) => typeof s !== "string" || s.length > 80))) refuse();
    if (e.sources && (!Array.isArray(e.sources) || e.sources.length > 60 || e.sources.some((s) => typeof s?.label !== "string" || !/^https:\/\//.test(s.url)))) refuse();
    if (e.read && (typeof e.read.host !== "string" || !/^[a-z0-9.-]{3,120}$/.test(e.read.host) || typeof e.read.ok !== "boolean")) refuse();
    if (e.read?.photos && (!Array.isArray(e.read.photos) || e.read.photos.length > 120 || e.read.photos.some((p) => typeof p?.name !== "string" || p.name.length > 120 || ![p.url, p.page].every((u) => /^https:\/\/[^\s<>"]{4,1200}$/.test(String(u))) || ![1, 2].includes(p.people)))) refuse();
    if (e.facts && (!Array.isArray(e.facts) || e.facts.length > 12 || e.facts.some((f) => typeof f?.text !== "string" || !f.text || f.text.length > 500 || typeof f.label !== "string" || !/^https:\/\//.test(f.url)))) refuse();
    if (e.match && (typeof e.match.at !== "string" || typeof e.match.key !== "string" || !Array.isArray(e.match.matches) || e.match.matches.length > 8 || JSON.stringify(e.match).length > 40_000)) refuse();
    if (e.sites && (!Array.isArray(e.sites) || e.sites.length > 8 || e.sites.some((s) => !/^[a-z0-9.-]{3,253}$/.test(String(s?.host)) || !["live", "closed", "unread"].includes(s.state) || typeof s.at !== "string" ||
      (s.to !== undefined && !/^[a-z0-9.-]{3,253}$/.test(String(s.to))) || (s.url !== undefined && !/^https:\/\/[^\s]{3,300}$/.test(String(s.url))) || JSON.stringify(s).length > 900))) refuse();
    if (e.finance && !validFinances(e.finance)) refuse();
    if (e.checks && !validChecks(e.checks)) refuse();
    if (e.ids && !otherIds(e.ids)) refuse();
    if (e.work && !validWork(e.work)) refuse();
    if (e.offers && (!Array.isArray(e.offers) || e.offers.length > 120)) refuse();
  }
  if (JSON.stringify(entries).length > SIZE) refuse();
  return entries as DiscussionEntry[];
}
/** The newest turns, oldest first, with its current finances and checks. */
export async function readDiscussion(db: D1Database, by: Steward, id: unknown, person?: unknown): Promise<ProfileDiscussion> {
  const profile = await known(db, id), who = about(person);
  const { results } = await db.prepare("SELECT actor, label, at, entries FROM directory_discussions WHERE profile = ? AND person = ? ORDER BY id DESC LIMIT ?").bind(profile, who, TURNS).all<{ actor: string; label: string; at: string; entries: string }>();
  const turns = results.reverse().map((r) => ({ at: r.at, by: r.label, mine: r.actor === by.id, entries: JSON.parse(r.entries) as DiscussionEntry[] }));
  return who ? { turns } : { turns, ...await facts(db, profile) };
}
async function facts(db: D1Database, profile: string): Promise<{ finances?: Finances; checks?: Checks }> {
  const { results } = await db.prepare("SELECT kind, data FROM directory_facts WHERE profile = ? AND kind != 'ids'").bind(profile).all<{ kind: string; data: string }>();
  return Object.fromEntries(results.map((r) => [r.kind, JSON.parse(r.data)]));
}
/** Adds one exchange. The same request sent twice is kept once. */
export async function keepDiscussion(db: D1Database, by: Steward, id: unknown, requestId: unknown, entries: unknown, person?: unknown): Promise<{ kept: true }> {
  requireThat(typeof requestId === "string" && /^[a-zA-Z0-9_-]{1,96}$/.test(requestId), "A valid message ID is required.");
  const list = checked(entries), last = <T>(pick: (e: DiscussionEntry) => T | undefined) => list.flatMap((e) => pick(e) ?? []).at(-1) as T | undefined;
  const finance = last((e) => e.finance), checks = last((e) => e.checks), ids = list.flatMap((e) => e.ids ? [e.ids] : []).at(-1);
  const clean = list.map(({ finance: _f, checks: _c, ids: _i, ...e }) => e), profile = await known(db, id), at = new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO directory_discussions (profile, person, actor, label, request_id, at, entries) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(profile, about(person), by.id, by.label, requestId, at, JSON.stringify(clean)).run();
  const held = finance || checks ? await facts(db, profile) : {};
  const keep = (kind: string, when: string, data: unknown) => db.prepare("INSERT OR REPLACE INTO directory_facts (profile, kind, at, data) VALUES (?, ?, ?, ?)").bind(profile, kind, when, JSON.stringify(data)).run();
  if (finance) { const f = mergeFinances(held.finances, finance); await keep("finances", f.at, f); }
  if (checks) { const c = mergeChecks(held.checks, checks); await keep("checks", c.at, c); }
  if (ids) await keep("ids", at, otherIds(ids));
  return { kept: true };
}

// ── Pictures ──
const subject = (v: unknown): string => { requireThat(v === "site" || isPersonKey(v), "Choose the website or a person on this record."); return v as string; };
export async function readImage(db: D1Database, id: unknown, what: unknown): Promise<{ image: LeadImage | null }> {
  return { image: await db.prepare("SELECT type, data, source, at, people FROM directory_images WHERE profile = ? AND about = ?").bind(await known(db, id), subject(what)).first<LeadImage>() };
}
/** Keeps one picture in place of the last. `null` takes it away. */
export async function keepImage(db: D1Database, by: Steward, id: unknown, what: unknown, image: unknown): Promise<{ kept: boolean }> {
  const profile = await known(db, id), on = subject(what);
  if (image === null) { await db.prepare("DELETE FROM directory_images WHERE profile = ? AND about = ?").bind(profile, on).run(); return { kept: false }; }
  const source = (image as LeadImage | undefined)?.source ?? "";
  requireThat(validImage(image) && typeof source === "string" && (!source || /^https:\/\/[^\s<>"]{4,800}$/.test(source)), "Use a JPEG, PNG or WebP picture under 300 KB.", 422);
  const { people } = image as Partial<LeadImage>;
  requireThat(people == null || (Number.isInteger(people) && people >= 0 && people <= 200), "This picture cannot be kept.", 422);
  await db.prepare("INSERT OR REPLACE INTO directory_images (profile, about, type, data, source, actor, at, people) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(profile, on, image.type, image.data, source, by.id, new Date().toISOString(), people ?? null).run();
  return { kept: true };
}
/** The photos of up to 12 people. Someone without one is simply not in the answer. */
export async function readPhotos(db: D1Database, refs: unknown) {
  const asked = Array.isArray(refs) ? refs as { lead?: unknown; person?: unknown }[] : [];
  requireThat(asked.length && asked.length <= 12 && asked.every((r) => typeof r?.lead === "string" && ID.test(r.lead) && isPersonKey(r.person)), "Choose people on your records.");
  const { results } = await db.prepare("SELECT i.profile AS lead, i.about AS person, i.type, i.data, i.people FROM json_each(?) r JOIN directory_images i ON i.profile = r.value ->> 'lead' AND i.about = r.value ->> 'person'")
    .bind(JSON.stringify(asked.map(({ lead, person }) => ({ lead, person })))).all<{ lead: string; person: string; type: LeadImage["type"]; data: string; people: number | null }>();
  return { photos: results };
}
export async function photographed(db: D1Database, id: unknown): Promise<{ held: string[] }> {
  const { results } = await db.prepare("SELECT about FROM directory_images WHERE profile = ? AND about != 'site'").bind(await known(db, id)).all<{ about: string }>();
  return { held: results.map((r) => r.about) };
}
export { personIds };

// ── Lists ──
const text = (v: unknown, max: number) => { requireThat(v === undefined || (typeof v === "string" && v.length <= max), "Check the search."); return v as string | undefined ?? ""; };
async function listed(db: D1Database, q: ProfileQuery, size: number) {
  const where: string[] = [], values: unknown[] = [], and = (sql: string, ...v: unknown[]) => { where.push(sql); values.push(...v); };
  const name = nameKey(text(q.name, 200)), state = text(q.state, 2), phase = text(q.phase, 30), topic = text(q.topic, 40).toLowerCase(), collection = text(q.collection, 80), standing = text(q.standing, 10), since = text(q.since, 35), relation = text(q.relation, 100), tradition = text(q.tradition, 100), city = text(q.city, 80), language = text(q.language, 40), people = text(q.people, 3), cursor = text(q.cursor, 400);
  requireThat(!phase || PHASES.includes(phase), "Choose one of the seven phases.");
  requireThat(!state || /^[A-Z]{2}$/.test(state), "Enter the state as two letters, such as CO.");
  requireThat(!since || Number.isFinite(Date.parse(since)), "Enter the date as 2026-12-17.");
  if (name) and("instr(p.name_key, ?) > 0", name);
  if (state) and("p.state = ?", state);
  if (phase) and("p.phase = ?", phase);
  if (topic) and("EXISTS (SELECT 1 FROM json_each(p.record, '$.topics') t WHERE t.value = ?)", topic);
  if (collection) and("p.collection = ?", collection);
  // A merged duplicate is listed only when asked for, or to a copy reading what changed, so it learns where it went.
  if (standing) and("p.standing = ?", standing);
  else if (!since) and("p.standing != 'Merged'");
  if (relation) and("p.id IN (SELECT profile FROM directory_relations WHERE target = ?)", relation);
  if (tradition) and("p.id IN (SELECT profile FROM directory_relations WHERE target = ? AND kind = 'tradition')", tradition);
  if (city) and("json_extract(p.record, '$.city') = ? COLLATE NOCASE", city);
  if (language) and("EXISTS (SELECT 1 FROM directory_community c, json_each(c.data, '$.languages') l WHERE c.profile = p.id AND l.value = ?)", language);
  if (people) and("EXISTS (SELECT 1 FROM directory_affiliations a WHERE a.profile = p.id)");
  if (since) and("p.updated_at > ?", new Date(since).toISOString());
  // In order of change when asked for what changed, so a copy can go on from the last one it read.
  const order = since ? "updated_at" : "name_key", count = await db.prepare(`SELECT count(*) AS n FROM directory_profiles p ${where.length ? "WHERE " + where.join(" AND ") : ""}`).bind(...values).first<{ n: number }>();
  if (cursor) {
    const last = (() => { try { return JSON.parse(cursor) as unknown; } catch { return null; } })(), [a, b] = Array.isArray(last) ? last : [];
    requireThat(typeof a === "string" && typeof b === "string", "That page is no longer there. Start the search again.");
    and(`(p.${order}, p.id) > (?, ?)`, a, b);
  }
  const { results } = await db.prepare(`SELECT p.*, NULL AS ids, (SELECT count(*) FROM directory_affiliations a WHERE a.profile = p.id) AS people FROM directory_profiles p ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY p.${order}, p.id LIMIT ?`)
    .bind(...values, size + 1).all<Row & { name_key: string; people: number }>();
  const page = results.slice(0, size), last = page.at(-1);
  return { total: count?.n ?? 0, rows: page, next: results.length > size && last ? JSON.stringify([last[order], last.id]) : null };
}
/** One page of profiles for stewards. */
export async function profilesPage(db: D1Database, q: ProfileQuery): Promise<{ profiles: ProfileSummary[]; total: number; next: string | null; collections: string[]; traditions: { id: string; name: string; n: number }[] }> {
  const [{ rows, total, next }, { results: traditions }, { results }] = await Promise.all([listed(db, q, 25), db.prepare("SELECT target AS id, min(name) AS name, count(*) AS n FROM directory_relations WHERE kind = 'tradition' GROUP BY target ORDER BY name COLLATE NOCASE").all<{ id: string; name: string; n: number }>(), db.prepare("SELECT DISTINCT collection FROM directory_profiles WHERE collection IS NOT NULL ORDER BY 1").all<{ collection: string }>()]);
  return { total, next, traditions, collections: results.map((r) => r.collection), profiles: rows.map((r) => {
    const p = rowOf(r);
    return { id: p.id, listing: p.listing, name: p.name, city: p.city, state: p.state, phase: r.phase, topics: p.topics, website: p.website, ein: p.ein || null, status: p.status, collection: p.collection, mission: p.mission, updatedAt: p.updatedAt, researchedAt: p.research[0]?.at ?? null, people: r.people };
  }) };
}

async function publish(db: D1Database, rows: Row[]): Promise<PublishedProfile[]> {
  const ids = rows.map((r) => r.id), [people, relations] = await Promise.all([shared(db, ids), relationsOf(db, ids)]);
  return rows.map((r) => { const p = rowOf(r); return {
    id: p.id, name: p.name, status: p.status, city: p.city, state: p.state, mission: p.mission || null, website: p.website, phase: r.phase, topics: p.topics.filter((t) => t !== r.phase),
    ein: p.ein || null, registration: p.registration, otherIds: p.otherIds.map(({ kind, number, state }) => ({ kind, number, state })), sites: p.sites.map(({ platform, url }) => ({ platform, url })),
    evidence: p.evidence.filter((e) => !["street", "postalCode"].includes(e.field)), people: people.get(r.id) ?? [], relations: relations.get(r.id) ?? [], updatedAt: p.updatedAt, ...(r.merged_into && { mergedInto: r.merged_into }) }; });
}
/** One profile by its directory ID or EIN. */
export async function published(db: D1Database, ref: string): Promise<PublishedProfile | null> {
  const ein = /^(?:ein[:-])?(\d{2})-?(\d{7})$/.exec(ref), id = ein ? "ein-" + ein[1] + ein[2] : ref;
  requireThat(ID.test(id), "Give a directory ID, such as ein-123456789, or an EIN.");
  const row = await db.prepare(SELECT + " WHERE p.id = ?1 OR p.ein = ?2 ORDER BY p.id = ?1 DESC LIMIT 1").bind(id, ein ? ein[1]! + ein[2]! : "").first<Row>();
  return row && (await publish(db, [row]))[0]!;
}
/**
 * The people on one listed profile, for a system the operator connected: each one's name, title, key and directory ID, and the
 * photo this directory holds of them, which is always the one the organization's own page shows beside their name, with that
 * page's address. No email, phone, LinkedIn or note. Null when the directory has no such profile or it is not listed.
 */
export async function publishedPeople(db: D1Database, ref: string) {
  const shown = await published(db, ref);
  if (!shown || shown.status !== "Listed") return null;
  const [row, ids, images] = await Promise.all([db.prepare("SELECT record FROM directory_profiles WHERE id = ?").bind(shown.id).first<{ record: string }>(), personIds(db, shown.id as ProfileRow["id"]),
    db.prepare("SELECT about, type, data, source, people FROM directory_images WHERE profile = ? AND about != 'site' LIMIT 60").bind(shown.id).all<{ about: string; type: LeadImage["type"]; data: string; source: string; people: number | null }>()]);
  const photos = new Map(images.results.map((i) => [i.about, i])), contacts = row ? (JSON.parse(row.record) as ProfileFields).contacts ?? [] : [];
  return { id: shown.id, updatedAt: shown.updatedAt, people: contacts.filter((c) => c.name?.trim()).slice(0, 60).map((c) => { const key = personKey(c), photo = photos.get(key);
    return { name: c.name, ...(c.role && { role: c.role }), key, ...(ids[key] && { id: ids[key] }),
      ...(photo && { photo: { type: photo.type, data: photo.data, ...(/^https:\/\//.test(photo.source) && { source: photo.source }), ...(photo.people != null && { people: photo.people }) } }) }; }) };
}
export async function publishedPage(db: D1Database, q: ProfileQuery): Promise<{ total: number; profiles: PublishedProfile[]; next: string | null }> {
  const { rows, total, next } = await listed(db, q, 50);
  const { results } = await db.prepare("SELECT profile, data FROM directory_facts WHERE kind = 'ids' AND profile IN (SELECT value FROM json_each(?))").bind(JSON.stringify(rows.map((r) => r.id))).all<{ profile: string; data: string }>();
  const ids = new Map(results.map((r) => [r.profile, r.data]));
  return { total, next, profiles: await publish(db, rows.map((r) => ({ ...r, ids: ids.get(r.id) ?? null }))) };
}

/** One row of a list to load (scripts/load.ts profiles). Its notes go with it. Nothing already kept is overwritten. */
export function listRow(raw: Record<string, unknown>, collection: string, at: string, own: (listing: string) => string = () => { throw Error("A listed organization needs an EIN."); }) {
  const fields = profileFields(raw), ein = fields.ein.replace("-", "");
  // Without an EIN the list itself is its only listing. Its name there tells it from the others.
  const listing = ein ? `ein:${ein}` : "list:" + nameKey(`${collection} ${fields.name}`).toLowerCase().replace(/ /g, "-").slice(0, 120);
  return [ein ? `ein-${ein}` : own(listing), listing, fields.name, nameKey(fields.name) || fields.name, fields.state ?? "", ein || null, phaseOf(fields.topics), collection, JSON.stringify(fields), at, at, "list"];
}
export const listColumns = "id, listing, name, name_key, state, ein, phase, collection, record, created_at, updated_at, updated_by";
