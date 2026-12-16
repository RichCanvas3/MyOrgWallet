import assert from "node:assert/strict";
import test from "node:test";
import { addOrganization, flagAdded, removeOrganization } from "../src/added";
import { placeName } from "../src/countries";
import { browse } from "../src/directory";
import { mcpResponse } from "../src/mcp";
import type { NewOrganization } from "../src/records";
import { testDb } from "./d1";

const icrc: NewOrganization = {
  key: "wikidata:Q5987345", fromRegistry: false, name: "International Committee of the Red Cross", kind: "International organization",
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

test("a registry record that was added is marked where it stands, and not listed twice", async () => {
  const db = testDb();
  await db.prepare("INSERT INTO charities (state, charity_id, name, match_key, as_of, loaded) VALUES ('KS','21-1','Aspen','ASPEN','2026-12-14','2026-12-16')").run();
  const [row] = (await browse(db, { name: "Aspen" })).candidates;
  assert.equal(row!.added, undefined);
  assert.equal(row!.source, "Kansas Attorney General, Charitable Organizations");
  await addOrganization(db, { key: "charity:KS:21-1", fromRegistry: true, name: "Aspen", country: "US", region: "KS", source: row!.source, sources: [] }, "0xsteward");
  const { candidates } = await browse(db, { name: "Aspen" });
  assert.equal(candidates.length, 1);
  assert.ok(candidates[0]!.added);
  assert.deepEqual(await flagAdded(db, [{ ...row!, record: undefined, ref: "ein:1" }]).then((r) => r[0]!.added), undefined);
});

test("an organization can belong to no place, pages go on in name order, and bad places are refused", async () => {
  const db = testDb();
  for (let i = 0; i < 30; i++) await addOrganization(db, { key: "k" + i, fromRegistry: false, name: "Org " + String(i).padStart(2, "0"), source: "Entered by hand", sources: [] }, "x");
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
