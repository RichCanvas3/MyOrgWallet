import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { auditClearinghouse, readFinances, signerOffers, signers } from '../../src/assistant/update-finance.js';
import { findPortrait, portraitOf, runPicture, siteShot, type PictureDeps } from '../../src/assistant/update-picture.js';
import { parseUpdate, runUpdate, type UpdateDeps } from '../../src/assistant/update-organization.js';
import { namedSection } from '../../src/assistant/update-intent.js';
import { findWho } from '../../src/assistant/update-who.js';
import { financeNotes, moneyAnswer, moneyAsked, validFinances, type Finances } from '../../../sos-lookup-mcp/src/profile/organization-finances.js';
import { personKey } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import { keepDiscussion, readDiscussion } from './store';
import { keepFinances, keepImage, readFinances as held, readImage } from './store';
import type { DiscussionEntry, DiscussionTurn } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const NOW = Date.parse('2026-12-16T12:00:00Z'), at = new Date(NOW).toISOString(), EIN = '12-3456789';
const PLAN = 'Corrective action plan\nHarbor Lane Alliance\nName of contact\nGerald Fenwick, Ph.D.\nPresident and CEO\ngfenwick@harborlane.example.org\n(303) 555-0130 ext. 1011\nAlso ask\nMara Quill\nteam@harborlane.example.org';
const filings = [{ tax_prd: 202406, totrevenue: 300_000_000, totfuncexpns: 301_000_000, totassetsend: 40_000_000, totliabend: 25_000_000, compnsatncurrofcr: 900_000, pdf_url: 'https://projects.propublica.org/nonprofits/download-filing?path=a.pdf' }, { tax_prd: 202306, totrevenue: 280_000_000, totassetsend: 41_000_000, totliabend: 20_000_000, pdf_url: 'http://elsewhere.example/a.pdf' }];
const propublica = { outcome: 'ok', observedAt: at, rows: [], source: '', label: '', url: '', record: { organization: { tax_period: '2025-06-01', revenue_amount: 15_100_000, asset_amount: 9_000_000 }, filings_with_data: filings } } as never;
const tables: Record<string, Record<string, unknown>[]> = {
  general: [{ auditee_ein: '123456789', audit_year: '2024', fy_end_date: '2024-06-30', report_id: '2024-06-GSAFAC-0000000001', gaap_results: 'unmodified_opinion', total_amount_expended: 200_000_000, is_internal_control_deficiency_disclosed: 'Yes', auditor_firm_name: 'PLOVER CPAS PC', auditee_certify_name: 'GERALD FENWICK', auditee_certify_title: 'PRESIDENT AND CEO', auditee_contact_name: 'TOVA RUSK', auditee_contact_title: 'VP OF FINANCE', auditee_email: 'trusk@harborlane.example.org', auditee_phone: '3035550131' },
    { auditee_ein: '999999999', audit_year: '2023', fy_end_date: '2023-06-30', report_id: '2023-06-GSAFAC-0000000002' }],
  federal_awards: [{ federal_program_name: 'CHILD CARE AND DEVELOPMENT BLOCK GRANT', amount_expended: 150_000_000 }], corrective_action_plans: [{ planned_action: PLAN }] };
const tools = { read: async () => propublica, audits: async (table: string) => tables[table] ?? null };

describe('what an organization reported about its money', () => {
  it('reads the returns, the newer IRS summary and the audit, and says what changed', async () => {
    const { finances: f, people } = await readFinances(EIN, tools, NOW);
    expect(validFinances(f)).toBe(true);
    expect(f.years.map(y => [y.period, y.revenue, !!y.summary, !!y.filing])).toEqual([['2025-06', 15_100_000, true, false], ['2024-06', 300_000_000, false, true], ['2023-06', 280_000_000, false, false]]);
    expect(f.audits).toHaveLength(1);
    expect(f.audits[0]).toMatchObject({ clean: true, firm: 'Plover CPAs PC', spent: 200_000_000, concerns: ['a significant weakness in financial controls'] });
    const { headline, notes } = financeNotes(f, NOW);
    expect(headline).toContain('$15.1M in the year ending June 2025');
    expect(notes[0]).toContain('fell 95% in one year');
    expect(people.map(p => [p.name, p.role, p.email, p.phone])).toEqual([['Gerald Fenwick', 'President and CEO', 'gfenwick@harborlane.example.org', '303-555-0130 x1011'], ['Tova Rusk', 'VP of Finance', 'trusk@harborlane.example.org', '303-555-0131']]);
  });
  it('gives an address only to the person whose surname it spells', () => {
    const source = { label: 'Audit', url: 'https://app.fac.gov/a' };
    expect(signers(PLAN, source).map(p => p.name)).toEqual(['Gerald Fenwick']);
    expect(signers('Mara Quill\nDirector\nosolace@harborlane.example.org', source)).toEqual([]);
  });
  it('never fills a missing figure, and refuses figures that are not whole dollars', async () => {
    const { finances: f } = await readFinances(EIN, { read: async () => ({ ...(propublica as object), outcome: 'source_unavailable', record: null }) as never, audits: async () => null }, NOW);
    expect([f.years, f.audits, f.silent.length]).toEqual([[], [], 2]);
    expect(financeNotes(f, NOW).headline).toMatch(/could not read/);
    expect(validFinances({ ...f, years: [{ period: '2024-06', revenue: 1.5 }] })).toBe(false);
    expect(validFinances({ ...f, sources: [{ label: 'x', url: 'javascript:alert(1)', observedAt: at }] })).toBe(false);
  });
  it('asks the clearinghouse with the tax ID and nothing about the asker', async () => {
    const seen: [string, RequestInit][] = [];
    await auditClearinghouse(undefined, (async (u: string, o: RequestInit) => { seen.push([u, o]); return new Response('[]'); }) as never)('general', { auditee_ein: 'eq.123456789' });
    expect(seen[0]![0]).toBe('https://api.fac.gov/general?auditee_ein=eq.123456789');
    expect(Object.keys(seen[0]![1].headers as object).sort()).toEqual(['accept', 'accept-profile', 'x-api-key']);
  });
  it('answers a question about a figure, and leaves the rest to a search', async () => {
    const { finances: f } = await readFinances(EIN, tools, NOW);
    expect(moneyAnswer('What was their revenue in 2023?', f)).toBe('Revenue: $280M in the year ending June 2023.');
    expect(moneyAnswer('How much is the CEO paid?', f)).toContain('do not split this by person');
    expect(moneyAnswer('what was revenue in 2011?', f)).toContain('no figure for 2011');
    for (const q of ['Why did their revenue change?', 'What programs do they spend on?', 'Who funds them?']) expect(moneyAsked(q)).toBeUndefined();
    for (const w of ['financials', 'show me their revenue', 'budget', 'go to finances', '990']) expect(namedSection(w)).toBe('money');
    expect(namedSection('website')).toBe('web');
  });
});

const vetter = { actor: '0x' + '1'.repeat(40), grant: 'member' as const, home: { role: 'vetter' as const, label: 'Robin Morgan' } };
const LEAD = 'SX-00001/1', JPEG = { type: 'image/jpeg' as const, data: '/9j/' + 'A'.repeat(200) };
function vault() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../../sos-lookup-mcp/schema-lists.sql', import.meta.url), 'utf8'));
  // Every column the table insists on gets a plain value. Only the id matters here.
  db.prepare("INSERT INTO directory_profiles (id, listing, name, name_key, record, created_at, updated_at, updated_by) VALUES (?, 'x', 'x', 'x', '{}', '', '', '')").run(LEAD);
  const prepare = (sql: string, values: unknown[] = []): never => ({ bind: (...v: unknown[]) => prepare(sql, v), all: async () => ({ results: db.prepare(sql).all(...values as never[]) }), first: async () => db.prepare(sql).get(...values as never[]) ?? null, run: async () => db.prepare(sql).run(...values as never[]), first: async () => db.prepare(sql).get(...values as never[]) ?? null }) as never;
  return { prepare, batch: async (s: { run(): Promise<unknown> }[]) => Promise.all(s.map(x => x.run())) } as never;
}
describe('where it is kept', () => {
  it('keeps figures in their own row and out of the discussion', async () => {
    const db = vault(), { finances } = await readFinances(EIN, tools, NOW);
    await keepDiscussion(db, vetter, LEAD, 'm1', [{ who: 'agent', words: 'Read.', finance: finances }]);
    expect((await held(db, LEAD))!.years[0]!.revenue).toBe(15_100_000);
    expect(JSON.stringify(await readDiscussion(db, vetter, LEAD))).not.toContain('15100000');
    // A source that does not answer takes nothing away. Another tax ID starts again.
    await keepFinances(db, LEAD, { ...finances, audits: [], silent: ['the Federal Audit Clearinghouse'] });
    expect((await held(db, LEAD))!.audits).toHaveLength(1);
    await keepFinances(db, LEAD, { ...finances, ein: '98-7654321', audits: [], silent: ['the Federal Audit Clearinghouse'] });
    expect((await held(db, LEAD))!.audits).toHaveLength(0);
    await expect(keepDiscussion(db, vetter, LEAD, 'm2', [{ who: 'agent', words: 'x', finance: { ...finances, note: 'private' } as Finances }])).rejects.toThrow();
  });
  it('keeps one small real picture for the website or a person, and nothing else', async () => {
    const db = vault();
    await keepImage(db, vetter, LEAD, 'site', { ...JPEG, source: 'https://harborlane.example.org/' });
    expect((await readImage(db, LEAD, 'site')).image).toMatchObject({ ...JPEG, source: 'https://harborlane.example.org/' });
    for (const bad of [{ type: 'image/svg+xml', data: JPEG.data }, { type: 'image/png', data: JPEG.data }, { ...JPEG, data: JPEG.data + 'A'.repeat(400_000) }, { ...JPEG, source: 'javascript:1' }]) await expect(keepImage(db, vetter, LEAD, 'site', bad)).rejects.toThrow();
    await expect(keepImage(db, vetter, LEAD, 'Gerald', JPEG)).rejects.toThrow();
    await expect(readImage(db, 'SX-00002/1', 'site')).rejects.toThrow(/no profile/);
    await keepImage(db, vetter, LEAD, 'site', null);
    expect((await readImage(db, LEAD, 'site')).image).toBeNull();
  });
});

describe('finances in the assistant', () => {
  const set = (more: Partial<LeadRow> = {}) => {
    let lead = { id: LEAD, name: 'Harbor Lane Alliance', updatedAt: at, status: 'Listed', ein: EIN, city: 'Pueblo', state: 'CO', topics: [], contacts: [], research: [], ...more } as LeadRow, kept: Finances | null = null, reads = 0;
    const turns: DiscussionTurn[] = [], about: [string, DiscussionEntry[]][] = [];
    const deps: UpdateDeps = { read: async () => structuredClone(lead), record: async a => { lead = { ...lead, ...a, contacts: (a.contacts as never) ?? lead.contacts, updatedAt: lead.updatedAt + '1' } as LeadRow; return { savedLead: structuredClone(lead) }; }, mark: async () => {}, research: async () => {}, ask: async () => ({ text: 'searched' }),
      finance: async ein => { reads++; return readFinances(ein, tools, NOW); }, about: async (k, e) => { about.push([k, e]); },
      discussion: { read: async () => ({ turns: structuredClone(turns), finances: kept }), keep: async e => { kept = e.find(x => x.finance)?.finance ?? kept; turns.push({ at, by: 'R', mine: true, entries: JSON.parse(JSON.stringify(e)) }); } },
      claim: async () => async () => {}, model: null, now: () => NOW };
    const run = (u: Record<string, unknown>, text?: string) => runUpdate(parseUpdate({ lead: LEAD, ...u }, text), deps);
    return { run, deps, about, reads: () => reads, edit: (m: Partial<LeadRow>) => { lead = { ...lead, ...m }; }, lead: () => lead };
  };
  it('reads them ahead once the tax ID is known, once, and offers who signed the audit', async () => {
    const t = set(), first = await t.run({ do: 'open' });
    expect(first.ahead[0]).toMatchObject({ purpose: 'Finance' });
    const read = await t.run({ do: 'finance' });
    expect(read.looked).toContain('Revenue was $15.1M');
    expect(read.finances!.years).toHaveLength(3);
    const next = await t.run({ do: 'open' });
    expect(next.ahead.some(a => a.purpose === 'Finance')).toBe(false);
    expect(next.finances!.headline).toContain('$15.1M');
    await t.run({ do: 'finance' });
    expect(t.reads()).toBe(1);
    const offer = signerOffers((await readFinances(EIN, tools, NOW)).people)[0]!;
    const saved = await t.run({ do: 'accept', items: [offer.id] });
    expect(saved.saved).toBeTruthy();
    expect(t.lead().contacts![0]).toMatchObject({ name: 'Gerald Fenwick', email: 'gfenwick@harborlane.example.org' });
    expect(t.about[0]![0]).toBe(personKey({ name: 'Gerald Fenwick' }));
    expect(t.about[0]![1][0]!.facts![0]!.text).toContain('federal audit');
  });
  it('never shows figures read under another tax ID, and asks for one when there is none', async () => {
    const t = set();
    await t.run({ do: 'finance' });
    t.edit({ ein: '98-7654321' });
    expect((await t.run({ do: 'open' })).finances).toBeUndefined();
    t.edit({ ein: '' });
    const none = await t.run({ do: 'finance' });
    expect([none.finances, none.note]).toEqual([undefined, expect.stringContaining('tax ID')]);
  });
  it('answers a question from the returns, and opens the financials when they are named', async () => {
    const t = set();
    expect((await t.run({ do: 'answer' }, 'What was their revenue in 2023?')).answer!.text).toContain('$280M');
    const asked = await t.run({ do: 'finance', again: true });
    expect([asked.show, asked.cards[0]!.id]).toEqual(['money', 'at:money']);
  });
});

describe('a person the audit names', () => {
  it('is found by the name they go by, with the address they signed with', async () => {
    const lead = { id: LEAD, name: 'Harbor Lane Alliance', updatedAt: at, status: 'Listed', website: 'https://harborlane.example.org/' } as LeadRow, { people } = await readFinances(EIN, tools, NOW);
    const got = await findWho(lead, { name: 'Jerry Fenwick' }, null, { signers: people, find: async () => ({ status: 'ok', hits: [] }), dig: async () => null as never }, NOW);
    expect(got!.standing).toBe('here');
    expect(got!.offers[0]!.change).toMatchObject({ contact: { name: 'Gerald Fenwick', email: 'gfenwick@harborlane.example.org', phone: '303-555-0130 x1011' } });
  });
});

describe('pictures', () => {
  const names = ['Gerald Fenwick', 'Jerry Fenwick'], base = 'https://harborlane.example.org/about/team';
  it('takes a photo only when the page ties it to the name', () => {
    expect(portraitOf('<img src="/a.jpg" alt="Photo of Jerry Fenwick">', base, names)).toBe('https://harborlane.example.org/a.jpg');
    expect(portraitOf('<div><img src="/b.jpg"><h3>Jerry Fenwick, Ph.D.</h3></div>', base, names)).toBe('https://harborlane.example.org/b.jpg');
    expect(portraitOf('<img src="/c.jpg"><h3>Mara Quill</h3><h3>Jerry Fenwick</h3>', base, names)).toBeUndefined();
    expect(portraitOf('<img src="/d.jpg" alt="Jerry Fenwick and Mara Quill">', base, names)).toBeUndefined();
    expect(portraitOf('<img src="/logo.png"><p>Jerry Fenwick</p>', base, names)).toBeUndefined();
  });
  it('follows the pages about people, and tries www where the bare address is only a frame', async () => {
    const pages: Record<string, string> = { 'https://harborlane.example.org/': '<frameset><frame src="x"></frameset>', 'https://www.harborlane.example.org/': '<a href="/about-us/our-board-of-directors">Board</a>' + ' '.repeat(4000), 'https://www.harborlane.example.org/about-us/our-board-of-directors': '<img src="/b.jpg"><p>Jerry Fenwick</p>' };
    const got = await findPortrait('https://harborlane.example.org/', names, async u => ({ outcome: pages[u] ? 'ok' : 'not_found_in_source', body: pages[u] ?? '' }), async u => ({ ...JPEG, data: JPEG.data + (u.endsWith('/b.jpg') ? '' : 'B') }), async () => ({ photo: true, people: 1, ages: 'adults' as const }));
    expect(got).toMatchObject({ ...JPEG, people: 1, source: 'https://www.harborlane.example.org/about-us/our-board-of-directors' });
  });
  it('takes one website picture, keeps it, and takes another only when the site changed or it is asked for', async () => {
    let lead = { id: LEAD, name: 'Harbor Lane', updatedAt: at, status: 'Listed', website: 'https://harborlane.example.org' } as LeadRow, shots = 0;
    const kept = new Map<string, never>(), deps: PictureDeps = { read: async () => lead, now: () => NOW, kept: async a => kept.get(a) ?? null, keep: async (a, i) => { if (i) kept.set(a, { source: '', ...i, at } as never); else kept.delete(a); }, claim: async () => async () => {}, shoot: async () => { shots++; return JPEG; } };
    expect((await runPicture({ lead: LEAD }, deps)).picture).toMatchObject({ source: 'https://harborlane.example.org/', src: expect.stringMatching(/^data:image\/jpeg;base64,/) });
    await runPicture({ lead: LEAD }, deps);
    expect(shots).toBe(1);
    lead = { ...lead, website: 'https://new.example.org/' };
    expect((await runPicture({ lead: LEAD }, deps)).picture!.source).toBe('https://new.example.org/');
    await runPicture({ lead: LEAD, again: true }, deps);
    expect(shots).toBe(3);
    expect((await runPicture({ lead: LEAD, again: true }, { ...deps, shoot: async () => null })).picture!.source).toBe('https://new.example.org/');
  });
  it('tries www when a page draws blank', async () => {
    const asked: string[] = [], shot = siteShot({ quickAction: async (_, o) => { asked.push(String(o.url)); const full = String(o.url).includes('www.'); return new Response(Uint8Array.from(atob('/9j/' + 'A'.repeat(full ? 20_000 : 400)), c => c.charCodeAt(0)), { headers: { 'content-type': 'image/jpeg' } }); } });
    expect((await shot('https://harborlane.example.org/'))!.data.length).toBeGreaterThan(5000);
    expect(asked).toEqual(['https://harborlane.example.org/', 'https://www.harborlane.example.org/']);
  });
  it('accepts a photo only for a person, and only as a small real picture', () => {
    expect(() => parseUpdate({ lead: LEAD, do: 'picture', image: JPEG })).toThrow();
    expect(() => parseUpdate({ lead: LEAD, do: 'picture', person: 'pabc', image: { type: 'image/jpeg', data: 'PHN2Zz4='.repeat(40) } })).toThrow();
    expect(parseUpdate({ lead: LEAD, do: 'picture', person: 'pabc', image: JPEG }).image).toEqual(JPEG);
  });
});
