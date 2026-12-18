// A website the vetter names: read whole, proposed once, and never saved before they say yes. No network or model.
import { expect, it, vi } from 'vitest';
import { runUpdate, type UpdateDeps, type UpdateRequest } from '../../src/assistant/update-organization.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';
import { namedSite, readSite, shownMail, siteFacts } from '../../src/assistant/update-site.js';
import { pageText } from '../../src/assistant/organization-brief.js';
import type { DiscussionTurn } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';

const HOME = `<html><head><title>Harbor Light Alliance</title></head><body><h2>Our Mission: We train drivers and dock workers to recognize trafficking and report it.</h2>
  <a href="/contact/">Contact us</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a><a href="https://www.instagram.com/some.partner/">Partner</a>
  <footer><div>PO Box 816<br>Englewood, CO 80151</div><div>tel: 612-888-4828</div><div>email: <a href="mailto:info@harborlight.org">info@harborlight.org</a></div>
  <a href="https://www.linkedin.com/company/harborlight?trk=1"></a><a href="http://facebook.com/harborlight"></a><a href="https://www.instagram.com/harborlight/"></a>
  <p>Suspect human trafficking? Call the hotline for victim services.</p><p>U.S.: 1-888-373-7888</p><p>Line: 720-555-0188</p></footer></body></html>`;
const CONTACT = '<title>Contact</title><p>Write to us. Harbor Light Alliance, EIN 45-2696572.</p><p>Phone: (612) 888-4828</p>';
const page = (at = 'https://harborlight.org') => vi.fn(async (url: string) => {
  const path = new URL(url).pathname;
  return path === '/' ? { outcome: 'ok', body: HOME, url: at + '/' } : path === '/contact/' ? { outcome: 'ok', body: CONTACT, url: at + path } : { outcome: 'not_found_in_source', body: '' };
});
const lead = (more: object = {}) => ({ id: 'SX-1/1', name: 'Harbor Light Alliance', status: 'Listed', updatedAt: '1', city: '', state: '', website: '', mission: '', ein: '', topics: [], registration: null, contacts: [], sites: [], evidence: [], research: [], ...more }) as unknown as LeadRow;

function panel(start: LeadRow, read: UpdateDeps['site']) {
  let row = start, n = 1;
  const turns: DiscussionTurn[] = [];
  const deps = { read: async () => structuredClone(row), record: vi.fn(async (args: object) => { row = { ...row, ...args, updatedAt: String(++n) } as LeadRow; return { savedLead: structuredClone(row) }; }),
    mark: vi.fn(), research: vi.fn(), ask: vi.fn(async () => ({ text: 'x' })), ...(read && { site: read }), claim: async () => async () => {}, model: null, now: Date.now,
    discussion: { read: async () => turns, keep: async (entries: DiscussionTurn['entries']) => { turns.push({ at: new Date().toISOString(), by: 'V', mine: true, entries: JSON.parse(JSON.stringify(entries)) }); } } } as unknown as UpdateDeps;
  return { send: (step: Partial<UpdateRequest>) => runUpdate({ lead: row.id, do: 'open', ...step }, deps), deps, turns, row: () => row };
}

it('takes a typed website, reads it and proposes everything on it for one yes', async () => {
  const p = panel(lead(), (l, url) => readSite(l, url, { page: page() }));
  const typed = await p.send({ do: 'answer', text: 'https://harborlight.org/' });
  expect(typed.look).toEqual({ purpose: 'Website', label: 'Reading harborlight.org', site: 'https://harborlight.org/' });
  expect(p.deps.record).not.toHaveBeenCalled();
  const read = await p.send({ do: 'read', site: typed.look!.site });
  expect(read.looked).toMatch(/^I read 2 pages on harborlight\.org\. Their address is PO Box 816, Englewood, CO 80151\. I left out 888-373-7888 and 720-555-0188, which the site gives as a hotline/);
  const [card] = read.cards;
  expect(card).toMatchObject({ id: 'ready', text: 'I read harborlight.org. Here is what I found. Say yes to save it all.' });
  expect(card!.items.map(i => [i.label, i.value])).toEqual([['Mission', 'We train drivers and dock workers to recognize trafficking and report it.'], ['Website', 'https://harborlight.org/'], ['Street address', 'PO Box 816'], ['City', 'Englewood'], ['State', 'CO'], ['ZIP code', '80151'],
    ['EIN', '45-2696572'], ['LinkedIn', 'https://www.linkedin.com/company/harborlight'], ['Facebook', 'https://www.facebook.com/harborlight'], ['Instagram', 'https://www.instagram.com/harborlight/'], ['Office', 'info@harborlight.org · 612-888-4828']]);
  const done = await p.send({ do: 'accept', items: card!.items.map(i => i.id) });
  expect(done.saved?.labels).toHaveLength(11);
  expect(p.deps.record).toHaveBeenCalledTimes(1);
  expect(p.row()).toMatchObject({ city: 'Englewood', state: 'CO', website: 'https://harborlight.org/', contact: { email: 'info@harborlight.org', phone: '612-888-4828' } });
  // It is read already, so a later visit neither reads nor offers it again.
  const back = await p.send({ log: true });
  expect(back.ahead.some(a => a.purpose === 'Website')).toBe(false);
  expect(back.cards.some(c => c.id === 'ready')).toBe(false);
});

it('leaves what the record holds in place unless the vetter ticks it, and takes city and state together', async () => {
  const p = panel(lead({ city: 'Tulsa', website: 'https://old-address.org/', mission: 'Words a vetter wrote.' }), (l, url) => readSite(l, url, { page: page() }));
  const { cards: [card] } = await p.send({ do: 'read', site: 'https://harborlight.org/' });
  const off = Object.fromEntries(card!.items.map(i => [i.field + (i.field === 'site' ? i.label : ''), !!i.off]));
  expect(off).toMatchObject({ website: false, city: true, state: true, ein: false, contact: false });
  expect(card!.items.find(i => i.field === 'city')!.was).toBe('Tulsa');
  expect(card!.items.some(i => i.field === 'mission')).toBe(false);
});

it('reads a saved website that was never read before anything else, and follows one that moved', async () => {
  const p = panel(lead({ website: 'https://old-address.org/' }), (l, url) => readSite(l, url, { page: page() }));
  expect((await p.send({})).ahead[0]).toEqual({ purpose: 'Website', label: 'Reading old-address.org', site: 'https://old-address.org/' });
  const read = await p.send({ do: 'read' });
  expect(read.looked).toContain('old-address.org now leads there.');
  expect(read.cards[0]!.items.find(i => i.field === 'website')).toMatchObject({ value: 'https://harborlight.org/', was: 'https://old-address.org/' });
  expect(read.ahead.some(a => a.purpose === 'Website')).toBe(false);
  expect((await panel(lead({ website: 'https://old-address.org/' }), undefined).send({})).ahead[0]!.purpose).not.toBe('Website');
});

it('says when a site cannot be opened, is a directory, or was tampered with, and takes nothing from it', async () => {
  const p = panel(lead(), async () => null);
  const closed = await p.send({ do: 'read', site: 'https://harborlight.org/' });
  expect(closed).toMatchObject({ looked: expect.stringContaining('I could not open harborlight.org'), confirm: { items: [{ value: 'https://harborlight.org/' }] } });
  expect(await p.send({ do: 'answer', text: 'https://www.guidestar.org/profile/1' })).toMatchObject({ note: expect.stringContaining('not their own website') });
  const hacked = { outcome: 'ok', url: 'https://harborlight.org/', body: HOME.replace('<footer>', '<div style="display:none"><a href="https://bad.example/">best casino poker</a></div><footer>') };
  expect(await readSite(lead(), 'https://harborlight.org/', { page: async () => hacked })).toMatchObject({ tampered: true, offers: [] });
});

it('adds the mission, topics and people the reader found on the site, and nothing it found elsewhere', async () => {
  const evidence = [{ id: 'e1', kind: 'page', title: 'Team', url: 'https://harborlight.org/team', observedAt: '2026-12-16T00:00:00Z', text: '' }, { id: 'e2', kind: 'page', title: 'News', url: 'https://news.example/x', observedAt: '2026-12-16T00:00:00Z', text: '' }];
  const dig = async () => ({ evidence, programs: [], fields: [], topics: [{ value: 'prevention', evidence: 'e1', quote: 'We work on prevention.' }, { value: 'sports', evidence: 'e2', quote: 'sports' }],
    people: [{ name: 'Mira Stone', role: 'Executive Director', current: 'current', evidence: 'e1', quote: 'Mira Stone, Executive Director' }, { name: 'Other Person', role: 'President', current: 'current', evidence: 'e2', quote: 'x' }],
    contacts: [{ name: 'Mira Stone', email: 'mira@harborlight.org', evidence: 'e1', quote: 'Mira Stone mira@harborlight.org' }, { name: '', phone: '888-373-7888', evidence: 'e1', quote: 'Call 888-373-7888' }] }) as never;
  const got = await readSite(lead(), 'https://harborlight.org/', { page: page(), dig });
  expect(got!.offers.filter(o => o.label === 'Topics' || o.label === 'Mira Stone').map(o => o.value)).toEqual(['prevention', 'Mira Stone · Executive Director · mira@harborlight.org']);
  expect(JSON.stringify(got!.offers)).not.toMatch(/Other Person|888-373/);
});

it('reads a hidden mail address, and leaves several offices undecided', () => {
  const hex = [0x2a, ...[...'info@harborlight.org'].map(c => c.charCodeAt(0) ^ 0x2a)].map(n => n.toString(16).padStart(2, '0')).join('');
  expect(pageText(shownMail(`<p>Email <a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${hex}">[email&#160;protected]</a></p>`)).text).toContain('info@harborlight.org');
  const two = { url: 'https://harborlight.org/', title: '', html: '', text: '12 Main Street, Denver, CO 80202\n40 Lake Ave, Tampa, FL 33601' };
  expect(siteFacts([two], 'Harbor Light Alliance').address).toBeUndefined();
});

it.each([['https://tatnonprofit.org/', 'https://tatnonprofit.org/'], ['their new website is tatnonprofit.org.', 'https://tatnonprofit.org/'], ['please scan https://tatnonprofit.org/about for contact info', 'https://tatnonprofit.org/about'],
  ['Maria Lopez example.org', undefined], ['maria@example.org', undefined], ['https://www.facebook.com/tat', undefined], ['who runs example.org?', undefined]])('hears a website in %s', (text, url) => expect(namedSite(text)).toBe(url));
