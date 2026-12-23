// The Update organization sequence against the real vault code on a private, in-memory ledger. No model, network or live data.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { execute, type Env as VaultEnv } from './store';
import { keepDiscussion, readDiscussion } from './store';
import type { Principal } from './store';
import type { Dossier, Purpose } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { agenda, collect, type LeadRow } from '../../src/assistant/update-agenda.js';
import { interpret, mask, readAnswer } from '../../src/assistant/update-answer.js';
import { parseUpdate, runUpdate, type UpdateDeps, type UpdateRequest } from '../../src/assistant/update-organization.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const vetter: Principal = { actor: '0x' + '1'.repeat(40), grant: 'member', home: { role: 'vetter', label: 'Test vetter' } };
const corporate = '20241111111';
const observedAt = new Date().toISOString();
const src = (id: string, more = {}) => ({ id, label: 'State filing', url: 'https://example.org/' + id, outcome: 'ok' as const, observedAt, ...more });
const company = src('co-company', { label: 'Colorado business register', url: `https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=${corporate}&$select=entityname` });
const staff = src('staff', { label: 'Staff page', method: 'Official website' });
const report = (more: Partial<Dossier> = {}): Omit<Dossier, 'purpose'> => ({ resolved: true, summary: 'Checked.', identifiers: { ein: '84-1234567', corporate }, people: [], channels: [], questions: [], coverage: [], related: [],
  findings: [{ label: 'Federal EIN', value: '84-1234567', refs: ['filing'] }], sources: [src('filing'), company], ...more });
const full = report({ sources: [src('filing'), company, staff],
  profile: [{ field: 'mission', value: 'Train counselors to support children.', refs: ['filing'] }, { field: 'website', value: 'https://meadow.example.org/', refs: ['filing'] },
    { field: 'topics', value: ['education', 'prevention'], refs: ['filing'] }],
  people: [{ name: 'Jane Smith', role: 'Executive Director', organization: 'Meadow Learning', refs: ['staff'] }, { name: 'Al Agent', role: 'Registered agent', organization: 'Meadow Learning', refs: ['filing'] }],
  channels: [{ name: 'Jane Smith', organization: 'Meadow Learning', email: 'jane@meadow.example.org', refs: ['staff'] }] });

async function setup(research: Partial<Record<Purpose, Omit<Dossier, 'purpose'> | (() => Promise<Omit<Dossier, 'purpose'>>)>> = {}, fields = {}) {
  const db = new DatabaseSync(':memory:');
  onTestFinished(() => db.close());
  db.exec(readFileSync(new URL('../../../sos-lookup-mcp/schema-lists.sql', import.meta.url), 'utf8'));
  const prepare = (query: string, args: unknown[] = []) => ({ bind: (...values: unknown[]) => prepare(query, values),
    all: async () => ({ results: db.prepare(query).all(...args as string[]) }), first: async () => db.prepare(query).get(...args as string[]) ?? null, run: async () => db.prepare(query).run(...args as string[]) });
  const env = { DB: { prepare, batch: (all: { run(): Promise<unknown> }[]) => Promise.all(all.map(s => s.run())) } } as unknown as VaultEnv;
  let next = 0;
  const call = (name: string, args: Record<string, unknown>, id = 'update-' + ++next, artifact?: unknown) =>
    execute(env, 'saltexchange.' + name, args, vetter, id, undefined, undefined, artifact) as Promise<any>;
  const { id } = await call('candidates.record', { name: 'Meadow Learning', city: 'Denver', state: 'CO', candidate: '', website: '', registration: null, topics: [], source: 'Manual entry', notes: 'Private note', contact: null, ...fields });
  let busy = false;
  const calls: string[] = [];
  const deps: UpdateDeps = {
    read: async only => (await call('candidates.page', { stage: '', q: '', place: '', topic: '', standing: '', sort: 'name', descending: false, page: 0, size: 1, only })).rows[0] ?? null,
    record: args => { calls.push('record'); return call('candidates.record', args); },
    mark: args => { calls.push('mark'); return call('candidates.mark', args); },
    research: async (candidate, purpose) => {
      calls.push(purpose);
      const args = { candidate, purpose, refresh: true }, turn = 'update-' + ++next;
      const { seed } = await call('candidates.research', args, turn);
      const found = research[purpose], dossier = typeof found === 'function' ? await found() : found ?? report();
      return call('candidates.research', args, turn, { id: candidate, version: seed.version, dossier: { ...dossier, purpose } });
    },
    ask: vi.fn(async () => ({ text: 'See the filing.' })), discussion: { read: () => readDiscussion(env.DB, vetter, id), keep: entries => keepDiscussion(env.DB, vetter, id, 'said-' + ++next, JSON.parse(JSON.stringify(entries))) },
    claim: async () => { if (busy) return null; busy = true; return async () => { busy = false; }; }, model: null, now: Date.now };
  const send = (step: Partial<UpdateRequest>) => runUpdate({ lead: id, do: 'open', ...step }, deps);
  return { id, env, call, deps, send, calls, row: () => deps.read(id) as Promise<LeadRow> };
}

it('takes a vetter through a record with a full report in one press, with no search and no model', async () => {
  const { send, calls, deps, row } = await setup({ Everything: full });
  expect((await send({})).ahead[0]?.purpose).toBe('Everything');
  await send({ do: 'research' });
  calls.length = 0;
  const open = await send({});
  expect(open.cards.map(c => c.id)).toEqual(['ready']);
  expect(open.ahead).toEqual([]);
  expect(open.cards[0]!.items.map(i => i.field)).toEqual(['mission', 'website', 'topics', 'ein', 'registration', 'contact']);
  expect(open.cards[0]!.items.at(-1)).toMatchObject({ value: expect.stringContaining('jane@meadow.example.org'), sure: true });
  const done = await send({ do: 'accept', items: open.cards[0]!.items.map(i => i.id) });
  expect(done.saved?.labels).toHaveLength(6);
  expect(done.cards[0]).toMatchObject({ id: 'done', text: 'This record is complete.' });
  expect(done.left).toMatchObject({ done: 8, total: 8, missing: [] });
  expect(await row()).toMatchObject({ ein: '84-1234567', registration: { number: corporate }, notes: 'Private note', status: 'Listed', 
    contact: { name: 'Jane Smith', email: 'jane@meadow.example.org' }, evidence: expect.arrayContaining([expect.objectContaining({ field: 'mission', source: 'State filing' })]) });
  expect(calls).toEqual(['record']);
  expect(deps.ask).not.toHaveBeenCalled();
  expect(await send({ do: 'accept', items: [open.cards[0]!.items[0]!.id] })).toMatchObject({ note: 'Already on the record.' });
});

it('looks for a missing contact once, then asks the vetter and saves what they type', async () => {
  const { send, calls, row } = await setup({ Everything: report({ profile: full.profile, sources: full.sources }) });
  await send({ do: 'research' });
  const next = await send({});
  expect(next.ahead.map(a => a.purpose)).toEqual(['Governance']);
  // What research may still answer waits behind what the vetter can settle now.
  expect(next.cards.map(c => [c.id, c.waiting])).toEqual([['ready', undefined], ['ask:contact', 'Governance']]);
  const after = await send({ do: 'research' });
  expect(after.ran).toBe('Governance');
  expect(after.ahead).toEqual([]);
  expect(after.cards.find(c => c.id === 'ask:contact')!.text).toMatch(/^I looked today .* Do you know someone there\?$/);
  const typed = await send({ do: 'answer', card: 'ask:contact', text: 'yes, Maria Lopez runs programs, maria@example.org' });
  expect(typed.confirm?.items).toHaveLength(1);
  const contact = { name: 'Maria Lopez', role: 'Runs programs', email: 'maria@example.org', phone: '' };
  expect(typed.confirm!.items[0]!.change).toEqual({ contact });
  await send({ do: 'accept', typed: [{ contact }] });
  expect((await row()).contact).toMatchObject(contact);
  expect(calls).toEqual(['Everything', 'Governance', 'record']);
});

it('keeps research that finishes after the vetter saved the same identifiers, and drops one about another organization', async () => {
  const open: { send?: Awaited<ReturnType<typeof setup>>['send'] } = {};
  let items: string[] = [];
  const meanwhile = async () => { await open.send!({ do: 'accept', items }); return full; };
  const a = await setup({ Everything: report({ profile: full.profile }), Governance: meanwhile });
  open.send = a.send;
  await a.send({ do: 'research' });
  items = (await a.send({})).cards[0]!.items.map(i => i.id);
  const reply = await a.send({ do: 'research' });
  expect(reply).toMatchObject({ ran: 'Governance', lead: { ein: '84-1234567' } });
  expect(reply.cards[0]!.items[0]!.value).toContain('Jane Smith');

  const b = await setup({ Everything: async () => { await b.send({ do: 'accept', typed: [{ field: 'ein', value: '99-7654321' }] }); return full; } });
  const refused = await b.send({ do: 'research' });
  expect(refused.note).toMatch(/changed while I was looking/);
  expect(refused.lead.research ?? []).toEqual([]);
});

it('refuses a forged or stale offer, shows a concurrent edit, undoes one save and leaves the rest alone', async () => {
  const { send, call, id, row, deps } = await setup({ Everything: full });
  await send({ do: 'research' });
  expect((await send({ do: 'accept', items: ['forged'] })).note).toMatch(/changed/);
  const mission = (await send({})).cards[0]!.items[0]!.id;
  // Another vetter changes the same field between this read and this write.
  const record = deps.record;
  deps.record = async args => {
    deps.record = record;
    const now = await row();
    await call('candidates.record', { candidate: id, version: now.updatedAt, name: now.name, state: 'CO', city: 'Denver', topics: [], website: '', source: 'x', registration: null, notes: '', mission: 'Another purpose.', contact: null });
    return record(args);
  };
  expect((await send({ do: 'accept', items: [mission] })).note).toMatch(/Someone else/);
  expect((await row()).mission).toBe('Another purpose.');
  const site = (await send({})).cards[0]!.items.find(i => i.field === 'website')!;
  const { saved } = await send({ do: 'accept', items: [site.id] });
  expect((await send({ do: 'undo', undo: saved!.undo })).note).toBe('Undone.');
  expect(await row()).toMatchObject({ mission: 'Another purpose.', website: null });
  expect((await send({ do: 'undo', undo: saved!.undo })).note).toMatch(/nothing to undo/);
  expect(() => parseUpdate({ lead: id, do: 'delete' })).toThrow(/not part/);
});

it('undoes what nobody has changed since, and leaves the later edit and its source alone', async () => {
  const { send, row } = await setup({ Everything: full });
  await send({ do: 'research' });
  const ready = (await send({})).cards[0]!.items.filter(i => ['mission', 'website'].includes(i.field));
  const { saved } = await send({ do: 'accept', items: ready.map(i => i.id) });
  await send({ do: 'accept', typed: [{ field: 'mission', value: 'Their own words.' }] });
  expect((await send({ do: 'undo', undo: saved!.undo })).note).toBe('Undone, except mission, which changed since.');
  const now = await row();
  expect(now).toMatchObject({ mission: 'Their own words.', website: null });
  expect(now.evidence!.map(e => [e.field, e.source])).toContainEqual(['mission', 'Entered by a steward']);
  expect(now.evidence!.some(e => e.field === 'website')).toBe(false);
});

it('marks a dissolved organization in one press, keeps it in the list, and brings it back', async () => {
  const dissolved = { ...full, findings: [...full.findings, { label: 'Colorado business registration', value: `Meadow Learning · ${corporate} · DLLC · Voluntarily Dissolved · formed 2018-08-20 · Denver · CO`, refs: ['co-company'] }] };
  const { send, calls, row } = await setup({ Everything: dissolved });
  await send({ do: 'research' });
  const card = (await send({})).cards[0]!;
  expect(card).toMatchObject({ kind: 'alert', mark: 'Dissolved', text: 'The state register lists this organization as Voluntarily Dissolved.' });
  // Only a standing a saved report still gives can be marked.
  expect((await send({ do: 'close', card: 'alert:forged' })).note).toMatch(/has changed/);
  expect(calls).not.toContain('mark');
  const done = await send({ do: 'close', card: card.id });
  expect(done).toMatchObject({ note: 'Marked Dissolved. It stays in the directory.', cards: [{ kind: 'closed' }], ahead: [] });
  expect(done.cards[0]!.text).toMatch(/as Voluntarily Dissolved\. It stays in the directory, marked Dissolved/);
  expect((await row()).status).toBe('Closed');
  expect((await send({ do: 'reopen' })).note).toMatch(/Listed again/);
  expect((await row()).status).toBe('Listed');
  await send({ do: 'answer', text: 'mark it dissolved', card: card.id });
  expect((await row()).status).toBe('Closed');
});

it('raises what the regular register check found, newest word first', async () => {
  const { send, deps } = await setup({ Everything: { ...full, findings: [...full.findings, { label: 'Colorado business registration', value: `Meadow Learning · ${corporate} · DLLC · Good Standing · Denver · CO`, refs: ['co-company'] }] } });
  await send({ do: 'research' });
  const read = deps.read, at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const watch = (registerWatch: LeadRow['registerWatch']) => { deps.read = async id => ({ ...(await read(id))!, registerWatch }); };
  const seen = { ref: 'RA000599:' + corporate, outcome: 'ok', url: 'https://data.colorado.gov/x', label: 'Colorado business register' };
  watch({ ...seen, status: 'Voluntarily Dissolved', was: 'Good Standing', changedAt: at(7), readAt: at(7), triedAt: at(7) });
  const card = (await send({})).cards[0]!;
  expect(card).toMatchObject({ kind: 'alert', mark: 'Dissolved', text: 'The state register now lists this organization as Voluntarily Dissolved.', proof: { confirmed: true } });
  expect(card.hint).toMatch(/It said Good Standing until the check of/);
  expect(await send({ do: 'close', card: card.id })).toMatchObject({ note: expect.stringMatching(/^Marked Dissolved/), cards: [{ kind: 'closed', text: expect.stringMatching(/as Voluntarily Dissolved/) }] });
  await send({ do: 'reopen' });
  // Research read the register after that check, so its word is newer.
  watch({ ...seen, status: 'Voluntarily Dissolved', readAt: at(-7), triedAt: at(-7) });
  expect((await send({})).cards.some(c => c.kind === 'alert')).toBe(false);
  watch({ ...seen, outcome: 'not_found_in_source', status: 'Active', readAt: at(-7), triedAt: at(1), gone: true });
  expect((await send({})).cards[0]).toMatchObject({ mark: 'No longer listed', proof: { confirmed: false }, text: 'The state register no longer lists this organization.' });
  watch({ ...seen, outcome: 'source_unavailable', status: 'Delinquent', readAt: at(1), triedAt: at(8) });
  expect((await send({})).cards[0]!.more.checked).toContainEqual({ label: expect.stringMatching(/regular state register check/), ok: false });
});

it('never asks for an EIN it holds, uses what the vetter saves to look again, and says what each search did', async () => {
  const charity = (more = {}) => src('co-charity', { label: 'Colorado charity disclosures', outcome: 'ambiguous_match', detail: 'It names Meadow Schools, EIN 99-9999999.', ...more });
  const torn = { ...report(), resolved: false, identifiers: {}, findings: [], sources: [charity(), src('irs-bmf', { label: 'IRS list' })] };
  const { send, deps } = await setup({ Everything: torn, Registration: torn }, { ein: '84-1234567' });
  await send({ do: 'research' });
  const card = (await send({})).cards[0]!;
  expect(card).toMatchObject({ id: 'identity', pass: 'It is right, go on' });
  expect(card.text).toBe('The record has EIN 84-1234567, and Colorado charity disclosures does not agree with it. It names Meadow Schools, EIN 99-9999999. Is EIN 84-1234567 right? If not, type the right one.');
  // A search that changes nothing still says what it did.
  const looked = await send({ do: 'research', purpose: 'Registration' });
  expect(looked.note).toBe('I checked the registration and EIN. Nothing new turned up.\nAnswered: IRS list.\nDoes not agree: Colorado charity disclosures. It names Meadow Schools, EIN 99-9999999.');
  expect(looked.steps.map(s => s.state)).toEqual(['now', 'open', 'open']);
  // Words that ask for a search start one, in the same way as the button.
  expect(await send({ do: 'answer', text: 'Check the registration and EIN' })).toMatchObject({ look: { purpose: 'Registration' } });
  expect(await send({ do: 'answer', text: 'dig further' })).toMatchObject({ look: { purpose: 'Everything' } });
  // Their website may settle it, so it is used at once and nothing is asked again meanwhile.
  const saved = await send({ do: 'accept', typed: [{ field: 'website', value: 'https://meadow.example.org/' }] });
  expect(saved.ahead).toEqual([{ purpose: 'Everything', label: 'Using what you told me to settle which organization this is' }]);
  expect(saved.cards.some(c => c.id === 'identity')).toBe(false);
  deps.research = (research => async (id, purpose) => research(id, purpose))(deps.research);
  expect((await send({ do: 'research' })).cards[0]!.id).toBe('identity');
  // Passing over it lets the rest go on.
  const on = await send({ skip: ['identity'] });
  expect(on.cards[0]!.id).not.toBe('identity');
  expect(on.ahead.map(a => a.purpose)).toEqual(['Governance']);
});

it('looks again at a conflict that came only from an office in another state', async () => {
  const old = src('co-charity', { outcome: 'ambiguous_match', detail: 'The returned identity conflicts with the selected organization or another source.' });
  let first = true;
  const { send } = await setup({ Everything: async () => first ? (first = false, { ...report(), resolved: false, identifiers: {}, findings: [], sources: [old] }) : full }, { ein: '84-1234567' });
  await send({ do: 'research' });
  expect((await send({})).ahead[0]?.purpose).toBe('Everything');
  const found = await send({ do: 'research' });
  expect(found.looked).toMatch(/^I checked everything public about them\. New: .*Mission.*\nThat settles who they are: EIN 84-1234567\./);
  expect(found.cards[0]!.id).toBe('ready');
});

it('never offers a directory page as their website', async () => {
  const { send } = await setup({ Everything: { ...full, profile: [{ field: 'website', value: 'https://projects.propublica.org/', refs: ['filing'] }] } });
  await send({ do: 'research' });
  expect(JSON.stringify((await send({})).cards)).not.toMatch(/projects\.propublica/);
});

it('asks which value is right, and never raises a different wording of a mission the vetter wrote', async () => {
  const { send, row } = await setup({ Everything: report({ profile: [{ field: 'city', value: 'Aurora', refs: ['filing'] }, ...full.profile!] }) }, { mission: 'Our own words.' });
  await send({ do: 'research' });
  const { cards } = await send({});
  expect(cards.flatMap(c => c.items.map(i => i.field))).not.toContain('mission');
  const card = cards.find(c => c.id === 'differ:city')!;
  expect(card.text).toBe('The record says Denver. I found Aurora. Which is right?');
  expect((await send({ skip: card.items.map(i => i.id) })).cards.some(c => c.id === card.id)).toBe(false);
  await send({ do: 'accept', items: [card.items[0]!.id] });
  expect((await row()).city).toBe('Aurora');
});

it('offers nothing to save from a report that could not confirm the identity', async () => {
  const unclear: Omit<Dossier, 'purpose'> = { resolved: false, summary: 'Two match.', identifiers: {}, people: [], channels: [], questions: [], coverage: [], related: [],
    findings: [{ label: 'Possible website', value: 'https://meadow.example.org/', refs: ['filing'] }], sources: [src('filing', { outcome: 'ok' }), src('other', { outcome: 'ambiguous_match' })] };
  const { send } = await setup({ Everything: unclear });
  const reply = await send({ do: 'research' });
  expect(reply.cards[0]).toMatchObject({ id: 'identity', items: [] });
  expect(reply.ahead).toEqual([]);
  expect(reply.cards.find(c => c.id === 'ask:website')!.more.pages[0]!.value).toContain('meadow.example.org');
});

it('holds one run at a time and reports an answer’s findings as offers the next press can use', async () => {
  const { send, deps, row } = await setup();
  const release = await deps.claim('x');
  expect((await send({ do: 'research' })).busy).toBe(true);
  await release!();
  vi.mocked(deps.ask).mockResolvedValueOnce({ text: 'It trains counselors.', suggestions: [
    { field: 'mission', value: 'Trains counselors.', source: 'State filing', url: 'https://example.org/filing' }, { field: 'contact', value: 'x', source: 'y', url: 'https://example.org' }, { field: 'website', value: 'https://a.example.org', source: 'y', url: 'javascript:x' }] });
  const { answer } = await send({ do: 'answer', text: 'What do they do?' });
  expect(answer?.offers).toHaveLength(1);
  await send({ do: 'accept', items: answer!.offers.map(o => o.id) });
  expect(await row()).toMatchObject({ mission: 'Trains counselors.', evidence: [expect.objectContaining({ field: 'mission', url: 'https://example.org/filing' })] });
});

it('goes on from where the vetter left off: what was said, found, turned down and not yet confirmed', async () => {
  const { send, deps, row } = await setup({ Everything: full });
  await send({ do: 'research' });
  // Nothing was said yet. Research run ahead is on the record, not in the discussion.
  expect(await send({ log: true })).toMatchObject({ log: [], skipped: 0 });
  vi.mocked(deps.ask).mockResolvedValueOnce({ text: 'Dana Reed chairs the board.', runRef: 'run-1', research: { sources: [src('board'), { label: 'Bad', url: 'javascript:x' }] },
    suggestions: [{ field: 'city', value: 'Aurora', source: 'State filing', url: 'https://example.org/filing' }] });
  await send({ do: 'answer', text: 'Who sits on the board?' });
  const jane = (await send({})).cards[0]!.items.find(i => i.field === 'contact')!;
  const after = await send({ skip: [jane.id] });
  expect(after.cards.find(c => c.id === 'ask:contact')!.text).toMatch(/Do you know someone there/);
  const read = await send({ do: 'answer', text: 'Maria Lopez runs programs, maria@example.org', card: 'ask:contact' });
  expect(read.confirm!.items[0]!.value).toContain('Maria Lopez');

  // A new visit: no session, only the vault.
  const back = await send({ log: true });
  expect(back.log!.map(e => [e.who, e.words])).toEqual([['you', 'Who sits on the board?'], ['agent', 'Dana Reed chairs the board.'], ['skipped', 'Skipped Jane Smith'],
    ['you', 'Maria Lopez runs programs, maria@example.org'], ['agent', expect.stringMatching(/^I read: Maria Lopez/)]]);
  expect(back.log![1]).toMatchObject({ mine: true, by: 'Test vetter', research: { sources: [{ url: 'https://example.org/board' }] }, offers: [{ value: 'Aurora' }] });
  expect(back).toMatchObject({ runRef: 'run-1', skipped: 1, confirm: read.confirm });
  expect(back.cards.some(c => c.items.some(i => i.label === 'Jane Smith'))).toBe(false);
  expect(deps.ask).toHaveBeenCalledTimes(1);

  // The old answer's finding can still be saved, and what was confirmed or discarded is not asked again.
  await send({ do: 'accept', items: back.log![1]!.offers!.map(o => o.id) });
  expect((await row()).city).toBe('Aurora');
  const next = await send({ log: true });
  expect(next.confirm).toBeUndefined();
  expect(next.log![1]!.offers).toBeUndefined();
  expect(next.log!.at(-1)!.undo).toBeTruthy();
  const all = await send({ do: 'revisit' });
  expect(all.skipped).toBe(0);
  expect(all.cards.some(c => c.items.some(i => i.label === 'Jane Smith'))).toBe(true);
});

it('keeps the discussion private to the workspace and out of the record', async () => {
  const { send, env, id, row, deps } = await setup();
  await send({ do: 'answer', text: 'They asked us not to call before ten.' });
  const other: Principal = { ...vetter, actor: '0x' + '3'.repeat(40), home: { role: 'vetter', label: 'Second vetter' } };
  expect((await readDiscussion(env.DB, other, id))[0]).toMatchObject({ mine: false, by: 'Test vetter' });
  expect(JSON.stringify(await row())).not.toContain('before ten');
  await expect(keepDiscussion(env.DB, vetter, 'SX-404', 'r', [{ who: 'you', words: 'x' }])).rejects.toThrow(/no profile/);
  for (const bad of [[], [{ who: 'you', words: 'x', note: 1 }], [{ who: 'system', words: 'x' }], [{ who: 'agent', words: 'x', sources: [{ label: 'a', url: 'http://x' }] }], [{ who: 'you', words: 'x'.repeat(40_001) }], [{ who: 'agent', words: 'x', match: { at: 'a', key: 'k', matches: 'all' } }], [{ who: 'agent', words: 'x', match: { at: 'a', key: 'k', matches: ['x'.repeat(40_001)] } }]])
    await expect(keepDiscussion(env.DB, vetter, id, 'r', bad)).rejects.toThrow(/cannot be kept/);
  await keepDiscussion(env.DB, vetter, id, 'same', [{ who: 'you', words: 'once' }]);
  await keepDiscussion(env.DB, vetter, id, 'same', [{ who: 'you', words: 'once' }]);
  expect((await readDiscussion(env.DB, vetter, id)).filter(t => t.entries[0]!.words === 'once')).toHaveLength(1);
  // A record already saved is reported as saved when the discussion cannot be kept.
  deps.discussion.keep = async () => { throw Error('down'); };
  expect(await send({ do: 'accept', typed: [{ field: 'website', value: 'https://meadow.example.org/' }] })).toMatchObject({ unkept: true, saved: { labels: ['website'] } });
});

describe('the agenda for records with limits', () => {
  const base: LeadRow = { id: 'SX-1/1', name: 'Meadow Learning', updatedAt: observedAt, status: 'Listed', city: 'Denver', state: 'CO', topics: [], research: [{ ...full, purpose: 'Everything', id: 'r', at: observedAt, by: 'v' }] as LeadRow['research'] };
  const now = Date.now();
  it.each([
    ['set aside', { status: 'Closed' }, ['closed']],
    ['transferred', { handoff: { status: 'transferred' }, status: 'Partner' }, ['contact']],
    ['registered', { organization: '0xabc', status: 'Vetting' }, ['ready']],
  ])('%s', (_, fields, expected) => {
    const { cards } = agenda({ ...base, ...fields }, { now });
    expect(cards.map(c => c.id)).toEqual(expected);
    expect(cards.flatMap(c => c.items).some(i => i.field === 'registration')).toBe(false);
  });
  it('says when a save changes the public listing, and holds back a flagged website with everything read from it', () => {
    expect(agenda({ ...base, show: true, status: 'Candidate' }, { now }).cards[0]!.notice).toMatch(/public listing/);
    const concern = structuredClone(base);
    concern.research![0]!.findings.push({ label: 'Website integrity', value: 'Tampered.', refs: ['filing'] });
    const offers = collect(concern);
    expect(offers.some(o => 'field' in o.change && o.change.field === 'website' || 'contact' in o.change && o.change.contact.name === 'Jane Smith')).toBe(false);
  });
  it('shows a registered agent as evidence and never as the person to contact', () => {
    const only = structuredClone(base);
    only.research![0]!.people = only.research![0]!.people.filter(p => p.role === 'Registered agent');
    const { cards, ahead } = agenda(only, { now }), contact = cards.find(c => c.id === 'ask:contact')!;
    expect(contact.items).toEqual([]);
    expect(contact.more.people[0]!.note).toMatch(/legal mail/);
    expect(ahead[0]!.purpose).toBe('Governance');
    // Once the leaders have been looked for, the agent is named for what they are, so the card does not read as if nobody was found at all.
    const looked = structuredClone(only);
    looked.research!.push({ ...structuredClone(looked.research![0]!), purpose: 'Governance' });
    const asked = agenda(looked, { now }).cards.find(c => c.id === 'ask:contact')!;
    expect(asked.items).toEqual([]);
    expect(asked.text).toMatch(/found nobody with a published role\. The register names Al Agent as its registered agent/);
  });
  it('offers someone the directory already holds, with how to reach them, instead of looking for who leads it', () => {
    const only = structuredClone(base);
    only.research![0]!.people = only.research![0]!.people.filter(p => p.role === 'Registered agent');
    const { cards, ahead } = agenda({ ...only, listed: [{ name: 'Thomas Milburn', role: 'Senior Pastor', email: 'tmilburn@calvarybible.com', phone: '', source: 'Church website' }] }, { now });
    const contact = cards.find(c => c.id === 'contact')!;
    expect(contact.items.map(i => i.label)).toContain('Thomas Milburn');
    expect(contact.text).toMatch(/tmilburn@calvarybible\.com/);
    expect(ahead.map(a => a.purpose)).not.toContain('Governance');
  });
  it('does not look up what it does when the record already says, with its tradition', () => {
    const fresh = { ...base, research: [{ ...base.research![0]!, purpose: 'Registration' as const, findings: [], people: [], profile: [] }], website: 'https://meadow.example.org/', mission: '' } as LeadRow;
    expect(agenda(fresh, { now }).ahead.map(a => a.purpose)).toContain('Program fit');
    expect(agenda({ ...fresh, about: 'A learning center for families.', tradition: 'Montessori' }, { now }).ahead.map(a => a.purpose)).not.toContain('Program fit');
  });
});

describe('a typed answer', () => {
  const read = (text: string, expects?: Parameters<typeof readAnswer>[1]) => readAnswer(text, expects, 'Meadow Learning');
  it.each([
    ['skip', 'contact', { kind: 'skip' }], ['Yes', 'contact', { kind: 'yes' }], ['who runs it?', 'contact', { kind: 'question' }], ['Find their website', 'website', { kind: 'question' }],
    ['841234567', 'ein', { kind: 'changes', direct: true, changes: [{ field: 'ein', value: '84-1234567' }] }],
    ['meadow.org', 'website', { kind: 'changes', direct: true, changes: [{ field: 'website', value: 'https://meadow.org/' }] }],
    ['Fort Collins, co', 'place', { kind: 'changes', direct: true, changes: [{ field: 'city', value: 'Fort Collins' }, { field: 'state', value: 'CO' }] }],
    ['prevention and Survivor support', 'topics', { kind: 'changes', direct: true, changes: [{ field: 'topics', value: 'prevention, survivor support' }] }],
    ['Maria Lopez maria@example.org', 'contact', { kind: 'changes', direct: true, changes: [{ contact: { name: 'Maria Lopez', email: 'maria@example.org', phone: '' } }] }],
    ['Try Maria Lopez, she is the director, 303-555-0101', 'contact', { kind: 'changes', direct: false, changes: [{ contact: { name: 'Maria Lopez', email: '', phone: '303-555-0101', role: 'Director' } }] }],
  ] as const)('%s', (text, expects, expected) => expect(read(text, expects)).toEqual(expected));
  it('saves a typed person unseen only when the answer is nothing but a name and an address', () => {
    expect(read('Maria Lopez maria@example.org', 'contact')).toMatchObject({ direct: true });
    for (const words of ['Maria Lopez runs programs, maria@example.org', 'Please write to Maria Lopez, maria@example.org'])
      expect(read(words, 'contact')).toMatchObject({ kind: 'changes', direct: false });
    // Two people, or more than one sentence about one of them, is for the model to read and the vetter to confirm.
    for (const words of ['John Smith said to write to Maria Lopez, maria@example.org',
      'They told me the person to reach is Maria Lopez and she runs programs. Try maria@example.org'])
      expect(read(words, 'contact')).toEqual({ kind: 'unclear' });
  });
  it('sends no address to the model and keeps only words the vetter typed', async () => {
    const text = 'reach the office person maria@example.org or 303-555-0101, see meadow.org';
    expect(mask(text).masked).not.toMatch(/maria@|303|meadow\.org/);
    const create = vi.fn(async (_: unknown) => ({ choices: [{ message: { role: 'assistant' as const, content: '{"name":"Invented Person","email":"[email 1]","website":"[link 2]","city":"Boulder"}' } }] }));
    const found = await interpret(text, 'Do you know someone there?', { name: 'm', client: { chat: { completions: { create } } } as never });
    expect(JSON.stringify(create.mock.calls)).not.toMatch(/maria@|303-555|meadow\.org/);
    expect(found).toEqual([{ contact: { name: '', email: 'maria@example.org', phone: '' } }, { field: 'website', value: 'https://meadow.org/' }]);
  });
});

it('takes a name written as initials for the full name it stands for', async () => {
  const { samePerson } = await import('../../src/assistant/update-agenda.js');
  expect(samePerson({ name: 'D.G. Elmore' }, { name: 'David Gant Elmore Jr' })).toBe(true);
  expect(samePerson({ name: 'David Gant Elmore Jr' }, { name: 'D. G. Elmore' })).toBe(true);
  expect(samePerson({ name: 'D.G. Elmore' }, { name: 'Donna Elmore' })).toBe(false);
  expect(samePerson({ name: 'Ed Smith' }, { name: 'Edward Dan Smith' })).toBe(false);
});
