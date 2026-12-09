import assert from "node:assert/strict";
import test from "node:test";
import { challenge } from "../src/domain";
import { checkWebsite, verifyWebsite, websiteChallenge } from "../src/website";

const org = "0x" + "ab".repeat(20);
function web(t: test.TestContext, page: () => string, txt: () => string[] = () => [], finalUrl?: string) {
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const u = String(url);
    if (u.startsWith("https://cloudflare-dns.com/"))
      return Response.json({ Status: 0, Answer: txt().map((v) => ({ type: 16, data: JSON.stringify(v) })) });
    if (u === "https://example.org/") {
      const res = new Response(page(), { headers: { "content-type": "text/html" } });
      Object.defineProperty(res, "url", { value: finalUrl ?? u });
      return res;
    }
    return new Response("", { status: 404 });
  });
}

test("a meta tag on the home page proves the website", async (t) => {
  const { meta } = await websiteChallenge(org, "example.org");
  web(t, () => `<html><head><title>Home | Example Ministries</title>${meta}</head></html>`);
  const r = await checkWebsite(org, "example.org");
  assert.equal(r.verified, true);
  if (!r.verified) return;
  assert.deepEqual(r.claims, {
    url: "https://example.org/", domain: "example.org", websiteType: "organization website", siteName: "Example Ministries",
    verificationMethod: "HtmlMetaTag",
  });
  await verifyWebsite(org, { type: "WebsiteCredential", statement: r.statement, claims: r.claims });
  // The tag proves the site for this organization only.
  await assert.rejects(
    verifyWebsite("0x" + "cd".repeat(20), { type: "WebsiteCredential", statement: r.statement, claims: r.claims }),
    (e: any) => e.status === 409,
  );
});

test("the Domain badge's DNS record also proves the website; a missing proof or an offsite redirect does not", async (t) => {
  const { recordValue } = await challenge(org, "example.org");
  let txt: string[] = [];
  let final: string | undefined;
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const u = String(url);
    if (u.startsWith("https://cloudflare-dns.com/")) return Response.json({ Status: 0, Answer: txt.map((v) => ({ type: 16, data: JSON.stringify(v) })) });
    const res = new Response("<title>Example</title>", { headers: { "content-type": "text/html" } });
    Object.defineProperty(res, "url", { value: final ?? u });
    return res;
  });
  assert.equal((await checkWebsite(org, "example.org")).verified, false);
  txt = [recordValue];
  const r = await checkWebsite(org, "example.org");
  assert.equal(r.verified && r.claims.verificationMethod, "DnsTxtRecord");
  final = "https://parked-domains.example/";
  const off = await checkWebsite(org, "example.org");
  assert.equal(off.verified, false);
  assert.match(!off.verified ? off.reason : "", /did not load/);
});
