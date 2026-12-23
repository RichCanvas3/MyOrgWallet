// Checks for a funder: which entries are taken to be the organization, what is read from its return, and which colour follows.
import { describe, expect, it } from 'vitest';
import { governanceOf, readChecks, type CheckTools } from '../../src/assistant/update-checks.js';
import { parseUpdate, runUpdate, type UpdateDeps } from '../../src/assistant/update-organization.js';
import { namedSection } from '../../src/assistant/update-intent.js';
import { alertsOf, alertsSaid, mergeChecks, readStanding, validChecks, type Checks } from '../../../sos-lookup-mcp/src/profile/organization-alerts.js';
import type { Finances } from '../../../sos-lookup-mcp/src/profile/organization-finances.js';
import { REGISTERS } from '../../../sos-lookup-mcp/src/profile/registers.js';
import type { DiscussionTurn } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';

const NOW = Date.parse('2026-12-16T12:00:00Z'), at = new Date(NOW).toISOString(), EIN = '12-3456789', name = 'Harbor Lane Alliance';
const lead = (more = {}) => ({ id: 'SX-1', name, status: 'Listed', city: 'San Antonio', state: 'TX', ein: EIN, registration: null, website: '', topics: [], touches: [], contacts: [], updatedAt: at, at, research: [], ...more }) as unknown as LeadRow;
const entry = (authority: string, status: string, more = {}) => ({ authority, number: 'N' + authority.slice(-3), name: name.toUpperCase(), type: '', status, city: 'San Antonio', state: 'TX', formed: '', agent: '', people: [], url: 'https://registers.example.org/' + authority, ...more });
const charity = (status: string, more = {}) => ({ registry: 'Charity registry', number: '77', name, ein: '', registerNumber: '', status, maySolicit: null, city: 'San Antonio', asOf: '2026-12-01', url: 'https://registers.example.org/charity', ...more });
const XML = `<Return><EIN>123456789</EIN><VotingMembersGoverningBodyCnt>12</VotingMembersGoverningBodyCnt><VotingMembersIndependentCnt>9</VotingMembersIndependentCnt><FamilyOrBusinessRlnInd>true</FamilyOrBusinessRlnInd><MaterialDiversionOrMisuseInd>false</MaterialDiversionOrMisuseInd><FSAuditedInd>1</FSAuditedInd>
<Form990PartVIISectionAGrp><PersonNm>IVO MARSH</PersonNm><TitleTxt>CHAIRMAN</TitleTxt><ReportableCompFromOrgAmt>0</ReportableCompFromOrgAmt><ReportableCompFromRltdOrgAmt>846517</ReportableCompFromRltdOrgAmt></Form990PartVIISectionAGrp></Return>`;
const answers: Record<string, object> = {
  TX: { rows: [entry('RA000637', 'Active')], registeredElsewhere: [entry('RA000599', 'Withdrawn', { name: name + ', Colorado Authority Relinquished June 21, 2023' }), entry('RA000628', 'Active', { city: '', formedIn: 'TX' })] },
  FL: { rows: [entry('RA000603', 'Inactive', { ein: '123456789', name: name + ' Corporation', type: 'Foreign profit corporation' }), entry('RA000603', 'Dissolved', { number: 'X1', ein: '999999999' }), entry('RA000603', 'Dissolved', { number: 'X2', city: 'Tampa' })] },
  CA: { charities: [charity('Delinquent', { ein: '123456789', maySolicit: false })] }, WV: { charities: [charity('Expired')] }, CT: { charities: [charity('Inactive', { city: 'Hartford' })] } };
const tools = (more: Partial<CheckTools> = {}, down: string[] = []): CheckTools => ({ listed: async () => true, filing: async () => XML,
  read: async (a: Record<string, unknown>) => ({ outcome: down.includes(String(a.state)) ? 'source_unavailable' : 'ok', observedAt: at, rows: [], source: '', label: '', url: 'https://returns.s3.amazonaws.com/a_public.xml', record: a.source === 'irs-form-990' ? { name, city: 'San Antonio', state: 'TX', period: '2022-08-31' } : null, ...answers[String(a.state)] }) as never, ...more });
const money = (revenue: [string, number][], more: Partial<Finances> = {}): Finances => ({ ein: EIN, at, years: revenue.map(([period, n]) => ({ period, revenue: n, expenses: n, netAssets: n })), audits: [], sources: [{ label: 'Tax returns and IRS summary', url: 'https://projects.propublica.org/x', observedAt: at }], silent: [], ...more });
const stateName = (code: string) => Object.values(REGISTERS).find(r => r.state === code)?.name ?? code;
const judge = (finances: Finances | null, checks: Checks | null, more = {}) => alertsOf({ finances, checks, now: NOW, stateName, ...more });
const steady: [string, number][] = [['2025-08', 1_000_000], ['2024-08', 950_000], ['2023-08', 980_000]];

describe('the same name in several states', () => {
  it('takes an entry by number, or by name and place, and leaves out everyone else', async () => {
    const c = await readChecks(lead(), EIN, tools(), NOW);
    expect(validChecks(c)).toBe(true);
    expect(c.standings.map(s => [s.state, s.kind, s.ok, s.how, !!s.home])).toEqual([['TX', 'business', 'good', 'place', true], ['CA', 'charity', 'barred', 'number', false], ['CO', 'business', 'lapsed', 'place', false], ['FL', 'business', 'lapsed', 'number', false], ['NY', 'business', 'good', 'place', false], ['WV', 'charity', 'lapsed', 'place', false]]);
  });
  it('says who bars it in red, gathers the rest in one yellow alert, and keeps its home standing apart', async () => {
    const a = judge(money(steady), await readChecks(lead(), EIN, tools(), NOW)), ids = a.items.map(i => i.level + ':' + i.id);
    expect(a.level).toBe('red');
    expect(ids.slice(0, 3)).toEqual(['red:barred', 'yellow:lapsed', 'yellow:profit']);
    expect(a.items[1]!.detail).toContain('Colorado (withdrawn), Florida (inactive) and West Virginia (charity registry, expired)');
    expect(a.passed).toContain('Active on the register of its home state, Texas');
  });
  it('is red when its own state ended it, even when another state still lists it', () => {
    const home = { state: 'TX', registry: 'Texas', kind: 'business' as const, number: '1', name, status: 'Voluntarily Dissolved', ok: 'lapsed' as const, how: 'number' as const, home: true as const, url: 'https://a.example.org', observedAt: at };
    expect(judge(null, { ein: EIN, at, standings: [home], press: [], states: ['TX'], silent: [] }).items[0]).toMatchObject({ id: 'home', level: 'red' });
  });
  it('reads each register’s own word', () => {
    expect(['Active', 'Inactive', 'Not in compliance', 'Exists', 'Expired', 'Inactive · Due to non-renewal of credential', 'Required to File', ''].map(s => readStanding(s))).toEqual(['good', 'lapsed', 'lapsed', 'good', 'lapsed', 'lapsed', 'unknown', 'unknown']);
    expect(readStanding('Delinquent', false)).toBe('barred');
  });
  it('does not pass over registers that did not answer', async () => {
    const all = ['TX', 'CA', 'CO', 'FL', 'WV', 'CT', 'AK', 'ID', 'IA', 'KS'], c = await readChecks(lead(), EIN, tools({}, all), NOW);
    expect(c.silent).toContain('the state registers');
    expect(judge(money(steady), { ...c, governance: undefined }).level).toBeUndefined();
    const before = await readChecks(lead(), EIN, tools(), NOW);
    expect(mergeChecks(before, c).standings.length).toBe(before.standings.length);
    expect(mergeChecks({ ...before, ein: '99-9999999' }, c).standings).toEqual([]);
  });
});

describe('money and how it is run', () => {
  const none: Checks = { ein: EIN, at, standings: [], press: [], states: [], silent: [] };
  it('is red for a collapse, yellow for a fall, and quiet when steady', () => {
    const big = judge(money([['2025-08', 28_600_000], ['2024-08', 34_700_000], ['2022-08', 2_661_000_000], ['2021-08', 4_436_000_000], ['2020-08', 873_000_000]]), none).items.find(i => i.id === 'revenue')!;
    expect(big).toMatchObject({ level: 'red', title: 'Revenue fell 99% from its 2021 peak' });
    expect(big.detail).toContain('The year before the peak it was $873M');
    expect(judge(money([['2025-06', 700_000], ['2024-06', 1_000_000]]), none).items.find(i => i.id === 'revenue')).toMatchObject({ level: 'yellow' });
    expect(judge(money(steady), none).items).toEqual([]);
  });
  it('flags what an audit found, debts, losses and old figures', () => {
    const f = money([['2022-06', 1_000_000], ['2021-06', 1_000_000]]);
    f.years = f.years.map(y => ({ ...y, expenses: 1_200_000, netAssets: -50_000 }));
    f.audits = [{ id: '2022-x', period: '2022-06', url: 'https://app.fac.gov/a', clean: false, concerns: ['a serious breach of grant rules'], programs: [] }];
    expect(judge(f, none).items.map(i => i.level + ':' + i.id)).toEqual(expect.arrayContaining(['red:owes', 'yellow:deficit', 'red:stale', 'red:audit-breach', 'red:audit-opinion']));
  });
  it('reads its own answers on the return, and leaves an unanswered one out', async () => {
    const g = governanceOf(XML, '2022-08', 'https://returns.s3.amazonaws.com/a.xml');
    expect(g).toMatchObject({ voting: 12, independent: 9, ties: true, diversion: false, audited: true, pay: [{ name: 'Ivo Marsh', related: 846517 }] });
    expect('conflictPolicy' in g).toBe(false);
    expect(judge(money(steady), { ...none, governance: g }).items.map(i => i.id)).toEqual(['ties', 'related-pay']);
  });
  it('is green only when the checks answered and nothing stood out', async () => {
    const standing = { state: 'TX', registry: 'Texas', kind: 'business' as const, number: '1', name, status: 'Active', ok: 'good' as const, how: 'number' as const, home: true as const, url: 'https://a.example.org', observedAt: at };
    expect(judge(money(steady), { ...none, standings: [standing], exempt: true }).level).toBe('green');
    expect(judge(money(steady), { ...none, standings: [standing], silent: ['web search'] }).level).toBeUndefined();
    expect(judge(null, null).level).toBeUndefined();
    expect(judge(money(steady), none, { namesakes: [{ name, ein: '98-7654321', place: 'Tampa, FL', url: 'https://projects.propublica.org/y' }] }).items[0]).toMatchObject({ id: 'namesake', level: 'yellow' });
  });
});

describe('reports on the web', () => {
  const hit = (n: string, snippet: string) => ({ title: `${name} news ${n}`, url: `https://${n}.example.com/a`, snippet });
  const hits = [hit('one', `The state sued ${name} over unpaid wages in 2024.`), hit('two', `${name} helps families who are victims of fraud.`), hit('three', `${name} was investigated by the state in 2019.`), { title: 'Other group', url: 'https://four.example.com/a', snippet: 'Another charity was sued.' }];
  const says = (reports: object[], page = async (_: string): Promise<string | null> => null) => tools({ find: async () => ({ status: 'ok', hits }), page, model: { name: 'm', read: async () => ({ value: { reports }, tokensIn: 0, tokensOut: 0 }) } });
  it('keeps only words that stand in the result, and only yellow', async () => {
    const c = await readChecks(lead(), EIN, says([{ result: 0, same: true, kind: 'Lawsuit', quote: `The state sued ${name} over unpaid wages` }, { result: 2, same: true, kind: 'Government investigation', quote: 'It was shut down by the state in 2019.' }, { result: 2, same: false, kind: 'Government investigation', quote: `${name} was investigated by the state` }, { result: 9, same: true, kind: 'Lawsuit', quote: 'Another charity was sued by someone.' }]), NOW);
    expect(c.press.map(p => p.kind)).toEqual(['Lawsuit']);
    expect(judge(null, c).items.find(i => i.id === 'press-0')).toMatchObject({ level: 'yellow', group: 'Reported elsewhere', detail: expect.stringContaining('has not been confirmed') });
  });
  it('drops a page that opens and does not name it, and any accusation against a person', async () => {
    const report = { result: 0, same: true, kind: 'Lawsuit', quote: `The state sued ${name} over unpaid wages` };
    expect((await readChecks(lead(), EIN, says([report], async () => '<p>Nothing here</p>'), NOW)).press).toEqual([]);
    hits[2]!.snippet = `A director of ${name} was arrested in 2019.`;
    expect((await readChecks(lead(), EIN, says([{ ...report, result: 2, quote: hits[2]!.snippet }]), NOW)).press).toEqual([]);
  });
  it('sends only the public name', async () => {
    const asked: string[] = [];
    await readChecks(lead({ notes: 'Private word', contacts: [{ name: 'Jane Private' }] }), EIN, tools({ find: async q => { asked.push(q); return { status: 'empty', hits: [] }; }, model: { name: 'm', read: async () => ({ value: {}, tokensIn: 0, tokensOut: 0 }) } }), NOW);
    expect(asked.join(' ')).not.toMatch(/Private|Jane/);
  });
});

describe('its home page', () => {
  const site = 'https://www.harborlane.example.org/', words = `Harbor Lane Alliance served families for ninety years. In 2023 Harbor Lane Alliance announced that losses required it to cease operations. On March 7, 2024, Harbor Lane Alliance filed a voluntary petition in the United States Bankruptcy Court.`;
  const open = (body: string, value: object | null = null, outcome = 'ok') => tools({ visit: async url => ({ outcome, body, url }), ...(value && { model: { name: 'm', read: async () => ({ value, tokensIn: 0, tokensOut: 0 }) } }) });
  const run = async (t: CheckTools) => { const c = await readChecks(lead({ website: site }), EIN, t, NOW); expect(validChecks(c)).toBe(true); return { c, a: judge(null, c) }; };
  const own = (a: ReturnType<typeof judge>) => a.items.filter(i => i.group === 'Its own website').map(i => i.level + ':' + i.id);
  it('is red for a closing or a bankruptcy it announces, first of all alerts, also when no model answers', async () => {
    for (const value of [null, { theirs: true, notices: [] }, { theirs: true, notices: [{ kind: 'Bankruptcy', quote: 'On March 7, 2024, Harbor Lane Alliance filed a voluntary petition in the United States Bankruptcy Court.' }] }]) {
      const { a } = await run(open(`<title>Harbor Lane Alliance</title><p>${words}</p>`, value));
      expect(a.items.slice(0, 2).map(i => i.id).sort()).toEqual(['bankrupt', 'closed']);
      expect(a.items[0]!.sources[0]!.url).toBe(site);
    }
  });
  it('keeps only words that stand on the page, and passes a page with none', async () => {
    const page = `<title>Harbor Lane Alliance</title><p>We help families who went through bankruptcy find a home. Join our spring dinner.</p>`;
    const { a } = await run(open(page, { theirs: true, notices: [{ kind: 'Bankruptcy', quote: 'We have filed for bankruptcy this year.' }, { kind: 'Made up', quote: 'Join our spring dinner.' }] }));
    expect(own(a)).toEqual([]);
    expect(a.passed).toContain('Its home page opens, and reports no closing or bankruptcy');
  });
  it('says when it does not open, is somebody else’s, or could not be read', async () => {
    expect(own((await run(open('', null, 'source_unavailable'))).a)).toEqual(['yellow:site']);
    expect(own((await run(open('<title>Best casino slots</title><p>Play the best slots online today with a large welcome bonus for everyone.</p>', { theirs: false, notices: [] }))).a)).toEqual(['red:strange']);
    const { c, a } = await run(open('<title>Home</title><div id=app></div>', { theirs: true, notices: [] }));
    expect([c.silent.includes('a reading of its home page'), own(a), a.passed.some(p => /home page/.test(p))]).toEqual([true, [], false]);
  });
  it('asks first about an ending that two separate pages report', () => {
    const c: Checks = { ein: EIN, at, standings: [], press: ['one', 'two'].map(n => ({ kind: 'Bankruptcy', quote: `${name} filed for bankruptcy.`, title: n, url: `https://${n}.example.com/a`, observedAt: at })), states: [], silent: [] };
    expect(judge(null, c).items.map(i => i.level + ':' + i.id)).toEqual(['red:ending']);
    expect(judge(null, { ...c, press: c.press.slice(1) }).items.map(i => i.level + ':' + i.id)).toEqual(['yellow:ending']);
  });
});

describe('in the assistant', () => {
  const setup = () => {
    const turns: DiscussionTurn[] = []; let checks: Checks | null = null, runs = 0;
    const deps = { read: async () => lead(), now: () => NOW, claim: async () => async () => {}, discussion: { read: async () => ({ turns, checks }), keep: async (entries: { checks?: Checks }[]) => { checks = entries.find(e => e.checks)?.checks ?? checks; turns.push({ at, by: 'v', mine: true, entries: entries as never }); } }, checks: async (row: LeadRow, ein: string) => { runs++; return readChecks(row, ein, tools(), NOW); }, model: null } as unknown as UpdateDeps;
    return { send: (o: object, text?: string) => runUpdate(parseUpdate({ lead: 'SX-1', do: 'open', ...o }, text), deps), runs: () => runs };
  };
  it('runs ahead once, keeps what it read, and answers “red flags”', async () => {
    const { send, runs } = setup();
    expect((await send({})).ahead.some(a => a.purpose === 'Checks')).toBe(true);
    const ran = await send({ do: 'checks' });
    expect(ran).toMatchObject({ ran: 'Checks', alerts: { level: 'red' }, looked: expect.stringContaining('1 red alert') });
    const back = await send({});
    expect([back.alerts!.level, back.ahead.some(a => a.purpose === 'Checks')]).toEqual(['red', false]);
    await send({ do: 'checks' });
    expect(runs()).toBe(1);
    expect((await send({ do: 'checks', again: true })).cards[0]).toMatchObject({ id: 'at:alerts', text: alertsSaid(back.alerts!) });
    for (const w of ['alerts', 'show me the red flags', 'risks', 'due diligence']) expect(namedSection(w)).toBe('alerts');
  });
  it('asks for a tax ID first', async () => {
    const deps = { read: async () => lead({ ein: '' }), now: () => NOW, checks: async () => { throw new Error('never'); }, discussion: { read: async () => [], keep: async () => {} }, model: null } as unknown as UpdateDeps;
    const reply = await runUpdate(parseUpdate({ lead: 'SX-1', do: 'checks' }), deps);
    expect(reply.note).toContain('tax ID');
  });
});

describe('numbers kept on the record', () => {
  it('takes an earlier tax ID and a charity number as its own', async () => {
    const before = await readChecks(lead(), EIN, tools(), NOW);
    const after = await readChecks(lead({ otherIds: [{ kind: 'ein', number: '99-9999999', state: 'FL' }, { kind: 'charity', number: '77', state: 'CT' }] }), EIN, tools(), NOW);
    expect(before.standings.some(s => s.state === 'CT')).toBe(false);
    expect(after.standings.find(s => s.state === 'CT')).toMatchObject({ how: 'number' });
    expect(after.standings.filter(s => s.state === 'FL').length).toBe(before.standings.filter(s => s.state === 'FL').length + 1);
  });
});
