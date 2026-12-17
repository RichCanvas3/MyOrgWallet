import type { Channel, Outcome, Professional, Registries, Seed, Source } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { linkedinProfile, workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { casaStaff, domain, filedSite, officialPages } from '../../../sos-lookup-mcp/src/profile/research-sites.js';
import { publishedSites } from './organization-sites.js';
import { organizationSearch, searchBound } from './organization-search.js';
import { boardListing, compareRoles, indexedRole, officialHtml, observedBoard } from './website-evidence.js';
import type { Env } from './env.js';
import { readPage } from './tools.js';

const staffPage = 'https://housingcolorado.org/about-us/staff-board/';
const related = 'Housing Colorado';
const empty = (): Professional => ({ people: [], channels: [], sources: [], findings: [], questions: [] });
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const campaign = (name: string) => key(name).replace(/ (inc|incorporated)$/, '') === 'colorado low income housing campaign';
const available = (source: Source) => source.outcome === 'ok' || source.outcome === 'partial';

// Only the fixed official pages are read, each by a `search` tool call to the People & Organization Search MCP.
// Never follow submitted URLs, hits or redirects. Nothing here requests a website directly.
const load = (env: Env, f: typeof fetch, url: string, limit: number) => readPage(env, url, limit, { f });

type Roster = { name: string; role: string; board?: string };
// Minimal manual extract from staffPage, observed 2026-12-12. No biographies or private contacts.
const snapshot = {
  date: '2026-12-12', director: 'brian@housingcolorado.org', office: 'info@housingcolorado.org',
  roster: [{ name: 'Brian Rossbert', role: 'Executive Director' }] as Roster[],
};

// The staff tiles have duplicate modal headings. Each board tile also lists the person's day job.
// Read only the first role in that tile. A second employer's title must never become a board role.
function parseHousingColorado(html: string) {
  const visible = html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi, '');
  const headings = [...visible.matchAll(/<h([23])\b[^>]*>([^<]{1,120})<\/h\1>/gi)];
  const roster = new Map<string, Roster>();
  let section = '', director = '';
  for (let i = 0; i < headings.length && roster.size < 32; i++) {
    const h = headings[i]!;
    const name = h[2]!.replace(/&#822[01];/g, '"').trim();
    if (h[1] === '2') {
      section = name === 'Housing Colorado Staff' ? 'staff' : /^(20\d\d) Board of Directors$/.exec(name)?.[1] ?? '';
      continue;
    }
    if (!section || !/^[\p{L}][\p{L}.' "’-]{2,72}$/u.test(name) || !name.includes(' ') ||
        /\b(?:ignore|system prompt|disregard|instructions?|override|tool call)\b/i.test(name)) continue;
    const detail = visible.slice(h.index! + h[0].length, headings[i + 1]?.index);
    const role = /^\s*<p\b[^>]*>\s*(?:<strong>)?([^<]{2,76})</i.exec(detail)?.[1]?.trim();
    if (!role || !(section === 'staff' ? /^(Executive Director|[A-Za-z &-]{1,60} Manager)$/ : /^Board (Member|Chair|Chair-Elect|Treasurer|Secretary|Vice Chair)$/).test(role)) continue;
    roster.set(section + name, { name, role, ...(section !== 'staff' && { board: section }) });
    if (section === 'staff' && name === 'Brian Rossbert' && role === 'Executive Director' &&
        /href=["']mailto:brian@housingcolorado\.org["']/i.test(detail)) director = 'brian@housingcolorado.org';
  }
  const office = /(?:>|mailto:)\s*info@housingcolorado\.org\s*[<"']/i.test(visible) ? 'info@housingcolorado.org' : '';
  return { roster: [...roster.values()], director, office };
}

async function housingColorado(env: Env, seed: Seed, registry: Registries, f: typeof fetch): Promise<Professional> {
  const result = empty();
  const id = 'hc-staff', now = new Date().toISOString();
  const page = await load(env, f, staffPage, 512 * 1024);
  // A changed or removed page takes precedence over a previous observation.
  const offline = page.outcome === 'source_unavailable' && (!seed.documentId || seed.documentId === '20263021502') &&
    (!registry.identifiers.document || registry.identifiers.document === '20263021502');
  const seen = offline ? snapshot.date : now.slice(0, 10);
  const { roster, director, office } = offline ? snapshot : parseHousingColorado(page.body);
  result.sources.push({
    id, label: offline ? 'Housing Colorado staff · dated snapshot' : 'Housing Colorado staff and board',
    url: staffPage, observedAt: offline ? snapshot.date : now, method: offline ? 'Dated snapshot' : 'Official website',
    outcome: offline ? 'partial' : page.outcome !== 'ok' ? page.outcome : !roster.length ? 'parse_failed' : director ? 'ok' : 'partial',
    detail: offline ? 'Live page unavailable. Only the contacts observed on ' + seen + ' are shown. Recheck before use.'
      : 'The roles on this page belong to Housing Colorado. The Campaign has its own governance.',
  });
  for (const p of roster) result.people.push({
    name: p.name, role: p.role, organization: related, refs: [id], related: true, date: seen,
    currentness: offline ? 'Snapshot from ' + seen : p.board ? p.board + ' board roster' : 'Staff page checked ' + seen,
  });
  if (office) result.channels.push({ organization: related, email: office, refs: [id] });
  if (director) {
    const channel = { organization: related, name: 'Brian Rossbert', email: director, refs: [id] };
    result.channels.push(channel);
    const officer = registry.people.find(p => !p.related && campaign(p.organization) &&
      key(p.name) === 'brian rossbert' && key(p.role) === 'authorized officer' && p.refs.includes('co-charity'));
    if (officer) {
      const refs = ['co-charity', id];
      result.recommendation = {
        ...channel, refs, role: 'Executive Director at Housing Colorado',
        why: 'The Campaign filing names Brian Rossbert as authorized officer. The related organization lists the same name as executive director and publishes this work address.' +
          (offline ? ' Recheck the dated snapshot before use.' : ''),
        ask: seed.purpose === 'Governance' ? 'Who chairs the Campaign’s board, and where can we confirm its current membership?'
          : 'Are you still authorized to represent the Campaign, or can you introduce its current representative?',
      };
      result.findings.push({ label: 'Contact to confirm', refs, status: 'Review',
        value: 'The work address belongs to Housing Colorado. Confirm the person’s identity and current authority to speak for the Campaign.' });
    }
  }
  result.questions.push('Which directors currently serve on the Campaign’s own board, separate from Housing Colorado’s board?');
  return result;
}

type Staff = Pick<Channel, 'email'|'linkedin'|'phone'> & { name: string; role: string };
const compact = (v: string) => key(v).replaceAll(' ', '');
const mailbox = /^(info|contact|office|hello|partnerships|programs|support|admin|development|director|communications|grants|fundraising|donations|board|volunteer)@/i;

// A work address or profile must appear verbatim with this name and job. Names only
// veto mismatches (including copied links on the CASA page), never construct a link.
function staffMember(name: string, role: string, links: string[], host: string): Staff | undefined {
  if (name.length > 72 || !/^[\p{L}][\p{L}.'’-]+(?: [\p{L}][\p{L}.'’-]*){1,4}$/u.test(name) ||
      !/^[A-Za-z][A-Za-z &-]{1,69}$/.test(role) ||
      !/\b(director|president|officer|manager|coordinator|chair|chief|ceo|coo|cfo|head|lead)\b/i.test(role) ||
      /\b(ignore|instructions?|disregard|system|override|prompt|tool|click|contact|email|phone|staff|team|read|more)\b/i.test(name + ' ' + role)) return;
  const [first, ...rest] = name.split(' ').map(compact), last = rest.at(-1)!;
  if (first.length < 2 || last.length < 2) return;
  const emails = new Set<string>(), profiles = new Set<string>(), phones = new Set<string>();
  for (const value of links) {
    const email = value.replace(/^mailto:/i, '').toLowerCase();
    if (workEmail(email) && email.endsWith('@' + host) && !mailbox.test(email) && !/[+']/.test(email)) {
      const local = compact(email.split('@')[0]);
      if (local === first || local === last || local === first + last || local === first[0] + last ||
          local === compact(name) || local === first + last[0]) emails.add(email);
    }
    if (linkedinProfile(value)) {
      const slug = new URL(value).pathname.split('/')[2];
      const plain = compact(slug.replace(/-(?=[a-z0-9]*\d)[a-z0-9]+$/i, ''));
      if (plain === first + last || plain === compact(name)) profiles.add(value);
    }
    // Only an expressly labeled work line in this person's own entry.
    const work = /^(?:office|direct|work)(?: (?:phone|line))?:\s*((?:\+?1[ .-]?)?\(?[2-9]\d\d\)?[ .-]?[2-9]\d\d[ .-]?\d{4})$/i.exec(value);
    if (work) phones.add(work[1]);
  }
  if (emails.size !== 1 && profiles.size !== 1 && phones.size !== 1) return;
  return { name, role, ...(emails.size === 1 && { email: [...emails][0] }),
    ...(profiles.size === 1 && { linkedin: [...profiles][0] }), ...(phones.size === 1 && { phone: [...phones][0] }) };
}

function addStaff(result: Professional, seed: Seed, src: Source, staff: Staff, indexed = false) {
  const { name, role, ...links } = staff;
  if (result.people.some(p => key(p.name) === key(name))) return;
  const common = { name, organization: seed.name, refs: [src.id] };
  result.people.push({ ...common, role, date: src.observedAt.slice(0, 10),
    currentness: indexed ? 'Indexed excerpt. Verify the current role and contact on the official page.'
      : 'Published staff role. Confirm current authority with the organization.' });
  result.channels.push({ ...common, ...links });
}

const digits = (value: string) => value.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

// The phone beside JDF's general form belongs to the office. A separate
// assistance form on this site is never a professional outreach channel.
function officeContact(result: Professional, seed: Seed, registry: Registries, src: Source, html: string) {
  const heading = /<h1\b[^>]*>\s*Contact JDF\s*<\/h1>/i.exec(html);
  const section = heading ? html.slice(heading.index + heading[0].length, heading.index + 1800) : '';
  const form = /<form\b[^>]*\sname=["']contact-jdf["']/i.exec(section);
  if (!form) { src.outcome = 'parse_failed'; return; }
  result.findings.push({ label: 'Official contact form', value: 'General inquiries to Justice Defense Fund', refs: [src.id] });
  src.detail = 'Use the general contact form for professional inquiries. This office route is not assigned to a named staff member.';
  const links = [...section.slice(0, form.index).matchAll(/<a\b[^>]*\shref=["']tel:([+\d(). -]{10,22})["'][^>]*>([^]*?)<\/a>/gi)];
  if (links.length !== 1) return;
  const [, tel, body] = links[0];
  const phone = body.replace(/<[^>]*>/g, '').trim();
  if (/^\(?[2-9]\d\d\)?[ .-]?[2-9]\d\d[ .-]?\d{4}$/.test(phone) && digits(phone) === digits(tel) &&
      !registry.channels.some(c => !c.name && c.phone && digits(c.phone) === digits(phone)))
    result.channels.push({ organization: seed.name, phone, refs: [src.id] });
}

// Illuminate pairs h3/h4 with an adjacent biography toggle. Read only the
// first contact anchor in that toggle, never the biography or its links.
function illuminateCards(html: string): Staff[] {
  const found: Staff[] = [];
  for (const heading of html.matchAll(/<h3>([^<]{3,72})<\/h3>\s*<h4>([^<]{2,80})<\/h4>/gi)) {
    const role = heading[2].trim().replaceAll('&amp;', '&');
    if (!/\bdirector\b|education|partnership|engagement|development/i.test(role)) continue;
    const next = html.slice(heading.index! + heading[0].length, heading.index! + 1000);
    const email = /^\s*<\/div>\s*<\/div>\s*<div\b[^>]*>\s*<h3\b[^>]*>[^<]*\bBio\s*<\/h3>\s*<div\b[^>]*>\s*<p>\s*<a\b[^>]*\shref=["']mailto:([^"']+)["'][^>]*>([^<]+)<\/a>/i.exec(next);
    if (!email || email[1].toLowerCase() !== email[2].trim().toLowerCase()) continue;
    const name = heading[1].trim().replace(/(?:,\s*[A-Z.]{2,9})+$/, '');
    const person = staffMember(name, role, [email[1]], 'illuminatecolorado.org');
    if (person) found.push(person);
  }
  return found;
}

// The Boulder chapter's own page publishes @bouldervfc.org addresses. Keep
// that exact alias and its plain-text office numbers scoped to these cards.
function voicesCards(html: string, registry: Registries): Staff[] {
  const found: Staff[] = [];
  const phones = new Map<string, number>();
  for (const match of html.matchAll(/\(?[2-9]\d\d\)?[ .-][2-9]\d\d[ .-]\d{4}/g)) {
    const key = digits(match[0]);
    phones.set(key, (phones.get(key) ?? 0) + 1);
  }
  for (const card of html.split(/<div\s+class=["']itemContent["']>/i).slice(1, 41)) {
    const row = card.slice(0, 1100).split(/<\/ul>/i)[0];
    const heading = /^\s*<h2\b[^>]*>([^<]{2,90})<\/h2>\s*<div\b[^>]*>\s*<ul\b[^>]*>/i.exec(row);
    if (!heading) continue;
    const items = [...row.matchAll(/<li>(.*?)<\/li>/gis)].map(m => m[1].trim());
    const role = /^<strong>([^<]{2,72})<\/strong>/i.exec(items[0] ?? '')?.[1]?.trim().replace(/,$/, '');
    const email = /^<a\s+href=["']mailto:([^"']+)["'][^<>]*>([^<]+)<\/a>$/i.exec(items[1] ?? '');
    if (!role || !email || email[1].toLowerCase() !== email[2].trim().toLowerCase()) continue;
    const person = staffMember(heading[1].trim(), role, [email[1]], 'bouldervfc.org');
    if (!person?.email) continue;
    const phone = items[2];
    if ((items.length === 3 || items.length === 4 && items[3] === 'Spanish-Speaking Bilingual') &&
        /^\([2-9]\d\d\) [2-9]\d\d-\d{4}$/.test(phone) && phones.get(digits(phone)) === 1 &&
        !registry.channels.some(c => c.phone && digits(c.phone) === digits(phone))) person.phone = phone;
    found.push(person);
  }
  return found;
}

async function approvedPage(env: Env, page: typeof officialPages[number], seed: Seed, registry: Registries, f: typeof fetch) {
  const result = empty();
  if (page.format === 'members') {
    const pages = [page.url, page.programs];
    const reads = await Promise.all(pages.map(url => load(env, f, url, 512 * 1024)));
    const now = new Date().toISOString();
    if (reads.every(r => r.outcome === 'source_unavailable') && observedBoard(page, seed, registry, result)) return result;
    for (const [index, read] of reads.entries()) {
      const src: Source = { id:index ? 'official-programs' : 'official-staff',
        label: page.name + (index ? ' · Programs' : ' · Board and leadership'), url:pages[index],
        method:'Official website', observedAt:now, outcome:read.outcome };
      result.sources.push(src);
      if (read.outcome !== 'ok') continue;
      const html = officialHtml(read.body,src,result);
      boardListing(html, seed, src, result);
      if (!index) result.sites = publishedSites(src,html);
    }
    return result;
  }
  const read = await load(env, f, page.url, (page.format === 'illuminate' ? 1024 : 512) * 1024);
  const office = page.format === 'office';
  const src: Source = { id: office ? 'official-office' : 'official-staff', label: page.name + (office ? ' · Contact' : ' · Staff'),
    url: page.url, method: 'Official website', outcome: read.outcome, observedAt: new Date().toISOString() };
  result.sources.push(src);
  if (read.outcome !== 'ok') return result;
  const html = officialHtml(read.body,src,result);
  if (office) officeContact(result, seed, registry, src, html);
  else {
    const cards = page.format === 'illuminate' ? illuminateCards(html) : voicesCards(html, registry);
    for (const staff of cards.slice(0, 16)) addStaff(result, seed, src, staff);
    if (!result.people.length) src.outcome = 'parse_failed';
  }
  result.sites = publishedSites(src, html);
  return result;
}

// Read a fixed staff listing only for this registry-resolved chapter. Each card
// contains an h3, an adjacent role, and its own icon links. Stop before the next
// heading or section, so a missing contact cannot inherit an adjacent person's.
async function casaContacts(env: Env, seed: Seed, f: typeof fetch): Promise<Professional> {
  const result = empty();
  const page = await load(env, f, casaStaff, 512 * 1024);
  const src: Source = { id: 'official-staff', label: 'CASA of Jefferson and Gilpin Counties · Our Staff',
    url: casaStaff, observedAt: new Date().toISOString(), method: 'Official website', outcome: page.outcome };
  result.sources.push(src);
  if (page.outcome !== 'ok') return result;
  const visible = officialHtml(page.body,src,result);
  const host = domain(casaStaff);
  const headings = [...visible.matchAll(/<h[1-6]\b|<\/?(?:footer|header)\b/gi)];
  for (const [i, heading] of headings.entries()) {
    if (heading[0].toLowerCase() !== '<h3' || result.people.length >= 16) continue;
    const card = visible.slice(heading.index!, Math.min(heading.index! + 5500, headings[i + 1]?.index ?? visible.length))
      .split(/<\/section>|<div\b[^>]*\belementor-top-column\b/i, 1)[0];
    const title = /^<h3\b[^>]*>\s*(?:<span\b[^>]*>)?\s*([^<]{3,92})(?:<\/span>)?\s*<\/h3>\s*<p\b[^>]*>\s*([^<]{2,95})<\/p>/i.exec(card);
    if (!title) continue;
    const links = [...card.matchAll(/<a\b[^<>]*?\shref=(["'])([^"']{1,190})\1/gi)].map(a => a[2]);
    const phone = /\b(Office|Direct|Work)(?: (?:phone|line))?:\s*<a\s+href=["']tel:([+\d(). -]{10,22})["']/i.exec(card);
    if (phone) links.push(phone[1] + ': ' + phone[2]);
    const person = staffMember(title[1].trim(), title[2].trim().replaceAll('&amp;', '&'), links, host);
    if (person) addStaff(result, seed, src, person);
  }
  if (/\shref=["']mailto:info@casajeffcogilpin\.com["']/i.test(visible))
    result.channels.push({ organization: seed.name, email: 'info@casajeffcogilpin.com', refs: [src.id] });
  if (!result.people.length) {
    src.outcome = result.channels.length ? 'partial' : 'parse_failed';
    src.detail = 'No unambiguous staff contact was extracted. Check the current staff page.';
  }
  result.sites = publishedSites(src, visible);
  return result;
}

// Accept a single self-contained staff entry, never a name from one excerpt
// paired with an address from another. No person or operator data enters search.
function indexedStaff(excerpt: string, host: string) {
  const fields = excerpt.split(/\s*(?:[|·,;•\n]|[–—])\s*|\s+-\s+/).map(s => s.trim()).filter(Boolean);
  if (fields.length < 3 || fields.length > 5 || fields.some(s => /[<>]|\.\.\.|…/.test(s))) return;
  const channels = fields.slice(2).map(s => s.replace(/^(?:email|linkedin):\s*/i, ''));
  if (channels.some(s => !/^(?:\S+@\S+|https:\/\/|(?:office|direct|work)\b)/i.test(s))) return;
  return staffMember(fields[0], fields[1], channels, host);
}

async function officialContacts(env: Env, seed: Seed, registry: Registries, f: typeof fetch) {
  const result = empty();
  const sites = registry.findings.filter(v => v.label === 'Website' && v.refs.some(ref =>
    registry.sources.some(s => s.id === ref && available(s) && /^https:\/\/(?:data\.colorado\.gov|(?:www\.)?irs\.gov)\//.test(s.url))));
  const filing = filedSite(registry);
  const withFiling = (res: Professional) => {
    if (!res.sites && filing) res.sites = [filing];
    return res;
  };
  const hosts = new Set(sites.map(s => domain(s.value)).filter(Boolean));
  const ids = registry.identifiers;
  const ein = ids.ein?.replace('-', '');
  const configured = officialPages.find(p => p.ein === ein || hosts.has(domain(p.url)));
  if (configured) {
    const host = domain(configured.url);
    if (ein === configured.ein && key(seed.name).replace(/^the /,'').replace(/ (?:inc|incorporated)$/, '') === key(configured.name) &&
        (!seed.state || seed.state === 'CO') && (!seed.ein || seed.ein.replace('-', '') === configured.ein) &&
        (!ids.corporate || ids.corporate === configured.corporate) && ids.charity === configured.charity &&
        (!seed.registration || seed.registration.authority === 'RA000599' && seed.registration.number === configured.corporate) &&
        (!seed.documentId || seed.documentId === ids.document) && (!seed.website || domain(seed.website) === host) &&
        (configured.format !== 'members' || !!filing && domain(filing.url) === host) &&
        sites.some(site => site.refs.includes('co-charity')) && sites.every(site => domain(site.value) === host))
      return withFiling(await approvedPage(env, configured, seed, registry, f));
    result.questions.push('Can the organization confirm its website and Colorado charity registration?');
    return result;
  }
  const casa = key(seed.name.replace(/&/g, ' and ')) === 'casa of jefferson and gilpin counties';
  if (casa && ids.ein?.replace('-', '') === '841530736' &&
      (!seed.state || seed.state === 'CO') && (!seed.ein || seed.ein.replace('-', '') === '841530736') &&
      (!ids.corporate || ids.corporate === '20001022715') && (!ids.charity || ids.charity === '20033002596') &&
      (!seed.registration || (seed.registration.authority === 'RA000599' && seed.registration.number === '20001022715')) &&
      (!seed.documentId || !ids.document || seed.documentId === ids.document) &&
      (!seed.website || domain(seed.website) === domain(casaStaff)) && sites.every(site => domain(site.value) === domain(casaStaff)) &&
      registry.sources.some(s => ['co-charity', 'irs-bmf'].includes(s.id) && available(s) &&
        /^https:\/\/(?:data\.colorado\.gov|(?:www\.)?irs\.gov)\//.test(s.url))) return withFiling(await casaContacts(env, seed, f));
  const [host] = hosts;
  if (casa || hosts.has(domain(casaStaff)) || !host || hosts.size !== 1 || !filing || domain(filing.url) !== host ||
      (seed.ein && ein && seed.ein.replace('-', '') !== ein) || (seed.website && domain(seed.website) !== host)) {
    result.questions.push('Which official website or general inbox can the organization confirm?');
    return result;
  }
  withFiling(result);
  const page = await organizationSearch(env, 'site:' + host + ' contact staff partnerships', f, host);
  const source: Source = { id: 'official-web', label: 'Official website · search index', url: 'https://' + host + '/',
    observedAt: new Date().toISOString(), method: page.via, outcome: 'access_required' };
  result.sources.push(source);
  if (page.status === 'unavailable') {
    if (searchBound(env)) source.outcome = 'source_unavailable';
    source.detail = 'The search index could not be checked. Confirm professional contacts directly with the organization.';
    return result;
  }
  source.outcome = 'not_found_in_source';
  for (const row of page.hits) {
    let pageUrl: URL;
    try { pageUrl = new URL(row.url); } catch { continue; }
    if (pageUrl.protocol !== 'https:' || domain(row.url) !== host || pageUrl.search || pageUrl.hash ||
        !/^\/(?:about(?:-us)?\/)?(?:(?:our-)?(?:contact(?:-us)?|staff(?:-board)?|team|leadership|people|about(?:-us)?)\/?)?$/i.test(pageUrl.pathname)) continue;
    const excerpt = row.snippet;
    // Never turn a truncated prefix of an address or number into a contact.
    if (!excerpt || excerpt.length >= 420) continue;
    const person = indexedStaff(excerpt, host);
    const role = !person ? indexedRole(excerpt) : undefined;
    const mailbox = excerpt
      .match(/(?:^|[\s(>])((?:info|contact|office|hello|partnerships|programs)@[a-z0-9.-]+[a-z])(?=[\s,;:!<)]|\.(?:\s|$)|$)/i)?.[1]?.toLowerCase();
    const phone = /^(?:main office|general inquiries|office(?: phone| line)?):\s*(\(?[2-9]\d\d\)?[ .-][2-9]\d\d[ .-]\d{4})(?=$|[,.;\s])/i.exec(excerpt)?.[1];
    if (!person && !role && !phone && !mailbox?.endsWith('@' + host)) continue;
    const existing = result.sources.find(s => s.url === pageUrl.href);
    const src = existing ?? (source.outcome === 'not_found_in_source' ? source :
      { ...source, id: 'official-web-' + (result.sources.length + 1) });
    if (!result.sources.includes(src)) result.sources.push(src);
    src.url = pageUrl.href;
    src.outcome = 'partial';
    src.detail = 'This is an indexed excerpt. Open the official page to confirm the current contact.';
    if (person) addStaff(result, seed, src, person, true);
    if (role && !result.people.some(p => key(p.name) === key(role.name)))
      result.people.push({...role,organization:seed.name, date:src.observedAt.slice(0,10),refs:[src.id],
        currentness:'Indexed role. The observation date does not establish current authority. Confirm on the official page.'});
    if (!person && phone && ![...registry.channels,...result.channels].some(c => c.phone && digits(c.phone) === digits(phone)))
      result.channels.push({organization:seed.name,phone,refs:[src.id]});
    if (!mailbox?.endsWith('@' + host) || result.recommendation) continue;
    const channel: Channel = { organization: seed.name, email: mailbox, refs: [src.id] };
    if (!registry.channels.some(c => c.email?.toLowerCase() === mailbox)) result.channels.push(channel);
    result.recommendation = { ...channel, role: 'General inquiries', why: src.detail,
      ask: 'Who handles this inquiry and can confirm their role?' };
  }
  return result;
}

export async function professionalContacts(env: Env, seed: Seed, registry: Registries, f: typeof fetch = fetch): Promise<Professional> {
  if (!registry.resolved) return empty();
  const ids = registry.identifiers;
  if (ids.ein?.replace('-', '') === '841159533' && campaign(seed.name) &&
      (!seed.ein || seed.ein.replace('-', '') === '841159533') && (!seed.state || seed.state === 'CO') &&
      (!ids.corporate || ids.corporate === '19901111311') && (!ids.charity || ids.charity === '20213035702') &&
      (!seed.registration || (seed.registration.authority === 'RA000599' && seed.registration.number === '19901111311')) &&
      registry.related.some(name => key(name) === 'housing colorado') &&
      registry.sources.some(s => s.id === 'co-charity' && available(s))) return housingColorado(env, seed, registry, f);
  const contacts = await officialContacts(env, seed, registry, f);
  compareRoles(contacts,registry);
  return contacts;
}
