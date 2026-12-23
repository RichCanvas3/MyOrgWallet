// A church saved with its towns and state in one line, which files under a longer name than it uses.
import { expect, it } from 'vitest';
import { splitPlace, towns } from '../../../sos-lookup-mcp/src/profile/places.js';
import { leadFields } from './store';
import { findRecords, parseClues } from '../../src/assistant/organization-records.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';
import { compare, findMatches, want } from '../../src/assistant/update-match.js';
import { runUpdate, type UpdateDeps } from '../../src/assistant/update-organization.js';

const at = new Date().toISOString(), NAME = 'Harbor Grace Church', FILED = 'Harbor Grace Evangelical Covenant Church', EIN = '846000001';
const irs = [{ EIN: '116000002', NAME, CITY: 'Elmira', STATE: 'NY' }, { EIN, NAME: FILED, CITY: 'Boulder', STATE: 'CO' }, { EIN: '846000003', NAME: 'Harbor Grace Evangelical Preschool', CITY: 'Boulder', STATE: 'CO' }];
const second: Record<string, string> = { [EIN]: 'HARBOR GRACE CHURCH', '846000003': 'Little Harbor' };
const entry = (authority: string, number: string, name: string, city: string, state: string) => ({ authority, number, name, type: 'Nonprofit corporation', status: 'Good Standing', city, state, formed: '1991-10-23', agent: '', people: [], url: 'https://registers.example.org/' + number });
const read = (local = true) => async (a: Record<string, string>): Promise<any> => {
  const base = { source: a.source, label: a.source, url: 'https://registers.example.org/', observedAt: at, outcome: 'ok', rows: [] as object[], record: null as object | null };
  if (a.source === 'nonprofit-search') return { ...base, rows: irs.filter(r => (local || r.STATE !== 'CO') && (a.state ? r.STATE === a.state : r.STATE !== 'CO')) };
  if (a.source === 'propublica-nonprofit-explorer') { const r = irs.find(x => x.EIN === a.ein)!; return { ...base, record: { organization: { name: r.NAME, city: r.CITY, state: r.STATE, sort_name: second[a.ein!] ?? null } } }; }
  if (a.source === 'state-business-register') return { ...base, rows: a.state === 'CO' && a.name === FILED ? [entry('RA000599', '19911000001', FILED.toUpperCase(), 'Boulder', 'CO')] : a.state === 'NY' && a.name === NAME ? [entry('RA000628', '1000002', NAME, 'Elmira', 'NY')] : [] };
  return { ...base, outcome: 'not_found_in_source' };
};
const lead = { id: 'SX-1', name: NAME, city: 'Boulder, Erie & Thornton, CO', state: '', website: 'https://harborgrace.example.org/', mission: '', ein: '', registration: null, contacts: [], sites: [], evidence: [], topics: [], notes: '', source: 'Test', status: 'Listed', updatedAt: at } as unknown as LeadRow;

it('reads a city and state written in one line', () => {
  expect(splitPlace('Boulder, Erie & Thornton, CO', '')).toEqual({ city: 'Boulder, Erie & Thornton', state: 'CO' });
  for (const [text, city, state] of [['Boulder, Colorado', 'Boulder', 'CO'], ['Boulder CO', 'Boulder', 'CO'], ['Washington, DC', 'Washington', 'DC'], ['Grand Junction', 'Grand Junction', ''], ['Oregon', 'Oregon', ''], ['Boulder, Erie', 'Boulder, Erie', '']]) expect(splitPlace(text, '')).toEqual({ city, state });
  // A state that was given is never replaced.
  expect(splitPlace('Vancouver, WA', 'OR')).toEqual({ city: 'Vancouver, WA', state: 'OR' });
  expect(towns('Boulder, Erie & Thornton')).toEqual(['Boulder', 'Erie', 'Thornton']);
  expect(leadFields({ ...lead, city: 'Boulder, CO' })).toMatchObject({ city: 'Boulder', state: 'CO' });
});
it('finds the one that files under a longer name, in its own town, with both numbers', async () => {
  const [best] = compare(lead, [], await findMatches(want(lead, { states: [] }), { read: read() as never }));
  expect(best).toMatchObject({ ein: '84-6000001', registration: 'RA000599:19911000001', alias: NAME, fit: 'likely' });
  expect(best!.signals.find(s => s.key === 'name')).toMatchObject({ agrees: 'yes', theirs: `${FILED}, also ${NAME}` });
  expect(best!.signals.find(s => s.key === 'place')!.agrees).toBe('yes');
});
it('puts it first and chosen in the popup', async () => {
  const { groups } = await findRecords(parseClues({ name: NAME, city: lead.city })!, { read: read(), listed: async () => true } as never);
  expect(groups.filter(g => g.fits).map(g => [g.ein, g.main])).toEqual([['84-6000001', 'business|CO|19911000001']]);
});
it('leaves out a namesake in another state, and says so when there is nothing else', async () => {
  const open = async (local: boolean) => { let held = lead; const turns: any[] = [];
    const deps = { read: async () => held, record: async (a: object) => ({ savedLead: held = { ...held, ...leadFields({ ...held, ...a }, held as never) } as LeadRow }), mark: async () => {}, research: async () => {}, ask: async () => ({ text: '' }), claim: async () => async () => {}, model: null, now: Date.now, match: (w: never, key: string) => findMatches(w, { read: read(local) as never }, key),
      discussion: { read: async () => turns, keep: async (entries: object[]) => { turns.push({ at: new Date().toISOString(), by: 'v', mine: true, entries: JSON.parse(JSON.stringify(entries)) }); } } } as unknown as UpdateDeps;
    const send = (m: object) => runUpdate({ lead: 'SX-1', ...m } as never, deps);
    return { send, card: (await send({ do: 'match' })).cards.find(c => c.step === 'identity')!, row: () => held }; };
  const { send, card, row } = await open(true);
  expect(card.matches!.map(m => m.ein)).toEqual(['84-6000001']);
  expect(card.text).toContain('This is probably ' + FILED);
  await send({ do: 'accept', items: card.matches![0]!.items });
  expect(row()).toMatchObject({ ein: '84-6000001', registration: { number: '19911000001' }, city: 'Boulder, Erie & Thornton', state: 'CO' });
  expect((await open(false)).card.text).toContain('but it is not in Colorado. They may file under another name.');
});
