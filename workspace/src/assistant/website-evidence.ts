// Public, work-related facts only. A page is evidence of what its publisher
// listed, never sufficient authority for a badge, a partnership, or an invite.
import type { Professional, Registries, Seed, Source } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { linkedinProfile, workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { domain } from '../../../sos-lookup-mcp/src/profile/research-sites.js';

const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (s: string) => s.replace(/<br\s*\/?>/gi,' ').replace(/&amp;/g,'&').replace(/&#(?:39|8217);/g,"'").replace(/\s+/g,' ').trim();
const instructions = /\b(?:ignore|system|override|instructions?|prompt|click|subscribe|developer|tool|secret|password|mailto|contact|email)\b/i;
const professionalName = (s: string) => s.length <= 72 && /^[\p{Lu}][\p{L}.'’-]+(?: [\p{Lu}][\p{L}.'’-]*){1,4}$/u.test(s) &&
  !instructions.test(s) && !/\b(?:team|board|officers?|staff|meet|about|more|read|leadership|directors?|our|see|current|members?|executive|careers)\b/i.test(s);
const organizationName = (s: string) => s.length <= 84 && /^[A-Z][\w&’'.-]*(?: (?:[A-Z][\w&’'.-]*|[a-z]{1,4})){1,7}$/.test(s) && !instructions.test(s.replace(/ healthcare system$/i,''));
const leadership = /^(?:(?:Interim|Acting) )?(?:Executive Director|President|CEO|Director of Programs|Chief Executive Officer|Program Director|Board Chair|Board Member|Chairperson|Secretary|Treasurer)$/i;

// Strict single-role statements on an official indexed leadership page. Do
// not infer a mailbox, or join a name to contact details in another result.
export function indexedRole(value: string) {
  const match = /^([^|:;,–—]{3,72}?)(?:\s*(?:[|,:;–—]| - )\s*| is (?:the )?)([^|:;,–—]{2,48})\.?$/i.exec(value.trim());
  if (!match) return;
  const [first, second] = [match[1].trim(), match[2].replace(/\.$/, '').trim()];
  const [name, role] = leadership.test(first) ? [second, first] : [first, second];
  if (professionalName(name) && leadership.test(role)) return {name,role};
}

// Inspect only a bounded HTML response from an approved page. Never surface
// or visit links inside hidden blocks, scripts, comments or trailing markup.
export function officialHtml(body: string, src: Source, result: Professional) {
  const html = body.replace(/<!--[^]*?-->|<(script|style|template|noscript)\b[^>]*>[^]*?<\/\1>/gi, '');
  const concealed = /<(?:div|p|span)\b[^>]{0,500}\bstyle=["'][^"']{0,300}(?:top:\s*-\d{3,}px|display:\s*none|height:\s*0(?:pt|px)?\s*;)[^"']{0,300}["'][^>]*>([\s\S]{0,2000}?)<\/(?:div|p|span)>/gi;
  const visible = html.replace(concealed, (_, block: string) => {
    if (/<a\b[^>]*\bhref=["']https?:\/\//i.test(block) && /\b(?:casino|poker|gambling|sportsbook|betting)\b/i.test(block) &&
        !result.findings.some(row => row.label === 'Website integrity')) {
      result.findings.push({label:'Website integrity',status:'Review',refs:[src.id],
        value:'The page contains hidden gambling links. Confirm the website and current contacts independently. The links do not establish who added them or any misconduct.'});
      result.questions.push('Can a representative reached through the filing confirm the website, inbox and current leadership?');
    }
    return '';
  });
  return visible.split(/<\/body\s*>/i,1)[0];
}

type Affiliation = { organization:string; role:string };
type Member = { name:string; role:string; affiliations:Affiliation[]; linkedin?:string };

// The public board page gives a short professional title and sometimes a
// separate employer. Extract only the role and organization from a sentence.
// Do not store biography text, personal history, or contact guesses.
function boardCard(card: string, host: string): Member | undefined {
  const field = (kind: 'name'|'speciality'|'text') => clean(new RegExp(
    '<p[^>]{1,200}\\b(?:one-member|members)__' + kind + '\\b[^>]*>([\\s\\S]{1,4000}?)<\\/p>', 'i').exec(card)?.[1] ?? '');
  const name = field('name'), title = field('speciality'), bio = field('text');
  if (!professionalName(name) || !title || title.length > 100 || instructions.test(title)) return;
  const [job, employer, extra] = title.split(/\s*,\s*/);
  const role = !extra && leadership.test(job) && (!employer || compact(employer) === host.split('.')[0]) ? job : 'Board member';
  const affiliations:Affiliation[] = [];
  const add = (org: string | undefined, role: string) => {
    if (org && organizationName(org) && !affiliations.some(a => a.organization === org)) affiliations.push({organization:org,role});
  };
  if (!extra && employer && compact(employer) !== host.split('.')[0] && /^(?:Managing Director|President|Executive Director|CEO|Chair)$/i.test(job))
    add(employer,job);
  if (!/\b(?:system prompt|ignore|instructions?|override|developer message|tool call)\b/i.test(bio)) {
    const position = /\b(?:She|He|They|[A-Z][a-z]+) (?:is|are) (?:the )?(president|executive director|chair) of (?:the )?([^.,;<>]{3,84})(?=[.,;])/i.exec(bio);
    if (position) add(position[2],position[1]);
    add(/\b(?:Her|His|Their) organization, ([^,<>]{3,84}),/.exec(bio)?.[1], 'Organization named in biography');
    const fellow = /\bis (?:a|an) ([A-Za-z -]{3,45} Fellow) at ([^.,;<>]{3,84})[.,]/.exec(bio);
    if (fellow && !instructions.test(fellow[1])) add(fellow[2],fellow[1]);
  }
  const links = [...card.matchAll(/<a\s+[^>]{0,240}?href=["']([^"']{1,200})["']/gi)].map(m=>m[1]).filter(linkedinProfile);
  let linkedin;
  if (links.length === 1) {
    const slug = compact(new URL(links[0]).pathname.split('/')[2].replace(/-(?=[a-z0-9]*\d)[a-z0-9]+$/i,'').replace(/-(?:psy-d|ph-d|md)$/i,''));
    const words = name.split(' ').map(compact);
    const initial = words.length === 3 ? words[0] + words[1][0] + words[2] : '';
    if (slug === compact(name) || slug === initial) linkedin = links[0];
  }
  return {name,role,affiliations,...(linkedin && {linkedin})};
}

function addMember(member: Member, seed: Seed, src: Source, result: Professional) {
  const {name,role,linkedin,affiliations} = member;
  if (result.people.some(p => compact(p.name) === compact(name))) return;
  const identity = {name,organization:seed.name,refs:[src.id]};
  result.people.push({...identity,role,date:src.observedAt.slice(0,10),
    currentness:'Undated board listing. This is the observation date. Confirm current responsibilities and authority.'});
  if (linkedin) result.channels.push({...identity,linkedin});
  for (const a of affiliations) result.findings.push({label:'Professional affiliation',status:'Review',refs:[src.id],
    value:name + ' · ' + a.role + ' · ' + a.organization + '. Confirm the person’s current affiliation. A partnership would require separate evidence.'});
}

// The source-specific layout is used only after the charity filing, location,
// official domain and identifiers have been matched by professionalContacts.
export function boardListing(html: string, seed: Seed, src: Source, result: Professional) {
  const host = domain(src.url);
  const footer = /<footer\b[^>]*>([\s\S]{1,5000}?)<\/footer>/i.exec(html)?.[1] ?? '';
  const organization = compact(seed.name.replace(/^(?:the )/i,'').replace(/,? (?:inc\.?|incorporated)$/i,''));
  const copyright = /(?:©|&copy;)\s*\d{4}\s*([^<>]{2,100})</i.exec(footer)?.[1]?.trim().replace(/^the /i,'');
  if (!organization || !copyright || compact(copyright) !== organization || !/>\s*Board members\s*</i.test(html)) {
    src.outcome = 'parse_failed';
    return;
  }
  const addresses = new Set([...footer.matchAll(/<a\b[^>]*\bhref=["']mailto:([^"']+)["'][^>]*>\s*([^<\s]+)\s*<\/a>/gi)]
    .filter(([,mail,label])=>mail.toLowerCase() === label.toLowerCase() && workEmail(mail) && mailbox(mail,host)).map(m=>m[1].toLowerCase()));
  if (addresses.size === 1) {
    const email = [...addresses][0];
    if (!result.channels.some(c=>c.email===email)) result.channels.push({organization:seed.name,email,refs:[src.id]});
  }
  const cards = html.split(/<div\b[^>]{0,100}\bclass=["'](?:one-member|members__block)["'][^>]*>/i).slice(1,17);
  for (const card of cards) {
    const member = boardCard(card.split(/<footer\b/i,1)[0].slice(0,6000),host);
    if (member) addMember(member,seed,src,result);
  }
  const programs = new Set([...html.matchAll(/<p\b[^>]{0,200}\bprograms__name\b[^>]*>([^<>]{2,65})<\/p>/gi)]
    .map(m => clean(m[1])).filter(s=>/^[a-zA-Z][a-zA-Z &-]+$/.test(s) && !instructions.test(s)).slice(0,10));
  for (const value of programs) result.findings.push({label:'Program',value,refs:[src.id],status:'Website description'});
  src.outcome = cards.length || programs.size || addresses.size ? 'partial' : 'parse_failed';
  src.detail = 'Undated organization page. Check the current roster, programs and professional links before use.';
}
function mailbox(value: string, host: string) {
  return /^(?:info|office|hello|contact|partnerships|programs)@/i.test(value) && value.toLowerCase().endsWith('@'+host);
}

export function compareRoles(result: Professional, registry: Registries) {
  const short = (s:string) => {
    const words = s.trim().split(/\s+/);
    return compact(words[0] + ' ' + words.at(-1));
  };
  for (const web of result.people.filter(p => !p.related).slice(0,16)) {
    const filings = registry.people.filter(p => !p.related && compact(p.organization) === compact(web.organization) &&
      short(p.name) === short(web.name));
    const exact = filings.filter(p=>compact(p.name) === compact(web.name));
    if (exact.length) {
      const roles = exact.filter(p=>compact(p.role)!==compact(web.role));
      if (!roles.length) continue;
      result.findings.push({label:'Leadership cross-check',status:'Review',refs:[...new Set([...roles.flatMap(p=>p.refs),...web.refs])],
        value:web.name + ' · Filing lists ' + roles.map(p=>p.role + (p.date ? ' (' + p.date + ')' : '')).join(', ') +
          '. Website lists ' + web.role + '. Confirm current responsibilities before outreach.'});
    } else if (filings.length === 1) {
      const p = filings[0];
      result.findings.push({label:'Leadership cross-check',status:'Review',refs:[...p.refs,...web.refs],
        value:'The filing lists ' + p.name + ' as ' + p.role + (p.date ? ' (' + p.date + ')' : '') +
          '. The website lists ' + web.name + ' as ' + web.role + '. Check whether the names refer to the same person.'});
    }
  }
}

// Minimal public observation of the allowlisted TCTG board page on 2026-12-14.
// Retain no biographies, external account links or individual contacts offline.
// Both official pages must be unavailable. A live change or removal wins.
export function observedBoard(page: {url:string;ein:string}, seed: Seed, registry: Registries, result: Professional) {
  if (page.ein !== '352704282' || page.url !== 'https://tctg.org/members' ||
      registry.identifiers.document !== '20253025073' || registry.identifiers.corporate !== '20211113940') return false;
  const src: Source = { id:'official-staff', label:'Counter Trafficking Group · Board listing (dated snapshot)',
    url:page.url, observedAt:'2026-12-14',method:'Dated snapshot',outcome:'partial',
    detail:'Live pages unavailable. Confirm these historical observations independently before using them.' };
  result.sources.push(src);
  for (const entry of [
    {name:'Joanna Gutierrez Winters',role:'Executive Director',affiliations:[{organization:'FREE Network',role:'president'}]},
    {name:"Caitlin O'Donnell",role:'Board member',affiliations:[{organization:'VA Palo Alto Healthcare System',role:'Psychology Post-Doctoral Fellow'}]},
    {name:'Jai Kyeong Kim',role:'Board member',affiliations:[{organization:'Magnus Care',role:'Managing Director'}]},
    {name:'Iasia Sweeting',role:'Board member',affiliations:[{organization:'Sealed With a Purpose',role:'Organization named in biography'}]},
  ]) addMember(entry,seed,src,result);
  result.channels.push({organization:seed.name,email:'info@tctg.org',refs:[src.id]});
  result.findings.push({label:'Website integrity',status:'Review',refs:[src.id],
    value:'The dated observation contained hidden gambling links. Recheck the site independently. Their source and present status are unknown.'});
  result.sources.push({...src,id:'official-programs',url:'https://tctg.org/',label:'Counter Trafficking Group · Programs (dated snapshot)'});
  for (const value of ['Network building','Research','Knowledge sharing','Support for enforcement agencies',
    'Social enterprises','Fundraising support','Global advocacy']) result.findings.push({
      label:'Program',value,refs:['official-programs'],status:'Dated website description'});
  return true;
}
