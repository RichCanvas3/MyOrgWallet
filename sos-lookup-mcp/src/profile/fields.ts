// ONE DIRECTORY PROFILE: what MyOrgWallet keeps about an organization beyond the registers' own rows, and the checks every save
// passes. The shape is the shared organizations ontology's prospect record (Skills, domains/organizations), so a profile made here
// and a lead kept in Salt Exchange are the same record with a different owner. Carried over from Salt Exchange's vault, which keeps
// its own copy for its own leads.
import { linkedinProfile } from "./contact-options";
import { organizationSiteUrl, type SitePlatform } from "./organization-sites";
import type { HistoryEntry } from "./organization-research";
import { CONTACTS, funderStages, isPersonKey, type FunderStage, type PersonTags } from "./person-record";
import { splitPlace } from "./places";
import { REGISTER_NUMBER } from "./registers";
import { researchKeys } from "./research-keys";
import type { OtherId } from "./organization-ids";

/** Something a save or a read was refused for. `status` is how the caller reports it. */
export class Refusal extends Error { constructor(message: string, readonly status = 400) { super(message); } }
type Args = Record<string, unknown>;
export interface Contact extends PersonTags { name: string; email: string; phone: string; linkedin?: string; role?: string; /** Their own Facebook, X and Instagram profiles. */ facebook?: string; x?: string; instagram?: string; /** The office address of the organization where they serve (info@, office@), not their own. */ office?: string }
export interface LeadSite { platform: Exclude<SitePlatform, "Website">; url: string }
export interface EvidenceRow { field: string; source: string; url?: string; observedAt?: string }
export type ProfileFields = {
  name: string; state: string | null; city: string | null; street?: string; postalCode?: string; topics: string[]; website: string | null; mission: string;
  ein: string; registration: { authority: string; number: string } | null; source: string; notes: string;
  contact: Contact | null; contacts: Contact[]; sites: LeadSite[]; evidence: EvidenceRow[];
} & OrganizationFacts;
/** What else is known of the organization itself, each with its source in `evidence`: how to reach its office, when it meets, the
 *  names it also goes by, its tradition and languages, when it began, how large it is, and what it says of itself. */
export interface OrganizationFacts {
  phone?: string; email?: string; meetings?: string; founded?: string; size?: string; otherNames?: string[]; tradition?: string; languages?: string[];
  about?: string; beliefs?: string;
}
export const factFields = ["phone", "email", "meetings", "founded", "size", "otherNames", "tradition", "languages", "about", "beliefs"] as const;
/** "Closed" is an organization a register says has ended, or a steward marked so. It stays in the directory under that word. */
export const standings = ["Listed", "Closed"] as const;
/** "Merged": a duplicate a steward merged into another profile, which `mergedInto` names (src/merge.ts). It cannot be chosen by marking. */
export type ProfileStanding = typeof standings[number] | "Merged";
export interface ProfileRow extends ProfileFields {
  id: string; listing: string; status: ProfileStanding; updatedAt: string; collection: string | null;
  otherIds: OtherId[]; research: HistoryEntry[];
  /** The profile this one was merged into, and the ones merged into this one. */
  mergedInto?: { id: string; name: string } | null; merged?: { id: string; name: string }[];
}
export const researchFields = ["name", "state", "city", "website", "topics", "mission", "ein", "registration", "street", "postalCode", ...factFields];
export function requireThat(ok: unknown, message: string, status = 400): asserts ok { if (!ok) throw new Refusal(message, status); }
function publicName(value: unknown) {
  requireThat(typeof value === "string", "Enter the organization’s name.");
  const name = value.trim();
  requireThat(name.length >= 2 && name.length <= 200 && !/[\u0000-\u001f\u007f]/u.test(name), "Enter a name between 2 and 200 characters.");
  return name;
}
function choice(v: unknown, items: readonly string[]) { requireThat(typeof v === "string" && items.includes(v), "Select a listed option."); return v; }
function list(v: unknown, min: number, max: number) { requireThat(Array.isArray(v) && v.length >= min && v.length <= max, `Select between ${min} and ${max} entries.`); return v as unknown[]; }
/** An HTTPS page without credentials. */
export function isPublicSource(value: unknown) {
  if (typeof value !== "string" || value.length > 800) return false;
  try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname); } catch { return false; }
}
const plain = (v: unknown, max: number, what: string) => {
  if (v == null || v === '') return '';
  requireThat(typeof v === 'string' && v.trim().length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(v), `${what} is too long or has characters that cannot be kept.`);
  return v.trim();
};
function readContact(raw: unknown): Contact | null {
  if (raw == null || raw === '') return null;
  requireThat(typeof raw === 'object' && !Array.isArray(raw), 'Enter the contact person.');
  const c = raw as Args;
  const name = plain(c.name, 120, 'The contact’s name'), role = plain(c.role, 120, 'The contact’s role');
  const email = plain(c.email, 254, 'The contact’s email').toLowerCase();
  requireThat(!email || /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(email), 'Enter a valid email address for the contact.');
  const phone = plain(c.phone, 40, 'The contact’s phone');
  const linkedin = plain(c.linkedin, 160, 'The LinkedIn profile');
  requireThat(!linkedin || linkedinProfile(linkedin), 'Enter a public LinkedIn profile URL starting with https://www.linkedin.com/in/.');
  if (!name && !email && !phone && !linkedin) {
    requireThat(!role, 'Include a name, email, phone or LinkedIn profile with the role.');
    return null;
  }
  return {name, email, phone, ...(linkedin && {linkedin}), ...(role && {role})};
}
/** Board, funder and key, which only a lead's private contacts carry. `null` takes one away. Left out, the saved one stays. */
function readTags(raw: unknown, contact: Contact, saved: Contact[]): Contact {
  const a = raw as Args, held = saved.find(c => sameContact(c, contact)) ?? saved.find(c => c.name && c.name.toLowerCase() === contact.name.toLowerCase());
  const day = (v: unknown, what: string) => {
    const date = plain(v, 10, what);
    requireThat(!date || (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))), 'Check the date.');
    return date;
  };
  const object = (v: unknown, keys: string[]) => {
    requireThat(v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every(k => keys.includes(k)), 'Check the board and funder details.');
    return v as Args;
  };
  const tags: PersonTags = {};
  if (!Object.hasOwn(a, 'board')) { if (held?.board) tags.board = held.board; }
  else if (a.board !== null) {
    const b = object(a.board, ['reported', 'source', 'url']);
    const reported = day(b.reported, 'The date of the listing'), source = plain(b.source, 160, 'The source of the listing'), url = plain(b.url, 800, 'The link to the listing');
    requireThat(!url || isPublicSource(url), 'Use an HTTPS source link without credentials.');
    tags.board = { ...(reported && { reported }), ...(source && { source }), ...(url && { url }) };
  }
  if (!Object.hasOwn(a, 'funder')) { if (held?.funder) tags.funder = held.funder; }
  else if (a.funder !== null) {
    const f = object(a.funder, ['stage', 'at']), at = day(f.at, 'The date of this stage');
    tags.funder = { stage: choice(f.stage, funderStages) as FunderStage, ...(at && { at }) };
  }
  if (!Object.hasOwn(a, 'key')) { if (held?.key) tags.key = held.key; }
  else if (a.key !== null) { requireThat(isPersonKey(a.key), 'This person could not be matched to the record.'); tags.key = a.key; }
  return { ...contact, ...tags };
}
const profileKey = (c: Contact) => c.linkedin?.toLowerCase().replace(/^https:\/\/(?:www\.)?linkedin\.com\/in\/|\/$/g, '');
const sameContact = (a: Contact, b: Contact) => Boolean(
  (a.email && a.email === b.email) || (a.linkedin && profileKey(a) === profileKey(b)) ||
  (a.name.toLowerCase() === b.name.toLowerCase() && a.phone === b.phone && a.email === b.email && a.linkedin === b.linkedin)
);
export function contactFields(a: Args, previous?: ProfileFields) {
  const before = previous ? previous.contacts : [];
  const read = (raw: unknown) => { const contact = readContact(raw); return contact && readTags(raw, contact, before); };
  const primary = read(a.contact);
  let contacts: Contact[];
  if (Object.hasOwn(a, 'contacts')) {
    requireThat(Array.isArray(a.contacts) && a.contacts.length <= CONTACTS, `Keep at most ${CONTACTS} private contacts per organization.`);
    contacts = a.contacts.map(raw => {
      const contact = read(raw);
      requireThat(contact, 'Give each contact a name, email, phone or LinkedIn profile.');
      return contact;
    });
    requireThat(!Object.hasOwn(a, 'contact') || JSON.stringify(primary) === JSON.stringify(contacts[0] ?? null),
      'The first saved contact must be the primary contact.');
  } else {
    // Before multi-contact editing, clients could only see and change the primary.
    // A promotion keeps the former primary, while an ordinary edit replaces only that row.
    const saved = before;
    if (!Object.hasOwn(a, 'contact')) contacts = saved;
    else if (!primary) contacts = saved.slice(1);
    else {
      const index = saved.findIndex(person => sameContact(person, primary));
      const old = saved[index];
      if (old?.role && !Object.hasOwn(a.contact as Args, 'role')) primary.role = old.role;
      contacts = [primary, ...saved.filter((_, i) => i !== Math.max(0, index))];
    }
  }
  requireThat(!contacts.some((contact, i) => contacts.slice(0, i).some(other => sameContact(contact, other))),
    'Remove duplicate contacts, email addresses or LinkedIn profiles.');
  const keys = contacts.flatMap(c => c.key ?? []);
  requireThat(new Set(keys).size === keys.length, 'Two contacts cannot be the same person.');
  return {contact: contacts[0] ?? null, contacts};
}
function profileSites(value: unknown): LeadSite[] {
  requireThat(Array.isArray(value) && value.length <= 10, 'Keep at most 10 organization profile links.');
  const seen = new Set<string>();
  return value.map(entry => {
    requireThat(entry && typeof entry === 'object' && !Array.isArray(entry), 'Include a platform and a public profile URL.');
    const {platform, url:raw} = entry as Args;
    const url = organizationSiteUrl(platform, raw);
    requireThat(platform !== 'Website' && url, 'Use a public HTTPS organization profile link for the selected platform.');
    const key = url.replace(/\/$/, '');
    requireThat(!seen.has(key), 'Remove duplicate organization profile links.');
    seen.add(key);
    return {platform:platform as LeadSite['platform'], url};
  });
}
/** One profile's fields, checked. The place others may see is a city and a state. A street address is kept apart, for stewards. */
export function profileFields(v: unknown, previous?: ProfileFields): ProfileFields {
  requireThat(v && typeof v === 'object' && !Array.isArray(v), 'Enter the organization.');
  const a = v as Args;
  const name = publicName(a.name);
  // "Boulder, CO" in the city field is a city and a state. Without its state an organization is compared with namesakes everywhere.
  const { city, state } = splitPlace(plain(a.city, 80, 'The city'), plain(a.state, 2, 'The state'));
  requireThat(!state || /^[A-Z]{2}$/.test(state), 'Enter the state as two letters, such as CO.');
  requireThat(!/\d/.test(city), 'Enter the city only. The street address has its own field.');
  // Left out, a saved address stays. Only an empty value clears it.
  const street = Object.hasOwn(a, 'street') ? plain(a.street, 160, 'The street address') : previous?.street ?? '';
  requireThat(!/[<>@\n]/.test(street), 'Enter the street address on one line.');
  const postalCode = Object.hasOwn(a, 'postalCode') ? plain(a.postalCode, 10, 'The ZIP code') : previous?.postalCode ?? '';
  requireThat(!postalCode || /^\d{5}(?:-\d{4})?$/.test(postalCode), 'Enter a five-digit ZIP code.');
  const topics = a.topics == null ? [] : list(a.topics, 0, 8).map((t) => plain(t, 40, 'A topic').toLowerCase()).filter(Boolean);
  const website = plain(a.website, 200, 'The website');
  requireThat(!website || /^https?:\/\/[^\s<>"]+$/i.test(website), 'Enter the website as a link starting with https://.');
  let registration: ProfileFields['registration'] = null;
  if (a.registration != null && a.registration !== '') {
    const r = a.registration as Args;
    requireThat(typeof r === 'object' && typeof r.authority === 'string' && /^RA\d{6}$/.test(r.authority) && typeof r.number === 'string' && REGISTER_NUMBER.test(r.number), 'Choose a Secretary of State registration.');
    registration = { authority: r.authority, number: r.number };
  }
  const ein = optionalEin(a.ein)?.replace(/^(\d{2})/, '$1-') ?? '';
  const facts = organizationFacts(a, previous);
  const used = new Set<string>();
  const evidence = list(a.evidence ?? [], 0, researchFields.length).map(item => {
    requireThat(item && typeof item === 'object', 'Include the source of each finding.');
    const e = item as Args;
    const field = choice(e.field, researchFields);
    const source = plain(e.source, 160, 'The evidence source');
    const url = plain(e.url, 800, 'The evidence link');
    const observedAt = plain(e.observedAt, 35, 'The observation date');
    requireThat(source && !used.has(field), 'Include one named source per field.');
    requireThat(!url || isPublicSource(url), 'Use an HTTPS source link without credentials.');
    requireThat(!observedAt || (/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(observedAt) && Number.isFinite(Date.parse(observedAt))), 'Check the observation date.');
    used.add(field);
    return {field, source, ...(url ? {url} : {}), ...(observedAt ? {observedAt} : {})};
  });
  return { ein, evidence, mission: plain(a.mission, 1200, 'The purpose'), name, state: state || null, city: city || null, topics: [...new Set(topics)], website: website || null,
    source: plain(a.source, 120, 'The source') || 'Added by a steward', registration, ...contactFields(a,previous),
    sites: Object.hasOwn(a,'sites') ? profileSites(a.sites) : previous?.sites ?? [], notes: plain(a.notes, 600, 'The notes'), ...((street || previous?.street !== undefined) && { street }), ...((postalCode || previous?.postalCode !== undefined) && { postalCode }), ...facts };
}
/** The organization's own facts. Left out, a saved one stays; an empty value clears it. */
function organizationFacts(a: Args, previous?: ProfileFields): OrganizationFacts {
  const out: OrganizationFacts = {}, given = (k: keyof OrganizationFacts) => Object.hasOwn(a, k) ? a[k] : previous?.[k];
  const words = (k: "phone" | "email" | "meetings" | "founded" | "size" | "tradition" | "about" | "beliefs", max: number, what: string) => { const v = plain(given(k), max, what); if (v) out[k] = v; };
  words("phone", 60, "The phone number"); words("meetings", 600, "When it meets"); words("size", 30, "The size"); words("tradition", 120, "The tradition");
  words("about", 2000, "What it says of itself"); words("beliefs", 2000, "What it believes"); words("founded", 4, "The year it began"); words("email", 254, "The office email");
  requireThat(!out.email || /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(out.email), "Enter a valid office email address.");
  if (out.email) out.email = out.email.toLowerCase();
  requireThat(!out.founded || /^\d{4}$/.test(out.founded), "Enter the year it began as four digits.");
  requireThat(!out.phone || /\d{3}\D*\d{4}/.test(out.phone), "Enter the office phone number with its area code.");
  for (const k of ["otherNames", "languages"] as const) {
    const v = given(k);
    if (v == null || v === "") continue;
    const items = (typeof v === "string" ? v.split(/\s*[;\n]\s*/) : list(v, 0, 12)).map((x) => plain(x, 160, k === "otherNames" ? "Another name" : "A language")).filter(Boolean);
    requireThat(items.length <= 12, "Keep at most 12.");
    if (items.length) out[k] = [...new Set(items)];
  }
  return out;
}
function optionalEin(v: unknown) {
  if (v == null || v === '') return null;
  requireThat(typeof v === 'string' && /^\d{2}-?\d{7}$/.test(v.trim()) && !/^00/.test(v.trim()), 'Enter a nine-digit EIN, or leave it empty.');
  return v.trim().replace('-', '');
}

export const researchIdentity = (p: ProfileFields) => JSON.stringify([p.name, p.ein, p.registration?.authority, p.registration?.number]);
// A steward can adopt a report's legal name and identifiers in several edits.
// Other identity changes retire that report for reuse, including after replay.
export function stillMatches(before:ProfileFields, next:ProfileFields, report:HistoryEntry) {
  if (!report.resolved || report.identityChanged) return false;
  const ids = report.identifiers;
  const prior = researchKeys(before), nextKeys = researchKeys(next);
  if (nextKeys.documentId && prior.documentId !== nextKeys.documentId && ids.document !== nextKeys.documentId) return false;
  if (nextKeys.ein && prior.ein !== nextKeys.ein && ids.ein?.replace('-', '') !== nextKeys.ein.replace('-', '')) return false;
  const name = report.profile?.find(p=>p.field === 'name')?.value;
  const ein = (s?:string|null) => s?.replace('-', '');
  return (before.name === next.name || next.name === name) &&
    (ein(before.ein) === ein(next.ein) || (!!next.ein && ein(next.ein) === ein(ids.ein))) &&
    ((before.registration?.authority === next.registration?.authority && before.registration?.number === next.registration?.number) ||
      (next.registration?.authority === 'RA000599' && next.registration.number === ids.corporate));
}

