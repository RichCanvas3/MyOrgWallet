// A name the vetter typed: is this person at the organization, and only then, how to reach them.
import { describe, expect, it, vi } from 'vitest';
import type { Brief } from '../../src/assistant/organization-brief.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';
import { parseUpdate, runUpdate, type UpdateDeps } from '../../src/assistant/update-organization.js';
import { askedAbout, findWho, proper, spellings, type Who } from '../../src/assistant/update-who.js';

const at = '2026-12-16T12:00:00.000Z', org = 'Lantern Route Alliance';
const lead = (more: Partial<LeadRow> = {}): LeadRow => ({ id: 'SX-1/1', name: org, updatedAt: at, status: 'Listed', city: '', state: '', topics: [], website: 'https://lantern.example.org/', mission: '', ein: '', registration: null, source: '', notes: 'Private note', contacts: [], sites: [], evidence: [], research: [], ...more });
const page = (id: string, url: string, text: string, title = 'Page') => ({ id, kind: 'page' as const, title, url, observedAt: at, text });
const brief = (more: Partial<Brief>): Brief => ({ evidence: [], fields: [], topics: [], people: [], programs: [], partners: [], overview: [], questions: [], trace: { model: 'm', turns: 1, pages: 3, tokensIn: 0, tokensOut: 0, kept: 1, dropped: 0 }, ...more });
const team = page('e1', 'https://lantern.example.org/team', 'Ronald Macfarlane, Program Director', 'Our team');
const here = brief({ evidence: [team], people: [{ name: 'Ronald Macfarlane', role: 'Program Director', current: 'current', evidence: 'e1', quote: 'Ronald Macfarlane, Program Director' }] });
type Hit = { title: string; url: string; snippet: string };
function tools(reads: Brief[], hits: (q: string) => Hit[] = () => []) {
  const queries: string[] = [], dig = vi.fn(async (_input: unknown, _until: number) => reads.shift() ?? brief({}));
  return { queries, dig, t: { dig: dig as never, find: async (q: string) => { queries.push(q); return { status: 'ok', hits: hits(q) }; } } };
}
const profile = (slug: string, says: string): Hit => ({ title: 'Ronald Macfarlane - ' + says + ' | LinkedIn', url: 'https://www.linkedin.com/in/' + slug, snippet: '' });

describe('names', () => {
  it('tries the other ways a name is written, the typed one first', () => {
    expect(spellings('Ronald Macfarlane')).toEqual(expect.arrayContaining(['Ronald McFarlane', 'Ron Macfarlane']));
    expect(spellings('Ronald Macfarlane')[0]).toBe('Ronald Macfarlane');
    expect(spellings('Ana Ortiz')).toEqual(['Ana Ortiz']);
    expect(proper('ronald macfarlane')).toBe('Ronald Macfarlane');
  });
  it.each([['Find an email or LinkedIn for Ronald Macfarlane', 'Ronald Macfarlane'], ['look up Ronald Macfarlane', 'Ronald Macfarlane'], ['Who is Ronald Macfarlane?', 'Ronald Macfarlane'], ['Who leads this organization?', undefined], ['Find their website', undefined], ['look up Lantern Route Alliance', undefined]])('%s', (text, name) => expect(askedAbout(text, org)).toBe(name));
});

describe('looking', () => {
  it('stops when nothing connects them, so a namesake’s profile is never offered', async () => {
    const { t, dig, queries } = tools([brief({})], () => [profile('ronald-macfarlane-9', 'Realtor')]);
    const got = (await findWho(lead(), { name: 'Ronald Macfarlane' }, null, t))!;
    expect(got).toMatchObject({ standing: 'none', offers: [], text: expect.stringMatching(/Nothing connects Ronald Macfarlane to Lantern Route Alliance, also as .*could belong to someone else/) });
    expect(dig).toHaveBeenCalledTimes(1);
    expect(queries.some(q => /linkedin|email/i.test(q))).toBe(false);
  });
  it('once they are found there, looks for an email and a profile that names the organization', async () => {
    const mail = brief({ evidence: [page('e1', 'https://lantern.example.org/contact', 'Ronald Macfarlane ronald@lantern.example.org', 'Contact')], contacts: [{ name: 'Ronald Macfarlane', email: 'ronald@lantern.example.org', evidence: 'e1', quote: 'Ronald Macfarlane ronald@lantern.example.org' }] });
    const { t, queries, dig } = tools([here, mail], q => /linkedin/i.test(q) ? [profile('ronald-macfarlane-9', 'Realtor'), profile('gmacfarlane', org)] : []);
    const got = (await findWho(lead({ contacts: [{ name: 'Rowan Ellery', email: 'private@example.org', phone: '' }] }), { name: 'Ronald Macfarlane' }, null, t))!;
    expect(got.standing).toBe('here');
    expect(got.offers).toEqual([expect.objectContaining({ sure: true, change: { contact: expect.objectContaining({ name: 'Ronald Macfarlane', role: 'Program Director', email: 'ronald@lantern.example.org', linkedin: 'https://www.linkedin.com/in/gmacfarlane' }) } })]);
    expect(queries).toContain('"Ronald Macfarlane" "@lantern.example.org"');
    expect(JSON.stringify([queries, dig.mock.calls])).not.toMatch(/Rowan|private@|Private note/);
  });
  it('says what it did not find, and never guesses an address', async () => {
    const { t } = tools([here], q => /linkedin/i.test(q) ? [profile('ronald-macfarlane-9', 'Realtor')] : []), got = (await findWho(lead(), { name: 'Ronald Macfarlane' }, null, t))!;
    expect(got.text).toMatch(/I do not guess one\. I found a LinkedIn profile with this name, but it does not mention Lantern Route Alliance/);
    expect(got.offers[0]!.change).toMatchObject({ contact: { email: '' } });
    expect(JSON.stringify(got.offers)).not.toMatch(/linkedin\.com/);
  });
  it('does not take a page that names the two in different places, nor a past role', async () => {
    const far = brief({ evidence: [page('e1', 'https://news.example.com/a', 'Ronald Macfarlane opened a bakery. ' + 'x '.repeat(400) + org + ' held a dinner.')], people: [{ name: 'Ronald Macfarlane', role: 'Owner', current: 'current', evidence: 'e1', quote: 'Ronald Macfarlane' }] });
    expect((await findWho(lead(), { name: 'Ronald Macfarlane' }, null, tools([far]).t))!.standing).toBe('none');
    const old = brief({ evidence: [team], past: [{ name: 'Ronald Macfarlane', role: 'Treasurer', evidence: 'e1', quote: 'former Treasurer' }] });
    expect(await findWho(lead(), { name: 'Ronald Macfarlane' }, null, tools([old]).t)).toMatchObject({ standing: 'past', offers: [] });
  });
  it('shows another spelling as something to check', async () => {
    const ron = brief({ evidence: [team], people: [{ name: 'Ron McFarlane', role: 'Driver Trainer', current: 'current', evidence: 'e1', quote: 'Ron McFarlane' }] });
    expect(await findWho(lead(), { name: 'Ronald Macfarlane' }, null, tools([ron]).t)).toMatchObject({ standing: 'here', text: expect.stringMatching(/You typed Ronald Macfarlane, so check/), offers: [{ sure: false, label: 'Ron McFarlane' }] });
  });
  it('goes on to look when the vetter already put them on the record', async () => {
    const { t, dig } = tools([brief({}), brief({})]), got = (await findWho(lead({ contacts: [{ name: 'Ronald Macfarlane', email: '', phone: '' }] }), { name: 'Ronald Macfarlane' }, null, t))!;
    expect(got).toMatchObject({ standing: 'saved', offers: [], text: expect.stringMatching(/is on your record\. No public page/) });
    expect(dig).toHaveBeenCalledTimes(2);
  });
  it('is unavailable, not empty, when no search answered', async () => {
    expect(await findWho(lead(), { name: 'Ronald Macfarlane' }, null, { dig: (async () => null) as never, find: async () => ({ status: 'unavailable', hits: [] }) })).toBeNull();
  });
});

describe('in the assistant', () => {
  const run = (got: Who | null, row = lead({ ein: '12-3456789' })) => {
    let held = row; const kept: unknown[] = [], who = vi.fn(async () => got);
    const deps = { read: async () => held, record: async (a: object) => ({ savedLead: held = { ...held, ...a } as LeadRow }), mark: async () => {}, research: async () => {}, ask: async () => ({ text: '' }), claim: async () => async () => {}, model: null, now: () => Date.parse(at), who, discussion: { read: async () => [], keep: async (e: unknown[]) => { kept.push(...e); } } } as unknown as UpdateDeps;
    return { who, kept, send: (m: object) => runUpdate({ lead: row.id, do: 'open', ...m }, deps) };
  };
  it('checks a name typed on its own, or asked about, before it offers to save it', async () => {
    const { send } = run(null);
    for (const text of ['Ronald Macfarlane', 'find an email for Ronald Macfarlane']) {
      const r = await send({ do: 'answer', card: 'ask:contact', text });
      expect(r.look).toEqual({ purpose: 'Who', label: 'Looking up Ronald Macfarlane at ' + org, name: 'Ronald Macfarlane' });
      expect(r.confirm).toBeUndefined();
    }
    expect((await send({ do: 'answer', card: 'ask:contact', text: 'Ronald Macfarlane, ronald@lantern.example.org' })).look).toBeUndefined();
  });
  it('asks before saving someone it could not place there', async () => {
    const { send } = run({ standing: 'none', text: 'Nothing connects them.', sources: [], offers: [] });
    expect(await send({ do: 'who', name: 'Ronald Macfarlane' })).toMatchObject({ ran: 'Who', answer: { text: 'Nothing connects them.' }, confirm: { items: [{ value: 'Ronald Macfarlane' }] } });
    expect(() => parseUpdate({ lead: 'SX-1/1', do: 'who', name: 'x' })).toThrow(/first and last name/);
  });
});
