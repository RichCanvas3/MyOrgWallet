// THE ORGANIZATION BRIEF: public pages read by a model, every line checked by code.
//
//   ground     the workspace's own vocabulary and what was found before (knowledge.ts, the vault's last report)
//   collect    the organization's pages and the pages that name it, each through the search MCP
//   read       one model turn over what is new: a structured answer that quotes its source
//   check      code keeps a line only when its quote is in the page and its value is in the quote
//   drill      while something asked for is missing: open the links the model chose from the list it was given, make the
//              searches it named, and look for a way to reach each leader found. Then read again. Up to MAX_TURNS turns.
//
// The model proposes; it calls no tool and writes nothing. What passes is offered to a vetter with its source.
// Private notes, contacts, stages and messages are never part of the input.
import { hasWork, PRIORITIES, SUPPORT, type Priority, type Subject, type Support, type Work, type WorkSource } from '../../../sos-lookup-mcp/src/profile/organization-work.js';
import { commonName, organizationSiteUrl, type Dossier, type Finding, type Purpose, type ResearchMemory, type Source } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { linkedinProfile, workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { plan } from './plan.js';
import { ReadingError, readingModel, type ReadingModel } from './claude.js';
import type { Env } from './env.js';
import { groundResearch, type Grounds } from './knowledge.js';
import { organizationSearch, searchBound } from './organization-search.js';
import { readPage, type CallOptions } from './tools.js';

export const BRIEF = plan.brief;
export interface Evidence { id: string; kind: 'page' | 'search result' | 'record'; title: string; url: string; observedAt: string; text: string }
export interface BriefInput {
  name: string; city: string; state: string; purpose: Purpose;
  /** Facts already established from registers. */
  known: { label: string; value: string }[];
  /** Record fields no register answered. */
  missing: string[];
  memory?: ResearchMemory; grounds: Grounds;
  /** Search results already tied to this organization, and its website when one is on file. */
  hits: { label: string; excerpt: string; url: string }[]; website?: string | null;
  /** People a filing names in a role, so a way to reach them can be looked for. */
  leaders?: { name: string; role: string }[];
  /** One question to answer, in place of filling the record. Private details are replaced by markers before this. */
  question?: string;
  /** What the saved record and its reports already say, as evidence the answer may cite. */
  records?: Omit<Evidence, 'id' | 'kind'>[];
}
export interface BriefTools {
  page(url: string): Promise<{ outcome: string; body: string; url?: string }>;
  search(query: string): Promise<{ status: string; hits: { title: string; url: string; snippet: string }[] }>;
  /** Told as each step of the plan begins. */
  step?: Step;
}
export type Step = (name: 'knowledge.ground' | 'web.collect' | 'model.read_evidence') => Promise<void> | void;
type Cited = { evidence: string; quote: string };
export interface Brief {
  evidence: Evidence[];
  fields: ({ field: 'mission' | 'website' | 'city' | 'state'; value: string } & Cited)[];
  topics: ({ value: string; subject?: string } & Cited)[];
  people: ({ name: string; role: string; current: string } & Cited)[];
  programs: ({ name: string; serves?: string; subjects?: Subject[] } & Cited)[];
  /** Grants, campaigns and support asked for. */
  support?: (Pick<Support, 'kind' | 'name' | 'amount' | 'period'> & Cited)[];
  /** The workspace priorities a cited sentence bears on, and an initiative it suggests. */
  fits?: ({ priority: Priority } & Cited)[]; ideas?: { title: string; priority: Priority; objective: string; evidence: string[] }[];
  partners: ({ name: string; relation: string } & Cited)[];
  overview: { text: string; evidence: string[] }[];
  /** A published way to reach a person, or the office when `name` is empty. */
  contacts?: ({ name: string; email?: string; phone?: string; linkedin?: string } & Cited)[];
  /** A page saying the organization closed, merged or lost its standing. Never settled by a page alone. */
  notices?: ({ kind: string; text: string } & Cited)[];
  past?: ({ name: string; role: string } & Cited)[];
  /** The question's answer, each sentence checked against what it cites. */
  answer?: { text: string; evidence: string[] }[];
  questions: string[];
  trace: { model: string; turns: number; pages: number; tokensIn: number; tokensOut: number; kept: number; dropped: number; note?: string };
}

const OFFICE = /^(?:info|contact|office|hello|partnerships?|programs?|support|admin|development|communications|grants|fundraising|donations?|board|volunteers?|media|press|inquiries|mail|team|general|help|welcome)[a-z0-9._-]{0,16}@/i;
const MAX_TURNS = 4, MAX_PAGES = 18;

// ── text ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const squeeze = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const words = (s: string) => ' ' + s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const has = (text: string, part: string) => words(part).trim().length > 0 && words(text).includes(words(part));
const instruction = /\b(?:ignore (?:all |any |your |the |previous )*(?:instructions?|prompts?|rules)|system prompt|developer message|you are an? (?:ai|assistant)|call (?:the )?tool|api key)\b/i;
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const entities = (s: string) => s.replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;|&#38;/gi, '&').replace(/&(?:#39|#8217|#x27|rsquo|apos);/gi, "'").replace(/&(?:quot|ldquo|rdquo|#822[01]);/gi, '"')
  .replace(/&(?:ndash|mdash|#821[12]);/gi, '-').replace(/&(?:lt|gt|#\w+|\w+);/gi, ' ');
const safe = (value: unknown, limit: number) => {
  const s = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return s.length <= limit && !/[<>@\p{Cc}\p{Cf}]/u.test(s) && !instruction.test(s) ? s : '';
};

/** What a page states about its organization in schema.org data: name, phone, email and city. */
function structured(html: string): string[] {
  const out: string[] = [];
  const visit = (node: unknown, depth = 0): void => {
    if (!node || typeof node !== 'object' || depth > 5 || out.length > 2) return;
    if (Array.isArray(node)) return node.slice(0, 20).forEach(n => visit(n, depth + 1));
    const n = node as Record<string, unknown>, plain = (v: unknown) => typeof v === 'string' ? v.trim().slice(0, 120) : '';
    if (/Organization|NGO|LocalBusiness|Church|School/.test(String(n['@type']))) {
      const a = (Array.isArray(n.address) ? n.address[0] : n.address) as Record<string, unknown> | undefined;
      const parts = [plain(n.name), plain(n.telephone) && 'phone ' + plain(n.telephone), plain(n.email).replace(/^mailto:/i, ''), [plain(a?.addressLocality), plain(a?.addressRegion)].filter(Boolean).join(', ')].filter(Boolean);
      if (parts.length > 1) out.push(parts.join(' · '));
    }
    for (const v of Object.values(n)) if (v && typeof v === 'object') visit(v, depth + 1);
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([^]{2,40000}?)<\/script>/gi)) try { visit(JSON.parse(m[1]!)); } catch { /* not readable */ }
  return out.map(entities);
}

/** A role repeated down a list of people belongs to each of them. */
const ROLE = /^(?:board |vice |co-?|executive |program |associate |managing )*(?:directors?|members?|chair(?:man|woman|person)?|trustee|officer|treasurer|secretary|manager|coordinator|president)(?: emeritus| at large)?$/i;
/** The words a reader of the page sees, with its title and description. Hidden blocks and anything that addresses a model are left out. */
export function pageText(body: string, limit = 9000) {
  const html = body.replace(/<!--[^]*?-->/g, '');
  const title = entities(/<title[^>]*>([^<]{1,300})/i.exec(html)?.[1] ?? '').trim();
  const description = [...html.matchAll(/<meta\b[^>]{0,400}>/gi)].map(m => m[0]).filter(m => /(?:name|property)=["'](?:og:)?description["']/i.test(m))
    .map(m => entities(/content=(?:"([^"]{1,600})"|'([^']{1,600})')/i.exec(m)?.slice(1).find(Boolean) ?? ''))[0] ?? '';
  const listed = structured(html);
  // A link that only says "Email Maria" still publishes her address.
  const marked = html.replace(/<a\b[^>]{0,400}?\bhref=["'](mailto:|tel:)([^"'?]{5,120})[^>]*>([^]{0,300}?)<\/a>/gi, (_, kind: string, value: string, label: string) => {
    let held = value; try { held = decodeURIComponent(value); } catch { /* as written */ }
    return label.includes(held) ? label : label + (kind.toLowerCase() === 'tel:' ? ' phone ' : ' ') + held + ' ';
  });
  const text = entities(marked.replace(/<(script|style|template|noscript|svg|head|nav|form)\b[^>]*>[^]*?<\/\1>/gi, ' ')
    .replace(/<(\w+)\b[^>]*(?:\bhidden\b|aria-hidden=["']true|display:\s*none|visibility:\s*hidden)[^>]*>[^<]*(?:<\/\1>)?/gi, ' ')
    .replace(/<\/?(?:p|div|li|ul|ol|h[1-6]|br|tr|td|section|article|footer|header)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' '));
  const lines = [description, ...listed, ...text.split('\n')].map(l => l.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()).filter(l => l.length > 1 && !instruction.test(l));
  return { title: title.replace(/\s+/g, ' ').slice(0, 160), text: lines.filter((l, i) => lines.indexOf(l) === i || ROLE.test(l)).join('\n').slice(0, limit) };
}
const FOLLOW = /^\/(?:[\w-]{2,40}\/)?(?:(?:(?:our-|meet-(?:the-|our-)?)?(?:board(?:-of-directors|-members)?|staff|leadership(?:-team)?|team)|who-we-are|our-story|our-work|what-we-do|about(?:-us)?|team|our-team|meet-the-team|staff|board|leadership|people|mission|our-mission|programs?|services|contact(?:-us)?|partners)(?:\.html?)?\/?)$/i;
/** The pages of the same site that usually say who it is. Nothing else on a page is followed. */
export function ownLinks(body: string, base: string) {
  const out = new Set<string>();
  for (const m of body.matchAll(/<a\b[^>]{0,400}?\bhref=["']([^"'#?]{1,200})["']/gi)) {
    let url: URL;
    try { url = new URL(m[1]!, base); } catch { continue; }
    if (url.protocol === 'https:' && host(url.href) === host(base) && FOLLOW.test(url.pathname)) out.add(url.href);
  }
  return [...out].sort((a, b) => Number(/team|staff|board|leader|people/i.test(b)) - Number(/team|staff|board|leader|people/i.test(a))).slice(0, 4);
}

export interface Link { id: string; text: string; url: string }
const AVOID = /\.(?:jpe?g|png|gif|svg|webp|zip|mp[34]|docx?|xlsx?|pptx?|pdf|ics|css|js)$|\/(?:cart|checkout|login|signin|wp-admin|wp-json|feed|tag|category|author|privacy|terms|donate|shop|product|calendar)(?:[/-]|$)/i;
const TELLS: [RegExp, number][] = [[/staff|team|leader|board|people|who-we-are|directors?/i, 6], [/contact|connect|reach/i, 5], [/about|mission|story|history/i, 4], [/program|service|what-we-do|our-work|impact/i, 3], [/annual|report|financ|partner|news|press/i, 2]];
const worth = (l: Pick<Link, 'text' | 'url'>) => TELLS.reduce((n, [p, w]) => n + (p.test(new URL(l.url).pathname + ' ' + l.text) ? w : 0), 0);
/** Every page of the same site a page or a site map links to, likeliest first. The model chooses from this list and names nothing else. */
export function siteLinks(body: string, base: string): Omit<Link, 'id'>[] {
  const out = new Map<string, Omit<Link, 'id'>>();
  const add = (href: string, label: string) => {
    let url: URL;
    try { url = new URL(href, base); } catch { return; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:' || host(url.href) !== host(base) || AVOID.test(url.pathname) || url.pathname.length > 120 || url.pathname === '/') return;
    const clean = url.origin.replace(/^http:/, 'https:') + url.pathname, text = safe(entities(label.replace(/<[^>]*>/g, ' ')), 80);
    if (!out.has(clean) || !out.get(clean)!.text) out.set(clean, { text, url: clean });
  };
  for (const m of body.matchAll(/<a\b[^>]{0,400}?\bhref=["']([^"'#?]{1,200})["'][^>]*>([^]{0,300}?)<\/a>/gi)) add(m[1]!, m[2]!);
  for (const m of body.matchAll(/<loc>\s*([^<\s]{1,300})\s*<\/loc>/gi)) add(m[1]!, '');
  return [...out.values()].sort((a, b) => worth(b) - worth(a)).slice(0, 60);
}

// ── the answer asked for ─────────────────────────────────────────────────────────────────────────────────────────
const string = { type: 'string' }, object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const rows = (properties: Record<string, unknown>) => ({ type: 'array', items: object(properties) });
const cited = { evidence: string, quote: string };
export const BRIEF_SCHEMA = object({
  identity: rows({ evidence: string, match: { type: 'string', enum: ['same', 'different', 'unclear'] }, why: string }),
  fields: rows({ field: { type: 'string', enum: ['mission', 'website', 'city', 'state'] }, value: string, ...cited }),
  topics: rows({ vocabulary: { type: 'string', description: 'The id of a vocabulary entry, or an empty string.' }, term: { type: 'string', description: 'The words of the page when no entry fits, or an empty string.' }, ...cited }),
  people: rows({ name: string, role: string, current: { type: 'string', enum: ['current', 'past', 'unclear'] }, ...cited }),
  programs: rows({ name: string, serves: { type: 'string', description: 'Who it is for, in the words of the quote, or an empty string.' }, vocabulary: { type: 'array', items: string, description: 'Ids of the vocabulary entries this service is an instance of.' }, ...cited }),
  support: rows({ kind: { type: 'string', enum: [...SUPPORT] }, name: { type: 'string', description: 'The funder, the recipient, or the campaign, in the words of the quote.' }, amount: { type: 'string', description: 'As printed, or an empty string.' }, year: string, ...cited }),
  fits: rows({ priority: { type: 'string', enum: PRIORITIES.map(p => p.name) }, ...cited }),
  ideas: rows({ title: string, priority: { type: 'string', enum: PRIORITIES.map(p => p.name) }, objective: string, evidence: { type: 'array', items: string } }),
  partners: rows({ name: string, relation: string, ...cited }),
  overview: rows({ text: string, evidence: { type: 'array', items: string } }),
  contacts: rows({ person: { type: 'string', description: 'The name of the person the address or number belongs to, or an empty string for the office.' }, email: string, phone: string, ...cited }),
  notices: rows({ kind: { type: 'string', enum: ['closed', 'dissolved', 'merged', 'revoked', 'suspended'] }, ...cited }),
  answer: rows({ text: string, evidence: { type: 'array', items: string } }),
  questions: { type: 'array', items: string },
  searches: { type: 'array', items: string },
  open: { type: 'array', items: string, description: 'Ids from links, the pages worth reading next.' },
});
/**
 * The form is asked for in two parts, at the same time. The API compiles a form into a grammar and refuses one that is too
 * large ("The compiled grammar is too large"): the whole form is, and so was the form without money, fit and ideas, so every
 * reading failed. Each part here has under thirty fields, which the API takes. Keep a part under that when adding to it.
 */
const WORK = ['programs', 'support', 'fits', 'ideas', 'partners', 'overview'] as const;
const part = (keep: (k: string) => boolean) => object(Object.fromEntries(Object.entries(BRIEF_SCHEMA.properties).filter(([k]) => keep(k))));
/** Who it is, who is there, how to reach them, and what to read next. Reading cannot go on without this part. */
export const WHO_SCHEMA = part(k => !(WORK as readonly string[]).includes(k));
/** What it does, the money around it and where it fits. A reading still counts when this part fails. */
export const WORK_SCHEMA = part(k => (WORK as readonly string[]).includes(k));
/** How to drill. These join the research plan's own rules. */
export const DRILL = [
  'The reader will not open any page. Find the answer itself and state it. Never suggest that they look somewhere.',
  'While something in stillMissing is not found, choose up to four ids from links in open and name up to three searches. Prefer staff, board, team, contact and about pages, then news and annual reports. Return both empty when nothing is missing.',
  'For contacts, copy each published work email and phone number of the organization and of its leaders exactly. Put a person’s name only when the quote has that name beside the address or number.',
  'Use notices only when a page says this organization closed, dissolved, merged, or had its registration or tax exemption revoked or suspended.',
  'When a question is given, answer it in answer in one to four short sentences, each citing its evidence. Lead with the answer. A record item is what is already known. Leave answer empty when the evidence does not settle it.',
  'Never assume which state the organization is in.',
  'In programs, list every service the organization runs, with who it is for, and the ids of the vocabulary entries it is an instance of. Use no id when none fits.',
  'In support, list grants it received or made, its fundraising or public campaigns, and funding it asks for. A donate button alone is not a campaign.',
  'In fits, quote the sentence that shows its own work bears on one of the priorities, which are phases of work. A general wish to help is not enough.',
  'Leave ideas empty.',
];

export const STATES: Record<string, string> = Object.fromEntries(('Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,'
  + 'Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,'
  + 'North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,'
  + 'West Virginia WV,Wisconsin WI,Wyoming WY').split(',').map(s => [s.slice(0, -3).toLowerCase(), s.slice(-2)]));

/** Keep what the evidence says. Every rule here is a test of the text; none of them asks the model. */
export function checkAnswer(value: unknown, input: Pick<BriefInput, 'name' | 'grounds' | 'leaders' | 'website'>, evidence: Evidence[]) {
  const v = (value ?? {}) as Record<string, unknown>;
  const list = (key: string, max: number) => (Array.isArray(v[key]) ? v[key] as Record<string, unknown>[] : []).filter(r => r && typeof r === 'object').slice(0, max);
  const common = commonName(input.name), joined = squeeze(common);
  const byId = new Map(evidence.map(e => [e.id, e]));
  // The model's judgement can only narrow: the page must also carry the organization's name or be on its own site.
  const same = new Set(list('identity', 60).filter(r => r.match === 'same').map(r => String(r.evidence))
    .filter(id => { const e = byId.get(id); return e && (has(e.title + ' ' + e.text, common) || !!input.website && host(e.url) === host(input.website) || joined.length >= 6 && squeeze(host(e.url)).includes(joined)); }));
  // What the record says was matched to this organization before.
  for (const e of evidence) if (e.kind === 'record') same.add(e.id);
  const unique = <T>(all: T[], key: (t: T) => string) => [...new Map(all.reverse().map(t => [key(t), t])).values()].reverse();
  let dropped = 0;
  const keep = <T>(made: T | null): T[] => { if (made) return [made]; dropped++; return []; };
  const source = (row: Record<string, unknown>, address = false): Cited | null => {
    const raw = typeof row.quote === 'string' ? row.quote.replace(/\s+/g, ' ').trim() : '';
    const id = String(row.evidence), e = byId.get(id), quote = address ? (raw.length <= 400 && !/[<>\p{Cc}\p{Cf}]/u.test(raw) && !instruction.test(raw) ? raw : '') : safe(row.quote, 400);
    return e && same.has(id) && words(quote).trim().length >= 8 && has(e.title + '\n' + e.text, quote) ? { evidence: id, quote } : null;
  };
  const fields = list('fields', 12).flatMap(row => keep((() => {
    const from = source(row), raw = safe(row.value, 1200);
    if (!from || !raw) return null;
    const e = byId.get(from.evidence)!;
    if (row.field === 'mission') return raw.length >= 25 && has(e.text, raw) ? { field: 'mission' as const, value: raw, ...from } : null;
    if (row.field === 'city') return raw.length <= 80 && !/\d/.test(raw) && has(from.quote, raw) ? { field: 'city' as const, value: raw, ...from } : null;
    if (row.field === 'state') {
      const code = /^[A-Z]{2}$/.test(raw) ? raw : STATES[raw.toLowerCase()];
      const full = Object.keys(STATES).find(k => STATES[k] === code);
      return code && full && (new RegExp('\\b' + code + '\\b').test(from.quote) || has(from.quote, full)) ? { field: 'state' as const, value: code, ...from } : null;
    }
    if (row.field !== 'website') return null;
    const url = organizationSiteUrl('Website', /^https:/i.test(raw) ? raw : 'https://' + raw.replace(/^http:\/\//i, ''));
    if (!url || url.length > 200) return null;
    // The site itself was read and names the organization, or the cited words give its address.
    const site = host(url), read = evidence.some(x => x.kind === 'page' && same.has(x.id) && host(x.url) === site);
    return read && squeeze(site).includes(joined) || from.quote.toLowerCase().includes(site) ? { field: 'website' as const, value: 'https://' + new URL(url).hostname + '/', ...from } : null;
  })()));
  const vocabulary = new Map(input.grounds.topics.map(t => [t.id, t]));
  const topics = list('topics', 12).flatMap(row => keep((() => {
    const from = source(row), entry = vocabulary.get(String(row.vocabulary)), term = safe(row.term, 40).toLowerCase();
    if (!from) return null;
    if (entry) return entry.label.length <= 40 ? { value: entry.label.toLowerCase(), subject: entry.subject, ...from } : null;
    return term.length > 2 && !term.includes('|') && !term.includes(',') && has(from.quote, term) ? { value: term, ...from } : null;
  })()));
  const past: NonNullable<Brief['past']> = [];
  const people = list('people', 24).flatMap(row => keep((() => {
    const from = source(row), name = safe(row.name, 80), role = safe(row.role, 100);
    if (!from || !/^\p{Lu}[\p{L}.'’-]*(?: [\p{L}.'’-]+){1,4}$/u.test(name) || !role) return null;
    // The quote has the person, and the words of the role are beside it.
    const stated = has(from.quote, name) && words(role).trim().split(' ').filter(w => w.length > 2 && !['the', 'and'].includes(w)).every(w => words(from.quote).includes(w.slice(0, 6)))
;
    if (stated && row.current === 'past') past.push({ name, role, ...from });
    return stated && row.current !== 'past' ? { name, role, current: row.current === 'current' ? 'current' : 'unclear', ...from } : null;
  })()));
  const official = (url: string) => joined.length >= 6 && squeeze(host(url)).includes(joined) || !!input.website && host(url) === host(input.website);
  const contacts = list('contacts', 16).flatMap((row): NonNullable<Brief['contacts']> => keep((() => {
    const from = source(row, true), e = from && byId.get(from.evidence)!;
    if (!from || !e) return null;
    const email = typeof row.email === 'string' ? row.email.trim().toLowerCase() : '', digits = typeof row.phone === 'string' ? row.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '') : '';
    const mail = workEmail(email) && from.quote.toLowerCase().includes(email) && e.text.toLowerCase().includes(email) ? email : '';
    const line = /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) && from.quote.replace(/\D/g, '').includes(digits) ? digits.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3') : '';
    if (!mail && !line || !official(e.url)) return null;
    const claimed = safe(row.person, 80), local = squeeze(mail.split('@')[0] ?? '');
    // An address belongs to a person when their name is beside it. An address that spells someone's name is never called an office line.
    const name = claimed && has(from.quote, claimed) ? claimed : '';
    if (!name && mail && !OFFICE.test(mail)) return null;
    if (name && mail && OFFICE.test(mail) && !squeeze(name).includes(local)) return { name: '', email: mail, ...(line && { phone: line }), ...from };
    return { name, ...(mail && { email: mail }), ...(line && { phone: line }), ...from };
  })()));
  // A professional profile whose own title names the person and this organization.
  for (const p of [...people, ...(input.leaders ?? [])]) for (const e of evidence)
    if (linkedinProfile(e.url) && same.has(e.id) && has(e.title, p.name) && has(e.title + ' ' + e.text, common)) contacts.push({ name: p.name, linkedin: e.url, evidence: e.id, quote: safe(e.title, 300) || p.name });
  const notices = list('notices', 4).flatMap(row => keep((() => {
    const from = source(row), kind = String(row.kind), sign = { closed: /\bclos(?:ed|ing|ure)\b|ceased|shut/i, dissolved: /dissol/i, merged: /merge/i, revoked: /revo[ck]/i, suspended: /suspen/i }[kind];
    return from && sign?.test(from.quote) && has(from.quote, common) ? { kind, text: from.quote, ...from } : null;
  })()));
  const named = (key: string) => list(key, 12).flatMap(row => keep((() => {
    const from = source(row), name = safe(row.name, 120);
    return from && name.length > 2 && has(from.quote, name) ? { name, relation: safe(row.relation, 120), ...from } : null;
  })()));
  const sentences = (key: string, limit: number) => list(key, limit).flatMap(row => keep((() => {
    const text = safe(row.text, 400), ids = (Array.isArray(row.evidence) ? row.evidence : []).map(String).filter(id => same.has(id));
    if (!text || !ids.length) return null;
    const from = words([input.name, ...ids.map(id => byId.get(id)!.title + ' ' + byId.get(id)!.text)].join(' '));
    // A name or a figure in the sentence must be in what it cites.
    const marked = [...text.matchAll(/(?<=[^.!?\s]\s)\p{Lu}[\p{L}'’&-]+|\d[\d,.]*\d|\d/gu)].map(m => words(m[0]));
    return marked.every(w => from.includes(w)) ? { text, evidence: ids } : null;
  })()));
  const programs = list('programs', 16).flatMap(row => keep((() => {
    const from = source(row), name = safe(row.name, 120), serves = safe(row.serves, 120);
    if (!from || name.length < 3 || !has(from.quote, name)) return null;
    const subjects = [...new Set((Array.isArray(row.vocabulary) ? row.vocabulary : []).map(String))].flatMap(id => vocabulary.get(id) ?? []).slice(0, 6).map(t => ({ iri: t.subject, label: t.label }));
    return { name, ...(serves && has(from.quote, serves) && { serves }), ...(subjects.length && { subjects }), ...from };
  })()));
  const support = list('support', 16).flatMap(row => keep((() => {
    const from = source(row), name = safe(row.name, 200), kind = SUPPORT.find(k => k === row.kind), year = /^(?:19|20)\d{2}$/.exec(String(row.year))?.[0];
    if (!from || !kind || name.length < 3 || !has(from.quote, name)) return null;
    // An amount is taken from the words quoted, never from the model's own figure.
    const amount = printed(String(row.amount)), stated = [...from.quote.matchAll(/\$\s?[\d,.]+(?:\s?(?:million|thousand|[mk])\b)?/gi)].map(m => printed(m[0]));
    return { kind, name, ...(amount && stated.includes(amount) && { amount }), ...(year && from.quote.includes(year) && { period: year }), ...from };
  })()));
  const ranked = (row: Record<string, unknown>) => PRIORITIES.find(p => p.name === row.priority)?.name;
  const fits = unique(list('fits', 6).flatMap(row => keep((() => { const from = source(row), priority = ranked(row); return from && priority ? { priority, ...from } : null; })())), f => f.priority);
  // An idea needs a fit that a page supports, and it names nothing its pages do not.
  const ideas = list('ideas', 2).flatMap(row => keep((() => {
    const title = safe(row.title, 160), objective = safe(row.objective, 600), priority = ranked(row), ids = [...new Set((Array.isArray(row.evidence) ? row.evidence : []).map(String))].filter(id => same.has(id)).slice(0, 4);
    if (!title || objective.length < 25 || !priority || !ids.length || !fits.some(f => f.priority === priority)) return null;
    const from = ids.map(id => byId.get(id)!.text).join(' ');
    return [...(title + ' ' + objective).matchAll(/\d[\d,.]*/g)].every(m => words(from).includes(words(m[0]))) ? { title, priority, objective, evidence: ids } : null;
  })())).slice(0, 1);
  const overview = sentences('overview', 5), answer = sentences('answer', 4);
  const facts = { fields: unique(fields, f => f.field), topics: unique(topics, t => t.value).slice(0, 8), people: unique(people, p => squeeze(p.name)).slice(0, 8),
    programs: unique(programs, p => squeeze(p.name)).slice(0, 12), support: unique(support, s => s.kind + squeeze(s.name) + (s.amount ?? '')).slice(0, 12), fits, ideas, partners: unique(named('partners'), p => squeeze(p.name)).slice(0, 8), overview, answer, past, notices,
    contacts: unique(contacts, c => squeeze(c.name) + (c.email ?? c.linkedin ?? c.phone)).slice(0, 12) };
  const questions = (Array.isArray(v.questions) ? v.questions : []).map(q => safe(q, 240)).filter(Boolean).slice(0, 4);
  // A search carries a name we already hold, never the model's own subject.
  const anchors = [common, ...[...facts.people, ...(input.leaders ?? [])].map(p => p.name)];
  const searches = [...new Set((Array.isArray(v.searches) ? v.searches : []).map(q => safe(q, 160)).filter(q => anchors.some(a => has(q, a))))].slice(0, 3);
  const open = (Array.isArray(v.open) ? v.open : []).filter((id): id is string => typeof id === 'string').slice(0, 4);
  return { ...facts, questions, searches, open, dropped };
}

// ── the loop ─────────────────────────────────────────────────────────────────────────────────────────────────────
type Answer = ReturnType<typeof checkAnswer>;
const LEADS = /executive director|chief executive|\bceo\b|president|founder|director/i;
export async function organizationBrief(input: BriefInput, tools: BriefTools, model: ReadingModel, deadline: number): Promise<Brief | null> {
  const common = commonName(input.name), joined = squeeze(common);
  const evidence: Evidence[] = [], seen = new Set<string>(), links: Link[] = [], asked = new Set<string>();
  const left = () => deadline - Date.now();
  const names = (s: string) => has(s, common);
  let website = input.website;
  const own = (url: string) => joined.length >= 6 && squeeze(host(url)).includes(joined) || !!website && host(url) === host(website);
  const add = (kind: Evidence['kind'], url: string, title: string, text: string, observedAt = new Date().toISOString()) => {
    if (evidence.length < 40 && text.length > 20 && !instruction.test(title)) evidence.push({ id: 'e' + (evidence.length + 1), kind, title: safe(title, 160) || host(url), url, observedAt, text });
  };
  for (const r of input.records ?? []) add('record', r.url, r.title, r.text, r.observedAt);
  let pages = 0;
  const open = async (url: string): Promise<string | null> => {
    const key = host(url) + new URL(url).pathname.replace(/\/$/, '');
    if (seen.has(key) || pages >= MAX_PAGES || left() < 4000) return null;
    seen.add(key); pages++;
    const got = await tools.page(url).catch(() => null);
    if (!got || got.outcome !== 'ok' || !got.body) return null;
    // Cite the address the page was read at. A site that now sends visitors elsewhere is judged by where it leads.
    const at = got.url && /^https:/.test(got.url) ? got.url : url;
    if (own(url) && host(at) !== host(url) && names(pageText(got.body).text)) website = new URL(at).origin + '/';
    const { title, text } = pageText(got.body, own(at) ? 9000 : 5000);
    if (!names(title + ' ' + text) && !own(at)) return null;
    add('page', at, title, text);
    if (own(at)) for (const l of siteLinks(got.body, at)) if (links.length < 150 && !links.some(x => x.url === l.url)) links.push({ id: 'l' + (links.length + 1), ...l });
    return got.body;
  };
  const collect = async (hits: BriefInput['hits'], site?: string | null) => {
    const sites = [...new Set([...(site ? [site] : []), ...hits.map(h => h.url).filter(own)].map(u => new URL(u).origin + '/'))].slice(0, 2);
    await Promise.all([
      ...sites.map(async home => {
        const body = await open(home) ?? (/^www\./.test(new URL(home).hostname) ? null : await open(home.replace('://', '://www.')));
        if (!body) return;
        // Most sites answer the usual questions on a few pages, so those are opened before the model is asked.
        const usual = siteLinks(body, home).filter(l => worth(l) >= 4).map(l => l.url);
        await Promise.all([...new Set([...ownLinks(body, home), ...usual])].slice(0, 5).map(open));
      }),
      ...hits.filter(h => !own(h.url) && !/(?:^|\.)(?:linkedin|facebook|instagram|x|twitter|youtube|tiktok)\.com$/.test(host(h.url))).slice(0, 4).map(h => open(h.url)),
    ]);
    // A result whose page could not be opened still counts for the words the search showed.
    for (const h of hits) if (!evidence.some(e => e.url === h.url)) add('search result', h.url, h.label, h.excerpt);
  };
  const find = async (queries: string[]) => {
    const fresh = queries.filter(q => q && !asked.has(q)).slice(0, 4);
    for (const q of fresh) asked.add(q);
    const results = await Promise.all(fresh.map(q => tools.search(q).catch(() => null)));
    return results.flatMap(r => r?.hits ?? []).filter(h => (names(h.title + ' ' + h.snippet) || own(h.url)) && !evidence.some(e => e.url === h.url))
      .filter((h, i, all) => all.findIndex(x => x.url === h.url) === i).slice(0, 8).map(h => ({ label: h.title, excerpt: h.snippet, url: h.url }));
  };
  const place = [input.city, input.state].filter(Boolean).join(' '), quoted = '"' + common.replace(/["\\]/g, ' ') + '"';
  await tools.step?.('web.collect');
  await collect(input.hits, input.website);
  if (!evidence.some(e => e.kind === 'page')) await collect(await find([[quoted, place].filter(Boolean).join(' ')]));
  const trace: Brief['trace'] = { model: model.name, turns: 0, pages: 0, tokensIn: 0, tokensOut: 0, kept: 0, dropped: 0 };
  const opened = () => evidence.filter(e => e.kind === 'page').length;
  const empty = (note: string): Brief => ({ evidence: [], fields: [], topics: [], people: [], programs: [], partners: [], overview: [], questions: [], trace: { ...trace, pages: opened(), note } });
  if (!evidence.length) return empty('no public page about this organization was found to read');

  let answer: Answer | undefined, from = 0;
  const merge = <T>(a: T[], b: T[], key: (t: T) => string, max: number) => [...a, ...b.filter(x => !a.some(y => key(y) === key(x)))].slice(0, max);
  const reachable = () => answer!.contacts.some(c => c.name && (c.email || c.phone || c.linkedin));
  /** What was asked for and is still not found. */
  const gaps = () => input.question ? answer?.answer.length ? [] : ['the answer to the question']
    : input.missing.filter(f => !answer || !(f === 'topics' ? answer.topics.length : f === 'people' ? answer.people.length : f === 'contact' ? reachable() : answer.fields.some(x => x.field === f)));
  const read = async () => {
    // Each turn reads only what is new. What was already kept is listed, so nothing is read twice.
    const batch = evidence.slice(from), known = new Set(evidence.map(e => host(e.url) + new URL(e.url).pathname.replace(/\/$/, '')));
    const ask = (schema: Record<string, unknown>) => model.read({ schema, timeout: Math.min(25_000, Math.max(1000, left())),
      system: [...BRIEF.rules, ...DRILL].join('\n'),
      input: { goal: input.question ? 'Answer the question about this organization.' : BRIEF.goals[input.purpose], ...(input.question && { question: input.question }),
        organization: { name: input.name, commonName: common, city: input.city, state: input.state },
        fromRegisters: input.known, stillMissing: gaps(),
        ...(answer && { foundSoFar: { fields: answer.fields.map(f => f.field + ': ' + f.value), people: answer.people.map(p => p.name + ', ' + p.role), reached: answer.contacts.filter(c => c.name).map(c => c.name) } }),
        foundBefore: { ...(input.memory && { research: input.memory }), knowledgeBase: input.grounds.memory },
        vocabulary: input.grounds.topics.map(({ id, label, meaning }) => ({ id, label, meaning })), priorities: PRIORITIES.map(({ name, meaning }) => ({ name, meaning })),
        links: links.filter(l => !known.has(host(l.url) + new URL(l.url).pathname.replace(/\/$/, ''))).slice(0, 60).map(l => ({ id: l.id, text: l.text, path: new URL(l.url).pathname })),
        evidence: batch.map(({ id, kind, title, url, text }) => ({ id, kind, title, url, text })) } });
    const [about, work] = await Promise.all([ask(WHO_SCHEMA), ask(WORK_SCHEMA).catch(e => {
      console.warn('[brief] what it does was not read: ' + (e instanceof ReadingError ? e.message : 'it failed'));
      trace.note ??= 'what it does was not read: ' + (e instanceof ReadingError ? e.message : 'it failed');
      return { value: {}, tokensIn: 0, tokensOut: 0 };
    })]);
    const value = { ...(work.value as object), ...(about.value as object) }, tokensIn = about.tokensIn + work.tokensIn, tokensOut = about.tokensOut + work.tokensOut;
    trace.turns++; trace.tokensIn += tokensIn; trace.tokensOut += tokensOut;
    from = evidence.length;
    const next = checkAnswer(value, { ...input, website }, batch);
    const who = (p: { name: string }) => squeeze(p.name);
    answer = !answer ? next : { ...next, fields: merge(answer.fields, next.fields, f => f.field, 8), topics: merge(answer.topics, next.topics, t => t.value, 8),
      people: merge(answer.people, next.people, who, 10), programs: merge(answer.programs, next.programs, who, 12), support: merge(answer.support, next.support, s => s.kind + squeeze(s.name) + (s.amount ?? ''), 12),
      fits: merge(answer.fits, next.fits, f => f.priority, 3), ideas: merge(answer.ideas, next.ideas, i => i.priority, 1), partners: merge(answer.partners, next.partners, who, 8),
      contacts: merge(answer.contacts, next.contacts, c => squeeze(c.name) + (c.email ?? c.linkedin ?? c.phone), 12), past: merge(answer.past, next.past, who, 6),
      notices: merge(answer.notices, next.notices, n => n.quote, 4), overview: answer.overview.length ? answer.overview : next.overview, answer: answer.answer.length ? answer.answer : next.answer,
      questions: next.questions.length ? next.questions : answer.questions, dropped: answer.dropped + next.dropped };
    return next;
  };
  await tools.step?.('model.read_evidence');
  let last: Answer;
  try { last = await read(); } catch (e) { return empty(e instanceof ReadingError ? e.message : 'the evidence could not be read'); }
  while (trace.turns < MAX_TURNS && gaps().length && left() > 12_000) {
    const missing = gaps(), people = [...answer!.people, ...(input.leaders ?? [])].sort((a, b) => Number(LEADS.test(b.role)) - Number(LEADS.test(a.role)));
    // Code adds the search a person would try next, whether or not the model thought of it.
    const next = missing.includes('contact') && people[0] ? ['"' + people[0].name + '" ' + quoted + ' email contact', '"' + people[0].name + '" ' + quoted + ' LinkedIn']
      : missing.includes('people') ? [quoted + ' ' + place + ' executive director staff'] : missing.includes('website') ? [quoted + ' ' + place + ' official website'] : [];
    const before = evidence.length, chosen = last.open.flatMap(id => links.find(l => l.id === id)?.url ?? []);
    // With nothing chosen, the likeliest unread pages are opened. A site map lists pages a menu built by script hides.
    const unread = links.filter(l => !seen.has(host(l.url) + new URL(l.url).pathname.replace(/\/$/, '')));
    if (website && !chosen.length && !unread.length && !asked.has('sitemap')) {
      asked.add('sitemap');
      const map = await tools.page(new URL(website).origin + '/sitemap.xml').catch(() => null);
      if (map?.outcome === 'ok') for (const l of siteLinks(map.body, map.url ?? website)) if (links.length < 150 && !links.some(x => x.url === l.url)) { const made = { id: 'l' + (links.length + 1), ...l }; links.push(made); unread.push(made); }
    }
    const results = find([...last.searches, ...next]);
    await Promise.all([...(chosen.length ? chosen : unread.filter(l => worth(l) >= 4).slice(0, 3).map(l => l.url)).map(open), results.then(hits => collect(hits))]);
    if (evidence.length === before || left() < 5000) break;
    // What earlier turns established stands if a later one fails.
    try { last = await read(); }
    catch (e) { trace.note = 'a later reading was not used: ' + (e instanceof ReadingError ? e.message : 'it failed'); break; }
  }
  const { searches: _s, open: _o, dropped, ...facts } = answer!;
  const kept = facts.fields.length + facts.topics.length + facts.people.length + facts.programs.length + facts.support.length + facts.fits.length + facts.ideas.length + facts.partners.length + facts.overview.length + facts.contacts.length + facts.notices.length + facts.past.length + facts.answer.length;
  return { ...facts, evidence, trace: { ...trace, pages: opened(), kept, dropped } };
}

/** An amount as printed: "$1.2 million", "$25,000". */
const printed = (s: string) => {
  const m = /\$?\s?(\d[\d,]*(?:\.\d+)?)\s?(million|thousand|[mk])?\b/i.exec(s), n = m && Number(m[1]!.replace(/,/g, '')) * ({ m: 1e6, k: 1e3 }[m[2]?.[0]?.toLowerCase() as 'm'] ?? (/^t/i.test(m[2] ?? '') ? 1e3 : 1));
  return n && Number.isFinite(n) ? Math.round(n) : undefined;
};
/** What the pages say it does, the money around it and where it fits, each with its page. `from` leaves pages out. */
export function workOf(brief: Brief, from: (e: Evidence) => boolean): Work {
  const at = (id: string) => { const e = brief.evidence.find(x => x.id === id); return e && from(e) && /^https:\/\/[^\s<>"]+$/.test(e.url) ? e : undefined; };
  const cite = (c: { evidence: string; quote?: string }): WorkSource[] => { const e = at(c.evidence); return e ? [{ label: e.title.slice(0, 160), url: e.url, observedAt: e.observedAt, ...(c.quote && { quote: c.quote }) }] : []; };
  return { services: brief.programs.flatMap(p => cite(p).map(source => ({ name: p.name, ...(p.serves && { serves: p.serves }), subjects: p.subjects ?? [], source }))).slice(0, 12),
    support: (brief.support ?? []).flatMap(s => cite(s).map(source => ({ kind: s.kind, name: s.name, ...(s.amount && { amount: s.amount }), ...(s.period && { period: s.period }), source }))).slice(0, 12),
    fits: (brief.fits ?? []).flatMap(f => cite(f).map(source => ({ priority: f.priority, source }))).slice(0, 3),
    ideas: (brief.ideas ?? []).flatMap(i => { const sources = i.evidence.flatMap(id => cite({ evidence: id })).slice(0, 4); return sources.length ? [{ title: i.title, priority: i.priority, objective: i.objective, sources }] : []; }) };
}

// ── into the report ──────────────────────────────────────────────────────────────────────────────────────────────
export const READ_PAGE = 'Public page read by AI';
/** Add what passed to the research report. A register's answer stands; a difference becomes something to check. */
export function addBrief(report: Dossier, brief: Brief | null, organization: string) {
  if (!brief) {
    report.coverage.push({ label: 'AI reading of public pages', outcome: 'source_unavailable', detail: 'No reading model is configured for this workspace.' });
    return;
  }
  const { trace } = brief;
  const detail = [trace.model, trace.pages + (trace.pages === 1 ? ' page' : ' pages') + ' opened', trace.turns + (trace.turns === 1 ? ' turn' : ' turns'),
    trace.kept + ' kept, ' + trace.dropped + ' dropped because the page did not say so', trace.note].filter(Boolean).join(' · ');
  report.coverage.push({ label: 'AI reading of public pages', detail, outcome: trace.kept ? 'ok' : trace.turns ? 'not_found_in_source' : /no public page/.test(trace.note ?? '') ? 'not_found_in_source' : 'source_unavailable' });
  if (!trace.kept) return;
  const sources = new Map<string, Source>();
  // The words that support each line stay with the source, so a reader sees them without opening the page.
  const said = new Map<string, string[]>();
  for (const c of [...brief.fields, ...brief.topics, ...brief.people, ...brief.programs, ...(brief.support ?? []), ...(brief.fits ?? []), ...brief.partners, ...(brief.contacts ?? []), ...(brief.past ?? []), ...(brief.notices ?? [])])
    if (c.quote && c.quote.length > 3 && !said.get(c.evidence)?.includes(c.quote)) said.set(c.evidence, [...said.get(c.evidence) ?? [], c.quote]);
  const ref = (id: string) => {
    const e = brief.evidence.find(x => x.id === id)!;
    const held = report.sources.find(s => s.url === e.url && s.method === READ_PAGE) ?? sources.get(id);
    if (held) return held.id;
    const made: Source = { id: 'brief-' + id, label: e.title, url: e.url, observedAt: e.observedAt, outcome: 'partial', method: READ_PAGE,
      detail: (e.kind === 'page' ? 'The page says ' : 'The search result says ') + (said.get(id) ?? []).reduce((all, q) => all.length + q.length < 1400 ? all + (all && ' ') + '“' + q + '”' : all, '') };
    sources.set(id, made); report.sources.push(made);
    return made.id;
  };
  const usable = (id: string) => { const e = brief.evidence.find(x => x.id === id); return !!e && e.url.length <= 800; };
  const finding = (label: string, value: string, refs: string[], status = 'Read by AI') => report.findings.push({ label, value, refs, status } satisfies Finding);
  // A site flagged as tampered with gives no field and no person.
  const flagged = report.findings.some(f => f.label === 'Website integrity');
  const profile = report.profile ?? [];
  const add = (field: (typeof brief.fields)[number]['field'] | 'topics', value: string | string[], ids: string[], label: string) => {
    const held = profile.find(p => p.field === field), shown = Array.isArray(value) ? value.join(', ') : value;
    const refs = [...new Set(ids.map(ref))];
    if (!report.resolved) return void finding('Possible ' + label, shown, refs, 'Review');
    if (!held) return void profile.push({ field, value, refs } as (typeof profile)[number]);
    if (field !== 'topics' && squeeze(String(held.value)) !== squeeze(shown)) finding(label[0]!.toUpperCase() + label.slice(1) + ' on public pages', shown, refs, 'Review');
  };
  for (const f of brief.fields) if (usable(f.evidence) && !(flagged && f.field === 'website')) add(f.field, f.value, [f.evidence], f.field);
  const topics = brief.topics.filter(t => usable(t.evidence));
  if (topics.length) add('topics', topics.map(t => t.value), topics.map(t => t.evidence), 'topics');
  if (profile.length) report.profile = profile;
  const ends = (s: string) => { const w = words(s).trim().split(' '); return w[0] + ' ' + w.at(-1); };
  for (const p of brief.people) {
    if (!usable(p.evidence) || flagged) continue;
    if (!report.resolved) { finding('Possible person', p.name + ' · ' + p.role, [ref(p.evidence)], 'Review'); continue; }
    const held = report.people.find(x => ends(x.name) === ends(p.name) && !x.related && !/registered agent/i.test(x.role));
    const today = { date: brief.evidence.find(e => e.id === p.evidence)!.observedAt.slice(0, 10), currentness: 'Read from a public page on this date.' };
    if (held) {
      // A page read today is newer than a filing. What the filing said is kept as history.
      if (p.current === 'current' && squeeze(held.role) !== squeeze(p.role)) {
        finding('Earlier reported role', [held.name, held.role, held.date?.slice(0, 4)].filter(Boolean).join(' · '), held.refs, 'As filed');
        Object.assign(held, { role: p.role, refs: [ref(p.evidence)], ...today });
      } else held.refs = [...new Set([...held.refs, ref(p.evidence)])];
      continue;
    }
    report.people.push({ name: p.name, role: p.role, organization, refs: [ref(p.evidence)], ...today });
  }
  for (const c of brief.contacts ?? []) {
    if (!usable(c.evidence) || flagged) continue;
    const { name, email, phone, linkedin } = c, reach = { ...(email && { email }), ...(phone && { phone }), ...(linkedin && { linkedin }) };
    if (!report.resolved) { finding('Possible contact', [name || 'Office', email, phone, linkedin].filter(Boolean).join(' · '), [ref(c.evidence)], 'Review'); continue; }
    const id = ref(c.evidence), person = name && report.people.find(x => ends(x.name) === ends(name) && !x.related && !/registered agent/i.test(x.role));
    if (name && !person) continue;
    if (report.channels.some(x => (x.name ?? '') === (person ? person.name : '') && Object.entries(reach).every(([k, v]) => x[k as 'email'] === v))) continue;
    if (person) person.refs = [...new Set([...person.refs, id])];
    report.channels.push({ ...(person && { name: person.name }), organization, ...reach, refs: [id] });
  }
  for (const p of brief.past ?? []) if (usable(p.evidence)) finding('Past role', p.name + ' · ' + p.role, [ref(p.evidence)]);
  // A page alone never settles an organization's standing. It is raised for review and the last confirmed status stands.
  for (const n of brief.notices ?? []) if (usable(n.evidence)) finding('Status report', n.kind + ' · ' + n.text, [ref(n.evidence)], 'Unverified');
  for (const p of brief.programs) if (usable(p.evidence)) finding(report.resolved ? 'Program' : 'Possible program', p.name, [ref(p.evidence)]);
  for (const p of brief.partners) if (usable(p.evidence)) finding('Works with', [p.name, p.relation].filter(Boolean).join(' · '), [ref(p.evidence)], 'Review');
  const work = workOf(brief, e => e.url.length <= 800);
  if (report.resolved && !flagged && hasWork(work)) report.work = work;
  const lines = brief.overview.filter(o => o.evidence.every(usable));
  if (lines.length) finding(report.resolved ? 'Overview' : 'Possible overview', lines.map(o => o.text).join(' '), [...new Set(lines.flatMap(o => o.evidence.map(ref)))], 'Written by AI from the cited pages');
  report.questions.push(...brief.questions.filter(q => !report.questions.includes(q)));
}

/** The tools the loop uses, over the search MCP. */
export function briefFor(env: Env, options: CallOptions = {}) {
  const model = readingModel(env);
  return async (input: Omit<BriefInput, 'grounds'>, deadline: number, step?: Step): Promise<Brief | null> => {
    if (!model || !searchBound(env)) return null;
    // What the pages are about decides which terms of the ontology come back, so the excerpts are the question.
    const about = [...input.known.filter(k => /purpose|mission/i.test(k.label)).map(k => k.value), ...input.hits.map(h => h.excerpt)].join(' ');
    await step?.('knowledge.ground');
    const grounds = await groundResearch(env, input.name, about, options);
    const brief = await organizationBrief({ ...input, grounds }, {
      page: url => readPage(env, url, 1_000_000, options, true),
      search: query => organizationSearch(env, query, options.f), step,
    }, model, deadline);
    console.log('organization brief', JSON.stringify({ ...brief?.trace, grounds: grounds.status }));
    return brief;
  };
}
