// Public registry record types shared with the wallet. No Worker dependencies.
import type { Place } from "./countries";
type Method = "registry copy" | "registry query" | "identifier match" | "name match";
export type Evidence = {
  id: string;
  claim: string;
  value: string;
  source: string;
  method: Method;
  /** authoritative: the registry states it for this record. probable: linked across registries by name. */
  confidence: "authoritative" | "probable";
  "prov:wasDerivedFrom": string;
  "prov:generatedAtTime": string;
  sourceUpdated?: string | null;
};
export type Identifier = { scheme: string; value: string; authority: string; authorityName: string; evidence: string };
export type Registration = {
  kind: "business" | "charity" | "tax-exempt" | "legal-entity-identifier" | "federal";
  authority: string;
  authorityName: string;
  localId: string;
  legalName: string;
  status: string | null;
  entityType?: string | null;
  formed?: string | null;
  address?: string | null;
  url: string;
  evidence: string;
};
export type Organization = {
  ref: string;
  legalName: string;
  entityType: string | null;
  jurisdictionOfFormation: string | null;
  formed: string | null;
  /** null: the register this came from does not say. */
  legalStatus: { status: string | null; goodStanding: boolean | null; legallyExists: boolean | null; authority: string | null };
  /** People the state register names, for states that publish them. */
  people?: { name: string; role: string }[];
  principalAddress: string | null;
  registeredAgent: string | null;
  website: string | null;
  identifiers: Identifier[];
  registrations: Registration[];
  evidence: Evidence[];
  sources: { source: string; status: string }[];
};

export type Candidate = {
  ref: string;
  name: string;
  status: string | null;
  entityType: string | null;
  formed: string | null;
  address: string | null;
  ein: string | null;
  einSource: string | null;
  source: string;
};

/** "revoked": organizations the IRS took off its exempt list. "state": nonprofits on state registers. "faith": places of worship and religious schools from maps and a school survey. */
export type RegistrySource = "business" | "nonprofit" | "charity" | "state" | "faith" | "revoked";
/** "added": what workspace stewards have added themselves, from anywhere in the world. */
export type DirectorySource = RegistrySource | "added";
/** Concept ids from the ontology's schemes (concepts.ts), one per scheme. */
export type DirectoryFilters = { form?: string; standing?: string; exemption?: string; cause?: string; donations?: string; nature?: string; faith?: string; place?: string };
/** `country`: ISO 3166-1. Only added organizations can be outside the United States. */
export type DirectoryQuery = { state?: string; country?: string; source?: DirectorySource; name?: string; cursor?: string; filters?: DirectoryFilters;
  /** A web address or part of one. Organizations with it come first; the rest still follow. */
  website?: string };
export type FilterOption = { id: string; label: string; note?: string; narrower?: boolean; count: number };
export type FilterList = {
  /** Records the choices leave, before any name is applied. */
  total: number;
  /** `source`: the one kind of record the filter is for, when there is only one. */
  groups: { id: keyof DirectoryFilters; source?: RegistrySource; label: string; note: string; options: FilterOption[] }[];
  sources: Record<RegistrySource, number>;
  states: Record<string, number>;
};
export type DirectoryEntry = Omit<Candidate, "ref"> & {
  // A charity can have neither a state business number nor an EIN.
  ref: string | null;
  /** Where an added or web-found organization is. Any part can be missing. */
  place?: Place;
  website?: string | null;
  /** Who printed the website. */
  websiteSource?: string;
  /** How the website meets the one searched for: "same", or "similar" for one that starts with it. "likely": the name fits it. */
  websiteMatch?: "same" | "similar" | "likely";
  /** The pages that say so, for an added or web-found organization. */
  sources?: Link[];
  /** Why a web find was offered, in a sentence. */
  why?: string;
  /** Identifies a find with no registry reference, e.g. "wikidata:Q5987345". */
  key?: string;
  /** True when a register, the IRS list or a charity registry kept in the directory has it. */
  held?: boolean;
  /** Its profile in the MyOrgWallet directory: the name kept there, the organization it is part of (a campus of a church with several),
   *  and how many parts it has itself. */
  directory?: { id: string; name: string; partOf?: { id: string; name: string; kind: string }; parts?: number };
  /** Shown because the directory knows it by the name searched for, or the name matches written without its spaces. */
  similar?: "directory name" | "spacing";
  /** Set once a steward has added it to the directory. */
  added?: { id: string; at: string };
  record?: {
    kind: RegistrySource;
    state: string;
    id: string;
    updated: string;
    url: string;
    agent?: string | null;
    jurisdiction?: string | null;
    /** When the IRS ended its tax exemption. */
    revoked?: string | null;
    dba?: string | null;
    ntee?: string | null;
    cause?: string | null;
    /** Who gives the cause, the kind and the faith: "state", "irs" or "name", which means read from the name. */
    causeFrom?: string | null;
    nature?: string | null;
    natureFrom?: string | null;
    faith?: string | null;
    ruling?: string | null;
    maySolicit?: boolean | null;
  };
};
export type Link = { title: string; url: string };
export type NewOrganization = {
  key: string; name: string; kind?: string; country?: string; region?: string; city?: string;
  website?: string; ein?: string; source: string; sources: Link[];
};
/** The one name a listing goes by, to tell whether it has been added. A charity may have no reference of its own. */
export const entryKey = (e: Pick<DirectoryEntry, "ref" | "key" | "record">) =>
  e.record?.kind === "charity" ? "charity:" + e.record.state + ":" + e.record.id : e.record?.kind === "faith" ? e.record.id : e.record?.kind === "revoked" ? "revoked:" + e.record.id
    : e.record?.kind === "state" ? "state:" + e.record.state + ":" + e.record.id : e.ref ?? e.key ?? null;
export type DirectoryPage = { candidates: DirectoryEntry[]; next: string | null };
export type Profile = {
  organization: Organization;
  people: { people: { name: string; role: string; source: string }[]; charitablePurpose: string | null } | null;
  history: {
    filings: { id: string | null; filing: string | null; comment: string | null; received: string | null }[];
    tradeNames: { name: string | null; form: string | null; effective: string | null; status: string | null }[];
  } | null;
};

/** One thing collected about an organization, and the sources that say it (ids in `sources`). */
export type Said<T = string> = { value: T; from: string[] };
export type ResearchPerson = {
  name: string; role: string | null; from: string[];
  email?: Said; phone?: Said; linkedin?: Said;
  /** Yearly pay a Form 990 reports, in dollars. */
  pay?: number; otherPay?: number;
  /** Work and education a page states, one sentence each. */
  background?: Said[];
};
export type ResearchSource = { id: string; title: string; url: string | null; date: string | null; kind: "filing" | "audit" | "website" | "search" | "register" };
export type Confidence = "High" | "Medium" | "Unknown";
/** What the workspace agent collected about one organization. Every value names where it was read. */
export type Research = {
  version: 1; owner: string; name: string; ein: string | null; collected: string;
  leader: ResearchPerson | null; people: ResearchPerson[];
  website: Said | null; emails: Said[]; phones: Said[]; links: (Said & { label: string })[];
  mission: Said | null; programs: Said[]; founded: Said | null;
  money: { year: string; revenue: number | null; expenses: number | null; assets: number | null; employees: number | null; volunteers: number | null; from: string[] } | null;
  evidence: { what: string; source: string; confidence: Confidence }[];
  sources: ResearchSource[];
  /** What could not be read or should be checked, in sentences. */
  notes: string[];
  /** A source did not answer, so it is worth collecting again soon. */
  partial: boolean;
};
export type Return990 = {
  url: string; form: string; period: string; name: string; phone: string; website: string; mission: string; formed: string; principalOfficer: string; signer: string; signerTitle: string;
  people: { name: string; role: string; former: boolean; pay: number | null; otherPay: number | null }[]; programs: string[];
  revenue: number | null; expenses: number | null; assets: number | null; employees: number | null; volunteers: number | null;
};
export type Audit = { report_id: string; year: number; accepted: string | null; contact: string | null; contact_title: string | null; email: string | null; phone: string | null; signer: string | null; signer_title: string | null };
/** What the directory and the public filings it can reach hold about one organization. */
export type ResearchStart = {
  owner: string; name: string; ein: string | null; einLinked: boolean; city: string | null; state: string | null; website: string | null; websiteSource: string | null;
  register: { title: string; url: string | null; date: string | null; formed: string | null; people: { name: string; role: string }[] } | null;
  /** What an earlier visit collected, and whether that is recent enough to show as it is. */
  saved: Research | null; current: boolean; filing: Return990 | null; audit: Audit | null;
  /** Figures the IRS lists that can be newer than the filing itself. */
  listed: { year: string; revenue: number | null; assets: number | null } | null; failed: string[];
};
