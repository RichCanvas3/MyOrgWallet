// UPDATE ORGANIZATION, THE SEQUENCE: one message from the vetter's assistant is one pass through this graph.
//
//   load the record → do what the vetter sent → work out what is left → name the research worth doing next
//
// Every pass starts from the record and the discussion in the vault, so a vetter who comes back goes on from the same point. Code
// decides each branch. The panel asks for the research this graph names (`ahead`) while the vetter answers cards, so
// the next question is usually ready before they reach it. The A2A door (a2a.ts) supplies each dependency as its own
// admitted structured turn. The vault checks the role, the version and the fields of every write again.
import { CONTACTS, isPersonKey } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import { latestStanding, researchPurposes, reusableResearch, type Purpose } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import type { DiscussionEntry, DiscussionTurn, FoundPhoto } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';
import { REGISTER_NUMBER, REGISTERS, registerName, registration } from '../../../sos-lookup-mcp/src/profile/registers.js';
import { agenda, collect, current, managed, onRecord, roster, samePerson, topicList, type Agenda, type Card, type Change, type Cited, type Context, type Contact, type Field, type LeadRow, type Offer, type Site, type Topic } from './update-agenda.js';
import { interpret, readAnswer, type AnswerModel } from './update-answer.js';
import type { Drilled } from './update-drill.js';
import { hasWork, mergeWork, type Candidate, type Work } from '../../../sos-lookup-mcp/src/profile/organization-work.js';
import { isName } from '../../../sos-lookup-mcp/src/profile/profile-text.js';
import { homeOf, opened, openSites, siteHost, unopened, vetted, type Sites, type Visit } from './update-sites.js';
import { namedSection, type Intent, type Section } from './update-intent.js';
import { askedAbout, proper, type Who } from './update-who.js';
import { COVERS, matchDetails, matchOffers, readNumber, want, wantKey, type Matched, type Want } from './update-match.js';
import { namedSite, type SiteReading } from './update-site.js';
import { signerOffers, type FinanceRead, type Signer } from './update-finance.js';
import { financeNotes, mergeFinances, moneyAnswer, moneyAsked, type Finances } from '../../../sos-lookup-mcp/src/profile/organization-finances.js';
import { alertsOf, alertsSaid, HOME_DOWN, mergeChecks, type Alerts, type Checks } from '../../../sos-lookup-mcp/src/profile/organization-alerts.js';
import { nameKey } from './nationwide-registers.js';
import type { Portrait } from './update-picture.js';
import { personKey } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import { validImage, type LeadImage } from '../../../sos-lookup-mcp/src/profile/lead-image.js';
import { isDirectorySite, organizationSiteUrl } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';

/** The conversation about one organization, with what its returns, registers and the web last said. */
export interface LeadDiscussion { turns: DiscussionTurn[]; finances?: Finances; checks?: Checks; candidates?: Candidate[]; decided?: string[]; initiatives?: { title: string; priority: string }[] }
export interface UpdateRequest {
  lead: string; do: 'open' | 'accept' | 'answer' | 'research' | 'undo' | 'revisit' | 'close' | 'reopen' | 'read' | 'idea' | 'match' | 'who' | 'finance' | 'checks' | 'picture';
  /** The person this is about. The step is then Update person (update-person.ts). */ person?: string;
  /** What to do with the initiative idea named in `items`. */ decision?: 'used' | 'dismissed';
  /** The website to read. */ site?: string; /** The person to look for at this organization. */ name?: string;
  /** Where else to look, or the number to check, when the question is which organization this is. */ state?: string; ein?: string; number?: string;
  /** The vetter asked for it, so it is done even when it was done lately. */ again?: boolean;
  /** A photo the vetter adds to this person, or null to take it away. */ image?: Pick<LeadImage, 'type' | 'data'> | null;
  text?: string; card?: string; items?: string[];
  /** Findings and questions turned down now. They stay turned down until a vetter asks for them back. */
  skip?: string[];
  /** Drops a typed answer that was read back. */
  discard?: boolean;
  /** Asks for the discussion so far, when the panel opens. */
  log?: boolean;
  /** Values the vetter typed and is now confirming. They are saved as the vetter's own, never with a public source. */
  typed?: Change[]; purpose?: Purpose; undo?: Undo; archetype?: string; runRef?: string;
}
/** What a save replaced, and what it wrote. A detail changed again since is left alone by an undo. */
export interface Undo { version: string; set: Record<string, unknown>; after?: Record<string, unknown> }
export interface Answered { text: string; runRef?: string; research?: unknown; suggestions?: { field?: string; value?: unknown; source?: string; url?: string; observedAt?: string }[] }
export interface UpdateDeps {
  read(id: string): Promise<LeadRow | null>;
  record(args: Record<string, unknown>): Promise<{ savedLead?: LeadRow }>;
  /** Changes the stage, through the same command as the funnel's own buttons. */
  mark(args: { candidate: string; status: 'Closed' | 'Listed'; version: string }): Promise<unknown>;
  research(lead: string, purpose: Purpose): Promise<unknown>;
  ask(question: string): Promise<Answered>;
  /** Digs until public evidence settles the question. Null when the question is not about the organization's public life. */
  drill?(lead: LeadRow, question: string): Promise<Drilled | null>;
  /** Reads an organization's website for everything it states. Null when it cannot be opened. */
  site?(lead: LeadRow, url: string): Promise<SiteReading | null>;
  /** Looks for this organization in the state registers and the IRS list, and lays out what each entry says. */
  match?(want: Want, key: string): Promise<Matched>;
  /** Checks that a person is at this organization, then looks for a way to reach them. Null when nothing could be searched. */
  who?(lead: LeadRow, person: { name: string; role?: string }, match: Matched | null, signers: Signer[]): Promise<Who | null>;
  /** Reads the organization's tax returns and federal audits. */
  finance?(ein: string): Promise<FinanceRead>;
  /** Reads what a funder would ask about: every register that answers, its own return, and reports on the web. */
  checks?(lead: LeadRow, ein: string): Promise<Checks>;
  /** Adds what public pages say about someone to their own discussion, once they are saved. */
  about?(key: string, entries: DiscussionEntry[]): Promise<unknown>;
  /** Reads which part of the record a message is about, when code cannot tell. */
  intent?(text: string, showing: string, organization: string): Promise<Intent | null>;
  /** Opens one website address and says where it leads. */
  visit?: Visit;
  /** Copies the photos of people on the record who have none, after the answer is given. */
  portraits?(photos: Portrait[]): void;
  /** The discussion about this lead, kept in the workspace's vault. */
  discussion: { read(): Promise<DiscussionTurn[] | LeadDiscussion>; keep(entries: DiscussionEntry[]): Promise<unknown> };
  /** Claims the one research run a record may have at a time. Null when another is under way. */
  claim(lead: string): Promise<(() => Promise<void>) | null>;
  /** Turns an initiative idea down, or marks it as made. */
  decide?(candidate: string, decision: 'used' | 'dismissed'): Promise<unknown>;
  /** Sends what the organization publicly does to the knowledge base. */
  learn?(lead: LeadRow, work: Work): void;
  model: AnswerModel | null; now(): number;
}
export interface Said { who: DiscussionEntry['who']; words: string; by: string; mine: boolean; at: string; research?: { sources: Cited[] }; offers?: Omit<Offer, 'change'>[]; undo?: Undo }
export interface UpdateReply extends Agenda {
  /** The discussion so far, the answer still waiting to be confirmed, and how much was turned down. */
  log?: Said[]; skipped: number; runRef?: string;
  /** This exchange could not be kept. Anything saved to the record is still saved. */
  unkept?: boolean;
  lead: LeadRow; saved?: { labels: string[]; undo: Undo; words: string }; note?: string; busy?: boolean; ran?: Purpose | 'Website' | 'Person' | 'Match' | 'Who' | 'Finance' | 'Checks';
  /** What a funder would ask about, worst first. */
  alerts?: Alerts;
  /** What it reported about its money, newest year first. */
  finances?: Finances & ReturnType<typeof financeNotes>;
  /** What it does, the money around it, where it fits, and the initiative ideas waiting for a steward. */
  work?: Work & { candidates: Candidate[]; initiatives: { title: string; priority: string }[] };
  /** Photos of people on the record are being copied now. */
  photos?: boolean;
  /** The step whose card answers what was just asked. */
  show?: 'all' | Section;
  /** What the finished search covered and found, in words. */
  looked?: string;
  /** The vetter typed a request for a search. The page starts it, so it is shown like a pressed one. */
  look?: { purpose: Purpose | 'Website' | 'Person' | 'Match' | 'Who' | 'Finance' | 'Checks'; label: string; name?: string; site?: string; state?: string; ein?: string; number?: string };
  /** A typed answer read back for confirmation. */
  confirm?: { text: string; items: { label: string; value: string; was?: string; change: Change }[] };
  skip?: boolean; yes?: boolean; answer?: { text: string; runRef?: string; research?: unknown; offers: Omit<Offer, 'change'>[] };
}
export class UpdateRefusal extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

const FIELDS: readonly Field[] = ['mission', 'website', 'city', 'state', 'topics', 'ein', 'registration', 'name', 'street', 'postalCode'];
const NAMES: Record<Field, string> = { mission: 'mission', website: 'website', city: 'city', state: 'state', topics: 'topics', ein: 'EIN', registration: 'state registration', name: 'legal name', street: 'street address', postalCode: 'ZIP code' };
const NOTHING: Card['more'] = { people: [], values: [], pages: [], checked: [], questions: [], searches: [], asks: [] };
/** Each part of the record: what it is called, what a typed reply there is taken to be, and what can be looked up from it. */
const PART: Record<Section, [string, Topic, string, NonNullable<Card['next']>]> = {
  identity: ['State and tax ID', 'identity', 'A state ID or tax ID…', [{ label: 'Check the registers again', do: 'look', purpose: 'Match' }]],
  contact: ['Contacts', 'contact', 'A name to look up, or a name with an email…', [{ label: 'Who leads it', do: 'ask', text: 'Who leads this organization?' }, { label: 'Find staff and their emails', do: 'look', purpose: 'Governance' }]],
  place: ['Location', 'place', 'Pueblo, CO…', [{ label: 'Find their address', do: 'ask', text: 'Where is their office?' }]],
  web: ['Website', 'website', 'https://…', [{ label: 'Find their social pages', do: 'ask', text: 'What social media pages do they have?' }]],
  work: ['What they do', 'mission', 'What they do, in a sentence or two…', [{ label: 'What programs they run', do: 'ask', text: 'What programs do they run?' }]],
  money: ['Financials', 'details', 'Ask about their money…', [{ label: 'Why it changed', do: 'ask', text: 'Why did their revenue or funding change?' }, { label: 'Who funds them', do: 'ask', text: 'Who funds them?' }, { label: 'Check again', do: 'look', purpose: 'Finance' }]],
  alerts: ['Alerts', 'details', 'Ask about an alert…', [{ label: 'Any lawsuits or investigations', do: 'ask', text: 'Has this organization been sued or investigated?' }, { label: 'Check again', do: 'look', purpose: 'Checks' }]] };
const ids = (v: unknown, max: number) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 80).slice(0, max) : [];

function change(raw: unknown): Change | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as { field?: unknown; value?: unknown; site?: Site; contact?: Contact };
  const text = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  if (FIELDS.includes(c.field as Field) && typeof c.value === 'string' && c.value.trim()) return { field: c.field as Field, value: text(c.value, 1200) };
  if (c.site && typeof c.site === 'object') return { site: { platform: text(c.site.platform, 20), url: text(c.site.url, 400) } };
  if (!c.contact || typeof c.contact !== 'object') return null;
  const { name, email, phone, role, linkedin } = c.contact;
  return { contact: { name: text(name, 120), email: text(email, 254), phone: text(phone, 40), ...(text(role, 120) && { role: text(role, 120) }), ...(text(linkedin, 160) && { linkedin: text(linkedin, 160) }) } };
}
export function parseUpdate(raw: unknown, text?: string): UpdateRequest {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const refuse = (message: string) => { throw new UpdateRefusal(400, 'invalidUpdate', message); };
  if (typeof r.lead !== 'string' || !/^[A-Za-z0-9/_-]{1,80}$/.test(r.lead)) refuse('Choose an organization in the directory.');
  if (!['open', 'accept', 'answer', 'research', 'undo', 'revisit', 'close', 'reopen', 'read', 'idea', 'match', 'who', 'finance', 'checks', 'picture'].includes(r.do as string) || (r.do === 'stage') !== (r.stage !== undefined)) refuse('That step is not part of updating an organization.');
  const words = typeof text === 'string' ? text.trim() : '';
  if (r.do === 'answer' && (!words || words.length > 40000)) refuse('Type an answer first.');
  if (r.person !== undefined && !isPersonKey(r.person)) refuse('Choose a person on this record.');
  if (r.person === undefined && r.purpose !== undefined && !researchPurposes.includes(r.purpose as Purpose)) refuse('Choose a research purpose.');
  const site = r.site === undefined ? null : organizationSiteUrl('Website', r.site);
  if (r.site !== undefined && !site) refuse('Enter the website as an address such as example.org.');
  const registers = new Set(Object.values(REGISTERS).map(x => x.state));
  if (r.state !== undefined && !registers.has(r.state as string) || r.ein !== undefined && !/^\d{2}-\d{7}$/.test(String(r.ein)) || r.number !== undefined && (!r.state || !REGISTER_NUMBER.test(String(r.number)))) refuse('Give a state, an EIN such as 12-3456789, or a state and its number.');
  if (r.do === 'who' && (typeof r.name !== 'string' || r.name.length > 120 || !isName(r.name))) refuse('Give a first and last name.');
  if (r.image !== undefined && (r.do !== 'picture' || !r.person || r.image !== null && !validImage(r.image))) refuse('Use a JPEG, PNG or WebP picture under 300 KB.');
  const undo = r.undo as Undo | undefined;
  if (r.do === 'undo' && (typeof undo?.version !== 'string' || !undo.set || typeof undo.set !== 'object')) refuse('There is nothing to undo.');
  return { lead: r.lead as string, do: r.do as UpdateRequest['do'], ...(r.person ? { person: r.person as string } : {}), ...(words && { text: words }), items: ids(r.items, CONTACTS), skip: ids(r.skip, CONTACTS),
    ...((r.decision === 'used' || r.decision === 'dismissed') && { decision: r.decision }),
    ...(r.discard === true && { discard: true }), ...(r.log === true && { log: true }), ...(r.again === true && { again: true }), ...(r.image !== undefined && { image: r.image as UpdateRequest['image'] }),
    typed: Array.isArray(r.typed) ? r.typed.slice(0, 20).map(change).filter((c): c is Change => !!c) : [],
    ...(typeof r.card === 'string' && { card: r.card.slice(0, 80) }), ...(r.purpose ? { purpose: r.purpose as Purpose } : {}), ...(undo && { undo }), ...(site && { site }), ...(r.do === 'who' && { name: r.name as string }), ...(r.state ? { state: r.state as string } : {}), ...(r.ein ? { ein: String(r.ein) } : {}), ...(r.number ? { number: String(r.number) } : {}),
    ...(typeof r.archetype === 'string' && { archetype: r.archetype }), ...(typeof r.runRef === 'string' && { runRef: r.runRef }) };
}

const TYPED = 'Entered by a steward';
const label = (c: Change) => 'field' in c ? NAMES[c.field] : 'site' in c ? c.site.platform : c.contact.name || 'office contact';
const shown = (c: Change) => 'field' in c ? c.field === 'registration' ? registerName(c.value) : c.value : 'site' in c ? c.site.url : [c.contact.name, c.contact.role, c.contact.email, c.contact.phone, c.contact.linkedin].filter(Boolean).join(' · ');

/** The complete record the vault asks for, with only these changes made to the row just read. */
function merged(lead: LeadRow, edits: { change: Change; source?: Cited }[], at: string) {
  const before: Record<string, unknown> = {}, set: Record<string, unknown> = {};
  let evidence = [...lead.evidence ?? []], sites = [...lead.sites ?? []], contacts = [...roster(lead)];
  for (const { change: c, source } of edits) {
    if ('field' in c) {
      const value = c.field === 'topics' ? topicList(c.value).slice(0, 8) : c.field === 'registration' ? registration(c.value) : c.value;
      before[c.field] = c.field === 'topics' ? lead.topics ?? [] : c.field === 'registration' ? lead.registration ?? null : current(lead, c.field);
      set[c.field] = value;
      evidence = [...evidence.filter(e => e.field !== c.field), source ? { field: c.field, source: source.label, url: source.url, ...(source.observedAt && { observedAt: source.observedAt }) } : { field: c.field, source: TYPED, observedAt: at }];
      before.evidence = lead.evidence ?? [];
    } else if ('site' in c) { before.sites = lead.sites ?? []; sites = [...sites, c.site].slice(0, 10); set.sites = sites; }
    else {
      before.contacts = roster(lead);
      const held = contacts.findIndex(p => samePerson(p, c.contact));
      // Complete a person already on the record. Their saved details are never replaced by found ones.
      const kept = Object.fromEntries(Object.entries(contacts[held] ?? {}).filter(([, v]) => v));
      if (held >= 0) contacts[held] = { ...c.contact, ...kept } as Contact;
      // A first person with a way to reach them becomes the primary contact.
      // Someone with no published way to reach them never takes the first place from a contact already there.
      else if (contacts[0]?.name && (contacts[0].email || contacts[0].phone || contacts[0].linkedin || !(c.contact.email || c.contact.phone || c.contact.linkedin))) contacts = [...contacts, c.contact];
      else contacts = [c.contact, ...contacts];
      if (contacts.length > CONTACTS) throw new UpdateRefusal(409, 'contactsFull', `This record already has ${CONTACTS} contacts. Remove one first.`);
      set.contacts = contacts;
    }
  }
  if (before.evidence) set.evidence = evidence;
  return { set, before };
}
/** The save as the vault takes it. A tag a contact does not have is sent as null, so that an undo takes it away again. */
export function command(lead: LeadRow, set: Record<string, unknown>): Record<string, unknown> {
  const whole = 'contacts' in set ? (set.contacts as Contact[]).map(c => ({ ...c, board: c.board ?? null, funder: c.funder ?? null, key: c.key ?? null })) : [];
  const people = { ...('contacts' in set && { contacts: whole, contact: whole[0] ?? null }) };
  if (Object.keys(set).every(k => k === 'contacts')) return { candidate: lead.id, version: lead.updatedAt, ...people };
  if (managed(lead)) throw new UpdateRefusal(409, 'managed', 'The organization manages its own profile. You can still add contacts.');
  return { candidate: lead.id, version: lead.updatedAt, name: lead.name, state: lead.state ?? '', city: lead.city ?? '', topics: lead.topics ?? [], website: lead.website ?? '',
    source: lead.source ?? '', registration: lead.registration ?? null, notes: lead.notes ?? '', mission: lead.mission ?? '', ein: lead.ein ?? '', evidence: lead.evidence ?? [],
    ...Object.fromEntries(Object.entries(set).filter(([k]) => [...FIELDS, 'evidence', 'sites'].includes(k as Field))), ...people };
}

/** One detail of the record as it stands, in the form a save writes it. */
const held = (lead: LeadRow, k: string): unknown => k === 'contacts' ? roster(lead) : k === 'sites' ? lead.sites ?? [] : k === 'topics' ? lead.topics ?? [] : k === 'registration' ? lead.registration ?? null : current(lead, k as Field);
/** The details of a save that nobody has changed since. */
const untouched = (lead: LeadRow, undo: Undo) => Object.keys(undo.set).filter(k => k !== 'evidence' && (undo.version === lead.updatedAt || !!undo.after && k in undo.after && JSON.stringify(undo.after[k]) === JSON.stringify(held(lead, k))));

/** What the discussion still decides: what was turned down, what answers found, and an answer not yet confirmed. */
function recall(turns: DiscussionTurn[]) {
  let photos: FoundPhoto[] = [];
  const passed = new Set<string>(), told: Record<string, string> = {}, read: NonNullable<Context['read']> = {}, sites: Sites = {};
  let extra: Offer[] = [], match: Matched | null = null;
  for (const t of turns) for (const e of t.entries) for (const f of Object.keys((e.undo as Undo | undefined)?.set ?? {})) told[f] = t.at;
  for (const t of turns) for (const e of t.entries) if (e.read) { read[e.read.host] = { at: t.at, ok: e.read.ok }; if (e.read.photos) photos = e.read.photos; }
  for (const e of turns.flatMap(t => t.entries)) {
    // Only the last website read speaks for the organization.
    if (e.read?.ok) extra = extra.filter(o => !o.own);
    if (e.match) match = e.match as Matched;
    for (const c of e.sites ?? []) sites[c.host] = c;
    if (e.revisit) passed.clear();
    for (const id of e.skip ?? []) passed.add(id);
    for (const o of (e.offers ?? []) as Offer[]) { const at = extra.findIndex(x => x.id === o.id); if (at >= 0) extra.splice(at, 1); extra.unshift(o); }
  }
  const mine = turns.filter(t => t.mine).flatMap(t => t.entries);
  // It waits through a skip or a finished search, until it is saved, discarded or answered differently.
  let pending: UpdateReply['confirm'];
  for (const e of mine) {
    if (e.confirm) pending = e.confirm as UpdateReply['confirm'];
    else if (e.who === 'you' || e.who === 'saved' || (e.who === 'skipped' && !e.skip)) pending = undefined;
  }
  return { passed, told, read, match, sites, photos, extra: [...matchOffers(match), ...extra.slice(0, 160)], pending, runRef: mine.filter(e => e.runRef).at(-1)?.runRef };
}
function replay(turns: DiscussionTurn[], lead: LeadRow, passed: Set<string>, sites?: Sites): Said[] {
  return turns.flatMap(t => t.entries.map((e): Said => {
    // What a website said is on the card, so it is not listed a second time here.
    const offers = (e.read ? [] : vetted(lead, (e.offers ?? []) as Offer[], sites)).filter(o => !onRecord(lead, o.change) && !passed.has(o.id)).map(({ change: _change, ...o }) => o);
    const undo = e.undo as Undo | undefined;
    return { who: e.who, words: e.words, by: t.by, mine: t.mine, at: t.at, ...(e.sources?.length && { research: { sources: e.sources } }),
      ...(offers.length && { offers }), ...(undo && untouched(lead, undo).length && { undo }) };
  })).slice(-60);
}

/** Grants on its federal return and charity filings, as the reports hold them. */
function filed(report?: ReturnType<typeof reusableResearch>[number]): Work {
  return { services: [], fits: [], ideas: [], support: (report?.funding ?? []).flatMap(g => {
    const s = report!.sources.find(x => g.refs.includes(x.id) && /^https:/.test(x.url));
    return s && g.amount > 0 ? [{ kind: 'grant received' as const, name: g.funder, amount: g.amount, ...(g.period !== 'Undated' && { period: g.period }), source: { label: s.label, url: s.url, observedAt: s.observedAt } }] : [];
  }) };
}
/** What a reading added about the organization's work, in one or two sentences. */
function noted(work?: Work, decided: string[] = []): string {
  if (!hasWork(work)) return '';
  const n = (count: number, one: string) => count && `${count} ${one}${count === 1 ? '' : 's'}`, w = work!, idea = w.ideas.find(i => !decided.includes(i.priority)), grants = w.support.filter(s => s.kind.startsWith('grant')).length;
  const parts = [n(w.services.length, 'service'), n(grants, 'grant'), n(w.support.filter(s => s.kind === 'campaign').length, 'campaign'), n(w.support.filter(s => s.kind === 'funding sought').length, 'funding request')].filter(Boolean);
  return [parts.length && `I noted ${parts.join(', ')}.`, w.fits.length && `Their work bears on ${w.fits.map(f => f.priority).join(' and ')}.`,
    idea && `It suggests an initiative, “${idea.title}”.`].filter(Boolean).join(' ');
}

export async function runUpdate(input: UpdateRequest, deps: UpdateDeps): Promise<UpdateReply> {
  const said: DiscussionEntry[] = [], reply = await step(input, deps, said);
  if (reply.note) said.push({ who: 'agent', words: reply.note });
  if (reply.saved) said.push({ who: 'saved', words: reply.saved.words, undo: reply.saved.undo });
  if (reply.confirm && ['answer', 'read'].includes(input.do)) said.push({ who: 'agent', words: 'I read: ' + reply.confirm.items.map(i => i.value).join(' · '), confirm: reply.confirm });
  // What reached the record is already saved, so a discussion that cannot be kept is said and does not undo it.
  if (said.length) await deps.discussion.keep(said).catch(() => { reply.unkept = true; });
  // An idea kept just now is read back, so it can be decided from the same reply.
  if (reply.work && !reply.unkept && said.some(e => e.work?.ideas.length)) {
    const kept = await deps.discussion.read().catch(() => null);
    if (kept && !Array.isArray(kept)) reply.work.candidates = kept.candidates ?? [];
  }
  return reply;
}

async function step(input: UpdateRequest, deps: UpdateDeps, said: DiscussionEntry[]): Promise<UpdateReply> {
  const load = async () => {
    const row = await deps.read(input.lead);
    if (!row) throw new UpdateRefusal(404, 'notFound', 'This organization is no longer in the directory.');
    return row;
  };
  // The ideas and initiatives come with the discussion, from the same vault.
  let beside: Omit<LeadDiscussion, 'turns'> = {};
  const talk = async () => { const r = await deps.discussion.read(); if (Array.isArray(r)) return r; beside = r; return r.turns; };
  let [lead, turns] = await Promise.all([load(), talk()]);
  let { passed, extra, pending, runRef, told: when, read, match, sites, photos } = recall(turns), coming = false;
  // What was read in this step and is not in the vault yet.
  let fresh: { finances: Finances; offers: Offer[] } | null = null, seen: Checks | null = null;
  const again = async () => {
    [lead, turns] = await Promise.all([load(), talk()]);
    ({ passed, extra, told: when, read, match, sites, photos } = recall(turns));
    if (seen) beside = { ...beside, checks: mergeChecks(beside.checks, seen) };
    if (fresh) { beside = { ...beside, finances: mergeFinances(beside.finances, fresh.finances) }; extra = [...fresh.offers, ...extra.filter(o => !fresh!.offers.some(f => f.id === o.id))].slice(0, 60); }
  };
  const taxId = () => /^\d{2}-?\d{7}$/.test(lead.ein ?? '') ? lead.ein!.replace(/^(\d{2})-?/, '$1-') : '';
  /** Figures read under another tax ID are somebody else's. */
  const money = () => beside.finances && beside.finances.ein === taxId() ? beside.finances : null;
  const owed = () => { const f = money(); return !!deps.finance && !!taxId() && (!f || deps.now() - Date.parse(f.at) > (f.silent.length ? 1 : 30) * 86_400_000); };
  const checked = () => beside.checks && beside.checks.ein === taxId() ? beside.checks : null;
  const unchecked = () => { const c = checked(), host = homeOf(lead.website); return !!deps.checks && !!taxId() && (!c ||
    // Checks made before the home page was part of them, or for another website, are made again.
    !!host && c.site?.host !== host && !c.silent.includes(HOME_DOWN) || deps.now() - Date.parse(c.at) > (c.silent.length ? 1 : 30) * 86_400_000); };
  /** The same records always give the same alerts, so they are worked out again each time and never kept. */
  const others = () => { const mine = match?.matches.find(m => m.ein === taxId());
    return (match?.matches ?? []).filter(m => m.ein && m.ein !== taxId() && nameKey(m.name) === nameKey(lead.name) && !(m.group && m.group.number === mine?.group?.number)).map(m => ({ name: m.name, ein: m.ein!, place: m.places[0]?.place ?? '', url: m.tax?.url ?? '' })); };
  const alerts = (): Alerts => {
    const standing = latestStanding(lead), host = siteHost(lead.website), at = host ? sites[host] : undefined;
    return alertsOf({ finances: money(), checks: checked(), now: deps.now(), stateName: code => Object.values(REGISTERS).find(r => r.state === code)?.name ?? code,
      ...(standing?.ended && { ended: { status: standing.ended, url: standing.source.url, label: standing.source.label } }), ...(at && { site: at }),
      ...(taxId() && { namesakes: (match ? others() : checked()?.namesakes ?? []).filter(n => !lead.otherIds?.some(o => o.number === n.ein)) }) });
  };
  const readAlerts = async (): Promise<string> => {
    const got = await deps.checks!(lead, taxId()).catch(() => null), same = others().filter(n => /^\d{2}-\d{7}$/.test(n.ein)).slice(0, 8);
    // The list of leads shows the same alerts, and has only what is kept with the checks.
    if (got && same.length) got.namesakes = same;
    if (!got) return 'I could not check the registers just now.';
    seen = got;
    await again();
    const all = alerts(), words = [alertsSaid(all), got.silent.length && `No answer from ${got.silent.join(' or ')}.`].filter(Boolean).join(' ');
    said.push({ who: 'agent', words, checks: got });
    return words;
  };
  const audited = (): Signer[] => extra.flatMap(o => o.id.startsWith('audit-') && 'contact' in o.change ? [{ name: o.change.contact.name, role: o.change.contact.role ?? '', email: o.change.contact.email, phone: o.change.contact.phone, source: o.source, ...(o.quote && { quote: o.quote }) }] : []);
  const readMoney = async (): Promise<string> => {
    const got = await deps.finance!(taxId()).catch(() => null);
    if (!got) return 'I could not read their tax returns just now.';
    const offers = signerOffers(got.people);
    fresh = { finances: got.finances, offers };
    await again();
    const { headline, notes } = financeNotes(money() ?? got.finances, deps.now()), left = offers.filter(o => !onRecord(lead, o.change));
    const words = [headline, ...notes, got.finances.silent.length && `No answer from ${got.finances.silent.join(' or ')}.`, left.length && `The audit also gives a way to reach ${left.map(o => o.label).join(' and ')}.`].filter(Boolean).join(' ');
    said.push({ who: 'agent', words, finance: got.finances, ...(got.finances.sources.length && { sources: got.finances.sources }), ...(offers.length && { offers }) });
    return words;
  };
  const vets = () => deps.visit && !managed(lead) ? sites : undefined, onFile = () => (match?.matches ?? []).flatMap(m => m.website ?? []);
  const due = () => vets() ? unopened(lead, collect(lead, extra), onFile(), sites, deps.now()) : [];
  /** Opens what would be suggested, before it is. */
  const visit = async () => {
    const urls = due();
    if (!urls.length) return '';
    const checks = await openSites(urls, lead.name, deps.visit!, deps.now()), words = opened(checks);
    sites = { ...sites, ...Object.fromEntries(checks.map(c => [c.host, c])) };
    said.push({ who: 'agent', words, sites: checks });
    return words;
  };
  const context = () => ({ passed: [...passed], extra, now: deps.now(), told: when, ...(deps.site && { read }), ...(deps.match && { match }), ...(vets() && { sites, unopened: due().length > 0 }) });
  const plans = () => { const a = agenda(lead, context()); return lead.status === 'Closed' ? a : { ...a, ahead: [...(owed() ? [{ purpose: 'Finance' as const, label: 'Reading their tax returns and audits' }] : []), ...(unchecked() ? [{ purpose: 'Checks' as const, label: 'Checking registers, finances and governance' }] : []), ...a.ahead] }; };
  const finish = (more: Partial<UpdateReply> = {}): UpdateReply => ({ ...plans(), ...(money() && { finances: { ...money()!, ...financeNotes(money()!, deps.now()) } }), alerts: alerts(), lead, skipped: passed.size, ...portfolio(),
    ...(input.log && { log: replay(turns, lead, passed, vets()), ...(runRef && { runRef }) }), ...(coming && { photos: true }), ...more });
  /** Everything read about its work so far, newest first, with the grants its filings list. */
  const known = () => { const report = reusableResearch(lead)[0]; return mergeWork([...said.map(e => e.work).reverse(), ...turns.flatMap(t => t.entries.map(e => e.work)).reverse(), ...reusableResearch(lead).map(r => r.work), filed(report)]); };
  const portfolio = () => { const work = known(), { candidates = [], initiatives = [] } = beside; return hasWork(work) || candidates.length ? { work: { ...work, candidates, initiatives } } : {}; };
  /** A part of the record opened by name. It says what is held and takes a change, also when its step is already done. */
  const partCard = (section: Section): Card => {
    const held = { identity: [lead.registration && 'State ID ' + registerName(current(lead, 'registration')), lead.ein && 'Tax ID ' + lead.ein], contact: roster(lead).slice(0, 6).map(c => [c.name || 'Office', c.role, c.email || c.linkedin || c.phone].filter(Boolean).join(', ')),
      place: [[lead.street, lead.city, lead.state, lead.postalCode].filter(Boolean).join(', ')], web: [lead.website, ...(lead.sites ?? []).map(s => s.url)], work: [lead.mission, lead.topics?.length && 'Topics: ' + lead.topics.join(', ')], money: [], alerts: [] }[section].filter(Boolean).join(' · ');
    const [label, topic, placeholder, next] = PART[section];
    if (section === 'money') { const f = money(), n = f && financeNotes(f, deps.now());
      return { id: 'at:money', kind: 'ask', topic, step: 'money', placeholder, items: [], pass: 'Done here', more: NOTHING, next: f ? next : [{ label: 'Find their tax ID', do: 'step', step: 'identity' }], text: n ? [n.headline, ...n.notes.slice(0, 2)].join(' ') : 'I read their finances by tax ID, and the record has none yet.' }; }
    if (section === 'alerts') return { id: 'at:alerts', kind: 'ask', topic, step: 'alerts', placeholder, items: [], pass: 'Done here', more: NOTHING, next: taxId() ? next : [{ label: 'Find their tax ID', do: 'step', step: 'identity' }], text: taxId() ? alertsSaid(alerts()) : 'I check an organization by its tax ID, and the record has none yet.' };
    return { id: 'at:' + section, kind: 'ask', topic, step: section, expects: topic, placeholder, items: [], pass: 'Nothing to change', next, more: NOTHING, text: held ? `${label}: ${held}${/[.!?]$/.test(held) ? '' : '.'} Type a change, or ask me to look something up.` : `${label}: nothing on the record yet. Type it here, or ask me to look.` };
  };
  /** Opens that part. Its own question comes first, and this card only when there is none. */
  const showPart = (section: Section, more: Partial<UpdateReply> = {}) => { const reply = finish({ ...more, show: section }); if (!reply.cards.some(c => c.step === section)) reply.cards.unshift(partCard(section)); return reply; };
  /** Everyone on the record whose photo their website shows. Who already has one is settled by the copying itself. */
  const snap = () => {
    const found = managed(lead) ? [] : photos.flatMap(({ name, ...p }) => { const c = roster(lead).find(c => c.name && samePerson({ name: c.name }, { name })); return c ? [{ about: personKey(c), ...p }] : []; });
    if (!found.length || !deps.portraits) return;
    deps.portraits(found);
    coming = input.do !== 'open';
  };
  if (input.do === 'open') snap();
  if (input.do === 'idea') {
    const idea = beside.candidates?.find(c => c.id === input.items?.[0]);
    if (!idea || !input.decision || !deps.decide) return finish({ note: 'That suggestion was already decided.' });
    await deps.decide(idea.id, input.decision);
    beside = { ...beside, candidates: beside.candidates!.filter(c => c !== idea) };
    said.push({ who: 'agent', words: input.decision === 'used' ? `Made “${idea.title}” into an initiative.` : `Turned down the initiative idea “${idea.title}”.` });
    return finish();
  }
  if (input.do === 'reopen') {
    if (lead.status !== 'Closed') return finish();
    await deps.mark({ candidate: lead.id, status: 'Listed', version: lead.updatedAt });
    lead = await load();
    return finish({ note: 'Listed again.' });
  }
  if (lead.status === 'Closed') return finish();
  const close = async (id?: string): Promise<UpdateReply> => {
    // Only a standing that a saved report still gives can be marked. The page never names it.
    const alert = agenda(lead, { extra, now: deps.now() }).cards.find(c => c.kind === 'alert' && c.id === id);
    if (!alert?.mark) return finish({ note: 'That report has changed. Here is the latest.' });
    await deps.mark({ candidate: lead.id, status: 'Closed', version: lead.updatedAt });
    lead = await load();
    return finish({ note: `Marked ${alert.mark}. It stays in the directory.` });
  };
  if (input.do === 'close') return close(input.card);
  if (input.do === 'revisit') {
    passed = new Set();
    said.push({ who: 'skipped', words: 'Brought back what was skipped.', revisit: true });
    return finish();
  }
  if (input.skip?.length) {
    const offers = collect(lead, extra), { cards } = agenda(lead, context());
    const names = input.skip.flatMap(id => { const o = offers.find(x => x.id === id); return o ? ['contact' in o.change ? o.label : o.label + ' “' + o.value.slice(0, 80) + '”'] : cards.some(c => c.id === id) ? ['“' + cards.find(c => c.id === id)!.text + '”'] : []; });
    for (const id of input.skip) passed.add(id);
    said.push({ who: 'skipped', words: input.do === 'accept' && input.skip.every(id => id === 'match:details') ? 'Compared with their filings.' : 'Skipped ' + (names.join(', ') || 'that'), skip: input.skip });
  }
  if (input.discard) said.push({ who: 'skipped', words: 'Discarded that answer.' });
  const stateless = (e: unknown) => (e as { status?: number })?.status === 409;

  /** What changed on the record, said plainly. */
  const told = (changes: Change[], was: Record<string, string>) => {
    const [c] = changes;
    const seats = changes.filter(x => 'contact' in x && x.contact.board);
    // Both numbers come from one press, so they are said together.
    const numbers = changes.flatMap(x => 'field' in x && x.field === 'registration' ? ['state ID ' + registerName(x.value)] : 'field' in x && x.field === 'ein' ? ['tax ID ' + x.value] : []).sort();
    if (changes.length > 1 && numbers.length) { const rest = changes.filter(x => !('field' in x && ['ein', 'registration'].includes(x.field))).map(label); return 'Saved ' + numbers.join(' and ') + (rest.length ? ', with ' + rest.join(', ') : ''); }
    if (changes.length > 1) return 'Saved ' + changes.map(label).join(', ') + (seats.length === changes.length ? ' as board members' : '');
    if ('contact' in c!) return `Saved ${label(c)} as ${seats.length ? 'a board member' : 'a contact'}`;
    if ('site' in c!) return `${c.site.platform} page added`;
    const name = label(c!)[0]!.toUpperCase() + label(c!).slice(1), brief = (v: string) => v.length > 60 ? '' : c!.field === 'registration' ? registerName(v) : v;
    return was[c!.field] && brief(was[c!.field]!) && brief(c!.value) ? `${name} changed from ${brief(was[c!.field]!)} to ${brief(c!.value)}` : brief(c!.value) ? `${name} set to ${brief(c!.value)}` : `${name} saved`;
  };
  const save = async (edits: { change: Change; source?: Cited }[]): Promise<UpdateReply> => {
    const left = edits.filter(e => !onRecord(lead, e.change));
    // A repeated press, or a value someone else saved first, is already done.
    if (!left.length) return finish({ note: 'Already on the record.' });
    if (lead.organization && left.some(e => 'field' in e.change && e.change.field === 'registration'))
      throw new UpdateRefusal(409, 'registered', 'The organization confirms its own state registration.');
    for (let attempt = 0; ; attempt++) {
      const { set, before } = merged(lead, left, new Date(deps.now()).toISOString());
      const was = Object.fromEntries(left.flatMap(e => 'field' in e.change ? [[e.change.field, current(lead, e.change.field)]] : []));
      try {
        const { savedLead } = await deps.record(command(lead, set));
        lead = savedLead ?? await load();
        for (const key of Object.keys(before)) when[key] = new Date(deps.now()).toISOString();
        const undo: Undo = { version: lead.updatedAt, set: before, after: Object.fromEntries(Object.keys(before).filter(k => k !== 'evidence').map(k => [k, held(lead, k)])) };
        return finish({ saved: { labels: left.map(e => label(e.change)), undo, words: told(left.map(e => e.change), was) } });
      } catch (e) {
        if (attempt || !stateless(e)) throw e;
        // Someone saved meanwhile. Go on only when they touched none of the same details.
        const fresh = await load();
        const moved = fresh.updatedAt !== lead.updatedAt;
        const clash = Object.keys(before).filter(k => k !== 'evidence').some(k => JSON.stringify(before[k]) !== JSON.stringify(held(fresh, k)));
        lead = fresh;
        if (!moved) throw e;
        if (clash) return finish({ note: 'Someone else just changed this. Here is the latest.' });
      }
    }
  };

  if (input.do === 'match') {
    if (!deps.match || managed(lead)) return finish({ note: 'There is nothing to look up here.' });
    // Only websites wait to be opened, so the registers are not searched again.
    if (match && !input.state && !input.ein && (match.v ?? 0) >= COVERS && match.key === wantKey(want(lead, { states: match.states })) && due().length) { const words = await visit(); return finish({ ran: 'Match', looked: words }); }
    const release = await deps.claim(lead.id + '/match');
    if (!release) return finish({ busy: true });
    try {
      const states = [...new Set([...(input.state && !input.number ? [input.state] : []), ...match?.states ?? []])].slice(0, 3), base = wantKey(want(lead, { states })), asked = !!(input.state || input.ein);
      const found = await deps.match(want(lead, { states, ...(input.ein && { ein: input.ein }), ...(input.number && { number: { state: input.state!, number: input.number } }) }), base);
      // The vetter kept answering meanwhile, so both the record and the discussion are read again.
      await again();
      match = found;
      extra = [...matchOffers(found), ...extra.filter(o => !o.choice)];
      const used = found.looked.filter(l => l.ok).map(l => l.label), silent = found.looked.filter(l => !l.ok).map(l => l.label), n = found.matches.length;
      const words = [`I searched ${used.join(', ') || 'for them'}: ${n ? n + (n === 1 ? ' organization' : ' organizations') + ' with this name or close to it.' : 'nobody by that name.'}`, silent.length && `No answer from ${silent.join(', ')}.`].filter(Boolean).join(' ');
      said.push({ who: 'agent', words, match: found });
      await visit();
      // A number no source knows can still be right, so the vetter decides.
      const typed: { field: 'ein' | 'registration'; value: string } | undefined = !found.asked || found.asked.found || !asked ? undefined : input.ein ? { field: 'ein', value: input.ein } : input.number ? { field: 'registration', value: Object.entries(REGISTERS).find(([, r]) => r.state === input.state)![0] + ':' + input.number } : undefined;
      const hand = !!input.number && found.byHand.some(b => b.state === input.state);
      return finish({ ran: 'Match', looked: words, ...(typed && !onRecord(lead, typed) && !(lead.organization && 'field' in typed && typed.field === 'registration') && { confirm: { text: hand ? 'I cannot check that register myself. Save the number as you typed it?' : 'No source I can read lists that number. Save it anyway?', items: [{ label: input.ein ? 'Tax ID (EIN)' : 'State ID', value: shown(typed), change: typed, ...(current(lead, typed.field) && { was: registerName(current(lead, typed.field)) }) }] } }) });
    } finally { await release(); }
  }
  if (input.do === 'finance') {
    if (!deps.finance || !taxId()) return finish({ note: 'I need their tax ID before I can read their finances.', ...(!lead.ein && { show: 'identity' as const }) });
    if (!input.again && !owed()) return finish({ ran: 'Finance' });
    const release = await deps.claim(lead.id + '/finance');
    if (!release) return finish({ busy: true });
    try { const words = await readMoney(); return input.again ? showPart('money', { ran: 'Finance', looked: words }) : finish({ ran: 'Finance', looked: words }); }
    finally { await release(); }
  }
  if (input.do === 'checks') {
    if (!deps.checks || !taxId()) return finish({ note: 'I need their tax ID before I can check them.', ...(!lead.ein && { show: 'identity' as const }) });
    if (!input.again && !unchecked()) return finish({ ran: 'Checks' });
    const release = await deps.claim(lead.id + '/checks');
    if (!release) return finish({ busy: true });
    try { const words = await readAlerts(); return input.again ? showPart('alerts', { ran: 'Checks', looked: words }) : finish({ ran: 'Checks', looked: words }); }
    finally { await release(); }
  }
  if (input.do === 'who') {
    const name = input.name!;
    if (!deps.who) return finish({ note: 'I cannot look people up in this workspace.' });
    const release = await deps.claim(lead.id + '/who');
    if (!release) return finish({ busy: true, note: 'Another person is being looked up. Ask again in a moment.' });
    try {
      // Their audit often prints the only published work email of a chief executive.
      if (owed()) await readMoney();
      const got = await deps.who(lead, { name }, match, audited());
      // The vetter kept answering meanwhile, so both the record and the discussion are read again.
      await again();
      const typed: Change = { contact: { name, email: '', phone: '' } }, text = got?.text ?? 'I could not search just now.', offers = (got?.offers ?? []).filter(o => !onRecord(lead, o.change));
      extra = [...offers, ...extra.filter(o => !offers.some(f => f.id === o.id))].slice(0, 60);
      said.push({ who: 'agent', words: text, ...(got?.facts?.length && { facts: got.facts }), ...(got?.sources.length && { sources: got.sources }), ...(offers.length && { offers }) });
      const unsure = (!got || got.standing === 'past' || got.standing === 'none') && !onRecord(lead, typed);
      // The next card is about this person, not about whoever else could be a contact.
      const person = offers[0]?.label ?? name, reply = finish({ ran: 'Who', show: 'contact', answer: { text, research: { sources: got?.sources ?? [] }, offers: [] } }), first = person.split(' ')[0]!;
      if (!unsure) reply.cards.unshift({ id: 'who:' + person, kind: offers.length ? 'ready' : 'ask', topic: 'contact', step: 'contact', expects: 'contact', placeholder: `${first}’s email, phone or LinkedIn…`, more: NOTHING,
        text: offers.length ? `Save this for ${person}?` : `If you have an email or LinkedIn for ${person}, type it here.`, items: offers.map(({ change: _change, ...o }) => ({ ...o, field: 'contact' })), next: [{ label: `Search again for ${first}`, do: 'ask', text: `Look up ${person}` }, { label: 'Who else is there', do: 'ask', text: 'Who leads this organization?' }] });
      return { ...reply,
        ...(unsure && { confirm: { text: `If you know ${name} is there, save them. Then ask me to find their email.`, items: [{ label: name, value: name, change: typed }] } }) };
    } finally { await release(); }
  }
  if (input.do === 'read') {
    const url = input.site ?? organizationSiteUrl('Website', (lead.website ?? '').replace(/^http:/, 'https:').replace(/^(https:\/\/[^/]+)$/, '$1/')), at = url && new URL(url).hostname.replace(/^www\./, '');
    if (managed(lead)) throw new UpdateRefusal(409, 'managed', 'The organization manages its own profile.');
    if (!url || !at || !deps.site || isDirectorySite(url)) return finish({ note: 'There is no website here I can read.' });
    const plan = agenda(lead, context()).cards[0]?.step, got = await deps.site(lead, url);
    // The vetter kept answering meanwhile, so both the record and the discussion are read again.
    await again();
    read[at] = { at: new Date(deps.now()).toISOString(), ok: !!got };
    if (!got) {
      const words = `I could not open ${at}. It may be down, or it may refuse automated readers.`, typed: Change = { field: 'website', value: url };
      said.push({ who: 'agent', words, read: { host: at, ok: false } });
      return finish({ ran: 'Website', looked: words, ...(input.site && !onRecord(lead, typed) && { confirm: { text: 'Save the address anyway?', items: [{ label: 'Website', value: url, change: typed, ...(lead.website && { was: lead.website }) }] } }) });
    }
    read[got.host] = read[at]!;
    const look = { at: read[at]!.at, state: 'live' as const, ...(!got.unnamed && { named: true }) }, checks = [{ host: got.host, ...look }, ...(got.host !== at ? [{ host: at, ...look, to: got.host, url: 'https://' + got.host + '/' }] : [])];
    if (deps.visit) sites = { ...sites, ...Object.fromEntries(checks.map(c => [c.host, c])) };
    const fresh = got.offers.filter(o => !onRecord(lead, o.change)), count = got.pages.length, room = CONTACTS - roster(lead).length, named = fresh.filter(o => 'contact' in o.change && o.change.contact.name).length;
    extra = [...fresh, ...extra.filter(o => !o.own)].slice(0, 160);
    // Someone already on the record gets their photo too.
    const usable = (u: string) => /^https:\/\/[^\s<>"]{4,1200}$/.test(u);
    photos = got.tampered ? [] : got.offers.flatMap(o => o.photo && 'contact' in o.change && usable(o.photo.url) && usable(o.photo.page) ? [{ name: o.change.contact.name, ...o.photo }] : []);
    // A very long list of addresses must not cost the reading its place in the discussion.
    for (let size = 0, i = 0; i < photos.length; i++) if ((size += JSON.stringify(photos[i]).length) > 30_000) { photos = photos.slice(0, i); break; }
    snap();
    const words = [`I read ${count === 1 ? 'one page' : count + ' pages'} on ${got.host}.`, got.host !== at && `${at} now leads there.`,
      got.tampered ? 'The site holds hidden gambling links, so I have taken nothing from it. Confirm it with the organization first.'
        : fresh.length ? '' : 'Everything it says is already on the record.',
      !got.tampered && got.address && `Their address is ${got.address}.`,
      !got.tampered && got.hotlines.length > 0 && `I left out ${got.hotlines.join(' and ')}, which the site gives as a hotline and not as their office.`,
      named > room && `It names ${named} people and this record has room for ${room}, so those with a way to reach them come first.`,
      got.young && `I left out ${got.young === 1 ? 'one person' : got.young + ' people'} whose photo looks like someone under 18.`,
      noted(got.work, beside.decided), got.unnamed && `The site never uses the name ${lead.name}, so check that it is theirs.`].filter(Boolean).join(' ');
    // The vetter named it while telling which organization this is, so it is theirs to compare with. It can be undone.
    const theirs = deps.match && input.site && !lead.website && !got.tampered && !got.unnamed && plan === 'identity';
    said.push({ who: 'agent', words, sources: got.pages.slice(0, 20), ...(fresh.length && { offers: fresh.slice(0, 120) }), ...(got.work && { work: got.work }), ...(deps.visit && { sites: checks }), read: { host: got.host, ok: true, ...(photos.length && { photos }) } });
    // A site that never names the organization is not known to be about it.
    if (got.work && !got.unnamed) deps.learn?.(lead, got.work);
    if (got.host !== at) said.push({ who: 'agent', words: `${at} leads to ${got.host}.`, read: { host: at, ok: true } });
    if (theirs) { const kept = await save([{ change: { field: 'website', value: got.host !== at ? 'https://' + got.host + '/' : url } }]); return { ...kept, ran: 'Website', looked: words }; }
    // Asked for by name with nothing new to take from it, the website's own part still opens.
    return input.site && deps.match && !fresh.length ? showPart('web', { ran: 'Website', looked: words }) : finish({ ran: 'Website', looked: words });
  }
  if (input.do === 'research') {
    const next = input.purpose ?? agenda(lead, context()).ahead.find((a): a is { purpose: Purpose; label: string } => a.purpose !== 'Website' && a.purpose !== 'Match')?.purpose;
    if (!next) return finish();
    if (managed(lead) && next !== 'Governance') throw new UpdateRefusal(409, 'managed', 'The organization manages its own profile. Research can look for contacts.');
    const release = await deps.claim(lead.id);
    if (!release) return finish({ busy: true });
    try {
      const before = new Set(collect(lead, extra).map(o => o.id)), knew = reusableResearch(lead).length > 0;
      await deps.research(lead.id, next);
      // The vetter kept answering meanwhile, so both the record and the discussion are read again.
      await again();
      const settled = reusableResearch(lead).length > 0;
      await visit();
      const work = lead.research?.[0]?.purpose === next ? lead.research[0].work : undefined;
      const looked = [result(lead, next, vetted(lead, collect(lead, extra), vets()).filter(o => !before.has(o.id) && !onRecord(lead, o.change)).map(o => o.label), settled && !knew), noted(work, beside.decided)].filter(Boolean).join(' ');
      // Research run ahead speaks through the next card. Only a search the vetter asked for needs an answer of its own.
      return finish({ ran: next, looked, ...(input.purpose && { note: looked }) });
    } catch (e) {
      if (!stateless(e)) throw e;
      // The organization's identity or its newest report changed during the run. The next pass looks again.
      lead = await load();
      return finish({ note: 'The record changed while I was looking, so I will check again.' });
    } finally { await release(); }
  }

  if (input.do === 'undo') {
    const { set } = input.undo!, keys = untouched(lead, input.undo!).filter(k => [...FIELDS, 'sites', 'contacts'].includes(k as Field));
    if (!keys.length) return finish({ note: 'The record has changed since, so there is nothing to undo. Edit it on the left.' });
    const allowed: Record<string, unknown> = Object.fromEntries(keys.map(k => [k, set[k]]));
    // Each detail gets back the source it had. Sources of details changed since stay as they are.
    if (Array.isArray(set.evidence)) allowed.evidence = [...(lead.evidence ?? []).filter(e => !keys.includes(e.field)), ...(set.evidence as { field: string }[]).filter(e => keys.includes(e?.field))];
    const kept = Object.keys(set).filter(k => k !== 'evidence' && !keys.includes(k)).map(k => NAMES[k as Field] ?? k);
    const { savedLead } = await deps.record(command(lead, allowed));
    lead = savedLead ?? await load();
    return finish({ note: kept.length ? `Undone, except ${kept.join(', ')}, which changed since.` : 'Undone.' });
  }

  if (input.do === 'accept') {
    const offers = [...vetted(lead, collect(lead, extra), vets()), ...matchDetails(match, lead, vets())], chosen = (input.items ?? []).map(id => offers.find(o => o.id === id));
    const edits: { change: Change; source?: Cited }[] = [...chosen.filter((o): o is Offer => !!o).map(o => ({ change: o.change, source: o.source })), ...(input.typed ?? []).map(c => ({ change: c }))];
    const fields = edits.flatMap(e => 'field' in e.change ? [e.change.field] : []);
    if (new Set(fields).size !== fields.length) throw new UpdateRefusal(400, 'invalidUpdate', 'Choose one value for each detail.');
    // An id that no report supports any more is not saved on the page's word.
    if (!edits.length || chosen.some(o => !o)) return finish({ note: 'That finding has changed. Here is the latest.' });
    const done = await save(edits);
    if (done.saved) { snap(); if (coming) done.photos = true; }
    // What was read about a person goes to their own page with them.
    if (done.saved && deps.about) for (const o of chosen) if (o && 'contact' in o.change && o.change.contact.name) {
      const held = roster(lead).find(c => samePerson(c, (o.change as { contact: Contact }).contact)), at = turns.flatMap(t => t.entries).filter(e => e.facts?.length && (e.offers as Offer[] | undefined)?.some(x => x.id === o.id)).at(-1);
      const facts = at?.facts ?? (o.id.startsWith('audit-') ? [{ text: `${o.change.contact.role || 'Named'} on ${lead.name}’s federal audit.`, ...o.source }] : []);
      if (held && facts.length) await deps.about(personKey(held), [{ who: 'agent', words: facts.map(f => f.text).join(' '), facts }]).catch(() => {});
    }
    return done;
  }

  if (input.do === 'answer') {
    const text = input.text!, plan = agenda(lead, context());
    said.push({ who: 'you', words: text });
    // A person who was looked up, and a part that was opened by name, have cards of their own. A "yes" there never reaches another card.
    const [, kind, about_] = /^(who|at):(.{1,120})$/.exec(input.card ?? '') ?? [];
    const card = kind === 'at' && about_! in PART ? partCard(about_ as Section) : kind === 'who' ? { ...partCard('contact'), id: input.card!, items: [...said, ...turns.flatMap(t => t.entries)].flatMap(e => (e.offers ?? []) as Offer[]).filter(o => o.label === about_).map(({ change: _change, ...o }) => ({ ...o, field: 'contact' })) }
      : plan.cards.find(c => c.id === input.card) ?? plan.cards[0];
    if (card?.kind === 'alert' && /^(?:please )?(?:mark|set|move|remove|take)\b.*\b(?:dissolved|merged|closed|revoked|suspended|delinquent|aside|off|list)\b/i.test(text)) return close(card.id);
    // A website is an answer to many questions at once, so it is read and not only written down.
    const site = deps.site && !managed(lead) ? namedSite(text) : undefined;
    if (site && isDirectorySite(site)) return finish({ note: new URL(site).hostname.replace(/^www\./, '') + ' lists many organizations, so it is not their own website. Do you have the address of their own site?' });
    if (site) return finish({ look: { purpose: 'Website', label: 'Reading ' + new URL(site).hostname.replace(/^www\./, ''), site } });
    // Asked in words to read it again, with no address: the one on the record is read now, whenever it was last read.
    const mine = organizationSiteUrl('Website', (lead.website ?? '').replace(/^http:/, 'https:').replace(/^(https:\/\/[^/]+)$/, '$1/'));
    if (deps.site && !managed(lead) && mine && !isDirectorySite(mine) && text.length < 80 && /^(?:please )?(?:(?:re-?(?:read|scan|scrape|check|fresh)|refresh|read|scan|scrape|check|look (?:at|through)|go (?:through|over)) (?:(?:the|their|its|this) )?(?:web ?site|site|web ?pages?|pages|photos|pictures|images|faces)(?: again| now| for (?:new )?(?:photos|pictures|images|faces|people))*|refresh)[.!]?$/i.test(text.trim()))
      return finish({ look: { purpose: 'Website', label: 'Reading ' + new URL(mine).hostname.replace(/^www\./, ''), site: mine } });
    // While the question is which organization this is, a state or a number is where to look next and is checked before it is saved.
    const first = deps.match && plan.cards[0]?.step === 'identity' || card?.kind === 'match', number = first && deps.match && !managed(lead) ? readNumber(text, lead.state ?? '') : undefined;
    if (number) return finish({ look: { purpose: 'Match', ...number, label: number.ein ? 'Checking EIN ' + number.ein : number.number ? `Checking ${Object.values(REGISTERS).find(r => r.state === number.state)!.name} ${number.number}` : `Looking in ${Object.values(REGISTERS).find(r => r.state === number.state)!.name}` } });
    if (first && deps.match && /^(?:please )?(?:re-?)?check (?:again )?(?:the |their )?(?:state )?(?:registrations?|registers?|registry|EIN)\b[\w ]*$/i.test(text)) return finish({ look: { purpose: 'Match', label: 'Checking the registers again' } });
    const wanted = request(text);
    if (wanted && !(managed(lead) && wanted.purpose !== 'Governance')) { said.pop(); return finish({ look: wanted }); }
    const place = card?.kind === 'match' && /^[\p{L} .'’-]{2,60},\s*[A-Za-z]{2}$/u.test(text);
    const asks = deps.who && (askedAbout(text, lead.name) ?? (card?.step !== 'place' && card?.topic === 'contact' && isName(proper(text)) ? proper(text) : undefined));
    // A figure is read from the returns, not searched for.
    if (!asks && moneyAsked(text) && deps.finance && taxId()) {
      if (!money()) await readMoney();
      const f = money(), words = f && moneyAnswer(text, f);
      if (words) { said.push({ who: 'agent', words, sources: f.sources }); return finish({ answer: { text: words, research: { sources: f.sources }, offers: [] } }); }
    }
    const check = (name: string) => finish({ show: 'contact', look: { purpose: 'Who', label: `Looking up ${name} at ${lead.name}`, name } });
    if (asks) return check(asks);
    /** Opens the part of the record they mean, and starts what it needs. */
    const turnTo = (section: Section): UpdateReply => {
      const url = lead.website && organizationSiteUrl('Website', lead.website.replace(/^http:/, 'https:').replace(/^(https:\/\/[^/]+)$/, '$1/'));
      if (section === 'web' && url && deps.site && !managed(lead)) return finish({ show: 'web', look: { purpose: 'Website', label: 'Reading ' + siteHost(url), site: url } });
      if (section === 'money' && deps.finance && taxId() && !money()) return finish({ look: { purpose: 'Finance', label: 'Reading their tax returns and audits' } });
      if (section === 'alerts' && deps.checks && taxId() && !checked()) return finish({ look: { purpose: 'Checks', label: 'Checking registers, finances and governance' } });
      const reached = roster(lead).some(c => c.name && (c.email || c.phone || c.linkedin));
      if (section === 'contact' && !reached && !plan.cards.some(c => c.step === 'contact' && c.items.some(i => i.field === 'contact' && i.label !== 'Organization office'))) return finish({ show: 'contact', look: { purpose: 'Governance', label: 'Finding who leads it and how to reach them' } });
      return showPart(section);
    };
    const part = deps.match && !managed(lead) ? namedSection(text) : undefined;
    if (part) return turnTo(part);
    const reading = readAnswer(text, place ? 'place' : card?.expects as Topic | undefined, lead.name);
    if (reading.kind === 'skip') return finish({ skip: true });
    if (reading.kind === 'yes' && card?.kind === 'match' && card.matches?.length !== 1 && card.matches?.[0]?.fit !== 'strong') return finish({ note: 'Which one? Press “This is them” on the right one.' });
    if (reading.kind === 'yes') return finish(card?.items.length ? { yes: true } : { note: 'Tell me the detail and I will add it.' });
    // Anything code could not place is read for what it is about, so the vetter never has to be in the right step first.
    const bare = isName(proper(text)), meant = deps.intent && deps.match && (reading.kind === 'question' || reading.kind === 'unclear' || bare) ? await deps.intent(text, card?.text ?? '', lead.name).catch(() => null) : null;
    if (meant?.person && meant.wants !== 'tell' && deps.who) return check(meant.person);
    if (meant?.section && meant.wants === 'go' && !managed(lead)) return turnTo(meant.section);
    if (reading.kind === 'question' || reading.kind === 'unclear' && meant?.wants === 'find') {
      const toward = meant?.section && deps.match ? { show: meant.section } : {};
      const dug = await deps.drill?.(lead, reading.kind === 'question' ? text : text.replace(/[.?!]*$/, '?'));
      if (dug) {
        const found = dug.found.map(({ change: c, label: named, value, source, quote, own }): Offer => ({ id: 'ask-' + hash(JSON.stringify(c) + source.url), change: c, label: named, value, source, sure: !!own, basis: own ? 'On their own website' : 'Found for your question', ...(own && { own }), ...(quote && { quote }) }))
          .filter(o => !onRecord(lead, o.change) && !(managed(lead) && 'field' in o.change));
        extra = [...found, ...extra.filter(o => !found.some(f => f.id === o.id))].slice(0, 60);
        // What their own website says goes on the card, to be saved with one yes. The rest is listed under the answer.
        await visit();
        const others = vetted(lead, found.filter(o => !o.own), vets()), yes = found.filter(o => o.own).length;
        dug.text = [dug.text, noted(dug.work, beside.decided), yes > 0 && `Their website also gave ${yes === 1 ? 'a detail' : yes + ' details'} the record does not have. ${first ? 'I will offer that once we know which organization this is.' : `Say yes to save ${yes === 1 ? 'it' : 'them all'}.`}`].filter(Boolean).join(' ');
        if (dug.work && (lead.ein || lead.registration || reusableResearch(lead).length)) deps.learn?.(lead, dug.work);
        said.push({ who: 'agent', words: dug.text, ...(dug.sources.length && { sources: dug.sources }), ...(found.length && { offers: found }), ...(dug.work && { work: dug.work }) });
        return finish({ ...toward, ...(yes > 0 && !first && { show: 'all' as const }), answer: { text: dug.text, research: { sources: dug.sources }, offers: others.map(({ change: _change, ...o }) => o) } });
      }
      const answer = await deps.ask(text);
      const found = (answer.suggestions ?? []).flatMap((s): Offer[] => {
        const value = s.field === 'registration' ? [(s.value as { authority?: string })?.authority, (s.value as { number?: string })?.number].join(':')
          : Array.isArray(s.value) ? s.value.join(', ') : typeof s.value === 'string' ? s.value.trim() : '';
        const c = change({ field: s.field, value });
        if (!c || !('field' in c) || typeof s.source !== 'string' || !/^https:\/\//.test(s.url ?? '') || (c.field === 'registration' && !registration(value))) return [];
        const merged = c.field === 'topics' ? topicList([...(lead.topics ?? []), c.value].join(',')).slice(0, 8).join(', ') : c.value;
        return [{ id: 'ask-' + hash(c.field + merged + s.url), change: { field: c.field, value: merged }, label: NAMES[c.field][0]!.toUpperCase() + NAMES[c.field].slice(1), value: registerName(merged),
          source: { label: s.source.slice(0, 160), url: s.url!, ...(s.observedAt && { observedAt: s.observedAt }) }, sure: false, basis: 'Found for your question' }];
      }).filter(o => !onRecord(lead, o.change));
      if (found.length) extra = [...found, ...extra.filter(o => !found.some(f => f.id === o.id))].slice(0, 60);
      await visit();
      const pages = ((answer.research as { sources?: Cited[] } | undefined)?.sources ?? []).filter(s => /^https:\/\//.test(s?.url ?? '')).slice(0, 60)
        .map(({ label, url, observedAt }) => ({ label: String(label).slice(0, 200), url, ...(observedAt && { observedAt }) }));
      said.push({ who: 'agent', words: (answer.text || 'I found nothing further on that.').slice(0, 20_000), ...(pages.length && { sources: pages }), ...(found.length && { offers: found }), ...(answer.runRef && { runRef: answer.runRef }) });
      return finish({ answer: { text: answer.text, ...(answer.runRef && { runRef: answer.runRef }), research: answer.research, offers: vetted(lead, found, vets()).map(({ change: _change, ...o }) => o) } });
    }
    let changes = reading.kind === 'changes' ? reading.changes : [], direct = reading.kind === 'changes' && reading.direct;
    if (reading.kind === 'unclear' && deps.model) changes = await interpret(text, card?.text ?? '', deps.model).catch(() => []);
    // "maria@example.org" beneath a card about Maria is her address.
    const top = card?.topic === 'contact' ? card.items.find(i => i.field === 'contact') : undefined;
    const about = top ? collect(lead, extra).find(o => o.id === top.id) : undefined;
    const partial = roster(lead).find(c => c.name && !c.email && !c.phone && !c.linkedin);
    const spoken = input.card?.startsWith('who:') ? input.card.slice(4) : '';
    const whose = spoken && isName(spoken) ? roster(lead).find(c => samePerson(c, { name: spoken })) ?? { name: spoken, email: '', phone: '' } : about && 'contact' in about.change ? about.change.contact : partial;
    changes = changes.map(c => 'contact' in c && !c.contact.name && whose && (spoken || card?.topic === 'contact') ? (direct = false, { contact: { ...whose, ...Object.fromEntries(Object.entries(c.contact).filter(([, v]) => v)) } as Contact }) : c);
    // A name alone is checked first: are they here, and then how to reach them.
    const only = changes.length === 1 && 'contact' in changes[0]! ? { ...changes[0].contact, name: proper(changes[0].contact.name) } : undefined;
    if (deps.who && only?.name && isName(only.name) && !only.email && !only.phone && !only.linkedin && !roster(lead).some(c => samePerson(c, only) && (c.email || c.linkedin)))
      return check(only.name);
    if (managed(lead)) changes = changes.filter(c => 'contact' in c);
    if (lead.organization) changes = changes.filter(c => !('field' in c && c.field === 'registration'));
    changes = changes.filter(c => !onRecord(lead, c));
    if (!changes.length) return finish({ note: reading.kind === 'unclear' ? 'I could not tell which detail that is. Try one at a time, such as “Maria Lopez, director, maria@example.org”.' : 'That is already on the record.' });
    // A typed value that would replace one on file is read back first.
    if (direct && !changes.some(c => 'field' in c && current(lead, c.field))) return save(changes.map(c => ({ change: c })));
    return finish({ confirm: { text: changes.length === 1 ? 'Is this right?' : 'I read these details. Keep the ones that are right.',
      items: changes.map(c => ({ label: label(c)[0]!.toUpperCase() + label(c).slice(1), value: shown(c), change: c, ...('field' in c && current(lead, c.field) && { was: current(lead, c.field) }) })) } });
  }
  // An answer read back last time and never confirmed is offered again, less anything saved since.
  const open = input.log && pending ? { ...pending, items: pending.items.filter(i => !onRecord(lead, i.change)) } : undefined;
  return finish(open?.items.length ? { confirm: open } : {});
}
/** "Dig further", "check the registration and EIN" and the like ask for a search by name, not for an answer in words. */
function request(text: string): { purpose: Purpose; label: string } | undefined {
  const ask = text.trim().replace(/[.!?]+$/, '');
  if (ask.length > 80) return;
  if (/^(?:please )?(?:re-?)?check (?:again )?(?:the |their )?(?:state )?(?:registrations?|registers?|registry|EIN)\b[\w ]*$/i.test(ask)) return { purpose: 'Registration', label: 'Check the registration and EIN' };
  if (/^(?:please )?(?:dig|look|search|check)(?: \w+)? (?:further|deeper|harder|again|more)(?: into (?:everything|it|this|them))?$/i.test(ask)) return { purpose: 'Everything', label: 'Dig further into everything' };
}
const COVERED: Record<Purpose, string> = { Everything: 'everything public about them', Governance: 'who leads it', 'Program fit': 'what it does', Registration: 'the registration and EIN', Identity: 'who it is', Partnership: 'their partners' };
/** What one search did: what is new, what is settled, who answered and who did not. A vetter never has to guess whether it ran. */
function result(lead: LeadRow, purpose: Purpose, fresh: string[], settled: boolean) {
  const report = lead.research?.find(r => r.purpose === purpose), all = [...new Map((report?.sources ?? []).map(s => [s.label, s])).values()];
  const names = [...new Set(fresh)], of = (...outcomes: string[]) => all.filter(s => outcomes.includes(s.outcome)).map(s => s.label);
  const list = (title: string, labels: string[]) => labels.length ? `${title}: ${labels.slice(0, 6).join(', ')}${labels.length > 6 ? ` and ${labels.length - 6} more` : ''}.` : '';
  const apart = all.filter(s => s.outcome === 'ambiguous_match'), ein = report?.identifiers.ein;
  return [`I checked ${COVERED[purpose]}. ` + (names.length ? `New: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}.` : 'Nothing new turned up.'),
    settled && report?.resolved ? 'That settles who they are' + (ein ? `: EIN ${ein}.` : '.') : '',
    list('Answered', of('ok', 'partial')), list('No entry', of('not_found_in_source')), apart.length ? `Does not agree: ${apart.map(s => s.label + (/^It names /.test(s.detail ?? '') ? '. ' + s.detail!.replace(/\.$/, '') : '')).join('; ')}.` : '',
    list('Did not answer', of('source_unavailable', 'rate_limited', 'access_required', 'parse_failed')), all.length ? '' : 'No source answered.'].filter(Boolean).join('\n');
}
function hash(text: string) { let h = 5381; for (const c of text) h = (Math.imul(h, 33) ^ c.codePointAt(0)!) >>> 0; return h.toString(36); }
