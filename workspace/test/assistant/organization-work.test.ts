// What an organization does and where it fits: what the reader may claim, where it is kept and what leaves the vault.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { expect, it, onTestFinished, vi } from 'vitest';
import { execute, type Env as VaultEnv } from './store';
import { keepDiscussion, readDiscussion } from './store';
import type { Principal } from './store';
import { mergeWork, validWork, type Work } from '../../../sos-lookup-mcp/src/profile/organization-work.js';
import { ReadingError, type ReadRequest } from '../../src/assistant/claude.js';
import { BRIEF_SCHEMA, WHO_SCHEMA, WORK_SCHEMA, checkAnswer, organizationBrief, workOf, type Brief } from '../../src/assistant/organization-brief.js';
import { runUpdate, type UpdateDeps, type UpdateRequest } from '../../src/assistant/update-organization.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const at = '2026-12-16T12:00:00.000Z', url = 'https://harborlight.org/programs', SX = 'https://agentictrustlabs.dev/ns/organizations#';
const text = 'Harbor Light Alliance runs the Safe Schools Workshop for middle school teachers. In 2025 we received a $25,000 grant from the Meadow Fund. Join our Light the Way campaign.';
const page = { id: 'e1', kind: 'page' as const, title: 'Programs', url, observedAt: at, text };
const quote = (part: string) => ({ evidence: 'e1', quote: part });
const school = quote('Harbor Light Alliance runs the Safe Schools Workshop for middle school teachers.'), grant = quote('In 2025 we received a $25,000 grant from the Meadow Fund.');
const input = { name: 'Harbor Light Alliance', website: 'https://harborlight.org/', grounds: { topics: [{ id: 't1', subject: SX + 'ImpactLever_PreventionEducation', label: 'Prevention education', meaning: '' }], memory: [], status: '' } };
const answer = (more: object) => checkAnswer({ identity: [{ evidence: 'e1', match: 'same', why: '' }], ...more }, input, [page]);
const idea = { title: 'Teacher training in every district', priority: 'Prevention' as const, objective: 'Middle school teachers learn to recognize and report exploitation.' };
const full = () => answer({ programs: [{ name: 'Safe Schools Workshop', serves: 'middle school teachers', vocabulary: ['t1', 't9'], ...school }], support: [{ kind: 'grant received', name: 'Meadow Fund', amount: '$25,000', year: '2025', ...grant }, { kind: 'campaign', name: 'Light the Way', amount: '', year: '', ...quote('Join our Light the Way campaign.') }],
  fits: [{ priority: 'Prevention', ...school }], ideas: [{ ...idea, evidence: ['e1'] }] });
const work = () => workOf({ ...full(), evidence: [page], trace: {} } as unknown as Brief, () => true);

it('keeps services, grants, campaigns and fit that the page states, linked to the ontology', () => {
  expect(work()).toMatchObject({ services: [{ name: 'Safe Schools Workshop', serves: 'middle school teachers', subjects: [{ iri: SX + 'ImpactLever_PreventionEducation', label: 'Prevention education' }], source: { url, quote: school.quote } }],
    support: [{ kind: 'grant received', name: 'Meadow Fund', amount: 25000, period: '2025' }, { kind: 'campaign', name: 'Light the Way' }], fits: [{ priority: 'Prevention' }], ideas: [{ title: idea.title, sources: [{ url }] }] });
  expect(validWork(JSON.parse(JSON.stringify(work())))).toBe(true);
});

it('drops what the page does not say, and never takes an amount from the model', () => {
  const got = answer({ programs: [{ name: 'Street Outreach', serves: '', vocabulary: [], ...school }], support: [{ kind: 'grant received', name: 'Meadow Fund', amount: '$250,000', year: '2019', ...grant }, { kind: 'grant made', name: 'Other Fund', amount: '', year: '', ...grant }],
    fits: [{ priority: 'World Peace', ...school }], ideas: [{ ...idea, evidence: ['e1'] }] });
  expect(got.programs).toEqual([]);
  expect(got.support).toEqual([{ kind: 'grant received', name: 'Meadow Fund', ...grant }]);
  // An idea without a supported fit is not raised, nor one with a figure its page does not have.
  expect(got.ideas).toEqual([]);
  expect(answer({ fits: [{ priority: 'Prevention', ...school }], ideas: [{ ...idea, objective: 'Train 4000 teachers to recognize exploitation.', evidence: ['e1'] }] }).ideas).toEqual([]);
});

it('asks for the form in two parts the API takes, and keeps who it is when what it does is refused', async () => {
  // The API refuses a form whose grammar is too large. Thirty fields a part is known to pass; thirty-seven was refused.
  const fields = (s: { properties: Record<string, any> }) => Object.values(s.properties).reduce((n, p) => n + (p.items?.properties ? Object.keys(p.items.properties).length : 1), 0);
  expect(fields(WHO_SCHEMA as never)).toBeLessThanOrEqual(30);
  expect(fields(WORK_SCHEMA as never)).toBeLessThanOrEqual(30);
  expect(Object.keys({ ...WHO_SCHEMA.properties, ...WORK_SCHEMA.properties }).sort()).toEqual(Object.keys(BRIEF_SCHEMA.properties).sort());
  const asked: ReadRequest[] = [];
  const answer = { identity: [{ evidence: 'e1', match: 'same', why: '' }], people: [{ name: 'Mira Stone', role: 'Executive Director', current: 'current', evidence: 'e1', quote: 'Mira Stone, Executive Director' }], programs: [{ name: 'Safe Schools Workshop', serves: '', vocabulary: [], ...school }] };
  let refuse = true;
  const read = async (r: ReadRequest) => { asked.push(r); if (refuse && 'programs' in (r.schema.properties as object)) throw new ReadingError('the model did not accept the request', true);
    return { value: answer, tokensIn: 1, tokensOut: 1 }; };
  const page = async () => ({ outcome: 'ok', body: '<title>Harbor Light Alliance</title><p>Mira Stone, Executive Director. ' + text + '</p>' });
  const without = await organizationBrief({ name: 'Harbor Light Alliance', city: '', state: '', purpose: 'Everything', known: [], missing: [], hits: [], website: 'https://harborlight.org/', grounds: { topics: [], memory: [], status: '' } } as never,
    { page, search: async () => ({ status: 'ok', hits: [] }) }, { name: 'stub', read }, Date.now() + 40_000);
  expect(without!.people.map(p => p.name)).toEqual(['Mira Stone']);
  expect(without!.trace.note).toContain('what it does was not read');
  refuse = false; asked.length = 0;
  const brief = await organizationBrief({ name: 'Harbor Light Alliance', city: '', state: '', purpose: 'Everything', known: [], missing: [], hits: [], website: 'https://harborlight.org/', grounds: { topics: [], memory: [], status: '' } } as never,
    { page: async () => ({ outcome: 'ok', body: '<title>Harbor Light Alliance</title><p>' + text + '</p>' }), search: async () => ({ status: 'ok', hits: [] }) }, { name: 'stub', read }, Date.now() + 40_000);
  expect(brief!.programs.map(p => p.name)).toEqual(['Safe Schools Workshop']);
  expect(asked.slice(0, 2).map(r => Object.keys(r.schema.properties as object).includes('ideas'))).toEqual([false, true]);
});

it('refuses work outside its shape, and lets the newest reading stand', () => {
  for (const bad of [{ ...work(), note: 'x' }, { ...work(), support: [{ ...work().support[0], amount: -1 }] }, { ...work(), services: [{ ...work().services[0], source: { label: 'x', url: 'http://a.org', observedAt: at } }] }, { ...work(), ideas: [{ ...work().ideas[0], sources: [] }] }, null])
    expect(validWork(bad)).toBe(false);
  const later: Work = { services: [{ ...work().services[0]!, serves: 'all teachers' }], support: [], fits: [], ideas: [] };
  expect(mergeWork([later, work()])).toMatchObject({ services: [{ serves: 'all teachers' }], support: [{}, {}], fits: [{}] });
});

async function vault() {
  const db = new DatabaseSync(':memory:');
  onTestFinished(() => db.close());
  db.exec(readFileSync(new URL('../../../sos-lookup-mcp/schema-lists.sql', import.meta.url), 'utf8'));
  const prepare = (query: string, args: unknown[] = []) => ({ bind: (...values: unknown[]) => prepare(query, values), all: async () => ({ results: db.prepare(query).all(...args as string[]) }),
    first: async () => db.prepare(query).get(...args as string[]) ?? null, run: async () => db.prepare(query).run(...args as string[]) });
  const env = { DB: { prepare, batch: (all: { run(): Promise<unknown> }[]) => Promise.all(all.map(s => s.run())) } } as unknown as VaultEnv;
  const vetter: Principal = { actor: '0x' + '1'.repeat(40), grant: 'member', home: { role: 'vetter', label: 'Test vetter' } }, steward: Principal = { actor: '0x' + '2'.repeat(40), grant: 'steward' };
  let next = 0;
  const call = (name: string, args: Record<string, unknown>, who = vetter) => execute(env, 'saltexchange.' + name, args, who, 'work-' + ++next) as Promise<any>;
  const { id } = await call('candidates.record', { name: 'Harbor Light Alliance', city: 'Denver', state: 'CO', candidate: '', website: '', registration: null, topics: [], source: 'Manual entry', notes: '', mission: '', ein: '84-1234567' });
  const learn = vi.fn();
  const deps: UpdateDeps = { read: async only => (await call('candidates.page', { stage: '', q: '', place: '', topic: '', standing: '', sort: 'name', descending: false, page: 0, size: 1, only })).rows[0] ?? null,
    record: args => call('candidates.record', args), mark: args => call('candidates.mark', args), research: vi.fn(), ask: vi.fn(), learn,
    site: async () => ({ url: 'https://harborlight.org/', host: 'harborlight.org', pages: [{ label: 'Programs', url, observedAt: at }], offers: [], hotlines: [], work: work() }),
    discussion: { read: async () => ({ turns: await readDiscussion(env.DB, vetter, id), candidates: [], decided: [], initiatives: [] }),
      keep: entries => keepDiscussion(env.DB, vetter, id, 'said-' + ++next, JSON.parse(JSON.stringify(entries))) },
    claim: async () => async () => {}, model: null, now: Date.now };
  const send = (step: Partial<UpdateRequest>) => runUpdate({ lead: id, do: 'open', ...step }, deps);
  return { env, id, call, deps, send, learn, vetter, steward, lead: () => deps.read(id) as Promise<LeadRow> };
}

it('puts what their own website says in answer to a question on the card, for one yes', async () => {
  const v = await vault(), source = { label: 'Programs', url, observedAt: at };
  v.deps.drill = async () => ({ text: 'They train teachers.', sources: [source], work: work(), found: [{ change: { field: 'mission', value: 'Keep every child safe at school and online.' }, label: 'Mission', value: 'Keep every child safe at school and online.', source, own: true },
    { change: { field: 'website', value: 'https://harborlight.org/' }, label: 'Website', value: 'https://harborlight.org/', source, own: true }, { change: { contact: { name: 'Mira Stone', email: 'mira@harborlight.org', phone: '' } }, label: 'Mira Stone', value: 'Mira Stone', source: { ...source, url: 'https://news.example/a' } }] });
  const got = await v.send({ do: 'answer', text: 'What programs does this organization run?' });
  expect(got.answer!.text).toContain('Their website also gave 2 details the record does not have. Say yes to save them all.');
  expect(got.answer!.offers.map(o => o.label)).toEqual(['Mira Stone']);
  expect(got.cards[0]).toMatchObject({ kind: 'ready', items: expect.arrayContaining([expect.objectContaining({ label: 'Mission' }), expect.objectContaining({ label: 'Website' })]) });
  expect(await v.send({ do: 'answer', text: 'yes' })).toMatchObject({ yes: true });
});
