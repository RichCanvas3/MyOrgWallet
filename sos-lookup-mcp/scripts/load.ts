// Loads published files into the live D1 copy from this machine. The Worker keeps Colorado, Alaska, Iowa, the charity
// registries and the IRS files current by itself; this does the first, large load faster. Florida's quarterly file is on
// an SFTP server a Worker cannot reach, so it is always loaded here, after each release (early January, April, July and
// October).
//
//   npm run load -- florida [path/to/cordata.zip] [--from N] | alaska | iowa | outside [NY OR CT] | colorado | charities | charity-file KS|KY|LA|MA|MD|MS|ND|NH|OH|OR|WA|WV <path> [--check] | resort KS ... | irs [AL CA ...] [--again] | nonprofits [NY TX ...] | faith <places.csv> <pss.csv> | websites postcards <path> | revoked <data-download-revocation.txt> | filings | audits [general.csv] | profiles <rows.json> <list name> | counts
// Each load ends by counting what changed, for the admin directory's filters. `counts` does only that.
//
// Florida publishes its file, and this login, for public use:
// https://dos.fl.gov/sunbiz/other-services/data-downloads/quarterly-data
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import sevenZip from "7zip-bin";
import { getPlatformProxy, unstable_readConfig } from "wrangler";
import { colorado } from "../src/colorado";
import { bindingOf, open, type Databases } from "../src/shards";
import { IRS_FILES, irsCovers, irsFile, nonprofit, nonprofitColumns, nonprofitValues } from "../src/irs";
import { readRegistry, registries, storeCharities, type Charity } from "../src/states/charities";
import { countFacets } from "../src/facets";
import { csv, files, florida, text, zipStart } from "../src/states/files";
import { charityFiles } from "./charity-files";
import { stateLists, syncStateList } from "../src/states/nonprofits";
import { faithPlaces, revokedFile, websiteFile } from "./places";
import { audits, filings, filingsPast } from "./filings";
import { homeOf } from "../src/states/registers";
import { listColumns, listRow } from "../src/profiles";
import { factFields, profileFields, type ProfileFields } from "../src/profile/fields";
import type { Named } from "../src/profile/community";
import { matchKey, nameKey } from "../src/store";
import { website } from "../src/websites";
import { build, publishers, type Held } from "./churches";
import { liftShared, sitesOver } from "../src/sites";
import { contactsOf, OFFICE, readList, type Held as HeldPerson, type Place } from "../src/church-contacts";
import { keepPeople } from "../src/people";
import { distinctWords, doorOf, foldMerged, planMerge, sameKind, sameNames, sides, type Side } from "../src/merge";
import type { Entity } from "../src/types";

type Value = string | number | null | undefined;
// The databases are the ones the Worker is bound to.
const databases = unstable_readConfig({ config: new URL("../wrangler.toml", import.meta.url).pathname }).d1_databases.map(({ binding, database_name, database_id }) => ({ binding, database_name, database_id }));
const databaseNames = Object.fromEntries(databases.map((d) => [d.binding, d.database_name]));
const dir = mkdtempSync(join(tmpdir(), "load-"));
const q = (v: Value) => (v == null || v === "" ? "NULL" : typeof v === "number" ? String(v) : "'" + v.replace(/[\u0000-\u001f]/g, " ").replace(/'/g, "''") + "'");
/** The name of the database that has a state's business registrations. */
const registerOf = (state: string) => databaseNames[bindingOf(state)]!;
const wrangler = (args: string[], database = databaseNames.LISTS!) => execFileSync("npx", ["wrangler", "d1", "execute", database, "--remote", ...args], { encoding: "utf8", maxBuffer: 50_000_000, stdio: ["ignore", "pipe", "pipe"] });
function run(sql: string, database?: string) {
  const path = join(dir, "load.sql");
  writeFileSync(path, sql);
  for (let tries = 1; ; tries++) try { wrangler(["--yes", "--file", path], database); return; } catch (e) {
    if (tries === 4) throw Error("D1 refused the file: " + String((e as { stderr?: string }).stderr ?? e).slice(0, 600));
    execFileSync("sleep", [String(tries * 10)]);
  }
}
const ask = <T>(sql: string) => (JSON.parse(wrangler(["--json", "--command", sql])) as { results: T[] }[])[0]!.results;

/** Rows become multi-row inserts, in files small enough for D1 to import. */
function writer(table: string, columns: string, what: string, database?: string) {
  let rows: string[] = [], written = 0;
  const flush = () => {
    if (!rows.length) return;
    const statements: string[] = [];
    for (let i = 0; i < rows.length; i += 50) statements.push(`INSERT OR REPLACE INTO ${table} (${columns}) VALUES\n${rows.slice(i, i + 50).join(",\n")};`);
    run(statements.join("\n"), database);
    written += rows.length; rows = [];
    console.log(`${new Date().toISOString().slice(11, 19)} ${what}: ${written}`);
  };
  return { add(v: Value[]) { rows.push("(" + v.map(q).join(",") + ")"); if (rows.length >= 80_000) flush(); }, flush, get written() { return written + rows.length; } };
}
const entityColumns = "state, entity_id, name, name_key, status, type, jurisdiction, formed, address1, address2, city, region, postal, country, agent, source_updated, ein, people, home";
const entityValues = (e: Entity): Value[] => [e.state, e.entityId, e.name, nameKey(e.name) || e.name, e.status, e.type, e.jurisdiction, e.formed, e.address1, e.address2, e.city, e.region, e.postal, e.country, e.agent, e.sourceUpdated, e.ein, e.people?.length ? JSON.stringify(e.people) : null, homeOf(e)];
const state = (key: string, high: string, rows: number) => `INSERT OR REPLACE INTO sync_state (state, phase, high_water, rows_written, last_run) VALUES (${q(key)}, 'incremental', ${q(high)}, ${rows}, ${q(new Date().toISOString())});`;

async function register(code: string) {
  const file = files.find((f) => f.state === code)!, at = new Date().toISOString(), w = writer("entities", entityColumns, code, registerOf(code));
  const res = await fetch(file.url, { headers: { "user-agent": "Mozilla/5.0 (compatible; sos-lookup-mcp/2.0)" } });
  if (!res.ok) throw Error(code + " returned " + res.status);
  for await (const r of csv(text(res.body!, file.zip ? zipStart : undefined))) { const e = file.read(r, at); if (e) w.add(entityValues(e)); }
  if (w.written < file.least) throw Error(`${code}: only ${w.written} rows arrived`);
  w.flush();
  run(`DELETE FROM entities WHERE state = '${code}' AND source_updated < '${at}';`, registerOf(code));
  run(state(code, at, w.written));
}
/** A list of organizations with what is known of each (the fields of src/profile/fields.ts), as directory profiles. One already there is left as it is. */
async function profileList(path: string, name: string) {
  const at = new Date().toISOString(), rows = (JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>[]).map((r) => listRow(r, name, at, (listing) => "d-" + createHash("sha256").update(listing).digest("hex").slice(0, 24))), statements: string[] = [];
  for (let i = 0; i < rows.length; i += 15) statements.push(`INSERT OR IGNORE INTO directory_profiles (${listColumns}) VALUES\n${rows.slice(i, i + 15).map((r) => "(" + r.map((v) => v === "" ? "''" : q(v)).join(",") + ")").join(",\n")};`);
  const closed = (JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>[]).flatMap((r, i) => r.standing === "Closed" ? [rows[i]![0] as string] : []);
  if (closed.length) statements.push(`UPDATE directory_profiles SET standing = 'Closed' WHERE updated_by = 'list' AND updated_at = ${q(at)} AND id IN (${closed.map((i) => q(i)).join(",")});`);
  run(statements.join("\n"));
  console.log(`${rows.length} rows read; the list now has ${ask<{ n: number }>(`SELECT count(*) AS n FROM directory_profiles WHERE collection = ${q(name)}`)[0]!.n}`);
}
/** Reads every row, a page at a time. */
function all<T>(sql: string, size = 8000): T[] { const out: T[] = []; for (;;) { const page = ask<T>(`${sql} LIMIT ${size} OFFSET ${out.length}`); out.push(...page); if (page.length < size) return out; } }
/** The Colorado church directory, as exported from ap-demos (scripts/churches.ts says what is left out). Safe to run again: an organization
 *  already here keeps what it has and gains only what it lacks, and a person keeps their ID. */
const SOURCES = new Set([...Object.values(publishers), "Colorado church directory"]);
/** Who lives in each town of the United States: the Census Bureau's American Community Survey, five-year tables as published. Each town's row, and nothing smaller. */
async function census(from: string) {
  const years = "2020–2024", table = async (id: string) => { const m = new Map<string, number[]>(); let head: string[] = []; for await (const line of createInterface({ input: createReadStream(join(from, id + ".dat")) })) { const c = line.split("|"); if (!head.length) { head = c; continue; } if (c[0]!.startsWith("1600000US")) m.set(c[0]!, c.slice(1).filter((_, i) => i % 2 === 0).map(Number)); } return m; };
  const names = new Map<string, string>(); let at: number[] = [];
  for await (const line of createInterface({ input: createReadStream(join(from, "geos.txt")) })) { const c = line.split("|"); if (!at.length) { at = ["GEO_ID", "NAME", "STUSAB"].map((k) => c.indexOf(k)); continue; } if (c[at[0]!]!.startsWith("1600000US")) names.set(c[at[0]!]!, c[at[1]!]! + "|" + c[at[2]!]!); }
  const [origin, birth, tongue] = [await table("b03002"), await table("b05002"), await table("c16001")], rows = new Map<string, Value[]>();
  for (const [id, n] of origin) {
    const [full, state] = (names.get(id) ?? "|").split("|") as [string, string], name = full.replace(/,[^,]*$/, "").replace(/ (?:city and county|consolidated government|metropolitan government|unified government|metro government|urban county|city|town|village|borough|municipality|CDP)(?: \(balance\))?$/, ""), people = n[0]!, b = birth.get(id), l = tongue.get(id);
    if (!state || !(people > 0) || !b || !l) continue;
    const some = (v: [string, number][]) => v.filter(([, k]) => k > 0).sort((x, y) => y[1] - x[1]);
    const data = { years, people, groups: some([["White", n[2]!], ["Black or African American", n[3]!], ["American Indian or Alaska Native", n[4]!], ["Asian", n[5]!], ["Native Hawaiian or Pacific Islander", n[6]!], ["Some other race", n[7]!], ["Two or more races", n[8]!], ["Hispanic or Latino, of any race", n[11]!]]), bornAbroad: b[12]!, overFive: l[0]!,
      languages: some([["English only", l[1]!], ["Spanish", l[2]!], ["French, Haitian or Cajun", l[5]!], ["German or other West Germanic", l[8]!], ["Russian, Polish or other Slavic", l[11]!], ["Other Indo-European", l[14]!], ["Korean", l[17]!], ["Chinese", l[20]!], ["Vietnamese", l[23]!], ["Tagalog", l[26]!], ["Other Asian and Pacific Island", l[29]!], ["Arabic", l[32]!], ["Other languages", l[35]!]]) };
    if (data.groups.reduce((s, [, k]) => s + k, 0) !== people) throw Error(full + " does not add up");
    // SQLite's upper() leaves "ñ" alone, and half the lists drop it: both spellings are kept.
    for (const spelt of new Set([name, name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")])) { const key = spelt.replace(/[a-z]/g, (c) => c.toUpperCase()), k = state + "|" + key, old = rows.get(k); if (!old || JSON.parse(old[3] as string).people < people) rows.set(k, [state, key, name, JSON.stringify(data)]); }
  }
  if (rows.size < 25_000) throw Error("Only " + rows.size + " towns were read");
  const list = [...rows.values()]; for (let i = 0; i < list.length; i += 4000) { const part: string[] = []; for (let j = i; j < Math.min(i + 4000, list.length); j += 40) part.push(`INSERT OR REPLACE INTO census_places (state, key, name, data) VALUES\n${list.slice(j, Math.min(j + 40, i + 4000)).map((r) => "(" + r.map(q).join(",") + ")").join(",\n")};`); run(part.join("\n")); console.log(Math.min(i + 4000, list.length) + " of " + list.length + " towns"); }
}
async function churches(path: string, check: boolean) {
  const at = new Date().toISOString(), LIST = "Colorado churches";
  const held: Held = {
    nonprofits: all("SELECT ein, name, dba, street, city, zip FROM nonprofits WHERE state = 'CO' ORDER BY ein"),
    places: all("SELECT id, name, city, ein FROM faith_places WHERE state = 'CO' AND id NOT LIKE 'church:%' ORDER BY id"),
    websites: [...all<{ o: string; d: string }>("SELECT w.owner o, w.domain d FROM websites w JOIN faith_places f ON f.id = w.owner WHERE f.state = 'CO' AND f.id NOT LIKE 'church:%' ORDER BY w.owner, w.domain"), ...all<{ o: string; d: string }>("SELECT w.owner o, w.domain d FROM websites w JOIN nonprofits f ON w.owner = 'ein:' || f.ein WHERE f.state = 'CO' ORDER BY w.owner, w.domain")],
  };
  const built = build(JSON.parse(readFileSync(path, "utf8")), held, at), left = built.left;
  const here = new Map(all<{ id: string; record: string; by: string; at: string; collection: string }>("SELECT id, record, updated_by AS by, updated_at AS at, collection FROM directory_profiles WHERE state = 'CO' ORDER BY id").map((r) => [r.id, r])), sql: string[] = [], bad: string[] = [];
  const add = (table: string, columns: string, rows: Value[][], how = "INSERT OR REPLACE") => { for (let i = 0; i < rows.length; i += 20) sql.push(`${how} INTO ${table} (${columns}) VALUES\n${rows.slice(i, i + 20).map((r) => "(" + r.map((v) => v === "" ? "''" : q(v)).join(",") + ")").join(",\n")};`); };
  const fresh: Value[][] = []; let filled = 0;
  const valid = built.profiles.flatMap((p) => { try { return [{ ...p, record: profileFields(p.fields) }]; } catch (e) { try { return [{ ...p, record: profileFields({ ...p.fields, website: "", sites: [], street: "" }) }]; } catch { bad.push(p.fields.name + ": " + String(e).slice(0, 80)); return []; } } });
  // A duplicate a steward merged stays merged: its row goes into the profile it was merged into (src/merge.ts).
  const merges = new Map(all<{ id: string; target: string }>("SELECT id, merged_into AS target FROM directory_profiles WHERE standing = 'Merged' ORDER BY id").map((r) => [r.id, r.target]));
  const { profiles: clean, people: folded1, folded } = foldMerged(valid, built.people, merges);
  // Somebody named at several sites of one organization serves the whole of it, and is named there too (src/sites.ts).
  const { people, lifted } = liftShared(folded1, sitesOver(clean));
  // Somebody already here with contact details (from a steward or the church list) keeps their directory ID.
  const reached = new Map(all<{ k: string; person: string }>("SELECT a.profile || '|' || a.person_key AS k, a.person FROM directory_affiliations a JOIN directory_people p ON p.id = a.person WHERE p.details != '{}' ORDER BY k").map((r) => [r.k, r.person]));
  for (const q of people) { const hit = q.at.map((a) => reached.get(a.profile + "|" + a.key)).find(Boolean); if (hit) q.id = hit; }
  for (const p of clean) {
    const old = here.get(p.id);
    if (!old) { const f = p.record; fresh.push([p.id, p.listing, f.name, nameKey(f.name) || f.name, f.state ?? "", f.ein.replace("-", "") || null, null, LIST, JSON.stringify(f), at, at, "list"]); continue; }
    const was = JSON.parse(old.record) as ProfileFields, next = { ...was }, gained: string[] = [];
    // What an earlier load of these lists gave is put right. What anything else gave stays.
    const ours = (k: string) => k === "street" || k === "postalCode" ? true : was.evidence.some((e) => e.field === k && SOURCES.has(e.source)), mine = old.by === "list" && (old.collection === LIST || was.evidence.some((e) => SOURCES.has(e.source)));
    if (mine && old.collection === LIST && p.record.name !== was.name) { next.name = p.record.name; gained.push("name"); }
    const same = (x: unknown, y: unknown) => JSON.stringify(x ?? "") === JSON.stringify(y ?? "");
    for (const k of ["city", "website", "mission", "street", "postalCode", ...factFields] as const) if ((!was[k] && p.record[k]) || (mine && ours(k) && !same(was[k], p.record[k]))) { Object.assign(next, { [k]: p.record[k] }); if (!p.record[k] && k !== "city" && k !== "website" && k !== "mission") delete next[k as keyof typeof next]; gained.push(k); }
    if ((!was.sites.length || (mine && old.collection === LIST)) && JSON.stringify(was.sites) !== JSON.stringify(p.record.sites)) { next.sites = p.record.sites; gained.push("sites"); }
    if (!gained.length) continue;
    next.evidence = [...was.evidence.filter((e) => !gained.includes(e.field)), ...p.record.evidence.filter((e) => gained.includes(e.field))];
    sql.push(`UPDATE directory_profiles SET record = ${q(JSON.stringify(next))}, name = ${q(next.name)}, name_key = ${q(nameKey(next.name) || next.name)}, updated_at = ${q(at)}, updated_by = 'list' WHERE id = ${q(p.id)} AND updated_at = ${q(old.at)};`); filled++;
  }
  const ids = new Set(clean.map((p) => p.id)), at2 = (o: string) => ids.has(o) || !/^(?:ein|d)-/.test(o);
  add("directory_profiles", listColumns, fresh, "INSERT OR IGNORE");
  // One that this list made and no longer stands by (two churches once taken for one, say) goes, unless somebody has worked on it since.
  const stale = [...here.values()].filter((r) => r.collection === LIST && r.by === "list" && !ids.has(r.id)).map((r) => r.id), touched = new Set(all<{ id: string }>("SELECT profile AS id FROM directory_claims UNION SELECT profile FROM directory_affiliations WHERE confirmed = 1 UNION SELECT profile FROM directory_discussions WHERE profile IS NOT NULL ORDER BY id").map((r) => r.id)), gone = stale.filter((i) => !touched.has(i));
  for (let i = 0; i < gone.length; i += 100) { const l = gone.slice(i, i + 100).map(q).join(","); sql.push(`DELETE FROM directory_profiles WHERE id IN (${l}) AND updated_by = 'list';`, `DELETE FROM directory_listings WHERE profile IN (${l});`); }
  sql.push(`DELETE FROM directory_relations WHERE profile IN (SELECT profile FROM directory_community);`, `DELETE FROM directory_community WHERE at < ${q(at)};`, `DELETE FROM directory_listings WHERE profile IN (SELECT id FROM directory_profiles WHERE collection = ${q(LIST)});`,
    `DELETE FROM directory_affiliations WHERE confirmed = 0 AND updated_at < ${q(at)} AND source IN (${[...SOURCES].map((s) => q(s)).join(",")});`);
  add("directory_community", "profile, place, tradition, at, data", clean.map((p) => [p.id, p.community.point || p.community.meetings || p.record.city ? p.record.city ?? null : null, p.relations.find((r) => r.kind === "tradition")?.name ?? null, at, JSON.stringify(p.community)]));
  add("directory_relations", "profile, kind, target, name, source", clean.flatMap((p) => p.relations.filter((r) => at2(r.target)).map((r) => [p.id, r.kind, r.target, r.name, r.source ?? null])));
  add("directory_listings", "listing, profile", clean.flatMap((p) => [p.listing, ...p.keys].map((k) => [k, p.id])));
  const placed = clean.flatMap((p) => p.place ? [{ ...p.place, website: p.record.website }] : []);
  add("faith_places", "id, state, name, match_key, faith, place, city, ein, as_of, loaded", placed.map((p) => [p.id, "CO", p.name, matchKey(p.name) || p.name, p.faith, p.organization ? "religious-organization" : "place-of-worship", p.city || null, null, at.slice(0, 10), at]));
  sql.push(`DELETE FROM faith_places WHERE id LIKE 'church:%' AND loaded < ${q(at)};`);
  add("websites", "owner, domain, url, source", placed.flatMap((p) => { const w = website(p.id, p.website, "Colorado church directory"); return w ? [[w.owner, w.domain, w.url, w.source]] : []; }));
  const known = people.filter((p) => p.at.some((a) => ids.has(a.profile)));
  add("directory_people", "id, name, name_key, details, created_at, updated_at", known.map((p) => [p.id, p.name, nameKey(p.name), "{}", at, at]), "INSERT OR IGNORE");
  // What was added to someone since the last load (a photo, a page a search found them on) stays with them.
  const since = new Map(all<{ k: string; photo: string | null; found: string | null }>("SELECT profile || '|' || person AS k, photo, found FROM directory_affiliations WHERE confirmed = 0 AND (photo IS NOT NULL OR found IS NOT NULL) ORDER BY k").map((r) => [r.k, r]));
  const carried = (a: { profile: string; photo?: string; found: Named[] }, person: string) => {
    const old = since.get(a.profile + "|" + person), was = old?.found ? JSON.parse(old.found) as Named[] : [];
    const found = [...a.found, ...was.filter((f) => !a.found.some((g) => g.source === f.source && g.url === f.url))];
    return { photo: a.photo || old?.photo || null, found: found.length ? JSON.stringify(found) : null };
  };
  add("directory_affiliations", "profile, person, person_key, role, board, confirmed, source, url, updated_at, photo, duties, found", known.flatMap((p) => p.at.filter((a) => ids.has(a.profile)).map((a) => { const c = carried(a, p.id); return [a.profile, p.id, a.key, a.role || null, a.board ? 1 : 0, 0, a.source, a.url || null, at, c.photo, a.duties || null, c.found]; })), "INSERT OR IGNORE");
  const now = new Set(known.map((p) => p.id)), past = all<{ id: string }>(`SELECT DISTINCT person AS id FROM directory_affiliations WHERE confirmed = 0 AND source IN (${[...SOURCES].map((s) => q(s)).join(",")}) ORDER BY id`).map((r) => r.id).filter((i) => !now.has(i));
  for (let i = 0; i < past.length; i += 100) sql.push(`DELETE FROM directory_people WHERE id IN (${past.slice(i, i + 100).map((v) => q(v)).join(",")}) AND details = '{}' AND id NOT IN (SELECT person FROM directory_affiliations);`);
  const how = clean.reduce<Record<string, number>>((m, p) => ({ ...m, [p.how]: (m[p.how] ?? 0) + 1 }), {});
  console.log({ organizations: clean.length, alreadyProfiled: clean.length - fresh.length, changed: filled, removed: gone.length, kept: stale.length - gone.length, how, people: known.length, left, refused: bad, folded, lifted });
  if (check) return;
  // D1 takes a file at a time. The order above puts profiles before what points at them.
  for (let i = 0, part: string[] = [], size = 0; i <= sql.length; i++) { if (i === sql.length || size > 4_000_000) { if (part.length) run(part.join("\n")); part = []; size = 0; console.log(`${i} of ${sql.length} statements`); } if (i < sql.length) { part.push(sql[i]!); size += sql[i]!.length; } }
}
/** The pastors' emails, phones and LinkedIn profiles from the Front Range church list (src/church-contacts.ts says how each is placed). */
async function churchContacts(path: string, check: boolean) {
  const places = all<Place>(`SELECT p.id, p.name, json_extract(p.record, '$.city') AS city, json_extract(p.record, '$.website') AS website,
    (SELECT r.target FROM directory_relations r JOIN directory_profiles t ON t.id = r.target WHERE r.profile = p.id AND r.kind IN ('site-of', 'parent', 'chapter', 'subsidiary') AND t.standing = 'Listed' LIMIT 1) AS top
    FROM directory_profiles p WHERE p.state = 'CO' AND p.standing = 'Listed' ORDER BY p.id`);
  const held = all<HeldPerson>(`SELECT a.profile, a.person, a.person_key AS key, p.name, a.role, a.source, a.url, a.confirmed, json_extract(p.details, '$.email') AS email FROM directory_affiliations a JOIN directory_people p ON p.id = a.person
    JOIN directory_profiles o ON o.id = a.profile WHERE o.state = 'CO' AND o.standing = 'Listed' ORDER BY a.profile, a.person`);
  const rows = readList(readFileSync(path, "utf8")), { contacts, unplaced, nobody } = contactsOf(rows, places, held);
  const steward = contacts.filter((c) => c.held?.confirmed);
  console.log({ rows: rows.length, people: contacts.length, alreadyNamed: contacts.filter((c) => c.held).length, added: contacts.filter((c) => !c.held).length,
    emails: contacts.filter((c) => c.email).length, ownEmails: contacts.filter((c) => c.email && !c.mailbox).length, phones: contacts.filter((c) => c.phone).length, linkedin: contacts.filter((c) => c.linkedin).length, social: contacts.filter((c) => c.facebook || c.x || c.instagram).length,
    stewardConfirmed: steward.length, churchNotFound: unplaced.length, noPastorNamed: nobody, notFoundExamples: unplaced.slice(0, 8).map((r) => r.church + " · " + r.town) });
  if (check) return;
  const proxy = await connect();
  try {
    const byProfile = new Map<string, typeof contacts>();
    for (const c of contacts) if (!c.held?.confirmed) byProfile.set(c.profile, [...byProfile.get(c.profile) ?? [], c]);
    let done = 0;
    for (const [profile, list] of byProfile) {
      // Somebody already named keeps their title, source and page; only their details are added.
      // An office mailbox never replaces an address that is the person's own.
      await keepPeople(proxy.lists, profile, { found: list.map((c) => ({ name: c.name, email: OFFICE.test(c.email) || c.mailbox && c.held?.email ? "" : c.email, ...(OFFICE.test(c.email) && { office: c.email }), phone: c.phone, ...(c.linkedin && { linkedin: c.linkedin }),
        ...(c.facebook && { facebook: c.facebook }), ...(c.x && { x: c.x }), ...(c.instagram && { instagram: c.instagram }),
        role: c.held?.role ?? "Pastor", confirmed: false, source: c.held?.source ?? "Front Range church list", ...(c.held?.url && { url: c.held.url }), ...(c.held && { key: c.held.key }) })) });
      if (++done % 100 === 0) console.log(`${done} of ${byProfile.size} churches`);
    }
  } finally { await proxy.dispose(); }
}
/** Duplicates in one state's directory. First it writes the groups it would merge, with the one it would keep, to `plan` to be read; with
 *  --apply it merges the groups in that file, as edited. A group is only the same place: one name, or a like name at the same street door,
 *  never two tax IDs, never a school or institute with a church, never two different addresses. src/merge.ts says what each merge keeps. */
async function duplicates(state: string, plan: string, apply: boolean) {
  requireState(state);
  type P = { id: string; name: string; ein: string | null; collection: string | null; city: string | null; street: string | null; website: string | null; created_at: string; people: number; claimed: number };
  if (!apply) {
    const rows = all<P>(`SELECT p.id, p.name, p.ein, p.collection, json_extract(p.record, '$.city') AS city, json_extract(p.record, '$.street') AS street, json_extract(p.record, '$.website') AS website, p.created_at,
      (SELECT count(*) FROM directory_affiliations a WHERE a.profile = p.id) AS people, (SELECT count(*) FROM directory_claims c WHERE c.profile = p.id AND c.state = 'accepted') AS claimed
      FROM directory_profiles p WHERE p.state = ${q(state)} AND p.standing = 'Listed' ORDER BY p.id`);
    const dom = (u: string | null) => (u ?? "").toLowerCase().replace(/^https?:\/\/(?:www\.)?/, "").split("/")[0]!, town = (c: string | null) => nameKey((c ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    const siteCount = new Map<string, number>(); for (const r of rows) if (dom(r.website)) siteCount.set(dom(r.website), (siteCount.get(dom(r.website)) ?? 0) + 1);
    const apart = /\b(?:institute|school|academy|college|seminary|preschool|daycare|foundation|thrift|food bank|bsf|bible study|camp|cemetery)\b/i;
    const key = (n: string, t: string | null) => distinctWords(n, t ?? "").sort().join(" ");
    const byTown = new Map<string, P[]>(); for (const r of rows) if (town(r.city)) byTown.set(town(r.city), [...byTown.get(town(r.city)) ?? [], r]);
    const parent = new Map<string, string>(), find = (x: string): string => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x)!; return x; };
    const why = new Map<string, string>();
    for (const list of byTown.values()) {
      const names = new Map<string, number>(); for (const r of list) names.set(key(r.name, r.city), (names.get(key(r.name, r.city)) ?? 0) + 1);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!, b = list[j]!, ka = key(a.name, a.city), kb = key(b.name, b.city);
        if ((a.ein && b.ein && a.ein !== b.ein) || apart.test(a.name) !== apart.test(b.name)) continue;
        const da = doorOf(a.street), db = doorOf(b.street), sa = dom(a.website), sb = dom(b.website);
        const sameDoor = !!da && da === db, sameSite = !!sa && sa === sb && (siteCount.get(sa) ?? 0) <= 3, bare = (r: P) => !r.street && !r.website;
        if (da && db && da !== db) continue;
        // Two websites of their own: two organizations, even at one address.
        if (sa && sb && sa !== sb && (siteCount.get(sa) ?? 0) <= 3 && (siteCount.get(sb) ?? 0) <= 3) continue;
        const like = sameNames(a.name, b.name, a.city ?? "", sameSite), sameName = like && nameKey(a.name) === nameKey(b.name);
        // Known only by its name, it joins the one other of that name in town, and only for a name of two or more telling words.
        const reason = !like ? "" : sameDoor ? (sameName ? "same name, same street" : "like name, same street") : sameSite && (!da || !db) ? (sameName ? "same name, same website" : "like name, same website")
          : (bare(a) || bare(b)) && ka === kb && ka.split(" ").length >= 2 && names.get(ka) === 2 && sameKind(a.name, b.name) ? "same name, one known only by name" : "";
        if (!reason) continue;
        parent.set(find(b.id), find(a.id)); why.set(a.id + "|" + b.id, reason);
      }
    }
    const groups = new Map<string, P[]>(); const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of new Set([...parent.keys(), ...parent.values()])) groups.set(find(id), [...groups.get(find(id)) ?? [], byId.get(id)!]);
    const rank = (r: P) => [r.claimed ? 0 : 1, r.ein ? 0 : 1, r.id.startsWith("ein-") ? 0 : 1, r.collection === "Colorado churches" ? 1 : 0, -r.people, r.street ? 0 : 1, r.created_at];
    const cmp = (x: P, y: P) => { const a = rank(x), b = rank(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1; return 0; };
    const out: { keep: P; merge: P[]; why: string[] }[] = [], refused: string[] = [];
    for (const g of groups.values()) {
      const eins = new Set(g.map((r) => r.ein).filter(Boolean)), doors = new Set(g.map((r) => doorOf(r.street)).filter(Boolean));
      if (eins.size > 1 || doors.size > 1 || g.filter((r) => r.claimed).length > 1) { refused.push(g.map((r) => r.name + " (" + r.id + ")").join(" + ")); continue; }
      const [keep, ...merge] = g.sort(cmp);
      out.push({ keep: keep!, merge, why: [...new Set([...why.entries()].filter(([k]) => g.some((r) => k.startsWith(r.id + "|"))).map(([, v]) => v))] });
    }
    writeFileSync(plan, JSON.stringify({ state, groups: out.sort((a, b) => a.keep.name.localeCompare(b.keep.name)), refused }, null, 1));
    console.log({ groups: out.length, profiles: out.reduce((n, g) => n + g.merge.length, 0), leftForAStewardToDecide: refused.length, plan });
    return;
  }
  const read = JSON.parse(readFileSync(plan, "utf8")) as { state: string; groups: { keep: { id: string }; merge: { id: string }[] }[] };
  requireThat2(read.state === state, "That plan is for another state.");
  const ids = read.groups.flatMap((g) => [g.keep.id, ...g.merge.map((m) => m.id)]), chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  const pull = (sql: string) => chunks.flatMap((c) => all<Record<string, unknown>>(sql.replace("$IDS", c.map((v) => q(v)).join(","))));
  const found = sides(pull("SELECT id, listing, name, standing, updated_at, record FROM directory_profiles WHERE id IN ($IDS) ORDER BY id"), pull("SELECT profile, place, tradition, data FROM directory_community WHERE profile IN ($IDS) ORDER BY profile"),
    pull("SELECT * FROM directory_affiliations WHERE profile IN ($IDS) ORDER BY profile, person"), pull("SELECT profile, kind, at, data FROM directory_facts WHERE profile IN ($IDS) ORDER BY profile, kind"),
    pull("SELECT profile FROM directory_claims WHERE state = 'accepted' AND profile IN ($IDS) ORDER BY profile"));
  const side = new Map(found.map((s) => [s.id, s])), at = new Date().toISOString(), by = { id: "merge-duplicates", label: "Duplicate merge, " + at.slice(0, 10) };
  const sql: string[] = []; let merged = 0, people = 0; const skipped: string[] = [];
  for (const g of read.groups) {
    const keep = side.get(g.keep.id), others = g.merge.map((m) => side.get(m.id)).filter((s): s is Side => !!s);
    if (!keep || others.length !== g.merge.length) { skipped.push(g.keep.id + ": no longer there"); continue; }
    try {
      const p = planMerge(keep, others, by, at); merged += others.length; people += p.people;
      for (const s of p.statements) { const parts = s.sql.split("?"); sql.push(parts.map((x, i) => i ? q(s.params[i - 1] as Value) + x : x).join("") + ";"); }
    } catch (e) { skipped.push(g.keep.id + ": " + (e as Error).message); }
  }
  console.log({ groups: read.groups.length, merged, people, skipped });
  for (let i = 0, part: string[] = [], size = 0; i <= sql.length; i++) { if (i === sql.length || size > 2_000_000) { if (part.length) run(part.join("\n")); part = []; size = 0; } if (i < sql.length) { part.push(sql[i]!); size += sql[i]!.length; } }
}
const requireState = (s: string) => { if (!/^[A-Z]{2}$/.test(s)) throw Error("Name the state as two letters, such as CO."); };
const requireThat2 = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
/** `again`: also a file already loaded, after the columns kept from it change. */
async function irs(wanted: string[], again = false) {
  const held = new Map(ask<{ state: string; high_water: string }>("SELECT state, high_water FROM sync_state WHERE state LIKE 'IRS:%'").map((r) => [r.state, r.high_water]));
  const w = writer("nonprofits", nonprofitColumns, "IRS"), done: string[] = [];
  for (const code of wanted.length ? wanted : IRS_FILES) {
    const res = await fetch(irsFile(code)), modified = res.headers.get("last-modified") ?? "";
    if (!res.ok || !modified) throw Error("The IRS returned " + res.status + " for " + code);
    if (!again && held.get("IRS:" + code) === modified) { await res.body?.cancel(); continue; }
    let n = 0;
    for await (const r of csv(text(res.body!))) { const o = nonprofit(r, code === "CO"); if (o) { w.add(nonprofitValues(o, modified)); n++; } }
    if (n < 100) throw Error(code + " looks incomplete");
    done.push(`DELETE FROM nonprofits WHERE state IN (${irsCovers(code).map(q).join(",")}) AND file_modified <> ${q(modified)};`, state("IRS:" + code, modified, n));
  }
  w.flush();
  if (done.length) run(done.join("\n"));
}
async function writeCharities(code: string, rows: Charity[], asOf: string) {
  const proxy = await connect();
  try { await storeCharities(proxy.env.DB, code, rows, asOf, new Date().toISOString(), progress(code + " charities")); } finally { await proxy.dispose(); }
}
const progress = (what: string) => (n: number) => { if (n % 20_000 < 1000) console.log(`${new Date().toISOString().slice(11, 19)} ${what}: ${n}`); };
async function charities(code?: string) {
  for (const registry of registries.filter((r) => r.lists.length && (!code || r.state === code))) { const { rows, asOf } = await readRegistry(registry); await writeCharities(registry.state, rows, asOf); }
}
/** Every nonprofit on each state's register. The IRS files go first: they say what many of these organizations do. */
async function nonprofits(wanted: string[]) {
  const proxy = await connect();
  try { for (const list of stateLists.filter((l) => !wanted.length || wanted.includes(l.state))) console.log(await syncStateList(proxy.env.DB, list, { force: true, said: progress(list.state + " nonprofits") })); } finally { await proxy.dispose(); }
}
/** Charities kept from before causes and faiths were, sorted again from the rows held. */
async function resort(codes: string[]) {
  const proxy = await connect(), db = proxy.env.DB;
  try {
    for (const code of codes) {
      const rows: Charity[] = [];
      for (let id = ""; ;) {
        const { results } = await db.prepare("SELECT state, charity_id AS id, name, ein, register_number AS register, status, may_solicit, city, region, as_of AS asOf FROM charities WHERE state = ? AND charity_id > ? ORDER BY charity_id LIMIT 5000").bind(code, id).all<Charity & { may_solicit: number | null }>();
        rows.push(...results.map(({ may_solicit, ...r }) => ({ ...r, maySolicit: may_solicit === null ? null : !!may_solicit })));
        if (results.length < 5000) break;
        id = results.at(-1)!.id;
      }
      await storeCharities(db, code, rows, rows.map((r) => r.asOf).sort().at(-1)!, new Date().toISOString(), progress(code + " charities"));
      console.log(code, rows.length);
    }
  } finally { await proxy.dispose(); }
}
/** A list a person saved from the state's own page. */
async function charityFile(code = "", path = "") {
  const file = charityFiles[code];
  if (!file || !path) throw Error("Say which state and file: charity-file " + Object.keys(charityFiles).join("|") + " <path>");
  const { rows, skipped } = await file.read(path), unique = [...new Map(rows.slice().reverse().map((r) => [r.id, r])).values()].reverse();
  console.log(`${code}: ${unique.length} charities, ${rows.length - unique.length} repeated numbers, ${skipped.length} lines without a number and a name`);
  for (const line of skipped.slice(0, 5)) console.log("  " + line);
  if (unique.length < file.least) throw Error(`${code}: too few charities. The older rows were kept.`);
  if (process.argv.includes("--check")) { console.log(unique.slice(0, 3), unique.at(-1)); process.exit(); }
  await writeCharities(code, unique, unique[0]!.asOf);
}
/** Carries on from where the Worker's nightly backfill stands, and leaves its position after every file. */
async function coloradoRest() {
  const source = colorado(process.env.SOCRATA_APP_TOKEN), at = ask<{ phase: string; cursor_id: string; rows_written: number; backfill_started: string }>("SELECT * FROM sync_state WHERE state = 'CO'")[0]!;
  if (at.phase !== "backfill") return console.log("Colorado is complete");
  let cursor = at.cursor_id, total = at.rows_written;
  for (;;) {
    const w = writer("entities", entityColumns, "CO from " + cursor, registerOf("CO"));
    let last = false;
    for (let i = 0; i < 4 && !last; i++) {
      let page: Awaited<ReturnType<typeof source.backfill>> | undefined;
      for (let tries = 1; !page; tries++) try { page = await source.backfill(cursor, 20_000); } catch (e) { if (tries === 5) throw e; await new Promise((r) => setTimeout(r, tries * 5000)); }
      for (const r of page) { const e = source.toEntity(r); if (e) w.add(entityValues(e)); }
      cursor = page.at(-1)?.entityid ?? cursor; last = page.length < 20_000;
    }
    total += w.written; w.flush();
    // Changes made since the backfill began are pulled next, by the Worker's own nightly run.
    run(last ? `UPDATE sync_state SET phase = 'incremental', high_water = backfill_started, cursor_id = NULL, rows_written = ${total}, last_run = ${q(new Date().toISOString())}, last_error = NULL WHERE state = 'CO';`
      : `UPDATE sync_state SET cursor_id = ${q(cursor)}, rows_written = ${total} WHERE state = 'CO' AND phase = 'backfill';`);
    if (last) return;
  }
}
/** The connection to the live database drops now and then. Every write here can be sent twice, so a dropped one is. */
function steady(db: D1Database): D1Database {
  const inner = new WeakMap<object, D1PreparedStatement>();
  const again = async <T>(send: () => Promise<T>): Promise<T> => {
    for (let tries = 1; ; tries++) try { return await send(); } catch (e) {
      if (tries === 8 || !/internal error|parse body|network|timed? ?out|reset|overloaded|fetch failed|connection/i.test(String(e))) throw e;
      await new Promise((done) => setTimeout(done, tries * 4000));
    }
  };
  const wrap = (s: D1PreparedStatement): D1PreparedStatement => {
    const w = { bind: (...v: unknown[]) => wrap(s.bind(...v)), run: () => again(() => s.run()), all: () => again(() => s.all()), first: () => again(() => s.first()) } as unknown as D1PreparedStatement;
    inner.set(w, s);
    return w;
  };
  return { prepare: (sql: string) => wrap(db.prepare(sql)), batch: (list: D1PreparedStatement[]) => again(() => db.batch(list.map((s) => inner.get(s) ?? s))) } as unknown as D1Database;
}
async function connect() {
  const path = join(dir, "wrangler.json");
  writeFileSync(path, JSON.stringify({ name: "sos-lookup-load", compatibility_date: "2026-06-01", d1_databases: databases.map((d) => ({ ...d, remote: true })) }));
  const proxy = await getPlatformProxy<Record<string, D1Database>>({ configPath: path, persist: false, remoteBindings: true });
  return { env: { DB: open(Object.fromEntries(databases.map((d) => [d.binding, steady(proxy.env[d.binding]!)])) as unknown as Databases) }, lists: steady(proxy.env.LISTS!), dispose: () => proxy.dispose() };
}
async function counts() {
  const proxy = await connect();
  try {
    for (let tries = 1; ; tries++) {
      const { counted, failed } = await countFacets(proxy.env.DB);
      if (counted.length) console.log("counted " + counted.join(", "));
      if (!failed) return;
      console.log("not counted: " + failed.join("; ").slice(0, 600));
      if (tries === 5) throw Error("Some counts are missing. Run `npm run load -- counts` again.");
      await new Promise((done) => setTimeout(done, 15_000));
    }
  } finally { await proxy.dispose(); }
}
/** Writes a thousand rows at a time, so lookups are answered in between. A file import closes the database while it runs. */
async function gently(columns: string, what: string, skip: number) {
  const proxy = await connect(), db = proxy.env.DB.business("FL");
  let rows: string[] = [], seen = 0;
  const flush = async () => {
    if (!rows.length) return;
    const statements: D1PreparedStatement[] = [];
    for (let i = 0; i < rows.length; i += 100) statements.push(db.prepare(`INSERT OR REPLACE INTO entities (${columns}) VALUES ${rows.slice(i, i + 100).join(",")}`));
    for (let tries = 1; ; tries++) try { await db.batch(statements); break; } catch (e) {
      if (tries === 8) throw Error(`D1 refused rows. Start again with --from ${seen - rows.length}. ` + String(e).slice(0, 300));
      await new Promise((done) => setTimeout(done, tries * 5000));
    }
    rows = [];
    if (seen % 50_000 === 0) console.log(`${new Date().toISOString().slice(11, 19)} ${what}: ${seen}`);
  };
  return { async add(v: () => Value[]) { if (++seen <= skip) return; rows.push("(" + v().map(q).join(",") + ")"); if (rows.length >= 1000) await flush(); }, flush, close: () => proxy.dispose(), get seen() { return seen; } };
}

/** `--from N` goes on after the first N records of an earlier load of the same file. */
async function floridaFile(given?: string, from = 0) {
  let file = given;
  chmodSync(sevenZip.path7za, 0o755);
  if (!file) {
    const pass = join(dir, "ask.sh");
    writeFileSync(pass, "#!/bin/sh\necho 'PubAccess1845!'\n", { mode: 0o700 });
    execFileSync("sftp", ["-p", "-o", "StrictHostKeyChecking=accept-new", "-o", "PubkeyAuthentication=no", "Public@sftp.floridados.gov:doc/quarterly/Cor/cordata.zip", dir],
      { env: { ...process.env, SSH_ASKPASS: pass, SSH_ASKPASS_REQUIRE: "force", DISPLAY: "none" }, stdio: "inherit" });
    file = join(dir, "cordata.zip");
  }
  // -p keeps the state's own date on the file: that is how old the answer is.
  const at = statSync(file).mtime.toISOString(), w = await gently(entityColumns, "FL", from);
  // The state compresses with Deflate64, which Node cannot read, so 7-Zip unpacks it as it is read. Two passes: active
  // entries and nonprofits first, then closed companies, so what is looked up most arrives first.
  for (const first of [true, false]) {
    const unpack = spawn(sevenZip.path7za, ["x", "-so", file], { stdio: ["ignore", "pipe", "inherit"] }), ended = new Promise<number | null>((done, fail) => { unpack.on("close", done); unpack.on("error", fail); });
    for await (const line of createInterface({ input: unpack.stdout.setEncoding("latin1"), crlfDelay: Infinity })) {
      const e = florida(line, at);
      if (e && first === (e.status === "Active" || /nonprofit/i.test(e.type ?? ""))) await w.add(() => entityValues(e));
    }
    if (await ended) throw Error("The file could not be unpacked in full. The older rows were kept.");
  }
  // Rows replace what is held as they load. Only a complete file may remove what it no longer lists.
  if (w.seen < 10_000_000) throw Error(`Only ${w.seen} records were read. The older rows were kept.`);
  await w.flush();
  await w.close();
  run(`DELETE FROM entities WHERE state = 'FL' AND source_updated <> '${at}';`, registerOf("FL"));
  run(state("FL", at, w.seen));
}

const [what, ...rest] = process.argv.slice(2);
try {
  if (what === "florida") { const i = rest.indexOf("--from"); await floridaFile(i === 0 ? undefined : rest[0], i < 0 ? 0 : Number(rest[i + 1])); }
  else if (what === "alaska") await register("AK");
  else if (what === "iowa") await register("IA");
  else if (what === "outside") for (const s of rest.length ? rest : ["NY", "OR", "CT"]) await register(s.toUpperCase());
  else if (what === "colorado") await coloradoRest();
  else if (what === "charities") await charities(rest[0]?.toUpperCase());
  else if (what === "charity-file") await charityFile(rest[0]?.toUpperCase(), rest[1]);
  else if (what === "irs") await irs(rest.filter((s) => s !== "--again").map((s) => s.toUpperCase()), rest.includes("--again"));
  else if (what === "nonprofits") await nonprofits(rest.map((s) => s.toUpperCase()));
  else if (what === "resort") await resort(rest.map((s) => s.toUpperCase()));
  else if (what === "faith") { const proxy = await connect(); try { await faithPlaces(proxy.env.DB, rest[0]!, rest[1]!, progress("faith places")); } finally { await proxy.dispose(); } }
  else if (what === "filings" || what === "audits") { const proxy = await connect(); try { await (what === "filings" ? filings(proxy.env.DB, progress("filings")) : audits(proxy.env.DB, rest[0], progress("audits"))); } finally { await proxy.dispose(); } }
  else if (what === "filings-past") { const proxy = await connect(); try { await filingsPast(proxy.env.DB, progress("earlier returns")); } finally { await proxy.dispose(); } }
  else if (what === "revoked") { const proxy = await connect(); try { await revokedFile(proxy.env.DB, rest[0]!, progress("revoked exemptions")); } finally { await proxy.dispose(); } }
  else if (what === "websites") { const proxy = await connect(); try { await websiteFile(proxy.env.DB, rest[0]!, rest[1]!, progress("websites")); } finally { await proxy.dispose(); } }
  else if (what === "profiles") await profileList(rest[0]!, rest[1]!);
  else if (what === "churches") await churches(rest[0]!, rest.includes("--check"));
  else if (what === "church-contacts") await churchContacts(rest[0]!, rest.includes("--check"));
  else if (what === "duplicates") await duplicates(rest[0]!.toUpperCase(), rest[1]!, rest.includes("--apply"));
  else if (what === "census") await census(rest[0]!);
  else if (what !== "counts") throw Error("Say what to load: florida, alaska, iowa, outside, colorado, charities, charity-file, resort, irs, nonprofits, faith, websites, revoked, filings, filings-past, audits, profiles, churches, census or counts.");
  // Profiles are not one of the records the filters count.
  if (!["profiles", "census", "duplicates", "church-contacts"].includes(what) && !rest.includes("--check")) await counts();
  console.log(what + " is loaded");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
