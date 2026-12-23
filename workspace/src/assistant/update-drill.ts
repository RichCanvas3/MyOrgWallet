// UPDATE ORGANIZATION, A QUESTION ANSWERED. The same loop that fills the record (organization-brief.ts) is given one
// question. It starts from what the saved reports say, opens pages and searches until the evidence settles it, and code
// keeps only sentences whose names and figures are in what they cite. The vetter reads an answer, not a list of links.
import type { HistoryEntry, Purpose } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { reusableResearch } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { hasWork, type Work } from '../../../sos-lookup-mcp/src/profile/organization-work.js';
import { workOf, type Brief, type BriefInput } from './organization-brief.js';
import { researchFocus } from './organization-inquiry.js';
import type { Change, Cited, LeadRow } from './update-agenda.js';
import { mask } from './update-answer.js';

export interface Drilled { text: string; work?: Work; sources: (Cited & { quote?: string })[]; found: { change: Change; label: string; value: string; source: Cited; quote?: string; /** On their own website. */ own?: boolean }[] }
export type Dig = (input: Omit<BriefInput, 'grounds'>, deadline: number) => Promise<Brief | null>;

/** What the reports established, one piece of evidence for each source. Notes, saved contacts and messages are not part of it. */
function records(report: HistoryEntry): NonNullable<BriefInput['records']> {
  const usd = (n: number) => '$' + n.toLocaleString('en-US');
  return report.sources.filter(s => ['ok', 'partial'].includes(s.outcome)).flatMap(s => {
    const by = (r: { refs: string[] }) => r.refs.includes(s.id);
    const lines = [...report.findings.filter(f => by(f) && !/^Possible|^Suggested|business history|filing requirement/i.test(f.label)).map(f => f.label + ': ' + f.value),
      ...report.people.filter(by).map(p => p.name + ', ' + p.role + (p.date ? ', as of ' + p.date : '') + (p.related ? ', at ' + p.organization : '')),
      ...report.channels.filter(by).map(c => [c.name || 'Office', c.email, c.phone].filter(Boolean).join(' · ')),
      ...(report.financials ?? []).filter(by).slice(0, 4).map(f => 'Year ending ' + f.period + ': ' + [f.revenue !== undefined && 'revenue ' + usd(f.revenue), f.expenses !== undefined && 'expenses ' + usd(f.expenses), f.netAssets !== undefined && 'net assets ' + usd(f.netAssets)].filter(Boolean).join(', ')),
      ...(report.funding ?? []).filter(by).slice(0, 8).map(g => g.funder + ' gave ' + usd(g.amount) + ', ' + g.period)];
    return lines.length ? [{ title: s.label, url: s.url, observedAt: s.observedAt, text: lines.join('\n').slice(0, 5000) }] : [];
  }).slice(0, 12);
}

const host = (url?: string | null) => { try { return new URL(url ?? '').hostname.replace(/^www\./, ''); } catch { return ''; } };
/** Null when the question is not about the organization's public life, so the workspace's own Ask answers it. */
export async function drill(lead: LeadRow, question: string, dig: Dig, now = Date.now()): Promise<Drilled | null> {
  // Who funds them is public too. Questions about this workspace's own rounds and pledges are left to Ask.
  const focus = researchFocus(question, true) ?? (/\b(?:their|they|its|it|this organization)\b.*\bfund|\bfund\w*\b.*\b(?:them|they|it)\b/i.test(question) && !/\b(?:we|our|my|rounds?|pledges?|treasury|campaigns?)\b/i.test(question) ? 'profile' : null);
  if (!focus) return null;
  const report = reusableResearch(lead)[0], purpose: Purpose = focus === 'leadership' ? 'Governance' : focus === 'programs' ? 'Program fit' : focus === 'identity' ? 'Identity' : 'Everything';
  const value = (field: string) => report?.profile?.find(p => p.field === field)?.value as string | undefined;
  const brief = await dig({ name: lead.name, city: lead.city || value('city') || '', state: lead.state || value('state') || '', purpose, question: mask(question).masked.slice(0, 400), missing: [],
    website: lead.website || value('website') || null, known: [], hits: [], records: report ? records(report) : [],
    leaders: (report?.people ?? []).filter(p => !p.related && !/registered agent/i.test(p.role)).slice(0, 8).map(({ name, role }) => ({ name, role })) }, now + 70_000);
  if (!brief || (!brief.trace.kept && brief.trace.turns === 0)) return null;
  const at = (id: string) => brief.evidence.find(e => e.id === id)!;
  const cited = (id: string): Cited => ({ label: at(id).title.slice(0, 160), url: at(id).url, observedAt: at(id).observedAt });
  const found: Drilled['found'] = [];
  const usable = (id: string) => at(id).url.length <= 800;
  for (const f of brief.fields) if (usable(f.evidence)) found.push({ change: { field: f.field, value: f.value }, label: { mission: 'Mission', website: 'Website', city: 'City', state: 'State' }[f.field], value: f.value, source: cited(f.evidence), quote: f.quote });
  const people = [...brief.people, ...(report?.people ?? []).filter(p => !p.related).map(p => ({ name: p.name, role: p.role }))];
  const ends = (s: string) => { const w = s.toLowerCase().replace(/[^\p{L} ]/gu, '').split(/\s+/); return w[0] + ' ' + w.at(-1); };
  for (const c of brief.contacts ?? []) {
    if (!usable(c.evidence)) continue;
    const role = c.name ? people.find(p => ends(p.name) === ends(c.name))?.role : 'Organization office';
    found.push({ change: { contact: { name: c.name, email: c.email ?? '', phone: c.phone ?? '', ...(role && { role }), ...(c.linkedin && { linkedin: c.linkedin }) } }, label: c.name || 'Organization office',
      value: [c.name || 'Organization office', role, c.email, c.phone, c.linkedin].filter(Boolean).join(' · '), source: cited(c.evidence), quote: c.quote });
  }
  const topics = brief.topics.filter(t => usable(t.evidence)).slice(0, 8);
  if (topics.length) { const value = [...new Set([...(lead.topics ?? []), ...topics.map(t => t.value)])].slice(0, 8).join(', '); found.push({ change: { field: 'topics', value }, label: 'Topics', value, source: cited(topics[0]!.evidence), quote: topics[0]!.quote }); }
  // What their own website says can be saved with one yes. Anything else is offered beside it, to look at first.
  const site = host(lead.website || value('website') || brief.fields.find(f => f.field === 'website')?.value);
  for (const f of found) if (site && host(f.source.url) === site) f.own = true;
  const work = workOf(brief, e => e.kind !== 'record' && e.url.length <= 800);
  const pages = brief.trace.pages, looked = 'I read ' + (pages === 1 ? 'one page' : pages + ' pages') + (report ? ', their filings' : '') + ' and web search results';
  const answered = brief.answer ?? [], ids = [...new Set(answered.flatMap(a => a.evidence))];
  const quotes = [...brief.people, ...(brief.contacts ?? []), ...brief.fields, ...brief.programs, ...brief.partners, ...(brief.past ?? [])];
  return { found: found.sort((a, b) => Number(!!b.own) - Number(!!a.own)).slice(0, 12), ...(hasWork(work) && { work }), sources: ids.map(id => { const quote = quotes.find(q => q.evidence === id)?.quote; return { ...cited(id), ...(quote && { quote }) }; }),
    text: answered.length ? answered.map(a => a.text).join(' ') : looked + (found.length ? '. None of them answers that directly, but I did find this.' : '. None of them says.') };
}
