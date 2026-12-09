import assert from "node:assert/strict";
import test from "node:test";
import { keccak256, toBytes } from "viem";
import { verifyValidatedRegistration } from "../src/registration";
import { normalName, vetOrganization } from "../src/vet";

const resolved = {
  ref: "RA000599:19871088654",
  legalName: "THE DENVER RESCUE MISSION",
  entityType: "nonprofit corporation",
  jurisdictionOfFormation: "CO",
  formed: "1928-10-18",
  legalStatus: { status: "Good Standing" },
  principalAddress: "6100 Smith Rd, Denver, CO 80216, US",
  identifiers: [{ scheme: "ein", value: "84-6038762", evidence: "ev2" }],
  registrations: [{ kind: "business", authority: "RA000599", authorityName: "Colorado Secretary of State", localId: "19871088654", evidence: "ev1" }],
  evidence: [
    { id: "ev1", confidence: "authoritative", sourceUpdated: "2026-12-01T16:20:44.881Z" },
    { id: "ev2", confidence: "authoritative" },
  ],
};
const people = [{ role: "Registered agent", name: "SMITH, PAT A." }, { role: "Director", name: "Lee Wong" }];
function fakeSos(org: object | null = resolved, listed: object[] = people) {
  return {
    async fetch(req: Request) {
      const { params } = (await req.json()) as any;
      if (params.name === "organization.resolve" && !org)
        return Response.json({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ text: "No such record." }] } });
      const result = params.name === "organization.resolve" ? org : params.name === "organization.getOfficers" ? { people: listed } : {};
      return Response.json({ jsonrpc: "2.0", id: 1, result: { structuredContent: result } });
    },
  };
}
const now = () => new Date("2026-12-09T12:00:00Z");
const ORG = "0x" + "a".repeat(40), PERSON = "0x" + "b".repeat(40), OTHER = "0x" + "c".repeat(40), ZERO = "0x" + "0".repeat(40);
const type = (t: string) => keccak256(toBytes("myorgwallet/" + t + "Credential"));
const att = (t: string, subject: string, party2 = ZERO, valid = true) => ({ uid: "0x" + t, type: type(t), issuer: subject, subject, party2, valid, block: 7 });
const outcome = (r: any, id: string) => r.checks.find((c: any) => c.id === id).outcome;
const ref = "RA000599:19871088654";

test("names compare without case, punctuation, a leading the, or company suffixes", () => {
  assert.equal(normalName("The Denver Rescue Mission, Inc."), normalName("DENVER RESCUE MISSION"));
  assert.notEqual(normalName("Denver Rescue"), normalName("Denver Rescue Mission"));
});

test("a matching organization, person and published attestations vet as strong", async () => {
  const r = await vetOrganization(fakeSos(), {
    ref, organization: { name: "Denver Rescue Mission", ein: "846038762", address: ORG }, person: { name: "Pat Smith", address: PERSON },
  }, { now, attestations: async () => [att("StateRegistration", ORG), att("DomainRegistration", ORG), att("SocialAccount", PERSON), att("OrganizationMembership", ORG, PERSON)] });
  assert.equal(r.verdict, "strong");
  assert.equal(r.score, 100);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.record!.people, people);
  assert.equal(r.record!.authorityName, "Colorado Secretary of State");
  assert.equal(r.claims!.verificationMethod, "SecretaryOfStateRecord");
  assert.match(r.checks.find((c) => c.id === "person-authority")!.detail, /Registered agent.*not authority/);
  assert.match(r.checks.find((c) => c.id === "registry-found")!.detail, /cannot show/);
  assert.deepEqual(r.attestations.person.map((a) => a.type), ["SocialAccount", "OrganizationMembership"]);
  assert.equal(r.attestations.organization.find((a) => a.type === "OrganizationMembership")!.party2, PERSON);
});

test("with nothing to compare, a good record is for review; unknowns count half", async () => {
  const r = await vetOrganization(fakeSos(), { ref }, { now });
  assert.equal(r.score, 73); // 45 for the registry checks that pass, half of the other 55
  assert.equal(r.verdict, "review");
  for (const id of ["name-match", "ein-match", "person-authority", "org-registration-published", "person-org-link"]) assert.equal(outcome(r, id), "unknown");
});

test("differences are issues in plain sentences", async () => {
  const stale = { ...resolved, legalStatus: { status: "Delinquent" }, evidence: [{ id: "ev1", confidence: "authoritative", sourceUpdated: "2026-06-01T00:00:00Z" }, resolved.evidence[1]] };
  const r = await vetOrganization(fakeSos(stale), { ref, organization: { name: "Mile High Shelter", ein: "11-1111111" }, person: { name: "Jo Doe" } }, { now });
  for (const id of ["status", "current", "name-match", "ein-match", "person-authority"]) assert.equal(outcome(r, id), "issue");
  assert.equal(r.verdict, "weak");
  assert.equal(r.issues.length, 5);
  assert.ok(r.issues.includes("The register lists other people for this organization, and Jo Doe is not among them."));
});

test("no listed people, an unreadable public registry and a link to someone else stay unknown", async () => {
  const none = await vetOrganization(fakeSos(resolved, []), { ref, organization: { address: ORG }, person: { name: "Pat Smith", address: PERSON } },
    { now, attestations: async () => { throw new Error("rpc down"); } });
  assert.equal(none.checks.find((c) => c.id === "person-authority")!.detail, "The register does not list people for this record.");
  for (const id of ["org-registration-published", "org-other-attestations", "person-attestations", "person-org-link"])
    assert.deepEqual([outcome(none, id), none.checks.find((c) => c.id === id)!.detail], ["unknown", "The public registry could not be read."]);
  const elsewhere = await vetOrganization(fakeSos(), { ref, organization: { address: ORG }, person: { address: PERSON } },
    { now, attestations: async () => [att("OrganizationMembership", ORG, OTHER), att("Email", PERSON, ZERO, false)] });
  assert.equal(outcome(elsewhere, "person-org-link"), "unknown");
  assert.match(elsewhere.checks.find((c) => c.id === "person-org-link")!.detail, /different account/);
  assert.equal(elsewhere.checks.find((c) => c.id === "person-attestations")!.detail, "The person has published nothing that identifies them.");
});

test("a registration the register does not hold scores nothing", async () => {
  const r = await vetOrganization(fakeSos(null), { ref }, { now });
  assert.deepEqual([r.score, r.verdict, r.record, r.checks.length], [0, "weak", null, 1]);
  await assert.rejects(vetOrganization(fakeSos(), { ref: "ein:1" }), (e: any) => e.status === 400);
});

test("a validated registration is checked against the registry again; the claim hash is optional", async () => {
  const claims = {
    name: "THE DENVER RESCUE MISSION", registrationNumber: "19871088654", registrationAuthority: "RA000599", jurisdiction: "US-CO", status: "Good Standing",
    asOf: "2026-12-01", verificationMethod: "ValidatedSecretaryOfStateRecord", validator: PERSON, validatorName: "Vera Vetter", validatedBy: "Salt Exchange",
  };
  const draft = (over: object = {}, t = "ValidatedRegistrationCredential") => ({ type: t, statement: "Validated.", claims: { ...claims, ...over } as Record<string, string> });
  await verifyValidatedRegistration(fakeSos(), draft());
  await verifyValidatedRegistration(fakeSos(), draft({ claimCredential: "0x" + "d".repeat(64) }));
  await assert.rejects(verifyValidatedRegistration(fakeSos(), draft({ claimCredential: "0x12" })), (e: any) => e.status === 400);
  await assert.rejects(verifyValidatedRegistration(fakeSos(), draft({ status: "Delinquent" })), (e: any) => e.status === 409 && /status/.test(e.message));
  await assert.rejects(verifyValidatedRegistration(fakeSos(), draft({ name: "Someone Else" })), (e: any) => e.status === 409);
  await assert.rejects(verifyValidatedRegistration(fakeSos(), draft({ validator: "nobody" })), (e: any) => e.status === 400);
  await assert.rejects(verifyValidatedRegistration(fakeSos(), draft({}, "StateRegistrationCredential")), (e: any) => e.status === 400);
  await assert.rejects(verifyValidatedRegistration(undefined, draft()), (e: any) => e.status === 503);
});
