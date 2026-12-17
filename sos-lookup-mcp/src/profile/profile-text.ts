// Reads what a vetter pastes about one organization: a profile another assistant wrote, an email, a web page.
// The browser and the Update organization sequence share these rules. Nothing here sends or stores the text. Every value it returns is written in the text. A vetter reviews each one
// before it reaches the record, so a missed detail costs a few keystrokes and a guess is never offered.
import { linkedinProfile, workEmail } from './contact-options';
import { organizationSiteUrl, sitePlatforms } from './organization-sites';
import { commonName } from './organization-research';

const STATES = Object.fromEntries(('Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,'
  + 'Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,'
  + 'New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,'
  + 'Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY').split(',').map(s => [s.slice(0, -3).toLowerCase(), s.slice(-2)]));
export const NAME = "\\p{Lu}[\\p{L}'’-]+(?: \\p{Lu}\\.?)?(?: (?:de|van|von|la|del))?(?: \\p{Lu}[\\p{L}'’-]+){1,2}";
const ROLE = '(?:Co-?founder|Founder|Chief Executive Officer|CEO|Executive Director|President|Program Director|Director of Programs|Board Chair|Managing Director|Owner)';
export const isName = (s: string) => new RegExp('^' + NAME + '$', 'u').test(s) && s.length <= 80 && !/\b(?:LLC|Inc|Foundation|Center|Coalition|University|Studio|Group|Board|Team|Program|Street|Avenue)\b/.test(s);
const squeeze = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface TextPerson { name: string; role: string; email: string; phone: string; linkedin: string }
export interface ProfileText { mentions: boolean; fields: { field: string; value: string }[]; sites: { platform: string; url: string }[]; people: TextPerson[] }

export function readProfileText(pasted: unknown, organization: string): ProfileText {
  const text = String(pasted ?? '').slice(0, 40000).replace(/\r/g, '').replace(/\*\*|__|^#+ /gm, '').replace(/[​﻿]/g, '').replace(/ /g, ' ');
  const lines = text.split('\n').map(l => l.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean);
  const short = commonName(organization).trim();
  const mentions = squeeze(short).length > 2 && squeeze(text).includes(squeeze(short));
  // "Website: example.org", or the label on a line of its own with the value on the next.
  const labelled = (names: string) => {
    const at = new RegExp('^(?:' + names + ')\\s*(?:[:|\\t–—]\\s*(.+))?$', 'i');
    for (let i = 0; i < lines.length; i++) {
      const found = at.exec(lines[i]);
      if (found && (found[1] || lines[i + 1])) return (found[1] ?? lines[i + 1]!).trim();
    }
    return '';
  };
  const fields: ProfileText['fields'] = [], put = (field: string, value: string | null | undefined | false) => { if (value && !fields.some(f => f.field === field)) fields.push({ field, value }); };

  // ── Addresses on the web. An email's domain is not a website.
  const addresses = [...text.matchAll(/(?<![@\w.-])(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24})(\/[A-Za-z0-9_@./~-]*)?(?![\w@])/gi)]
    .filter(m => /^https?:/i.test(m[0]) || /\.(?:com|org|net|edu|gov|us|co|io|dev|info|church|foundation|ngo|ai|app|me|world|community|care|help|life)$/i.test(m[1]))
    .map(m => ({ host: m[1].toLowerCase(), url: 'https://' + m[1].toLowerCase() + (m[2] ?? '').replace(/[.]+$/, '') }));
  const sites: ProfileText['sites'] = [];
  for (const { url } of addresses) for (const platform of sitePlatforms) {
    if (platform === 'Website' || platform === 'Other') continue;
    const link = organizationSiteUrl(platform, url.replace('://www.', '://'));
    if (link && !sites.some(s => s.platform === platform)) sites.push({ platform, url: link });
  }
  const home = (value: string) => {
    const found = /((?:[a-z0-9-]+\.)+[a-z]{2,24})(\/[A-Za-z0-9_@./~-]*)?/i.exec(value);
    return found && organizationSiteUrl('Website', 'https://' + found[1].toLowerCase() + (found[2] ?? '/'));
  };
  // Without a label, only an address that carries the organization's own name.
  const own = addresses.find(a => squeeze(short).length > 3 && squeeze(a.host.replace(/^www\./, '')).startsWith(squeeze(short)));
  put('website', home(labelled('(?:official )?(?:website|web ?site|homepage|url|web)')) || own && organizationSiteUrl('Website', 'https://' + own.host + '/'));

  // ── Purpose: its own label, or the first paragraph that says what the organization is or does.
  const about = new RegExp('^(?:the )?' + escape(short) + '[^.!?]{0,40}? (?:is|are|was|provides?|helps?|works?|offers?|builds?|develops?|serves?|supports?|exists?|equips?|trains?|partners?)\\b', 'i');
  let mission = labelled('(?:our )?mission(?: statement)?|purpose|about(?: us)?|what (?:they|we|it) do(?:es)?');
  if (mission.length < 30) mission = lines.find(l => about.test(l) && l.length >= 40 && !l.endsWith('?')) ?? '';
  mission = mission.replace(/\s*\[\d+\]|\s*【[^】]*】/g, '');
  if (mission.length > 600) {
    const sentences = mission.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [];
    mission = '';
    for (const s of sentences) { if ((mission + s).length > 600) break; mission += s; }
  }
  put('mission', mission.trim());

  const topics = labelled('topics?|focus areas?|primary focus|industry|causes?|program areas?|areas? of (?:focus|work)').replace(/[.]$/, '')
    .split(/[,;|·]| and | & /).map(t => t.trim().toLowerCase()).filter(t => t.length > 2 && t.length <= 40 && t.split(' ').length <= 5);
  put('topics', [...new Set(topics)].slice(0, 8).join(', '));

  // ── Place. "City, State" with a real state, from a label first.
  const place = (value: string) => {
    for (const m of value.matchAll(/(\p{Lu}[\p{L}.'’-]+(?: \p{Lu}[\p{L}.'’-]+){0,2}),\s*([A-Z]{2}\b|\p{Lu}\p{L}+(?: \p{Lu}\p{L}+)?)/gu)) {
      const state = Object.values(STATES).includes(m[2]) ? m[2] : STATES[m[2].toLowerCase()] ?? STATES[m[2].split(' ')[0].toLowerCase()];
      if (state) return { city: m[1], state };
    }
  };
  const based = /\b(?:based|located|headquartered|headquarters|office) (?:in|is in)\s+([^.;\n]{3,60})/i.exec(text)?.[1] ?? '';
  const where = place(labelled('location|headquarters|based in|city|address|office')) ?? place(based);
  if (where) { put('city', where.city.replace(/^.*\d\s+/, '')); put('state', where.state); }

  const ein = /\b(?:EIN|Tax ID|Employer Identification Number)\b[^\d\n]{0,30}\n?\s*(\d{2}-?\d{7})\b/i.exec(text)?.[1];
  if (ein) put('ein', ein.replace(/^(\d\d)-?/, '$1-'));
  // A Colorado business ID has eleven digits and begins with the year it was filed.
  const registered = /\bcolorado\b[^\d\n]{0,60}\n?\s*((?:19|20)\d{9})\b/i.exec(text)?.[1];
  if (registered) put('registration', 'RA000599:' + registered);

  // ── People. A role counts only beside a name.
  const people: TextPerson[] = [];
  const person = (name: string, role: string) => {
    name = name.trim().replace(/[.,]$/, '');
    if (!isName(name) || squeeze(name) === squeeze(short)) return;
    const known = people.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (known) { if (!known.role) known.role = role; return; }
    if (people.length < 8) people.push({ name, role, email: '', phone: '', linkedin: '' });
  };
  const title = (r: string) => r.replace(/^./, c => c.toUpperCase());
  lines.forEach((l, i) => {
    const label = new RegExp('^(' + ROLE + '|Primary contact|Contact(?: person)?)\\s*(?:[:|\\t–—]\\s*(.+))?$', 'i').exec(l);
    if (label) person((label[2] ?? lines[i + 1] ?? '').split(/[,(|]/)[0], /contact/i.test(label[1]) ? '' : title(label[1]));
  });
  for (const m of text.matchAll(new RegExp('\\bfounded by (' + NAME + ')', 'gu'))) person(m[1], 'Founder');
  for (const m of text.matchAll(new RegExp('(' + NAME + ')(?:,| [–—-]| is(?: the)?| \\()\\s*(' + ROLE + ')\\b', 'gu'))) person(m[1], m[2]);
  for (const m of text.matchAll(new RegExp('\\b(' + ROLE + '),? (' + NAME + ')', 'gu'))) person(m[2], m[1]);

  // An address goes to a person only when it carries their name. Any other is the office's.
  const emails = [...new Set([...text.matchAll(/[a-z0-9._+'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi)].map(m => m[0].replace(/[.']+$/, '').toLowerCase()))].filter(workEmail).slice(0, 8);
  const office = { name: '', role: 'Organization office', email: '', phone: '', linkedin: '' };
  for (const email of emails) {
    const box = squeeze(email.split('@')[0]);
    const whose = people.filter(p => { const w = p.name.toLowerCase().split(' ').map(squeeze); return box.includes(w.at(-1) ?? '') && (w.at(-1) ?? '').length > 2 || box === w[0]; });
    if (whose.length === 1) whose[0].email ||= email; else office.email ||= email;
  }
  const profiles = addresses.map(a => a.url.replace('://linkedin', '://www.linkedin')).filter(linkedinProfile);
  for (const url of profiles) {
    const slug = squeeze(url.split('/in/')[1]), whose = people.filter(p => slug.includes(squeeze(p.name.split(' ').at(-1) ?? '')));
    if (whose.length === 1) whose[0].linkedin ||= url;
  }
  const phones = [...new Set([...text.matchAll(/(?<![\d-])(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?!\d)/g)].map(m => m[0].trim()))];
  if (phones.length === 1) (people.length === 1 && people[0].email ? people[0] : office).phone = phones[0];
  if (office.email || office.phone) people.push(office);
  return { mentions, fields, sites, people };
}
