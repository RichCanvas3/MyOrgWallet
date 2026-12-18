// Everyone who leads an organization, read from invented pages. No network, browser or model.
import { expect, it, vi } from 'vitest';
import { peoplePages, readLeaders, seePhotos, usable, type OpenPage, type PhotoSeen } from '../../src/assistant/site-people.js';
import type { Block, PageRead } from '../../src/assistant/people-blocks.js';
import type { ReadingModel, ReadRequest } from '../../src/assistant/claude.js';
import { copyPortraits } from '../../src/assistant/update-picture.js';
import { readSite } from '../../src/assistant/update-site.js';
import type { LeadRow } from '../../src/assistant/update-agenda.js';
import type { DiscussionTurn } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';
import { runUpdate, type UpdateDeps } from '../../src/assistant/update-organization.js';
import { personKey } from '../../../sos-lookup-mcp/src/profile/person-record.js';

const SITE = 'https://harborlane.example.org/', shot = (tag: string) => ({ type: 'image/jpeg' as const, data: '/9j/' + tag.repeat(200).slice(0, 400) });
let marks = 0;
const block = (name: string, role = '', more: Partial<Block> = {}): Block => ({ name, lines: role ? [role] : [], section: 'Our Staff', email: '', phone: '', linkedin: '', photo: { mark: ++marks, url: SITE + name.replace(/\W/g, '') + '.jpg' }, ...more });
type Answer = { kind?: string; name?: string; role?: string };
function world(pages: Record<string, Partial<PageRead>>, people: (name: string) => Answer, looks: (tag: string) => Partial<PhotoSeen> & { kind?: string } = () => ({})) {
  const asked: ReadRequest[] = [], closed: string[] = [], shotOf = new Map<number, string>();
  const open: OpenPage = async url => {
    const page = pages[new URL(url).pathname];
    if (!page) return null;
    for (const b of page.blocks ?? []) if (b.photo) shotOf.set(b.photo.mark, b.name);
    return { read: async () => ({ blocks: [], links: [], title: 'Harbor Lane', ...page }), shoot: async mark => shot(shotOf.get(mark)!.replace(/\W/g, '')), close: async () => { closed.push(url); } };
  };
  const model: ReadingModel = { name: 'test', read: async r => {
    asked.push(r);
    const value = r.pictures ? { photos: r.pictures.map((p, i) => { const look = looks(p.data.slice(4, 40)); return { photo: i + 1, kind: look.kind ?? 'photo of people', people: look.people ?? 1, ages: look.ages ?? 'adults' }; }) }
      : { people: (r.input as { rows: { row: number; name: string; beside: string[] }[] }).rows.map(x => ({ row: x.row, kind: 'leads', name: x.name, role: x.beside[0] ?? '', ...people(x.name) })) };
    return { value, tokensIn: 1, tokensOut: 1 };
  } };
  return { open, model, asked, closed, run: () => readLeaders(SITE, open, model, Date.now() + 60_000) };
}

it('opens the pages that list people, and no other', () => {
  const at = (...paths: string[]) => paths.map(p => ({ url: p.startsWith('http') ? p : SITE + p.slice(1), text: '' }));
  expect(peoplePages([...at('/blog/spring-news', '/donate', '/about', '/our-team/', '/board-of-directors', '/staff.pdf', 'https://other.example/staff', '/our-team/mara-quill'), { url: SITE + 'x9', text: 'Meet the Team' }], SITE))
    .toEqual([SITE + 'our-team/', SITE + 'board-of-directors', SITE + 'x9', SITE + 'about']);
});

it('keeps all who lead, with role, address and page, and nobody who is served', async () => {
  const many = Array.from({ length: 34 }, (_, i) => block('Person ' + String.fromCharCode(65 + i % 26) + 'bell' + (i > 25 ? 'son' : ''), 'Case Manager'));
  const w = world({ '/': { links: [{ url: SITE + 'team', text: 'Team' }, { url: SITE + 'board', text: 'Board' }], blocks: [block('Mara Quill')] },
    '/team': { blocks: [block('Mara Quill', 'Executive Director', { email: 'mquill@harborlane.example.org', phone: 'tel:3035550142' }), block('Tess Arbor', 'Graduate of our program'), block('JON OAKES', 'Driver', { email: 'info@harborlane.example.org' }), ...many] },
    '/board': { blocks: [block('Ina Fell', 'Attorney', { section: 'Board of Directors' }), block('Omar Reed', 'Treasurer', { section: 'Board of Directors' }), block('Sol Vane', 'Retired teacher', { section: 'Advisory Board' })] } },
  name => name === 'Tess Arbor' ? { kind: 'served' } : name === 'Sol Vane' ? { role: 'Nobel laureate' } : {});
  const got = (await w.run())!, by = Object.fromEntries(got.people.map(p => [p.name, p]));
  expect(got.people).toHaveLength(4 + 34);
  expect(by['Mara Quill']).toMatchObject({ role: 'Executive Director', email: 'mquill@harborlane.example.org', phone: '303-555-0142', page: SITE + 'team', photo: { people: 1 } });
  // A shared address is not theirs. A name in capitals is written normally.
  expect(by['Jon Oakes']).toMatchObject({ email: '' });
  expect(by['Ina Fell']!.role).toBe('Board member, Attorney');
  expect(by['Omar Reed']!.role).toBe('Treasurer');
  // A role that is not on the page is not believed.
  expect(by['Sol Vane']).toBeUndefined();
  expect(w.closed).toHaveLength(3);
});

it('counts the people in each photo, keeps children out, and uses no group photo or stand-in', async () => {
  const same = { mark: 900, url: SITE + 'silhouette.jpg' }, names = ['One Alder', 'Two Birch', 'Six Cedar', 'Kid Dogwood', 'Family Elm', 'Unsure Fir', 'Logo Gum'];
  const w = world({ '/': { blocks: [...names.map(n => block(n, 'Coordinator')), ...['Ann Hazel', 'Bea Ivy', 'Cy Juniper'].map(n => block(n, 'Coordinator', { photo: same }))] } }, () => ({}),
    tag => /^One/.test(tag) ? {} : /^Two/.test(tag) ? { people: 2 } : /^Six/.test(tag) ? { people: 6 } : /^Kid/.test(tag) ? { ages: 'child' } : /^Fam/.test(tag) ? { people: 2, ages: 'child' } : /^Uns/.test(tag) ? { ages: 'unsure' } : { kind: 'drawing or logo', people: 0 });
  const got = (await w.run())!, by = Object.fromEntries(got.people.map(p => [p.name, p]));
  expect(got).toMatchObject({ young: 1, leftOut: ['Kid Dogwood'] });
  expect(by['Kid Dogwood']).toBeUndefined();
  expect([by['One Alder']!.photo?.people, by['Two Birch']!.photo?.people]).toEqual([1, 2]);
  expect(by['Six Cedar']).toMatchObject({ without: 'Their photo shows 6 people, so it was left out.' });
  for (const n of ['Family Elm', 'Unsure Fir']) expect(by[n]!.without).toContain('under 18');
  for (const n of ['Six Cedar', 'Family Elm', 'Unsure Fir', 'Logo Gum', 'Ann Hazel']) expect(by[n]!.photo).toBeUndefined();
  expect(by['Logo Gum']!.without).toBeUndefined();
  // Nothing but the count, the kind and the age group is asked.
  const ask = w.asked.find(a => a.pictures)!;
  expect(ask.system).not.toMatch(/race|gender|sex\b|ethnic|who is/i);
  expect(Object.keys((ask.schema as any).properties.photos.items.properties)).toEqual(['photo', 'kind', 'people', 'ages']);
});

it('uses no photo that could not be looked at', async () => {
  const down: ReadingModel = { name: 'x', read: async () => { throw new Error('down'); } };
  expect(await seePhotos([shot('a'), shot('b')], down)).toEqual([null, null]);
  for (const s of [null, { people: 0, photo: true, ages: 'adults' }, { people: 3, photo: true, ages: 'adults' }, { people: 1, photo: true, ages: 'unsure' }, { people: 1, photo: false, ages: 'adults' }] as (PhotoSeen | null)[]) expect(usable(s)).toBe(false);
});

it('offers them all with the photo, and copies a photo only for someone who has none', async () => {
  const lead = { id: 'SX-1', name: 'Harbor Lane', status: 'Listed', updatedAt: '1', contacts: [], sites: [], evidence: [], topics: [] } as unknown as LeadRow;
  const people = Array.from({ length: 90 }, (_, i) => ({ name: 'Person Number' + String.fromCharCode(97 + i % 26) + 'abcd'[Math.floor(i / 26)], role: i ? 'Case Manager' : 'Board member', email: '', phone: '', linkedin: '', page: SITE + 'team', title: 'Team', quote: 'x', ...(i < 2 && { photo: { url: SITE + i + '.jpg', people: i + 1 } }) }));
  const got = (await readSite(lead, SITE, { page: async url => url === SITE ? { outcome: 'ok', body: '<title>Harbor Lane</title><p>Harbor Lane helps families find work and a home.</p>', url } : { outcome: 'no', body: '' }, leaders: async () => ({ people, pages: 2, young: 0 }) }))!;
  const named = got.offers.filter(o => 'contact' in o.change);
  expect(named).toHaveLength(90);
  // The vault keeps one exchange of up to 120,000 characters, so a long staff list fits.
  expect(JSON.stringify(got.offers).length).toBeLessThan(90_000);
  expect(named[0]).toMatchObject({ photo: { people: 1, page: SITE + 'team' }, note: 'Photo found: one adult.', source: { url: SITE + 'team' }, change: { contact: { board: { source: 'Team' } } } });
  expect(named[1]!.note).toContain('two adults');
  const keep = vi.fn(async () => {});
  expect(await copyPortraits([{ about: 'pa', url: SITE + 'gone.jpg', people: 1, page: SITE }, { about: 'pb', url: SITE + '1.jpg', people: 2, page: SITE }], async url => url.includes('gone') ? null : shot('z'), keep)).toEqual(['pa']);
  expect(keep).toHaveBeenCalledWith('pb', { ...shot('z'), source: SITE, people: 2 });
});

it('reads the site, saves the people chosen, and then copies only their photos', async () => {
  let held = { id: 'SX-1', name: 'Harbor Lane', status: 'Listed', updatedAt: '2026-12-16T12:00:00.000Z', city: 'Pueblo', state: 'CO', topics: [], website: SITE, mission: '', ein: '', registration: null, source: '', notes: '', sites: [], evidence: [], contacts: [] } as unknown as LeadRow;
  const turns: DiscussionTurn[] = [], portraits = vi.fn(), person = (name: string, people?: number) => ({ name, role: 'Case Manager', email: '', phone: '', linkedin: '', page: SITE + 'team', title: 'Team', quote: 'x', ...(people && { photo: { url: SITE + people + '.jpg', people } }) });
  const deps = { read: async () => held, record: async (a: object) => ({ savedLead: held = { ...held, ...a } as LeadRow }), mark: async () => {}, research: async () => {}, ask: async () => ({ text: '' }), claim: async () => async () => {}, model: null, now: Date.now,
    discussion: { read: async () => turns, keep: async (entries: DiscussionTurn['entries']) => { turns.push({ at: new Date().toISOString(), by: 'v', mine: true, entries: JSON.parse(JSON.stringify(entries)) }); } }, match: async () => ({ at: '', matches: [], checked: [] }), portraits,
    site: (lead: LeadRow, url: string) => readSite(lead, url, { page: async u => u === SITE ? { outcome: 'ok', body: '<title>Harbor Lane</title><p>Harbor Lane helps families.</p>', url: u } : { outcome: 'no', body: '' },
      leaders: async () => ({ people: [person('Mara Quill', 1), person('Jon Oakes', 2), person('Tess Arbor')], pages: 1, young: 1, leftOut: ['Kid Dogwood'] }) }) } as unknown as UpdateDeps;
  const read = await runUpdate({ lead: 'SX-1', do: 'read', site: SITE } as never, deps);
  expect(JSON.stringify(read)).toContain('I left out one person whose photo looks like someone under 18.');
  expect(JSON.stringify([read, turns])).not.toContain('Dogwood');
  const offers = (turns.flatMap(t => t.entries).flatMap(e => e.offers ?? []) as { id: string; label: string }[]).filter(o => /Mara|Tess/.test(o.label)).map(o => o.id);
  expect(offers).toHaveLength(2);
  expect(await runUpdate({ lead: 'SX-1', do: 'accept', items: offers } as never, deps)).toHaveProperty('saved');
  expect(portraits).toHaveBeenCalledWith([{ about: personKey({ name: 'Mara Quill' } as never), url: SITE + '1.jpg', people: 1, page: SITE + 'team' }]);
  // It is kept with the reading, so someone saved later, or a copy that was cut short, is picked up on any later visit.
  portraits.mockClear();
  held = { ...held, contacts: [...held.contacts!, { name: 'Jon Oakes', email: '', phone: '' }] };
  expect(await runUpdate({ lead: 'SX-1', do: 'open' } as never, deps)).not.toHaveProperty('photos');
  expect(portraits.mock.calls[0]![0].map((p: { people: number }) => p.people)).toEqual([1, 2]);
  // Read again, the people already on the record still get theirs.
  portraits.mockClear();
  expect(await runUpdate({ lead: 'SX-1', do: 'read', site: SITE } as never, deps)).toMatchObject({ photos: true });
  expect(portraits.mock.calls[0]![0]).toHaveLength(2);
});
