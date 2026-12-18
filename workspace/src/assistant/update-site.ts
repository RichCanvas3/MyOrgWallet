// UPDATE ORGANIZATION, A WEBSITE READ. The organization's own site is the best word on how to reach it, so once a vetter
// names it the whole site is read and everything it states comes back as one proposal. Code reads the address, office
// phone, office email, social pages and EIN, which sites publish in plain form. The research reader (organization-brief.ts)
// adds the mission, topics and people, each with the words that say it. Nothing here is saved before the vetter says yes.
import type { Leaders } from './site-people.js';
import { boardRole } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import { onBoard } from './update-agenda.js';
import { workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { commonName, type Professional } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { isDirectorySite, organizationSiteUrl, sitePlatforms } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';
import { hasWork, type Work } from '../../../sos-lookup-mcp/src/profile/organization-work.js';
import { pageText, siteLinks, STATES, workOf } from './organization-brief.js';
import { officialHtml } from './website-evidence.js';
import type { Change, Cited, LeadRow, Offer, Site } from './update-agenda.js';
import type { Dig } from './update-drill.js';

export interface SiteReading {
  /** Where the site was read. A site that moved is read, and proposed, at its new address. */
  url: string; host: string; pages: Cited[]; offers: Offer[];
  address?: string;
  /** Numbers left out because the page presents them as hotlines. */ hotlines: string[];
  /** The site never uses the organization's name. */ unnamed?: boolean;
  /** What the site says it does, raises and runs, and where that fits. */ work?: Work;
  /** Hidden gambling links were found, so nothing is taken from the site. */ tampered?: boolean;
  /** People left out because their photo looks like someone under 18. */ young?: number;
}
export interface SiteTools { /** Everyone their staff, team and board pages list, read in a browser (site-people.ts). */ leaders?(site: string, known: string[], deadline: number): Promise<Leaders | null>; page(url: string): Promise<{ outcome: string; body: string; url?: string }>; dig?: Dig }

const CODES = new Set(Object.values(STATES));
const PHONE = /(?<![\d-])(?:\+?1[ .-]?)?\(?([2-9]\d{2})\)?[ .-]{0,2}([2-9]\d{2})[ .-]?(\d{4})(?!\d)/g;
const MAIL = /[a-z0-9._+'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;
const OFFICE = /^(?:info|contact|contactus|office|hello|admin|mail|team|general|help|support|inquiries|welcome)(?:[._-]|@)/i;
/** National lines that many of these organizations print beside their own number. */
const NATIONAL = new Set(['888-373-7888', '833-900-1010', '800-843-5678', '800-656-4673', '800-799-7233', '800-273-8255', '866-347-2423', '800-422-4453']);
const HOTLINE = /hot ?line|help ?line|crisis|emergency|\b911\b|\b988\b|victim|suspect|\btext\b|report (?:a|an|abuse|it|traffick|suspicious)|24\s?\/\s?7|24 hours/i;
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const squeeze = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const spoken = (s: string) => ' ' + s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const hash = (text: string) => { let h = 5381; for (const c of text) h = (Math.imul(h, 33) ^ c.codePointAt(0)!) >>> 0; return h.toString(36); };

/** Cloudflare hides published addresses from simple readers. A visitor sees the address, so it is written back. */
export function shownMail(html: string) {
  const decode = (hex: string) => { const n = hex.match(/../g)!.map(x => parseInt(x, 16)); return n.slice(1).map(c => String.fromCharCode(c ^ n[0]!)).join(''); };
  return html.replace(/<(a|span)\b[^>]*\bdata-cfemail=["']([0-9a-f]{12,160})["'][^>]*>[^]{0,200}?<\/\1>/gi, (_, _tag, hex: string) => ' ' + decode(hex) + ' ')
    .replace(/\/cdn-cgi\/l\/email-protection#([0-9a-f]{12,160})/gi, (_, hex: string) => 'mailto:' + decode(hex));
}

const STREET = '(?:P\\.?\\s?O\\.?\\s*Box\\s+\\d{1,6}|\\d{1,6}\\s+[A-Za-z0-9 .\'#-]{2,50}?\\b(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ln|Lane|Way|Pkwy|Parkway|Ct|Court|Pl|Place|Plaza|Cir|Circle|Hwy|Highway|Broadway|Ter|Terrace|Trail|Square|Sq|Loop)\\b\\.?(?:\\s+(?:N|S|E|W|NE|NW|SE|SW)\\b\\.?)?(?:[,\\s]+(?:Suite|Ste|Unit|Floor|Fl|Bldg|Room|Rm|#)\\.?\\s*#?[A-Za-z0-9-]{1,8})?)';
const ADDRESS = new RegExp('(' + STREET + ')[,\\s|]+([A-Z][A-Za-z.\'-]+(?: [A-Z][A-Za-z.\'-]+){0,3})\\s*,?\\s+([A-Z]{2}|' + Object.keys(STATES).map(s => s.replace(/\b\w/g, c => c.toUpperCase())).join('|') + ')\\.?,?\\s+(\\d{5})(?:-\\d{4})?\\b', 'g');
/** Words beside an address that mean it may be where people are kept safe. Its street is then never offered. */
const SHELTERED = /\b(?:shelters?|safe ?houses?|safe homes?|confidential|undisclosed|refuge|residential (?:home|program|care))\b/i;

/** What the pages of one site state in plain form. Each value keeps the page and the words it came from. */
export function siteFacts(pages: { url: string; title: string; text: string; html: string }[], name: string) {
  const site = host(pages[0]?.url ?? ''), found = { hotlines: new Set<string>() } as {
    address?: { text: string; street: string; zip: string; city: string; state: string; at: number }; phone?: { value: string; quote: string; at: number };
    email?: { value: string; quote: string; at: number }; ein?: { value: string; quote: string; at: number };
    mission?: { value: string; at: number }; sites: (Site & { at: number; certain: boolean })[]; hotlines: Set<string> };
  found.sites = [];
  const places = new Map<string, { text: string; street: string; zip: string; city: string; state: string; at: number; n: number }>();
  const phones: { value: string; quote: string; at: number; score: number }[] = [], mails: { value: string; quote: string; at: number; score: number }[] = [], eins = new Map<string, { value: string; quote: string; at: number }>();
  for (const [at, page] of pages.entries()) {
    const lines = page.text.split('\n');
    const joined = lines.join(' | ');
    for (const m of joined.matchAll(ADDRESS)) {
      const state = m[3]!.length === 2 ? m[3]! : STATES[m[3]!.toLowerCase()]!;
      if (!CODES.has(state)) continue;
      const street = m[1]!.replace(/\s*\|\s*/g, ' ').trim(), key = m[2] + state, held = places.get(key);
      const guarded = SHELTERED.test(name + ' ' + joined.slice(Math.max(0, m.index - 200), m.index + m[0].length + 120));
      if (held) { held.n++; if (guarded) Object.assign(held, { street: '', text: `${held.city}, ${held.state}` }); }
      else places.set(key, { text: guarded ? `${m[2]}, ${state}` : `${street}, ${m[2]}, ${state} ${m[4]}`, street: guarded ? '' : street, zip: m[4]!, city: m[2]!, state, at, n: 1 });
    }
    for (const [i, line] of lines.entries()) {
      const near = lines.slice(Math.max(0, i - 2), i + 3).join(' ');
      for (const m of line.matchAll(PHONE)) {
        const value = `${m[1]}-${m[2]}-${m[3]}`, label = line.slice(Math.max(0, m.index - 24), m.index);
        const labelled = /\b(?:tel|phone|ph|office|main|call us|call)\b[^\d]{0,6}$/i.test(label);
        // A number on its own labelled line is the office's. The lines above it decide only when it has no label.
        if (NATIONAL.has(value) || HOTLINE.test(line) || !labelled && HOTLINE.test(lines.slice(Math.max(0, i - 3), i).join(' '))) { found.hotlines.add(value); continue; }
        if (/\bfax\b[^\d]{0,6}$/i.test(label)) continue;
        const beside = new RegExp(ADDRESS.source).test(near.replace(/\n/g, ' ')) || near.toLowerCase().includes('@' + site);
        if (labelled || beside) phones.push({ value, quote: line.slice(0, 200), at, score: Number(labelled) * 2 + Number(beside) * 2 });
      }
      for (const [raw] of line.matchAll(MAIL)) {
        const value = raw.toLowerCase(), own = value.endsWith('@' + site);
        if (workEmail(value) && OFFICE.test(value)) mails.push({ value, quote: line.slice(0, 200), at, score: Number(own) * 4 + Number(/^(?:info|contact|office|hello)/.test(value)) * 2 });
      }
      const ein = /\b(?:EIN|Tax ID|Federal ID)\b[^\d]{0,24}(\d{2}-?\d{7})\b/i.exec(line)?.[1];
      if (ein) eins.set(ein.replace('-', ''), { value: ein.replace(/^(\d\d)-?/, '$1-'), quote: line.slice(0, 200), at });
      const mission = /\bmission(?: statement)?\s*(?::|is\b)\s*(.{25,600}?[.!])(?:\s|$)/i.exec(line)?.[1];
      if (mission && !found.mission) found.mission = { value: mission[0]!.toUpperCase() + mission.slice(1), at };
    }
  }
  const best = <T extends { value: string; score: number }>(all: T[]) => {
    const total = new Map<string, number>();
    for (const x of all) total.set(x.value, (total.get(x.value) ?? 0) + x.score + 1);
    return all.sort((a, b) => total.get(b.value)! - total.get(a.value)!)[0];
  };
  for (const x of found.hotlines) for (let i = phones.length; i--;) if (phones[i]!.value === x) phones.splice(i, 1);
  found.phone = best(phones); found.email = best(mails);
  if (eins.size === 1) found.ein = [...eins.values()][0];
  // Several offices in several places leave no single answer, unless one is plainly the site's own, printed on page after page.
  const ranked = [...places.values()].sort((a, b) => b.n - a.n);
  if (ranked[0] && (ranked.length === 1 || ranked[0].n > ranked[1]!.n)) found.address = ranked[0];

  const stem = squeeze(site.split('.')[0]!), joined = squeeze(commonName(name)), initials = squeeze(commonName(name).split(/\s+/).filter(w => !/^(?:the|of|and|for)$/i.test(w)).map(w => w[0]).join(''));
  for (const platform of sitePlatforms) {
    if (platform === 'Website' || platform === 'Other') continue;
    const links = new Map<string, { url: string; at: number; alike: boolean }>();
    for (const [at, page] of pages.entries()) for (const m of page.html.matchAll(/<a\b[^>]{0,900}?\bhref=["']([^"']{8,400})["']/gi)) {
      const raw = m[1]!.trim().replace(/^(?:https?:)?\/\//i, 'https://').split(/[?#]/)[0]!.replace(/^https:\/\/(?:[a-z]{2}-[a-z]{2}|m|web)\.(?=(?:facebook|linkedin)\.com)/i, 'https://www.')
        .replace(/^(https:\/\/(?:www\.)?linkedin\.com\/company\/[a-z0-9-]+)\/.*$/i, '$1/');
      const url = organizationSiteUrl(platform, raw);
      if (!url) continue;
      const slug = squeeze(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? ''), key = url.toLowerCase().replace(/\/$/, '');
      if (!links.has(key)) links.set(key, { url, at, alike: slug.length > 2 && [stem, joined, initials].some(n => n.length > 2 && (slug.includes(n) || n.includes(slug))) });
    }
    const alike = [...links.values()].filter(l => l.alike), pick = alike[0] ?? (links.size === 1 ? [...links.values()][0] : undefined);
    if (pick) found.sites.push({ platform, url: pick.url, at: pick.at, certain: pick.alike });
  }
  return found;
}

/** Reads a site and returns all it states about the organization as offers, or null when it could not be opened. */
export async function readSite(lead: LeadRow, given: string, tools: SiteTools, now = Date.now()): Promise<SiteReading | null> {
  const start = new URL(given), seen = new Set<string>(), read: { url: string; title: string; text: string; html: string }[] = [];
  let tampered = false as boolean;
  const open = async (url: string) => {
    const key = host(url) + new URL(url).pathname.replace(/\/$/, '');
    if (seen.has(key)) return null;
    seen.add(key);
    const got = await tools.page(url).catch(() => null);
    if (!got || got.outcome !== 'ok' || !got.body) return null;
    const at = /^https:/.test(got.url ?? '') ? got.url! : url, checked: Professional = { people: [], channels: [], findings: [], questions: [], sources: [] };
    const html = officialHtml(shownMail(got.body), { id: 'site', label: host(at), url: at, outcome: 'ok', observedAt: new Date(now).toISOString() }, checked);
    if (checked.findings.length) tampered = true;
    // The footer holds most of what is wanted, so the page is read to its end.
    return { url: at, html, ...pageText(shownMail(got.body), 120_000) };
  };
  const www = (url: string) => /^https:\/\/www\./.test(url) ? url.replace('://www.', '://') : url.replace('://', '://www.');
  // Some addresses hold only a frame around the real site.
  let home = await open(start.origin + '/') ?? await open(www(start.origin + '/'));
  if (home && home.text.length < 40) home = await open(www(start.origin + '/')) ?? home;
  if (!home || isDirectorySite(home.url)) return null;
  read.push(home);
  const origin = new URL(home.url).origin, at = host(home.url);
  const usual = siteLinks(home.html, home.url).filter(l => /contact|about|who-we-are|team|staff|leader|board|mission|connect/i.test(new URL(l.url).pathname)).slice(0, 5).map(l => l.url);
  const named = start.pathname !== '/' && host(given) === at ? [given] : [];
  const brief = tools.dig?.({ name: lead.name, city: lead.city ?? '', state: lead.state ?? '', purpose: 'Everything', missing: ['mission', 'topics', 'people', 'contact'],
    website: origin + '/', known: [], hits: [] }, now + 45_000).catch(() => null);
  const roll = tools.leaders?.(home.url, usual, now + 75_000).catch(e => { console.warn('[people] not read:', String(e).slice(0, 120)); return null; });
  read.push(...(await Promise.all([...new Set([...named, ...usual])].map(open))).filter((p): p is NonNullable<typeof p> => !!p && host(p.url) === at));
  const facts = siteFacts(read, lead.name), seenAt = new Date(now).toISOString(), offers: Offer[] = [];
  const cite = (i: number): Cited => ({ label: read[i]!.title.slice(0, 160) || at, url: read[i]!.url.slice(0, 800), observedAt: seenAt });
  const add = (change: Change, label: string, value: string, source: Cited, quote?: string, certain = true, note?: string) => {
    offers.push({ id: 'site-' + hash(JSON.stringify(change) + at), change, label, value, source, sure: certain, own: true, basis: 'On their own website', ...(quote && spoken(quote) !== spoken(value) ? { quote } : {}), ...(note ? { note } : {}) });
  };
  add({ field: 'website', value: origin + '/' }, 'Website', origin + '/', cite(0));
  const told = await brief, theirs = (id: string) => { const e = told!.evidence.find(x => x.id === id); return e && e.kind === 'page' && host(e.url) === at ? e : undefined; };
  const from = (id: string): Cited => { const e = theirs(id)!; return { label: e.title.slice(0, 160), url: e.url.slice(0, 800), observedAt: e.observedAt }; };
  const mission = told?.fields.find(f => f.field === 'mission' && theirs(f.evidence));
  if (mission) add({ field: 'mission', value: mission.value }, 'Mission', mission.value, from(mission.evidence));
  else if (facts.mission) add({ field: 'mission', value: facts.mission.value }, 'Mission', facts.mission.value, cite(facts.mission.at));
  const { address } = facts;
  if (address) {
    if (address.street) {
      add({ field: 'street', value: address.street }, 'Street address', address.street, cite(address.at), address.text);
      add({ field: 'postalCode', value: address.zip }, 'ZIP code', address.zip, cite(address.at), address.text);
    }
    add({ field: 'city', value: address.city }, 'City', address.city, cite(address.at), address.text);
    add({ field: 'state', value: address.state }, 'State', address.state, cite(address.at), address.text);
  } else for (const key of ['city', 'state'] as const) {
    const f = told?.fields.find(x => x.field === key && theirs(x.evidence));
    if (f && told!.fields.some(x => x.field === (key === 'city' ? 'state' : 'city') && theirs(x.evidence))) add({ field: key, value: f.value }, key === 'city' ? 'City' : 'State', f.value, from(f.evidence), f.quote);
  }
  const topics = (told?.topics ?? []).filter(t => theirs(t.evidence)).slice(0, 8);
  if (topics.length) { const value = [...new Set(topics.map(t => t.value))].join(', '); add({ field: 'topics', value }, 'Topics', value, from(topics[0]!.evidence), topics[0]!.quote); }
  if (facts.ein) add({ field: 'ein', value: facts.ein.value }, 'EIN', facts.ein.value, cite(facts.ein.at), facts.ein.quote);

  const contacts = (told?.contacts ?? []).filter(c => theirs(c.evidence) && !(c.phone && (facts.hotlines.has(c.phone) || NATIONAL.has(c.phone) || HOTLINE.test(c.quote))));
  const desk = contacts.filter(c => !c.name), email = facts.email?.value ?? desk.find(c => c.email)?.email ?? '', phone = facts.phone?.value ?? desk.find(c => c.phone)?.phone ?? '';
  if (email || phone) {
    const source = facts.email ?? facts.phone, quoted = desk.find(c => c.email === email || c.phone === phone);
    add({ contact: { name: '', email, phone, role: 'Organization office' } }, 'Office', [email, phone].filter(Boolean).join(' · '), source ? cite(source.at) : from(quoted!.evidence));
  }
  const ends = (s: string) => { const w = spoken(s).trim().split(' '); return w[0] + ' ' + w.at(-1); };
  const people = (told?.people ?? []).filter(p => theirs(p.evidence)).map(p => {
    const reach = (told?.contacts ?? []).filter(c => c.name && ends(c.name) === ends(p.name) && (theirs(c.evidence) && contacts.includes(c) || c.linkedin));
    const of = (k: 'email' | 'phone' | 'linkedin') => reach.find(c => c[k])?.[k] ?? '';
    return { ...p, email: of('email'), phone: of('phone'), linkedin: of('linkedin') };
  });
  // The browser's list says who stands beside which role and photo. The reader's adds whoever is named only in running text.
  const leaders = await roll;
  // Someone left out for their photo is not offered from the text either.
  for (const n of leaders?.leftOut ?? []) for (let i = people.length; i--;) if (ends(people[i]!.name) === ends(n)) people.splice(i, 1);
  for (const l of leaders?.people ?? []) {
    const also = people.findIndex(p => ends(p.name) === ends(l.name)), held = also >= 0 ? people.splice(also, 1)[0]! : null, role = l.role || held?.role || '';
    add({ contact: { name: l.name, role, email: l.email || held?.email || '', phone: l.phone || held?.phone || '', ...(l.linkedin || held?.linkedin ? { linkedin: l.linkedin || held!.linkedin } : {}), ...onBoard(role, { label: l.title, url: l.page, observedAt: seenAt }) } }, l.name,
      [l.name, role, l.email || held?.email, l.phone || held?.phone, l.linkedin || held?.linkedin].filter(Boolean).join(' · '), { label: l.title.slice(0, 160), url: l.page.slice(0, 800), observedAt: seenAt }, l.quote, true,
      l.photo ? `Photo found: ${l.photo.people === 1 ? 'one adult' : 'two adults, so check which one is them'}.` : l.without);
    if (l.photo) offers.at(-1)!.photo = { ...l.photo, page: l.page };
  }
  const weight = (p: (typeof people)[number]) => (p.email || p.phone || p.linkedin ? 4 : 0) + (/executive director|chief executive|\bceo\b|president|founder/i.test(p.role) ? 3 : 0);
  const led = people.filter(weight).sort((a, b) => weight(b) - weight(a)).slice(0, 4);
  for (const p of [...led, ...people.filter(p => boardRole(p.role) && !led.includes(p))])
    add({ contact: { name: p.name, role: p.role, email: p.email, phone: p.phone, ...(p.linkedin ? { linkedin: p.linkedin } : {}), ...onBoard(p.role, from(p.evidence)) } }, p.name, [p.name, p.role, p.email, p.phone, p.linkedin].filter(Boolean).join(' · '), from(p.evidence), p.quote);
  for (const s of facts.sites) add({ site: { platform: s.platform, url: s.url } }, s.platform, s.url, cite(s.at), undefined, s.certain, s.certain ? undefined : 'Their site links to it, under a name that differs from theirs.');
  const pages = [...new Map([...read.map((_, i) => cite(i)), ...(told?.evidence ?? []).filter(e => theirs(e.id)).map(e => from(e.id))].map(p => [p.url.replace(/\/$/, ''), p])).values()];
  const says = spoken(read.map(p => p.title + ' ' + p.text + ' ' + p.html.replace(/<[^>]*>/g, ' ')).join(' ')), common = spoken(commonName(lead.name));
  const work = told && !tampered ? workOf(told, e => !!theirs(e.id)) : undefined;
  return { url: origin + '/', host: at, pages, ...(hasWork(work) ? { work } : {}), offers: tampered ? [] : offers, hotlines: [...facts.hotlines], ...(address && { address: address.text }), ...(tampered ? { tampered } : {}), ...(leaders?.young && { young: leaders.young }),
    ...(!says.includes(common) && !squeeze(read.map(p => p.html).join(' ')).includes(squeeze(commonName(lead.name))) && { unnamed: true }) };
}

const FILLER = /\b(?:their|the|its|it'?s|it|is|this|that|here|here'?s|a|new|right|correct|official|actual|main|website|web ?site|site|web|page|home ?page|url|link|address|at|on|use|try|read|scan|look|check|see|open|visit|search|go|please|you|can|should|to|into|through|over|for|from|and|get|find|everything|details?|info|information|contacts?|now|yes|no|not)\b/gi;
/** A message that is a website, or asks for one to be read: "their site is tatnonprofit.org", "scan https://…". */
export function namedSite(text: string): string | undefined {
  const t = text.trim();
  if (t.length > 300 || /[^\s@]@[^\s@]/.test(t)) return;
  const links = t.match(/(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:\/[^\s,;)]*)?/gi) ?? [];
  if (links.length !== 1 || /[\p{L}\p{N}]/u.test(t.replace(links[0]!, ' ').replace(FILLER, ' '))) return;
  const url = 'https://' + links[0]!.replace(/^https?:\/\//i, '').split(/[?#]/)[0]!.replace(/[.,]+$/, '');
  return organizationSiteUrl('Website', /^https:\/\/[^/]+$/.test(url) ? url + '/' : url) ?? undefined;
}
