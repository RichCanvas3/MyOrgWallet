// UPDATE ORGANIZATION, THE AGENDA: one record and its saved research in, what to ask the vetter next out.
//
// A pure function. It has no clock, network or model, so the same record always gives the same cards. Every value it
// offers is named by an id made from the value and its source. The browser sends back an id, never a value, and
// `collect` finds that value in the record's research again before anything is written.
import type { OtherId } from '../../../sos-lookup-mcp/src/profile/organization-ids.js';
import { boardRole, CONTACTS, type PersonTags } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import { contactOptions, linkedinProfile, workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { isDirectorySite } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';
import { registerName, registration } from '../../../sos-lookup-mcp/src/profile/registers.js';
import { vetted, type Sites } from './update-sites.js';
import { compare, confirms, type Compared, type Matched } from './update-match.js';
import { inTurn } from './update-steps.js';
import { commonName, endedAs, latestStanding, type RegisterWatch, organizationSiteUrl, reusableResearch, type HistoryEntry, type Purpose, type Source } from '../../../sos-lookup-mcp/src/profile/organization-research.js';

export interface Contact { name: string; email: string; phone: string; role?: string; linkedin?: string; board?: PersonTags['board'] | null; funder?: PersonTags['funder'] | null; key?: string | null }
export interface Cited { label: string; url: string; observedAt?: string }
export type Field = 'mission' | 'website' | 'city' | 'state' | 'topics' | 'ein' | 'registration' | 'name' | 'street' | 'postalCode';
export interface Site { platform: string; url: string }
export type Change = { field: Field; value: string } | { site: Site } | { contact: Contact };

/** The lead as candidates.page returns it to a vetter, with any public filing hints beside it. */
export interface LeadRow {
  id: string; name: string; updatedAt: string; status: string; show?: boolean; demoStage?: string; organization?: string | null;
  state?: string | null; city?: string | null; website?: string | null; mission?: string | null; topics?: string[]; ein?: string | null; street?: string; postalCode?: string; doNotContact?: boolean;
  otherIds?: OtherId[]; registration?: { authority: string; number: string } | null; source?: string | null; notes?: string | null;
  /** The organization's own facts (sos-lookup-mcp/src/profile/fields.ts OrganizationFacts). */
  phone?: string; email?: string; meetings?: string; tradition?: string; about?: string; otherNames?: string[];
  /** People a loaded list names at this organization, whom nobody has confirmed. */
  listed?: (Contact & { source?: string; url?: string })[];
  contact?: Contact | null; contacts?: Contact[]; sites?: Site[]; evidence?: { field: string; source: string; url?: string; observedAt?: string }[];
  research?: HistoryEntry[]; registerWatch?: RegisterWatch; handoff?: { status?: string };
  organizationProfile?: { contact?: { name?: string } | null } | null;
  profileHints?: { mission?: string; city?: string; state?: string; source: string; date?: string; website?: string; websiteSource?: string; websiteDate?: string;
    checked?: string; links?: Site[]; people?: { name: string; role?: string; email?: string; phone?: string; linkedin?: string; source: string; url: string; observedAt: string }[] };
}

export interface Offer {
  id: string; change: Change; label: string; value: string; was?: string; source: Cited;
  /** A register or the organization's own site says it. Anything else is worth a look first. */
  sure: boolean; basis: string; note?: string;
  /** The words on the page that say it, so nobody has to open the page. */
  quote?: string;
  /** One of several organizations this may be. It is chosen on its own card and never saved with other details. */
  choice?: boolean;
  /** Read on the organization's own website by the site reading (update-site.ts). */
  own?: boolean;
  /** Their photo on that page, looked at already: how many people are in it, all of them adults. It is copied once the person is saved. */
  photo?: { url: string; people: number; page: string };
  /** Differs from what the record holds or may not be theirs, so it is listed unticked and the record stands unless the vetter ticks it. */
  off?: boolean;
}
export interface Evidence {
  people: (Shown & { note?: string })[]; values: Shown[];
  pages: { label: string; value: string; source: Cited; quote?: string }[];
  checked: { label: string; ok: boolean }[]; questions: string[];
  searches: { label: string; purpose: Purpose | 'Person' }[]; asks: string[];
}
export type Shown = Omit<Offer, 'change'> & { field: string; saved?: boolean };
export type Topic = Field | 'contact' | 'place' | 'identity' | 'details';
export interface Card {
  id: string; kind: 'look' | 'alert' | 'match' | 'identity' | 'ready' | 'difference' | 'contact' | 'ask' | 'done' | 'closed';
  topic: Topic | 'person'; text: string; items: Shown[]; hint?: string; notice?: string;
  /** What a typed reply to this card is taken to be. */
  expects?: Topic | 'role' | 'reach'; placeholder: string;
  /** Research already under way may answer this, so the card gives way to any other. */
  waiting?: Purpose | 'Person' | 'Match'; weak?: boolean; more: Evidence;
  /** What an alert rests on. `confirmed` only when a register says it under this organization's own number. */
  proof?: { quote?: string; source: Cited; confirmed: boolean };
  /** The standing a vetter can mark here, such as "Dissolved". Marking sets the organization aside, and the list keeps it under that word. */
  mark?: string;
  /** What the button that passes over this card says. */
  pass?: string;
  /** The organizations this may be, each laid beside what is known. */
  matches?: Compared[];
  /** The step this belongs to. Only the current step's card is shown. `all` is every finding in one proposal, shown when asked for. */
  step?: Step['key'] | 'money' | 'alerts' | 'all';
  /** What the vetter can do next from here. */
  next?: Next[];
  /** Passed over for now. It is shown again when its step is opened. */
  parked?: boolean;
}
/** A way on from a card: a question to ask, a search to run, words to type, a page to open, or another step. */
export type Next = { label: string } & ({ do: 'ask'; text: string } | { do: 'look'; purpose: Purpose | 'Match' | 'Finance' | 'Checks' } | { do: 'type'; placeholder: string } | { do: 'open'; url: string } | { do: 'step'; step: Step['key'] | 'all' });
/** The fixed order the vetter is taken through: who they are, what they do and where, then who to talk to. */
export interface Step { key: 'organization' | 'details' | 'contact' | 'person' | 'reach' | 'invite' | 'identity' | 'place' | 'web' | 'work'; label: string;
  /** `locked`: waits for the first step. `parked`: passed over, or nothing was found. */ state: 'done' | 'now' | 'open' | 'locked' | 'parked' }
export interface Agenda { steps: Step[]; cards: Card[]; ahead: { purpose: Purpose | 'Website' | 'Person' | 'Match' | 'Finance' | 'Checks'; label: string; site?: string }[]; left: { done: number; total: number; missing: string[] } }

const LABEL: Record<Field, string> = { mission: 'Mission', website: 'Website', city: 'City', state: 'State', topics: 'Topics', ein: 'EIN', registration: 'State registration', name: 'Legal name', street: 'Street address', postalCode: 'ZIP code' };
const LIMIT: Record<Field, number> = { mission: 1200, website: 200, city: 80, state: 2, topics: 326, ein: 10, registration: 80, name: 120, street: 160, postalCode: 10 };
const READ = 'Public page read by AI';
/** Research before this read few pages and looked only in Colorado. It is still used, and no longer counts as having looked. */
const DEEPER = Date.parse('2026-12-16T13:15:55Z');
/** How a conflict was worded while an organization that had moved out of Colorado was taken for a different one. It is looked at again. */
const MOVED = 'The returned identity conflicts with the selected organization or another source.';
const host = (url?: string | null) => { try { return new URL(url ?? '').hostname.replace(/^www\./, ''); } catch { return ''; } };
const listed = (items: string[]) => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items.at(-1);
const DAY = 86_400_000;
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const subject = (s: string) => words(commonName(s)).replace(/^the /, '');
const ends = (s: string) => { const w = words(s.replace(/['’.]/g, '')).split(' '); return w.length > 1 ? w[0] + ' ' + w.at(-1) : w[0] ?? ''; };
const address = (s: string) => s.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '').toLowerCase();
const digits = (s?: string | null) => (s ?? '').replace('-', '');
const supported = (s?: Source) => !!s && (s.outcome === 'ok' || s.outcome === 'partial');
const HELD = 'Already in the people directory, not confirmed';
const isPublic = (url?: string) => { try { const u = new URL(url ?? ''); return u.protocol === 'https:' && !u.username && !u.password && url!.length <= 800; } catch { return false; } };
export const topicList = (value: string) => [...new Set(value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean))];

/** Someone a source lists on the board is saved as that. */
export const onBoard = (role: string | undefined, source: Cited, reported?: string): { board?: PersonTags['board'] } => boardRole(role) ? {
  board: { ...(reported && /^\d{4}-\d{2}-\d{2}$/.test(reported) && { reported }), source: source.label.slice(0, 160), ...(source.url.length <= 800 && { url: source.url }) } } : {};

export function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** What the record holds for a field, as the vetter reads it. */
export function current(lead: LeadRow, field: Field): string {
  if (field === 'topics') return (lead.topics ?? []).join(', ');
  if (field === 'registration') return lead.registration ? lead.registration.authority + ':' + lead.registration.number : '';
  return String(lead[field] ?? '');
}
const same = (field: Field, a: string, b: string) => field === 'website' ? address(a) === address(b)
  : field === 'ein' ? digits(a) === digits(b) : field === 'name' ? subject(a) === subject(b) : words(a) === words(b);
export const roster = (lead: LeadRow): Contact[] => lead.contacts ?? (lead.contact ? [lead.contact] : []);
const reach = (c: Partial<Contact>) => !!(c.email || c.phone || c.linkedin);
/** A name written as initials is the same person as the full name they stand for: "D.G. Elmore" and "David Gant Elmore Jr". */
const initialed = (short = '', long = '') => {
  const m = /^((?:\p{Lu}\.\s?){2,3})\s*(\S.*)$/u.exec(short.trim()), rest = words(long.replace(/['’.]/g, '')).replace(/ (?:jr|sr|ii|iii|iv)$/, '').split(' ');
  return !!m && rest.length > 2 && words(m[2]!.replace(/['’.]/g, '')) === rest.at(-1) && words(m[1]!).replace(/ /g, '') === rest.slice(0, -1).map(w => w[0]).join('');
};
export const samePerson = (a: Partial<Contact>, b: Partial<Contact>) => initialed(a.name, b.name) || initialed(b.name, a.name) ||
  !!(a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase()) || !!(a.linkedin && b.linkedin && address(a.linkedin) === address(b.linkedin)) ||
  !!(a.name && b.name && ends(a.name) === ends(b.name)) ||
  // An office line has no name, and often only a number.
  !!(!a.name && !b.name && a.phone && b.phone && a.phone.replace(/\D/g, '') === b.phone.replace(/\D/g, ''));
/** Already saved in full: nothing this change holds is missing from the record. */
export function onRecord(lead: LeadRow, change: Change): boolean {
  if ('field' in change) {
    if (change.field === 'topics') return topicList(change.value).every(t => (lead.topics ?? []).includes(t));
    // A name that differs only in its legal form is still a change when the vetter asks for it.
    return change.field === 'name' ? current(lead, 'name') === change.value : same(change.field, current(lead, change.field), change.value) && !!current(lead, change.field);
  }
  if ('site' in change) return (lead.sites ?? []).some(s => address(s.url) === address(change.site.url));
  const held = roster(lead).find(c => samePerson(c, change.contact));
  return !!held && (['name', 'email', 'phone', 'linkedin', 'board'] as const).every(k => !change.contact[k] || !!held[k]);
}

const flagged = (lead: LeadRow) => (lead.research ?? []).some(r => r.findings.some(f => /^website integrity$/i.test(f.label)));
export const managed = (lead: LeadRow) => lead.handoff?.status === 'transferred';

/** Every value the saved research can support, newest report first, each with the source that says it. */
export function collect(lead: LeadRow, extra: Offer[] = []): Offer[] {
  const out: Offer[] = [];
  const add = (change: Change, label: string, value: string, { quote, ...source }: Cited & { quote?: string }, sure: boolean, basis: string, note?: string, choice = false) => {
    // Someone the directory already holds is offered with the list that named them, which may have no page to link.
    if (!value || !isPublic(source.url) && basis !== HELD) return;
    const id = hash(JSON.stringify([change, source.url]));
    if (out.some(o => o.id === id)) return;
    // Two sources for one value are one offer. The surer source is the one shown.
    const twin = choice ? -1 : 'field' in change ? out.findIndex(o => 'field' in o.change && o.change.field === change.field && same(change.field, o.change.value, change.value))
      : 'site' in change ? out.findIndex(o => 'site' in o.change && address(o.change.site.url) === address(change.site.url)) : -1;
    const was = 'field' in change ? current(lead, change.field) : '';
    const offer: Offer = { id, change, label, value, source, sure, basis, ...(was && { was }), ...(note && { note }), ...(quote && words(quote) !== words(value) && { quote }), ...(choice && { choice }) };
    if (twin < 0) out.push(offer);
    else if (sure && !out[twin]!.sure) out[twin] = offer;
  };
  if (lead.status === 'Closed') return out;
  const concern = flagged(lead);
  const field = (key: Field, value: string, source: Cited, sure: boolean, basis: string) => {
    // A page about an organization on a directory is not its website.
    if (key === 'website' && isDirectorySite(/^https?:/i.test(value) ? value : 'https://' + value)) return;
    if (managed(lead) || value.length > LIMIT[key] || (concern && key === 'website') || (key === 'registration' && lead.organization)) return;
    add({ field: key, value }, LABEL[key], key === 'registration' ? registerName(value) : value, source, sure, basis);
  };
  const people: { offer: () => void; score: number; at: number }[] = [];
  const person = (c: Contact, source: Cited, sure: boolean, basis: string, score: number) => {
    const agent = /registered agent/i.test(c.role ?? '');
    const contact: Contact = { name: c.name.slice(0, 120), email: c.email && workEmail(c.email) ? c.email.toLowerCase() : '', phone: (c.phone ?? '').slice(0, 40),
      ...(c.role && { role: c.role.slice(0, 120) }), ...(c.linkedin && linkedinProfile(c.linkedin) && { linkedin: c.linkedin }), ...(c.name ? onBoard(c.role, source, c.board?.reported) : undefined) };
    const note = agent ? 'Receives legal mail. This does not show who runs the organization.' : undefined;
    people.push({ at: people.length, score: score + (reach(contact) ? 100 : 0) - (agent ? 1000 : 0),
      offer: () => add({ contact }, contact.name || 'Organization office', [contact.name || 'Organization office', contact.role, contact.email, contact.phone, contact.linkedin].filter(Boolean).join(' · '), source, sure && !agent, basis, note) });
  };

  const reports = reusableResearch(lead);
  const site = host(lead.website) || host(reports.flatMap(r => r.profile ?? []).find(p => p.field === 'website')?.value as string | undefined);
  const citing = (report: HistoryEntry) => (refs: string[], needed?: (s: Source) => boolean, about = '') => {
      const held = refs.map(id => report.sources.find(s => s.id === id)).filter((s): s is Source => supported(s) && isPublic(s!.url) && (!needed || needed(s!)));
      const best = held.find(s => s.method !== READ && s.method !== 'Public search excerpt') ?? held[0];
      if (!best || (concern && best.method === 'Official website')) return;
      // Words quoted from the organization's own site are its own statement.
      const own = best.method === 'Official website' || best.method === READ && !!site && host(best.url) === site && !concern;
      const sure = best.method !== READ && best.method !== 'Public search excerpt' && best.outcome === 'ok' || own;
      const quotes = best.method === READ ? [...(best.detail ?? '').matchAll(/“([^”]+)”/g)].map(m => m[1]!) : [];
      const quote = quotes.find(q => about && words(q).includes(words(about).slice(0, 60))) ?? '';
      return { source: { label: best.label.slice(0, 160), url: best.url, observedAt: best.observedAt, ...(quote && { quote }) }, sure,
        basis: own ? 'On their own website' : best.id === 'form-990' ? 'On their ' + (best.date?.slice(0, 4) ?? 'newest') + ' federal return' : best.method === READ ? linkedinProfile(best.url) ? 'On their LinkedIn profile' : 'Read on ' + host(best.url) : best.method === 'Public search excerpt' ? 'Seen in a web search' : 'Public record' };
  };
  for (const [age, report] of reports.entries()) {
    const cite = citing(report);
    for (const fact of report.profile ?? []) {
      const from = cite(fact.refs, undefined, Array.isArray(fact.value) ? fact.value[0] : fact.value);
      // Only the newest report may propose a legal name. An older one may predate a filing.
      if (!from || (fact.field === 'name' && age)) continue;
      field(fact.field, Array.isArray(fact.value) ? topicList(fact.value.join(',')).slice(0, 8).join(', ') : fact.value.trim(), from.source, from.sure, from.basis);
    }
    const { ein, corporate } = report.identifiers;
    if (ein && /^\d{2}-?\d{7}$/.test(ein)) {
      const from = cite(report.findings.find(f => f.value === ein)?.refs ?? []);
      if (from) field('ein', ein.replace(/^(\d\d)-?/, '$1-'), from.source, from.sure, from.basis);
    }
    if (corporate && /^\d{11}$/.test(corporate)) {
      // Only the business register may supply a state registration. A charity filing number identifies something else.
      const from = cite(['co-company'], s => s.outcome === 'ok' && s.url.startsWith('https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=' + corporate + '&'));
      if (from) field('registration', 'RA000599:' + corporate, from.source, from.sure, from.basis);
    }
    const { register } = report.identifiers;
    if (registration(register)) {
      const from = cite(['state-register'], s => s.outcome === 'ok');
      if (from) field('registration', register!, from.source, from.sure, from.basis);
    }
    for (const site of managed(lead) || concern ? [] : report.sites ?? []) {
      const url = organizationSiteUrl(site.platform, site.url), from = cite(site.refs);
      if (!url || !from) continue;
      if (site.platform === 'Website') field('website', url, from.source, from.sure, from.basis);
      else add({ site: { platform: site.platform, url } }, site.platform, url, from.source, from.sure, from.basis);
    }
    const names = new Set([lead.name, report.profile?.find(p => p.field === 'name')?.value, report.findings.find(f => f.label === 'Legal name')?.value]
      .filter((n): n is string => typeof n === 'string').map(subject));
    const found = contactOptions(report);
    for (const [order, c] of [...found.people, ...found.offices].entries()) {
      // Staff of a related organization are shown as evidence, never offered as this organization's.
      if (('related' in c && c.related) || !names.has(subject(c.organization)) || (!c.name && !workEmail(c.email ?? '') && !c.phone)) continue;
      // The source shown is the one that publishes the way to reach them, which is what a vetter checks.
      const line = report.channels.find(x => (x.name ?? '') === (c.name ?? '') && (c.email ? x.email === c.email : c.phone ? x.phone === c.phone : c.linkedin && x.linkedin === c.linkedin));
      const from = cite(line?.refs ?? c.refs, undefined, c.email || c.name || c.phone) ?? cite(c.refs);
      if (from) person({ name: c.name ?? '', email: c.email ?? '', phone: c.phone ?? '', role: 'role' in c ? String(c.role) : 'Organization office', linkedin: c.linkedin, ...('date' in c && c.date ? { board: { reported: String(c.date).slice(0, 10) } } : {}) },
        from.source, from.sure, from.basis, (c.name ? 30 : 0) - order - age);
    }
  }
  // No register settled who this is. What public pages say is offered as that, and the organizations it may be as choices.
  const open = lead.research?.[0];
  // Until the vetter says which organization this is, a page may be about another of the same name. The choice comes first,
  // and once it is made the search runs again with the EIN rather than keeping what was read before.
  const named = !!(lead.ein || lead.registration), several = !!open?.findings.some(f => f.label === 'Possible identity');
  if (!reports.length && open && !(named && several) && !open.resolved && !managed(lead) && !concern && !open.sources.some(s => s.outcome === 'ambiguous_match')) {
    const cite = citing(open);
    for (const f of open.findings) {
      const from = cite(f.refs, undefined, f.value.split(' · ')[0]);
      if (!from) continue;
      const key = /^Possible (mission|website|city|state|topics)$/.exec(f.label)?.[1] as Field | undefined;
      if (key) field(key, f.value, from.source, false, from.basis);
      const ein = /^(.+) · EIN (\d{2}-\d{7})$/.exec(f.value), reg = /^(.+) · (RA\d{6}:[^·]+)$/.exec(f.value);
      if (f.label === 'Possible identity' && (ein || registration(reg?.[2]))) add(ein ? { field: 'ein', value: ein[2]! } : { field: 'registration', value: reg![2]! }, (ein ?? reg)![1]!.split(' · ')[0]!,
        [(ein ?? reg)![1]!.split(' · ').slice(1).join(' · '), ein ? 'EIN ' + ein[2] : registerName(reg![2]!)].filter(Boolean).join(' · '), from.source, false, 'Public record', undefined, true);
    }
    const reachable = open.findings.filter(f => f.label === 'Possible contact').map(f => ({ f, name: f.value.split(' · ')[0]! }));
    for (const p of open.findings.filter(f => f.label === 'Possible person')) {
      const [name, ...role] = p.value.split(' · '), line = reachable.find(r => ends(r.name) === ends(name!)), from = cite((line?.f ?? p).refs, undefined, name);
      const rest = line?.f.value ?? '';
      if (from) person({ name: name!, role: role.join(' · '), email: /\S+@\S+/.exec(rest)?.[0] ?? '', phone: /\b\d{3}-\d{3}-\d{4}\b/.exec(rest)?.[0] ?? '', linkedin: /https:\S+/.exec(rest)?.[0] }, from.source, false, from.basis, 10);
    }
    for (const r of reachable.filter(r => r.name === 'Office')) {
      const from = cite(r.f.refs, undefined, r.f.value.split(' · ')[1]);
      if (from) person({ name: '', role: 'Organization office', email: /\S+@\S+/.exec(r.f.value)?.[0] ?? '', phone: /\b\d{3}-\d{3}-\d{4}\b/.exec(r.f.value)?.[0] ?? '' }, from.source, false, from.basis, 0);
    }
  }
  const hints = lead.profileHints;
  if (hints && !managed(lead)) {
    const filing = { label: 'Colorado charity filing', url: hints.source, observedAt: hints.date };
    for (const key of ['mission', 'city', 'state'] as const) if (hints[key]) field(key, hints[key], filing, true, 'Public record');
    if (hints.website && hints.websiteSource) field('website', hints.website, { ...filing, url: hints.websiteSource, observedAt: hints.websiteDate }, !!hints.checked, 'Public record');
    if (hints.checked && !concern) for (const s of hints.links ?? []) add({ site: s }, s.platform, s.url, { label: 'Organization website', url: hints.website!, observedAt: hints.checked }, true, 'On their own website');
  }
  for (const [i, p] of (hints?.people ?? []).entries())
    person({ name: p.name, role: p.role, email: p.email ?? '', phone: p.phone ?? '', linkedin: p.linkedin }, { label: p.source, url: p.url, observedAt: p.observedAt }, true, 'Public record', 20 - i);
  for (const p of people.sort((a, b) => b.score - a.score || a.at - b.at)) p.offer();
  for (const o of extra) if (!out.some(x => x.id === o.id) && !(managed(lead) && !('contact' in o.change)) &&
    !(concern && o.own) && !('field' in o.change && o.change.field === 'registration' && lead.organization)) out.push({ ...o, was: 'field' in o.change ? current(lead, o.change.field) || undefined : undefined });
  // People the directory already lists here, after everything research found.
  for (const { source, url, ...c } of lead.listed ?? []) add({ contact: c }, c.name, c.role || 'Named here', { label: source || 'Directory list', url: isPublic(url) ? url! : '' }, false, HELD);
  return out;
}

/** One offer for each value. What the organization's own website says is the one shown. */
function distinct(offers: Offer[]): Offer[] {
  const alike = (a: Change, b: Change) => 'field' in a ? 'field' in b && a.field === b.field && same(a.field, a.value, b.value)
    : 'site' in a ? 'site' in b && address(a.site.url) === address(b.site.url) : 'contact' in b && samePerson(a.contact, b.contact);
  const own = offers.filter(o => o.own);
  return own.length ? offers.filter(o => o.own || o.choice || !own.some(x => alike(x.change, o.change) && !('contact' in o.change && 'contact' in x.change && reach(o.change.contact) && !reach(x.change.contact)))) : offers;
}
const fieldOf = (o: Offer) => 'field' in o.change ? o.change.field : 'site' in o.change ? 'site' : 'contact';
const show = (lead: LeadRow) => ({ change, ...o }: Offer): Shown => ({ ...o, field: fieldOf({ change, ...o }), ...(onRecord(lead, change) && { saved: true }) });

/** The saved research on one subject, kept close to the question: who and what was found, where, and what to try next. */
export function evidence(lead: LeadRow, topic: Topic, offers: Offer[]): Evidence {
  const view = show(lead);
  const fields: string[] = topic === 'place' ? ['city', 'state'] : topic === 'identity' || topic === 'ein' || topic === 'registration' ? ['ein', 'registration', 'name'] : topic === 'details' ? [] : [topic];
  const pattern = {
    contact: /past role|earlier reported role|board|officer|works with/i, website: /web ?site|overview/i,
    mission: /overview|program|purpose|mission|service/i, topics: /overview|program|topic|partner|service/i,
    place: /^(?:.*city|state|.*address|.*location)/i, details: /overview|program|works with|partner|past role/i,
  }[topic as 'contact'] ?? /ein|business id|registration|charity|filing|status|legal name|irs|city|state/i;
  const pages: Evidence['pages'] = [], seen = new Set<string>(), reports = lead.research ?? [];
  for (const report of reports) for (const f of report.findings) {
    const s = report.sources.find(x => f.refs.includes(x.id) && supported(x) && isPublic(x.url));
    const key = words(f.label + f.value).slice(0, 160);
    // A raw search excerpt, or a name to be chosen on its own card, is not a finding.
    if (!s || !pattern.test(f.label) || /^Possible (?:web match|professional connection|identity)$|difference|coverage|requirement/i.test(f.label) || seen.has(key) || pages.length >= 8) continue;
    seen.add(key);
    pages.push({ label: f.label, value: f.value.slice(0, 420), source: { label: s.label, url: s.url, observedAt: s.observedAt } });
  }
  const purpose = PURPOSE[topic] ?? 'Everything';
  const latest = reports.find(r => r.purpose === purpose) ?? reports[0];
  const related = topic !== 'contact' ? [] : reports.flatMap(r => r.people.filter(p => p.related || r.related.includes(p.organization)).map(p => ({ p, s: r.sources.find(x => p.refs.includes(x.id) && isPublic(x.url)) })));
  for (const { p, s } of related.slice(0, 4)) if (s) pages.push({ label: 'At ' + p.organization, value: [p.name, p.role].filter(Boolean).join(' · '), source: { label: s.label, url: s.url, observedAt: s.observedAt } });
  return {
    people: topic === 'contact' ? offers.filter(o => 'contact' in o.change).slice(0, 10).map(view) : [],
    values: offers.filter(o => topic !== 'contact' && fields.includes(fieldOf(o)) || topic === 'website' && fieldOf(o) === 'site').slice(0, 10).map(view),
    pages, checked: [...(latest?.coverage ?? []).filter(c => c.label !== 'Organization agents').slice(0, 10).map(c => ({ label: c.label, ok: c.outcome === 'ok' || c.outcome === 'partial' })), ...regular(lead, topic)],
    // Only questions the research can go and answer. What a register adapter asks of a person is asked on its own card.
    questions: [...new Set((latest?.questions ?? []).filter(q => !/\b(?:confirm|business ID|EIN|official website or|snapshot|disagree)/i.test(q)))].slice(0, 3),
    searches: (managed(lead) ? topic === 'contact' ? ['Governance' as const] : [] : [...new Set<Purpose>([purpose, 'Everything'])])
      .map(p => ({ purpose: p, label: reports.some(r => r.purpose === p) ? SEARCH[p] : SEARCH[p].replace('Dig further', 'Dig') })),
    asks: ASKS[topic] ?? [],
  };
}
/** The last regular register check, so one that failed is seen to have failed. */
function regular(lead: LeadRow, topic: Topic) {
  const w = lead.registerWatch;
  return w && ['identity', 'ein', 'registration'].includes(topic) ? [{ label: `the regular state register check of ${w.triedAt.slice(0, 10)}`, ok: w.outcome === 'ok' }] : [];
}
const PURPOSE: Partial<Record<Topic, Purpose>> = { contact: 'Governance', website: 'Registration', place: 'Registration', city: 'Registration', state: 'Registration', ein: 'Registration', identity: 'Registration',
  registration: 'Registration', name: 'Registration', mission: 'Program fit', topics: 'Program fit' };
const SEARCH: Record<Purpose, string> = { Everything: 'Dig further into everything', Governance: 'Dig further into who leads it', 'Program fit': 'Dig further into what it does',
  Registration: 'Check the registration and EIN', Identity: 'Dig further into who it is', Partnership: 'Dig into partners' };
const LOOKING: Partial<Record<Purpose, string>> = { Everything: 'Reading their filings, tax returns, website and the web', Governance: 'Finding who leads it and how to reach them',
  'Program fit': 'Reading about what the organization does', Registration: 'Checking the registers for its website and location' };
const ASKS: Partial<Record<Topic, string[]>> = {
  contact: ['Who leads the programs here?', 'Find staff and professional email addresses', 'Who sits on the board?'],
  website: ['Find their website', 'What social pages do they have?'], mission: ['What does this organization do?', 'Who does it serve?'],
  topics: ['What programs does it run?', 'How does it fit our child trafficking priorities?'],
  place: ['Where is this organization based?'], details: ['What does this organization do?', 'Which claims need confirmation?'],
};

/** Whether research for this purpose was already tried. An outage counts for a day, an answer for thirty, found or not. */
function tried(lead: LeadRow, purpose: Purpose, now: number, told: Context['told'] = {}) {
  return (lead.research ?? []).some(r => {
    if (r.purpose !== purpose || r.identityChanged || Date.parse(r.at) < DEEPER || overtaken(r, told)) return false;
    // The vetter has since said which organization this is, so the same search will now find it.
    if (!r.resolved && (lead.ein || lead.registration) && r.findings.some(f => f.label === 'Possible identity')) return false;
    if (!r.resolved && ['ein', 'registration'].some(f => (told[f] ?? '') > r.at)) return false;
    const down = !r.resolved && r.sources.length > 0 && !r.sources.some(s => supported(s) || s.outcome === 'ambiguous_match' || s.outcome === 'not_found_in_source');
    return now - Date.parse(r.at) < (down ? DAY : 30 * DAY);
  });
}

export interface Context { passed?: string[]; extra?: Offer[]; now: number;
  /** When each detail was last saved from the discussion. */ told?: Partial<Record<string, string>>;
  /** Websites already read, by host. Absent when this workspace cannot read one. */ read?: Record<string, { at: string; ok: boolean }>;
  /** Websites opened so far, and whether some still wait to be. Absent when this workspace cannot open one. */ sites?: Sites; unopened?: boolean;
  /** What the registers list under this name. Null before the first look. Absent when this workspace cannot look, and then every step stays open. */ match?: Matched | null }
const conflicted = (r?: HistoryEntry) => !!r && !r.resolved && r.sources.some(s => s.outcome === 'ambiguous_match');
/** A search that could not tell who this is, when the vetter has since said something that may settle it. */
const overtaken = (r: HistoryEntry, told: Context['told'] = {}) => conflicted(r) &&
  (r.sources.some(s => s.detail === MOVED) || ['website', 'city', 'state', 'ein', 'registration', 'name'].some(f => (told[f] ?? '') > r.at));

/** News that changes how to treat the organization. A register's own entry is a fact. A page's word for it is not, so the last confirmed standing is kept. */
function alerts(lead: LeadRow): (Omit<Card, 'more' | 'items' | 'placeholder'>)[] {
  const report = reusableResearch(lead)[0], day = (at: string) => at.slice(0, 10), out: ReturnType<typeof alerts> = [];
  const cited = (s: Source) => ({ label: s.label, url: s.url, observedAt: s.observedAt });
  const latest = latestStanding(lead), registered = latest && isPublic(latest.source.url) ? latest : undefined;
  const remove = 'Marking it keeps it in the directory under that word, and you can bring it back.';
  if (registered?.gone) out.push({ id: 'alert:' + hash('gone' + registered.number), kind: 'alert', topic: 'identity', weak: true, mark: registered.ended,
    text: 'The state register no longer lists this organization.', proof: { source: registered.source, confirmed: false },
    hint: `It listed registration ${registered.number} as ${registered.status} on ${day(registered.source.observedAt)}. The last two checks did not find it. Some registers list active organizations only. ${remove}` });
  else if (registered?.ended) out.push({ id: 'alert:' + hash(registered.status + registered.number), kind: 'alert', topic: 'identity', mark: registered.ended,
    text: `The state register ${registered.was ? 'now ' : ''}lists this organization as ${registered.status}.`, proof: { source: registered.source, confirmed: true, quote: [registered.status, registered.number && 'registration ' + registered.number].filter(Boolean).join(' · ') },
    hint: [`This is the register’s entry for registration ${registered.number}, read ${day(registered.source.observedAt)}.`, registered.was && `It said ${registered.was} until the check of ${day(registered.changedAt!)}.`, remove].filter(Boolean).join(' ') });
  if (!report) return out;
  // Standing with a charity registry is about asking for donations. The organization still exists, so there is nothing to mark.
  const barred = report.findings.find(f => f.label === 'Charity standing' && / · may not ask for donations$/.test(f.value)), registry = barred && report.sources.find(s => barred.refs.includes(s.id) && supported(s) && isPublic(s.url));
  if (registry) out.push({ id: 'alert:' + hash(barred.value), kind: 'alert', topic: 'identity', text: 'The state’s charity registry says this organization may not ask for donations.', proof: { source: cited(registry), confirmed: true, quote: barred.value },
    hint: `From the registry’s list dated ${registry.date ?? day(registry.observedAt)}. A missed filing can cause this, and it can be put right. The organization still exists.` });
  for (const f of report.findings.filter(f => f.label === 'Status report').slice(0, 2)) {
    const source = report.sources.find(s => f.refs.includes(s.id) && supported(s) && isPublic(s.url)), [kind, ...said] = f.value.split(' · ');
    if (!source) continue;
    const verb = { closed: 'has closed', dissolved: 'has been dissolved', merged: 'has merged with another', revoked: 'had its registration or tax exemption revoked', suspended: 'has been suspended' }[kind!] ?? 'has changed standing';
    const unnumbered = registered?.number && !said.join(' ').includes(registered.number) && `Those words do not give registration ${registered.number}, so they may be about another organization.`;
    const still = registered ? `The register still lists them as ${registered.status}, read ${day(registered.source.observedAt)}.` : 'No register confirms it.';
    out.push({ id: 'alert:' + hash(f.value), kind: 'alert', topic: 'identity', weak: true, mark: kind![0]!.toUpperCase() + kind!.slice(1), text: `A page on ${host(source.url)} says this organization ${verb}. I have not confirmed it.`,
      proof: { source: cited(source), confirmed: false, quote: said.join(' · ') },
      hint: [unnumbered, still, 'Nothing on the record was changed.'].filter(Boolean).join(' ') });
  }
  return out;
}

/** Why an organization is set aside, when its register or a report says. One that ended stays in the list. */
function closed(lead: LeadRow) {
  const last = latestStanding(lead), ended = endedAs(lead);
  return (last?.gone ? 'The state register no longer lists this organization.' : last?.ended ? `The state register lists this organization as ${last.status}.` : 'This organization is marked closed.') +
    (ended ? ` It stays in the directory, marked ${ended}.` : ' It stays in the directory.') + ' Bring it back to update its details.';
}

/** The cards left for this record, most useful first, and the research worth doing before the vetter reaches them. */
export function agenda(lead: LeadRow, { passed = [], extra, now, told, read, match, sites: checked, unopened }: Context): Agenda {
  const serial = match !== undefined && !managed(lead);
  const offers = distinct(vetted(lead, collect(lead, extra), checked)), gone = new Set(passed), view = show(lead);
  const open = offers.filter(o => !onRecord(lead, o.change));
  const more = (topic: Topic) => evidence(lead, topic, offers);
  const contacts = roster(lead), known = !!lead.organizationProfile?.contact?.name,
    // A named person is a contact, whether or not a way to reach them is published. Nothing asks the vetter to fill that in.
    reached = contacts.some(c => c.name) || known;
  const filled: [string, boolean][] = managed(lead) ? [['contact', reached]] : [
    ['name', !!lead.name], ['mission', !!lead.mission], ['website', !!lead.website], ['city', !!lead.city], ['state', !!lead.state],
    ['topics', !!lead.topics?.length], ['EIN or state registration', !!(lead.ein || lead.registration)], ['contact', reached]];
  const missing = filled.filter(([, ok]) => !ok).map(([label]) => label);
  const left = { done: filled.length - missing.length, total: filled.length, missing };
  const card = (c: Omit<Card, 'more' | 'items' | 'placeholder'> & { items?: Offer[]; placeholder?: string }): Card =>
    ({ placeholder: 'Type an answer, paste details or ask a question…', ...c, items: (c.items ?? []).map(view), more: more(c.topic as Topic) });
  if (lead.status === 'Closed') return { cards: [card({ id: 'closed', kind: 'closed', topic: 'details', text: closed(lead) })], ahead: [], left, steps: [] };

  // ── What to research before it is asked for.
  const want: Purpose[] = [];
  const offered = (f: string) => open.some(o => fieldOf(o) === f);
  const usable = reusableResearch(lead), newest = lead.research?.[0];
  // A conflict the vetter has answered since is looked at again before anything is asked. One they passed over holds nothing up.
  const again = !!newest && overtaken(newest, told), disputed = conflicted(newest) && !again && !gone.has('identity') && !gone.has('match') && !(serial && match && compare(lead, offers, match, checked).some(m => confirms(lead, m)));
  if (!usable.length) { if (!managed(lead)) want.push('Everything'); }
  else if (!managed(lead)) {
    if (['website', 'city', 'state'].some(f => !lead[f as 'city'] && !offered(f))) want.push('Registration');
    // What it says of itself and its tradition, already on the record, are what it does. Nothing is looked for that is already here.
    if (['mission', 'topics'].some(f => !current(lead, f as Field) && !offered(f)) && !(lead.about && lead.tradition)) want.push('Program fit');
  }
  const goodContact = open.some(o => 'contact' in o.change && o.change.contact.name && reach(o.change.contact) && !/registered agent/i.test(o.change.contact.role ?? ''));
  // Who to talk to is the hardest thing to find and the first thing needed, so it is looked for before the rest.
  const settled = usable.length || managed(lead) || (tried(lead, 'Everything', now, told) && !disputed && !offers.some(o => o.choice && !gone.has(o.id)));
  if (!known && !contacts.some(c => c.name && reach(c)) && !goodContact && settled) want.unshift('Governance');
  const ahead: Agenda['ahead'] = disputed ? [] : again ? [{ purpose: 'Everything' as const, label: 'Using what you told me to settle which organization this is' }]
    : want.filter(p => !tried(lead, p, now, told)).map(purpose => ({ purpose, label: LOOKING[purpose]! }));
  // A website on the record that was never read is read before anything else. It is quick and answers the most.
  const site = host(lead.website), before = read?.[site];
  if (read && site && !managed(lead) && !flagged(lead) && !isDirectorySite(lead.website) && !(before && now - Date.parse(before.at) < (before.ok ? 30 : 1) * DAY))
    ahead.unshift({ purpose: 'Website', label: 'Reading ' + site, site: lead.website! });
  const waiting = (topic: Topic): Purpose | undefined => ahead.find(a => a.purpose === (PURPOSE[topic] ?? 'Everything') || a.purpose === 'Everything')?.purpose as Purpose | undefined;
  const today = new Date(now).toISOString().slice(0, 10);
  const lookedAt = (purpose: Purpose) => {
    const day = lead.research?.find(r => r.purpose === purpose || r.purpose === 'Everything')?.at.slice(0, 10);
    return day && (day === today ? 'today' : 'on ' + day);
  };

  const cards: Card[] = [];
  const push = (c: Card) => { if (!gone.has(c.id)) cards.push(c); };
  const listing = (fs: string[]) => lead.show && fs.some(f => ['name', 'city', 'state', 'topics'].includes(f)) ? 'This also updates the public listing.'
    : lead.demoStage && fs.some(f => ['ein', 'registration'].includes(f)) ? 'This removes the demo stage and the fictional campaign.' : undefined;
  if (disputed && !serial) push(card({ id: 'identity', kind: 'identity', topic: 'identity', expects: 'ein', weak: true, placeholder: 'An EIN such as 12-3456789…',
    text: unsettled(lead, newest!), pass: lead.ein || lead.registration ? 'It is right, go on' : 'Go on without it' }));
  if (again && !serial) push(card({ id: 'again', kind: 'identity', topic: 'identity', expects: 'ein', waiting: 'Everything', pass: 'Go on without it', placeholder: 'An EIN such as 12-3456789…',
    text: 'I am checking again which organization this is, with what you have told me.' }));

  const choices = open.filter(o => o.choice && !gone.has(o.id));
  if (choices.length && !serial && !disputed && !lead.ein && !lead.registration) push(card({ id: 'identity', kind: 'identity', topic: 'identity', expects: 'ein', items: choices.slice(0, 4), placeholder: 'An EIN such as 12-3456789…',
    text: choices.length === 1 ? `I found one organization that fits: ${choices[0]!.label}, in ${choices[0]!.value.split(' · ')[0]}. Is this them?` : `${choices.length} organizations go by this name or close to it. Which one is this?`,
    hint: 'Choose one and I will fill in the rest from its filings.' }));
  for (const a of alerts(lead)) push(card(a));
  const byField = new Map<Field, Offer[]>();
  for (const o of open) if (!o.choice && 'field' in o.change && !gone.has(o.id) && !(serial && ['ein', 'registration'].includes(o.change.field))) byField.set(o.change.field, [...byField.get(o.change.field) ?? [], o]);
  const ready: Offer[] = [], differ: Field[] = [];
  for (const f of ['mission', 'website', 'street', 'city', 'state', 'postalCode', 'topics', 'ein', 'registration'] as Field[]) {
    const found = byField.get(f);
    if (!found) continue;
    const now = current(lead, f);
    // A mission or topics a vetter wrote are theirs. Other wording stays in the evidence and is not raised as a conflict.
    if (now && (f === 'mission' || f === 'topics')) continue;
    // The organization's own website settles a detail between sources, and one the record already agrees with is not raised again.
    const own = found.find(o => o.own);
    if (now && offers.some(o => o.own && 'field' in o.change && o.change.field === f && same(f, o.change.value, now))) continue;
    if (own) {
      const others = [...new Set(found.filter(o => !o.own && o.sure).map(o => o.value))];
      ready.push({ ...own, ...(now && f !== 'website' && { off: true }), ...(others.length && { note: 'Other sources say ' + others.slice(0, 2).join(' and ') + '.' }) });
      continue;
    }
    if (!now && (found.length === 1 || f === 'mission' || f === 'topics' || new Set(found.map(o => o.sure)).size > 1 && found.filter(o => o.sure).length === 1))
      ready.push(found.find(o => o.sure) ?? found[0]!);
    else differ.push(f);
  }
  // A city without its own state would describe nowhere, so the two are taken or left together.
  if (ready.some(o => o.off && ['city', 'state'].includes(fieldOf(o)))) for (const [i, o] of ready.entries()) if (o.own && ['city', 'state'].includes(fieldOf(o))) ready[i] = { ...o, off: true };
  const sites = open.filter(o => 'site' in o.change && !gone.has(o.id) && !(lead.sites ?? []).some(s => 'site' in o.change && s.platform === o.change.site.platform))
    .filter((o, i, all) => !all.some((x, j) => 'site' in x.change && 'site' in o.change && x.change.site.platform === o.change.site.platform && x.own && (!o.own || j < i))).slice(0, Math.max(0, 10 - (lead.sites?.length ?? 0)));
  ready.push(...sites.map(o => o.own && !o.sure ? { ...o, off: true } : o));
  // People and the office belong in the same proposal: everything their website lists, or else the best person a trusted source gives.
  const reachable = open.filter(o => 'contact' in o.change && !gone.has(o.id) && !/registered agent/i.test(o.change.contact.role ?? ''));
  const published = reachable.filter(o => o.own), trusted = reachable.filter(o => 'contact' in o.change && o.change.contact.name && reach(o.change.contact) && o.sure);
  if (!serial) ready.push(...published, ...(ready.length && !reached && !published.some(o => trusted.includes(o)) ? trusted.slice(0, 1) : []));
  // In steps, everyone found is one list with one yes, so the vetter never saves people one at a time. Whoever can be reached comes first,
  // since the first person saved is the primary contact. Someone found alone is asked about by name below.
  const person = (o: Offer) => 'contact' in o.change ? o.change.contact : { name: '', email: '', phone: '' } as Contact;
  /** A way to reach someone already saved, which the record does not have. */
  const adds = (o: Offer) => reach(person(o)) && contacts.some(c => !reach(c) && samePerson(c, person(o)));
  const everyone = !serial || gone.has('board') ? [] : reachable.filter(o => person(o).name && (!reached || o.own || o.sure || person(o).board || adds(o)))
    .sort((a, b) => Number(b.sure && reach(person(b))) - Number(a.sure && reach(person(a))) || Number(b.sure) - Number(a.sure))
    .filter((o, i, all) => all.findIndex(x => samePerson(person(x), person(o))) === i).slice(0, Math.max(0, CONTACTS - contacts.length))
    .map(o => o.sure || person(o).board ? o : { ...o, off: true });
  const more1 = reached && everyone.length === 1 && adds(everyone[0]!), together = everyone.length > 1 || more1, seated = everyone.every(o => person(o).board);
  if (together) {
    const office = reachable.map(person).find(c => !c.name && reach(c)), top = person(everyone[0]!), mixed = everyone.some(o => o.off);
    push(card({ id: 'board', kind: 'ready', topic: 'contact', expects: 'contact', items: everyone, weak: everyone.every(o => !o.sure), placeholder: 'Maria Lopez, program director, maria@example.org…',
      text: more1 ? `I found a way to reach ${top.name}. Save it?` : seated ? `${everyone.length} people are listed on the board. Save them all as board members?`
        : `I found ${everyone.length} people${top.role ? `, starting with ${top.name}, ${top.role}` : ''}. ${mixed ? 'Save those ticked?' : 'Save them all?'}`,
      hint: [!reached && office && `The office can be reached at ${office.email || office.phone}.`, mixed && 'Those not ticked were only seen on other pages.', 'Nobody is emailed by this.'].filter(Boolean).join(' ') }));
  }
  // Everyone a source lists on the board is offered together, to be saved with one yes.
  const board = together || serial && !reached && everyone.length ? [] : open.filter(o => 'contact' in o.change && !!o.change.contact.board && !gone.has(o.id) && !ready.some(r => 'contact' in r.change && 'contact' in o.change && samePerson(r.change.contact, o.change.contact)))
    .filter((o, i, all) => all.findIndex(x => 'contact' in x.change && 'contact' in o.change && samePerson(x.change.contact, o.change.contact)) === i).slice(0, Math.max(0, CONTACTS - contacts.length));
  if (board.length) push(card({ id: 'board', kind: 'ready', topic: 'contact', items: board, weak: board.every(o => !o.sure),
    text: board.length === 1 ? `${board[0]!.label} is listed on the board. Save them as a board member?` : `${board.length} people are listed on the board. Save them all as board members?`,
    hint: 'Each one appears under People, where you can look them up. Nobody is emailed by this.' }));
  const own = ready.filter(o => o.own);
  if (serial) ready.splice(0, ready.length, ...ready.filter(o => !('contact' in o.change)));
  if (ready.length && !serial) push(card({ id: 'ready', kind: 'ready', topic: 'details', items: ready, notice: listing(ready.map(fieldOf)), weak: ready.every(o => !o.sure),
    text: own.length ? proposal(ready) :
      `I found their ${listed([...new Set(ready.map(o => 'site' in o.change ? o.label + ' page' : o.label === 'EIN' ? 'EIN' : 'contact' in o.change ? 'contact, ' + o.label : o.label.toLowerCase()))])}. ` +
      (usable.length ? 'Nothing on the record conflicts.' : 'No register lists them yet, so this comes from public pages.') }));

  const settling = ready.some(o => !o.off && 'contact' in o.change && o.change.contact.name && reach(o.change.contact));
  if (!reached && !settling && !together) {
    const found = open.filter(o => !ready.includes(o)).filter(o => 'contact' in o.change && !gone.has(o.id) && !/registered agent/i.test(o.change.contact.role ?? ''));
    const top = found.filter(o => 'contact' in o.change && o.change.contact.name && reach(o.change.contact)).slice(0, 3);
    const named = found.filter(o => 'contact' in o.change && o.change.contact.name).slice(0, 3);
    // One office line is enough. Others are in the evidence.
    const offices = contacts.some(c => !c.name && reach(c)) ? [] : found.filter(o => 'contact' in o.change && !o.change.contact.name).slice(0, 1);
    const wait = waiting('contact'), when = lookedAt('Governance');
    const best = top.length ? top : wait ? [] : [...named, ...offices].slice(0, 3);
    const who = (o: Offer) => 'contact' in o.change ? o.change.contact : { name: '', email: '', phone: '' } as Contact;
    const means = (c: Contact) => c.email ? 'their published work email is ' + c.email : c.phone ? 'their published number is ' + c.phone : 'their LinkedIn profile is public';
    const lead1 = best[0] && who(best[0]), past = (usable[0]?.findings ?? []).find(f => f.label === 'Past role')?.value.split(' · ');
    const office = offices[0] && who(offices[0]), officeLine = office && (office.email || office.phone);
    const read = /(\d+) pages? opened/.exec(lead.research?.find(r => r.purpose === 'Governance' || r.purpose === 'Everything')?.coverage.find(c => c.label === 'AI reading of public pages')?.detail ?? '')?.[1];
    // A role known only from an old return is stated with its year, never as today's.
    const year = best[0] && /(\d{4}) federal return/.exec(best[0].basis)?.[1];
    const holds = !lead1?.role ? ' works there' : year ? ` was ${lead1.role} on their ${year} federal return` : ` is listed as ${lead1.role}`;
    // A registered agent is never offered as the contact. Saying nobody was found while one is named reads as a miss, so they are named for what they are.
    const agent = open.map(o => 'contact' in o.change ? o.change.contact : null).find(c => c?.name && /registered agent/i.test(c.role ?? ''));
    const agentLine = agent ? ` The register names ${agent.name} as its registered agent. That is who receives legal mail, and at a small company it is often the owner. If they are your contact, type their name and role.` : '';
    const text = top.length ? `${lead1!.name}${holds}, and ${means(lead1!)}.`
      : best.length && named.length ? `${lead1!.name}${holds}. Save them as a contact?`
      : best.length ? `I could not confirm who leads it. The office can be reached at ${officeLine}.` + (past ? ` ${past[0]} was ${past[1]} before.` : '') + ' Do you know someone there?'
      : wait ? 'I am looking for who leads this organization. If you already know someone there, tell me now.'
      : when ? `I looked ${when}${read && Number(read) ? `, reading their filings and ${read} web page${read === '1' ? '' : 's'},` : ''} and found nobody with a published role.${past ? ` ${past[0]} was ${past[1]} before.` : ''}${agentLine} Do you know someone there?` : `${agentLine} Do you know someone there?`.trim();
    // Skipping the question does not refuse a person found later.
    push(card({ id: best.length ? 'contact' : 'ask:contact', kind: 'contact', topic: 'contact', expects: 'contact', items: best, text, weak: !top.some(o => o.sure), ...(wait && !top.length && { waiting: wait }),
      placeholder: 'Maria Lopez, program director, maria@example.org…', hint: 'Saving a contact is private and gives them no access.' }));
  }
  for (const f of differ) {
    const found = byField.get(f)!, was = current(lead, f);
    push(card({ id: 'differ:' + f, kind: 'difference', topic: f, expects: f === 'city' || f === 'state' ? 'place' : f, items: found.slice(0, 3), notice: listing([f]), weak: !found.some(o => o.sure),
      text: was ? `The record says ${registerName(was)}. ${found.length > 1 ? 'I found other values.' : `I found ${found[0]!.value}.`} Which is right?` : `The sources disagree on the ${LABEL[f].toLowerCase().replace('ein', 'EIN')}. Which is right?` }));
  }
  const legal = byField.get('name')?.[0];
  if (legal && !same('name', legal.value, lead.name)) push(card({ id: 'differ:name', kind: 'difference', topic: 'name', expects: 'name', items: [legal], notice: listing(['name']),
    text: `The register lists this organization as ${legal.value}. The record says ${lead.name}. Use the legal name?` }));

  const ask = (id: string, topic: Topic, empty: boolean, offeredNow: boolean, text: string, placeholder: string) => {
    if (!empty || offeredNow || managed(lead)) return;
    const wait = waiting(topic);
    push(card({ id, kind: 'ask', topic, expects: topic, text, placeholder, weak: !wait, ...(wait && { waiting: wait }) }));
  };
  const offering = (...fs: string[]) => [...ready.map(fieldOf), ...differ].some(f => fs.includes(f));
  ask('ask:website', 'website', !lead.website, offering('website'), 'I have not confirmed a website. What is their address, if they have one?', 'example.org…');
  ask('ask:mission', 'mission', !lead.mission, offering('mission'), 'What does this organization do? A sentence or two is enough.', 'They run…');
  ask('ask:place', 'place', !lead.city || !lead.state, offering('city', 'state'), 'Where are they based?', 'City and state…');
  ask('ask:topics', 'topics', !lead.topics?.length, offering('topics'), 'Which topics do they work on?', 'prevention, survivor support…');
  if (!serial) ask('ask:ein', 'ein', !lead.ein && !lead.registration, offering('ein', 'registration'), 'I have no EIN or state registration for them. Do you know their EIN?', '12-3456789…');
  if (serial) return inTurn(lead, { cards, ready, ahead, left, offers, gone, card, reached, disputed, newest, listing, people: published, match: match ?? null, sites: checked, unopened, now });
  // One order for every record. Anything research may still answer waits behind what the vetter can settle now.
  // While everything is still being looked up, who to talk to comes first: a vetter may know that and no search is sure to find it.
  const place = (c: Card) => c.id === 'again' || c.id === 'ready' && own.length ? -1 : c.waiting && c.topic === 'contact' ? 0 : STEPS.indexOf(stepOf(c));
  cards.sort((a, b) => Number(!!a.waiting) - Number(!!b.waiting) || place(a) - place(b));
  if (!cards.length) cards.push(card({ id: 'done', kind: 'done', topic: 'details', placeholder: 'Add anything else, or ask a question…',
    text: !missing.length ? 'This record is complete.' : 'That is everything I could find. Still open: ' + missing.join(', ') + '.' }));
  const unfilled = { organization: !lead.ein && !lead.registration && !managed(lead), details: missing.some(m => !/^(?:EIN|contact)/.test(m)), contact: !reached };
  const still = STEPS.filter(key => unfilled[key] || cards.some(c => stepOf(c) === key));
  const at = cards[0]?.waiting ? still[0] : cards[0] && cards[0].kind !== 'done' ? stepOf(cards[0]) : undefined;
  const steps = STEPS.map((key): Step => ({ key, label: STEP[key], state: key === at ? 'now' : still.includes(key) ? 'open' : 'done' }));
  return { cards, ahead, left, steps };
}
/** Introduces what their own website says, and what one yes will save. */
export function proposal(ready: Offer[]) {
  const own = ready.filter(o => o.own), off = ready.filter(o => o.off).length, parts = [`I read ${host(own[0]!.source.url)}${own.length < ready.length ? ' and checked the registers' : ''}. Here is what I found.`];
  parts.push(off === ready.length ? 'Tick what should be saved.' : ready.length > 1 ? 'Say yes to save it all.' : 'Say yes to save it.');
  if (off && off < ready.length) parts.push('What differs from the record, or may not be theirs, is not ticked.');
  return parts.join(' ');
}
const STEPS = ['organization', 'details', 'contact'] as const;
const STEP = { organization: 'Who they are', details: 'What they do and where', contact: 'Who to talk to' };
const stepOf = (c: Card): typeof STEPS[number] => c.kind === 'identity' || c.kind === 'alert' ? 'organization' : c.topic === 'contact' ? 'contact' : 'details';
/** What does not agree, and the one thing that would settle it. Never asks for what the record already holds. */
function unsettled(lead: LeadRow, report: HistoryEntry) {
  const [against] = report.sources.filter(s => s.outcome === 'ambiguous_match'), named = /^It names |^This EIN belongs/.test(against?.detail ?? '') ? ' ' + against!.detail : '';
  const held = lead.ein ? 'EIN ' + lead.ein : lead.registration ? registerName(lead.registration.authority + ':' + lead.registration.number) : '';
  return held ? `The record has ${held}, and ${against!.label} does not agree with it.${named} Is ${held} right? If not, type the right one.`
    : `${against!.label} lists more than one organization this could be, so I have not filled anything in.${named} Do you have their EIN?`;
}
