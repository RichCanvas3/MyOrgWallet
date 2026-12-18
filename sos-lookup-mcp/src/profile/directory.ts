// What crosses the private binding between the workspace and the directory. Types only, so either side can read it alone.
import type { ClaimFind } from "./claims";
import type { Named } from "./community";
import type { ProfileStanding } from "./fields";
import type { DiscussionTurn } from "./lead-discussion";
import type { Checks } from "./organization-alerts";
import type { Finances } from "./organization-finances";
import type { OtherId } from "./organization-ids";

/** Who is asking, already checked by the workspace. */
export interface Steward { id: string; label: string }
export interface ProfileQuery { /** A tradition, such as "tradition:baptist"; a town; a language it says it worships in; "yes" for only those with people on record. */ tradition?: string; city?: string; language?: string; people?: string; name?: string; state?: string; phase?: string; topic?: string; collection?: string; standing?: string; since?: string; /** A network, tradition or organization it belongs with, such as "tradition:elca". */ relation?: string; cursor?: string }
export interface ProfileSummary { id: string; listing: string; name: string; city: string | null; state: string | null; phase: string | null; topics: string[]; website: string | null; ein: string | null; status: ProfileStanding; collection: string | null; mission: string; updatedAt: string; researchedAt: string | null; people: number }
export interface ProfileDiscussion { turns: DiscussionTurn[]; finances?: Finances; checks?: Checks }
/** Someone in the people directory, for stewards. `key` is the person's key on that organization's own record. */
export interface DirectoryPerson {
  id: string; name: string; email?: string; phone?: string; linkedin?: string; facebook?: string; instagram?: string; x?: string; /** The office address of the organization where they serve. */ office?: string;
  /** Where each way to reach them was found, by field. */
  from?: Record<string, string>; updatedAt: string;
  organizations: { id: string; name: string; key: string; role?: string; board: boolean; confirmed: boolean; source?: string; url?: string; photo?: string; duties?: string; found?: Named[] }[];
}
export interface PeopleQuery { name?: string; profile?: string; /** One person, by directory ID. */ id?: string; cursor?: string }
/** All another system may keep about a person. */
export interface SharedPerson { id: string; name: string }
/** What another system may copy: the organization's own public details, and each person's directory ID and name. Notes, the street, and
 *  every way to reach a person stay here. */
export interface PublishedProfile {
  id: string; name: string; status: ProfileStanding; city: string | null; state: string | null; mission: string | null; website: string | null; phase: string | null; topics: string[];
  ein: string | null; registration: { authority: string; number: string } | null; otherIds: Pick<OtherId, "kind" | "number" | "state">[]; sites: { platform: string; url: string }[];
  evidence: { field: string; source: string; url?: string; observedAt?: string }[]; people: SharedPerson[]; updatedAt: string;
  /** Set when this was a duplicate: the directory ID of the profile it was merged into. Copies should follow it. */
  mergedInto?: string;
  /** Who it belongs with. `id` is a directory ID when the other side has a profile here. */
  relations: { kind: string; name: string; id?: string }[];
}
type Fields = Record<string, unknown>;
/** The directory's private methods. Each answers text: `{value}`, or `{error, status}` for a refusal. */
export interface ProfileStore {
  profiles(query: ProfileQuery): Promise<string>;
  people(query: PeopleQuery): Promise<string>;
  openListing(key: string, by: Steward): Promise<string>;
  readProfile(id: string): Promise<string>;
  personIds(id: string): Promise<string>;
  structure(id: string): Promise<string>;
  claimable(query: ClaimFind): Promise<string>;
  claim(args: { organization: string; account: string; accountName: string; proved?: string }, by: Steward): Promise<string>;
  claims(account?: string): Promise<string>;
  decideClaim(args: { organization: string; account: string; accept: boolean }, by: Steward): Promise<string>;
  recordProfile(args: Fields, by: Steward): Promise<string>;
  markProfile(args: Fields, by: Steward): Promise<string>;
  mergeProfiles(args: Fields, by: Steward): Promise<string>;
  duplicates(id: string): Promise<string>;
  researchSeed(args: Fields): Promise<string>;
  keepResearch(args: Fields, result: unknown, by: Steward): Promise<string>;
  readDiscussion(by: Steward, id: string, person?: string): Promise<string>;
  keepDiscussion(by: Steward, id: string, requestId: string, entries: unknown, person?: string): Promise<string>;
  readImage(id: string, about: string): Promise<string>;
  keepImage(by: Steward, id: string, about: string, image: unknown): Promise<string>;
  readPhotos(refs: unknown): Promise<string>;
  photographed(id: string): Promise<string>;
}
