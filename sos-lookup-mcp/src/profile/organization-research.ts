import type { SitePlatform } from './organization-sites';
import type { Work } from './organization-work';
export { organizationSiteUrl, organizationImageUrl, sitePlatforms, type SitePlatform } from './organization-sites';
export interface OrganizationSite { platform:SitePlatform; url:string; refs:string[]; image?:string }
/** Colorado's register writes an ended company's standing into its name: "X LLC, Dissolved February 19, 2019". */
export const registeredName = (name: string) =>
  name.trim().replace(/,\s+[A-Z][A-Za-z ]{3,60}?\s(?:January|February|March|April|May|June|July|August|September|October|November|December)\s\d{1,2},\s\d{4}$/, '') || name.trim();
/** A register that no longer lists an organization as active. */
export const ENDED = /\b(?:merged|dissolv\w*|forfeit\w*|revoked|delinquent|terminated|withdrawn|suspended|cancell?ed|inactive|ended|expired)\b/i;
/** "Voluntarily Dissolved" → "Dissolved". */
export const standingWord = (status: string) => { const w = ENDED.exec(status)?.[0] ?? ''; return /^dissolv/i.test(w) ? 'Dissolved' : /^forfeit/i.test(w) ? 'Forfeited' : w && w[0]!.toUpperCase() + w.slice(1).toLowerCase(); };
/** The standing a state register gives, from a report that settled who the organization is. */
export function registerStanding(report?: { resolved: boolean; findings: { label: string; value: string; refs: string[] }[] }): { status: string; refs: string[] } | undefined {
  if (!report?.resolved) return;
  for (const f of report.findings) {
    if (f.label === 'Register status') return { status: f.value, refs: f.refs };
    // "Name · number · type · status · formed … · city · state". Any of the parts after the number may be missing.
    const parts = f.label === 'Colorado business registration' ? f.value.split(' · ').slice(2) : [];
    const status = parts.find(p => ENDED.test(p) || /^(?:good standing|exists|active)$/i.test(p));
    if (status) return { status, refs: f.refs };
  }
}
/** An organization's name without the suffix that gives its legal form, which its own pages rarely repeat. */
export const commonName = (name: string) =>
  registeredName(name).replace(/[\s,]+(?:l\.?\s?l\.?\s?c|p\.?l\.?l\.?c|l\.?l\.?p|l\.?p|ltd|limited|inc|incorporated|corp|corporation)\.?$/i, '') || registeredName(name);
export const researchPurposes = ['Everything','Registration','Identity','Governance','Program fit','Partnership'] as const;
export type Purpose = typeof researchPurposes[number];
/** What the last report established from public sources. No note, contact, stage or message is part of it. */
export interface ResearchMemory { at:string; facts:{label:string; value:string; url:string}[]; questions:string[] }
export interface Seed {
  id:string; name:string; state?:string|null; city?:string|null; website?:string|null;
  ein?:string|null; registration?:{authority:string; number:string}|null;
  documentId?:string; topics:string[]; purpose:Purpose; version:string; memory?:ResearchMemory;
}
export type Outcome = 'ok'|'partial'|'not_found_in_source'|'ambiguous_match'|'unsupported_record_type'|'access_required'|'rate_limited'|'source_unavailable'|'parse_failed';
export interface Source {
  id:string; label:string; url:string; outcome:Outcome; observedAt:string; date?:string;
  detail?:string; hash?:string; method?:string; period?:string;
}
export interface Finding {label:string; value:string; refs:string[]; status?:string}
export interface Person {name:string; role:string; organization:string; refs:string[]; date?:string; related?:boolean; currentness?:string}
export interface Channel {name?:string; organization:string; email?:string; phone?:string; linkedin?:string; refs:string[]}
/** Reported amounts are nominal USD for one period. An omitted field is unknown. */
export interface FinancialPeriod {
  period:string; revenue?:number; expenses?:number; assets?:number; liabilities?:number; netAssets?:number;
  programExpenses?:number; employees?:number; grantsPaid?:number; refs:string[];
}
export interface FundingRelationship {
  funder:string; period:string; amount:number; basis:string; refs:string[];
}
export type ResearchField =
  | {field:'city'|'state'|'name'|'website'|'mission'; value:string; refs:string[]}
  | {field:'topics'; value:string[]; refs:string[]};
export interface Registries {
  financials?:FinancialPeriod[]; funding?:FundingRelationship[];
  resolved:boolean; /** `register`: a state business registration outside Colorado, as "RA000632:1019676". */
  identifiers:{ein?:string; corporate?:string; charity?:string; document?:string; register?:string};
  people:Person[]; channels:Channel[]; related:string[];
  findings:Finding[]; questions:string[]; sources:Source[];
}
export interface Professional {
  sites?:OrganizationSite[];
  people:Person[]; channels:Channel[]; findings:Finding[]; questions:string[]; sources:Source[];
  recommendation?:Channel & {role:string; why:string; ask:string};
}
export interface Dossier extends Registries {
  /** What it does and where it fits, read from public pages. */
  work?:Work;
  profile?:ResearchField[];
  sites?:OrganizationSite[];
  purpose:Purpose; summary:string; recommendation?:Professional['recommendation'];
  coverage:{label:string; outcome:Outcome; detail:string}[];
}
// Computed during ledger replay. A submitted dossier cannot set this flag.
export interface HistoryEntry extends Dossier {id:string; at:string; by:string; identityChanged?:boolean}

// Every report is an immutable event. Keep the five most recent attempts plus
// the newest usable report for each scope so outages and narrow searches can't
// evict a full report. Never splice people and citations across observations.
export function researchHistory(previous: HistoryEntry[] = [], incoming: HistoryEntry) {
  // A conflict must survive even after the conflicting attempt itself
  // falls outside the short history. Only a fresh match can start a new set.
  if (!incoming.resolved && incoming.sources.some(s => s.outcome === 'ambiguous_match'))
    previous = previous.map(r => r.identityChanged ? r : {...r, identityChanged:true});
  const seen = new Set<Purpose>();
  return [incoming, ...previous].filter((entry, index) => {
    const usable = entry.resolved && !entry.identityChanged && !seen.has(entry.purpose);
    if (usable) seen.add(entry.purpose);
    return index < 5 || usable;
  });
}

/** What the scheduled register watch last learned (apps/vault/src/register-watch.ts). `outcome` is how its last try went. */
export interface RegisterWatch { ref: string; outcome: string; triedAt: string; status?: string; readAt?: string; was?: string; changedAt?: string; label?: string; url?: string;
  /** The register listed this registration before and did not at the last two checks. */ gone?: true }
type Registered = Parameters<typeof reusableResearch>[0] & { registerWatch?: RegisterWatch };
/** The registration to look up, as "RA000599:19871234567": the saved one, or the one the research settled on. */
export function registrationRef(row: Registered): string | undefined {
  if (row.registration) return row.registration.authority + ':' + row.registration.number;
  const ids = reusableResearch(row)[0]?.identifiers;
  return ids?.register ?? (ids?.corporate && 'RA000599:' + ids.corporate);
}
/** The newest standing a state register gave, from the watch or from research. `ended` is the word to mark it with, or empty. */
export function latestStanding(row: Registered) {
  const report = reusableResearch(row)[0], said = registerStanding(report), w = row.registerWatch;
  const source = said && report!.sources.find(s => said.refs.includes(s.id) && ['ok', 'partial'].includes(s.outcome));
  if (w?.status && w.readAt && !(source && source.observedAt > (w.gone ? w.triedAt : w.readAt)))
    return { status: w.status, ended: w.gone ? 'No longer listed' : standingWord(w.status), number: w.ref.slice(w.ref.indexOf(':') + 1), source: { label: w.label ?? 'State business register', url: w.url ?? '', observedAt: w.readAt },
      ...(w.gone && { gone: w.triedAt }), ...(w.was && w.changedAt && { was: w.was, changedAt: w.changedAt }) };
  if (said && source) return { status: said.status, ended: standingWord(said.status), number: registrationRef({ ...row, registration: null })?.split(':')[1] ?? '', source: { label: source.label, url: source.url, observedAt: source.observedAt } };
}

/** The word an organization that was set aside is listed under because it ended: its register's, or a page's that a vetter acted on. Empty when it did not end. */
export function endedAs(row: Registered) {
  const known = latestStanding(row)?.ended;
  if (known) return known;
  const kind = reusableResearch(row)[0]?.findings.find(f => f.label === 'Status report')?.value.split(' · ')[0] ?? '';
  return kind && kind[0]!.toUpperCase() + kind.slice(1);
}

// Stop at an identity change or disputed match. A failed network request
// leaves an earlier success available with its own original observation date.
export function reusableResearch(row: Pick<Seed, "ein"|"registration"> & { research?:HistoryEntry[] }) {
  const entries: HistoryEntry[] = [];
  for (const entry of row.research ?? []) {
    if (entry.identityChanged) break;
    if (!entry.resolved) {
      if (entry.sources.some(s => s.outcome === 'ambiguous_match')) break;
      continue;
    }
    const { corporate, ein } = entry.identifiers;
    if ((row.registration?.authority === 'RA000599' && corporate && corporate !== row.registration.number) ||
        (row.ein && ein && row.ein.replace('-', '') !== ein.replace('-', ''))) break;
    entries.push(entry);
  }
  return entries;
}

/** The last usable report, reduced to what it can tell the next one: sourced fields, named roles and open questions. */
export function researchMemory(row: Parameters<typeof reusableResearch>[0]): ResearchMemory | undefined {
  const report = reusableResearch(row)[0];
  if (!report) return;
  const url = (refs: string[]) => report.sources.find(s => refs.includes(s.id) && ['ok','partial'].includes(s.outcome))?.url;
  const facts = [...(report.profile ?? []).map(f => ({label:f.field as string, value:Array.isArray(f.value) ? f.value.join(', ') : f.value, refs:f.refs})),
    ...report.people.filter(p => !p.related).slice(0,8).map(p => ({label:'person', value:p.name + ' · ' + p.role, refs:p.refs}))]
    .flatMap(({label,value,refs}) => { const from = url(refs); return from ? [{label,value,url:from}] : []; });
  return facts.length ? {at:report.at, facts, questions:report.questions.slice(0,6)} : undefined;
}
