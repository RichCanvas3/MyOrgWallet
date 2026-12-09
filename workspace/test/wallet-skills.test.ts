import assert from "node:assert/strict";
import test from "node:test";
import { confirmEmailBadge, listOrganizations, prepareBadge, readBalance } from "../src/wallet-skills";

const person = "0x" + "1".repeat(40);
function mockFetch(t: test.TestContext, reply: (url: string, init?: RequestInit) => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return reply(url, init);
  });
  return calls;
}

test("organizations keep stewards and members once, never the person", async (t) => {
  const steward = "0x" + "2".repeat(40), member = "0x" + "3".repeat(40);
  const calls = mockFetch(t, () =>
    Response.json({
      orgs: [
        { orgAgent: steward.toUpperCase().replace("0X", "0x"), orgName: "steward.org", relationship: "steward" },
        { orgAgent: steward, orgName: "duplicate", relationship: "member" },
        { orgAgent: member, displayName: "Member Org", orgName: "member.org", relationship: "member" },
        { orgAgent: person, orgName: "self", relationship: "steward" },
        { orgAgent: "0x" + "4".repeat(40), orgName: "viewer", relationship: "viewer" },
      ],
    }),
  );
  assert.deepEqual(await listOrganizations("home-token", person), [
    { address: steward, name: "steward.org", relationship: "steward" },
    { address: member, name: "Member Org", relationship: "member" },
  ]);
  assert.equal(calls[0].url, "https://www.faithnet.me/connect/related-orgs?view=governing-organizations");
  assert.equal((calls[0].init?.headers as Record<string, string>).authorization, "Bearer home-token");
});

test("badge preparation asks Home's endpoint for that provider and checks the person", async (t) => {
  const state = "badge-" + crypto.randomUUID();
  const calls = mockFetch(t, () => Response.json({ state, person }));
  assert.deepEqual(await prepareBadge("home-token", person, "google"), { provider: "google", state, person });
  assert.deepEqual(await prepareBadge("home-token", person, "linkedin"), { provider: "linkedin", state, person });
  assert.equal(calls[0].url, "https://www.faithnet.me/connect/account-badge");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { provider: "google", action: "prepare" });
  assert.equal(calls[1].url, "https://www.faithnet.me/connect/linkedin");
  await assert.rejects(prepareBadge("home-token", person, "github"), /Choose LinkedIn, Google or email/);
  await assert.rejects(prepareBadge("home-token", "0x" + "9".repeat(40), "google"), /did not match/);
});

test("badge preparation passes Home's refusal through", async (t) => {
  mockFetch(t, () => Response.json({ error: "Google badges are unavailable." }, { status: 503 }));
  await assert.rejects(prepareBadge("home-token", person, "google"), (e: Error & { status?: number }) =>
    e.message === "Google badges are unavailable." && e.status === 503);
});

test("balance is read with the endpoint's chain token", async (t) => {
  const calls = mockFetch(t, () => Response.json({ jsonrpc: "2.0", id: 1, result: "0xde0b6b3a7640000" }));
  assert.equal(await readBalance("chain-token", person), "1000000000000000000");
  assert.equal((calls[0].init?.headers as Record<string, string>).authorization, "Bearer chain-token");
  await assert.rejects(readBalance("", person), /cannot read/);
});

test("email badges carry the address to Home and relay the code", async (t) => {
  const state = "badge-" + crypto.randomUUID();
  const calls = mockFetch(t, (url, init) =>
    JSON.parse(String(init?.body)).action === "prepare"
      ? Response.json({ state, person, delivery: "sent" })
      : Response.json({ ok: true }),
  );
  assert.deepEqual(await prepareBadge("home-token", person, "email", "me@example.test"), {
    provider: "email", state, person, delivery: "sent",
  });
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), {
    provider: "email", action: "prepare", email: "me@example.test",
  });
  assert.deepEqual(await confirmEmailBadge("home-token", state, " 123456 "), { state, verified: true });
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), {
    provider: "email", action: "confirm", state, code: "123456",
  });
  await assert.rejects(confirmEmailBadge("home-token", state, "12"), /6-digit/);
  await assert.rejects(prepareBadge("home-token", person, "email"), /valid email/);
});
