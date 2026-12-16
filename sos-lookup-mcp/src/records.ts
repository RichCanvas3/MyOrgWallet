// Public registry record types shared with the wallet. No Worker dependencies.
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

export type DirectorySource = "business" | "nonprofit" | "charity";
/** Concept ids from the ontology's schemes (concepts.ts), one per scheme. */
export type DirectoryFilters = { form?: string; standing?: string; exemption?: string; cause?: string; donations?: string };
export type DirectoryQuery = { state?: string; source?: DirectorySource; name?: string; cursor?: string; filters?: DirectoryFilters };
export type FilterOption = { id: string; label: string; note?: string; narrower?: boolean; count: number };
export type FilterList = {
  /** Records the choices leave, before any name is applied. */
  total: number;
  groups: { id: keyof DirectoryFilters; source: DirectorySource; label: string; note: string; options: FilterOption[] }[];
  sources: Record<DirectorySource, number>;
  states: Record<string, number>;
};
export type DirectoryEntry = Omit<Candidate, "ref"> & {
  // A charity can have neither a state business number nor an EIN.
  ref: string | null;
  record?: {
    kind: DirectorySource;
    state: string;
    id: string;
    updated: string;
    url: string;
    agent?: string | null;
    jurisdiction?: string | null;
    dba?: string | null;
    ntee?: string | null;
    cause?: string | null;
    ruling?: string | null;
    maySolicit?: boolean | null;
  };
};
export type DirectoryPage = { candidates: DirectoryEntry[]; next: string | null };
export type Profile = {
  organization: Organization;
  people: { people: { name: string; role: string; source: string }[]; charitablePurpose: string | null } | null;
  history: {
    filings: { id: string | null; filing: string | null; comment: string | null; received: string | null }[];
    tradeNames: { name: string | null; form: string | null; effective: string | null; status: string | null }[];
  } | null;
};
