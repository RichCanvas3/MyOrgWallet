import assert from "node:assert/strict";
import test from "node:test";
import { schemes } from "../src/concepts";
import { browse, filterOptions } from "../src/directory";
import { conceptsFor, countFacets } from "../src/facets";
import type { DirectoryFilters } from "../src/records";
import { matchKey, writeEntities } from "../src/store";
import { testDb } from "./d1";

const blank = { jurisdiction: null, formed: null, address1: null, address2: null, city: "Denver", region: null, postal: null, country: null, agent: null, sourceUpdated: "2026-12-16" };
async function filled() {
  const db = testDb();
  const business: [string, string | null, string | null][] = [["CO", "DLLC", "Good Standing"], ["CO", "FLLC", "Delinquent"], ["CO", "DNC", "Good Standing"], ["CO", "DNC", "Voluntarily Dissolved"], ["CO", "DPC-PBC", "Exists"], ["CO", "WC", "Exists"],
    ["FL", "Limited liability company", "Active"], ["FL", "Limited liability company", "Inactive"], ["CT", "LLC", "Forfeited"], ["CT", null, null], ["IA", "DOMESTIC PROFESSIONAL LIMITED LIABILITY COMPANY", "Active"]];
  await writeEntities(db, Array.from({ length: 330 }, (_, i) => { const [state, type, status] = business[i % business.length]!; return { ...blank, state, type, status, entityId: String(i), name: "Harbor " + String.fromCharCode(65 + (i * 7) % 26) + " " + (i % 5) }; }));
  for (let i = 0; i < 120; i++) await db.prepare("INSERT INTO nonprofits (ein, name, match_key, state, subsection, ntee, file_modified) VALUES (?, ?, ?, ?, ?, ?, 'x')")
    .bind(String(100000000 + i), "Harbor Fund " + i % 40, matchKey("Harbor Fund " + i % 40), ["CO", "NY", "WY"][i % 3]!, ["03", "04", "92", null][i % 4]!, ["P20", "B99", null, "p30", "X21"][i % 5]!).run();
  for (let i = 0; i < 9; i++) await db.prepare("INSERT INTO charities (state, charity_id, name, match_key, status, may_solicit, as_of, loaded) VALUES ('CA', ?, 'Harbor', 'HARBOR', ?, ?, 'x', 'x')").bind("C" + i, i % 2 ? "Current" : "Delinquent", [1, 0, null][i % 3]!).run();
  for (const key of ["CO", "FL", "CT", "IA", "IRS:CO", "IRS:NY", "IRS:WY", "CHARITY:CA"]) await db.prepare("INSERT INTO sync_state (state, phase, last_run, rows_written) VALUES (?, 'incremental', '2026-12-16T00:00:00Z', 1)").bind(key).run();
  return db;
}
async function all(db: D1Database, query: { filters: DirectoryFilters; state?: string; name?: string }) {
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
  assert.equal((await countFacets(db)).counted.length, 8);
  assert.deepEqual((await countFacets(db)).counted, []); // nothing changed since
  type Any = { kind: string; state: string; id: string; a: string; b: string; key: string };
  const { results: every } = await db.prepare(`SELECT 'business' kind, state, entity_id id, coalesce(type,'') a, coalesce(status,'') b, name_key key FROM entities
    UNION ALL SELECT 'nonprofit', state, ein, coalesce(subsection,''), coalesce(substr(ntee,1,1),''), match_key FROM nonprofits UNION ALL SELECT 'charity', state, charity_id, coalesce(status,''), coalesce(may_solicit,''), match_key FROM charities`).all<Any>();
  const side = { form: ["business", "a"], standing: ["business", "b"], exemption: ["nonprofit", "a"], cause: ["nonprofit", "b"], donations: ["charity", "b"] } as const;
  const expected = (filters: DirectoryFilters, state?: string) => every.filter((r) => (!state || r.state === state) && Object.entries(filters).every(([s, id]) => { const [kind, at] = side[s as keyof typeof side]; return r.kind === kind && conceptsFor(s as keyof typeof side, String(r[at])).includes(id!); }))
    .sort((x, y) => x.state < y.state ? -1 : x.state > y.state ? 1 : x.key < y.key ? -1 : x.key > y.key ? 1 : x.id < y.id ? -1 : 1).map((r) => r.kind + r.state + r.id);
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
  assert.equal((await all(db, { state: "CO", name: "Harbor C", filters: { form: "llc" } })).length, every.filter((r) => r.state === "CO" && /^.?LLC$/.test(r.a) && r.key.startsWith("HARBOR C")).length);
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
  assert.deepEqual(lists.sources, { business: 60, nonprofit: 0, charity: 0 });
  assert.deepEqual(lists.states, { CO: 60 });
  const trust = (await browse(db, { filters: { exemption: "charitable-trust", cause: "P" } })).candidates[0]!;
  assert.deepEqual([trust.entityType, trust.record?.cause], ["4947(a)(1) Nonexempt charitable trust", "Human services"]);
  assert.equal(schemes.cause.concepts.length, 26);
});
