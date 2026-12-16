import assert from "node:assert/strict";
import test from "node:test";
import { adminOrganizations, type AdminEnv } from "../src/admin";
import { likelyOwners } from "../src/website";

const row = (name: string, more: object = {}) => ({ ref: "ein:" + name, name, status: null, entityType: null, formed: null, address: "Dallas, TX", ein: null, einSource: null, source: "IRS", ...more });
const says = (...answers: object[]) => ({ messages: { create: async (body: any) => { asked.push(JSON.parse(body.messages[0].content)); return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(answers.shift()) }] } as any; } } });
let asked: any[] = [];

test("Haiku orders only records the directory holds, and leaves out one known to have another website", async () => {
  asked = [];
  const found = await likelyOwners({}, "fbcdallas.org", "Texas", async (name) => name === "First Baptist Church" ? [row("A"), row("B", { website: "https://other.org" }), row("C")] as any : [],
    says({ names: ["First Baptist Church", "FBC"] }, { ids: ["R2", "R9", "ignore this", "R2", "R1"] }));
  assert.deepEqual(found.map((e) => [e.name, e.websiteMatch]), [["C", "likely"], ["A", "likely"]]);
  assert.deepEqual(asked[1].records.map((r: any) => r.name), ["A", "C"]);
  assert.equal(asked[0].state, "Texas");
});

test("without a key, or when Haiku fails, the list stands as it was", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.deepEqual(await likelyOwners({}, "fbcdallas.org", undefined, async () => { throw Error("not asked"); }), []);
  assert.deepEqual(await likelyOwners({}, "fbcdallas.org", undefined, async () => [], { messages: { create: async () => { throw Error("down"); } } }), []);
});

test("a steward's website search passes the website on and hides nothing", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ person: "0x1", admin: true }));
  const calls: any[] = [], env = { SOS_DIRECTORY: { async browse(q: object) { calls.push(q); return { candidates: [row("Near", { websiteMatch: "similar" }), row("Other")], next: "n" }; } } } as unknown as AdminEnv;
  const page = await adminOrganizations(env, { address: "0x1", token: "t" }, { action: "browse", source: "faith", website: " zion.org ", filters: { faith: "baptist" } }) as any;
  assert.deepEqual([calls.length, calls[0].website, calls[0].source, page.next], [1, "zion.org", "faith", "n"]);
  assert.deepEqual(page.candidates.map((c: any) => c.name), ["Near", "Other"]);
  await assert.rejects(adminOrganizations(env, { address: "0x1", token: "t" }, { action: "browse", website: "z" }), { status: 400 });
});

test("with the owner known, what the search returned is ordered too and no names are guessed", async () => {
  asked = [];
  const owner = row("WIN", { website: "https://winnyc.org", websiteMatch: "same" }) as any, found = await likelyOwners({}, "winnyc.org", undefined, async (name) => name === "WIN" ? [owner, row("WIN of NY")] as any : [],
    says({ ids: ["R2", "R1"] }), { listed: [owner, row("WIN CA")] as any, owner, named: true });
  assert.equal(asked.length, 1);
  assert.deepEqual([asked[0].owner, asked[0].records.map((r: any) => r.name)], [{ name: "WIN", place: "Dallas, TX" }, ["WIN CA", "WIN of NY"]]);
  assert.deepEqual(found.map((e) => e.name), ["WIN of NY", "WIN CA"]);
});
