// UPDATE ORGANIZATION, WEBSITES OPENED BEFORE THEY ARE SUGGESTED. A filing can give an address that closed years ago, or one that only
// forwards to the site already on the record. Each address is opened once, through the search server, and what happened is kept in the
// discussion. Code compares them and recommends one. Nothing on the record changes before the vetter says so.
import { commonName } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { isDirectorySite, organizationSiteUrl } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';
import type { SiteCheck } from '../../../sos-lookup-mcp/src/profile/lead-discussion.js';
import { pageText } from './organization-brief.js';
import type { LeadRow, Offer } from './update-agenda.js';

export type Sites = Record<string, SiteCheck>;
export type Visit = (url: string) => Promise<{ outcome: string; body: string; url?: string }>;
const DAY = 86_400_000, MOST = 6;
export const siteHost = (url?: string | null) => { try { return !url ? '' : new URL(/^https?:/i.test(url ?? '') ? url! : 'https://' + url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const squeeze = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const SALE = /\b(?:this |the )?domain(?: name)?(?: [a-z0-9.-]+)? (?:is|may be) (?:for sale|parked|available for purchase)|\bbuy this domain\b|\bhugedomains\b|\bsedoparking\b|\bparked free\b/i;
const website = (o: Offer) => 'field' in o.change && o.change.field === 'website';

/** Opens one address, at its bare and its www name, and says where it ends up. */
async function load(url: string, name: string, visit: Visit, now: number): Promise<{ check: SiteCheck; body: string; url?: string }> {
  const host = siteHost(url), at = new Date(now).toISOString(), given = new URL(/^https?:/i.test(url) ? url.replace(/^http:/i, 'https:') : 'https://' + url);
  const other = new URL(given); other.hostname = given.hostname.startsWith('www.') ? given.hostname.slice(4) : 'www.' + given.hostname;
  const ask = (u: URL | string) => visit(String(u)).catch(() => ({ outcome: 'source_unavailable', body: '', url: undefined }));
  let got = await ask(given);
  if (got.outcome !== 'ok') { const again = await ask(other); if (again.outcome === 'ok' || got.outcome === 'source_unavailable') got = again; }
  // Some sites move a visitor with a line in the page, not with a redirect.
  const moved = got.outcome === 'ok' && got.body.length < 20_000 && /<meta\b[^>]{0,80}http-equiv=["']?refresh["']?[^>]{0,40}content=["']?\s*\d{1,2}\s*;\s*url=['"]?([^"'>\s]{4,300})/i.exec(got.body)?.[1];
  const framed = got.outcome === 'ok' && got.body.length < 4_000 && /<frame\b[^>]{0,200}\bsrc=["'](https?:\/\/[^"'\s>]{4,300})["']/i.exec(got.body)?.[1];
  if (framed && siteHost(framed) === host) { const inside = await ask(framed.replace(/^http:/, 'https:')); if (inside.outcome === 'ok') got = inside; }
  const next = moved ? URL.parse(moved, got.url ?? String(given))?.href.replace(/^http:/, 'https:') : undefined;
  if (next && siteHost(next) !== siteHost(got.url ?? String(given))) { const after = await ask(next); got = { ...after, url: after.url ?? next }; }
  const end = siteHost(got.url) || host, to = end !== host ? { to: end, url: new URL(got.url!).origin + '/' } : {};
  if (got.outcome === 'ok') {
    const said = pageText(got.body, 3000);
    if (SALE.test(said.title + ' ' + said.text)) return { check: { host, at, state: 'closed', why: 'it is a page that sells the address' }, body: '' };
    return { check: { host, at, state: 'live', ...to, ...(squeeze(got.body).includes(squeeze(commonName(name))) && { named: true }) }, body: got.body, ...(got.url && { url: got.url }) };
  }
  if (got.outcome === 'source_unavailable' || got.outcome === 'not_found_in_source') return { check: { host, at, state: 'closed', ...to, why: got.outcome === 'not_found_in_source' ? 'it has no page there' : 'it did not open' }, body: '' };
  return { check: { host, at, state: 'unread', ...to }, body: '' };
}
const open = async (url: string, name: string, visit: Visit, now: number) => (await load(url, name, visit, now)).check;
export const openSites = (urls: string[], name: string, visit: Visit, now: number): Promise<SiteCheck[]> => Promise.all(urls.map(u => open(u, name, visit, now)));

/** The home page with its words, for the checks a funder would make. Undefined when there is no site of their own to open. */
export const homeOf = (website?: string | null) => { const host = siteHost(website); return host.includes('.') && !isDirectorySite('https://' + host) ? host : undefined; };
export async function openHome(website: string, name: string, visit: Visit, now: number) {
  const { check, body, url } = await load(website, name, visit, now), at = URL.parse(url ?? ''), { title, text } = pageText(body, 14_000);
  return { ...check, url: (at ? 'https://' + at.host + at.pathname : 'https://' + check.host + '/').slice(0, 500), title, text };
}

/** The addresses that would be suggested or compared and have not been opened lately. */
export function unopened(lead: LeadRow, offers: Offer[], filed: string[], sites: Sites, now: number): string[] {
  const due = (url: string) => { const c = sites[siteHost(url)]; return !c || now - Date.parse(c.at) > (c.state === 'live' ? 30 : c.state === 'unread' ? 7 : 1) * DAY; };
  const all = [lead.website ?? '', ...filed, ...offers.filter(o => website(o) && !o.own).map(o => (o.change as { value: string }).value)];
  return all.filter((u, i) => siteHost(u).includes('.') && !isDirectorySite(/^https?:/i.test(u) ? u : 'https://' + u) && due(u) && all.findIndex(x => siteHost(x) === siteHost(u)) === i).slice(0, MOST);
}
/** What was found when they were opened, in a sentence each. */
export const opened = (checks: SiteCheck[]) => checks.map(c => c.state === 'closed' ? `I tried ${c.host}, and ${c.why}.` : c.to ? `${c.host} forwards to ${c.to}.` : c.state === 'unread' ? `${c.host} answers, but does not let me read it.` : `${c.host} opens.`).join(' ');

const end = (host: string, sites: Sites) => sites[host]?.to ?? host;
/** Both addresses lead to one site. */
export const oneSite = (a: string, b: string, sites: Sites) => !!a && !!b && end(a, sites) === end(b, sites);

export interface Advice { agrees: 'yes' | 'no' | 'unknown'; note: string; /** The address to offer, and how the offer reads. */ offer?: { url: string; label: string } }
/** Compares the website on the record with one a source gives, and recommends which to keep. `year` is how old the source is. */
export function advise(lead: LeadRow, theirs: string, sites: Sites, year?: string): Advice {
  const ours = siteHost(lead.website), a = sites[ours], b = sites[theirs], last = end(theirs, sites), url = organizationSiteUrl('Website', b?.url ?? 'https://' + theirs + '/');
  const usable = url && !isDirectorySite(url) ? url : undefined, offer = (label: string) => usable ? { offer: { url: usable, label } } : {};
  const gone = b?.state === 'closed', leads = b?.to ? `${theirs} forwards to ${b.to}. ` : '';
  if (!b) return { agrees: ours === theirs ? 'yes' : 'unknown', note: ours === theirs ? '' : `I have not opened ${theirs} yet.` };
  if (!ours) return gone ? { agrees: 'unknown', note: `I tried ${theirs}, and ${b.why}. I do not suggest it.` }
    : !usable ? { agrees: 'unknown', note: leads + 'That is not a website of their own, so I do not suggest it.' }
    : { agrees: 'unknown', note: leads + (b.state === 'unread' ? `${last} answers, but does not let me read it. Open it to check.` : b.named ? `${last} opens and names them.` : `${last} opens. Its first page does not name them, so check it.`), ...offer('Use ' + last) };
  if (oneSite(ours, theirs, sites)) return a?.to && a.state !== 'closed' && usable ? { agrees: 'yes', note: `${ours} forwards to ${last}. Recommended: change to ${last}.`, ...offer('Change to ' + last) }
    : { agrees: 'yes', note: ours === theirs ? (a?.state === 'closed' ? `I tried ${ours}, and ${a.why}. Check it with them.` : '') : `${leads}They are one site. Recommended: keep ${ours}.` };
  if (gone) return { agrees: 'unknown', note: `I tried ${theirs}, and ${b.why}. ` + (a?.state === 'closed' ? `${ours} did not open either. Ask them for their address.` : `Recommended: keep ${ours}.`) };
  if (!usable) return { agrees: 'unknown', note: leads + `That is not a website of their own. Recommended: keep ${ours}.` };
  if (a?.state === 'closed') return { agrees: 'no', note: `${leads}I tried ${ours}, and ${a.why}. ${last} ${b.state === 'live' ? 'opens' : 'answers'}. Recommended: change to ${last}.`, ...offer('Change to ' + last) };
  const better = b.named && a?.state === 'live' && !a.named;
  return { agrees: 'no', note: leads + (better ? `Both open, and only ${last} names them. Recommended: change to ${last}.`
    : `Both are separate, working sites. Recommended: keep ${ours}${a?.named && !b.named ? ', which names them' : year ? `, since ${theirs} comes from their ${year} return` : ''}.`), ...offer('Change to ' + last) };
}

/** Every suggested website as it was found when opened. One that is closed, not yet opened, or the same as the record's is left out. */
export function vetted(lead: LeadRow, offers: Offer[], sites?: Sites): Offer[] {
  if (!sites) return offers;
  const ours = siteHost(lead.website), seen = new Set(offers.filter(o => website(o) && o.own).map(o => siteHost((o.change as { value: string }).value)));
  const out = offers.flatMap((o): Offer[] => {
    if (!website(o) || o.own || o.choice) return [o];
    const value = (o.change as { value: string }).value, host = siteHost(value), c = sites[host], last = end(host, sites), url = c?.to ? organizationSiteUrl('Website', c.url) : value;
    if (!c || c.state === 'closed' || !url || isDirectorySite(url) || seen.has(last)) return [];
    if (ours && oneSite(ours, host, sites) && ours === last) return [];
    seen.add(last);
    const best = (!ours || sites[ours]?.state === 'closed' || oneSite(ours, host, sites)) && c.state === 'live' && (c.named || oneSite(ours, host, sites));
    return [{ ...o, change: { field: 'website', value: url }, value: url, note: [best && 'Recommended.', c.to && `${host} forwards here.`, c.state === 'unread' ? 'It answers, but does not let me read it. Open it to check.' : c.named ? 'It opens and names them.' : 'It opens. Its first page does not name them.',
      ours && sites[ours]?.state === 'closed' && `I tried ${ours}, and ${sites[ours]!.why}.`].filter(Boolean).join(' ') }];
  });
  const rank = (o: Offer) => website(o) && o.note?.startsWith('Recommended.') ? 0 : 1;
  return out.map((o, i) => ({ o, i })).sort((x, y) => website(x.o) && website(y.o) ? rank(x.o) - rank(y.o) || x.i - y.i : x.i - y.i).map(x => x.o);
}
