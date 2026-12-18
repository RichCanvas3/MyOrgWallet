import assert from "node:assert/strict";
import test from "node:test";
import { findOrganization, FIND_MODEL } from "../src/find";

const claim = (value: unknown) => [{ rank: "normal", mainsnak: { datavalue: { value } } }];
const items: Record<string, object> = {
  Q1: { labels: { en: { value: "International Committee of the Red Cross" } }, claims: { P159: claim({ id: "Q71" }), P17: claim({ id: "Q39" }), P856: claim("https://www.icrc.org/"), P1297: claim("98-6001029"), P31: claim({ id: "Q9" }) } },
  Q2: { labels: { en: { value: "Red Cross building in Geneva" } }, claims: { P17: claim({ id: "Q39" }) } },
  Q71: { labels: { en: { value: "Geneva" } } }, Q39: { labels: { en: { value: "Switzerland" } }, claims: { P297: claim("CH") } }, Q9: { labels: { en: { value: "humanitarian organization" } } },
};
async function directories(url: string | URL) {
  const at = new URL(url);
  if (at.hostname === "api.gleif.org") return Response.json({ data: [{ attributes: { lei: "L1", entity: { legalName: { name: "Fondation X" }, legalAddress: { city: "Genève", country: "CH", region: "CH-GE" }, status: "ACTIVE" } } }] });
  if (at.searchParams.get("action") === "wbsearchentities") return Response.json({ search: [{ id: "Q1" }, { id: "Q2" }] });
  return Response.json({ entities: Object.fromEntries(at.searchParams.get("ids")!.split("|").map((id) => [id, items[id]])) });
}
const match = (m: object) => ({ record: "", name: "X", kind: "Nonprofit", country: "", region: "", city: "", website: "", pages: [], why: "Same name.", ...m });
const reply = (stop_reason: string, ...content: object[]) => ({ stop_reason, content }) as never;
const results = (...urls: string[]) => ({ type: "web_search_tool_result", content: urls.map((url) => ({ type: "web_search_result", url, title: "Page" })) });
const reported = (...matches: object[]) => ({ type: "tool_use", id: "t", name: "report_matches", input: { matches: matches.map(match) } });

test("without a Claude key, organizations from the directories are offered and the gap is stated", async (t) => {
  t.mock.method(globalThis, "fetch", directories);
  const { candidates, searched } = await findOrganization({}, "red cross");
  assert.deepEqual(candidates.map((c) => [c.name, c.address, c.key, c.ein]), [
    ["International Committee of the Red Cross", "Geneva, Switzerland", "wikidata:Q1", "98-6001029"], ["Fondation X", "Genève, Switzerland", "lei:L1", null]]);
  assert.deepEqual(candidates[0]!.place, { country: "CH", region: null, city: "Geneva" });
  assert.equal(searched.web, false);
  assert.match(searched.note!, /no Claude key/);
});

test("Haiku's matches count only with a record or a page its search returned behind them", async (t) => {
  t.mock.method(globalThis, "fetch", directories);
  const bodies: any[] = [], replies = [
    reply("pause_turn", results("https://www.icrc.org/en", "https://tearfund.org/about")),
    reply("tool_use", reported(
      { record: "R1", name: "International Committee of the Red Cross", kind: "International organization", country: "FR", city: "Paris" },
      { name: "Tearfund", country: "gb", city: "Teddington", website: "https://www.tearfund.org", pages: ["https://tearfund.org/about", "https://made-up.example/"] },
      { name: "Invented Org", country: "DE", pages: ["https://made-up.example/"] },
      { record: "R99", name: "No such record" },
      { name: "Elsewhere", country: "XX", region: "Nowhere", website: "https://phish.example", pages: ["https://www.icrc.org/en"] },
    )),
  ];
  const client = { messages: { async create(body: any) { bodies.push(structuredClone(body)); return replies.shift()!; } } };
  const { candidates, searched } = await findOrganization({}, "Red Cross", "Colorado", client);
  assert.deepEqual(searched, { web: true });
  assert.deepEqual(candidates.map((c) => [c.name, c.address, c.website, c.key]), [
    // The record's own place stands, whatever the model says.
    ["International Committee of the Red Cross", "Geneva, Switzerland", "https://www.icrc.org/", "wikidata:Q1"],
    ["Tearfund", "Teddington, United Kingdom", "https://www.tearfund.org/", "web:https://tearfund.org/about"],
    ["Elsewhere", null, null, "web:https://www.icrc.org/en"],
  ]);
  assert.deepEqual(candidates[1]!.sources, [{ title: "Page", url: "https://tearfund.org/about" }]);
  assert.equal(bodies[0].model, FIND_MODEL);
  assert.equal(bodies[0].messages.length, 1);
  assert.deepEqual(bodies[1].messages.map((m: any) => m.role), ["user", "assistant"]);
  assert.equal(JSON.parse(bodies[0].messages[0].content).lookedIn, "Colorado");
});

test("a model or directory that fails leaves what the others found", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (url: string | URL) => String(url).includes("wikidata") ? new Response("", { status: 429 }) : directories(url));
  for (const create of [async () => { throw Error("down"); }, async () => reply("refusal")]) {
    const { candidates, searched } = await findOrganization({}, "x org", undefined, { messages: { create } });
    assert.deepEqual(candidates.map((c) => c.key), ["lei:L1"]);
    assert.equal(searched.web, false);
    assert.match(searched.note!, /could not be searched.*Wikidata could not be read/);
  }
});
