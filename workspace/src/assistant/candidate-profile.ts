// Research is reusable before an organization has an account. Keep every
// suggestion tied to specific observations. A topic is an interpretation of
// the filed purpose and a reviewer still chooses whether to use it.
import type { Finding, ResearchField, Registries, Professional } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { organizationSiteUrl } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';
import { filedSite } from '../../../sos-lookup-mcp/src/profile/research-sites.js';

const topicRules: [string, RegExp][] = [
  ['human trafficking', /\b(anti[ -]?trafficking|human trafficking|counter[ -]trafficking)\b/i],
  ['sex trafficking prevention', /\b(?:sex trafficking|sexual exploitation)\b/i],
  ['survivor support', /\bsurvivor (?:support|care|services|assistance|empowerment)\b/i],
  ['survivor engagement', /\bsurvivor (?:voices|leadership|collectives|networks|advocates)\b/i],
  ['international collaboration', /\b(across borders|cross[ -]border|international (?:network|coalition|collaboration))\b/i],
  ['coalition building', /\b(convene[sd]?|convening|coalition|network of|bring together)\b/i],
  ['knowledge sharing', /\b(shar\w* (?:knowledge|data|research)|knowledge exchange)\b/i],
  ['research', /\bresearch\b/i], ['advocacy', /\badvoca(?:cy|tes?)\b/i],
  ['school protection', /\bschool (?:safety|protection|prevention)\b/i],
  ['online safety', /\b(?:online safety|safer products online)\b/i],
  ['demand reduction', /\b(?:demand reduction|reduce demand)\b/i],
  ['housing', /\b(?:housing|homelessness)\b/i], ['education', /\beducation\b/i],
];
export function candidateProfile(registry: Registries, contact: Professional, findings: Finding[]) {
  const rows: ResearchField[] = [];
  if (!registry.resolved) return rows;
  const ok = new Set([...registry.sources,...contact.sources].filter(s => s.outcome === 'ok' || s.outcome === 'partial').map(s => s.id));
  const backed = (refs: string[]) => refs.length && refs.every(id => ok.has(id));
  for (const [field,label] of [['name','Legal name'],['city','City'],['state','State'],['mission','Filed purpose']] as const) {
    const fact = registry.findings.find(f => f.label === label && backed(f.refs));
    if (!fact || !fact.value || /[<>@]|\b\d{3}[-. ]?\d{3}[-. ]?\d{4}\b/.test(fact.value)) continue;
    const { value, refs } = fact;
    if (field === 'city' && (!/^[\p{L}\p{M} .’'-]+$/u.test(value) || value.length > 80)) continue;
    if (field === 'state' && !/^[A-Z]{2}$/.test(value)) continue;
    if (value.length > (field === 'mission' ? 1200 : 160)) continue;
    rows.push({field,value,refs});
    if (field === 'mission') {
      const topics = topicRules.filter(([, pattern]) => pattern.test(value)).map(([t]) => t).slice(0,8);
      if (topics.length) rows.push({field:'topics',value:topics,refs});
      if (topics.includes('coalition building')) findings.push({
        label:'Potential partnership', status:'To check', refs,
        value:'The filed purpose describes convening organizations. Ask which groups the team works with.',
      });
    }
  }
  const site = filedSite(registry) ?? contact.sites?.find(s => s.platform === 'Website');
  // A federal return states the address the organization gave the IRS.
  const filed = !site && registry.findings.find(f => f.label === 'Website' && f.refs.includes('form-990') && backed(f.refs));
  const stated = filed && organizationSiteUrl('Website', 'https://' + filed.value + '/');
  if (stated && stated.length <= 200) rows.push({field:'website',value:stated,refs:filed.refs});
  if (site && backed(site.refs) && site.url.length <= 200) rows.push({field:'website',value:site.url,refs:site.refs});
  return rows;
}
