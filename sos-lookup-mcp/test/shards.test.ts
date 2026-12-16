import assert from "node:assert/strict";
import test from "node:test";
import { flagHeld } from "../src/added";
import { browse, entryOf } from "../src/directory";
import { open } from "../src/shards";
import { formedIn, getEntity, searchEntities, writeEntities } from "../src/store";
import { registers } from "../src/states/registers";
import { testDb } from "./d1";

const blank = { jurisdiction: null, formed: null, address1: null, address2: null, city: null, region: null, postal: null, country: null, agent: null, type: "LLC", status: "Active", sourceUpdated: "2026-12-16" };
const ref = (state: string, id: string) => registers[state]!.authority + ":" + id;

test("states in different databases are written, found, listed in order and paged as if they were in one", async () => {
  const db = testDb();
  // Florida has its own database here. Its rows fall between Colorado's and Iowa's.
  await writeEntities(db, ["CO", "FL", "IA"].flatMap((state) => Array.from({ length: 20 }, (_, i) => ({ ...blank, state, entityId: "N" + i, name: "Cedar " + String.fromCharCode(65 + i), jurisdiction: "DE" }))));
  const count = async (at: D1Database) => (await at.prepare("SELECT count(*) n FROM entities").first<{ n: number }>())!.n;
  assert.deepEqual(await Promise.all(db.registers.map(count)), [40, 20]);
  const seen: string[] = [];
  for (let cursor: string | undefined, pages = 0; ; pages++) {
    const page = await browse(db, { source: "business", name: "cedar", cursor });
    seen.push(...page.candidates.map((c) => c.record!.state + c.name));
    if (!page.next) { assert.equal(pages, 2); break; }
    cursor = page.next;
  }
  assert.equal(seen.length, 60);
  assert.deepEqual(seen, [...seen].sort());
  assert.equal((await getEntity(db, "FL", "N3"))?.name, "Cedar D");
  assert.equal((await searchEntities(db, "FL", "cedar", 50)).length, 20);
  assert.deepEqual([...new Set((await formedIn(db, "DE", "cedar", 60)).map((r) => r.state))].sort(), ["CO", "FL", "IA"]);
  assert.equal((await entryOf(db, ref("FL", "N1")))?.name, "Cedar B");
  const entry = { name: "x", status: null, entityType: null, formed: null, address: null, ein: null, einSource: null, source: "x" };
  assert.deepEqual((await flagHeld(db, [ref("CO", "N1"), ref("FL", "N1"), ref("FL", "N99")].map((r) => ({ ...entry, ref: r })))).map((e) => !!e.held), [true, true, false]);
});

test("without a database of its own a state is in the shared one", () => {
  const lists = {} as D1Database, shared = {} as D1Database, db = open({ LISTS: lists, DB: shared });
  assert.equal(db.business("FL"), shared);
  assert.deepEqual(db.registers, [shared]);
});
