import assert from "node:assert/strict";
import test from "node:test";
import { challenge, checkDomain, normalizeDomain, verifyDomainRegistration } from "../src/domain";

const org = "0x" + "ab".repeat(20);
function dns(t: test.TestContext, txt: () => string[], rdap: object | null = { events: [{ eventAction: "registration", eventDate: "2020-08-20T00:00:00Z" }], entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Example Registrar"]]] }] }) {
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const u = String(url);
    if (u.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Status: 0, Answer: txt().map((v) => ({ type: 16, data: JSON.stringify(v) })) });
    if (u.startsWith("https://rdap.org/")) return rdap ? Response.json(rdap) : new Response("", { status: 404 });
    if (u === "https://example.org/") {
      const res = new Response("<title>Home | Example Ministries</title>", { headers: { "content-type": "text/html" } });
      Object.defineProperty(res, "url", { value: u });
      return res;
    }
    if (u === "https://www.example.org/") return new Response("", { status: 404 });
    throw Error("unexpected " + u);
  });
}

test("the record is derived from the organization and domain", async () => {
  const a = await challenge(org, "example.org");
  assert.equal(a.recordName, "_myorgwallet.example.org");
  assert.match(a.recordValue, /^myorgwallet-verification=[0-9a-f]{32}$/);
  assert.notEqual(a.recordValue, (await challenge("0x" + "cd".repeat(20), "example.org")).recordValue);
  assert.equal(normalizeDomain("https://www.Example.org/x"), "example.org");
  assert.throws(() => normalizeDomain("pat@example.org"), (e: any) => e.status === 400);
});

test("a published record gives the badge; the issuer re-checks it and the public records", async (t) => {
  const { recordValue } = await challenge(org, "example.org");
  let records = ["v=spf1 -all"];
  dns(t, () => records);
  assert.equal((await checkDomain(org, "example.org")).verified, false);
  records = ["other", recordValue];
  const ok = await checkDomain(org, "example.org");
  assert.equal(ok.verified, true);
  if (!ok.verified) return;
  assert.deepEqual(ok.claims, {
    domain: "example.org", recordName: "_myorgwallet.example.org", creationDate: "2020-08-20",
    registrar: "Example Registrar", url: "https://example.org/", siteName: "Example Ministries", verificationMethod: "DnsTxtRecord",
  });
  assert.equal(ok.display, "example.org · Example Ministries · registered 2020-08-20");
  assert.match(ok.statement, /Its website https:\/\/example\.org\/ \("Example Ministries"\) loads over HTTPS\.$/);
  const draft = { type: "DomainRegistrationCredential", statement: ok.statement, claims: ok.claims };
  await verifyDomainRegistration(org, draft);
  // Another organization cannot use this organization's record.
  await assert.rejects(verifyDomainRegistration("0x" + "cd".repeat(20), draft), (e: any) => e.status === 409);
  await assert.rejects(verifyDomainRegistration(org, { ...draft, claims: { ...ok.claims, domain: "other.org" } }), (e: any) => e.status === 409);
  records = [];
  await assert.rejects(verifyDomainRegistration(org, draft), (e: any) => e.status === 409 && /no longer/.test(e.message));
});
