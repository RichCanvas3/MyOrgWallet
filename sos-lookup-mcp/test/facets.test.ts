import assert from "node:assert/strict";
import test from "node:test";
import { schemes } from "../src/concepts";
import { browse, filterOptions } from "../src/directory";
import { conceptsFor, countFacets } from "../src/facets";
import type { DirectoryFilters } from "../src/records";
import { matchKey, writeEntities } from "../src/store";
import type { Directory } from "../src/shards";
import { testDb } from "./d1";

const blank = { jurisdiction: null, formed: null, address1: null, address2: null, city: "Denver", region: null, postal: null, country: null, agent: null, sourceUpdated: "2026-12-16" };
async function filled() {
  const db = testDb();
  const business: [string, string | null, string | null][] = [["CO", "DLLC", "Good Standing"], ["CO", "FLLC", "Delinquent"], ["CO", "DNC", "Good Standing"], ["CO", "DNC", "Voluntarily Dissolved"], ["CO", "DPC-PBC", "Exists"], ["CO", "WC", "Exists"],
    ["FL", "Limited liability company", "Active"], ["FL", "Limited liability company", "Inactive"], ["CT", "LLC", "Forfeited"], ["CT", null, null], ["IA", "DOMESTIC PROFESSIONAL LIMITED LIABILITY COMPANY", "Active"]];
  await writeEntities(db, Array.from({ length: 330 }, (_, i) => { const [state, type, status] = business[i % business.length]!; return { ...blank, state, type, status, entityId: String(i), name: "Harbor " + String.fromCharCode(65 + (i * 7) % 26) + " " + (i % 5) }; }));
  for (let i = 0; i < 120; i++) await db.prepare("INSERT INTO nonprofits (ein, name, match_key, state, subsection, ntee, cause, faith, file_modified) VALUES (?, ?, ?, ?, ?, ?6, substr(?6, 1, 1), ?, 'x')".replace("?, ?, ?, ?, ?, ?6", "?1, ?2, ?3, ?4, ?5, ?6").replace("1), ?,", "1), ?7,"))
    .bind(String(100000000 + i), "Harbor Fund " + i % 40, matchKey("Harbor Fund " + i % 40), ["CO", "NY", "WY"][i % 3]!, ["03", "04", "92", null][i % 4]!, ["P20", "B99", null, "p30", "X21"][i % 5]!, i % 5 === 4 ? "baptist" : null).run();
  for (let i = 0; i < 130; i++) await db.prepare("INSERT INTO state_nonprofits (state, number, name, match_key, nature, status, cause, faith, also_business, as_of, loaded) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'x', 'x')")
    .bind(["CO", "NY", "TX"][i % 3]!, "N" + i, "Harbor Aid " + i % 30, matchKey("Harbor Aid " + i % 30), ["religious", "public-benefit", null][i % 4 % 3]!, ["Active", "Forfeited"][i % 2]!, ["X", "P", "B"][i % 5 % 3]!, i % 7 ? null : "catholic", i % 3 === 0 || i % 9 === 1 ? 1 : 0).run();
  for (let i = 0; i < 60; i++) await db.prepare("INSERT INTO faith_places (id, state, name, match_key, faith, place, as_of, loaded) VALUES (?, ?, ?, ?, ?, ?, 'x', 'x')")
    .bind("overture:" + i, ["CO", "TX"][i % 2]!, "Harbor Church " + i % 20, matchKey("Harbor Church " + i % 20), ["baptist", "jewish", "christian", null][i % 4]!, ["place-of-worship", "religious-school"][i % 3 % 2]!).run();
  for (let i = 0; i < 40; i++) await db.prepare("INSERT INTO revocations (ein, name, match_key, state, cause, faith, as_of, loaded) VALUES (?, ?, ?, ?, ?, ?, 'x', 'x')")
    .bind(String(200000000 + i), "Harbor Lost " + i % 9, matchKey("Harbor Lost " + i % 9), ["CO", "WY"][i % 2]!, ["X", "P", null][i % 3]!, i % 3 ? null : "baptist").run();
  for (let i = 0; i < 9; i++) await db.prepare("INSERT INTO charities (state, charity_id, name, match_key, status, may_solicit, as_of, loaded) VALUES ('CA', ?, 'Harbor', 'HARBOR', ?, ?, 'x', 'x')").bind("C" + i, i % 2 ? "Current" : "Delinquent", [1, 0, null][i % 3]!).run();
  for (const key of ["CO", "FL", "CT", "IA", "IRS:CO", "IRS:NY", "IRS:WY", "CHARITY:CA", "NONPROFITS:CO", "NONPROFITS:NY", "NONPROFITS:TX", "FAITH:PLACES", "REVOKED:ALL"]) await db.prepare("INSERT INTO sync_state (state, phase, last_run, rows_written) VALUES (?, 'incremental', '2026-12-16T00:00:00Z', 1)").bind(key).run();
  return db;
}
async function all(db: Directory, query: { filters: DirectoryFilters; state?: string; name?: string }) {
  const out: string[] = [];
  for (let cursor: string | undefined; ;) {
    const page = await browse(db, { ...query, cursor });
    out.push(...page.candidates.map((c) => c.record!.kind + c.record!.state + c.record!.id));
    if (!page.next) return out;
    assert.equal(page.candidates.length, 25);
    cursor = page.next;
  }
}

test("each filter returns exactly the records whose own values mean that concept, in order, and the number it promises", async () => {
  const db = await filled();
  assert.ok((await countFacets(db)).counted.length > 11);
  assert.deepEqual((await countFacets(db)).counted, []); // nothing changed since
  // What each kind of record says for each filter, read straight from its own table.
  const says: Record<string, { table: string; id: string; key: string; of: Record<string, string> }> = {
    business: { table: "entities", id: "entity_id", key: "name_key", of: { form: "type", standing: "status" } },
    nonprofit: { table: "nonprofits", id: "ein", key: "match_key", of: { exemption: "subsection", cause: "cause", faith: "faith" } },
    charity: { table: "charities", id: "charity_id", key: "match_key", of: { donations: "may_solicit", cause: "cause", faith: "faith" } },
    state: { table: "state_nonprofits", id: "number", key: "match_key", of: { nature: "nature", standing: "status", cause: "cause", faith: "faith" } },
    revoked: { table: "revocations", id: "ein", key: "match_key", of: { cause: "cause", faith: "faith" } },
    faith: { table: "faith_places", id: "id", key: "match_key", of: { faith: "faith", place: "place" } },
  };
  type Any = { kind: string; state: string; id: string; key: string; also: number } & Record<string, unknown>;
  const every: Any[] = [];
  for (const [kind, t] of Object.entries(says)) for (const at of kind === "business" ? db.registers : [db]) every.push(...(await at.prepare(`SELECT *, '${kind}' AS kind, ${t.id} AS id, ${t.key} AS key FROM ${t.table}`).all<Any>()).results);
  const expected = (filters: DirectoryFilters, state?: string) => {
    const kinds = Object.keys(says).filter((k) => Object.keys(filters).every((s) => says[k]!.of[s]));
    return every.filter((r) => kinds.includes(r.kind) && !(r.also_business && kinds.includes("business")) && (!state || r.state === state) && Object.entries(filters).every(([s, id]) => conceptsFor(s as never, String(r[says[r.kind]!.of[s]!] ?? "")).includes(id!)))
      .sort((x, y) => x.state < y.state ? -1 : x.state > y.state ? 1 : x.key < y.key ? -1 : x.key > y.key ? 1 : x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : x.id < y.id ? -1 : 1).map((r) => r.kind + r.state + r.id);
  };
  let checked = 0;
  for (const state of [undefined, "CO"]) for (const group of (await filterOptions(db, { state })).groups) for (const option of group.options) {
    const filters = { [group.id]: option.id }, found = await all(db, { state, filters });
    assert.deepEqual(found, expected(filters, state), JSON.stringify({ state, filters }));
    assert.equal(found.length, option.count);
    // A second choice offers only what is left, with its own counts.
    for (const next of (await filterOptions(db, { state, filters })).groups.filter((g) => g.id !== group.id)) for (const o of next.options) {
      const both = { ...filters, [next.id]: o.id };
      assert.equal((await all(db, { state, filters: both })).length, o.count);
      assert.deepEqual(await all(db, { state, filters: both }), expected(both, state)); checked++;
    }
  }
  assert.ok(checked > 40);
  assert.equal((await all(db, { state: "CO", name: "Harbor C", filters: { form: "llc" } })).length, every.filter((r) => r.kind === "business" && r.state === "CO" && /^.?LLC$/.test(String(r.type)) && r.key.startsWith("HARBOR C")).length);
});

test("filters keep kinds of record apart and refuse what is not in a list", async () => {
  const db = await filled();
  await countFacets(db);
  assert.deepEqual(conceptsFor("standing", "Forfeited"), ["revoked", "ended"]);
  assert.deepEqual([conceptsFor("form", "WC"), conceptsFor("form", "")], [["other"], ["unstated"]]);
  assert.deepEqual((await browse(db, { filters: { form: "llc", cause: "P" } })).candidates, []);
  assert.deepEqual((await browse(db, { source: "charity", filters: { form: "llc" } })).candidates, []);
  await assert.rejects(browse(db, { filters: { form: "DLLC" } }), /from the list/);
  await assert.rejects(browse(db, { filters: { name: "x" } as never }), /from the list/);
  const lists = await filterOptions(db, { filters: { form: "nonprofit" } });
  assert.deepEqual(lists.groups.map((g) => g.id), ["form", "standing"]);
  assert.deepEqual(lists.sources, { business: 60, nonprofit: 0, charity: 0, state: 0, faith: 0, revoked: 0 });
  assert.deepEqual(lists.states, { CO: 60 });
  const trust = (await browse(db, { filters: { exemption: "charitable-trust", cause: "P" } })).candidates[0]!;
  assert.deepEqual([trust.entityType, trust.record?.cause], ["4947(a)(1) Nonexempt charitable trust", "Human services"]);
  assert.equal(schemes.cause.concepts.length, 26);
});
