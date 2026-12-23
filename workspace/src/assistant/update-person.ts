// UPDATE PERSON: one step of getting to know one person on a lead's record, beside update-organization.ts.
//
//   load       the organization's record and the discussion about this person
//   do         what the vetter sent: accept, answer, skip, undo, look them up, or record how far the conversation has come
//   agenda     what to show next: save them, what was found, how to reach them
//   look       public pages that name both the person and the organization, read by the same loop as a question
//
// The name of a person a vetter typed in is private. It is searched only after the vetter asks. A name a public source
// gave is looked up ahead. No email, phone or note is ever part of a search. Nothing here sends a message.
import { linkedinProfile, workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import type { DiscussionEntry, DiscussionTurn } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';
import { commonName, reusableResearch } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { boardRole, CONTACTS, personKey } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import { profilePeople } from '../../../sos-lookup-mcp/src/profile/profile-people.js';
import { collect, hash, managed, onBoard, roster, samePerson, type Agenda, type Card, type Cited, type Contact, type Evidence, type LeadRow, type Offer, type Shown, type Step } from './update-agenda.js';
import { interpret, mask, PRIVATE, readAnswer, type AnswerModel } from './update-answer.js';
import type { Dig } from './update-drill.js';
import { command, UpdateRefusal, type Said, type Undo, type UpdateReply, type UpdateRequest } from './update-organization.js';

export interface Fact { text: string; label: string; url: string; observedAt?: string }
export interface Looked { facts: Fact[]; offers: Offer[]; pages: number }
/** The same or a similar person on another record. `sure` when a work email or LinkedIn profile matches, not only a name. */
export interface Elsewhere { lead: string; organization: string; key: string; role?: string; board?: boolean; sure: boolean }
export interface PersonView { key: string; contact: Contact; saved: boolean; board: boolean; organization: string; sources: Cited[]; facts: Fact[]; also: Elsewhere[]; /** A public source gave this name. */ published: boolean }
export interface PersonReply extends Omit<UpdateReply, 'work'> { person: PersonView }
export interface PersonDeps {
  read(id: string): Promise<LeadRow | null>;
  record(args: Record<string, unknown>): Promise<{ savedLead?: LeadRow }>;
  mark(args: { candidate: string; status: 'Closed' | 'Listed'; version: string }): Promise<unknown>;
  /** Reads public pages about the person, or to answer one question about them. Null when nothing can be read here. */
  look(lead: LeadRow, person: Contact, question?: string): Promise<Looked | null>;
  /** Other records that name them. */
  elsewhere?(person: Contact): Promise<Elsewhere[]>;
  discussion: { read(): Promise<DiscussionTurn[]>; keep(entries: DiscussionEntry[]): Promise<unknown> };
  claim(key: string): Promise<(() => Promise<void>) | null>;
  model: AnswerModel | null; now(): number;
}

type Part = 'name' | 'role' | 'email' | 'phone' | 'linkedin' | 'board' | 'funder';
const PARTS = ['role', 'email', 'phone', 'linkedin', 'board'] as const;
const LABEL: Record<Part, string> = { name: 'Name', role: 'Role', email: 'Work email', phone: 'Work phone', linkedin: 'LinkedIn', board: 'Board member', funder: 'Possible funder' };
/** One detail that can be saved. `patch` is what it writes. It never reaches the browser. */
interface PersonOffer extends Shown { patch: Partial<Contact> }
const DAY = 86_400_000;
const reach = (c: Partial<Contact>) => !!(c.email || c.phone || c.linkedin);
const first = (c: Contact) => c.name ? c.name.split(' ')[0]! : 'this contact';
const called = (c: Contact) => c.name || c.email || 'This contact';
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const alike = (part: Part, a: string, b: string) => part === 'phone' ? a.replace(/\D/g, '').slice(-10) === b.replace(/\D/g, '').slice(-10) : part === 'linkedin' ? a.toLowerCase().split('/in/')[1]?.replace(/\/$/, '') === b.toLowerCase().split('/in/')[1]?.replace(/\/$/, '') : plain(a) === plain(b);

/** Everyone this record names, saved first, each with where a source names them. */
function everyone(lead: LeadRow, extra: Offer[]): { contact: Contact; saved: boolean; offers: Offer[] }[] {
  const offers = collect(lead, extra).filter(o => 'contact' in o.change), of = (c: Contact) => offers.filter(o => 'contact' in o.change && samePerson(o.change.contact, c));
  const all = roster(lead).map(contact => ({ contact, saved: true, offers: of(contact) }));
  const found: typeof all = [];
  // The pages of this list are built from the same reports. A person a report names under another role is still found by key.
  const reported = (lead.research ?? []).flatMap(r => r.people.filter(p => !p.related).map((p): Contact => ({ name: p.name, role: p.role, email: '', phone: '' })));
  const listed = profilePeople(lead as Parameters<typeof profilePeople>[0]).map((p): Contact => ({ name: p.name, role: p.role, email: p.email ?? '', phone: p.phone ?? '', ...(p.linkedin && { linkedin: p.linkedin }) }));
  for (const c of [...offers.map(o => (o.change as { contact: Contact }).contact), ...listed, ...reported, ...(lead.listed ?? [])])
    if (c.name && ![...all, ...found].some(p => samePerson(p.contact, c))) {
      const own = of(c), one = own.map(o => (o.change as { contact: Contact }).contact);
      const pick = (k: 'role' | 'email' | 'phone' | 'linkedin') => c[k] || one.find(x => x[k])?.[k];
      found.push({ saved: false, offers: own, contact: { name: c.name, email: pick('email') ?? '', phone: pick('phone') ?? '', ...(pick('role') && { role: pick('role')! }), ...(pick('linkedin') && { linkedin: pick('linkedin')! }) } });
    }
  return [...all, ...found];
}

/** The details a source gives that the record does not have, or has differently. */
function details(who: { contact: Contact; saved: boolean; offers: Offer[] }): PersonOffer[] {
  const out: PersonOffer[] = [], c = who.contact;
  for (const o of who.offers) {
    const found = (o.change as { contact: Contact }).contact;
    for (const part of PARTS) {
      const value = found[part], held = c[part];
      if (!value || part === 'board' && (held || !found.board)) continue;
      const text = part === 'board' ? ['Listed on the board', found.board!.reported && 'as of ' + found.board!.reported].filter(Boolean).join(' ') : String(value);
      if (part !== 'board' && held && alike(part, String(held), text) || out.some(x => x.field === part && (part === 'board' || alike(part, x.value, text)))) continue;
      // A filing gives an office such as "Director". It does not replace a fuller title a vetter saved.
      if (part === 'role' && held && (boardRole(text) || !o.sure)) continue;
      const { change: _c, was: _w, note: _n, ...rest } = o;
      out.push({ ...rest, id: 'p-' + hash(part + text + o.source.url), field: part, label: LABEL[part], value: text, patch: { [part]: value } as Partial<Contact>,
        ...(part !== 'board' && held && { was: String(held), off: true }) });
    }
  }
  return out;
}
const shown = ({ patch: _p, ...o }: PersonOffer): Shown => o;

const STEPS = { person: 'Who they are', reach: 'How to reach them' } as const;
interface State { lead: LeadRow; who: ReturnType<typeof everyone>[number]; key: string; passed: Set<string>; facts: Fact[]; lookedAt?: string; published: boolean; now: number }
const nothing: Evidence = { people: [], values: [], pages: [], checked: [], questions: [], searches: [], asks: [] };

/** The one thing to show next. A pure function of the record and the discussion. */
export function personAgenda({ lead, who, key, passed, facts, lookedAt, published, now }: State): Agenda {
  const c = who.contact, name = called(c), org = lead.name;
  const left = { done: 0, total: 3, missing: [] as string[] };
  for (const [label, ok] of [['name', !!c.name], ['role', !!c.role], ['a way to reach them', reach(c)]] as const) if (ok) left.done++; else left.missing.push(label);
  const searches = c.name ? [{ label: lookedAt ? `Look up ${first(c)} again` : `Look up ${first(c)}`, purpose: 'Person' as const }] : [];
  const more: Evidence = { ...nothing, searches, asks: c.name ? [`What else does ${c.name} do?`, `Which boards is ${c.name} on?`] : [], pages: facts.slice(0, 8).map(f => ({ label: 'Public page', value: f.text, source: { label: f.label, url: f.url, observedAt: f.observedAt } })) };
  const card = (x: Omit<Card, 'more' | 'items' | 'placeholder' | 'topic'> & { items?: Shown[]; placeholder?: string }): Card => ({ placeholder: 'Type an answer, paste details or ask a question…', topic: 'person', ...x, items: x.items ?? [], more });
  if (lead.status === 'Closed') return { steps: [], cards: [card({ id: 'closed', kind: 'closed', text: `${org} is marked closed. Bring it back to go on.` })], ahead: [], left };
  const cards: Card[] = [], push = (x: Card) => { if (!passed.has(x.id)) cards.push(x); };
  const fresh = lookedAt && now - Date.parse(lookedAt) < 30 * DAY, ahead: Agenda['ahead'] = c.name && published && !fresh ? [{ purpose: 'Person', label: `Looking up ${c.name}` }] : [];
  const found = details(who).filter(o => !passed.has(o.id));
  if (!who.saved) {
    const board = who.offers.some(o => (o.change as { contact: Contact }).contact.board) || boardRole(c.role), from = who.offers[0];
    push(card({ id: 'save', kind: 'ready', items: [{ id: 'save', field: 'contact', label: name, value: [name, c.role, c.email, c.phone, c.linkedin].filter(Boolean).join(' · '), source: from?.source ?? { label: 'Saved research', url: '' }, sure: from?.sure ?? false, basis: from?.basis ?? 'From the saved research' }],
      text: `Save ${name} to ${org}’s contacts${board ? ' as a board member' : ''}?`, hint: 'They join the people directory, which only stewards see. Nothing is sent to them.' }));
  } else if (found.length) push(card({ id: 'found', kind: 'ready', items: found.map(shown), weak: found.every(o => !o.sure),
    text: found.every(o => o.off) ? `A source gives something different for ${first(c)}. Tick what should replace the record.` : `I found more about ${first(c)}. Say yes to save it.${found.some(o => o.off) ? ' What differs from the record is not ticked.' : ''}` }));
  if (who.saved && !c.name) push(card({ id: 'ask:name', kind: 'ask', expects: 'contact', text: 'Who is this contact? I only have a way to reach them.', placeholder: 'Maria Lopez, program director…' }));
  if (who.saved && !c.role && !found.some(o => o.field === 'role')) push(card({ id: 'ask:role', kind: 'ask', expects: 'role', text: `What does ${first(c)} do at ${org}?`, placeholder: 'Board chair, program director…', ...(ahead.length && { waiting: 'Person' as const }) }));
  if (who.saved && c.name && !published && !lookedAt) push(card({ id: 'look', kind: 'look', text: `You added ${c.name} yourself, so I have not searched for them. Shall I look up public pages that name them and ${org}?`,
    hint: 'This sends their name and the organization’s name to web search. Their email, phone and your notes stay here.' }));
  if (who.saved && !reach(c) && !found.some(o => ['email', 'phone', 'linkedin'].includes(o.field))) push(card({ id: 'ask:reach', kind: 'ask', expects: 'reach', placeholder: 'A work email, phone or LinkedIn link…', ...(ahead.length && { waiting: 'Person' as const }),
    text: ahead.length ? `I am looking for a published way to reach ${first(c)}. If you have one, tell me now.` : `If you have an email, phone or LinkedIn for ${first(c)}, add it here.`, pass: 'Go on without it' }));
  cards.sort((a, b) => Number(!!a.waiting) - Number(!!b.waiting));
  if (!cards.length) cards.push(card({ id: 'done', kind: 'done', placeholder: 'Add anything else, or ask a question…',
    text: `That is everything I have on ${first(c)}.` }));
  const open = { person: !who.saved || !c.name || !c.role, reach: !reach(c) };
  const order = Object.keys(STEPS) as (keyof typeof STEPS)[], now_ = order.find(k => open[k]);
  return { cards, ahead, left, steps: order.map((k): Step => ({ key: k, label: STEPS[k], state: k === now_ ? 'now' : open[k] ? 'open' : 'done' })) };
}

/** What the discussion settles: what was turned down, what was found, and when they were last looked up. */
function recall(turns: DiscussionTurn[]) {
  const passed = new Set<string>(), facts: Fact[] = [];
  let extra: Offer[] = [], lookedAt: string | undefined;
  for (const t of turns) for (const e of t.entries) {
    if (e.revisit) passed.clear();
    for (const id of e.skip ?? []) passed.add(id);
    if (e.facts) { if (e.read) lookedAt = t.at; for (const f of e.facts) if (!facts.some(x => plain(x.text) === plain(f.text))) facts.unshift(f); }
    for (const o of (e.offers ?? []) as Offer[]) extra = [o, ...extra.filter(x => x.id !== o.id)];
  }
  return { passed, facts: facts.slice(0, 12), extra: extra.slice(0, 40), lookedAt };
}
/** "She is on the board", "his role is treasurer": a seat or a role, said in plain words. */
function stated(text: string): { board?: boolean; role?: string } | undefined {
  const t = text.trim().replace(/[.!]+$/, '');
  if (t.length > 90 || /[?@]/.test(t)) return;
  if (/^(?:(?:he|she|they)(?: is|'s| are|'re)?|is|no longer|not)\b.*\b(?:not|no longer|left|off)\b.*\bboard\b|^(?:not|no longer) on the board$/i.test(t)) return { board: false };
  if (/^(?:(?:he|she|they)(?: is|'s| are|'re) )?(?:on the|a) board(?: member)?$/i.test(t)) return { board: true };
  const role = /^(?:(?:his|her|their|the) )?(?:role|title|job)(?: is|:)\s+(.{2,100})$/i.exec(t)?.[1];
  return role ? { role } : undefined;
}

export async function runPerson(input: UpdateRequest, deps: PersonDeps): Promise<PersonReply> {
  const said: DiscussionEntry[] = [], reply = await step(input, deps, said);
  if (reply.note) said.push({ who: 'agent', words: reply.note });
  if (reply.saved) said.push({ who: 'saved', words: reply.saved.words, undo: reply.saved.undo });
  if (reply.confirm && input.do === 'answer') said.push({ who: 'agent', words: 'I read: ' + reply.confirm.items.map(i => i.value).join(' · '), confirm: reply.confirm });
  if (said.length) await deps.discussion.keep(said).catch(() => { reply.unkept = true; });
  return reply;
}

async function step(input: UpdateRequest, deps: PersonDeps, said: DiscussionEntry[]): Promise<PersonReply> {
  const key = input.person!, load = async () => {
    const row = await deps.read(input.lead);
    if (!row) throw new UpdateRefusal(404, 'notFound', 'This organization is no longer in the directory.');
    return row;
  };
  let [lead, turns] = await Promise.all([load(), deps.discussion.read()]);
  let { passed, extra, facts, lookedAt } = recall(turns);
  const find = () => everyone(lead, extra).find(p => personKey(p.contact) === key);
  if (!find()) throw new UpdateRefusal(404, 'notFound', 'This person is no longer on the record. Open the organization to see its contacts.');
  let also: Elsewhere[] = [];
  const stamp = () => new Date(deps.now()).toISOString(), today = () => stamp().slice(0, 10);
  const published = () => { const who = find()!; return who.offers.length > 0 && who.offers.some(o => !o.id.startsWith('look-')) || (lead.research ?? []).some(r => r.people.some(p => !p.related && samePerson({ name: p.name }, { name: who.contact.name }))) || !!who.contact.board?.url || !who.saved; };
  const finish = (more: Partial<PersonReply> = {}): PersonReply => {
    const who = find()!, c = who.contact;
    const sources = [...(c.board?.url ? [{ label: c.board.source ?? 'Board listing', url: c.board.url, observedAt: c.board.reported }] : []), ...who.offers.map(o => o.source)];
    return { ...personAgenda({ lead, who, key, passed, facts, lookedAt, published: published(), now: deps.now() }), lead, skipped: passed.size,
      person: { key, contact: c, saved: who.saved, board: !!c.board || !who.saved && boardRole(c.role), organization: lead.name, published: published(), facts, also, sources: sources.filter((s, i, all) => s.url && all.findIndex(x => x.url === s.url) === i).slice(0, 6) },
      ...(input.log && { log: replay(turns, lead) }), ...more };
  };
  if (input.do === 'reopen' && lead.status === 'Closed') { await deps.mark({ candidate: lead.id, status: 'Listed', version: lead.updatedAt }); lead = await load(); return finish({ note: lead.name + ' is listed again.' }); }
  if (lead.status === 'Closed') return finish();
  if (input.do === 'revisit') { passed = new Set(); said.push({ who: 'skipped', words: 'Brought back what was skipped.', revisit: true }); return finish(); }
  if (input.skip?.length) {
    const cards = finish().cards, names = input.skip.map(id => cards.flatMap(c => c.items).find(i => i.id === id)?.label ?? (cards.find(c => c.id === id) ? '“' + cards.find(c => c.id === id)!.text + '”' : '')).filter(Boolean);
    for (const id of input.skip) passed.add(id);
    said.push({ who: 'skipped', words: 'Skipped ' + (names.join(', ') || 'that'), skip: input.skip });
  }
  if (input.discard) said.push({ who: 'skipped', words: 'Discarded that answer.' });

  /** Writes only this person, on the newest version. Goes on after someone else's save when they left this person alone. */
  const save = async (patch: Partial<Contact>, words: string): Promise<PersonReply> => {
    for (let attempt = 0; ; attempt++) {
      const before = roster(lead), at = before.findIndex(c => personKey(c) === key), was = find()!.contact;
      const next: Contact = { ...was, ...patch };
      // A corrected name keeps the page and the discussion it already has.
      if (personKey({ ...next, key: was.key ?? undefined }) !== key) next.key = key;
      for (const k of ['role', 'linkedin', 'board', 'funder'] as const) if (!next[k]) delete next[k];
      if (at >= 0 && JSON.stringify(before[at]) === JSON.stringify(next)) return finish({ note: 'Already on the record.' });
      if (at < 0 && before.length >= CONTACTS) throw new UpdateRefusal(409, 'contactsFull', `This record already has ${CONTACTS} contacts. Remove one first.`);
      const contacts = at >= 0 ? before.map((c, i) => i === at ? next : c) : [...before, next];
      try {
        const { savedLead } = await deps.record(command(lead, { contacts }));
        lead = savedLead ?? await load();
        const undo: Undo = { version: lead.updatedAt, set: { contacts: before }, after: { contacts: roster(lead) } };
        return finish({ saved: { labels: Object.keys(patch), words, undo } });
      } catch (e) {
        if (attempt || (e as { status?: number })?.status !== 409) throw e;
        const fresh = await load(), moved = fresh.updatedAt !== lead.updatedAt, theirs = roster(fresh).find(c => personKey(c) === key), mine = before[at];
        lead = fresh;
        if (!moved) throw e;
        if (JSON.stringify(theirs) !== JSON.stringify(mine)) return finish({ note: 'Someone else just changed this person. Here is the latest.' });
      }
    }
  };
  const list = (parts: string[]) => parts.map(p => p.toLowerCase().replace('linkedin', 'LinkedIn')).join(', ');

  if (input.do === 'undo') {
    const { set, after, version } = input.undo!;
    if (!Array.isArray(set.contacts) || version !== lead.updatedAt && JSON.stringify(after?.contacts) !== JSON.stringify(roster(lead))) return finish({ note: 'The record has changed since, so there is nothing to undo. Edit it on the left.' });
    const { savedLead } = await deps.record(command(lead, { contacts: set.contacts }));
    const held = lead;
    lead = savedLead ?? await load();
    // Undoing the save of someone no source names takes them off the record, and there is no page left to show.
    if (!find()) { lead = { ...held, updatedAt: lead.updatedAt }; return finish({ note: 'Undone. This person is off the record.' }); }
    return finish({ note: 'Undone.' });
  }
  if (input.do === 'accept') {
    const who = find()!, offers = details(who), ids = input.items ?? [], patch: Partial<Contact> = {}, labels: string[] = [];
    if (ids.includes('save') && !who.saved) {
      const tags = who.offers.map(o => (o.change as { contact: Contact }).contact).find(c => c.board), src = who.offers[0]?.source;
      const board = tags ? { board: tags.board } : src ? onBoard(who.contact.role, src) : {};
      return save({ ...('board' in board && board.board && { board: board.board }) }, `Saved ${called(who.contact)}${'board' in board && board.board ? ' as a board member' : ' as a contact'}`);
    }
    for (const id of ids.filter(id => id !== 'save')) {
      const o = offers.find(x => x.id === id);
      // An id that no source supports any more is not saved on the page's word.
      if (!o) return finish({ note: 'That finding has changed. Here is the latest.' });
      if (o.field in patch) throw new UpdateRefusal(400, 'invalidUpdate', 'Choose one value for each detail.');
      Object.assign(patch, o.patch); labels.push(o.label);
    }
    for (const c of input.typed ?? []) if ('contact' in c) for (const k of ['name', 'role', 'email', 'phone', 'linkedin'] as const) if (c.contact[k]) { patch[k] = c.contact[k]!; labels.push(LABEL[k]); }
    if (!labels.length) return finish({ note: 'That finding has changed. Here is the latest.' });
    return save(patch, `Saved ${list(labels)} for ${called(who.contact)}`);
  }
  const look = async (question?: string) => {
    const release = await deps.claim(key);
    if (!release) return 'busy' as const;
    try {
      const got = await deps.look(lead, find()!.contact, question);
      [lead, turns] = await Promise.all([load(), deps.discussion.read()]);
      ({ passed, extra, facts, lookedAt } = recall(turns));
      if (!find()) throw new UpdateRefusal(404, 'notFound', 'This person is no longer on the record.');
      return got;
    } finally { await release(); }
  };
  /** Keeps what a look-up found, and says it in words. */
  const learned = (got: Looked, question?: string) => {
    const before = new Set(details(find()!).map(o => o.field + o.value)), c = find()!.contact;
    extra = [...got.offers, ...extra.filter(o => !got.offers.some(f => f.id === o.id))].slice(0, 40);
    const news = got.facts.filter(f => !facts.some(x => plain(x.text) === plain(f.text)));
    facts = [...news, ...facts].slice(0, 12);
    const fresh = details(find()!).filter(o => !before.has(o.field + o.value));
    const where = got.pages === 1 ? 'one page' : got.pages + ' pages';
    const words = [question ? '' : `I read ${where} that may name ${c.name}.`, ...got.facts.map(f => f.text),
      !got.facts.length && (question ? 'None of the pages I read answers that.' : `None says more about them at ${lead.name}.`), fresh.length > 0 && `New: ${list([...new Set(fresh.map(o => o.label))])}.`].filter(Boolean).join(' ');
    said.push({ who: 'agent', words, facts: got.facts, ...(!question && { read: { host: 'public-pages', ok: true } }), ...(got.offers.length && { offers: got.offers.slice(0, 20) }),
      ...(got.facts.length && { sources: got.facts.filter((f, i, all) => all.findIndex(x => x.url === f.url) === i).map(({ label, url, observedAt }) => ({ label, url, ...(observedAt && { observedAt }) })) }) });
    if (!question) lookedAt = stamp();
    return words;
  };
  if (input.do === 'research') {
    if (!find()!.contact.name) return finish({ note: 'I need their name before I can look them up.' });
    const got = await look();
    if (got === 'busy') return finish({ busy: true });
    if (!got) { said.push({ who: 'agent', words: 'I could not search public pages just now.' }); return finish({ ran: 'Person', looked: 'I could not search public pages just now.' }); }
    return finish({ ran: 'Person', looked: learned(got) });
  }
  if (input.do === 'answer') {
    const text = input.text!, who = find()!, c = who.contact, plan = finish(), card = plan.cards.find(x => x.id === input.card) ?? plan.cards[0];
    said.push({ who: 'you', words: text });
    if (c.name && /^(?:please )?(?:look|search|research|dig)\b(?: (?:them|him|her|it|this person))?(?: up| for (?:them|him|her))?(?: again| further| deeper| more)?[.!]?$/i.test(text.trim())) { said.pop(); return finish({ look: { purpose: 'Person', label: `Look up ${first(c)}` } }); }
    const told = stated(text);
    if (told && 'board' in told) return save({ board: told.board ? {} : undefined }, told.board ? `Marked ${called(c)} as a board member` : `${called(c)} is no longer marked as a board member`);
    const reading = readAnswer(text, 'contact', lead.name);
    if (reading.kind === 'skip') return finish({ skip: true });
    if (reading.kind === 'yes') return card?.kind === 'look' ? (said.pop(), finish({ look: { purpose: 'Person', label: `Look up ${first(c)}` } })) : finish(card?.items.length ? { yes: true } : { note: 'Tell me the detail and I will add it.' });
    if (reading.kind === 'question') {
      if (!c.name) return finish({ note: 'I need their name before I can look anything up.' });
      const got = await look(mask(text).masked.slice(0, 300));
      if (got === 'busy') return finish({ busy: true, note: 'Another search is still running. Ask again in a moment.' });
      if (!got) return finish({ note: 'I could not search public pages just now.' });
      const words = learned(got, text);
      return finish({ answer: { text: words, research: { sources: said.at(-1)!.sources ?? [] }, offers: [] } });
    }
    // "Board chair" beneath a question about their role is the role.
    const role = told?.role ?? (card?.expects === 'role' && text.trim().length <= 100 && !/[@?]|https?:|\d{3}/.test(text) ? text.trim().replace(/^(?:(?:he|she|they)(?:'s|'re| is| are) )(?:the |a |an )?/i, '').replace(/[.]$/, '') : '');
    if (role) { const value = role[0]!.toUpperCase() + role.slice(1); return save({ role: value, ...(boardRole(value) && !c.board && { board: {} }) }, `${first(c)}’s role set to ${value}`); }
    let changes = reading.kind === 'changes' ? reading.changes : [];
    if (reading.kind === 'unclear' && deps.model) changes = await interpret(text, card?.text ?? '', deps.model).catch(() => []);
    const given = changes.flatMap(x => 'contact' in x ? [x.contact] : []);
    if (given.some(g => g.name && c.name && !samePerson({ name: g.name }, { name: c.name }))) return finish({ note: `That names someone other than ${c.name}. Open ${lead.name} to add them there.` });
    const typed: Partial<Contact> = {};
    for (const g of given) for (const k of ['name', 'role', 'email', 'phone', 'linkedin'] as const) if (g[k] && !(c[k] && alike(k, String(c[k]), String(g[k])))) typed[k] = g[k]!;
    if (typed.email && !workEmail(typed.email)) return finish({ note: 'That does not look like a work email. I keep only work addresses here.' });
    if (typed.linkedin && !linkedinProfile(typed.linkedin)) delete typed.linkedin;
    const keys = Object.keys(typed) as ('name' | 'role' | 'email' | 'phone' | 'linkedin')[];
    if (!keys.length) return finish({ note: given.length ? 'That is already on the record.' : `I could not tell which detail that is. Try one at a time, such as “${first(c).toLowerCase()}@example.org” or “role: board chair”.` });
    // A value that would replace one on file is read back first.
    if (!keys.some(k => c[k]) && reading.kind === 'changes') return save(typed, `Saved ${list(keys.map(k => LABEL[k]))} for ${called(c)}`);
    return finish({ confirm: { text: keys.length === 1 ? 'Is this right?' : 'I read these details. Keep the ones that are right.',
      items: keys.map(k => ({ label: LABEL[k], value: String(typed[k]), change: { contact: { name: '', email: '', phone: '', [k]: typed[k] } as Contact }, ...(c[k] && { was: String(c[k]) }) })) } });
  }
  if (deps.elsewhere && input.log) also = await deps.elsewhere(find()!.contact).catch(() => []);
  const open = input.log ? (() => { let held: UpdateReply['confirm']; for (const e of turns.filter(t => t.mine).flatMap(t => t.entries)) { if (e.confirm) held = e.confirm as typeof held; else if (e.who !== 'agent') held = undefined; } return held; })() : undefined;
  return finish(open ? { confirm: open } : {});
}

function replay(turns: DiscussionTurn[], lead: LeadRow): Said[] {
  return turns.flatMap(t => t.entries.map((e): Said => {
    const undo = e.undo as Undo | undefined, same = undo && JSON.stringify(undo.after?.contacts) === JSON.stringify(roster(lead));
    return { who: e.who, words: e.words, by: t.by, mine: t.mine, at: t.at, ...(e.sources?.length && { research: { sources: e.sources } }), ...(same && { undo }) };
  })).slice(-60);
}

/**
 * Public pages about one person. Searches carry the person's name and the organization's, and nothing else. A page counts
 * only when it names both, so someone else of the same name is left out. Code keeps what the page says in so many words.
 */
export async function lookUp(lead: LeadRow, person: Contact, question: string | undefined, dig: Dig, find: (query: string) => Promise<{ status: string; hits: { title: string; url: string; snippet: string }[] }>, now = Date.now()): Promise<Looked | null> {
  const org = commonName(lead.name), quoted = (s: string) => '"' + s.replace(/["\\]/g, ' ') + '"', who = quoted(person.name) + ' ' + quoted(org);
  const results = await Promise.all([who, who + ' LinkedIn', who + ' board of directors', who + ' email contact'].map(q => find(q).catch(() => null)));
  if (results.every(r => !r || r.status === 'unavailable')) return null;
  const named = (s: string) => { const t = ' ' + plain(s) + ' ', w = plain(person.name).split(' '); return t.includes(' ' + plain(person.name) + ' ') || w.length > 1 && t.includes(' ' + w[0] + ' ') && t.includes(' ' + w.at(-1)! + ' '); };
  const hits = results.flatMap(r => r?.hits ?? []).filter((h, i, all) => named(h.title + ' ' + h.snippet) && all.findIndex(x => x.url === h.url) === i).slice(0, 8).map(h => ({ label: h.title, excerpt: h.snippet, url: h.url }));
  const value = (f: string) => reusableResearch(lead)[0]?.profile?.find(p => p.field === f)?.value as string | undefined;
  const brief = await dig({ name: lead.name, city: lead.city || value('city') || '', state: lead.state || value('state') || '', purpose: 'Governance', known: [], missing: [], hits, website: managed(lead) ? null : lead.website || value('website') || null,
    leaders: [{ name: person.name, role: '' }], question: question ? `About ${person.name}: ${question} Professional and civic roles only.`
      : `Who is ${person.name}? Give their role here, other boards and organizations they serve, their professional background, and causes or giving they have spoken about publicly. Professional and civic roles only. Nothing about family, home, age or health.` }, now + 70_000);
  if (!brief) return null;
  const at = (id: string) => brief.evidence.find(e => e.id === id), cite = (id: string): Cited => { const e = at(id)!; return { label: e.title.slice(0, 160), url: e.url, observedAt: e.observedAt }; };
  const usable = (id: string) => { const e = at(id); return !!e && /^https:\/\//.test(e.url) && e.url.length <= 800; };
  const facts = (brief.answer ?? []).flatMap((a): Fact[] => {
    const id = a.evidence.find(x => usable(x) && named(at(x)!.title + ' ' + at(x)!.text));
    return id && !PRIVATE.test(a.text) ? [{ text: a.text.slice(0, 400), ...cite(id) }] : [];
  });
  const offers: Offer[] = [], site = lead.website ? new URL(lead.website).hostname.replace(/^www\./, '') : '';
  const add = (contact: Contact, id: string, quote: string) => {
    const source = cite(id), own = !!site && new URL(source.url).hostname.replace(/^www\./, '') === site;
    offers.push({ id: 'look-' + hash(JSON.stringify(contact) + source.url), change: { contact }, label: contact.name, value: [contact.name, contact.role, contact.email, contact.phone, contact.linkedin].filter(Boolean).join(' · '), source,
      sure: own, basis: own ? 'On their own website' : 'On a public page', ...(quote && { quote: quote.slice(0, 300) }) });
  };
  const same = (name: string) => samePerson({ name }, { name: person.name });
  for (const p of brief.people) if (same(p.name) && usable(p.evidence)) add({ name: person.name, role: p.role, email: '', phone: '', ...onBoard(p.role, cite(p.evidence)) }, p.evidence, p.quote);
  for (const c of brief.contacts ?? []) if (c.name && same(c.name) && usable(c.evidence)) add({ name: person.name, email: c.email ?? '', phone: c.phone ?? '', ...(c.linkedin && { linkedin: c.linkedin }) }, c.evidence, c.quote);
  return { facts, offers, pages: brief.trace.pages };
}
