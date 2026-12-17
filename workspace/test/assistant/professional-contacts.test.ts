import { describe, expect, it, vi } from 'vitest';
import type { Registries, Seed } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import type { Env } from '../../src/assistant/env.js';
import { professionalContacts as contacts } from '../../src/assistant/professional-contacts.js';
import { bound, mcps } from './mcps.js';

// `outside` stands for the official pages and the search engine. The code reaches them only through `search` tool
// calls to the People & Organization Search MCP, which `mcps` serves over it. A search key here means that server
// is bound and holds the key.
const professionalContacts = (e: Env, s: Parameters<typeof contacts>[1], r: Parameters<typeof contacts>[2], outside: typeof fetch) => {
  const key = (e as { WEB_SEARCH_KEY?: string }).WEB_SEARCH_KEY;
  if (e.PEOPLE_ORG_SEARCH_MCP) return contacts(e, s, r, mcps(outside));
  return contacts((key ? bound(outside, { braveKey: key }) : {}) as Env, s, r, mcps(outside, { braveKey: key }));
};

const env = { WEB_SEARCH_KEY: 'search-test' } as unknown as Env;
const name = 'Colorado Low Income Housing Campaign, Inc.';
const seed: Seed = { id: 'SX-12345', name, state: 'CO', ein: '84-1159533', topics: [], purpose: 'Governance', version: '1' };
const agency: Registries = {
  resolved: true, identifiers: { ein: seed.ein!, corporate: '19901111311', charity: '20213035702' },
  people: [{ name: 'Brian Rossbert', role: 'Authorized officer', organization: name, refs: ['co-charity'] }],
  related: ['HOUSING COLORADO'], sources: [{ id: 'co-charity', label: 'Charity disclosures', outcome: 'ok',
    observedAt: '2026-12-12', url: 'https://data.colorado.gov/resource/37wu-kn3g.json?documentid=20263021502' }],
  findings: [], questions: [], channels: [],
};
const staff = 'https://housingcolorado.org/about-us/staff-board/';
const html = `
  <h2>Housing Colorado Staff</h2>
  <h3>Brian Rossbert</h3><p>Executive Director</p>
  <h3>Brian Rossbert</h3><p class="role">Executive Director</p>
  <p>Biography must stay out. personal@example.org</p>
  <a href="mailto:brian@housingcolorado.org">Email Brian</a>
  <h2>2026 Board of Directors</h2>
  <h3>Example Chair</h3><p><strong>Board Chair</strong></p><p>Executive Director, Other employer</p>
  <p>info@housingcolorado.org</p>`;

describe('public professional contacts', () => {
  it('separates the two organizations, deduplicates roles and shares only directly published work addresses', async () => {
    const f = vi.fn(async () => new Response(html));
    const out = await professionalContacts(env, seed, agency, f);
    expect(f).toHaveBeenCalledOnce();
    expect(f).toHaveBeenCalledWith(staff, expect.objectContaining({ redirect: 'manual', headers: { accept: 'text/html' } }));
    expect(out.sites).toBeUndefined();
    expect(out.people).toMatchObject([
      { name: 'Brian Rossbert', role: 'Executive Director', organization: 'Housing Colorado', related: true },
      { name: 'Example Chair', role: 'Board Chair', organization: 'Housing Colorado', related: true },
    ]);
    expect(out.channels.map(c => c.email)).toEqual(['info@housingcolorado.org', 'brian@housingcolorado.org']);
    expect(out.recommendation).toMatchObject({ name: 'Brian Rossbert', email: 'brian@housingcolorado.org',
      refs: ['co-charity', 'hc-staff'], ask: expect.stringMatching(/board/i) });
    expect(out.questions.join(' ')).toContain('Campaign’s own board');
    expect(JSON.stringify(out)).not.toMatch(/biography|personal@example|other employer|search-test/i);
  });

  it('limits the dated fallback to one identified related organization on a transport failure', async () => {
    const down = vi.fn(async () => { throw Error('unavailable'); });
    const cached = await professionalContacts(env, seed, agency, down);
    expect(cached.sources[0]).toMatchObject({ url: staff, outcome: 'partial', method: 'Dated snapshot', observedAt: '2026-12-12' });
    expect(cached.people).toHaveLength(1);
    expect(cached.recommendation?.why).toMatch(/snapshot/);
    for (const changed of [{ resolved: false }, { related: [] }, { identifiers: { ein: '84-1159534' } },
      { identifiers: { ein: seed.ein!, corporate: '19901111312' } }]) {
      expect((await professionalContacts(env, seed, { ...agency, ...changed }, down)).recommendation).toBeUndefined();
    }
    expect(down).toHaveBeenCalledTimes(1);
  });

  it('never restores an old contact over a live miss, changed role or disagreement with the filing', async () => {
    for (const page of [new Response('', { status: 404 }), new Response(html.replaceAll('Executive Director', 'Operations Manager')),
      new Response(html.replace('mailto:brian@housingcolorado.org', 'mailto:someone@housingcolorado.org')),
      new Response('x'.repeat(525000))]) {
      const out = await professionalContacts(env, seed, agency, async () => page);
      expect(out.recommendation).toBeUndefined();
      expect(out.channels.some(c => c.name)).toBe(false);
    }
    const changed = await professionalContacts(env, seed, { ...agency, people: [] }, async () => new Response(html));
    expect(changed.recommendation).toBeUndefined();
  });

  const other: Seed = { ...seed, name: 'Office services', ein: '12-3456789', website: 'https://office-services.org' };
  const otherRegistry: Registries = { ...agency, identifiers: { ein: other.ein! }, people: [], related: [],
    findings: [{ label: 'Website', value: 'www.office-services.org', refs: ['co-charity'] }] };
  it('queries Brave only for a filing-attributed domain and never opens the returned URLs', async () => {
    const f = vi.fn(async (_url: URL | RequestInfo, _init?: RequestInit) => Response.json({ web: { results: [
      { url: 'https://office-services.org.attacker.org/contact', description: 'info@office-services.org' },
      { url: 'https://office-services.org/staff', description: 'person@office-services.org or contact@example.org' },
      { url: 'https://office-services.org/leadership', description: 'hello@office-services.org.attacker.org' },
      { url: 'https://www.office-services.org/contact-us/', description: 'Email <strong>office@office-services.org</strong> today.' },
    ] } }));
    const result = await professionalContacts(env, other, otherRegistry, f);
    expect(f).toHaveBeenCalledOnce();
    const [url, init] = f.mock.calls[0]!;
    expect(new URL(String(url)).origin).toBe('https://api.search.brave.com');
    expect(new URL(String(url)).searchParams.get('q')).toBe('site:office-services.org contact staff partnerships');
    expect(init?.redirect).toBe('manual');
    expect(result.sources[0]).toMatchObject({ outcome: 'partial', url: 'https://www.office-services.org/contact-us/' });
    expect(result.recommendation?.email).toBe('office@office-services.org');
    expect(JSON.stringify(result)).not.toMatch(/attacker|person@|example.org|search-test/);
  });

  it('never queries for unverified, conflicting or private website addresses', async () => {
    const f = vi.fn(async () => new Response());
    for (const value of ['http://127.0.0.1', 'https://user@website.org', 'https://site.local', 'https://facebook.com',
      'https://host.example.org', 'javascript:alert(1)', 'https://other.org']) {
      await professionalContacts(env, other, { ...otherRegistry, findings: [{ ...otherRegistry.findings[0]!, value }] }, f);
    }
    await professionalContacts(env, other, { ...otherRegistry, findings: [] }, f);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('staff channels from the verified organization', () => {
  const name = 'CASA OF JEFFERSON AND GILPIN COUNTIES';
  const website = 'https://www.casajeffcogilpin.com';
  const page = website + '/our-staff/';
  const record: Seed = { ...seed, name, ein: '84-1530736', purpose: 'Partnership', documentId: '20263004965',
    registration: { authority: 'RA000599', number: '20001022715' } };
  const registry: Registries = {
    ...agency, identifiers: { ein: record.ein!, corporate: record.registration!.number,
      charity: '20033002596', document: record.documentId },
    people: [{ name: 'Leah Varnell', role: 'Authorized officer', organization: name, refs: ['co-charity'] }],
    channels: [{ organization: name, phone: '303-555-0123', refs: ['co-charity'] }],
    findings: [{ label: 'Website', value: 'WWW.CASAJEFFCOGILPIN.COM', refs: ['co-charity'] }],
    sources: [{ ...agency.sources[0]!, url: 'https://data.colorado.gov/resource/37wu-kn3g.json?documentid=20263004965' }],
    related: [],
  };
  const links = '<a href="mailto:melissahellmuth@casajeffcogilpin.com">Email</a>' +
    '<a class="icon" href="https://www.linkedin.com/in/melissahellmuth/">LinkedIn</a>';
  // One card on the source repeats the director’s anchors. Never attach those links to its title.
  const staffPage = '<h3 class="title"><span > Melissa Hellmuth </span></h3><p>Executive Director</p>' + links +
    '<h3>Tracy Naviaux</h3><p>Youth Alliance Program Supervisor</p>' + links +
    '<h3>Leah Varnell</h3><p>Interim Program Director</p>' +
    '<a href="mailto:leahvarnell@casajeffcogilpin.com">Email</a>' +
    '<a href="https://www.linkedin.com/in/leah-varnell-93839511/">LinkedIn</a>' +
    '<footer><a href="mailto:info@casajeffcogilpin.com">Info</a>' +
    '<a href="https://www.linkedin.com/company/casa-of-jefferson-and-gilpin-counties/">Organization</a></footer>';

  it('reads the official chapter with no search key and keeps the filing role, named links and office separate', async () => {
    const f = vi.fn(async () => new Response(staffPage));
    const result = await professionalContacts({} as Env, record, registry, f);
    expect(f).toHaveBeenCalledOnce();
    expect(f).toHaveBeenCalledWith(page, expect.objectContaining({ redirect: 'manual', headers: { accept: 'text/html' } }));
    expect(result.sources).toMatchObject([{ url: page, method: 'Official website', outcome: 'ok' }]);
    expect(result.people).toMatchObject([
      { name: 'Melissa Hellmuth', role: 'Executive Director', organization: name, refs: ['official-staff'] },
      { name: 'Leah Varnell', role: 'Interim Program Director', organization: name, refs: ['official-staff'] },
    ]);
    expect(result.channels).toMatchObject([
      { name: 'Melissa Hellmuth', email: 'melissahellmuth@casajeffcogilpin.com',
        linkedin: 'https://www.linkedin.com/in/melissahellmuth/', refs: ['official-staff'] },
      { name: 'Leah Varnell', email: 'leahvarnell@casajeffcogilpin.com',
        linkedin: 'https://www.linkedin.com/in/leah-varnell-93839511/', refs: ['official-staff'] },
      { email: 'info@casajeffcogilpin.com', refs: ['official-staff'] },
    ]);
    expect(result.channels.at(-1)).not.toHaveProperty('name');
    expect(JSON.stringify(result)).not.toMatch(/303-555|Tracy Naviaux/);
    expect(JSON.stringify(result.channels)).not.toContain('linkedin.com/company');
    expect(result.sites).toEqual([
      { platform: 'Website', url: website + '/', refs: ['official-staff'] },
      { platform: 'LinkedIn', url: 'https://www.linkedin.com/company/casa-of-jefferson-and-gilpin-counties/', refs: ['official-staff'] },
    ]);
    expect(registry.people[0]?.role).toBe('Authorized officer');
  });

  it('rejects copied links even on a role in scope, private contacts, foreign hosts and ambiguous addresses', async () => {
    const bad = '<h3>Tracy Naviaux</h3><p>Program Director</p>' + links +
      '<a href="mailto:tracy@private.org">Personal</a><a href="mailto:info@casajeffcogilpin.com">Office</a>' +
      '<a href="https://www.linkedin.com.attacker.org/in/tracy-naviaux/">Wrong host</a>' +
      '<a href="https://www.linkedin.com/in/tracy-naviaux/?redirect=other.org">Query string</a>' +
      '<a href="http://www.linkedin.com/in/tracy-naviaux/">Insecure</a>' +
      '<a href="https://www.linkedin.com/in/tracy-naviauxsmith/">Different surname</a>' +
      '<a href="mailto:tracy@casajeffcogilpin.com">First</a><a href="mailto:tnaviaux@casajeffcogilpin.com">Second</a>' +
      '<script>' + staffPage + '</script>';
    const out = await professionalContacts(env, record, registry, async () => new Response(bad));
    expect(out.people).toEqual([]);
    expect(out.channels).toEqual([{ organization: name, email: 'info@casajeffcogilpin.com', refs: ['official-staff'] }]);
  });

  it('takes only a work telephone tied to the named card and never uses one in the footer', async () => {
    const card = '<h3>Example Manager</h3><p>Program Director</p>' +
      'Direct line: <a href="tel:303-555-0199">Call</a><footer>Office: <a href="tel:303-555-0123">Office</a></footer>';
    const out = await professionalContacts(env, record, registry, async () => new Response(card));
    expect(out.channels).toEqual([{ name: 'Example Manager', organization: name, phone: '303-555-0199', refs: ['official-staff'] }]);
  });

  it('requires a resolved chapter, rejects conflicting sites and never replaces a live failure with old credentials', async () => {
    const f = vi.fn(async () => new Response(staffPage));
    for (const altered of [{ resolved: false }, { identifiers: { ein: '00-1234567' } },
      { identifiers: { ...registry.identifiers, corporate: '20001022716' } },
      { identifiers: { ...registry.identifiers, charity: '20033002597' } }])
      await professionalContacts({} as Env, record, { ...registry, ...altered }, f);
    await professionalContacts(env, { ...record, website: 'https://wrong.org' }, registry, f);
    expect(f).not.toHaveBeenCalled();
    for (const status of [302, 403, 404, 503]) {
      const out = await professionalContacts(env, record, registry, async () => new Response('', { status }));
      expect(out.channels).toHaveLength(0);
      expect(out.sources[0]?.outcome).not.toBe('ok');
    }
  });

  it('keeps matching professional links from one official indexed excerpt with a precise, partial citation', async () => {
    const record = { ...seed, name: 'Example Agency', ein: '00-1234567' };
    const r = { ...agency, identifiers: { ein: record.ein }, people: [], related: [],
      findings: [{ label: 'Website', value: 'agency.org', refs: ['co-charity'] }] };
    const profile = 'https://www.linkedin.com/in/ada-smith/';
    const f = vi.fn(async () => Response.json({ web: { results: [
      { url: 'https://agency.org/contact/', description: 'info@agency.org' },
      { url: 'https://agency.org/our-staff/', description: '<strong>Ada Smith</strong>, Executive Director | Email: ada@agency.org | LinkedIn: ' + profile },
      { url: 'https://agency.org/staff/', description: 'Lou Scott, President | Pat Blue, Director | lou@agency.org' },
      { url: 'https://agency.org/board/', description: 'Joe Blue, Chair | joe@agency.org' },
      { url: 'https://another.org/team/', description: 'Kay Smith, Director | kay@agency.org' },
    ] } }));
    const out = await professionalContacts(env, record, r, f);
    expect(f).toHaveBeenCalledOnce();
    expect(out.people).toMatchObject([{ name: 'Ada Smith', role: 'Executive Director' }]);
    expect(out.channels).toMatchObject([{ email: 'info@agency.org' }, { name: 'Ada Smith', email: 'ada@agency.org', linkedin: profile }]);
    const named = out.channels.find(c => c.name);
    expect(out.sources.find(s => named?.refs.includes(s.id))).toMatchObject({
      url: 'https://agency.org/our-staff/', method: 'People & Organization Search MCP · Brave Search', outcome: 'partial',
    });
  });
});

describe('additional official contact sources', () => {
  function filing(name: string, ein: string, corporate: string, charity: string, document: string, website: string) {
    const lead: Seed = { ...seed, name, ein, documentId: document, registration: { authority: 'RA000599', number: corporate } };
    const record: Registries = { ...agency, people: [], related: [], identifiers: { ein, corporate, charity, document },
      findings: [{ label: 'Website', value: website, refs: ['co-charity'] }],
      sources: [{ ...agency.sources[0]!, url: 'https://data.colorado.gov/resource/37wu-kn3g.json?documentid=' + document }] };
    return { lead, record };
  }
  const jdf = filing('Justice Defense Fund', '85-1451255', '20201518921', '20243023239', '20263035476', 'WWW.JUSTICEDEFENSEFUND.ORG');
  const illuminate = filing('Illuminate Colorado Inc.', '57-1185029', '20031242136', '20083006583', '20263035674', 'WWW.ILLUMINATECOLORADO.ORG');
  const voices = filing('VOICES FOR CHILDREN, INC.', '84-0984449', '19871613112', '20023003132', '20263004182', 'HTTPS://VFCBOULDER.ORG/');
  async function read({ lead, record }: typeof jdf, body: string) {
    return professionalContacts(env, lead, record, async () => new Response(body));
  }

  it('keeps the Justice Defense Fund form and matching phone strictly at the office level', async () => {
    const html = '<a href="tel:3035550111">Get help</a><h1>Contact JDF</h1>' +
      '<a href="tel:(303) 555-0199"><svg></svg> (303) 555-0199</a><form name="contact-jdf"></form>';
    const office = await read(jdf, html);
    expect(office.sources).toMatchObject([{ id: 'official-office', url: 'https://justicedefensefund.org/contact/',
      method: 'Official website', outcome: 'ok' }]);
    expect(office.findings).toMatchObject([{ label: 'Official contact form', refs: ['official-office'] }]);
    expect(office.people).toHaveLength(0);
    expect(office.channels).toEqual([{ organization: jdf.lead.name, phone: '(303) 555-0199', refs: ['official-office'] }]);
    const record = { ...jdf.record, channels: [{ organization: jdf.lead.name, phone: '3035550199', refs: ['co-charity'] }] };
    expect((await read({ ...jdf, record }, html)).channels).toEqual([]);
    expect((await read(jdf, html.replace('tel:(303) 555-0199', 'tel:3035550100'))).channels).toEqual([]);
    const help = await read(jdf, html.replace('contact-jdf', 'get-help'));
    expect(help.channels).toEqual([]);
    expect(help.sources[0].outcome).toBe('parse_failed');
  });

  it('keeps Illuminate leadership contacts only from a matching adjacent toggle and limits response size', async () => {
    const card = '<h3>Ada Smith, MSW</h3><h4>Co-Executive Director</h4></div></div><div>' +
      '<h3 class="heading">Ada Bio</h3><div><p><a href="mailto:asmith@illuminatecolorado.org">asmith@illuminatecolorado.org</a></p>' +
      '<p>Private biography with other@example.org</p></div></div>';
    const out = await read(illuminate, ' '.repeat(650000) + card + card);
    expect(out.people).toMatchObject([{ name: 'Ada Smith', role: 'Co-Executive Director' }]);
    expect(out.channels).toMatchObject([{ email: 'asmith@illuminatecolorado.org', refs: ['official-staff'] }]);
    expect(out.sources[0].url).toBe('https://illuminatecolorado.org/meet-our-team/');
    expect(JSON.stringify(out)).not.toMatch(/biography|example.org/);
    for (const invalid of [card.replace('mailto:asmith', 'mailto:other'), card.replace('Ada Smith', 'Alex Turner'),
      ' '.repeat(1050000) + card]) expect((await read(illuminate, invalid)).channels).toEqual([]);
  });

  it('accepts the Boulder staff alias and a unique number on the same card without copying roles or office lines', async () => {
    const card = '<div class="itemContent"><h2 class="contentTitle">Ada Example</h2><div><ul>' +
      '<li><strong>Community Engagement and Events Manager</strong></li>' +
      '<li><a href="mailto:ada@bouldervfc.org">ada@bouldervfc.org</a></li><li>(303) 555-0123</li></ul></div></div>';
    const out = await read(voices, card);
    expect(out.sources[0]).toMatchObject({ outcome: 'ok', url: 'https://vfcboulder.org/our-team' });
    expect(out.channels).toMatchObject([{ name: 'Ada Example', phone: '(303) 555-0123', email: 'ada@bouldervfc.org' }]);
    const repeated = await read(voices, card + '<footer>Office (303) 555-0123</footer>');
    expect(repeated.channels[0]).not.toHaveProperty('phone');
    const record = { ...voices.record, channels: [{ organization: voices.lead.name, phone: '3035550123', refs: ['co-charity'] }] };
    expect((await read({ ...voices, record }, card)).channels[0]).not.toHaveProperty('phone');
    expect((await read(voices, card.replaceAll('bouldervfc.org', 'private.example'))).channels).toEqual([]);
    expect((await read(voices, card.replace('Ada Example', 'Chris Example'))).channels).toEqual([]);
  });

  it('does not fetch an approved staff page on mismatched or absent filing evidence, or follow a redirect', async () => {
    for (const { lead, record } of [voices, jdf, illuminate]) {
      const f = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://other.org/' } }));
      await professionalContacts(env, { ...lead, website: 'other.org' }, record, f);
      await professionalContacts(env, { ...lead, documentId: '20263009999' }, record, f);
      await professionalContacts(env, lead, { ...record, findings: [] }, f);
      await professionalContacts(env, lead, { ...record, identifiers: { ...record.identifiers, charity: '20263009999' } }, f);
      expect(f).not.toHaveBeenCalled();
      expect((await professionalContacts(env, lead, record, f)).channels).toEqual([]);
      expect(f).toHaveBeenCalledOnce();
      expect(f).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\//), expect.objectContaining({ redirect: 'manual' }));
    }
  });
});
