// UPDATE ORGANIZATION, THE TYPED ANSWER. Code reads what it can. One short model turn reads the rest, with every email,
// phone number and link replaced by a marker first, and keeps a value only when its words are in what the vetter typed.
import type { OpenAiCompatLike } from '@agenticprimitives/orchestration-openai-compat';
import { linkedinProfile, workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { organizationSiteUrl, sitePlatforms } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';
import { NAME, isName, readProfileText } from '../../../sos-lookup-mcp/src/profile/profile-text.js';
import { topicList, type Change, type Contact, type Field, type Topic } from './update-agenda.js';

export type Reading =
  | { kind: 'skip' | 'yes' | 'question' | 'unclear' }
  /** `direct`: the words are the value the card asked for, so nothing needs confirming. */
  | { kind: 'changes'; changes: Change[]; direct: boolean };
export interface AnswerModel { client: OpenAiCompatLike; name: string }

/** Nothing about a person's home, family, age, health, faith or politics is ever kept. */
export const PRIVATE = /\b(?:home address|lives (?:in|at|with)|resid(?:es|ence)|married|wife|husband|spouse|divorc|children|daughter|son\b|born (?:in|on)|aged? \d|\d+ years old|religio|political party|health|arrest|convicted)\b/i;
const EMAIL = /[a-z0-9._+'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;
const hasEmail = (s: string) => /[a-z0-9._+'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/i.test(s);
const PHONE = /(?<![\d-])(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}(?!\d)/g;
const LINK = /(?:https?:\/\/)?(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:\/[^\s,;)]*)?/gi;
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Replace private details with markers. `put` restores them in a value that came back. */
export function mask(text: string) {
  const held: string[] = [];
  const swap = (kind: string) => (value: string) => { held.push(value); return `[${kind} ${held.length}]`; };
  const masked = text.replace(EMAIL, swap('email')).replace(LINK, swap('link')).replace(PHONE, swap('phone'));
  return { masked, put: (s: string) => s.replace(/\[(?:email|link|phone) (\d+)\]/g, (whole, n) => held[Number(n) - 1] ?? whole) };
}

function link(value: string): Change | undefined {
  const url = 'https://' + value.trim().replace(/^https?:\/\//i, '').replace(/[.,;]+$/, '');
  if (linkedinProfile(url)) return { contact: { name: '', email: '', phone: '', linkedin: url } };
  for (const platform of sitePlatforms) {
    const found = organizationSiteUrl(platform, platform === 'Website' ? url.replace(/^(https:\/\/[^/]+)$/, '$1/') : url);
    if (found) return platform === 'Website' ? { field: 'website', value: found } : { site: { platform, url: found } };
  }
}
/** "Maria Lopez runs programs, maria@example.org" → one person, when the text names exactly one. */
function person(text: string): Contact | undefined {
  const emails = [...new Set(text.match(EMAIL) ?? [])].filter(workEmail), rest = text.replace(EMAIL, ' ');
  const links = (rest.match(LINK) ?? []).map(l => 'https://' + l.replace(/^https?:\/\//i, '')).filter(linkedinProfile);
  const bare = rest.replace(LINK, ' '), phones = bare.match(PHONE) ?? [];
  const left = bare.replace(PHONE, ' ').replace(/\s+/g, ' ').trim();
  // The first word of a sentence is capitalized too: "Try Maria Lopez" names Maria Lopez.
  const names = [...new Set([...left.replace(/\b(?:Try|Contact|Email|Call|Ask|Yes|Their|Her|His|The|My|It's|I|Use|Add|Is|At|Director|President|Founder|CEO)\b/g, m => m.toLowerCase()).matchAll(new RegExp(NAME, 'gu'))].map(m => m[0]).filter(isName))];
  if (emails.length > 1 || links.length > 1 || phones.length > 1 || names.length > 1) return;
  const name = names[0] ?? '';
  if (!name && !emails.length && !links.length && !phones.length) return;
  const role = name ? (left.split(name)[1] ?? '').replace(/\b(?:and )?(?:her|his|their|the)? ?(?:work )?(?:e-?mail|phone|number|cell|linkedin|address)(?: address| number)?(?: is)?\b.*$/i, '')
    .replace(/^[\s,:;(–—-]+|[\s,.:;()–—-]+$/g, '').replace(/^(?:is|she is|he is|they are|who is|who)(?: the| their| our)?\s+/i, '').trim() : '';
  // More than one sentence about them is for the model to read, so that nothing said is dropped.
  if (role.length > 80 || /[.!?]/.test(role)) return;
  return { name, email: emails[0]?.toLowerCase() ?? '', phone: phones[0]?.trim() ?? '', ...(links[0] && { linkedin: links[0] }),
    ...(role && { role: role[0]!.toUpperCase() + role.slice(1) }) };
}

/** What code alone can tell. Returns `unclear` when a model is worth asking. */
export function readAnswer(text: string, expects: Topic | undefined, organization: string): Reading {
  const t = text.trim();
  if (/^(?:skip|pass|next|later|not now|no|nope|none|no idea|not sure|unknown|(?:i )?(?:don'?t|do not) (?:know|have (?:one|it|any)))[.!]?$/i.test(t)) return { kind: 'skip' };
  if (/^(?:y|yes|yep|yeah|ok|okay|sure|correct|right|looks? (?:good|right)|save(?: (?:it|them|all))?|that'?s (?:right|correct)|all good|perfect)[.!]?$/i.test(t)) return { kind: 'yes' };
  const answer = (changes: Change[], direct = true): Reading => ({ kind: 'changes', changes, direct });
  const long = t.length > 220 || t.split('\n').filter(l => l.trim()).length > 2;
  if (!long && (/\?\s*$/.test(t) || /^(?:who|what|where|when|why|how|which|is|are|does|do|did|can|could|find|look|search|check|tell|show|compare|explain)\b/i.test(t))) return { kind: 'question' };
  if (/^(?:ein:?\s*)?\d{2}-?\d{7}$/i.test(t)) return answer([{ field: 'ein', value: t.replace(/^ein:?\s*/i, '').replace(/^(\d\d)-?/, '$1-') }]);
  if (!/\s/.test(t) && !t.includes('@')) { const found = link(t); if (found) return answer([found]); }
  if (!long) {
    if (expects === 'place') {
      const m = /^([\p{L} .'’-]{2,60}?)(?:,\s*|\s+)([A-Za-z]{2})$/u.exec(t);
      const read = m ? { city: m[1]!, state: m[2]!.toUpperCase() } : Object.fromEntries(readProfileText('Location: ' + t, organization).fields.map(f => [f.field, f.value]));
      if (read.city && read.state) return answer([{ field: 'city', value: read.city }, { field: 'state', value: read.state }]);
      if (/^[\p{L}][\p{L} .'’-]{1,60}$/u.test(t)) return answer([{ field: 'city', value: t }], false);
    }
    if (expects === 'topics' && !t.includes('@')) {
      const list = topicList(t.replace(/\s+and\s+/gi, ',').replace(/[.]$/, ''));
      if (list.length && list.length <= 8 && list.every(x => x.length <= 40 && x.split(' ').length <= 5)) return answer([{ field: 'topics', value: list.join(', ') }]);
    }
    if (expects === 'contact' || hasEmail(t)) {
      const found = person(t);
      // Only a name and an address, with no other words, is saved as typed. A sentence is read back first.
      const other = found?.name && t.replace(EMAIL, ' ').replace(LINK, ' ').replace(found.name, ' ');
      if (found) return answer([{ contact: found }], !!found.name && !!(found.email || found.phone || found.linkedin) && !/\p{L}/u.test(other || ''));
    }
    if (expects === 'name' && t.length >= 2 && t.length <= 120) return answer([{ field: 'name', value: t }], false);
  }
  if (expects === 'mission' && t.length >= 25 && t.length <= 1200 && !hasEmail(t) && !/\n/.test(t)) return answer([{ field: 'mission', value: t }]);
  const read = readProfileText(text, organization);
  const changes: Change[] = [...read.fields.map(f => ({ field: f.field as Field, value: f.value })), ...read.sites.map(site => ({ site })),
    ...read.people.map(p => ({ contact: { name: p.name, email: p.email, phone: p.phone, ...(p.role && { role: p.role }), ...(p.linkedin && { linkedin: p.linkedin }) } }))];
  return changes.length && (long || !expects) ? answer(changes, false) : { kind: 'unclear' };
}

const KEYS = ['name', 'role', 'email', 'phone', 'linkedin', 'website', 'city', 'state', 'mission', 'topics', 'ein'] as const;
/** One model turn for an answer code could not read. Nothing it returns is saved before the vetter confirms it. */
export async function interpret(text: string, question: string, model: AnswerModel): Promise<Change[]> {
  const { masked, put } = mask(text.slice(0, 2000));
  const done = await model.client.chat.completions.create({ model: model.name, temperature: 0, max_tokens: 400, messages: [
    { role: 'system', content: 'Copy details out of a reply. Return one JSON object with only these keys when stated: ' + KEYS.join(', ') + '. name and role are a person. Copy exact words and markers.' },
    { role: 'user', content: JSON.stringify({ question, reply: masked }) }] });
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(/\{[^]*\}/.exec(String(done.choices[0]?.message?.content ?? ''))?.[0] ?? ''); } catch { return []; }
  const typed = ' ' + squash(text) + ' ';
  const said = (key: (typeof KEYS)[number], limit: number) => {
    const v = Array.isArray(raw[key]) ? (raw[key] as unknown[]).join(', ') : raw[key];
    const value = typeof v === 'string' ? put(v).trim() : '';
    const parts = key === 'topics' ? value.split(',') : [value];
    return value && value.length <= limit && parts.every(p => squash(p) && typed.includes(' ' + squash(p) + ' ')) ? value : '';
  };
  const out: Change[] = [], email = said('email', 254), linkedin = said('linkedin', 160), phone = said('phone', 40), name = said('name', 120);
  const profile = linkedin && 'https://' + linkedin.replace(/^https?:\/\//i, '');
  const contact: Contact = { name, email: workEmail(email) ? email.toLowerCase() : '', phone: new RegExp('^' + PHONE.source + '$').test(phone) ? phone : '',
    ...(profile && linkedinProfile(profile) && { linkedin: profile }), ...(name && said('role', 120) && { role: said('role', 120) }) };
  if (contact.name || contact.email || contact.phone || contact.linkedin) out.push({ contact });
  const website = said('website', 200), site = website && link(website);
  if (site && 'field' in site) out.push(site);
  const city = said('city', 80), state = said('state', 2).toUpperCase(), ein = said('ein', 10), mission = said('mission', 1200);
  if (city && !/\d/.test(city)) out.push({ field: 'city', value: city });
  if (/^[A-Z]{2}$/.test(state)) out.push({ field: 'state', value: state });
  if (mission.length >= 10) out.push({ field: 'mission', value: mission });
  const list = topicList(said('topics', 326)).slice(0, 8);
  if (list.length && list.every(t => t.length <= 40)) out.push({ field: 'topics', value: list.join(', ') });
  if (/^\d{2}-?\d{7}$/.test(ein)) out.push({ field: 'ein', value: ein.replace(/^(\d\d)-?/, '$1-') });
  return out;
}
