import assert from "node:assert/strict";
import test from "node:test";
import { build, namesIn, streetOf, tidy, type Exported, type Held } from "../scripts/churches";
import { denominationOf, faithOf } from "../scripts/denominations";
import { structure } from "../src/community";
import { listColumns, openListing, profilesPage, published } from "../src/profiles";
import { areaOf, chartOf, relationLabel } from "../src/profile/community";
import { profileFields } from "../src/profile/fields";
import { keepPeople, people } from "../src/people";
import { testDb } from "./d1";

test("names and addresses are written the way people write them", () => {
  assert.deepEqual([tidy("SONRISE APARTMENTS CHURCH"), tidy("st. mary's of the plains"), tidy("First UMC")], ["Sonrise Apartments Church", "St. Mary's of the Plains", "First UMC"]);
  assert.deepEqual(namesIn("Jonathan & Christen Cyprowski"), ["Jonathan Cyprowski", "Christen Cyprowski"]);
  assert.deepEqual([namesIn("john"), namesIn("Church Office"), namesIn("Fr. John"), namesIn("sarah white")], [[], [], [], ["Sarah White"]]);
  assert.deepEqual(streetOf("615 Evans St, Erie, CO 80516", "Erie"), { street: "615 Evans St", postalCode: "80516" });
  assert.deepEqual(streetOf("Denver", "Denver"), { street: "", postalCode: "" });
});
test("a title says which part of the chart somebody is in, and a plain Director is not a board member", () => {
  assert.deepEqual(["Senior Pastor", "Executive Assistant", "Director of Children's Ministry", "Director", "Elder", "Worship Pastor", undefined].map((r) => areaOf(r)), ["senior-leadership", "operations", "children", "staff", "governance", "worship", "staff"]);
  const chart = chartOf([{ id: "1", key: "pa", name: "B", role: "Elder", board: false, confirmed: false }, { id: "2", key: "pb", name: "A", role: "Lead Pastor", board: false, confirmed: false }]);
  assert.deepEqual(chart.map((c) => [c.label, c.people.length]), [["Senior leadership", 1], ["Elders and board", 1]]);
  assert.deepEqual([relationLabel("site-of"), relationLabel("site-of", true)], ["Location of", "Location"]);
});

test("a tradition is what the sources say, not a likeness of words", () => {
  const of = (name: string, ...words: string[]) => denominationOf(words.map((w) => ({ words: w, weight: 2 })), name)?.id;
  assert.deepEqual([of("Waves of Mercy Church", "Pentecostal"), of("Payne Chapel AME Church", "Methodist"), of("Trinity Anglican Church", "Anglican"), of("St. Catherine Greek Orthodox Church", "Orthodox"), of("All Saints", "Episcopal Church")],
    ["pentecostal", "african-methodist-episcopal", "episcopal", "greek-orthodox", "episcopal-church"]);
  assert.deepEqual([of("First Church", "Baptist"), of("First Church", "Baptist", "Southern Baptist Convention"), of("Echo Church", "Protestant", "Unknown"), of("Unity Church", "Independent"), of("Hope", "Assemblies of God (Pentecostal)")], ["baptist", "southern-baptist", undefined, "non-denominational", "assemblies-of-god"]);
  assert.equal(faithOf("southern-baptist"), "baptist");
});

const church = (id: string, preferredName: string, city: string, more: object = {}) => ({ crowdChurchId: id, demoId: id, preferredName, competingNames: [preferredName], city, sourceRecordIds: ["s" + id], socials: [], verificationState: "observed", places: [], website: "https://grace.example.org", ...more });
const exported = (): Exported => ({ networks: [], candidates: [
  church("1", "Grace Bible Church – Boulder", "Boulder", { address: "10 Main St, Boulder, CO 80301", leadership: [{ role: "Lead Pastor", name: "Ann Lee", imageUrl: "https://grace.example.org/ann.jpg" }], geo: { lat: 40.01, lng: -105.27, source: "address" } }),
  church("2", "Grace Bible Church – Erie", "Erie", { address: "20 Oak Ave, Erie, CO 80516", leadership: [{ role: "Pastor", name: "ann lee" }, { role: "Campus Pastor", name: "Bo Ray" }] }),
  church("3", "GRACE BIBLE CHURCH - ERIE", "Erie", { address: "20 Oak Avenue" }),
  church("4", "Family Crisis Shelter Ministry", "Pueblo", { website: undefined, address: "5 Elm St, Pueblo, CO 81001", geo: { lat: 38, lng: -104, source: "address" } }),
], organizations: [{ orgId: "g", name: "Grace Bible Church", campusCandidateIds: ["1", "2", "3"], affiliationKind: "single_org", resolutionReason: "shared_root_domain" }],
  sources: ["1", "2", "3", "4"].map((n) => ({ id: "s" + n, dataset: "web-enrichment", rawName: "x", observedAt: "2026-06-29" })) });
const held: Held = { nonprofits: [{ ein: "841234567", name: "GRACE BIBLE CHURCH INC", dba: null, street: "10 MAIN STREET", city: "BOULDER", zip: "80301-1111" }], places: [{ id: "overture:erie", name: "Grace Bible Church Erie", city: "Erie", ein: null }], websites: [] };

test("a church with two locations is one organization over both, with its tax ID, and one person at two of them is one person", () => {
  const { profiles, people: named } = build(exported(), held, "2026-12-17T00:00:00.000Z"), whole = profiles.find((p) => p.id === "ein-841234567")!;
  assert.equal(whole.fields.name, "Grace Bible Church");
  assert.deepEqual(profiles.filter((p) => p.relations.some((r) => r.kind === "site-of" && r.target === whole.id)).map((p) => p.fields.city).sort(), ["Boulder", "Erie"]);
  assert.equal(profiles.find((p) => p.fields.city === "Erie")!.listing, "overture:erie");
  assert.deepEqual(named.map((p) => [p.name, p.at.length]), [["Ann Lee", 2], ["Bo Ray", 1]]);
});
test("nothing that places an organization which may shelter people is carried over", () => {
  const p = build(exported(), held, "2026-12-17T00:00:00.000Z").profiles.find((v) => /Shelter/.test(String(v.fields.name)))!;
  assert.deepEqual([p.fields.city, p.fields.street, p.community.point, p.place?.city], ["", undefined, undefined, ""]);
});
test("a profile shows its locations, everyone there and who it belongs with, and a copy gets only names and IDs", async () => {
  const db = testDb(), at = "2026-12-17T00:00:00.000Z", { profiles, people: named } = build(exported(), held, at);
  for (const p of profiles) {
    const f = profileFields(p.fields), row = [p.id, p.listing, f.name, f.name.toUpperCase(), "CO", f.ein.replace("-", "") || null, null, "Churches", JSON.stringify(f), at, at, "list"];
    await db.prepare(`INSERT INTO directory_profiles (${listColumns}) VALUES (${row.map(() => "?").join(",")})`).bind(...row).run();
    await db.prepare("INSERT INTO directory_community VALUES (?, ?, NULL, ?, ?)").bind(p.id, f.city, at, JSON.stringify(p.community)).run();
    for (const r of p.relations) await db.prepare("INSERT INTO directory_relations VALUES (?, ?, ?, ?, ?)").bind(p.id, r.kind, r.target, r.name, r.source ?? null).run();
    for (const k of [p.listing, ...p.keys]) await db.prepare("INSERT INTO directory_listings VALUES (?, ?)").bind(k, p.id).run();
  }
  for (const p of named) {
    await db.prepare("INSERT INTO directory_people (id, name, name_key, details, created_at, updated_at) VALUES (?, ?, ?, '{}', ?, ?)").bind(p.id, p.name, p.name.toUpperCase(), at, at).run();
    for (const a of p.at) await db.prepare("INSERT INTO directory_affiliations (profile, person, person_key, role, board, confirmed, source, url, updated_at, photo) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?)").bind(a.profile, p.id, a.key, a.role, a.source, a.url, at, a.photo || null).run();
  }
  const boulder = profiles.find((p) => p.fields.city === "Boulder" && p.id !== "ein-841234567")!, s = await structure(db, boulder.id);
  assert.deepEqual([s.whole?.name, s.whole?.units.length, s.people.map((p) => p.name)], ["Grace Bible Church", 2, ["Ann Lee"]]);
  assert.equal((await structure(db, "ein-841234567")).relations.filter((r) => r.inverse && r.kind === "site-of").length, 2);
  assert.equal((await profilesPage(db, { relation: "ein-841234567" })).total, 2);
  const copy = (await published(db, boulder.id))!;
  assert.deepEqual(copy.relations, [{ kind: "site-of", name: "Grace Bible Church", id: "ein-841234567" }]);
  assert.ok(!/ann\.jpg|Lead Pastor|10 Main/.test(JSON.stringify(copy)));
  // The steward saves her as a contact: her ID and her picture stay.
  const before = (await people(db, { profile: boulder.id })).people[0]!;
  await keepPeople(db, boulder.id, { contacts: [{ name: "Ann Lee", email: "ann@grace.example.org", phone: "", role: "Lead Pastor" }] });
  const after = (await people(db, { profile: boulder.id })).people[0]!, here = after.organizations.find((o) => o.id === boulder.id)!;
  assert.deepEqual([after.id, after.email, here.confirmed, here.photo], [before.id, "ann@grace.example.org", true, "https://grace.example.org/ann.jpg"]);
});
test("another listing of the same organization opens the one profile", async () => {
  const db = testDb();
  await db.prepare("INSERT INTO nonprofits (ein, name, match_key, city, state, file_modified) VALUES ('231352104', 'HOPE CHURCH', 'HOPE CHURCH', 'ERIE', 'CO', '2026')").run();
  await db.prepare("INSERT INTO faith_places (id, state, name, match_key, place, city, as_of, loaded) VALUES ('church:abc', 'CO', 'Hope Church of Erie', 'HOPE CHURCH OF ERIE', 'place-of-worship', 'Erie', '2026', '2026')").run();
  const me = { id: "0xabc", label: "Steward" }, first = await openListing(db, "ein:23-1352104", me);
  await db.prepare("INSERT INTO directory_listings VALUES ('church:abc', ?)").bind(first.id).run();
  assert.equal((await openListing(db, "church:abc", me)).id, first.id);
});

const alone = (candidates: object[], sources: object[]): Exported => ({ networks: [], organizations: [], candidates, sources }) as unknown as Exported;
test("a church found on a map keeps the listing it has here, its tax ID, and only the languages it says itself", () => {
  const x = alone([church("j1", "Templo Monte Sinai", "Pueblo", { ein: "841234567", listings: ["overture:sinai"], languages: ["Spanish"], website: undefined })], [{ id: "sj1", dataset: "osm-places", rawName: "Templo Monte Sinai", observedAt: "2026-12-17", sourceUrl: "https://www.openstreetmap.org/node/1" }]);
  const [p] = build(x, { ...held, places: [{ id: "overture:sinai", name: "Monte Sinai", city: null, ein: null }] }, "2026-12-17T00:00:00.000Z").profiles;
  assert.deepEqual([p!.id, p!.keys, p!.community.languages, p!.community.sources[0]!.publisher], ["ein-841234567", ["overture:sinai"], ["Spanish"], "© OpenStreetMap contributors"]);
});
test("a denomination's shared website does not put one Baptist church over the others", () => {
  const x = { ...alone([church("a", "Berkeley Baptist Church", "Denver"), church("b", "Judson Baptist Church", "Aurora")], ["a", "b"].map((n) => ({ id: "s" + n, dataset: "web-enrichment", rawName: "x", observedAt: "2026-06-29" }))), organizations: [{ orgId: "g", name: "American Baptist Churches", campusCandidateIds: ["a", "b"], affiliationKind: "single_org", resolutionReason: "shared_root_domain" }] };
  const { profiles } = build(x, { nonprofits: [], places: [], websites: [] }, "2026-12-17T00:00:00.000Z");
  assert.deepEqual([profiles.length, profiles.some((p) => p.relations.some((r) => r.kind === "site-of"))], [2, false]);
});
test("who lives in the town is given as the town's, and only where the organization's town is known", async () => {
  const db = testDb(), at = "2026-12-17T00:00:00.000Z", area = { years: "2020–2024", people: 100, groups: [["White", 100]], bornAbroad: 5, overFive: 90, languages: [["English only", 90]] };
  await db.prepare("INSERT INTO census_places VALUES ('CO', 'PUEBLO', 'Pueblo', ?)").bind(JSON.stringify(area)).run();
  for (const [id, city] of [["d-1", "Pueblo"], ["d-2", ""]] as const) { const f = profileFields({ name: "Hope " + id, state: "CO", city }), row = [id, id, f.name, f.name.toUpperCase(), "CO", null, null, "Churches", JSON.stringify(f), at, at, "list"]; await db.prepare(`INSERT INTO directory_profiles (${listColumns}) VALUES (${row.map(() => "?").join(",")})`).bind(...row).run(); }
  assert.deepEqual([(await structure(db, "d-1")).area, (await structure(db, "d-2")).area], [{ name: "Pueblo", ...area }, undefined]);
});
test("the directory narrows by tradition, town, language and whether anyone is on record", async () => {
  const db = testDb(), at = "2026-12-17T00:00:00.000Z";
  for (const p of build(exported(), held, at).profiles) {
    const f = profileFields(p.fields), row = [p.id, p.listing, f.name, f.name.toUpperCase(), "CO", null, null, "Churches", JSON.stringify(f), at, at, "list"];
    await db.prepare(`INSERT INTO directory_profiles (${listColumns}) VALUES (${row.map(() => "?").join(",")})`).bind(...row).run();
    await db.prepare("INSERT INTO directory_community VALUES (?, ?, NULL, ?, ?)").bind(p.id, f.city, at, JSON.stringify({ ...p.community, ...(f.city === "Erie" && { languages: ["Spanish"] }) })).run();
  }
  const erie = (await profilesPage(db, { city: "erie" })).profiles[0]!.id;
  await db.prepare("INSERT INTO directory_relations VALUES (?, 'tradition', 'tradition:baptist', 'Baptist', NULL)").bind(erie).run();
  assert.deepEqual((await profilesPage(db, { language: "Spanish" })).profiles.map((p) => p.id), [erie]);
  const page = await profilesPage(db, { tradition: "tradition:baptist" });
  assert.deepEqual([page.profiles.map((p) => p.id), page.traditions.map((t) => ({ ...t }))], [[erie], [{ id: "tradition:baptist", name: "Baptist", n: 1 }]]);
  assert.equal((await profilesPage(db, { people: "yes" })).total, 0);
});
test("one church under two spellings of its name and town is one record, and two with nothing in common stay two", () => {
  const none = { website: undefined }, src = ["a", "b", "c", "d"].map((n) => ({ id: "s" + n, dataset: "irs-list", rawName: "x", observedAt: "2026-12-17" }));
  const { profiles } = build(alone([church("a", "Revelation Church", "La Junta", { ...none, address: "1004 Adams Ave, La Junta, CO" }), church("b", "Revelation Church of La Junta", "La Junta", none), church("c", "Christ Lutheran Church", "Denver", { website: "https://one.example.org", address: "2695 S Franklin St, Denver, CO" }), church("d", "Christ Lutheran Church", "Denver", { website: "https://two.example.org", address: "3460 N Humboldt St, Denver, CO" })], src), { nonprofits: [], places: [], websites: [] }, "2026-12-17T00:00:00.000Z");
  assert.deepEqual(profiles.map((p) => p.fields.name).sort(), ["Christ Lutheran Church", "Christ Lutheran Church", "Revelation Church"]);
});
test("a person named in several places is one person, with each place, the best title and what the page says they do", async () => {
  const page = "https://grace.example.org/staff", x = alone([church("p", "Grace Chapel", "Boulder", { website: "https://grace.example.org", leadership: [
    { role: "", name: "Mark Reed" }, { role: "PRESIDENT", name: "MARK T REED", from: "irs-990", url: "https://example.org/990", note: "40 hours a week", board: true },
    { role: "Lead Pastor", name: "Rev. Mark Reed", from: "site-read", url: page, duties: "Mark oversees preaching.", imageUrl: "https://grace.example.org/mark.jpg" }, { role: "Registered agent", name: "Dee Fox", from: "co-register" }] })], [{ id: "sp", dataset: "irs-list", rawName: "x", observedAt: "2026-12-17" }]);
  const at = "2026-12-17T00:00:00.000Z", { people: [mark, dee, ...more] } = build(x, { nonprofits: [], places: [], websites: [] }, at), a = mark!.at[0]!;
  assert.deepEqual([more.length, a.role, a.source, a.duties, a.photo, a.board, a.found.map((f) => f.role ?? ""), dee!.at[0]!.role], [0, "Lead Pastor", "Church website, read December 2026", "Mark oversees preaching.", "https://grace.example.org/mark.jpg", true, ["", "President", "Lead Pastor"], "Registered agent"]);
  const db = testDb(), profile = a.profile;
  await db.prepare("INSERT INTO directory_profiles (id, listing, name, name_key, state, collection, record, created_at, updated_at, updated_by) VALUES (?1, ?1, 'Grace Chapel', 'GRACE CHAPEL', 'CO', 'x', '{}', ?2, ?2, 'list')").bind(profile, at).run();
  await db.prepare("INSERT INTO directory_people (id, name, name_key, details, created_at, updated_at) VALUES (?, 'Mark Reed', 'MARK REED', '{}', ?, ?)").bind(mark!.id, at, at).run();
  await db.prepare("INSERT INTO directory_affiliations (profile, person, person_key, role, source, updated_at, photo, duties, found) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(profile, mark!.id, a.key, a.role, a.source, at, a.photo, a.duties, JSON.stringify(a.found)).run();
  // Saving them as a contact keeps where they were found.
  await keepPeople(db, profile, { contacts: [{ name: "Mark Reed", email: "mark@grace.example.org", phone: "", role: "Lead Pastor" }] });
  const o = (await people(db, { id: mark!.id })).people[0]!.organizations[0]!;
  assert.deepEqual([o.confirmed, o.duties, o.photo, o.found?.length, o.found?.[1]?.note], [true, "Mark oversees preaching.", "https://grace.example.org/mark.jpg", 3, "40 hours a week"]);
});

test("an organization's own facts are part of its record: checked, kept when left out, cleared when emptied", async () => {
  const { profileFields } = await import("../src/profile/fields");
  const first = profileFields({ name: "Calvary Bible Church", city: "Boulder", state: "CO", phone: "303.442.3484", email: "Office@CalvaryBible.com", meetings: "Sundays 9:00 & 10:30 AM",
    otherNames: ["Calvary Bible Church - Boulder Campus", "WNT Boulder"], languages: "English; Spanish", tradition: "Evangelical Free Church", founded: "1957", about: "A church in Boulder." });
  assert.equal(first.email, "office@calvarybible.com");
  assert.deepEqual(first.languages, ["English", "Spanish"]);
  const kept = profileFields({ name: "Calvary Bible Church", city: "Boulder", state: "CO" }, first);
  assert.equal(kept.meetings, "Sundays 9:00 & 10:30 AM");
  assert.deepEqual(kept.otherNames, ["Calvary Bible Church - Boulder Campus", "WNT Boulder"]);
  const cleared = profileFields({ name: "Calvary Bible Church", city: "Boulder", state: "CO", phone: "", otherNames: [] }, first);
  assert.equal(cleared.phone, undefined);
  assert.equal(cleared.otherNames, undefined);
  assert.throws(() => profileFields({ name: "X Church", founded: "57" }), /four digits/);
  assert.throws(() => profileFields({ name: "X Church", email: "office" }), /office email/);
});
