import assert from "node:assert/strict";
import test from "node:test";

const store = new Map<string, string>();
(globalThis as any).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const { saveSession, clearSession } = await import("../../src/service/homeSession.ts");
const { callSkill, askWorkspace, agentUrl } = await import("../../src/service/workspaceAgent.ts");
const person = "0x" + "a".repeat(40);

function reply(t: test.TestContext, make: (body: any) => unknown, status = 200) {
  const calls: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, init, body });
    return Response.json(make(body), { status });
  });
  return calls;
}
const agent = (id: string, parts: unknown[], metadata?: unknown) => ({
  jsonrpc: "2.0", id, result: { message: { role: "ROLE_AGENT", messageId: "m", parts, metadata } },
});

test("skills go to the agent as A2A SendMessage with the Home ID token", async (t) => {
  saveSession({ idToken: "id-token", issuer: "https://www.faithnet.me", address: person as `0x${string}`, expires: Date.now() + 3600e3 });
  const calls = reply(t, (b) => agent(b.id, [{ data: { skill: "myorgwallet.badge.prepare", person, state: "badge-x" } }]));
  const data = await callSkill("myorgwallet.badge.prepare", { provider: "google" });
  assert.equal(data.state, "badge-x");
  assert.equal(calls[0].url, agentUrl + "/a2a");
  assert.equal(calls[0].init.headers.authorization, "Bearer id-token");
  assert.equal(calls[0].body.method, "SendMessage");
  assert.deepEqual(calls[0].body.params.message.parts, [{ data: { skill: "myorgwallet.badge.prepare", provider: "google" } }]);
});

test("a reply for another person or skill is refused", async (t) => {
  reply(t, (b) => agent(b.id, [{ data: { skill: "myorgwallet.badge.prepare", person: "0x" + "b".repeat(40) } }]));
  await assert.rejects(callSkill("myorgwallet.badge.prepare"), /invalid reply/);
});

test("agent errors keep their message and status", async (t) => {
  reply(t, (b) => ({ jsonrpc: "2.0", id: b.id, error: { code: -32001, message: "Connect at Home first." } }), 401);
  await assert.rejects(callSkill("myorgwallet.account.organizations"), (e: any) => e.status === 401 && /Connect at Home/.test(e.message));
});

test("questions name the selected organization and its reply source", async (t) => {
  const org = "0x" + "c".repeat(40);
  const calls = reply(t, (b) => agent(b.id, [{ text: "Hello" }], { sourceOrganization: org, sourceName: "Org" }));
  assert.deepEqual(await askWorkspace("Hi?", org), { answer: "Hello", sourceName: "Org" });
  assert.deepEqual(calls[0].body.params.message.metadata, { organization: org });
});

test("without a session nothing is sent", async () => {
  clearSession();
  await assert.rejects(callSkill("myorgwallet.account.balance"), /Connect to FaithNet first/);
});
