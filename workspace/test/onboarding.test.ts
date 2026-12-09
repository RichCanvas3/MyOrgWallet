import assert from "node:assert/strict";
import test from "node:test";
import { hostOf, nextStep, readSite, workDomain } from "../src/onboarding";
import { registrationClaims, registrationDraft, verifyStateRegistration } from "../src/registration";

const resolved = {
  ref: "RA000599:19871088654",
  legalName: "THE DENVER RESCUE MISSION",
  entityType: "nonprofit corporation",
  jurisdictionOfFormation: "CO",
  formed: "1928-10-18",
  legalStatus: { status: "Good Standing" },
  principalAddress: "6100 Smith Rd, Denver, CO 80216, US",
  identifiers: [
    { scheme: "sos", value: "19871088654", evidence: "ev1" },
    { scheme: "ein", value: "84-6038762", evidence: "ev2" },
  ],
  registrations: [{ kind: "business", authority: "RA000599", authorityName: "Colorado Secretary of State", localId: "19871088654", evidence: "ev1" }],
  evidence: [
    { id: "ev1", confidence: "authoritative", sourceUpdated: "2026-10-08T16:20:44.881Z" },
    { id: "ev2", confidence: "authoritative" },
  ],
};
const candidate = (ref: string, name: string, status = "Good Standing") => ({
  ref, name, status, entityType: "nonprofit corporation", formed: null, address: null, ein: null, source: "Colorado Secretary of State",
});
function fakeSos(search: (name: string) => object[], org = resolved) {
  const calls: any[] = [];
  return {
    calls,
    async fetch(req: Request) {
      const { params } = (await req.json()) as any;
      calls.push(params);
      const result =
        params.name === "organization.search" ? { candidates: search(params.arguments.name) } : params.name === "organization.resolve" ? org : {};
      return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: result } });
    },
  };
}
const site = `<html><head><title>Home | Denver Rescue Mission</title>
<meta property="og:site_name" content="Denver Rescue Mission">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"DRM"},
{"@type":"NGO","legalName":"The Denver Rescue Mission","address":{"addressRegion":"CO"},"sameAs":["https://www.linkedin.com/company/drm"]}]}</script>
</head><body>…</body></html>`;
const siteFetch = (async (url: string | URL) =>
  String(url) === "https://denverrescuemission.org/"
    ? new Response(site, { headers: { "content-type": "text/html; charset=utf-8" } })
    : new Response("no", { status: 404 })) as typeof fetch;

test("hosts and work domains", () => {
  assert.equal(hostOf("https://www.Example.org/about"), "example.org");
  assert.equal(hostOf("pat@richcanvas.io"), "richcanvas.io");
  assert.equal(hostOf("http://10.0.0.1/"), undefined);
  assert.equal(hostOf("not a site"), undefined);
  assert.equal(workDomain("pat@gmail.com"), undefined);
  assert.equal(workDomain("pat@denverrescuemission.org"), "denverrescuemission.org");
});

test("a website's schema.org data, site name and title give the organization's names and state", () => {
  const facts = readSite("denverrescuemission.org", site);
  assert.deepEqual(facts.names, ["The Denver Rescue Mission", "Denver Rescue Mission", "denverrescuemission"]);
  assert.equal(facts.region, "CO");
  assert.deepEqual(facts.sameAs, ["https://www.linkedin.com/company/drm"]);
});

test("onboarding starts with an email badge", async () => {
  const step = await nextStep(fakeSos(() => []), { badges: [] });
  assert.equal(step.step, "email");
  assert.deepEqual(step.actions, [{ kind: "badge", badge: "email", label: "Add email badge" }]);
});

test("a personal address leads to asking for the website", async () => {
  const step = await nextStep(fakeSos(() => []), { badges: [{ type: "EmailCredential", display: "pat@gmail.com" }] });
  assert.equal(step.step, "website");
  assert.match(step.say, /personal address/);
});

test("a work email's domain leads through the website to the registration", async () => {
  const sos = fakeSos((name) =>
    name === "The Denver Rescue Mission"
      ? [candidate("RA000599:19871088654", "THE DENVER RESCUE MISSION"), candidate("RA000599:2", "DENVER RESCUE MISSION THRIFT", "Delinquent")]
      : [],
  );
  const step = await nextStep(
    sos,
    {
      badges: [{ type: "EmailCredential", display: "pat@denverrescuemission.org" }],
      organization: { name: "Denver Rescue Mission", relationship: "steward", badges: [] },
    },
    siteFetch,
  );
  assert.equal(step.step, "choose-registration");
  assert.deepEqual(step.facts, { email: "pat@denverrescuemission.org", domain: "denverrescuemission.org", region: "CO", siteName: "The Denver Rescue Mission" });
  assert.equal(step.candidates![0].ref, "RA000599:19871088654");
  assert.deepEqual(step.actions[0], { kind: "registration", ref: "RA000599:19871088654", label: "THE DENVER RESCUE MISSION" });
  assert.match(step.say, /your email domain, denverrescuemission\.org/);
});

test("without a stewarded organization, the person is asked to choose one first", async () => {
  const sos = fakeSos(() => [candidate("RA000599:1", "ACME")]);
  const step = await nextStep(sos, { badges: [{ type: "EmailCredential", display: "a@b.com" }], website: "acme.com" }, siteFetch);
  assert.equal(step.actions[0].kind, "choose-organization");
});

test("another state's website is reported, not searched in Colorado", async () => {
  const tx = (async () => new Response(`<script type="application/ld+json">{"@type":"Organization","name":"Lone Star","address":{"addressRegion":"TX"}}</script>`, { headers: { "content-type": "text/html" } })) as typeof fetch;
  const step = await nextStep(fakeSos(() => []), { badges: [{ type: "EmailCredential", display: "a@lonestar.org" }] }, tx);
  assert.equal(step.step, "organization");
  assert.match(step.say, /TX/);
});

test("with the State registration badge, the remaining personal badges come next", async () => {
  const step = await nextStep(fakeSos(() => []), {
    badges: [{ type: "EmailCredential", display: "a@b.org" }, { type: "SocialAccountCredential", platform: "LinkedIn" }],
    organization: { name: "Acme", relationship: "steward", badges: [{ type: "StateRegistrationCredential" }, { type: "DomainRegistrationCredential" }, { type: "WebsiteCredential" }, { type: "EmailCredential" }] },
  });
  assert.equal(step.step, "personal");
  assert.deepEqual(step.actions.map((a: any) => a.badge), ["google"]);
});

test("registration drafts carry registry facts; the issuer rejects anything that differs", async () => {
  const draft = await registrationDraft(fakeSos(() => []), { ref: "RA000599:19871088654" });
  assert.deepEqual(draft.claims, {
    name: "THE DENVER RESCUE MISSION", registrationNumber: "19871088654", registrationAuthority: "RA000599", jurisdiction: "US-CO",
    status: "Good Standing", entityType: "nonprofit corporation", formationDate: "1928-10-18",
    address: "6100 Smith Rd, Denver, CO 80216, US", ein: "84-6038762", asOf: "2026-10-08", verificationMethod: "SecretaryOfStateRecord",
  });
  assert.equal(draft.display, "19871088654 · Good Standing · EIN 84-6038762");
  const ok = { type: "StateRegistrationCredential", statement: draft.statement, claims: draft.claims };
  await verifyStateRegistration(fakeSos(() => []), ok);
  await assert.rejects(
    verifyStateRegistration(fakeSos(() => []), { ...ok, claims: { ...draft.claims, status: "Delinquent" } }),
    (e: any) => e.status === 409 && /status/.test(e.message),
  );
  await assert.rejects(verifyStateRegistration(fakeSos(() => []), { ...ok, statement: "Something else" }), (e: any) => e.status === 409);
  // A name-matched EIN is a lead, not a signed claim.
  const probable = { ...resolved, evidence: [resolved.evidence[0], { id: "ev2", confidence: "probable" }] };
  assert.equal(registrationClaims(probable).claims.ein, undefined);
  // A holder's own statement is not checked against the registry.
  await verifyStateRegistration(undefined, { type: "StateRegistrationCredential", statement: "x", claims: {} });
  await assert.rejects(registrationDraft(fakeSos(() => []), { ref: "ein:1" }), (e: any) => e.status === 400);
});

test("after the State registration, the Domain badge comes next, with the work email's domain", async () => {
  const step = await nextStep(fakeSos(() => []), {
    badges: [{ type: "EmailCredential", display: "pat@richcanvas.io" }],
    organization: { name: "Richcanvas", relationship: "steward", badges: [{ type: "StateRegistrationCredential" }] },
  });
  assert.equal(step.step, "domain");
  assert.deepEqual(step.actions, [{ kind: "domain", domain: "richcanvas.io", label: "Add domain badge" }]);
});

test("a proven domain leads to the website, then the organization's email", async () => {
  const org = (badges: object[]) => ({ name: "Richcanvas", relationship: "steward", badges });
  const base = [{ type: "StateRegistrationCredential" }, { type: "DomainRegistrationCredential", display: "richcanvas.io" }];
  const web = await nextStep(fakeSos(() => []), { badges: [{ type: "EmailCredential", display: "a@gmail.com" }], organization: org(base) });
  assert.deepEqual(web.actions, [{ kind: "org-website", url: "richcanvas.io", label: "Add website badge" }]);
  const mail = await nextStep(fakeSos(() => []), {
    badges: [{ type: "EmailCredential", display: "a@gmail.com" }],
    organization: org([...base, { type: "WebsiteCredential" }]),
  });
  assert.deepEqual(mail.actions, [{ kind: "org-email", email: "info@richcanvas.io", label: "Add organization email badge" }]);
});
