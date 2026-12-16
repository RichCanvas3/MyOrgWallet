import assert from "node:assert/strict";
import test from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { adminStatus, adminOrganizations, type AdminEnv } from "../src/admin";
import { home, owner } from "../src/authority";
import app from "../src/index";

const who = { address: owner, token: "home-token" };
const skill = "myorgwallet.admin.organizations";

test("A2A checks the signed MyOrgWallet session and current stewardship before every admin action", async (t) => {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const key = { ...await exportJWK(publicKey), kid: "test", alg: "ES256" };
  const token = (aud: string) => new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: "test", typ: "JWT" })
    .setIssuer(home).setSubject("eip155:34348:" + who.address).setAudience(aud)
    .setExpirationTime("1h").sign(privateKey);
  const wallet = await token("myorgwallet");
  let admin = false, checks = 0;
  t.mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url) === home + "/jwks") return Response.json({ keys: [key] });
    assert.equal(String(url), home + "/connect/related-orgs?view=myorgwallet-admin");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + wallet);
    checks++;
    return Response.json({ person: who.address, admin });
  });
  const calls: unknown[] = [];
  const env = {
    SOS_DIRECTORY: {
      async browse(query: object) { calls.push(query); return { candidates: [], next: null }; },
      async filters(query: object) { calls.push(["filters", query]); return { total: 0, groups: [], sources: {}, states: {} }; },
      async profile(ref: string, name: string) { calls.push([ref, name]); return { organization: { ref } }; },
    },
    SOS_LOOKUP: { async fetch(req: Request) {
      const { params } = await req.json() as { params: unknown };
      calls.push(params);
      return Response.json({ result: { structuredContent: { candidates: [] } } });
    } },
  };
  const request = (data: object, bearer = wallet) => app.request("/a2a", {
    method: "POST", headers: { authorization: "Bearer " + bearer, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: {
      message: { role: "ROLE_USER", parts: [{ data: { skill, admin: true, relationship: "steward", ...data } }] },
    } }),
  }, env);
  const browse = { action: "browse", state: "FL", source: "business", cursor: "position", filters: { form: "llc" } };
  const filters = { action: "filters", filters: { cause: "P" } };
  const search = { action: "search", state: "NY", name: " Example ", limit: 800, jurisdiction: "US-CO" };
  const profile = { action: "profile", ref: "RA000628:123", name: "Example" };
  assert.equal((await request(browse, await token("saltexchange"))).status, 401);
  assert.equal((await request(browse, "")).status, 401);
  assert.equal(checks, 0);
  for (const input of [browse, filters, search, profile]) assert.equal((await request(input)).status, 403);
  assert.deepEqual(calls, []);
  admin = true;
  const status = await request({ skill: "myorgwallet.admin.status" });
  assert.equal(status.status, 200);
  assert.equal((await status.json() as any).result.message.parts[0].data.admin, true);
  for (const input of [browse, filters, search, profile]) assert.equal((await request(input)).status, 200);
  admin = false;
  assert.equal((await request(profile)).status, 403);
  assert.equal(checks, 10);
  assert.deepEqual(calls, [
    { state: "FL", source: "business", cursor: "position", name: undefined, filters: { form: "llc" } },
    ["filters", { state: undefined, source: undefined, cursor: undefined, name: undefined, filters: { cause: "P" } }],
    { name: "organization.search", arguments: { name: "Example", jurisdiction: "US-NY", limit: 50 } },
    ["RA000628:123", "Example"],
  ]);
});

test("unverified, incorrect or unavailable answers from Home never give admin access", async (t) => {
  let response: Response;
  t.mock.method(globalThis, "fetch", async () => response);
  for (const body of [{ admin: true }, { person: who.address, admin: "true" }, { person: "other", admin: true }, null]) {
    response = Response.json(body);
    await assert.rejects(adminStatus(who), { status: 503 });
  }
  response = new Response("", { status: 401 });
  await assert.rejects(adminStatus(who), { status: 401 });
  response = new Response("", { status: 500 });
  await assert.rejects(adminStatus(who), { status: 503 });
});

test("admin actions reject unsupported filters and arbitrary tools before contacting the registry", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ person: who.address, admin: true }));
  for (const args of [
    { action: "browse", state: "ZZ" }, { action: "browse", source: "constructor" }, { action: "browse", cursor: 1 },
    { action: "browse", filters: { name: "x" } }, { action: "browse", filters: ["llc"] }, { action: "filters", filters: { form: 1 } },
    { action: "search", name: "ab", state: "CA" }, { action: "search", name: "test" },
    { action: "search", name: "x".repeat(201), state: "FL" }, { action: "profile", ref: "" },
    { action: "organization.readPublicSource" },
  ]) await assert.rejects(adminOrganizations({} as AdminEnv, who, args), { status: 400 });
});
