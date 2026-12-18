// Records under one name, sorted into organizations: what ties two entries together, and what on the form picks one out.
import { describe, expect, it } from 'vitest';
import { findRecords, namesIn, parseClues } from '../../src/assistant/organization-records.js';
import type { CheckTools } from '../../src/assistant/update-checks.js';
import { otherIds } from '../../../sos-lookup-mcp/src/profile/organization-ids.js';
import { leadFields } from './store';
import { keepDiscussion, readDiscussion } from './store';
import { readIds } from './store';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
const vetter = { actor: '0x' + '1'.repeat(40), grant: 'member', home: { role: 'vetter', label: 'Robin Morgan' } } as never;
function vault() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../../sos-lookup-mcp/schema-lists.sql', import.meta.url), 'utf8'));
  db.prepare("INSERT INTO directory_profiles (id, listing, name, name_key, record, created_at, updated_at, updated_by) VALUES (?, 'x', 'x', 'x', '{}', '', '', '')").run('SX-9');
  const prepare = (sql: string, values: unknown[] = []): never => ({ bind: (...v: unknown[]) => prepare(sql, v), all: async () => ({ results: db.prepare(sql).all(...values as never[]) }), first: async () => db.prepare(sql).get(...values as never[]) ?? null, run: async () => db.prepare(sql).run(...values as never[]) }) as never;
  return { prepare, batch: async (s: { run(): Promise<unknown> }[]) => Promise.all(s.map(x => x.run())) } as never;
}

const at = '2026-12-16T12:00:00Z', NAME = 'Shelter Harbor Inc';
const charity = (more = {}) => ({ registry: 'Charity registry', number: '1', name: NAME, ein: '', registerNumber: '', status: 'Active', maySolicit: true, city: 'Albany', state: 'NY', asOf: at, url: 'https://registers.example.org/c', ...more });
const entry = (authority: string, more = {}) => ({ authority, number: 'N' + authority.slice(-3), name: NAME.toUpperCase(), type: 'Nonprofit corporation', status: 'Active', city: 'Albany', state: 'NY', formed: '', agent: '', people: [], url: 'https://registers.example.org/' + authority, ...more });
const tax = (ein: string, city: string, state: string) => ({ ein, name: NAME.toUpperCase(), city, state, ruling: '199001' });
const states: Record<string, object> = {
  NY: { rows: [entry('RA000628')], taxExempt: [tax('111111111', 'Albany', 'NY')] },
  CO: { rows: [entry('RA000599', { status: 'Withdrawn' })], charities: [charity({ number: 'C9', ein: '111111111', city: 'Boulder', state: 'CO' })] },
  OH: { outcome: 'access_required', charities: [charity({ number: '', ein: '111111111', status: 'In compliance' })] },
  TX: { rows: [entry('RA000637', { city: 'Waco', state: 'TX' })], taxExempt: [tax('222222222', 'Waco', 'TX')] },
  FL: { rows: [entry('RA000603', { ein: '333333333', status: 'Inactive' })] },
  VA: { rows: [entry('RA000639', { city: 'Norfolk', state: 'VA' })] },
  CA: { outcome: 'source_unavailable' } };
const returns: Record<string, object> = { '111111111': { name: NAME, city: 'Albany', state: 'NY', phone: '5185550131', website: 'WWW.SHELTERHARBOR.EXAMPLE.ORG', people: [{ name: 'TOVA RUSK', role: 'CEO' }] }, '222222222': { name: NAME, city: 'Waco', state: 'TX', phone: '', website: 'wacoharbor.example.org', people: [] } };
const sent: Record<string, unknown>[] = [];
const tools = { listed: async (ein: string) => ein !== '333333333', read: async (a: Record<string, unknown>) => { sent.push(a);
  return { outcome: 'ok', observedAt: at, source: '', label: '', url: '', rows: [], record: a.source === 'irs-form-990' ? returns[String(a.ein)] ?? null : a.source === 'propublica-nonprofit-explorer' ? { organization: { name: NAME, city: 'Albany', state: 'NY' } } : null, ...(a.source === 'state-business-register' && states[String(a.state)]) }; } } as unknown as CheckTools;
const look = (form: object, known = []) => findRecords(parseClues({ name: NAME, ...form })!, tools, known, Date.parse(at));

describe('one organization in many registers', () => {
  it('ties entries by tax ID, then by name and place, and keeps namesakes apart', async () => {
    const { groups, missed, states: read } = await look({ website: 'https://shelterharbor.example.org/about' });
    const [first] = groups;
    expect(first).toMatchObject({ ein: '11-1111111', fits: true, website: 'shelterharbor.example.org', reasons: ['Website matches shelterharbor.example.org'], main: 'business|NY|N628' });
    expect(first!.records.map(r => [r.kind, r.state, r.how, r.ok])).toEqual([['ein', 'NY', 'number', 'good'], ['business', 'NY', 'place', 'good'], ['business', 'CO', 'place', 'lapsed'], ['charity', 'CO', 'number', 'good'], ['charity', 'OH', 'number', 'good']]);
    expect(groups.filter(g => g.fits).length).toBe(1);
    expect(groups.find(g => g.ein === '22-2222222')!.records.length).toBe(2);
    expect(groups.find(g => !g.ein)).toMatchObject({ place: 'Norfolk, VA' });
    expect([missed, read]).toEqual([['California'], 23]);
  });
  it('offers a tax ID the IRS no longer lists as an earlier one, and does not choose it', async () => {
    const old = (await look({ website: 'shelterharbor.example.org' })).groups.find(g => g.ein === '33-3333333')!;
    expect(old).toMatchObject({ near: '111111111', fits: false });
    expect(old.records[0]).toMatchObject({ kind: 'ein', status: 'Not on the current IRS list', ok: 'lapsed' });
  });
  it('uses the email domain, phone, people, tax ID or place on the form', async () => {
    const ein = async (form: object) => (await look(form)).groups.filter(g => g.fits).map(g => g.ein);
    for (const form of [{ mail: ['shelterharbor.example.org'] }, { phones: ['(518) 555-0131'] }, { people: ['Tova Rusk'] }, { ein: '11-1111111' }, { name: '', ein: '111111111' }]) expect(await ein(form)).toEqual(['11-1111111']);
    expect(await ein({ city: 'Waco', state: 'TX' })).toEqual(['22-2222222']);
    expect(await ein({ mail: ['gmail.com'] })).toEqual([]);
  });
  it('sends no email, phone, person or website to a register', async () => {
    sent.length = 0;
    await look({ website: 'shelterharbor.example.org', mail: ['shelterharbor.example.org'], phones: ['518-555-0131'], people: ['Tova Rusk'] });
    expect(JSON.stringify(sent)).not.toMatch(/example|0131|Tova|Rusk/i);
  });
  it('says what is already in the funnel', async () => {
    const { groups } = await look({}, [{ id: 'SX-9', name: 'Harbor', otherIds: [{ kind: 'ein', number: '22-2222222', state: 'TX' }] }] as never);
    expect(groups.find(g => g.ein === '22-2222222')!.known).toEqual({ id: 'SX-9', name: 'Harbor' });
  });
  it('reads a name typed with "dba" as two names of one organization', async () => {
    expect(namesIn('Shelter Harbor Inc. Dba Harbor Centers')).toEqual(['Shelter Harbor Inc.', 'Harbor Centers']);
    expect(namesIn('Plover House (formerly known as Plover Table)')).toEqual(['Plover House', 'Plover Table']);
    for (const n of ['Dbar Ranch Ministries', 'Friends of Akron (Ohio)']) expect(namesIn(n)).toEqual([n]);
    const { groups } = await look({ name: 'Harbor Centers d/b/a Shelter Harbor Inc', website: 'shelterharbor.example.org' });
    expect(groups[0]).toMatchObject({ ein: '11-1111111', fits: true });
  });
  it('finds an organization that files under another name by the website on its return', async () => {
    const listed = { ...tools, read: async (a: Record<string, unknown>) => a.source === 'nonprofit-search' ? { outcome: 'ok', observedAt: at, rows: [{ EIN: '111111111', NAME: NAME, CITY: 'Albany', STATE: 'NY' }] } : a.source === 'state-business-register' && a.name === 'Harbor Centers' ? { outcome: 'not_found_in_source', observedAt: at, rows: [] } : tools.read(a) } as never as CheckTools;
    const under = (form: object) => findRecords(parseClues({ name: 'Harbor Centers', ...form })!, listed, [], Date.parse(at));
    const [first] = (await under({ website: 'shelterharbor.example.org' })).groups;
    expect(first).toMatchObject({ ein: '11-1111111', fits: true });
    expect(first!.records.length).toBe(5);
    expect((await under({})).groups).toEqual([]);
    // A name the web search gave is looked up, and is not chosen for the vetter.
    const also = (await under({ also: [NAME] })).groups;
    expect(also.length).toBeGreaterThan(1);
    expect(also.some(g => g.fits)).toBe(false);
  });
  it('needs a name or a tax ID', () => { expect(parseClues({ website: 'a.org' })).toBeNull(); expect(parseClues({ ein: '12-3456789' })).toMatchObject({ ein: '123456789' }); });
});

describe('what is kept', () => {
  const id = { kind: 'business', state: 'CO', authority: 'RA000599', number: '20111619280', status: 'Withdrawn', url: 'https://registers.example.org/co', observedAt: at };
  const base = { name: NAME, state: 'NY', city: 'Albany', topics: [], website: '', source: 'x', registration: { authority: 'RA000628', number: '847357' }, notes: '', ein: '11-1111111' };
  it('keeps each number once and never repeats the main ones', () => {
    expect(otherIds([id, id, { ...id, state: 'NY', authority: 'RA000628', number: '847357' }, { kind: 'ein', state: '', number: '11-1111111' }, { kind: 'ein', state: 'FL', number: '33-3333333' }], base)).toMatchObject([{ number: '20111619280' }, { number: '33-3333333' }]);
    for (const bad of [{ ...id, authority: 'x' }, { ...id, url: 'javascript:1' }, { kind: 'ein', state: '', number: '5' }, { ...id, kind: 'other' }]) expect(otherIds([bad])).toBeNull();
  });
  it('is kept in its own row, replaced whole, and stays out of the discussion and the ledger', async () => {
    const db = vault(), kept = async () => (await readIds(db, ['SX-9'])).get('SX-9');
    await keepDiscussion(db, vetter, 'SX-9', 'm1', [{ who: 'saved', words: 'Kept 1.', ids: [id] as never }]);
    expect(await kept()).toMatchObject([{ number: '20111619280', status: 'Withdrawn' }]);
    expect(JSON.stringify(await readDiscussion(db, vetter, 'SX-9'))).not.toContain('20111619280');
    await keepDiscussion(db, vetter, 'SX-9', 'm2', [{ who: 'saved', words: 'Cleared.', ids: [] }]);
    expect(await kept()).toEqual([]);
    await expect(keepDiscussion(db, vetter, 'SX-9', 'm3', [{ who: 'saved', words: 'x', ids: [{ ...id, url: 'javascript:1' }] as never }])).rejects.toThrow();
    expect('otherIds' in leadFields({ ...base, otherIds: [id] })).toBe(false);
  });
});

describe('an organization whose tax ID is filed under another name', () => {
  it('asks the registers for the filed name too, and joins what they hold under it', async () => {
    const FILED = 'CALVARY BIBLE EVANGELICAL FREE CHURCH', asked: string[] = [];
    const calvary = { listed: async () => true, read: async (a: Record<string, unknown>) => {
      if (a.source === 'state-business-register') asked.push(String(a.name));
      const held = a.source === 'state-business-register' && a.state === 'CO' && String(a.name).toUpperCase() === FILED
        ? { rows: [{ authority: 'RA000599', number: '19911085078', name: FILED, type: 'Nonprofit corporation', status: 'Good Standing', city: 'Boulder', state: 'CO', formed: '', agent: '', people: [], url: 'https://registers.example.org/co' }] } : {};
      return { outcome: 'ok', observedAt: at, source: '', label: '', url: '', rows: [], record: a.source === 'propublica-nonprofit-explorer' ? { organization: { name: FILED, city: 'Boulder', state: 'CO' } } : null, ...held };
    } } as unknown as CheckTools;
    const { groups } = await findRecords(parseClues({ name: 'Calvary Bible Church', city: 'Boulder', state: 'CO', ein: '84-6039364' })!, calvary, [], Date.parse(at));
    expect(asked).toContain(FILED);
    expect(groups[0]!.records.map(r => [r.kind, r.number])).toEqual([['ein', '84-6039364'], ['business', '19911085078']]);
  });
});
