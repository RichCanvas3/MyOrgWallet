// A PERSON ON A LEAD'S RECORD. The contact a vetter saved, whether a source lists them on the board, and where the
// conversation about funding stands. It is private to vetters and the steward. A board listing is evidence of a role on
// a date. It gives the person no access, speaks for nobody and is not permission to email them.
export const CONTACTS = 100;
export const funderStages = ['Possible', 'Invited', 'Interested', 'Declined'] as const;
export type FunderStage = typeof funderStages[number];
/** Listed on the board, by whom and as of when. Empty when a vetter knows it and gave no source. */
export interface BoardTag { reported?: string; source?: string; url?: string }
export interface FunderTag { stage: FunderStage; at?: string }
export interface PersonTags { board?: BoardTag; funder?: FunderTag; /** Keeps this person's page and discussion together after their name is corrected. */ key?: string }
type Named = { name?: string; email?: string; phone?: string; linkedin?: string; key?: string | null };

/** Whether a reported role is a seat on the governing board. "Executive Director" and "Board liaison" are staff. */
export function boardRole(role?: string): boolean {
  const r = (role ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!r || /registered agent|certified|advisory|\b(?:former|past|ex-|emerit\w+)\b|\bboard (?:relations|liaison|manager|coordinator|administrator|assistant|secretary to)|\b(?:to|for) the board\b/.test(r)) return false;
  if (/\bboard\b/.test(r) || /^(?:(?:vice|co)[- ]?)?chair(?:man|woman|person)?(?:,| and | of the board|$)/.test(r)) return true;
  return r.split(/\s*(?:[,/&;]|\band\b)\s*/).some(part => /^(?:director|trustee|governor|treasurer|secretary)$/.test(part));
}
const words = (s = '') => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** The same short key for one person at one organization, in the vault, the assistant and the page. It is not their name. */
export function personKey(c: Named): string {
  if (c.key) return c.key;
  let h = 0x811c9dc5;
  for (const ch of words(c.name) || (c.email ?? '').toLowerCase() || (c.linkedin ?? '').toLowerCase() || (c.phone ?? '').replace(/\D/g, '')) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  return 'p' + (h >>> 0).toString(36);
}
export const isPersonKey = (v: unknown): v is string => typeof v === 'string' && /^p[0-9a-z]{1,12}$/.test(v);
