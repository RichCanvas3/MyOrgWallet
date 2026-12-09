// AUTOMATED VETTING of an organization's Secretary of State registration (`myorgwallet.org.vet`).
//
// A read-only, deterministic comparison: no model is asked and nothing is issued. It reads the public registry record,
// the people that record lists, and the attestations the organization and the person have published on FaithNet, and
// reports each check in plain words with a score a human vetter can weigh. It never claims more than those sources
// show: the registry cannot show that an organization at FaithNet IS that business, a listing shows association and
// never authority to act, and a published attestation shows its type and hash, never what the private credential says.
import { Failure } from "./authority";
import { keccak256, toBytes } from "viem";
import { organizationTool, type Fetcher } from "./sos";
import { registrationClaims, type Resolved } from "./registration";

type Outcome = "pass" | "issue" | "unknown";
type Check = { id: string; label: string; outcome: Outcome; detail: string };
export type PublicRecord = { uid: string; type: string; issuer: string; subject: string; party2: string; valid: boolean; block?: number };
type Published = { uid: string; type: string; display: string; publishedAt: string | null; block?: number; party2?: string };

// THE WEIGHTS (they sum to 100). A pass earns the whole weight, an unknown half of it, an issue none: a record that
// resolves in good standing with nothing else known scores about 70 ("review"), and it takes matching details to reach
// "strong". The registry checks carry most of the weight because they are the only authoritative source here.
const WEIGHTS: Record<string, number> = {
  "registry-found": 20,
  status: 20,
  current: 5,
  "name-match": 15,
  "ein-match": 10,
  "person-authority": 10,
  "org-registration-published": 8,
  "org-other-attestations": 4,
  "person-attestations": 4,
  "person-org-link": 4,
};
const UNKNOWN_SHARE = 0.5;
const STRONG = 80, REVIEW = 50;
const CURRENT_DAYS = 45;

// Published attestation types are hashes of the wallet's own type names (the web app's `credentialFields`).
const TYPE_NAMES = ["Evidence", "OrganizationStatement", "IndividualIdentity", "OrganizationIdentity", "OrganizationMembership", "Agent",
  "IndividualAccount", "OrganizationAccount", "AccountDelegation", "SocialAccount", "DomainRegistration", "NameRegistration",
  "StateRegistration", "Email", "Website", "Insurance"];
const typeOf = new Map(TYPE_NAMES.map((t) => [keccak256(toBytes("myorgwallet/" + t + "Credential")) as string, t]));
const words = (t: string) => t.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().replace(/^./, (c) => c.toUpperCase());
const ZERO = "0x" + "0".repeat(40);
const ADDR = /^0x[0-9a-fA-F]{40}$/;

const SUFFIXES = new Set(["inc", "incorporated", "llc", "l3c", "corp", "corporation", "co", "company", "ltd", "limited", "nfp", "pbc", "pc", "lp", "llp"]);
/** A legal name for comparison: case, punctuation, a leading "the" and company suffixes do not count. */
export function normalName(name: string) {
  const parts = name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  while (parts.length > 1 && SUFFIXES.has(parts.at(-1)!)) parts.pop();
  if (parts.length > 1 && parts[0] === "the") parts.shift();
  return parts.join(" ");
}
/** A person's name for comparison: order, case, punctuation and single-letter initials do not count. */
const personKey = (name: string) =>
  name.toLowerCase().replace(/[^a-z ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !["jr", "sr", "ii", "iii", "mr", "mrs", "ms", "dr"].includes(w)).sort().join(" ");
const digits = (v: string) => v.replace(/\D/g, "");

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const address = (v: unknown) => (typeof v === "string" && ADDR.test(v) ? v.toLowerCase() : undefined);

export type VetDeps = {
  /** The public attestations naming any of these accounts. Absent, or failing: those checks are unknown. */
  attestations?: (accounts: string[]) => Promise<PublicRecord[]>;
  now?: () => Date;
};

export async function vetOrganization(sos: Fetcher | undefined, input: Record<string, unknown>, deps: VetDeps = {}) {
  const ref = typeof input.ref === "string" ? input.ref.trim() : "";
  if (!/^RA\d{6}:\d{1,20}$/.test(ref)) throw new Failure(400, "Choose a Secretary of State registration.");
  if (!sos) throw new Failure(503, "The organization registry is unavailable. Try again.");
  const organization = (input.organization ?? {}) as Record<string, unknown>;
  const person = (input.person ?? {}) as Record<string, unknown>;
  const orgName = str(organization.name, 200), orgEin = str(organization.ein, 20), orgAddress = address(organization.address);
  const personName = str(person.name, 120), personAddress = address(person.address);
  const checks: Check[] = [];
  const add = (id: string, label: string, outcome: Outcome, detail: string) => checks.push({ id, label, outcome, detail });

  let org: Resolved | null = null;
  try {
    org = (await organizationTool(sos, "organization.resolve", { ref })) as Resolved;
    if (!org?.legalName || !org.registrations?.some((r) => r.kind === "business")) org = null;
  } catch (e) {
    if (!(e instanceof Failure) || e.status !== 400) throw e;
  }
  if (!org) {
    add("registry-found", "The registration is in the public register", "issue", "The register has no business registration " + ref + ".");
    return { ref, record: null, claims: null, statement: null, attestations: { organization: [], person: [] }, score: 0, verdict: "weak" as const, checks, issues: [checks[0].detail] };
  }
  const { claims, statement } = registrationClaims(org);
  const business = org.registrations.find((r) => r.kind === "business")!;
  const listed = (await organizationTool(sos, "organization.getOfficers", { ref }).catch(() => null)) as { people?: unknown } | null;
  const people = (Array.isArray(listed?.people) ? listed!.people : [])
    .filter((p): p is { role: string; name: string } => !!p && typeof p.name === "string" && typeof p.role === "string")
    .slice(0, 50).map((p) => ({ role: p.role, name: p.name }));
  const record = {
    name: claims.name, registrationNumber: claims.registrationNumber, registrationAuthority: claims.registrationAuthority,
    authorityName: business.authorityName, jurisdiction: claims.jurisdiction, status: claims.status,
    entityType: claims.entityType ?? null, formationDate: claims.formationDate ?? null, address: claims.address ?? null,
    ein: claims.ein ?? null, asOf: claims.asOf || null, people,
  };

  add("registry-found", "The registration is in the public register", "pass",
    `${business.authorityName} lists ${record.name} as registration ${record.registrationNumber}. The register cannot show that an organization at FaithNet is this business.`);

  const status = record.status.toLowerCase();
  if (/good standing|^active$|^exists$/.test(status)) add("status", "The registration is in good standing", "pass", `The register gives the status as ${record.status}.`);
  else if (/delinquent|dissolved|withdrawn|revoked|expired|noncompliant|terminated|cancel|inactive|forfeit|suspend/.test(status))
    add("status", "The registration is in good standing", "issue", `The register gives the status as ${record.status}.`);
  else add("status", "The registration is in good standing", "unknown", `The register gives the status as ${record.status}, which this check cannot place.`);

  const age = record.asOf ? Math.floor(((deps.now?.() ?? new Date()).getTime() - Date.parse(record.asOf)) / 86400000) : NaN;
  if (!Number.isFinite(age)) add("current", "The register copy is recent", "unknown", "The register copy carries no date.");
  else if (age <= CURRENT_DAYS) add("current", "The register copy is recent", "pass", `The register copy is dated ${record.asOf}.`);
  else add("current", "The register copy is recent", "issue", `The register copy is dated ${record.asOf}, ${age} days ago. The record may have changed since.`);

  if (!orgName) add("name-match", "The organization’s name matches the legal name", "unknown", "No organization name was given to compare.");
  else if (normalName(orgName) === normalName(record.name)) add("name-match", "The organization’s name matches the legal name", "pass", `“${orgName}” matches the legal name ${record.name}.`);
  else if (normalName(record.name).includes(normalName(orgName)) || normalName(orgName).includes(normalName(record.name)))
    add("name-match", "The organization’s name matches the legal name", "unknown", `“${orgName}” is close to the legal name ${record.name}, but not the same.`);
  else add("name-match", "The organization’s name matches the legal name", "issue", `“${orgName}” differs from the legal name ${record.name}.`);

  if (!orgEin || !record.ein) add("ein-match", "The EIN matches the record", "unknown", !orgEin ? "No EIN was given to compare." : "The register states no authoritative EIN for this record.");
  else if (digits(orgEin) === digits(record.ein)) add("ein-match", "The EIN matches the record", "pass", `EIN ${record.ein} is the one the registry states for this record.`);
  else add("ein-match", "The EIN matches the record", "issue", `The EIN given, ${orgEin}, differs from ${record.ein}, which the registry states for this record.`);

  const role = personName ? people.find((p) => personKey(p.name) === personKey(personName) && personKey(personName)) : undefined;
  if (!personName) add("person-authority", "The person is listed for the organization", "unknown", "No person’s name was given to compare.");
  else if (!people.length) add("person-authority", "The person is listed for the organization", "unknown", "The register does not list people for this record.");
  else if (role) add("person-authority", "The person is listed for the organization", "pass", `The register lists ${role.name} as ${role.role}. A listing shows association, not authority to act for the organization.`);
  else add("person-authority", "The person is listed for the organization", "issue", `The register lists other people for this organization, and ${personName} is not among them.`);

  // What the organization and the person have published on FaithNet. A registry outage leaves these checks unknown.
  let records: PublicRecord[] | null = null;
  const accounts = [orgAddress, personAddress].filter((a): a is string => !!a);
  if (accounts.length && deps.attestations) records = await deps.attestations(accounts).then((r) => r.filter((x) => x.valid), () => null);
  const unreadable = accounts.length > 0 && records === null;
  const of = (account: string | undefined): Published[] =>
    !account || !records ? [] : records.filter((r) => [r.subject, r.issuer, r.party2].includes(account)).map((r) => {
      const type = typeOf.get(r.type) ?? "Unknown";
      return { uid: r.uid, type, display: type === "Unknown" ? "Attestation of an unrecognised type" : words(type), publishedAt: null,
        ...(r.block !== undefined && { block: r.block }), ...(r.party2 && r.party2 !== ZERO && { party2: r.party2 }) };
    });
  const attestations = { organization: of(orgAddress), person: of(personAddress) };
  const noRead = "The public registry could not be read.";
  const list = (rows: Published[]) => [...new Set(rows.map((r) => r.display.toLowerCase()))].join(", ");

  const registration = attestations.organization.filter((a) => a.type === "StateRegistration");
  if (!orgAddress) add("org-registration-published", "The organization published its state registration", "unknown", "No organization account was given to look up.");
  else if (unreadable) add("org-registration-published", "The organization published its state registration", "unknown", noRead);
  else if (registration.length) add("org-registration-published", "The organization published its state registration", "pass",
    "The organization has published a state registration attestation. The public registry shows its type and hash, not the registration number, so it cannot be compared with this record here.");
  else add("org-registration-published", "The organization published its state registration", "unknown", "The organization has not published a state registration attestation.");

  const other = attestations.organization.filter((a) => ["DomainRegistration", "Email", "Website"].includes(a.type));
  if (!orgAddress) add("org-other-attestations", "The organization published other attestations", "unknown", "No organization account was given to look up.");
  else if (unreadable) add("org-other-attestations", "The organization published other attestations", "unknown", noRead);
  else if (other.length) add("org-other-attestations", "The organization published other attestations", "pass", `The organization has published: ${list(other)}.`);
  else add("org-other-attestations", "The organization published other attestations", "unknown", "The organization has published no domain, website or email attestation.");

  const identity = attestations.person.filter((a) => ["SocialAccount", "Email", "IndividualIdentity", "IndividualAccount"].includes(a.type));
  if (!personAddress) add("person-attestations", "The person published identity attestations", "unknown", "No person’s account was given to look up.");
  else if (unreadable) add("person-attestations", "The person published identity attestations", "unknown", noRead);
  else if (identity.length) add("person-attestations", "The person published identity attestations", "pass",
    `The person has published ${identity.length} identity attestation${identity.length === 1 ? "" : "s"}: ${list(identity)}.`);
  else add("person-attestations", "The person published identity attestations", "unknown", "The person has published nothing that identifies them.");

  const both = orgAddress && personAddress && records
    ? records.filter((r) => { const parties = [r.subject, r.issuer, r.party2]; return parties.includes(orgAddress) && parties.includes(personAddress); })
    : [];
  const others = orgAddress && records
    ? records.filter((r) => [r.subject, r.issuer].includes(orgAddress) && r.party2 !== ZERO && r.party2 !== orgAddress && r.party2 !== personAddress)
    : [];
  if (!orgAddress || !personAddress) add("person-org-link", "A published attestation ties the person to the organization", "unknown", "Both the organization’s and the person’s accounts are needed to look this up.");
  else if (unreadable) add("person-org-link", "A published attestation ties the person to the organization", "unknown", noRead);
  else if (both.length) add("person-org-link", "A published attestation ties the person to the organization", "pass",
    `${both.length} published attestation${both.length === 1 ? " names" : "s name"} both this person and this organization.`);
  else add("person-org-link", "A published attestation ties the person to the organization", "unknown",
    "No published attestation names both this person and this organization." + (others.length ? " The organization has published one that names a different account." : ""));

  const earned = checks.reduce((sum, c) => sum + (WEIGHTS[c.id] ?? 0) * (c.outcome === "pass" ? 1 : c.outcome === "unknown" ? UNKNOWN_SHARE : 0), 0);
  const score = Math.round(earned);
  return {
    ref, record, claims, statement, attestations, score,
    verdict: (score >= STRONG ? "strong" : score >= REVIEW ? "review" : "weak") as "strong" | "review" | "weak",
    checks,
    issues: checks.filter((c) => c.outcome === "issue").map((c) => c.detail),
  };
}
