import assert from "node:assert/strict";
import test from "node:test";
import { INTERNAL, mcpResponse } from "../src/index";
import { search, type Deps } from "../src/search";

const lookup = (tools: Record<string, object>, calls: string[] = []) => ({
  async fetch(_url: RequestInfo | URL, init?: RequestInit) {
    const { name, arguments: args } = JSON.parse(String(init!.body)).params;
    calls.push(name + " " + JSON.stringify(args));
    return tools[name] ? Response.json({ result: { structuredContent: tools[name] } }) : Response.json({ result: { isError: true, content: [{ text: "no such tool" }] } });
  },
});
const lists = {
  "organization.findNonprofits": { organizations: [{ name: "JUNIPER YOUTH ALLIANCE", city: "DENVER", state: "CO", ein: "84-0000009", ntee: "I21" }] },
  "organization.search": { candidates: [{ ref: "RA000599:20201234567", name: "Juniper Youth Alliance" }] },
};
const engines = (seen: string[], answers: { brave?: Response | Error; google?: Response | Error; page?: Response }) =>
  (async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = String(url);
    seen.push(u);
    const give = (v: Response | Error | undefined) => { if (v instanceof Error) throw v; return v ?? new Response("", { status: 500 }); };
    if (u.startsWith("https://api.search.brave.com/")) {
      assert.equal((init!.headers as Record<string, string>)["x-subscription-token"], "b");
      return give(answers.brave);
    }
    if (u.startsWith("https://www.googleapis.com/")) return give(answers.google);
    return give(answers.page);
  }) as typeof fetch;
const braveHit = () => Response.json({ web: { results: [{ title: "Our board", url: "https://juniper.example/board", description: "Officers" }, { title: "Insecure", url: "http://x.example/" }] } });
const googleHit = () => Response.json({ searchInformation: {}, items: [{ title: "Staff", link: "https://juniper.example/staff", snippet: "People" }] });

test("organizations by place and kind go to public records, and to the web only when it may be searched", async () => {
  const calls: string[] = [], seen: string[] = [];
  const deps: Deps = { lookup: lookup(lists, calls), braveKey: "b", fetch: engines(seen, { brave: braveHit() }) };
  const out = await search(deps, { query: "juniper", city: "Denver", state: "co", ntee: "I", limit: 10, web: false });
  assert.equal(out.kind, "organization");
  assert.deepEqual(calls.sort(), [
    'organization.findNonprofits {"state":"CO","city":"Denver","ntee":"I","keyword":"juniper","limit":10}',
    'organization.search {"name":"juniper","jurisdiction":"US-CO","limit":10}',
  ]);
  assert.equal(seen.length, 0);
  assert.equal(out.nonprofits.length, 1);
  assert.equal(out.registrations.length, 1);
  assert.deepEqual(out.sources.map((s) => [s.id, s.provider, s.status]), [
    ["records.nonprofits", "SOS Lookup MCP", "ok"], ["records.registrations", "SOS Lookup MCP", "ok"], ["web", null, "skipped"],
  ]);

  const withWeb = await search({ ...deps, fetch: engines(seen, { brave: braveHit() }) }, { city: "Denver", state: "CO" });
  assert.match(seen[0]!, /q=nonprofit\+organizations\+nonprofit\+Denver\+CO/);
  assert.deepEqual(withWeb.web, [{ title: "Our board", url: "https://juniper.example/board", description: "Officers" }]);
  assert.equal(withWeb.sources.find((s) => s.id === "records.registrations")!.detail, "not searched (it needs keywords from the name)");
});

test("a free-text or person query goes to the web: Brave first, then Google", async () => {
  const calls: string[] = [], seen: string[] = [];
  const both = { lookup: lookup(lists, calls), braveKey: "b", googleKey: "g", googleEngine: "cx" };
  const viaBrave = await search({ ...both, fetch: engines(seen, { brave: braveHit() }) }, { query: '"Juniper House" Denver CO leadership' });
  assert.equal(viaBrave.kind, "any");
  assert.equal(calls.length, 0);
  assert.deepEqual(viaBrave.sources.map((s) => [s.id, s.provider, s.status]), [
    ["records.nonprofits", null, "skipped"], ["records.registrations", null, "skipped"], ["web", "Brave Search", "ok"],
  ]);
  assert.equal(seen.length, 1);

  const fallen = await search({ ...both, fetch: engines(seen, { brave: new Error("offline"), google: googleHit() }) }, { query: "Jane Doe Juniper House", kind: "person" });
  assert.deepEqual(fallen.web, [{ title: "Staff", url: "https://juniper.example/staff", description: "People" }]);
  assert.equal(fallen.sources.at(-1)!.provider, "Google Programmable Search");
  assert.match(fallen.sources.at(-1)!.detail, /Brave Search unavailable \(offline\) · Google Programmable Search: 1 found/);

  const empty = await search({ ...both, fetch: engines(seen, { brave: Response.json({ query: {}, }), google: Response.json({ searchInformation: {} }) }) }, { query: "nothing here" });
  assert.equal(empty.sources.at(-1)!.status, "empty");
  const none = await search({ lookup: both.lookup }, { query: "nothing here" });
  assert.deepEqual([none.sources.at(-1)!.status, none.sources.at(-1)!.detail], ["unavailable", "not configured"]);
});

test("a named official page is read once, with no redirect followed, and only on a public https host", async () => {
  const seen: string[] = [];
  const out = await search({ fetch: engines(seen, { page: new Response("<h1>Staff</h1>") }) }, { pages: ["https://juniper.example.org/staff"] });
  assert.deepEqual(out.pages, [{ url: "https://juniper.example.org/staff", outcome: "ok", body: "<h1>Staff</h1>" }]);
  assert.deepEqual(seen, ["https://juniper.example.org/staff"]);
  const gone = await search({ fetch: engines(seen, { page: new Response("", { status: 404 }) }) }, { pages: ["https://juniper.example.org/x"] });
  assert.equal(gone.pages[0]!.outcome, "not_found_in_source");
  for (const bad of ["http://juniper.example.org/", "https://10.0.0.1/", "https://localhost/", "https://vault.internal/x", "https://a.example.org:8443/", "https://u:p@a.example.org/"])
    await assert.rejects(search({}, { pages: [bad] }), /public host name/);
  await assert.rejects(search({}, {}), /Give a query/);
});

test("the tool is listed anywhere and called only over the service binding", async () => {
  const post = (host: string, body: object) =>
    mcpResponse(new Request("https://" + host + "/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }) }), {}).then((r) => r.json() as Promise<any>);
  assert.equal((await post("people-org-search-mcp.faithnet.ai", { method: "initialize" })).result.serverInfo.title, "People & Organization Search MCP");
  assert.deepEqual((await post("people-org-search-mcp.faithnet.ai", { method: "tools/list" })).result.tools.map((t: any) => t.name), ["search"]);
  const call = { method: "tools/call", params: { name: "search", arguments: { query: "juniper" } } };
  assert.equal((await post("people-org-search-mcp.faithnet.ai", call)).error.code, -32001);
  assert.equal((await post(INTERNAL, call)).result.structuredContent.kind, "any");
  assert.equal((await post(INTERNAL, { method: "tools/call", params: { name: "web.search", arguments: {} } })).error.code, -32602);
});
