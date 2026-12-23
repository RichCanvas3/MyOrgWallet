import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { expect, it, onTestFinished, vi } from 'vitest';
import type { Dossier } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { boardRole, personKey } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import type { Principal } from './store';
import { execute, type Env as VaultEnv } from './store';
import { keepDiscussion, readDiscussion } from './store';
import { agenda, type Contact, type LeadRow } from '../../src/assistant/update-agenda.js';
import { parseUpdate, runUpdate, type UpdateDeps, type UpdateRequest } from '../../src/assistant/update-organization.js';
import { lookUp, runPerson, type Looked, type PersonDeps } from '../../src/assistant/update-person.js';
import type { Brief } from '../../src/assistant/organization-brief.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const vetter: Principal = { actor: '0x' + '1'.repeat(40), grant: 'member', home: { role: 'vetter', label: 'Robin Morgan' } };
const at = new Date().toISOString(), org = 'Lantern Route Alliance';
const filing = { id: 'filing', label: 'State filing', url: 'https://example.org/filing', observedAt: at, outcome: 'ok' as const };
const directors = ['Rowan Ellery', 'Priya Stone', 'Marcus Vale', 'Dana Whitlock', 'Imani Frost'];
const dossier: Dossier = { purpose: 'Everything', resolved: true, summary: 'Checked.', identifiers: { ein: '84-1234567' }, channels: [], questions: [], coverage: [], related: [],
  findings: [{ label: 'Federal EIN', value: '84-1234567', refs: ['filing'] }], sources: [filing],
  people: [...directors.map(name => ({ name, role: 'Director', organization: org, refs: ['filing'], date: '2026-08-26' })), { name: 'Toby Example', role: 'Executive Director', organization: org, refs: ['filing'] },
    { name: 'Al Agent', role: 'Registered agent', organization: org, refs: ['filing'] }] };

async function setup(contacts: Partial<Contact>[] = [], look: PersonDeps['look'] = async () => ({ facts: [], offers: [], pages: 2 })) {
  const db = new DatabaseSync(':memory:');
  onTestFinished(() => db.close());
  db.exec(readFileSync(new URL('../../../sos-lookup-mcp/schema-lists.sql', import.meta.url), 'utf8'));
  const prepare = (query: string, args: unknown[] = []) => ({ bind: (...values: unknown[]) => prepare(query, values),
    all: async () => ({ results: db.prepare(query).all(...args as string[]) }), first: async () => db.prepare(query).get(...args as string[]) ?? null, run: async () => db.prepare(query).run(...args as string[]) });
  const env = { DB: { prepare, batch: (all: { run(): Promise<unknown> }[]) => Promise.all(all.map(s => s.run())) } } as unknown as VaultEnv;
  let next = 0;
  const call = (name: string, args: Record<string, unknown>, id = 'person-' + ++next, artifact?: unknown) => execute(env, 'saltexchange.' + name, args, vetter, id, undefined, undefined, artifact) as Promise<any>;
  const { id } = await call('candidates.record', { name: org, city: 'Denver', state: 'CO', candidate: '', website: 'https://lantern.example.org/', registration: null, topics: [], source: 'Manual entry', notes: 'Private note', contact: contacts[0] ?? null, contacts });
  const research = async () => { const args = { candidate: id, purpose: 'Everything', refresh: true }, turn = 'person-' + ++next, { seed } = await call('candidates.research', args, turn); await call('candidates.research', args, turn, { id, version: seed.version, dossier }); };
  const page = (more: Record<string, unknown> = {}) => call('candidates.page', { stage: '', q: '', place: '', topic: '', standing: '', sort: 'name', descending: false, page: 0, size: 50, only: '', ...more });
  const row = async () => (await page({ only: id })).rows[0] as LeadRow;
  const looked = vi.fn(look);
  const shared = { read: async () => row(), record: (args: Record<string, unknown>) => call('candidates.record', args), mark: (args: Record<string, unknown>) => call('candidates.mark', args), claim: async () => async () => {}, model: null, now: Date.now };
  const talk = (person?: string) => ({ read: () => readDiscussion(env.DB, vetter, id, person), keep: (entries: Parameters<typeof keepDiscussion>[4]) => keepDiscussion(env.DB, vetter, id, 'said-' + ++next, JSON.parse(JSON.stringify(entries)), person) });
  const send = (name: string, step: Partial<UpdateRequest> = {}) => { const person = personKey({ name }); return runPerson({ lead: id, do: 'open', person, ...step }, { ...shared, look: looked, discussion: talk(person) }); };
  const organization = (step: Partial<UpdateRequest> = {}) => runUpdate({ lead: id, do: 'open', ...step }, { ...shared, research, ask: async () => ({ text: '' }), discussion: talk() } as unknown as UpdateDeps);
  return { id, env, call, send, organization, research, page, row, looked };
}

it('tells a board seat from a staff title', () => {
  for (const role of ['Director', 'Trustee', 'Board Chair', 'Board member', 'Vice Chair', 'Treasurer, Director', 'Secretary', 'Chairperson']) expect(boardRole(role), role).toBe(true);
  for (const role of ['Executive Director', 'Director of Education', 'Program Director', 'Registered agent', 'Board Certified Counselor', 'Board liaison', 'Former board member', 'Secretary to the Board', 'CEO', '', undefined]) expect(boardRole(role), String(role)).toBe(false);
});

it('saves everyone listed on the board with one yes, as board members, and undoes it whole', async () => {
  const { organization, research, row, page } = await setup([{ name: 'Maria Lopez', email: 'maria@lantern.example.org', phone: '' }]);
  await research();
  const card = (await organization()).cards.find(c => c.id === 'board')!;
  expect(card.text).toBe('5 people are listed on the board. Save them all as board members?');
  expect(card.items.map(i => i.label).sort()).toEqual([...directors].sort());
  const done = await organization({ do: 'accept', items: card.items.map(i => i.id) });
  expect(done.cards.some(c => c.id === 'board')).toBe(false);
  const saved = (await row()).contacts!;
  // The contact already there stays first, and nobody is given a way to be reached that no source published.
  expect(saved[0]!.name).toBe('Maria Lopez');
  expect(saved).toHaveLength(6);
  expect(saved.find(c => c.name === 'Priya Stone')).toEqual({ name: 'Priya Stone', email: '', phone: '', role: 'Director', board: { reported: '2026-08-26', source: 'State filing', url: filing.url } });
  // Each one is a person in the list once, opens by key, and can be listed by board.
  const all = await page({ people: true });
  expect(all.rows.filter((r: any) => r.contact.name === 'Priya Stone')).toEqual([expect.objectContaining({ board: true, key: personKey({ name: 'Priya Stone' }) })]);
  const undone = await organization({ do: 'undo', undo: done.saved!.undo });
  expect(undone.note).toBe('Undone.');
  expect((await row()).contacts).toEqual([{ name: 'Maria Lopez', email: 'maria@lantern.example.org', phone: '' }]);
});

const named = (people: object[], channels: object[] = []) => ({ ...dossier, at, people, channels }) as never;
const inSteps = (row: LeadRow, research: never, passed: string[] = []) => agenda({ ...row, ein: '84-1234567', research: [{ ...(research as object), purpose: 'Governance' } as never, research] }, { now: Date.now(), match: null, passed }).cards.filter(c => c.step === 'contact');

it('offers everyone it found as one list with one save, before and after research ends, and never warns of a missing email', async () => {
  const { row } = await setup(), lead = await row();
  const people = [{ name: 'Toby Example', role: 'Executive Director', organization: org, refs: ['filing'] }, ...directors.slice(0, 3).map(name => ({ name, role: 'Director', organization: org, refs: ['filing'] }))];
  const office = { name: '', organization: org, refs: ['filing'], phone: '303-555-0100' };
  for (const waiting of [true, false]) {
    const cards = inSteps(waiting ? lead : { ...lead }, named(people, [office]));
    expect(cards.map(c => [c.id, c.kind])).toEqual([['board', 'ready']]);
    expect(cards[0]!.items.map(i => i.label).sort()).toEqual(people.map(p => p.name).sort());
    expect(cards[0]!.text).toMatch(/^I found 4 people.*Save them all\?$/);
    expect(JSON.stringify(cards)).not.toMatch(/No published|no published|without an email/);
  }
  // Once they are saved by name alone, nothing asks for an email and the step is done.
  const saved = { ...lead, contacts: people.map(p => ({ name: p.name, role: p.role, email: '', phone: '', ...(p.role === 'Director' && { board: { source: 'State filing' } }) })) } as LeadRow;
  expect(inSteps(saved, named(people, [office]))).toEqual([]);
  expect(agenda({ ...saved, ein: '84-1234567', research: [named(people, [office])] }, { now: Date.now(), match: null }).left.missing).not.toContain('contact');
  // A way to reach one of them found later is offered for that person.
  const later = inSteps(saved, named(people, [{ name: 'Toby Example', organization: org, refs: ['filing'], email: 'toby@lantern.example.org' }]));
  expect(later.map(c => c.text)).toEqual(['I found a way to reach Toby Example. Save it?']);
});

it('saves an office line once, though it has only a number, and asks about no second one', async () => {
  const line = { name: '', email: '', phone: '989-555-0147', role: 'Organization office' };
  const { row } = await setup([line]);
  const lead = await row(), office = { name: '', organization: org, refs: ['filing'], phone: '(989) 555-0147' }, other = { ...office, phone: '989-555-0199' };
  expect(inSteps(lead, named([], [office, other])).flatMap(c => c.items)).toEqual([]);
  expect(inSteps({ ...lead, contacts: [], contact: null }, named([], [office, other])).flatMap(c => c.items)).toHaveLength(1);
});

it('opens someone research named, looks them up ahead, saves them and keeps what was found', async () => {
  const offer = { id: 'look-1', change: { contact: { name: 'Rowan Ellery', role: '', email: 'rowan@lantern.example.org', phone: '', linkedin: 'https://www.linkedin.com/in/rowan-ellery' } }, label: 'Rowan Ellery', value: '', source: { label: 'Our board', url: 'https://lantern.example.org/board', observedAt: at }, sure: true, basis: 'On their own website' };
  const found: Looked = { facts: [{ text: 'Rowan Ellery also chairs the Harbor Fund.', label: 'Our board', url: 'https://lantern.example.org/board', observedAt: at }], offers: [offer], pages: 3 };
  const { send, row, looked } = await setup([], async () => found);
  // Nobody of that name is on the record until a source gives it.
  await expect(send('Rowan Ellery')).rejects.toMatchObject({ status: 404 });
  const s = await setup([], async () => found);
  await s.research();
  const open = await s.send('Rowan Ellery', { log: true });
  expect(open.person).toMatchObject({ saved: false, board: true, published: true, organization: org, sources: [{ url: filing.url }] });
  expect(open.cards[0]).toMatchObject({ id: 'save', text: `Save Rowan Ellery to ${org}’s contacts as a board member?` });
  expect(open.ahead).toEqual([{ purpose: 'Person', label: 'Looking up Rowan Ellery' }]);
  const read = await s.send('Rowan Ellery', { do: 'research' });
  expect(read).toMatchObject({ ran: 'Person', ahead: [], looked: expect.stringContaining('also chairs the Harbor Fund') });
  const saved = await s.send('Rowan Ellery', { do: 'accept', items: ['save'] });
  expect(saved.saved?.words).toBe('Saved Rowan Ellery as a board member');
  expect((await s.row()).contacts![0]).toMatchObject({ name: 'Rowan Ellery', role: 'Director', email: 'rowan@lantern.example.org', board: { reported: '2026-08-26' } });
  // The next visit picks up where this one left off and does not look again.
  const back = await s.send('Rowan Ellery', { log: true });
  expect(back).toMatchObject({ ahead: [], person: { facts: [{ text: found.facts[0]!.text }] }, cards: [{ id: 'done', text: 'That is everything I have on Rowan.' }] });
  expect(back.log!.map(l => l.who)).toEqual(['agent', 'saved']);
  expect(s.looked).toHaveBeenCalledTimes(1);
  expect(looked).not.toHaveBeenCalled(); expect((await row()).contacts).toEqual([]);
});

it('does not search for a name a vetter typed until they ask', async () => {
  const { send, looked } = await setup([{ name: 'Quinn Harper', email: 'quinn@example.org', phone: '', role: 'Advisor' }]);
  const open = await send('Quinn Harper');
  expect(open).toMatchObject({ ahead: [], person: { published: false } });
  expect(open.cards[0]).toMatchObject({ id: 'look', kind: 'look', hint: expect.stringContaining('Their email, phone and your notes stay here.') });
  expect(looked).not.toHaveBeenCalled();
  expect((await send('Quinn Harper', { do: 'answer', card: 'look', text: 'yes' })).look).toEqual({ purpose: 'Person', label: 'Look up Quinn' });
  await send('Quinn Harper', { do: 'research' });
  expect(looked).toHaveBeenCalledTimes(1);
});

it('reads a seat, a role and a channel from plain words, and keeps one person’s discussion apart', async () => {
  const { send, row, id, env } = await setup([{ name: 'Quinn Harper', email: '', phone: '' }, { name: 'Maria Lopez', email: 'maria@lantern.example.org', phone: '' }]);
  const quinn = async () => (await row()).contacts!.find(c => personKey(c) === personKey({ name: 'Quinn Harper' }))!;
  await send('Quinn Harper', { do: 'answer', card: 'ask:role', text: 'Board chair' });
  expect(await quinn()).toMatchObject({ role: 'Board chair', board: {} });
  await send('Quinn Harper', { do: 'answer', text: 'quinn@lantern.example.org' });
  expect((await quinn()).email).toBe('quinn@lantern.example.org');
  // A value that replaces one on file is read back first.
  const change = await send('Quinn Harper', { do: 'answer', text: 'q.harper@lantern.example.org' });
  expect(change.confirm!.items).toEqual([expect.objectContaining({ label: 'Work email', value: 'q.harper@lantern.example.org', was: 'quinn@lantern.example.org' })]);
  await send('Quinn Harper', { do: 'accept', typed: [change.confirm!.items[0]!.change] });
  expect((await quinn()).email).toBe('q.harper@lantern.example.org');
  expect((await send('Quinn Harper', { do: 'answer', text: 'Sam Ortiz, sam@example.org' })).note).toMatch(/someone other than Quinn Harper/);
  await send('Quinn Harper', { do: 'answer', text: 'no longer on the board' });
  expect((await quinn()).board).toBeUndefined();
  // A corrected name keeps this page and its discussion.
  const renamed = await send('Quinn Harper', { do: 'accept', typed: [{ contact: { name: 'Quinn A. Harper', email: '', phone: '' } }] });
  expect(renamed.person).toMatchObject({ key: personKey({ name: 'Quinn Harper' }), contact: { name: 'Quinn A. Harper' } });
  expect(await readDiscussion(env.DB, vetter, id)).toEqual([]);
  expect((await send('Maria Lopez', { log: true })).log).toEqual([]);
  expect((await row()).contacts!.find(c => c.name === 'Maria Lopez')).toEqual({ name: 'Maria Lopez', email: 'maria@lantern.example.org', phone: '' });
});

it('leaves a colleague’s change to the same person alone', async () => {
  const s = await setup([{ name: 'Quinn Harper', email: '', phone: '' }]), lead = await s.row();
  let first = true;
  const stale = runPerson({ lead: s.id, do: 'answer', person: personKey({ name: 'Quinn Harper' }), text: 'quinn@example.org' }, { read: async () => first ? (first = false, lead) : s.row(), mark: async () => {}, look: async () => null, claim: async () => async () => {}, model: null, now: Date.now,
    record: args => s.call('candidates.record', args), discussion: { read: async () => { await s.send('Quinn Harper', { do: 'answer', text: 'role: Treasurer' }); return []; }, keep: async () => {} } });
  expect((await stale).note).toMatch(/Someone else just changed this person/);
  expect((await s.row()).contacts![0]).toMatchObject({ role: 'Treasurer', email: '' });
});

it('searches with the two names only, and keeps a page only when it names the person', async () => {
  const queries: string[] = [], lead = { id: 'SX-1', name: org, updatedAt: at, status: 'Listed', website: 'https://lantern.example.org/', notes: 'Private note' } as LeadRow;
  const evidence = [{ id: 'e1', kind: 'page' as const, title: 'Our board', url: 'https://lantern.example.org/board', observedAt: at, text: 'Rowan Ellery, Board Chair, also leads the Harbor Fund.' }, { id: 'e2', kind: 'page' as const, title: 'News', url: 'https://news.example.org/a', observedAt: at, text: 'Lantern Route Alliance opened an office.' }];
  const brief = { evidence, people: [{ name: 'Rowan Ellery', role: 'Board Chair', current: 'current', evidence: 'e1', quote: 'Rowan Ellery, Board Chair' }, { name: 'Dana Whitlock', role: 'Treasurer', current: 'current', evidence: 'e1', quote: '' }], contacts: [{ name: 'Rowan Ellery', email: 'rowan@lantern.example.org', evidence: 'e1', quote: 'x' }],
    answer: [{ text: 'Rowan Ellery also leads the Harbor Fund.', evidence: ['e1'] }, { text: 'An office was opened.', evidence: ['e2'] }, { text: 'Rowan Ellery is married with two children.', evidence: ['e1'] }], trace: { pages: 2 } } as unknown as Brief;
  const dig = vi.fn(async () => brief);
  const got = (await lookUp(lead, { name: 'Rowan Ellery', email: 'private@example.org', phone: '303-555-0100', funder: { stage: 'Declined' } }, undefined, dig, async q => { queries.push(q); return { status: 'ok', hits: [{ title: 'Rowan Ellery · Lantern Route Alliance', url: 'https://lantern.example.org/board', snippet: '' }, { title: 'Someone else', url: 'https://other.example.org/', snippet: '' }] }; }))!;
  expect(got.facts.map(f => f.text)).toEqual(['Rowan Ellery also leads the Harbor Fund.']);
  expect(got.offers.map(o => (o.change as { contact: Contact }).contact)).toEqual([expect.objectContaining({ role: 'Board Chair', board: expect.objectContaining({ source: 'Our board' }) }), expect.objectContaining({ email: 'rowan@lantern.example.org' })]);
  expect(got.offers.every(o => o.sure)).toBe(true);
  expect((dig.mock.calls as unknown as [{ hits: unknown[] }][])[0]![0].hits).toHaveLength(1);
  expect(JSON.stringify([queries, dig.mock.calls])).not.toMatch(/private@|555-0100|Declined|Private note/);
});

it('refuses a person key it does not know', () => {
  expect(() => parseUpdate({ lead: 'SX-1', do: 'open', person: 'Rowan Ellery' })).toThrow(/Choose a person/);
  expect(parseUpdate({ lead: 'SX-1', do: 'research', person: 'pabc', purpose: 'Person' })).toMatchObject({ person: 'pabc', do: 'research' });
});
