import type { Checks } from './organization-alerts';
import type { OtherId } from './organization-ids';
import type { Finances } from './organization-finances';
import type { Work } from './organization-work';
/** One website address as it was found when opened. `to` is the site it forwards to. `unread` answers but does not let a program read it. */
export interface SiteCheck { host: string; at: string; state: 'live' | 'closed' | 'unread'; to?: string; url?: string; named?: boolean; why?: string }
export interface FoundPhoto { name: string; url: string; people: number; page: string }
/** One line of the discussion about a lead, as the SaltExchange MCP keeps it and the assistant's panel shows it. */
export interface DiscussionEntry {
  who: 'you' | 'agent' | 'saved' | 'skipped';
  words: string;
  /** The public pages an answer came from, and the values found in them that can still be saved. */
  sources?: { label: string; url: string; observedAt?: string; quote?: string }[];
  offers?: unknown[];
  runRef?: string;
  /** Findings and questions turned down here, by id. `revisit` brings all of them back. */
  skip?: string[]; revisit?: true;
  /** A typed answer read back and not yet confirmed. */
  confirm?: unknown;
  undo?: unknown;
  /** A website read here, and whether it could be opened. Its findings are in `offers`. */
  read?: { host: string; ok: boolean; /** Photos of one or two adults its pages tie to a name. Each is copied once that person is on the record. */ photos?: FoundPhoto[] };
  /** Services, grants, campaigns and fit found here (organization-work.ts). */
  work?: Work;
  /** The organizations the registers list under this name, laid out for comparison (apps/a2a/src/update-match.ts). Public facts only. */
  match?: { at: string; key: string; matches: unknown[] };
  /** Websites opened before any of them is suggested (apps/a2a/src/update-sites.ts). */
  sites?: SiteCheck[];
  /** What its tax returns and audits say (apps/a2a/src/update-finance.ts). It is kept with the lead and not in this line. */
  finance?: Finances;
  /** What the registers, its return and the web say, for a funder (apps/a2a/src/update-checks.ts). Kept with the lead and not in this line. */
  checks?: Checks;
  /** Its other registrations and earlier tax IDs, as a vetter chose them. Kept with the lead and not in this line. */
  ids?: OtherId[];
  /** What public pages say about the person discussed here, one sentence each. */
  facts?: { text: string; label: string; url: string; observedAt?: string }[];
}
export interface DiscussionTurn { at: string; by: string; mine: boolean; entries: DiscussionEntry[] }
