import { describe, expect, it, vi } from 'vitest';
import type { Seed } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import type { Env } from '../../src/assistant/env.js';
import { registryResearch as research } from '../../src/assistant/research-sources.js';
import { mcps } from './mcps.js';

// `outside` stands for the state's open data, the IRS file and ProPublica. Research reaches them only as
// organization.readPublicSource tool calls to the SOS Lookup MCP, which `mcps` serves over `outside`.
const registryResearch = (e: Env, s: Seed, outside: typeof fetch, ...rest: unknown[]) =>
  research(e, s, mcps(outside), ...(rest as []));

const env = {} as Env;
const seed: Seed = {
  id: 'SX-00001/1', name: 'Colorado Low Income Housing Campaign Inc', state: 'CO', city: 'Denver',
  ein: '84-1159533', documentId: '20263021502', registration: { authority: 'RA000599', number: '19901111311' },
  purpose: 'Governance', topics: ['Private lead topic'], version: '2026-12-12',
};
const demo: Seed = { ...seed, name: 'Example Housing, Inc.', ein: '84-0000999', documentId: '20263000111',
  registration: { authority: 'RA000599', number: '20001000001' } };
const common = { entityid: '20203000001', fein: demo.ein, documentid: demo.documentId, name: 'EXAMPLE HOUSING' };
const csv = 'EIN,NAME,STATE,SUBSECTION,STATUS,RULING,DEDUCTIBILITY,TAX_PERIOD,FILING_REQ_CD,NTEE_CD,STREET\n' +
  '840000999,"EXAMPLE HOUSING, INC.",CO,03,01,200110,1,202512,01,L99,SECRET ADDRESS\n';
const disclosure = { ...common, principalstate: 'CO', dateformed: '2000-01-01', registrationapproveddate: '2026-04-14',
  authorizedofficername: 'TEST SIGNER', authorizedofficersigneddate: '2026-04-10', phone: '303-555-0111', principaladdress: 'SECRET ADDRESS',
  revenueTotal: 'unknown', expensestotal: '0', relatedorganizationsname: 'ANOTHER AGENCY' };
const data: Record<string, unknown> = {
  '37wu-kn3g': [disclosure],
  '4ykn-tg5h': [{ entityid: demo.registration!.number, entityname: demo.name, entityformdate: disclosure.dateformed, principalstate: 'CO' }],
  '7jm9-f28m': [{ ...common, statementofpurpose: 'Housing for families.', filingdate: '2026-04-14' }],
  'mr4v-jz8u': [{ ...common, title: 'DIRECTOR', firstname: 'PUBLIC', lastname: 'NAME', phone: '303-555-0999', mailingaddress: 'SECRET' }],
  'casm-dbbj': [{ entityid: demo.registration!.number, transactionid: '20261567000', historydes: 'File Report',
    receiveddate: '2026-01-15', effectivedate: '2026-01-17', comment: 'SECRET' }],
  '840000999': { organization: { name: demo.name, ein: 840000999, state: 'CO', address: 'SECRET', updated_at: '2026-12-01T10:30:00Z' },
    filings_with_data: [{ tax_prd: 202512 }], filings_without_data: [] },
};
function fixture(overrides: Record<string, unknown> = {}) {
  const values = { ...data, ...overrides };
  return vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
    const key = new URL(String(url)).pathname.split('/').at(-1)!.split('.')[0];
    if (key === 'eo_co') return new Response(csv);
    return Response.json(values[key] ?? []);
  });
}

describe('Organization research adapters', () => {
  it('labels the dated snapshot and keeps corporate, charity, document and tax identifiers separate', async () => {
    const out = await registryResearch(env, seed, async () => { throw new Error('offline'); });
    expect(out.resolved).toBe(true);
    expect(out.identifiers).toEqual({ corporate: '19901111311', charity: '20213035702', document: '20263021502', ein: '84-1159533' });
    expect(out.sources.filter(s => s.method === 'Dated snapshot')).toHaveLength(7);
    expect(out.sources.some(s => s.method === 'Dated snapshot' && s.outcome !== 'partial')).toBe(false);
    expect(out.related).toEqual(['Housing Colorado']);
    expect(out.people).toContainEqual(expect.objectContaining({ name: 'Brian Rossbert', role: 'President', date: '2026-08-17', refs: ['co-people'] }));
    expect(out.people.filter(p => p.role === 'Director')).toHaveLength(4);
    expect(out.questions.join(' ')).toMatch(/currently serves/);
    expect(out.channels[0]).not.toHaveProperty('name');
    const facts = JSON.stringify(out.findings);
    for (const text of ['no EIN in corporate dataset', '2026-12-01', 'Principal Office', '501(C)(4)', 'taxexemptstatus N',
      '2025-12-31', '$1,150', '$142,524.38', '990-N', 'not evidence of a missed filing']) expect(facts).toContain(text);
    const ids = new Set(out.sources.map(s => s.id));
    expect(ids.size).toBe(out.sources.length);
    for (const finding of [...out.findings, ...out.channels, ...out.people]) expect(finding.refs.every(id => ids.has(id))).toBe(true);
  });

  it('keeps only public allowlisted fields, parses quoted IRS names and has the lookup server download the IRS file once', async () => {
    const f = fixture();
    const run = () => registryResearch(env, demo, f);
    const [out] = await Promise.all([run(), run()]);
    await run();
    expect(f.mock.calls.filter(call => String(call[0]).includes('eo_co.csv'))).toHaveLength(1);
    expect(out.resolved).toBe(true);
    expect(out.sources.every(s => s.outcome === 'ok')).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/SECRET|303-555-0999|Private lead topic/);
    expect(out.channels).toEqual([{ organization: demo.name, phone: '303-555-0111', refs: ['co-charity'] }]);
    expect(out.people[0]).toMatchObject({ role: 'Authorized officer', date: '2026-04-10' });
    expect(out.findings.some(v => /Revenue unreported · expenses \$0/.test(v.value))).toBe(true);
    for (const [url, init] of f.mock.calls) {
      expect(new URL(String(url)).protocol).toBe('https:');
      expect(String(url)).not.toMatch(/street|principaladdress|mailingaddress|Private|SX-00001/);
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(init?.method ?? 'GET').toBe('GET');
    }
  });

  it('can correlate by name and formation date from one registry identifier', async () => {
    for (const reduced of [{ registration: null, documentId: undefined }, { ein: null, documentId: undefined }]) {
      const result = await registryResearch(env, { ...demo, ...reduced }, fixture());
      expect(result.identifiers).toEqual({ ein: demo.ein, document: demo.documentId, corporate: demo.registration!.number, charity: common.entityid });
    }
  });

  it('stops on disagreement between the selected filing and explicitly supplied identifiers', async () => {
    for (const changed of [
      { '37wu-kn3g': [{ ...disclosure, name: 'Another organization' }] },
      { '37wu-kn3g': [{ ...disclosure, dateformed: '2001-01-01' }] },
      { '37wu-kn3g': [disclosure, { ...disclosure, entityid: '20203000002' }] },
    ]) {
      const result = await registryResearch(env, demo, fixture(changed));
      expect(result).toMatchObject({ resolved: false, people: [], channels: [], identifiers: {} });
      expect(result.sources.some(s => s.outcome === 'ambiguous_match')).toBe(true);
    }
  });

  it('knows an organization whose office moved to another state, and gives the new one', async () => {
    const moved = { ...disclosure, principalcity: 'TULSA', principalstate: 'OK' };
    const result = await registryResearch(env, { ...demo, registration: null, documentId: undefined }, fixture({ '37wu-kn3g': [moved] }));
    expect(result).toMatchObject({ resolved: true, identifiers: { ein: demo.ein, charity: common.entityid } });
    expect(result.sources.find(s => s.id === 'co-charity')!.outcome).toBe('ok');
  });

  it('says what a conflicting filing names instead', async () => {
    const result = await registryResearch(env, demo, fixture({ '37wu-kn3g': [{ ...disclosure, name: 'Another organization' }] }));
    expect(result.sources.find(s => s.id === 'co-charity')!.detail).toMatch(/^It names Another organization, EIN \d\d-\d{7}\.$/);
  });

  it('quarantines conflicting optional sources without throwing away corroborated registry data', async () => {
    const result = await registryResearch(env, demo, fixture({
      'mr4v-jz8u': [{ ...common, documentid: '20203000003', title: 'PRESIDENT', firstname: 'WRONG', lastname: 'PERSON' }],
      'casm-dbbj': [{ entityid: '20203000004', effectiveDate: '2024-08-01', historydes: 'Wrong event' }],
      '840000999': { organization: { name: 'Wrong agency', ein: 840000999, state: 'CO' },
        filings_with_data: [{ ein: 840000999, tax_prd: 202312, totrevenue: 98765 }], filings_without_data: [] },
    }));
    expect(result.resolved).toBe(true);
    expect(result.identifiers).toEqual({ ein: demo.ein, document: demo.documentId, corporate: demo.registration!.number, charity: common.entityid });
    expect(result.people.map(p => p.name)).toEqual(['Test Signer']);
    expect(result.financials).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/Wrong person|Wrong event|98765/i);
    expect(result.sources.filter(s => s.outcome === 'ambiguous_match').map(s => s.id).sort())
      .toEqual(['co-history', 'co-people', 'propublica']);
    expect(result.questions.join(' ')).toContain('excluded');
    expect(result.findings.some(v => v.label === 'IRS classification')).toBe(true);
  });

  it('matches an EIN including leading article variants and one unambiguous same-day legal name', async () => {
    const f = fixture({
      '37wu-kn3g': [{ ...disclosure, name: 'THE EXAMPLE HOUSING', principalcity: 'DENVER', website: 'EXAMPLE.ORG' }],
      '4ykn-tg5h': [
        { entityid: '20260000001', entityname: 'The Example Housing Group', entityformdate: '2000-01-01', principalstate: 'CO' },
        { entityid: demo.registration!.number, entityname: 'The Example Housing, Inc.', entityformdate: '2000-01-01', principalstate: 'CO' },
      ],
    });
    const result = await registryResearch(env, { ...demo, registration: null, documentId: undefined }, f);
    const url = f.mock.calls.map(([url]) => new URL(String(url))).find(u => u.pathname.includes('4ykn-tg5h'))!;
    expect(url.searchParams.get('$where')).toContain("LIKE 'THE EXAMPLE%'");
    expect(result.identifiers.corporate).toBe(demo.registration!.number);
    expect(Object.fromEntries(result.findings.map(({label, value}) => [label, value]))).toMatchObject({
      'Legal name': 'The Example Housing, Inc.', City: 'Denver', State: 'CO', Founded: '2000-01-01',
      Website: 'EXAMPLE.ORG', 'Tax exemption': '501(c)(3)', 'Office phone': '303-555-0111',
    });
  });

  it('keeps state and federal amounts distinct, ignores unrelated EINs and missing values, and never counts the same period twice', async () => {
    const report = await registryResearch(env, demo, fixture({
      '37wu-kn3g': [{ ...disclosure, actualfinancialsprovided: 'Y', revenuetotal: '500', expensestotal: '0',
        fiscalyearstartdate: '2024-01-01', fiscalyearenddate: '2024-12-31' }],
      '840000999': { organization: { name: demo.name, ein: 840000999, state: 'CO' }, filings_without_data: [],
        filings_with_data: [
          { ein: 840000999, tax_prd: 202412, totrevenue: 800, totfuncexpns: 250 },
          { ein: 840000999, tax_prd: 202312, totrevenue: 420, totliabend: 0, totnetassetend: -1 },
          { ein: 840000999, tax_prd: 202312, totrevenue: 420 },
          { ein: 840000998, tax_prd: 202212, totrevenue: 99999 },
          { ein: 840000999, tax_prd: 202112, totrevenue: 'NA' },
        ] },
    }));
    expect(report.financials).toEqual([
      { period: '2024-12-31', revenue: 500, expenses: 0, refs: ['co-charity'] },
      { period: '2023-12', revenue: 420, liabilities: 0, netAssets: -1, refs: ['propublica'] },
    ]);
    expect(report.questions.join(' ')).toMatch(/disagree for 2024-12/);
    expect(report.funding).toBeUndefined();
  });

  it('uses the attributed Counter Trafficking Group snapshot only for its exact identity and a transport failure', async () => {
    const group: Seed = { ...demo, ein: '35-2704282', registration: null, name: 'Counter Trafficking Group',
      city: 'Boulder', documentId: undefined };
    const down = async () => { throw new Error('offline'); };
    for (const key of [group, { ...group, name: 'The Counter Trafficking Group', documentId: '20253025073', city: 'Denver' }]) {
      const result = await registryResearch(env, key, down);
      expect(result.resolved).toBe(true);
      expect(result.identifiers).toEqual({ ein: group.ein, document: '20253025073', charity: '20243009514', corporate: '20211113940' });
      expect(result.people.filter(p => p.role === 'President')).toHaveLength(1);
      expect(result.people.filter(p => p.role === 'Board Member')).toHaveLength(2);
      expect(result.findings.map(f => [f.label, f.value])).toEqual(expect.arrayContaining([
        ['City','Denver'], ['IRS mailing location','Boulder, CO'], ['Website','TCTG.ORG'], ['Founded','2021-02-01'],
        ['IRS financial summary · 2025-12', expect.stringContaining('$119,020')],
      ]));
      expect(result.financials).toHaveLength(4);
      expect(result.financials![0]).toMatchObject({ period: '2024-12-31', revenue: 160000, expenses: 160571,
        netAssets: 29975, employees: 0, grantsPaid: 46304, programExpenses: 155547 });
      expect(result.questions.join(' ')).toContain('difference in program expenses');
      expect(result.funding?.map(f => [f.period, f.amount])).toEqual([['2025-06',115000], ['2025-06',20000]]);
      expect(result.sources.filter(s => s.method === 'Dated snapshot')).toHaveLength(7);
      expect(result.sources.every(s => s.url.length <= 800)).toBe(true);
      for (const row of [...result.financials!, ...result.funding!])
        expect(row.refs.every(id => result.sources.some(s => s.id === id))).toBe(true);
    }
    for (const changed of [{ name: 'TCTG' }, { city: 'Another city' }, { ein: '35-2704283' },
      { documentId: '20253025074' }, { registration: { authority: 'RA000599', number: '20211113941' } }]) {
      expect((await registryResearch(env, { ...group, ...changed }, down)).resolved).toBe(false);
    }
    for (const status of [403, 404, 429]) {
      const result = await registryResearch(env, group, async () => new Response(null, { status }));
      expect(result.resolved).toBe(false);
      expect(result.funding).toBeUndefined();
      expect(result.sources.some(s => s.method === 'Dated snapshot')).toBe(false);
    }
  });

  it('never substitutes the example for live misses, denials, other organizations or invalid input', async () => {
    for (const status of [404, 403, 429]) {
      const result = await registryResearch(env, seed, async () => new Response('', { status }));
      expect(result.resolved).toBe(false);
      expect(JSON.stringify(result)).not.toContain('Rossbert');
    }
    const offline = await registryResearch(env, demo, async () => { throw Error('offline'); });
    expect(offline.resolved).toBe(false);
    expect(offline.sources.every(s => s.outcome === 'source_unavailable')).toBe(true);
    const f = fixture();
    await registryResearch(env, { ...seed, ein: 'invalid' }, f);
    await registryResearch(env, { ...seed, documentId: "1990' OR 1=1" }, f);
    expect(f).not.toHaveBeenCalled();
  });
});

it('can start from a unique local IRS name and city without choosing among namesakes', async () => {
  const selected = { ...demo, registration:null, documentId:undefined, ein:null };
  const test = async (duplicate:boolean) => {
    const index = csv.replace('STREET\n','STREET,CITY\n').replace('SECRET ADDRESS\n','SECRET ADDRESS,DENVER\n');
    const fetcher = fixture();
    const reads:string[] = [];
    const report = await registryResearch(env,selected, async url => {
      reads.push(String(url));
      if (String(url).includes('eo_co.csv')) return new Response(index + (duplicate ?
        index.split('\n')[1].replace('840000999','840000111') + '\n' : ''));
      return fetcher(url);
    });
    expect(reads.join(' ')).not.toMatch(/Private lead topic|SECRET ADDRESS/);
    return {reads,report};
  };
  const {report} = await test(false);
  expect(report.identifiers.ein).toBe(demo.ein);
  expect(report.findings.some(f=>f.label === 'Suggested identity' && f.refs.includes('irs-bmf'))).toBe(true);
  const ambiguous = await test(true);
  expect(ambiguous.reads).toHaveLength(1);
  expect(ambiguous.report).toMatchObject({resolved:false,identifiers:{},sources:[{outcome:'ambiguous_match'}]});
});

describe('a company with only a name and a city', () => {
  const lead: Seed = { id: 'SX-00002/1', name: 'BrightLoom LLC', state: 'CO', city: 'Erie', ein: null, registration: null, purpose: 'Everything', topics: ['Private lead topic'], version: '1' };
  const row = { entityid: '20251000001', entityname: 'Brightloom, LLC', entitystatus: 'Good Standing', entitytype: 'DLLC', entityformdate: '2025-05-06T00:00:00.000',
    principalcity: 'Erie', principalstate: 'CO', agentfirstname: 'JORDAN', agentlastname: 'EXAMPLE', principaladdress1: 'SECRET ADDRESS' };
  const look = async (rows: Record<string, string>[], seed = lead) => {
    const reads: string[] = [];
    const out = await registryResearch(env, seed, async url => {
      const u = new URL(String(url));
      reads.push(decodeURIComponent(u.href.replace(/\+/g, ' ')));
      if (u.href.includes('eo_co.csv')) return new Response(csv.replace('STREET\n', 'STREET,CITY\n').replace('SECRET ADDRESS\n', 'SECRET ADDRESS,DENVER\n'));
      const where = u.searchParams.get('$where') ?? '', city = /principalcity\)='([^']+)'/.exec(where)?.[1], id = /entityid='(\d+)'/.exec(where)?.[1];
      return Response.json(u.pathname.includes('4ykn-tg5h') ? rows.filter(r => (!city || r.principalcity.toUpperCase() === city) && (!id || r.entityid === id)) : []);
    });
    expect(reads.join(' ')).not.toMatch(/Private lead topic/);
    expect(JSON.stringify(out)).not.toContain('SECRET');
    return { out, reads };
  };
  it('is identified from the state business register, with or without its legal form', async () => {
    for (const name of ['BrightLoom LLC', 'brightloom', 'Brightloom L.L.C.']) {
      const { out } = await look([row, { ...row, entityid: '20251000002', entityname: 'Brightloom Studios LLC' }], { ...lead, name });
      expect(out).toMatchObject({ resolved: true, identifiers: { corporate: '20251000001' } });
      expect(out.findings[0]).toMatchObject({ label: 'Suggested identity', refs: ['co-company'] });
      expect(out.findings).toContainEqual(expect.objectContaining({ label: 'Founded', value: '2025-05-06' }));
      expect(out.people).toContainEqual(expect.objectContaining({ name: 'Jordan Example', role: 'Registered agent' }));
      expect(new Set(out.sources.map(s => s.id)).size).toBe(out.sources.length);
    }
  });
  it('prefers the current company over ended ones, and asks when several remain', async () => {
    const ended = { ...row, entityid: '20101000003', entitystatus: 'Voluntarily Dissolved' };
    expect((await look([ended, row])).out.identifiers.corporate).toBe('20251000001');
    const { out } = await look([row, { ...row, entityid: '20251000004' }]);
    expect(out).toMatchObject({ resolved: false, identifiers: {} });
    expect(out.sources.at(-1)!.outcome).toBe('ambiguous_match');
    expect(out.questions.join()).toMatch(/Which business ID.*20251000001.*20251000004/);
  });
  it('offers the same name in another city as a question, never as a match', async () => {
    const { out } = await look([{ ...row, principalcity: 'Pueblo' }]);
    expect(out.resolved).toBe(false);
    expect(out.questions.join()).toMatch(/another city.*20251000001.*Pueblo/);
  });
  it('never puts punctuation from a name or city into the register query', async () => {
    const { reads } = await look([], { ...lead, name: "Bright' OR 1=1 --", city: "Er'ie" });
    expect(reads.join(' ')).not.toMatch(/BRIGHT'|Er'ie|ER'IE|1=1/);
  });
});
