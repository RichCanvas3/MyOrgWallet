import assert from "node:assert/strict";
import test from "node:test";
import { colorado, coloradoEntity } from "../src/colorado";
import { datasets } from "../src/colorado-live";
import { browse, profile } from "../src/directory";
import { mcpResponse } from "../src/mcp";
import { searchOrganizations } from "../src/organization";
import { writeEntities } from "../src/store";
import { testDb } from "./d1";

const business = (id: number, name: string) => coloradoEntity({
  entityid: String(id), entityname: name, entitystatus: "Good Standing", entitytype: "DLLC",
  ":updated_at": "2026-08-01", agentfirstname: "Kelly", agentlastname: "Smith", principaladdress1: "Private street",
})!;
const nonprofit = (db: D1Database, state: string, ein: string) => db.prepare(
  "INSERT INTO nonprofits (state, ein, name, match_key, city, street, subsection, ntee, file_modified) VALUES (?, ?, 'Aspen Inc', 'ASPEN', 'Denver', 'Private street', '03', 'P20', '2026-11-01')",
).bind(state, ein).run();

test("pages by state, normalized name, source and ID, including ties and every source", async () => {
  const db = testDb();
  await writeEntities(db, Array.from({length: 48}, (_, i) => business(100 + i, "Aspen")));
  await writeEntities(db, [business(900, "Zoo"), business(901, "Àspen & Pine")]);
  await nonprofit(db, "AK", "011111111");
  await nonprofit(db, "CO", "022222222");
  await nonprofit(db, "WY", "033333333");
  await db.prepare("INSERT INTO charities (state, charity_id, name, match_key, status, may_solicit, as_of, loaded) VALUES ('CA','C1','Aspen','ASPEN','Suspended',0,'2026-09-06','2026-11-12')").run();

  const first = await browse(db, {});
  assert.equal(first.candidates.length, 25);
  assert.equal(first.candidates[0]?.ref, "ein:01-1111111");
  assert.equal(first.candidates[0]?.record?.ntee, "P20");
  const charity = first.candidates[1]!;
  assert.equal(charity.record?.id, "C1");
  assert.equal(charity.record?.maySolicit, false);
  assert.equal(charity.ref, null);
  assert.equal(first.candidates[2]?.ref, "RA000599:100");
  assert.equal(first.candidates[2]?.entityType, "limited liability company");
  assert.doesNotMatch(JSON.stringify(first), /Private street/);
  const second = await browse(db, { cursor: first.next! });
  const last = await browse(db, { cursor: second.next! });
  assert.equal(last.next, null);
  const all = [...first.candidates, ...second.candidates, ...last.candidates];
  assert.equal(all.length, 54);
  assert.equal(new Set(all.map(r => r.ref)).size, all.length);
  assert.deepEqual(all.slice(-5).map(r => r.ref), ["RA000599:147", "ein:02-2222222", "RA000599:901", "RA000599:900", "ein:03-3333333"]);
  const filtered = await browse(db, { name: "Aspen &", state: "CO", source: "business" });
  assert.deepEqual(filtered.candidates.map(r => r.name), ["Àspen & Pine"]);
  assert.equal((await browse(db, { state: "CO", source: "nonprofit", name: "The Aspen" })).candidates.length, 1);
  assert.equal((await browse(db, { state: "CO", name: "missing" })).candidates.length, 0);
  await assert.rejects(browse(db, { cursor: "{}" }), /Invalid directory page/);
  await assert.rejects(browse(db, { state: "XX" }), /US state/);
  await assert.rejects(browse(db, { name: "%%" }), /two letters/);
});

test("unfiltered browsing includes punctuation-only names stored under the original name", async () => {
  const db = testDb();
  await db.business("FL").prepare("INSERT INTO entities (state, entity_id, name, name_key, source_updated) VALUES ('FL','123','~~~','~~~','2026-12-11')").run();
  assert.equal((await browse(db, {})).candidates[0]?.ref, "RA000603:123");
  assert.equal((await browse(db, { name: "Acme" })).candidates.length, 0);
});

test("state lookup includes an unlinked charity with the same details as the directory", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
  const db = testDb();
  await db.prepare("INSERT INTO charities (state, charity_id, name, match_key, status, may_solicit, as_of, loaded) VALUES ('CA','C1','Aspen','ASPEN','Suspended',0,'2026-09-06','2026-11-12')").run();
  const result = await searchOrganizations({ db, sources: [colorado()], query: async () => [] }, "Aspen", "US-CA");
  assert.deepEqual(result.candidates, []);
  assert.deepEqual(result.stateCharities, (await browse(db, { state: "CA" })).candidates.map(({ held, ...c }) => c));
});

test("a profile resolves once, keeps the registration during an outage, and distinguishes out-of-state namesakes", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
  const db = testDb();
  await writeEntities(db, [business(101, "Aspen Inc")]);
  await nonprofit(db, "WY", "031234567");
  let lookups = 0;
  const ctx = { db, sources: [colorado()], query: async (dataset: string) => {
    if (dataset === datasets.charities) lookups++;
    if (dataset === datasets.filings) throw Error("down");
    return [];
  } };
  const result = await profile(ctx, "RA000599:101", "Aspen Inc");
  assert.equal(lookups, 1);
  assert.equal(result.organization.legalName, "Aspen Inc");
  assert.equal(result.people?.people[0]?.name, "Kelly Smith");
  assert.equal(result.history, null);
  const irs = await profile(ctx, "ein:03-1234567", "Aspen Inc");
  assert.equal(irs.organization.ref, "ein:03-1234567");
  assert.ok(!irs.organization.identifiers.some(i => i.scheme === "sos"));
});

test("the public MCP endpoint cannot invoke the private directory", async () => {
  const response = await mcpResponse(new Request("https://sos.test/mcp", {
    method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "organization.browse" } }),
  }), { db: testDb(), sources: [colorado()], query: async () => [] });
  assert.equal((await response.json() as any).result.isError, true);
});
