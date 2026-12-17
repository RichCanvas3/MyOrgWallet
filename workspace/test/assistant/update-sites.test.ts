// Websites are opened before any of them is suggested: what is closed, what forwards, and which one is recommended.
import { describe, expect, it } from 'vitest';
import { opens, visit } from './match-registers';
import type { LeadRow, Offer } from '../../src/assistant/update-agenda.js';
import { advise, openSites, siteHost, unopened, vetted, type Sites } from '../../src/assistant/update-sites.js';

const now = Date.parse('2026-12-16T12:00:00Z');
const lead = (website = ''): LeadRow => ({ id: 'SX-1/1', name: 'Lantern Route Alliance', updatedAt: '', status: 'Listed', city: '', state: '', topics: [], website, mission: '', ein: '', registration: null, source: '', notes: '', contacts: [], sites: [], evidence: [], research: [] });
const look = async (...hosts: string[]): Promise<Sites> => Object.fromEntries((await openSites(hosts.map(h => 'https://' + h + '/'), 'Lantern Route Alliance', visit, now)).map(c => [c.host, c]));
const offer = (host: string): Offer => ({ id: host, change: { field: 'website', value: 'https://' + host + '/' }, label: 'Website', value: 'https://' + host + '/', source: { label: 'Return', url: 'https://registers.example.org/a' }, sure: true, basis: 'Public record' });

describe('opening', () => {
  it('says where an address leads, by a redirect or by a line in the page', async () => {
    expect(await look('lanternroute.example.org', 'line.example.org', 'lantern.example.org')).toMatchObject({ 'lanternroute.example.org': { state: 'live', to: 'lantern.example.org', named: true }, 'line.example.org': { to: 'lantern.example.org' }, 'lantern.example.org': { state: 'live', named: true } });
    expect((await look('lantern.example.org'))['lantern.example.org']!.to).toBeUndefined();
  });
  it('tells a closed address and one for sale from one that only refuses programs', async () => {
    expect(await look('dead.example.org', 'sale.example.org', 'guarded.example.org')).toMatchObject({ 'dead.example.org': { state: 'closed' }, 'sale.example.org': { state: 'closed', why: expect.stringMatching(/sells/) }, 'guarded.example.org': { state: 'unread' } });
    expect(opens).toContain('https://www.dead.example.org/');
  });
  it('opens each address once, and a closed one again the next day', async () => {
    const sites = await look('lantern.example.org', 'dead.example.org'), row = lead('https://lantern.example.org/');
    expect(unopened(row, [offer('dead.example.org')], ['lantern.example.org'], sites, now + 1000)).toEqual([]);
    expect(unopened(row, [offer('dead.example.org')], [], sites, now + 2 * 86_400_000).map(siteHost)).toEqual(['dead.example.org']);
  });
});

describe('recommending', () => {
  const ask = async (ours: string, theirs: string) => advise(lead(ours && 'https://' + ours + '/'), theirs, await look(...[ours, theirs].filter(Boolean)), '2022');
  it('offers no change when the other address only forwards to ours', async () => {
    const a = await ask('lantern.example.org', 'lanternroute.example.org');
    expect(a).toEqual({ agrees: 'yes', note: 'lanternroute.example.org forwards to lantern.example.org. They are one site. Recommended: keep lantern.example.org.' });
  });
  it.each([
    ['lanternroute.example.org', 'lantern.example.org', /Recommended: change to lantern/, 'https://lantern.example.org/'],
    ['dead.example.org', 'lantern.example.org', /I tried dead.*Recommended: change to lantern/, 'https://lantern.example.org/'],
    ['other.example.org', 'lantern.example.org', /only lantern.example.org names them. Recommended: change/, 'https://lantern.example.org/'],
    ['lantern.example.org', 'other.example.org', /separate, working sites. Recommended: keep lantern/, 'https://other.example.org/'],
    ['lantern.example.org', 'dead.example.org', /did not open. Recommended: keep/, undefined],
    ['lantern.example.org', 'sale.example.org', /sells the address. Recommended: keep/, undefined],
    ['', 'dead.example.org', /I do not suggest it/, undefined],
    ['', 'social.example.org', /not a website of their own/, undefined],
    ['', 'guarded.example.org', /Open it to check/, 'https://guarded.example.org/'],
  ] as const)('ours %s, theirs %s', async (ours, theirs, note, url) => { const a = await ask(ours, theirs); expect(a.note).toMatch(note); expect(a.offer?.url).toBe(url); });
  it('holds a suggested website back until it was opened, and then offers where it leads', async () => {
    const all = [offer('other.example.org'), offer('dead.example.org'), offer('lanternroute.example.org'), offer('lantern.example.org')];
    expect(vetted(lead(), all, {})).toEqual([]);
    const kept = vetted(lead(), all, await look('other.example.org', 'dead.example.org', 'lanternroute.example.org', 'lantern.example.org'));
    expect(kept.map(o => o.value)).toEqual(['https://lantern.example.org/', 'https://other.example.org/']);
    expect(kept[0]!.note).toMatch(/^Recommended\. lanternroute.example.org forwards here/);
  });
});
