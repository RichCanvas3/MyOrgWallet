import assert from "node:assert/strict";
import test from "node:test";
import { mcpResponse } from "../src/mcp";
import { keepPeople, people, personIds } from "../src/people";
import { keepDiscussion, keepImage, keepResearch, listColumns, listRow, markProfile, openListing, photographed, profileResearchSeed, profilesPage, published, publishedPage, readDiscussion, readPhotos, readProfile, recordProfile } from "../src/profiles";
import { personKey } from "../src/profile/person-record";
import type { Context } from "../src/organization";
import { testDb } from "./d1";

const me = { id: "0xabc", label: "Steward" };
async function setup() {
  const db = testDb();
  await db.prepare("INSERT INTO nonprofits (ein, name, match_key, street, city, state, zip, subsection, file_modified) VALUES ('231352104', 'HOPE HOUSE INC', 'hope house', '1 MAIN ST', 'BOULDER', 'CO', '80301', '03', '2026-11-01')").run();
  return { db, row: await openListing(db, "ein:23-1352104", me) };
}
const edit = (r: Awaited<ReturnType<typeof setup>>["row"], more: Record<string, unknown>) => ({ candidate: r.id, version: r.updatedAt, name: r.name, city: r.city ?? "", state: r.state ?? "", topics: r.topics, website: r.website ?? "", source: r.source, registration: r.registration, notes: r.notes, mission: r.mission, ein: r.ein, evidence: r.evidence, ...more });

test("a listing opens as one profile with a lasting ID and only what its register says", async () => {
  const { db, row } = await setup();
  assert.deepEqual([row.id, row.status, row.name, row.city, row.state, row.ein, row.street], ["ein-231352104", "Listed", "HOPE HOUSE INC", "BOULDER", "CO", "23-1352104", undefined]);
  assert.equal((await openListing(db, "ein:231352104", me)).updatedAt, row.updatedAt);
  await assert.rejects(openListing(db, "ein:991352104", me), /no longer/);
});

test("an edit is checked, needs the version it was made from, and closing keeps the record", async () => {
  const { db, row } = await setup();
  const { saved } = await recordProfile(db, edit(row, { mission: "Homes for youth.", topics: ["Safety", "housing"], notes: "Private note", street: "1 Main St" }), me);
  assert.deepEqual([saved.mission, saved.topics, saved.updatedAt > row.updatedAt], ["Homes for youth.", ["safety", "housing"], true]);
  await assert.rejects(recordProfile(db, edit(row, { mission: "Older" }), me), /Somebody changed/);
  await assert.rejects(recordProfile(db, edit(saved, { website: "javascript:x" }), me), /website/);
  await markProfile(db, { candidate: row.id, status: "Closed", version: saved.updatedAt }, me);
  const closed = (await readProfile(db, row.id))!;
  assert.deepEqual([closed.status, closed.mission], ["Closed", "Homes for youth."]);
  await assert.rejects(profileResearchSeed(db, { candidate: row.id, purpose: "Everything" }), /marked closed/);
  assert.equal((await profilesPage(db, { phase: "safety", state: "CO", topic: "housing", name: "hope" })).total, 1);
  assert.equal((await profilesPage(db, { phase: "policy" })).total, 0);
});

test("people keep one directory ID, and only their ID and name leave", async () => {
  const { db, row } = await setup();
  const dana = { name: "Dana Reyes", email: "dana@hope.example", phone: "303-555-0100", linkedin: "https://www.linkedin.com/in/danareyes", role: "Director" };
  const { saved } = await recordProfile(db, { candidate: row.id, version: row.updatedAt, contact: dana, contacts: [dana, { name: "Lee Park", email: "", phone: "", role: "Treasurer" }] }, me);
  const ids = await personIds(db, row.id), id = ids[personKey(dana)]!;
  assert.match(id, /^person-/);
  const [held] = (await people(db, { name: "dana" })).people;
  assert.deepEqual([held!.id, held!.email, held!.linkedin, held!.organizations[0]!.role, held!.organizations[0]!.confirmed], [id, dana.email, dana.linkedin, "Director", true]);
  // A corrected role keeps the ID. A contact taken off the record leaves the directory.
  await recordProfile(db, { candidate: row.id, version: saved.updatedAt, contact: { ...dana, role: "CEO" }, contacts: [{ ...dana, role: "CEO" }] }, me);
  assert.deepEqual(await personIds(db, row.id), { [personKey(dana)]: id });
  assert.equal((await people(db, {})).people.length, 1);
  // The same email and name at another organization is the same person. A shared name alone is not.
  await db.prepare("INSERT INTO nonprofits (ein, name, match_key, city, state, subsection, file_modified) VALUES ('841234567', 'Safe Road', 'safe road', 'PUEBLO', 'CO', '03', '2026-11-01')").run();
  const other = await openListing(db, "ein:84-1234567", me);
  await keepPeople(db, other.id, { found: [{ ...dana, confirmed: false, source: "Website" }, { name: "Lee Park", email: "", phone: "", confirmed: false }] });
  assert.equal((await personIds(db, other.id))[personKey(dana)], id);
  assert.equal((await people(db, { name: "dana" })).people[0]!.organizations.length, 2);
  const out = await published(db, "23-1352104");
  assert.deepEqual(out!.people, [{ id, name: "Dana Reyes" }]);
  assert.doesNotMatch(JSON.stringify(await publishedPage(db, {})), /dana@|555-0100|linkedin\.com\/in/);
});

test("the public tools name nobody and say nothing private", async () => {
  const { db, row } = await setup();
  await recordProfile(db, edit(row, { mission: "Homes for youth.", notes: "Private note", street: "1 Main St", contact: { name: "Dana Reyes", email: "dana@hope.example", phone: "" }, contacts: [{ name: "Dana Reyes", email: "dana@hope.example", phone: "" }] }), me);
  const call = async (name: string, args: object) => (await (await mcpResponse(new Request("https://x/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }), { db, sources: [] } as unknown as Context)).json() as { result: { isError?: boolean; content: { text: string }[] } }).result;
  for (const [name, args] of [["organization.getProfile", { ref: "ein-231352104" }], ["organization.listProfiles", { state: "CO", since: "2026-01-01" }]] as const) {
    const said = (await call(name, args)).content[0]!.text;
    assert.match(said, /Homes for youth/);
    assert.doesNotMatch(said, /Dana|dana@|Private note|Main St|person-/);
  }
  assert.equal((await call("organization.getProfile", { ref: "ein-999999999" })).isError, true);
  assert.equal((await call("organization.listProfiles", { phase: "later" })).isError, true);
});

test("pages of profiles go on from the last one, by name and by time of change", async () => {
  const db = testDb(), at = "2026-12-17T10:00:00.000Z";
  for (let i = 0; i < 60; i++) {
    const row = listRow({ name: "Org " + String(i).padStart(2, "0"), state: "CO", topics: ["prevention", "education"], source: "List", ein: "12-34567" + String(i).padStart(2, "0") }, "Test list", at);
    await db.prepare(`INSERT INTO directory_profiles (${listColumns}) VALUES (${row.map(() => "?").join(", ")})`).bind(...row).run();
  }
  for (const since of [undefined, "2026-12-01"]) {
    const a = await publishedPage(db, { since, collection: "Test list" }), b = await publishedPage(db, { since, collection: "Test list", cursor: a.next! });
    assert.deepEqual([a.total, b.total, a.profiles.length, b.profiles.length, b.next, new Set([...a.profiles, ...b.profiles].map((p) => p.id)).size], [60, 60, 50, 10, null, 60]);
  }
  assert.deepEqual((await published(db, "ein-123456700"))!.topics, ["education"]);
});

test("a discussion, its facts and photos are kept with the profile", async () => {
  const { db, row } = await setup();
  const ids = [{ kind: "charity" as const, number: "20153012345", state: "CO" }];
  await keepDiscussion(db, me, row.id, "message-1", [{ who: "you", words: "Who leads it?" }, { who: "saved", words: "Kept 1", ids }]);
  await keepDiscussion(db, me, row.id, "message-1", [{ who: "you", words: "Twice" }]);
  const { turns } = await readDiscussion(db, { id: "0xdef", label: "Other" }, row.id);
  assert.deepEqual([turns.length, turns[0]!.mine, turns[0]!.entries[1]!.ids], [1, false, undefined]);
  assert.equal((await readProfile(db, row.id))!.otherIds[0]!.number, "20153012345");
  await assert.rejects(keepDiscussion(db, me, row.id, "message-2", [{ who: "system", words: "x" }]), /cannot be kept/);
  await assert.rejects(readDiscussion(db, me, "ein-000000000"), /no profile/);
  const key = personKey({ name: "Dana Reyes" });
  await keepImage(db, me, row.id, key, { type: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(200).fill(1)]).toString("base64"), source: "https://hope.example/team", people: 1 });
  assert.deepEqual([(await photographed(db, row.id)).held, (await readPhotos(db, [{ lead: row.id, person: key }])).photos.length], [[key], 1]);
});

test("a report that fits is kept, and its people join the directory without being confirmed", async () => {
  const { db, row } = await setup();
  const args = { candidate: row.id, purpose: "Governance", refresh: true }, seed = await profileResearchSeed(db, args), at = new Date().toISOString();
  const source = { id: "s1", label: "Hope House team page", url: "https://hope.example/team", outcome: "ok", observedAt: at, method: "page" };
  const dossier = { purpose: "Governance", resolved: true, summary: "Hope House is led by Dana Reyes.", identifiers: { ein: "23-1352104" }, sources: [source], people: [{ name: "Dana Reyes", role: "Executive Director", organization: "Hope House", refs: ["s1"] }],
    channels: [{ name: "Dana Reyes", organization: "Hope House", email: "dana@hope.example", refs: ["s1"] }], questions: [], findings: [], coverage: [], related: [] };
  const { research } = await keepResearch(db, args, { id: seed.id, version: seed.version, dossier }, me);
  assert.equal(research.length, 1);
  const [dana] = (await people(db, { profile: row.id })).people;
  assert.deepEqual([dana!.name, dana!.email, dana!.organizations[0]!.confirmed, dana!.organizations[0]!.source], ["Dana Reyes", "dana@hope.example", false, "Hope House team page"]);
  await assert.rejects(keepResearch(db, args, { id: seed.id, version: "other", dossier }, me), /changed during research/);
});
