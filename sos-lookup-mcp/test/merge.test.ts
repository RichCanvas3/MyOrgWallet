import assert from "node:assert/strict";
import test from "node:test";
import { duplicatesOf, foldMerged, mergeProfiles } from "../src/merge";
import { profilesPage, readProfile, listColumns, published, recordProfile } from "../src/profiles";
import { people } from "../src/people";
import { profileFields } from "../src/profile/fields";
import type { Community } from "../src/profile/community";
import { testDb } from "./d1";

const at = "2026-12-17T00:00:00.000Z", steward = { id: "0xsteward", label: "Steward" };
const community = (name: string, more: Partial<Community> = {}): Community => ({ at, otherNames: [], programs: [], platforms: [], support: "observed", sources: [{ publisher: name, name: "x", observedAt: "2026-01-01" }], ...more });

test("merging duplicates keeps one primary, marks the others Merged with a link to it, and brings over what only they knew", async () => {
  const db = testDb();
  const add = async (id: string, fields: Record<string, unknown>, c?: Community) => {
    const f = profileFields({ state: "CO", city: "Denver", ...fields });
    await db.prepare(`INSERT INTO directory_profiles (${listColumns}) VALUES (${Array(12).fill("?").join(",")})`).bind(id, "list:" + id, f.name, f.name.toUpperCase(), "CO", f.ein.replace("-", "") || null, null, "Colorado churches", JSON.stringify(f), at, at, "list").run();
    if (c) await db.prepare("INSERT INTO directory_community (profile, place, tradition, at, data) VALUES (?, 'Denver', NULL, ?, ?)").bind(id, at, JSON.stringify(c)).run();
  };
  await add("ein-840522064", { name: "Annunciation Catholic Church", ein: "84-0522064", website: "https://annunciationdenver.org" }, community("IRS tax-exempt organizations"));
  await add("d-1", { name: "Annunciation Parish", street: "1408 E 36th Ave", mission: "A parish in Cole." }, community("Church website", { phone: "303-555-0100", languages: ["Spanish"] }));
  await add("d-2", { name: "Annunciation Church", street: "1408 East 36th Avenue", website: "https://other.example.org" });
  await add("ein-111111111", { name: "Annunciation School", ein: "11-1111111" });
  for (const [profile, person, key, found] of [["d-1", "person-a", "pa", [{ source: "Church website", role: "Pastor" }]], ["ein-840522064", "person-a", "pa", [{ source: "IRS Form 990", role: "President" }]], ["d-2", "person-b", "pb", null],
    ["ein-840522064", "person-c", "pc", null], ["d-1", "person-c2", "pc", [{ source: "Front Range church graph" }]]] as const) {
    await db.prepare("INSERT OR IGNORE INTO directory_people (id, name, name_key, details, created_at, updated_at) VALUES (?, ?, ?, '{}', ?, ?)").bind(person, person, person.toUpperCase(), at, at).run();
    await db.prepare("INSERT INTO directory_affiliations (profile, person, person_key, role, source, updated_at, photo, found) VALUES (?, ?, ?, 'Pastor', 'Church website', ?, ?, ?)").bind(profile, person, key, at, profile === "d-1" ? "https://x.example.org/a.jpg" : null, found && JSON.stringify(found)).run();
  }
  await db.prepare("INSERT INTO directory_relations (profile, kind, target, name) VALUES ('d-1', 'tradition', 'tradition:catholic', 'Catholic'), ('d-2', 'site-of', 'd-1', 'Annunciation Parish')").run();

  const found = new Map((await duplicatesOf(db, "ein-840522064")).duplicates.map((d) => [d.id, d.why]));
  assert.deepEqual([found.get("d-1"), found.get("d-2"), found.has("ein-111111111")], ["A like name in the same town", "A like name in the same town", false]);
  assert.equal(new Map((await duplicatesOf(db, "d-1")).duplicates.map((d) => [d.id, d.why])).get("d-2"), "Same street address");
  await assert.rejects(mergeProfiles(db, { into: "ein-840522064", from: ["ein-111111111"] }, steward), /different tax IDs/);

  await assert.rejects(mergeProfiles(db, { into: "ein-840522064", from: ["d-1"], name: "Something Else" }, steward), /one of their names/);
  const done = await mergeProfiles(db, { into: "ein-840522064", from: ["d-1", "d-2"], version: at, name: "Annunciation Parish" }, steward);
  assert.deepEqual([done.merged, done.people, done.gained.sort()], [["d-1", "d-2"], 1, ["mission", "name", "street"]]);
  // The same name kept under two IDs is one person at the primary; the spare ID goes.
  const c = await db.prepare("SELECT person, found FROM directory_affiliations WHERE person_key = 'pc'").all<{ person: string; found: string }>();
  assert.deepEqual([c.results.map((r) => r.person), JSON.parse(c.results[0]!.found).length, await db.prepare("SELECT id FROM directory_people WHERE id = 'person-c2'").first()], [["person-c"], 2, null]);
  const p = (await readProfile(db, "ein-840522064"))!, gone = (await readProfile(db, "d-1"))!;
  assert.equal(p.name, "Annunciation Parish");
  assert.deepEqual([p.street, p.website, p.mission, p.merged?.map((m) => m.id).sort(), gone.status, gone.mergedInto?.id], ["1408 E 36th Ave", "https://annunciationdenver.org", "A parish in Cole.", ["d-1", "d-2"], "Merged", "ein-840522064"]);
  assert.match(p.notes, /Merged from “Annunciation Church”: https:\/\/other.example.org/);
  const cm = JSON.parse((await db.prepare("SELECT data FROM directory_community WHERE profile = 'ein-840522064'").first<{ data: string }>())!.data) as Community;
  assert.deepEqual([cm.phone, cm.languages, cm.otherNames, cm.support, cm.sources.length], ["303-555-0100", ["Spanish"], ["Annunciation Church", "Annunciation Catholic Church"], "corroborated", 2]);
  const a = (await people(db, { id: "person-a" })).people[0]!.organizations;
  assert.deepEqual([a.length, a[0]!.id, a[0]!.photo, a[0]!.found?.map((f) => f.role)], [1, "ein-840522064", "https://x.example.org/a.jpg", ["President", "Pastor"]]);
  assert.equal((await people(db, { id: "person-b" })).people[0]!.organizations[0]!.id, "ein-840522064");
  assert.deepEqual((await db.prepare("SELECT profile, kind, target FROM directory_relations ORDER BY profile").all()).results.map((r) => ({ ...r })), [{ profile: "ein-840522064", kind: "tradition", target: "tradition:catholic" }]);
  assert.equal((await db.prepare("SELECT profile FROM directory_listings WHERE listing = 'list:d-1'").first<{ profile: string }>())?.profile, "ein-840522064");
  // Lists leave merged ones out unless asked for; a copy reading what changed sees where each went.
  assert.deepEqual((await profilesPage(db, { name: "Annunciation" })).profiles.map((x) => x.id).sort(), ["ein-111111111", "ein-840522064"]);
  assert.deepEqual((await profilesPage(db, { standing: "Merged" })).profiles.map((x) => x.id).sort(), ["d-1", "d-2"]);
  assert.equal((await published(db, "d-1"))?.mergedInto, "ein-840522064");
  await assert.rejects(mergeProfiles(db, { into: "d-1", from: ["ein-111111111"] }, steward), /merged into another/);
  // What the page is told about merges is never saved into the record.
  await recordProfile(db, { candidate: "ein-840522064", version: p.updatedAt, contacts: [] }, steward);
  const kept = JSON.parse((await db.prepare("SELECT record FROM directory_profiles WHERE id = 'ein-840522064'").first<{ record: string }>())!.record);
  assert.deepEqual(["mergedInto" in kept, "merged" in kept], [false, false]);
});

test("a load folds a merged duplicate's row and people into the one it went into", () => {
  const f = (name: string, more = {}) => profileFields({ name, state: "CO", city: "Denver", ...more });
  const row = (id: string, name: string, more = {}, c = community("x")) => ({ id, listing: "l:" + id, keys: [], record: f(name, more), community: c, relations: [] as { target: string }[] });
  const at1 = (profile: string, source: string) => ({ profile, key: "pk", found: [{ source }], photo: "", duties: "", role: "Pastor", board: false, url: "" });
  const { profiles, people: ps, folded } = foldMerged([row("p", "Grace"), { ...row("d", "Grace Church", { street: "1 Main St" }, community("y", { phone: "1" })), relations: [{ target: "p" }] }, { ...row("e", "Hope"), relations: [{ target: "d" }] }],
    [{ at: [at1("p", "IRS"), at1("d", "Site")] }, { at: [at1("d", "Graph")] }], new Map([["d", "p"]]));
  assert.deepEqual([folded, profiles.map((p) => p.id), profiles[0]!.record.street, profiles[0]!.community.phone, profiles[0]!.keys, profiles[1]!.relations, ps[0]!.at.length, ps[0]!.at[0]!.found.length, ps.length],
    [1, ["p", "e"], "1 Main St", "1", ["l:d"], [{ target: "p" }], 1, 3, 1]);
});

test("somebody named at several sites of one organization is named on the organization too", async () => {
  const { liftShared, sitesOver } = await import("../src/sites");
  const at = (profile: string, role: string, source = "Church website") => ({ profile, role, found: [{ source, role }], photo: "", duties: "", board: false, url: "" });
  const over = sitesOver([{ id: "top", relations: [] }, { id: "a", relations: [{ kind: "site-of", target: "top" }] }, { id: "b", relations: [{ kind: "site-of", target: "top" }] }, { id: "lone", relations: [{ kind: "site-of", target: "x" }] }]);
  const { people, lifted } = liftShared([
    { at: [at("a", "Senior Pastor"), at("b", "Senior Pastor", "Graph")] },
    { at: [at("a", "Campus Pastor"), at("b", "Campus Pastor")] },
    { at: [at("a", "Kids Director")] },
  ], over);
  assert.deepEqual([[...over.keys()], lifted, people.map((q) => q.at.map((a) => a.profile).join()), people[0]!.at[2]!.found.length, people[0]!.at[2]!.role], [["a", "b"], 1, ["a,b,top", "a,b", "a"], 2, "Senior Pastor"]);
});
