// What the vetter means: which part of the record a message is about, whatever step is on screen.
import { describe, expect, it, vi } from 'vitest';
import type { Brief } from '../../src/assistant/organization-brief.js';
import { pageText } from '../../src/assistant/organization-brief.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';
import { namedSection, readIntent, type Intent } from '../../src/assistant/update-intent.js';
import { runUpdate, type UpdateDeps } from '../../src/assistant/update-organization.js';
import { findWho, type Who } from '../../src/assistant/update-who.js';

const at = '2026-12-16T12:00:00.000Z', org = 'Lantern Route Alliance';
const lead = (more: Partial<LeadRow> = {}): LeadRow => ({ id: 'SX-1/1', name: org, updatedAt: at, status: 'Listed', city: 'Pueblo', state: 'CO', topics: [], website: 'https://lantern.example.org/', mission: '', ein: '', registration: null, source: '', notes: '', ...more });
const model = (value: unknown) => { const read = vi.fn(async (_: { input: unknown }) => ({ value, tokensIn: 1, tokensOut: 1 })); return { read, m: { name: 'm', read } as never }; };

describe('sections', () => {
  it.each([['website', 'web'], ['Website?', 'web'], ['go to the website', 'web'], ['show me their address', 'place'], ['contacts', 'contact'], ['contact info', 'contact'], ['email', 'contact'], ['mission', 'work'], ['what they do', 'work'], ['EIN', 'identity'],
    ['Pueblo, CO', undefined], ['Ronald Macfarlane', undefined], ['Their website is https://lantern.example.org', undefined], ['yes', undefined]])('%s', (text, section) => expect(namedSection(text)).toBe(section));
  it('masks contact details before the model sees them, and takes only a name that was typed', async () => {
    const a = model({ section: 'contact', wants: 'find', person: 'Ronald Macfarlane' });
    expect(await readIntent('can you dig up stuff on ronald macfarlane, ron@lantern.example.org', 'Where are they?', org, a.m)).toEqual({ section: 'contact', wants: 'find', person: 'Ronald Macfarlane' });
    expect(JSON.stringify(a.read.mock.calls)).not.toContain('ron@');
    expect(await readIntent('who runs it', '', org, model({ section: 'contact', wants: 'find', person: 'Someone Invented' }).m)).toEqual({ section: 'contact', wants: 'find' });
    expect(await readIntent('hm', '', org, model({ section: 'none', wants: 'other', person: '' }).m)).toBeNull();
  });
});

describe('in the assistant', () => {
  const run = (row = lead(), intent?: Intent | null, who: Who | null = null) => {
    let held = row; const asked = vi.fn(async () => intent ?? null);
    const deps = { read: async () => held, record: async (a: object) => ({ savedLead: held = { ...held, ...a } as LeadRow }), mark: async () => {}, research: async () => {}, ask: async () => ({ text: '' }), claim: async () => async () => {}, model: null, now: () => Date.parse(at), discussion: { read: async () => [], keep: async () => {} },
      match: async () => ({ at, matches: [], checked: [] }), site: async () => null, who: async () => who, ...(intent !== undefined && { intent: asked }) } as unknown as UpdateDeps;
    return { asked, send: (m: object) => runUpdate({ lead: row.id, do: 'answer', card: 'match', ...m }, deps) };
  };
  it('goes to the website and reads it, whatever step is on screen', async () => {
    const { send, asked } = run(lead(), null);
    expect(await send({ text: 'website' })).toMatchObject({ show: 'web', look: { purpose: 'Website', site: 'https://lantern.example.org/' } });
    // Asked in words to read it again, the site on the record is read now.
    for (const text of ['Read their website again', 'refresh', 'rescan the site for new photos', 'Check the website for photos'])
      expect((await send({ text })).look, text).toMatchObject({ purpose: 'Website', site: 'https://lantern.example.org/' });
    expect(asked).not.toHaveBeenCalled();
  });
  it('opens a part of the record and says what it holds', async () =>
    expect(await run().send({ text: 'address' })).toMatchObject({ show: 'place', cards: expect.arrayContaining([expect.objectContaining({ step: 'place', text: expect.stringContaining('Pueblo, CO') })]) }));
  it('never takes a yes on one card as a yes to another', async () => {
    for (const card of ['at:web', 'who:Ronald Macfarlane']) expect(await run().send({ card, text: 'yes' })).toMatchObject({ note: expect.stringContaining('Tell me the detail') });
    expect((await run().send({ card: 'at:web', text: 'yes' })).yes).toBeUndefined();
  });
  it('looks for people when none can be reached yet', async () =>
    expect(await run().send({ text: 'contacts' })).toMatchObject({ show: 'contact', look: { purpose: 'Governance' } }));
  it('goes to a person named anywhere, from any step', async () => {
    expect(await run().send({ text: 'look up Ronald Macfarlane' })).toMatchObject({ show: 'contact', look: { purpose: 'Who', name: 'Ronald Macfarlane' } });
    expect(await run(lead(), { section: 'contact', wants: 'find', person: 'Ronald Macfarlane' }).send({ text: 'i want more on ronald macfarlane' })).toMatchObject({ show: 'contact', look: { purpose: 'Who', name: 'Ronald Macfarlane' } });
  });
  it('still saves nothing on its own, and works when the model is away', async () => {
    const { send } = run(lead(), null), r = await send({ text: 'Ronald Macfarlane' });
    expect(r.saved).toBeUndefined();
  });
  it('keeps the panel on the person who was looked up', async () => {
    const offer = { id: 'who-1', change: { contact: { name: 'Ronald Macfarlane', email: '', phone: '', role: 'Vice Chair' } }, label: 'Ronald Macfarlane', value: 'Ronald Macfarlane · Vice Chair', source: { label: 'Who we are', url: 'https://lantern.example.org/who-we-are' }, sure: true, basis: 'On their own website' };
    const r = await run(lead(), null, { standing: 'here', text: 'They are Vice Chair.', sources: [], offers: [offer] }).send({ do: 'who', name: 'Ronald Macfarlane' });
    expect(r).toMatchObject({ ran: 'Who', show: 'contact', cards: expect.arrayContaining([expect.objectContaining({ id: 'who:Ronald Macfarlane', step: 'contact', text: 'Save this for Ronald Macfarlane?' })]) });
    expect(r.cards[0]!.id).toBe('who:Ronald Macfarlane');
  });
});

describe('a board member known by where they work', () => {
  const text = 'Board of Directors\nAna Ortiz\nChair\nBridgeway Tires\nRonald Macfarlane\nVice Chair\nHalden Freight\nJo Lind\nDirector\nOrrin Bank';
  const brief = (): Brief => ({ evidence: [{ id: 'e1', kind: 'page', title: 'Who we are', url: 'https://lantern.example.org/who-we-are', observedAt: at, text }], fields: [], topics: [], people: [{ name: 'Ronald Macfarlane', role: 'Vice Chair', current: 'current', evidence: 'e1', quote: 'Ronald Macfarlane Vice Chair' }], programs: [], partners: [], overview: [], questions: [], trace: { model: 'm', turns: 1, pages: 1, tokensIn: 0, tokensOut: 0, kept: 1, dropped: 0 } } as Brief);
  const look = async (says: { employer: string; excerpt: number }, hits: { title: string; url: string; snippet: string }[]) => {
    const queries: string[] = [], reads = [brief()];
    const got = await findWho(lead(), { name: 'Ronald Macfarlane' }, null, { model: model(says).m, dig: (async () => reads.shift() ?? { ...brief(), evidence: [], people: [] }) as never, find: async q => { queries.push(q); return { status: 'ok', hits: /linkedin|email|@/i.test(q) ? hits : [] }; } });
    return { got: got!, queries };
  };
  const profile = { title: 'Ronald Macfarlane - Halden Freight | LinkedIn', url: 'https://www.linkedin.com/in/rmacfarlane', snippet: 'Director of Operations at Halden Freight' };
  it('finds the profile through their employer, and says that is why', async () => {
    const { got, queries } = await look({ employer: 'Halden Freight', excerpt: 0 }, [{ ...profile, title: 'Ronald Macfarlane - Realtor | LinkedIn', url: 'https://www.linkedin.com/in/other', snippet: '' }, profile]);
    expect(queries).toContain('"Ronald Macfarlane" Halden Freight LinkedIn');
    expect(got.offers[0]!.change).toMatchObject({ contact: { linkedin: 'https://www.linkedin.com/in/rmacfarlane', role: 'Vice Chair' } });
    expect(got.text).toMatch(/They work at Halden Freight, according to Who we are.*It names Halden Freight/);
  });
  it('does not use an employer the page never printed', async () => {
    const { got } = await look({ employer: 'Invented Corp', excerpt: 0 }, [{ ...profile, title: 'Ronald Macfarlane - Invented Corp | LinkedIn', snippet: '' }]);
    expect(JSON.stringify(got)).not.toMatch(/Invented Corp|linkedin\.com/);
  });
  it('takes a printed address that spells their name, never one from a site that sells them', async () => {
    const hit = (url: string) => ({ title: 'Ronald Macfarlane, Halden Freight', url, snippet: 'Contact rmacfarlane@haldenfreight.example.com' });
    const none = { employer: 'Halden Freight', excerpt: 0 };
    expect((await look(none, [hit('https://rocketreach.co/ronald')])).got.offers[0]!.change).toMatchObject({ contact: { email: '' } });
    expect((await look(none, [hit('https://news.example.com/speakers')])).got.offers[0]!.change).toMatchObject({ contact: { email: 'rmacfarlane@haldenfreight.example.com' } });
  });
  it('keeps a role that repeats down a list with each person', () =>
    expect(pageText('<p>Jo Lind</p><p>Director</p><p>Orrin Bank</p><p>Kai Moss</p><p>Director</p>').text.match(/Director/g)).toHaveLength(2));
});
