// Which organization this is: what is gathered, what may count as agreement, and the order a vetter is led through.
import { describe, expect, it, vi } from 'vitest';
import { asked, crowded, FOUNDATION, GROUP, grouped, registers, visit } from './match-registers';
import { leadFields } from './store';
import type { DiscussionTurn } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';
import type { LeadRow, Offer } from '../../src/assistant/update-agenda.js';
import { compare, findMatches, readNumber, want, type Matched } from '../../src/assistant/update-match.js';
import { parseUpdate, runUpdate, type UpdateDeps, type UpdateRequest } from '../../src/assistant/update-organization.js';

const lead = (more: Partial<LeadRow> = {}): LeadRow => ({ id: 'SX-1/1', name: 'Lantern Route Alliance', updatedAt: '2026-12-16T00:00:00.000Z', status: 'Listed', city: '', state: '', topics: [], website: '', mission: '', ein: '', registration: null, source: 'Test', notes: 'Private note', contacts: [], sites: [], evidence: [], research: [], ...more });
const look = (row: LeadRow, states: string[] = []) => findMatches(want(row, { states }), { read: registers });
const web = (change: Offer['change'], basis = 'Read on news.example.com', url = 'https://news.example.com/a'): Offer => ({ id: 'w', change, label: '', value: '', source: { label: 'News', url }, sure: false, basis });

describe('gathering', () => {
  it('ties the state entry to the tax entry by what both say, though their cities differ', async () => {
    const found = await look(lead({ state: 'CO' })), ours = found.matches.find(m => m.ein === '12-3456789')!;
    expect(ours).toMatchObject({ registration: 'RA000599:20141234567', status: 'Good Standing', link: { sure: true, how: expect.stringMatching(/Pueblo, formed in 2014, Imogen Hart/) } });
    expect(ours.places.map(p => p.place)).toEqual(['Denver, CO', 'Pueblo, CO']);
    expect(found.matches.find(m => m.ein === '98-7654321')!.registration).toBeUndefined();
    expect(JSON.stringify(found)).not.toMatch(/Route 66/);
  });
  it('sends registers nothing but the name, the state and a number', async () => {
    asked.length = 0;
    await look(lead({ state: 'CO', contacts: [{ name: 'Rowan Ellery', email: 'rowan@example.org', phone: '' }] }));
    expect(JSON.stringify(asked)).not.toMatch(/Rowan|@|Private/);
    expect(new Set(asked.flatMap(Object.keys))).toEqual(new Set(['source', 'name', 'state', 'ein']));
  });
  it('names a state whose register only a person can search, and keeps going without the model', async () => {
    const found = await findMatches(want(lead({ state: 'GA', mission: 'We train bus drivers to spot trafficking.' }), { states: [] }), { read: registers, model: { name: 'm', read: async () => { throw Error('down'); } } });
    expect(found.byHand).toEqual([expect.objectContaining({ state: 'GA', url: 'https://ecorp.example.org/search' })]);
    expect(found.matches.length).toBe(2);
  });
});

it('asks the model only whether the work is alike, and takes nothing it was not asked', async () => {
  const read = vi.fn(async ({ input }: { input: unknown }) => ({ value: { answers: [{ id: (input as any).entries[0].id, same: 'yes', why: 'Both train drivers about trafficking' }, { id: 'invented', same: 'yes', why: 'x' }] }, tokensIn: 1, tokensOut: 1 }));
  const row = lead({ state: 'CO', mission: 'We train bus drivers to spot trafficking.', contacts: [{ name: 'Rowan Ellery', email: 'rowan@example.org', phone: '' }] });
  const found = await findMatches(want(row, { states: [] }), { read: registers, model: { name: 'm', read } });
  expect(found.matches[0]!.work).toEqual({ agrees: 'yes', why: 'Both train drivers about trafficking' });
  expect(found.matches.filter(m => m.work)).toHaveLength(1);
  expect(JSON.stringify(read.mock.calls)).not.toMatch(/Rowan|rowan@|Private note/);
});

describe('comparing', () => {
  it('calls a match strong only when things known about this organization agree', async () => {
    const found = await look(lead());
    const best = (row: LeadRow, offers: Offer[] = []) => compare(row, offers, found)[0]!;
    expect(compare(lead(), [], found).map(m => m.fit)).toEqual(['possible', 'possible']);
    expect(best(lead({ city: 'Denver', state: 'CO' }))).toMatchObject({ ein: '12-3456789', fit: 'likely' });
    expect(best(lead({ contacts: [{ name: 'Rowan Ellery', email: '', phone: '' }] }))).toMatchObject({ ein: '12-3456789', fit: 'strong' });
    expect(best(lead({ website: 'https://lanternroute.example.org/' }))).toMatchObject({ ein: '12-3456789', fit: 'strong' });
  });
  it('shows what a web page says and never counts it, since the page may be about a namesake', async () => {
    const found = await look(lead()), m = compare(lead(), [web({ contact: { name: 'Pat Quill', email: '', phone: '' } })], found).find(m => m.ein === '98-7654321')!;
    expect(m.signals.find(s => s.key === 'people')).toMatchObject({ agrees: 'yes', note: expect.stringMatching(/may be about another organization/) });
    expect(m).toMatchObject({ fit: 'possible', agree: 1 });
    // A register's own words are not evidence for that register.
    const circular = compare(lead(), [web({ field: 'city', value: 'Tampa' }, 'Public record')], found);
    expect(circular.every(x => x.signals.find(s => s.key === 'place')!.agrees === 'unknown')).toBe(true);
  });
  it('holds different work against a candidate', async () => {
    const row = lead({ mission: 'We train bus drivers to spot trafficking.', state: 'FL', city: 'Tampa' }), found = await look(row);
    found.matches.find(m => m.ein === '98-7654321')!.work = { agrees: 'no', why: 'Lighthouses, not trafficking' };
    expect(compare(row, [], found).find(m => m.ein === '98-7654321')!.fit).toBe('possible');
  });
  it.each([['Texas', 'CO', { state: 'TX' }], ['look in GA', '', { state: 'GA' }], ['123456789', '', { ein: '12-3456789' }], ['EIN is 12-3456789', '', { ein: '12-3456789' }], ['Colorado 20141234567', '', { state: 'CO', number: '20141234567' }],
    ['20141234567', 'CO', { state: 'CO', number: '20141234567' }], ['20141234567', '', undefined], ['Waco, TX', '', undefined], ['Maria Lopez', 'CO', undefined]] as const)('reads %s', (words, home, read) => expect(readNumber(words, home)).toEqual(read));
});

function session(row: LeadRow, more: Partial<UpdateDeps> = {}) {
  let held = row, clock = Date.now();
  const turns: DiscussionTurn[] = [], writes: Record<string, unknown>[] = [];
  const deps: UpdateDeps = { read: async () => structuredClone(held), record: async args => { writes.push(args); held = { ...held, ...leadFields({ ...held, ...args }, held as never), updatedAt: new Date(clock += 1000).toISOString() } as LeadRow; return { savedLead: structuredClone(held) }; },
    mark: async () => {}, research: async () => {}, ask: async () => ({ text: 'x' }), claim: async () => async () => {}, model: null, now: Date.now, match: (w, key) => findMatches(w, { read: registers }, key),
    discussion: { read: async () => structuredClone(turns), keep: async entries => { turns.push({ at: new Date(clock += 1000).toISOString(), by: 'v', mine: true, entries: JSON.parse(JSON.stringify(entries)) }); } }, ...more };
  return { send: (step: Partial<UpdateRequest>) => runUpdate({ lead: row.id, do: 'open', ...step }, deps), row: () => held, writes, turns };
}
const front = (r: Awaited<ReturnType<typeof runUpdate>>) => r.cards.find(c => !c.parked && c.step !== 'all')!;

describe('one step at a time', () => {
  it('starts with which organization this is, and holds the rest back until it is settled', async () => {
    const { send, row, writes } = session(lead({ state: 'CO', city: 'Denver' }));
    const open = await send({});
    expect(open.ahead[0]).toMatchObject({ purpose: 'Match' });
    expect(front(open)).toMatchObject({ id: 'match', waiting: 'Match' });
    expect(open.steps.map(s => [s.key, s.state])).toEqual([['identity', 'now'], ['contact', 'locked'], ['place', 'locked'], ['web', 'locked'], ['work', 'locked']]);
    const card = front(await send({ do: 'match' }));
    expect(card.matches![0]).toMatchObject({ ein: '12-3456789', fit: 'likely' });
    expect(card.next!.map(n => n.label)).toEqual(['Find their website', 'Find who runs it', 'Look in another state', 'Type the number']);
    const saved = await send({ do: 'accept', items: card.matches![0]!.items, skip: ['match:details'] });
    expect(saved.saved!.words).toBe('Saved state ID Colorado 20141234567 and tax ID 12-3456789');
    expect(writes).toHaveLength(1);
    expect(row()).toMatchObject({ ein: '12-3456789', registration: { authority: 'RA000599', number: '20141234567' }, notes: 'Private note' });
    expect(row().evidence).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'ein', url: expect.stringContaining('propublica') }), expect.objectContaining({ field: 'registration', source: 'Colorado business register' })]));
    expect(saved.steps[0]!.state).toBe('done');
    expect(front(saved).step).toBe('contact');
    expect(saved.ahead.some(a => a.purpose === 'Match')).toBe(false);
  });
  it('uses a person typed in the first step to settle it, and stays there', async () => {
    const { send } = session(lead());
    await send({ do: 'match' });
    expect((await send({ do: 'answer', card: 'match', text: 'yes' })).note).toMatch(/Which one/);
    await send({ do: 'accept', typed: [{ contact: { name: 'Rowan Ellery', email: '', phone: '' } }] });
    const card = front(await send({}));
    expect(card).toMatchObject({ id: 'match', matches: [{ fit: 'strong', ein: '12-3456789' }, {}] });
    expect(card.text).toMatch(/name and people agree/);
    expect(await send({ do: 'answer', card: 'match', text: 'yes' })).toMatchObject({ yes: true });
  });
  it('checks a typed number before it is saved, and offers one nobody lists as the vetter’s own', async () => {
    const { send, row } = session(lead());
    await send({ do: 'match' });
    expect((await send({ do: 'answer', card: 'match', text: '12-3456789' })).look).toEqual({ purpose: 'Match', ein: '12-3456789', label: 'Checking EIN 12-3456789' });
    expect(front(await send({ do: 'match', ein: '12-3456789' })).matches![0]).toMatchObject({ ein: '12-3456789', fit: 'strong' });
    expect((await send({ do: 'match', ein: '55-5555555' })).confirm).toMatchObject({ text: 'No source I can read lists that number. Save it anyway?', items: [{ value: '55-5555555' }] });
    expect((await send({ do: 'match', state: 'GA', number: 'K1234567' })).confirm).toMatchObject({ text: expect.stringMatching(/cannot check that register/), items: [{ value: 'Georgia K1234567' }] });
    expect(row().ein).toBe('');
    expect(() => parseUpdate({ lead: 'SX-1/1', do: 'match', state: 'ZZ' })).toThrow(/Give a state/);
  });
  it('lets the vetter go on without a number, keeps the question, and never repeats what was turned down', async () => {
    const { send } = session(lead());
    const card = front(await send({ do: 'match' }));
    const none = await send({ skip: card.items.map(i => i.id) });
    expect(front(none)).toMatchObject({ id: 'match', text: expect.stringMatching(/you turned down what I found/) });
    const on = await send({ skip: ['match'] });
    expect(on.steps[0]!.state).toBe('parked');
    expect(front(on).step).toBe('contact');
    expect(on.cards.find(c => c.id === 'match')).toMatchObject({ parked: true });
    expect(on.left.missing).toContain('EIN or state registration');
  });
  it('asks only for the number that is missing, and says when a number belongs to someone else', async () => {
    const half = session(lead({ ein: '12-3456789', state: 'CO' }));
    expect(front(await half.send({ do: 'match' }))).toMatchObject({ text: 'The record has their tax ID. The state register has them too, as Colorado 20141234567. Add it?', items: expect.arrayContaining([expect.objectContaining({ field: 'registration' })]) });
    const wrong = session(lead({ name: 'Cedar Crossing', ein: '98-7654321' }));
    expect(front(await wrong.send({ do: 'match' })).text).toMatch(/EIN 98-7654321, which belongs to Lantern Route Alliance/);
  });
  it('keeps the match in the discussion, so a second visit looks nothing up', async () => {
    const match = vi.fn((w: Parameters<typeof findMatches>[0], key: string): Promise<Matched> => findMatches(w, { read: registers }, key)), { send } = session(lead({ state: 'CO' }), { match });
    await send({ do: 'match' });
    const back = await send({ log: true });
    expect(back.ahead.some(a => a.purpose === 'Match')).toBe(false);
    expect(front(back).matches).toHaveLength(2);
    expect(match).toHaveBeenCalledTimes(1);
  });
  it('compares with a website the vetter names in the first step, and holds its other details for their own steps', async () => {
    const own = (change: Offer['change'], label: string, value: string): Offer => ({ id: 'own-' + label, change, label, value, own: true, sure: true, basis: 'On their own website', source: { label: 'Home', url: 'https://lanternroute.example.org/' } });
    const site = async () => ({ host: 'lanternroute.example.org', pages: [{ label: 'Home', url: 'https://lanternroute.example.org/' }], hotlines: [], tampered: false, unnamed: false, address: '',
      offers: [own({ field: 'city', value: 'Pueblo' }, 'City', 'Pueblo'), own({ field: 'state', value: 'CO' }, 'State', 'CO'), own({ contact: { name: 'Imogen Hart', role: 'Executive Director', email: 'imogen@lanternroute.example.org', phone: '' } }, 'Imogen Hart', 'Imogen Hart')] }) as never;
    const { send, row } = session(lead(), { site });
    await send({ do: 'match' });
    expect((await send({ do: 'answer', card: 'match', text: 'lanternroute.example.org' })).look).toMatchObject({ purpose: 'Website' });
    const read = await send({ do: 'read', site: 'https://lanternroute.example.org/' });
    expect(read.saved!.labels).toEqual(['website']);
    expect(row()).toMatchObject({ website: 'https://lanternroute.example.org/', city: null, ein: '' });
    expect(front(read)).toMatchObject({ id: 'match', matches: [{ ein: '12-3456789', fit: 'strong' }] });
    expect(read.steps.slice(1).every(s => s.state === 'locked')).toBe(true);
    const on = await send({ do: 'accept', items: front(read).matches![0]!.items, skip: ['match:details'] });
    expect(front(on)).toMatchObject({ id: 'contact', step: 'contact' });
    expect(on.cards.find(c => c.step === 'place')!.items.map(i => i.value)).toEqual(['Pueblo', 'CO']);
    // Everything together stays one press away.
    expect(on.cards.find(c => c.step === 'all')!.items.length).toBe(3);
  });
  it('raises an ended organization inside the first step', async () => {
    const url = 'https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=20141234567', at = new Date().toISOString();
    const { send } = session(lead({ ein: '12-3456789', registration: { authority: 'RA000599', number: '20141234567' }, registerWatch: { ref: 'RA000599:20141234567', outcome: 'ok', url, label: 'Colorado business register', status: 'Voluntarily Dissolved', readAt: at, triedAt: at } as never }));
    const open = await send({});
    expect(front(open)).toMatchObject({ kind: 'alert', step: 'identity', mark: 'Dissolved' });
    expect(open.steps[1]!.state).toBe('locked');
  });
  // The vetter's own case: the right numbers were on file, an old search could not tell a foundation of a similar name apart, and the panel asked again.
  const settled = (more: Partial<LeadRow> = {}) => lead({ ein: '12-3456789', registration: { authority: 'RA000599', number: '20141234567' }, city: 'Denver', state: 'CO', website: 'https://lanternroute.example.org/', contacts: [{ name: 'Rowan Ellery', email: '', phone: '' }],
    research: [{ id: 'r1', at: new Date().toISOString(), by: 'v', purpose: 'Everything', resolved: false, summary: '', identifiers: {}, related: [], questions: [], coverage: [], findings: [], people: [], channels: [], sources: [{ id: 's', label: 'IRS list', url: 'https://registers.example.org/irs', observedAt: new Date().toISOString(), outcome: 'ambiguous_match', detail: 'It names Lantern Route Alliance Owner Operators Foundation.' }] } as never], ...more });
  const near = (w: Parameters<typeof findMatches>[0], key: string) => findMatches(w, { read: crowded }, key);
  it('does not ask again about numbers the registers confirm, and offers what differs as ticks', async () => {
    const { send, row } = session(settled(), { match: near }), card = front(await send({ do: 'match' }));
    expect(card).toMatchObject({ id: 'match:details', text: expect.stringMatching(/These are the right numbers/) });
    expect(card.matches).toHaveLength(1);
    expect(card.matches![0]).toMatchObject({ ein: '12-3456789', items: [], accept: { place: [{ label: 'Change to Pueblo, CO', on: false }], work: [{ on: true }], people: [{ label: 'Add Imogen Hart from the 2024 return' }] } });
    const done = await send({ do: 'accept', items: card.matches![0]!.accept!.place![0]!.ids, skip: ['match:details'] });
    expect(row()).toMatchObject({ city: 'Pueblo', state: 'CO', ein: '12-3456789', mission: '' });
    expect(done.steps[0]!.state).toBe('done');
    expect(front(done).step).not.toBe('identity');
  });
  it('goes straight on when nothing differs or the vetter keeps what is there', async () => {
    const { send, row } = session(settled(), { match: near });
    await send({ do: 'match' });
    const on = await send({ skip: ['match:details'] });
    expect(on.steps[0]!.state).toBe('done');
    expect(front(on).step).not.toBe('identity');
    expect(row().city).toBe('Denver');
  });
  it('says a different tax ID is a separate organization, and takes nothing else from it', async () => {
    const row = settled({ registration: null, name: 'Lantern Route Alliance Owner Operators Foundation' }), found = await near(want(row, { states: [] }), 'k');
    const other = compare(row, [], found).find(m => m.ein === FOUNDATION)!;
    expect(other).toMatchObject({ fit: 'possible' });
    expect(other.signals.find(s => s.key === 'number')).toMatchObject({ agrees: 'no', note: expect.stringMatching(/separate legal organization/) });
    // With the tax ID settled it is not offered at all. Shown beside a number that is someone else's, it offers nothing but its own number.
    expect(front(await session(row, { match: near }).send({ do: 'match' })).matches!.map(m => m.ein)).toEqual(['12-3456789']);
    const wrong = front(await session(settled({ registration: null, ein: '98-7654321', name: 'Lantern Route' }), { match: near }).send({ do: 'match' }));
    expect(wrong.matches!.filter(m => m.ein !== '98-7654321').every(m => !m.accept)).toBe(true);
  });
  it('lists the same organization in a second state under its one tax ID', async () => {
    const row = settled(), found = await near(want(row, { states: ['TX'] }), 'k'), ours = found.matches.find(m => m.ein === '12-3456789')!;
    expect([ours.registration, ...(ours.also ?? []).map(a => a.registration)].sort()).toEqual(['RA000599:20141234567', 'RA000637:0801234567']);
    expect(found.matches.some(m => !m.ein && m.registration === 'RA000637:0801234567')).toBe(false);
  });
  // Real case: one name, one city, three tax IDs, all in one IRS group.
  const family = (w: Parameters<typeof findMatches>[0], key: string) => findMatches(w, { read: grouped }, key);
  it('leads with the main organization when one name has several tax IDs in one IRS group', async () => {
    const { send } = session(lead({ city: 'Denver', state: 'CO', website: 'https://lanternroute.example.org/' }), { match: family }), card = front(await send({ do: 'match' })), [main, ...rest] = card.matches!;
    expect(main).toMatchObject({ ein: GROUP.main, fit: 'strong', group: { number: '7080', role: 'parent' } });
    expect(rest.filter(m => m.under === main!.id).map(m => [m.ein, m.group!.role, m.group!.alias]).sort()).toEqual([[GROUP.member, 'member', 'Harbor Light School'], [GROUP.joint, 'return', undefined]]);
    expect(card.hint).toMatch(/main organization of an IRS group/);
  });
  it('leads with a member when the record is about the member', async () => {
    const row = lead({ name: 'Harbor Light School', city: 'Denver', state: 'CO' }), found = await family({ ...want(row, { states: [] }), names: ['Lantern Route Alliance'] }, 'k');
    expect(compare(row, [], found)[0]).toMatchObject({ ein: GROUP.member, group: { role: 'member' } });
    expect(compare(row, [], found).find(m => m.ein === GROUP.main)!.under).toBeTruthy();
  });
  it('offers the main organization’s number in place of one that only files the joint return', async () => {
    const { send, row } = session(lead({ ein: GROUP.joint, city: 'Denver', state: 'CO' }), { match: family }), card = front(await send({ do: 'match' }));
    expect(card).toMatchObject({ id: 'match', text: expect.stringMatching(/only files the joint tax return.*12-3456789\. Use that instead/) });
    await send({ do: 'accept', items: card.matches![0]!.items });
    expect(row().ein).toBe(GROUP.main);
  });
  it('opens both websites before it compares them, and asks for no change when one forwards to the other', async () => {
    const { send, row, turns } = session(settled({ website: 'https://lantern.example.org/' }), { match: near, visit }), card = front(await send({ do: 'match' })), m = card.matches![0]!;
    expect(m.signals.find(s => s.key === 'website')).toMatchObject({ agrees: 'yes', theirs: 'lanternroute.example.org', note: expect.stringMatching(/forwards to lantern.example.org.*keep lantern.example.org/) });
    expect(m.accept!.website).toBeUndefined();
    expect(turns.flatMap(t => t.entries).find(e => e.sites)!.sites).toHaveLength(2);
    expect((await send({})).ahead.some(a => a.purpose === 'Match')).toBe(false);
    expect(row().website).toBe('https://lantern.example.org/');
  });
  it('opens what was never opened without searching the registers again', async () => {
    const match = vi.fn(near), base = session(settled({ website: '' }), { match });
    await base.send({ do: 'match' });
    const again = session(settled({ website: '' }), { match, visit, discussion: { read: async () => base.turns, keep: async entries => { base.turns.push({ at: new Date().toISOString(), by: 'v', mine: true, entries }); } } });
    expect((await again.send({})).ahead.some(a => a.purpose === 'Match')).toBe(true);
    const card = front(await again.send({ do: 'match' }));
    expect(match).toHaveBeenCalledTimes(1);
    expect(card.matches![0]!.accept!.website![0]).toMatchObject({ label: 'Use lantern.example.org', on: true });
    await again.send({ do: 'accept', items: card.matches![0]!.accept!.website![0]!.ids });
    expect(again.row().website).toBe('https://lantern.example.org/');
  });
});
