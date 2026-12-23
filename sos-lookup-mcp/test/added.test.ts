import assert from "node:assert/strict";
import test from "node:test";
import { addOrganization, flagHeld, removeOrganization } from "../src/added";
import { placeName } from "../src/countries";
import { browse } from "../src/directory";
import { syncNonprofits } from "../src/irs";
import { connecticut } from "../src/states/charities";
import { mcpResponse } from "../src/mcp";
import type { NewOrganization } from "../src/records";
import { testDb } from "./d1";

const icrc: NewOrganization = {
  key: "wikidata:Q5987345", name: "International Committee of the Red Cross", kind: "International organization",
  country: "CH", region: "Geneva", city: "Geneva", website: "https://www.icrc.org", source: "Wikidata",
  sources: [{ title: "Wikidata", url: "https://www.wikidata.org/wiki/Q5987345" }],
};

test("an organization outside the United States is added once and found by any part of its name", async () => {
  const db = testDb();
  const { organization, existed } = await addOrganization(db, icrc, "0xsteward");
  assert.equal(existed, false);
  assert.equal(organization.address, "Geneva, Switzerland");
  assert.doesNotMatch(JSON.stringify(organization), /0xsteward/);
  assert.equal((await addOrganization(db, icrc, "0xother")).existed, true);
  assert.equal((await addOrganization(db, { ...icrc, key: "lei:1" }, "0xother")).organization.key, icrc.key);
  for (const query of [{ name: "Red Cross" }, { country: "CH" }, { source: "added" as const }, { country: "CH", name: "committee" }])
    assert.deepEqual((await browse(db, query)).candidates.map((c) => c.name), [icrc.name], JSON.stringify(query));
  for (const query of [{ country: "FR" }, { state: "CO", name: "Red Cross" }, { country: "US", source: "added" as const }, {}])
    assert.deepEqual((await browse(db, query)).candidates, [], JSON.stringify(query));
  await removeOrganization(db, organization.added!.id);
  assert.equal((await browse(db, { source: "added" })).candidates.length, 0);
});

test("what the directory already holds is marked by number or EIN, and cannot be added again", async () => {
  const db = testDb();
  await db.batch([
    db.prepare("INSERT INTO charities (state, charity_id, name, match_key, as_of, loaded) VALUES ('KS','21-1','Aspen','ASPEN','2026-12-14','2026-12-16')"),
    db.prepare("INSERT INTO nonprofits (ein, name, match_key, state, file_modified) VALUES ('840000001','Aspen Fund','ASPEN FUND','CO','Mon, 07 Dec 2026 05:12:13 GMT')"),
  ]);
  await db.business("CO").prepare("INSERT INTO entities (state, entity_id, name, name_key, source_updated) VALUES ('CO','123','Aspen LLC','ASPEN LLC','2026-12-16')").run();
  const { candidates } = await browse(db, { name: "Aspen" });
  assert.deepEqual(candidates.map((c) => c.held), [true, true, true]);
  const bare = candidates.map(({ held: _, ...c }) => c), found = { ...bare[0]!, record: undefined, ref: null, ein: null };
  const others = [{ ...found, key: "web:1", ein: "84-0000001" }, { ...found, key: "web:2" }, { ...found, ref: "RA000599:124" }];
  assert.deepEqual((await flagHeld(db, [...bare, ...others])).map((c) => !!c.held), [true, true, true, true, false, false]);
  for (const o of [{ key: "charity:KS:21-1" }, { key: "RA000599:123" }, { key: "ein:84-0000001" }, { key: "web:1", ein: "840000001" }])
    await assert.rejects(addOrganization(db, { name: "Aspen", source: "x", sources: [], ...o }, "0x1"), /already in the directory/, JSON.stringify(o));
  await addOrganization(db, { key: "RA000599:124", name: "Aspen Two", country: "US", region: "CO", source: "x", sources: [] }, "0x1");
  const [flagged] = await flagHeld(db, [others[2]!]);
  assert.ok(flagged!.added && !flagged!.held);
});

test("an organization can belong to no place, pages go on in name order, and bad places are refused", async () => {
  const db = testDb();
  for (let i = 0; i < 30; i++) await addOrganization(db, { key: "k" + i, name: "Org " + String(i).padStart(2, "0"), source: "Entered by hand", sources: [] }, "x");
  const first = await browse(db, { source: "added" }), second = await browse(db, { source: "added", cursor: first.next! });
  assert.deepEqual([first.candidates.length, second.candidates.length, second.next], [25, 5, null]);
  assert.equal(first.candidates[0]!.address, null);
  await assert.rejects(browse(db, { source: "added", cursor: "{}" }), /Invalid directory page/);
  await assert.rejects(browse(db, { country: "ZZ" }), /Choose a country/);
  await assert.rejects(addOrganization(db, { ...icrc, country: "Switzerland" }, "x"), /country/);
  await assert.rejects(addOrganization(db, { ...icrc, country: "US", region: "Geneva" }, "x"), /US state/);
  await assert.rejects(addOrganization(db, { ...icrc, country: undefined }, "x"), /country/);
  assert.equal(placeName({ city: "Denver", region: "CO", country: "US" }), "Denver, CO");
  assert.equal(placeName({ city: "Toronto", region: "Ontario", country: "CA" }), "Toronto, Ontario, Canada");
});

test("the public MCP has no tool that adds, removes or lists added organizations", async () => {
  const request = new Request("https://x/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
  const text = await (await mcpResponse(request, { db: testDb() } as never)).text();
  assert.match(text, /organization\.search/);
  assert.doesNotMatch(text, /added|organization\.(add|remove)/i);
});

test("Connecticut's list gives registrations, not applications or people", () => {
  const row = { fullcredentialcode: "CHR.0012138", name: "FRIENDS OF THE LIBRARY", type: "CORPORATION", status: "ACTIVE", statusreason: "CURRENT", city: "RIDGEFIELD", state: "CT" };
  const read = (r: object) => connecticut({ ...row, ...r }, "2026-12-16");
  assert.deepEqual(read({}), { state: "CT", id: "CHR.0012138", name: "FRIENDS OF THE LIBRARY", ein: null, register: null, status: "Active", maySolicit: true, city: "RIDGEFIELD", region: "CT", asOf: "2026-12-16" });
  const gone = read({ status: "INACTIVE", statusreason: "NO LONGER SOLICITING CHARITABLE FUNDS" });
  assert.deepEqual([gone!.status, gone!.maySolicit], ["Inactive · No longer soliciting charitable funds", null]);
  for (const r of [{ status: "DENIED" }, { status: "PENDING" }, { status: "EXPIRED APPLICATION" }, { type: "INDIVIDUAL" }]) assert.equal(read(r), null);
});

test("the IRS list outside the states is kept by territory or country, and a new file replaces all of it", async () => {
  const db = testDb();
  const line = (ein: number, name: string, city: string, state: string) => `98${String(ein).padStart(7, "0")},${name},${state}ANY STREET 1202,${city},${state},`;
  const file = (rows: string[], at: string) => (async () => new Response("EIN,NAME,STREET,CITY,STATE,ZIP\n" + rows.join("\n"), { headers: { "last-modified": at } })) as unknown as typeof fetch;
  const islands = Array.from({ length: 110 }, (_, i) => line(i, "ISLAND " + i, "ST THOMAS", "VI"));
  await syncNonprofits(db, "XX", file([...islands, line(901, "INTERNATIONAL COMMITTEE OF THE RED CROSS", "SWITZERLAND", ""), line(902, "POST LIBRARY", "APO", "AE"), line(903, "ATOLL SCHOOL", "MAJURO", "MH"), line(904, "ODD ONE", "SOMEWHERE", "")], "Mon, 07 Dec 2026 05:12:13 GMT"));
  const names = async (q: object) => (await browse(db, q)).candidates.map((c) => [c.name, c.address]);
  assert.deepEqual(await names({ country: "CH" }), [["INTERNATIONAL COMMITTEE OF THE RED CROSS", "Switzerland"]]);
  assert.deepEqual(await names({ country: "CH", name: "international committee" }), [["INTERNATIONAL COMMITTEE OF THE RED CROSS", "Switzerland"]]);
  assert.deepEqual(await names({ country: "MH" }), [["ATOLL SCHOOL", "MAJURO, Marshall Islands"]]);
  assert.deepEqual(await names({ name: "post" }), [["POST LIBRARY", "APO"]]);
  assert.deepEqual(await names({ name: "odd" }), [["ODD ONE", "SOMEWHERE"]]);
  assert.equal((await names({ state: "VI" })).length, 25);
  assert.deepEqual(await names({ country: "US", name: "post" }), []);
  assert.doesNotMatch(JSON.stringify((await db.prepare("SELECT * FROM nonprofits").all()).results), /ANY STREET/);
  const first = await browse(db, {}), next = await browse(db, { cursor: first.next! });
  assert.equal(next.candidates.length, 25);
  await syncNonprofits(db, "XX", file(islands.slice(0, 105), "Mon, 11 Jan 2027 05:12:13 GMT"));
  assert.equal((await db.prepare("SELECT count(*) n FROM nonprofits").first<{ n: number }>())!.n, 105);
});
