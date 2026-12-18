// Linking an organization in the directory to its own agent: what the pages and the workspace know of it.
export type ClaimFind = { id?: string; name?: string; domain?: string; state?: string };
export type Claimable = { id: string; name: string; city: string | null; state: string | null; mission: string | null; website: string | null; domain: string | null; claimed: boolean };
/** The states of orgn:ClaimState in the shared organizations ontology. */
export type Claim = { organization: string; name: string; place: string; website: string | null; account: string; accountName: string; person: string; state: "open" | "matched" | "accepted" | "refused"; domain: string | null; askedAt: string; updatedAt: string };
