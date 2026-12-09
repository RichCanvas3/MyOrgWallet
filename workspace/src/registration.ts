// State registration badges: before the workspace signs one, every claim is checked again against the registry,
// so the credential says exactly what the Secretary of State (and, for the EIN, the IRS or state charity registry)
// lists today. The badge records that a steward linked the organization to this registration; the registry itself
// cannot show that the steward's organization is that business.
import { Failure } from "./authority";
import { organizationTool, type Fetcher } from "./sos";

export const registrationMethod = "SecretaryOfStateRecord";
type Draft = { type?: string; statement?: string; claims?: Record<string, string> };
type Resolved = {
  ref: string;
  legalName: string;
  entityType: string | null;
  jurisdictionOfFormation: string | null;
  formed: string | null;
  legalStatus: { status: string | null };
  principalAddress: string | null;
  identifiers: { scheme: string; value: string; evidence: string }[];
  registrations: { kind: string; authority: string; authorityName: string; localId: string; evidence: string }[];
  evidence: { id: string; confidence: string; sourceUpdated?: string | null }[];
};

/** The claims and statement a badge for this registration carries. The wallet and the issuer both build them here. */
export function registrationClaims(org: Resolved) {
  const business = org.registrations.find((r) => r.kind === "business");
  if (!business) throw new Failure(400, "Choose a Secretary of State business registration.");
  const evidence = (id: string) => org.evidence.find((e) => e.id === id);
  // Only an EIN the registry states for this record: a name match is a lead, not a fact to sign.
  const ein = org.identifiers.find((i) => i.scheme === "ein" && evidence(i.evidence)?.confidence === "authoritative");
  const claims: Record<string, string> = {
    name: org.legalName,
    registrationNumber: business.localId,
    registrationAuthority: business.authority,
    jurisdiction: "US-CO",
    status: org.legalStatus.status ?? "Unknown",
    ...(org.entityType && { entityType: org.entityType }),
    ...(org.formed && { formationDate: org.formed }),
    ...(org.principalAddress && { address: org.principalAddress.slice(0, 300) }),
    ...(ein && { ein: ein.value }),
    asOf: (evidence(business.evidence)?.sourceUpdated ?? "").slice(0, 10),
    verificationMethod: registrationMethod,
  };
  const statement =
    `${business.authorityName} lists ${org.legalName} as registration ${business.localId}, ` +
    `status ${claims.status}${ein ? ", EIN " + ein.value : ""}.`;
  return { claims, statement };
}

export async function verifyStateRegistration(sos: Fetcher | undefined, draft: Draft) {
  if (draft.type !== "StateRegistrationCredential") return;
  const claims = draft.claims ?? {};
  // A holder's own statement about a registration stays a statement; a verified badge is checked here.
  if (claims.verificationMethod !== registrationMethod) return;
  if (!sos) throw new Failure(503, "The organization registry is unavailable. Try again.");
  if (!/^RA\d{6}$/.test(claims.registrationAuthority ?? "") || !/^\d{1,20}$/.test(claims.registrationNumber ?? ""))
    throw new Failure(400, "Choose the registration again.");
  const org = (await organizationTool(sos, "organization.resolve", {
    ref: claims.registrationAuthority + ":" + claims.registrationNumber,
  })) as Resolved;
  const expected = registrationClaims(org);
  const differs = Object.keys({ ...expected.claims, ...claims }).filter((k) => expected.claims[k] !== claims[k]);
  if (differs.length || expected.statement !== draft.statement)
    throw new Failure(
      409,
      "The registry record has changed since you chose it (" + (differs.join(", ") || "statement") + "). Search again.",
    );
}

/** The State registration badge for a registry record: the claims and statement the issuer will check again. */
export async function registrationDraft(sos: Fetcher, input: Record<string, unknown>) {
  const ref = typeof input.ref === "string" ? input.ref.trim() : "";
  if (!/^RA\d{6}:\d{1,20}$/.test(ref)) throw new Failure(400, "Choose a Secretary of State registration.");
  const org = (await organizationTool(sos, "organization.resolve", { ref })) as Resolved;
  const { claims, statement } = registrationClaims(org);
  return {
    type: "StateRegistration",
    claims,
    statement,
    display: [claims.registrationNumber, claims.status, claims.ein && "EIN " + claims.ein].filter(Boolean).join(" · "),
  };
}
