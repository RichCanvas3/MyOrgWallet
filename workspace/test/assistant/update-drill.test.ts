// Digging for answers: who an organization is in any state, how to reach its leaders, and one question at a time. No network or live data.
import { describe, expect, it } from 'vitest';
import { commonName, registeredName, type Dossier, type Seed } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { acceptResearch } from './store';
import type { ReadingModel, ReadRequest } from '../../src/assistant/claude.js';
import type { Env } from '../../src/assistant/env.js';
import { addFiledReturn, nationwideResearch } from '../../src/assistant/nationwide-registers.js';
import { checkAnswer, organizationBrief, pageText, siteLinks, type BriefInput, type Evidence } from '../../src/assistant/organization-brief.js';
import { runResearch } from '../../src/assistant/organization-research.js';
import { agenda, collect, type LeadRow } from '../../src/assistant/update-agenda.js';
import { drill } from '../../src/assistant/update-drill.js';
import { searchServer } from './mcps.js';

const at = '2026-12-15T00:00:00.000Z';
const seed = (more: Partial<Seed> = {}): Seed => ({ id: 'SX-1/1', name: 'Harbor Light Alliance', state: null, city: null, website: null, topics: [], ein: null, registration: null, documentId: null, purpose: 'Everything', version: 'v', ...more }) as Seed;
const listed = [{ EIN: '123456789', NAME: 'HARBOR LIGHT ALLIANCE INC', CITY: 'BUFFALO', STATE: 'NY', NTEE_CD: 'P30', SUBSECTION: '3' }, { EIN: '987654321', NAME: 'HARBOR LIGHT ALLIANCE', CITY: 'TAMPA', STATE: 'FL', NTEE_CD: '', SUBSECTION: '3' }];
const entry = { authority: 'RA000628', number: '7654321', name: 'HARBOR LIGHT ALLIANCE, INC.', type: 'Not-for-profit', status: 'Active', city: 'Buffalo', state: 'NY', formed: '2009-04-02', agent: '', people: [], url: 'https://data.ny.gov/resource/n9v6-gdp6.json?dos_id=7654321' };
const filed = { name: 'HARBOR LIGHT ALLIANCE INC', city: 'BUFFALO', state: 'NY', phone: '7165550142', website: 'WWW.HARBORLIGHT.ORG', mission: 'HARBOR LIGHT ALLIANCE HOUSES YOUNG PEOPLE IN BUFFALO.', principalOfficer: '', form: '990', period: '2023-12-31', formed: '2009',
  people: [{ name: 'MIRA STONE', role: 'EXECUTIVE DIRECTOR', former: false }, { name: 'EVA PARK', role: 'PRESIDENT', former: true }], programs: ['HOUSED 40 YOUNG PEOPLE.'] };
/** The SOS Lookup MCP, answering each public source from a table. */
const lookup = (more: Record<string, (a: Record<string, string>) => object> = {}, asked: Record<string, string>[] = []) => ({ fetch: async (_: unknown, init?: RequestInit) => {
  const args = JSON.parse(String(init!.body)).params.arguments as Record<string, string>;
  asked.push(args);
  const answers: typeof more = {
    'nonprofit-search': a => ({ rows: listed.filter(r => !a.state || r.STATE === a.state), url: 'https://projects.propublica.org/nonprofits/api/v2/search.json?q=harbor' }),
    'propublica-nonprofit-explorer': a => ({ record: { organization: { ein: Number(a.ein), name: 'Harbor Light Alliance Inc', city: 'Buffalo', state: 'NY', subsection_code: 3, ntee_code: 'P30', ruling_date: '2010-02-01', tax_period: '2023-12-01' }, filings_with_data: [{ tax_prd: 202312, totrevenue: 500000, totfuncexpns: 400000 }] }, url: 'https://projects.propublica.org/nonprofits/api/v2/organizations/' + a.ein + '.json' }),
    'irs-form-990': () => ({ record: filed, date: '2023-12-31', url: 'https://gt990datalake-rawdata.s3.amazonaws.com/EfileData/XmlFiles/1_public.xml' }),
    'state-business-register': a => ({ rows: a.state === 'NY' ? [entry] : [], url: 'https://data.ny.gov/resource/n9v6-gdp6.json' }), ...more };
  const found = answers[args.source!]?.(args);
  return Response.json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { source: args.source, label: args.source, observedAt: at, outcome: found ? 'ok' : 'not_found_in_source', rows: [], url: 'https://example.org/none', ...found } } });
} }) as Env['SOS_LOOKUP_MCP'];
const envOf = (more = {}, asked: Record<string, string>[] = []) => ({ SOS_LOOKUP_MCP: lookup(more, asked) }) as Env;
const labels = (r: { findings: { label: string; value: string }[] }, l: string) => r.findings.filter(f => f.label === l).map(f => f.value);

describe('who it is, in any state', () => {
  it('matches a name in the place given, and adds the register and the organization’s own return', async () => {
    const s = seed({ city: 'Buffalo', state: 'NY' }), out = await nationwideResearch(envOf(), s);
    await addFiledReturn(envOf(), out, s, fetch);
    expect(out).toMatchObject({ resolved: true, identifiers: { ein: '12-3456789', register: 'RA000628:7654321' } });
    expect(labels(out, 'Filed purpose')).toEqual(['Harbor Light Alliance houses young people in Buffalo.']);
    expect(out.people).toMatchObject([{ name: 'Mira Stone', role: 'Executive Director', date: '2023-12-31' }]);
    expect(labels(out, 'Past role')).toEqual(['Eva Park · President · 2023']);
    expect(out.channels).toMatchObject([{ phone: '716-555-0142' }]);
  });
  it('offers the organizations a bare name may be, and states nothing about any of them', async () => {
    const out = await nationwideResearch(envOf(), seed());
    expect(out.resolved).toBe(false);
    expect(labels(out, 'Possible identity')).toEqual(['Harbor Light Alliance Inc · Buffalo, NY · EIN 12-3456789', 'Harbor Light Alliance · Tampa, FL · EIN 98-7654321']);
    expect(out.findings).toHaveLength(2);
    expect(out.people).toEqual([]);
  });
  it('asks which is wrong when the EIN belongs to another name', async () => {
    const out = await nationwideResearch(envOf({ 'propublica-nonprofit-explorer': () => ({ record: { organization: { name: 'Desert Bloom Fund', state: 'AZ' } }, url: 'https://projects.propublica.org/x.json' }) }), seed({ ein: '11-1111111' }));
    expect(out.resolved).toBe(false);
    expect(out.sources).toMatchObject([{ outcome: 'ambiguous_match' }]);
    expect(out.questions[0]).toContain('Desert Bloom Fund in AZ');
  });
  it('names the page to search when a state refuses automation, and keeps charity standing apart from the register', async () => {
    const california = { outcome: 'access_required', rows: [], register: { name: 'California', access: 'by hand', why: 'The state’s site refuses automated requests.', searchPage: 'https://bizfileonline.sos.ca.gov/search/business' } };
    const s = seed({ city: 'Buffalo', state: 'NY' }), out = await nationwideResearch(envOf({ 'state-business-register': () => california }), s);
    expect(out).toMatchObject({ resolved: true, identifiers: { ein: '12-3456789' } });
    expect(out.identifiers.register).toBeUndefined();
    expect(out.sources.find(x => x.id === 'state-register')).toMatchObject({ outcome: 'access_required', url: california.register.searchPage });
    const charity = { registry: 'California Attorney General, Registry of Charities', number: 'CT0269945', name: 'HARBOR LIGHT ALLIANCE', ein: '123456789', registerNumber: '4301724', status: 'Delinquent', maySolicit: false, city: 'Fresno', asOf: '2026-12-03', url: 'https://ca-rcf.evokeplatform.com/app/publicPortal/verification' };
    const listedThere = { outcome: 'ok', url: california.register.searchPage, register: california.register, rows: [{ ...entry, authority: 'RA000598', number: '4301724', status: '' }], charities: [{ ...charity, ein: '555555555', registerNumber: '1' }, charity] };
    const more = await nationwideResearch(envOf({ 'state-business-register': () => listedThere }), s);
    expect(labels(more, 'State registration')).toEqual(['RA000598:4301724']);
    expect(labels(more, 'Register status')).toEqual([]);
    expect(labels(more, 'Charity standing')).toEqual(['Delinquent · charity number CT0269945 · may not ask for donations']);
    // South Carolina prints no EIN, so the name and the city must both agree. Its words are kept as they are.
    const carolina = { ...charity, ein: '', registerNumber: '', number: 'P63494', status: 'Not in compliance', maySolicit: null };
    for (const [place, found] of [['Buffalo', ['Not in compliance · charity number P63494']], ['Albany', []]] as const)
      expect(labels(await nationwideResearch(envOf({ 'state-business-register': () => ({ ...california, charities: [{ ...carolina, city: place }] }) }), s), 'Charity standing')).toEqual(found);
    const alert = agenda(row({ research: [{ ...more, id: 'c', at: fresh, by: 'v', purpose: 'Everything', summary: 'x', coverage: [] }] }), { now }).cards.find(c => c.kind === 'alert')!;
    expect(alert.text).toBe('The state’s charity registry says this organization may not ask for donations.');
    expect(alert.mark).toBeUndefined();
  });
  it('reports a registration in another state as that state’s, matched by EIN or by name and city', async () => {
    const there = { ...entry, authority: 'RA000599', number: '20041170004', status: 'Good Standing', url: 'https://www.sos.state.co.us/' };
    const read = async (rows: object[]) => nationwideResearch(envOf({ 'state-business-register': () => ({ outcome: 'access_required', rows: [], registeredElsewhere: rows }) }), seed({ city: 'Buffalo', state: 'NY' }));
    const out = await read([there, { ...there, authority: 'RA000603', number: 'F03000003158', city: 'Miami', ein: '123456789', status: 'Active' }, { ...there, number: '1', city: 'Denver' }, { ...there, number: '2', ein: '555555555' }]);
    expect(labels(out, 'Registered in another state')).toEqual(['Colorado 20041170004 · Good Standing', 'Florida F03000003158 · Active']);
    expect(out.identifiers.register).toBeUndefined();
    expect(labels(out, 'Register status')).toEqual([]);
  });
  it('takes an EIN the register prints', async () => {
    const out = await nationwideResearch(envOf({ 'nonprofit-search': () => ({ rows: [] }), 'state-business-register': () => ({ rows: [{ ...entry, authority: 'RA000603', number: 'N12345678901', state: 'FL', city: 'Miami', ein: '591234567' }], url: 'https://search.sunbiz.org/' }) }), seed({ state: 'FL', city: 'Miami' }));
    expect(out).toMatchObject({ resolved: true, identifiers: { ein: '59-1234567', register: 'RA000603:N12345678901' } });
  });
  it('looks a chosen register entry up by its number, and never offers the choice again', async () => {
    const asked: Record<string, string>[] = [], registration = { authority: 'RA000628', number: '7654321' };
    const out = await nationwideResearch(envOf({ 'nonprofit-search': () => ({ rows: [] }) }, asked), seed({ registration }));
    expect(asked[0]).toMatchObject({ state: 'NY', number: '7654321' });
    expect(out).toMatchObject({ resolved: true, identifiers: { register: 'RA000628:7654321' } });
    const gone = await nationwideResearch(envOf({ 'state-business-register': () => ({ rows: [] }) }), seed({ registration }));
    expect(labels(gone, 'Possible identity')).toEqual([]);
  });
});

const nothing = { identity: [], fields: [], topics: [], people: [], programs: [], partners: [], overview: [], contacts: [], notices: [], answer: [], questions: [], searches: [], open: [] };
// One scripted answer is one turn: the two parts of the form are asked at once and read the same answer.
const scripted = (answers: object[], asked: ReadRequest[] = []): ReadingModel => { let turn: object | undefined = {}; return { name: 'test', read: async r => { const first = 'identity' in (r.schema.properties as object); if (first) { asked.push(r); turn = answers.shift(); } return { value: { ...nothing, ...turn }, tokensIn: first ? 1 : 0, tokensOut: first ? 1 : 0 }; } }; };
const grounds = { status: '', memory: [], topics: [] };
const input: BriefInput = { name: 'Harbor Light Alliance', city: 'Buffalo', state: 'NY', purpose: 'Governance', known: [], missing: ['people', 'contact'], grounds, hits: [], website: 'https://harborlight.org/' };
const HOME = '<title>Harbor Light Alliance</title><p>Harbor Light Alliance houses young people.</p><a href="/who/crew">Our crew</a><a href="https://elsewhere.org/team">Team</a>';
const CREW = '<title>Crew</title><p>Mira Stone, Executive Director <a href="mailto:mira@harborlight.org">Email Mira</a></p><p>Office <a href="mailto:info@harborlight.org">write to us</a></p>';

describe('the drill', () => {
  it('keeps an address hidden behind a link, and lists only the same site’s pages', () => {
    expect(pageText(CREW).text).toContain('Email Mira mira@harborlight.org');
    expect(siteLinks(HOME, 'https://harborlight.org/')).toEqual([{ text: 'Our crew', url: 'https://harborlight.org/who/crew' }]);
  });
  it('opens the page the model picks from its list and comes back with the leader and their address', async () => {
    const asked: ReadRequest[] = [], opened: string[] = [];
    const found = await organizationBrief(input, { search: async () => ({ status: 'ok', hits: [] }), page: async url => { opened.push(url); return url.endsWith('.org/') ? { outcome: 'ok', body: HOME } : url.endsWith('/who/crew') ? { outcome: 'ok', body: CREW } : { outcome: 'not_found_in_source', body: '' }; } },
      scripted([{ identity: [{ evidence: 'e1', match: 'same', why: '' }], open: ['l1', 'https://evil.example/'] },
        { identity: [{ evidence: 'e2', match: 'same', why: '' }], people: [{ name: 'Mira Stone', role: 'Executive Director', current: 'current', evidence: 'e2', quote: 'Mira Stone, Executive Director' }],
          contacts: [{ person: 'Mira Stone', email: 'mira@harborlight.org', phone: '', evidence: 'e2', quote: 'Mira Stone, Executive Director Email Mira mira@harborlight.org' },
            { person: 'Mira Stone', email: 'mstone@harborlight.org', phone: '', evidence: 'e2', quote: 'Mira Stone, Executive Director' }] }], asked), Date.now() + 60_000);
    expect(opened).toContain('https://harborlight.org/who/crew');
    expect(opened.some(u => u.includes('evil') || u.includes('elsewhere'))).toBe(false);
    expect(asked).toHaveLength(2);
    expect(found!.contacts).toMatchObject([{ name: 'Mira Stone', email: 'mira@harborlight.org' }]);
  });
  it('keeps a closure only when the page says it of this organization', () => {
    const evidence: Evidence[] = [{ id: 'e1', kind: 'page', title: 'Local news', url: 'https://news.example.org/a', observedAt: at, text: 'Harbor Light Alliance was dissolved in March. Another group moved in.' }];
    const read = (quote: string) => checkAnswer({ ...nothing, identity: [{ evidence: 'e1', match: 'same', why: '' }], notices: [{ kind: 'dissolved', evidence: 'e1', quote }] }, input, evidence).notices;
    expect(read('Harbor Light Alliance was dissolved in March.')).toMatchObject([{ kind: 'dissolved' }]);
    expect(read('Another group moved in.')).toEqual([]);
  });
});

const row = (more: object = {}) => ({ id: 'SX-1/1', name: 'Harbor Light Alliance', status: 'Listed', city: '', state: '', website: '', mission: '', ein: '', topics: [], registration: null, contacts: [], research: [], updatedAt: at, at, ...more }) as unknown as LeadRow;
const now = Date.now(), fresh = new Date(now + 1000).toISOString();

it('carries an organization outside Colorado from its name and place to a report the vault accepts, with who leads it and how to reach them', async () => {
  const s = seed({ city: 'Buffalo', state: 'NY' }), asked: Record<string, string>[] = [];
  const site: typeof fetch = async url => new Response(String(url).endsWith('.org/') ? HOME : String(url).endsWith('/who/crew') ? CREW : '', { status: /\.org\/(who\/crew)?$/.test(String(url)) ? 200 : 404, headers: { 'content-type': 'text/html' } });
  const env = { ...envOf({}, asked), PEOPLE_ORG_SEARCH_MCP: searchServer(() => [], site) } as Env;
  const model = scripted([{ identity: [{ evidence: 'e1', match: 'same', why: '' }], open: ['l1'] }, { identity: [{ evidence: 'e2', match: 'same', why: '' }], contacts: [{ person: 'Mira Stone', email: 'mira@harborlight.org', phone: '', evidence: 'e2', quote: 'Mira Stone, Executive Director Email Mira mira@harborlight.org' }] }]);
  const dossier: Dossier = await runResearch(env, s, undefined, fetch, true, async (i, deadline) => organizationBrief({ ...i, grounds }, { search: async () => ({ status: 'ok', hits: [] }), page: async url => { const r = await site(url); return { outcome: r.ok ? 'ok' : 'not_found_in_source', body: await r.text() }; } }, model, deadline));
  expect(asked.some(a => a.source === 'colorado-open-data')).toBe(false);
  expect(acceptResearch(s, { id: s.id, version: s.version, dossier }).dossier.resolved).toBe(true);
  expect(dossier.channels).toContainEqual(expect.objectContaining({ name: 'Mira Stone', email: 'mira@harborlight.org' }));
  const plan = agenda(row({ city: 'Buffalo', state: 'NY', research: [{ ...dossier, id: 'r', at: fresh, by: 'v' }] }), { now });
  expect(plan.cards[0]!.text).toMatch(/^I found their mission, website, EIN, state registration and contact, Mira Stone\./);
  expect(plan.cards[0]!.items.find(i => i.field === 'registration')!.value).toBe('New York 7654321');
  // A trusted contact is part of the same proposal, so one yes saves it all.
  const contact = plan.cards[0]!.items.find(i => i.field === 'contact')!;
  expect(contact.value).toContain('Mira Stone');
  expect(contact.value).toContain('mira@harborlight.org');
  expect(contact.quote).toContain('mira@harborlight.org');
});

describe('what the assistant says', () => {
  const source = (id: string, more = {}) => ({ id, label: 'Register', url: 'https://data.ny.gov/' + id, outcome: 'ok', observedAt: at, ...more });
  const base = { purpose: 'Everything', resolved: true, summary: 'x', identifiers: {}, people: [], channels: [], questions: [], coverage: [], related: [], id: 'r', at: fresh, by: 'v' };
  it('puts the choice of organization first and holds everything else back until it is made', () => {
    const unresolved = { ...base, resolved: false, sources: [source('irs-search', { outcome: 'partial' }), source('p', { outcome: 'partial', method: 'Public page read by AI' })],
      findings: [{ label: 'Possible identity', value: 'Harbor Light Alliance Inc · Buffalo, NY · EIN 12-3456789', refs: ['irs-search'] }, { label: 'Possible identity', value: 'Harbor Light Alliance · Tampa, FL · EIN 98-7654321', refs: ['irs-search'] }, { label: 'Possible mission', value: 'It houses young people.', refs: ['p'] }] };
    const { cards, ahead } = agenda(row({ research: [unresolved] }), { now });
    expect(cards[0]).toMatchObject({ kind: 'identity', text: '2 organizations go by this name or close to it. Which one is this?' });
    expect(cards[0]!.items.map(i => i.value)).toEqual(['Buffalo, NY · EIN 12-3456789', 'Tampa, FL · EIN 98-7654321']);
    expect(ahead).toEqual([]);
    const chosen = row({ ein: '12-3456789', research: [unresolved] });
    expect(collect(chosen)).toEqual([]);
    expect(agenda(chosen, { now }).ahead[0]?.purpose).toBe('Everything');
  });
  it('raises a register’s own entry as fact and a page’s word as unverified, and changes nothing', () => {
    const report = { ...base, identifiers: { register: 'RA000600:42' }, sources: [source('state-register'), source('n', { url: 'https://news.example.org/a', outcome: 'partial', method: 'Public page read by AI' })],
      findings: [{ label: 'Register status', value: 'Merged', refs: ['state-register'] }, { label: 'Status report', value: 'dissolved · Harbor Light Alliance was dissolved in March.', refs: ['n'] }] };
    const alerts = agenda(row({ research: [report] }), { now }).cards.filter(c => c.kind === 'alert');
    expect(alerts.map(a => a.proof!.confirmed)).toEqual([true, false]);
    expect(alerts[0]!.text).toBe('The state register lists this organization as Merged.');
    expect(alerts[1]!.text).toContain('news.example.org says this organization has been dissolved. I have not confirmed it.');
    expect(alerts[1]!.hint).toContain('still lists them as Merged');
  });
  it('states a role from an old return in the past', () => {
    const report = { ...base, sources: [source('form-990', { date: '2023-12-31' })], findings: [], people: [{ name: 'Mira Stone', role: 'Executive Director', organization: 'Harbor Light Alliance', refs: ['form-990'], date: '2023-12-31' }] };
    const card = agenda(row({ research: [report, { ...report, id: 'g', purpose: 'Governance' }] }), { now }).cards.find(c => c.kind === 'contact')!;
    // While that search is still to run, the person is kept back and the vetter is told it is under way.
    expect(agenda(row({ research: [report] }), { now }).cards.find(c => c.kind === 'contact')!.text).toMatch(/^I am looking for who leads/);
    expect(card.text).toMatch(/^Mira Stone was Executive Director on their 2023 federal return\. Save them as a contact\?$/);
  });
});

it('answers a question from what it read, hides private details from the search, and leaves other questions to Ask', async () => {
  const seen: string[] = [];
  const dig = async (i: Omit<BriefInput, 'grounds'>, deadline: number) => { seen.push(i.question!); return organizationBrief({ ...i, grounds }, { search: async () => ({ status: 'ok', hits: [] }), page: async () => ({ outcome: 'ok', body: CREW.replace('Crew', 'Harbor Light Alliance crew') }) },
    scripted([{ identity: [{ evidence: 'e1', match: 'same', why: '' }], answer: [{ text: 'Mira Stone is the executive director.', evidence: ['e1'] }, { text: 'The budget is $9 million.', evidence: ['e1'] }],
      people: [{ name: 'Mira Stone', role: 'Executive Director', current: 'current', evidence: 'e1', quote: 'Mira Stone, Executive Director' }], contacts: [{ person: 'Mira Stone', email: 'mira@harborlight.org', phone: '', evidence: 'e1', quote: 'Mira Stone, Executive Director Email Mira mira@harborlight.org' }] }]), deadline); };
  const lead = row({ website: 'https://harborlight.org/' }), out = await drill(lead, 'Who leads it? I wrote to sam@quiet.example', dig);
  expect(out!.text).toBe('Mira Stone is the executive director.');
  expect(out!.sources[0]!.quote).toContain('Mira Stone');
  expect(out!.found).toMatchObject([{ change: { contact: { name: 'Mira Stone', role: 'Executive Director', email: 'mira@harborlight.org' } } }]);
  expect(seen[0]).not.toContain('sam@quiet.example');
  expect(await drill(lead, 'What should I do next?', dig)).toBeNull();
  expect(await drill(lead, 'Check our funding rounds first', dig)).toBeNull();
  expect(await drill(lead, 'Check their funding first', async () => null)).toBeNull();
  expect(seen).toHaveLength(1);
  await drill(lead, 'Check their funding first', dig);
  expect(seen).toHaveLength(2);
  expect(registeredName('Trafficking Awareness Utilizing Fine Arts LLC, Dissolved February 19, 2019')).toBe('Trafficking Awareness Utilizing Fine Arts LLC');
  expect(commonName('Trafficking Awareness Utilizing Fine Arts LLC, Dissolved February 19, 2019')).toBe('Trafficking Awareness Utilizing Fine Arts');
  expect(registeredName('Hope, Inc.')).toBe('Hope, Inc.');
});
