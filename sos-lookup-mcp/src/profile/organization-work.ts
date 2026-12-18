// WHAT AN ORGANIZATION DOES AND WHERE IT FITS, as public pages and filings state it. The page reader finds it, code keeps
// only what a page says, the directory checks it again and keeps it with the profile. Services, grants and campaigns are
// public facts. Which phases it works in is a reading of its own words.
import { workPhases } from '../work-concepts';
/** The phases of work in the shared organizations ontology. A fit is a phase the organization's own words show it works in. */
export const PRIORITIES: readonly { name: string; subject: string; meaning: string }[] = workPhases.map(p => ({ name: p.label, subject: p.iri, meaning: p.meaning }));
export type Priority = string;
export interface WorkSource { label: string; url: string; observedAt: string; quote?: string }
export interface Subject { iri: string; label: string }
export interface Service { name: string; serves?: string; subjects: Subject[]; source: WorkSource }
export const SUPPORT = ['grant received', 'grant made', 'campaign', 'funding sought'] as const;
/** Money in, money out, a public campaign, or support they ask for. An amount is kept only when the source gives it. */
export interface Support { kind: typeof SUPPORT[number]; name: string; amount?: number; period?: string; source: WorkSource }
export interface Fit { priority: Priority; source: WorkSource }
/** Written by AI from the cited pages. A steward decides whether it becomes an initiative. */
export interface Idea { title: string; priority: Priority; objective: string; sources: WorkSource[] }
export interface Work { services: Service[]; support: Support[]; fits: Fit[]; ideas: Idea[] }
/** An initiative idea the vault holds for the stewards. */
export interface Candidate extends Idea { id: string; lead: string; organization: string; at: string }

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const MAX = { services: 12, support: 12, fits: 3, ideas: 3 } as const;
/** Newest first: what was read last stands, and what earlier readings add is kept. */
export function mergeWork(all: (Work | undefined)[]): Work {
  const join = <T>(rows: T[], id: (row: T) => string, max: number) => [...new Map([...rows].reverse().map(r => [id(r), r])).values()].reverse().slice(0, max);
  const of = <K extends keyof Work>(k: K) => all.flatMap(w => (w?.[k] ?? []) as Work[K][number][]);
  return { services: join(of('services'), s => key(s.name), MAX.services), support: join(of('support'), s => s.kind + key(s.name) + (s.amount ?? '') + (s.period ?? ''), MAX.support),
    fits: join(of('fits'), f => f.priority, MAX.fits), ideas: join(of('ideas'), i => i.priority, MAX.ideas) };
}
export const hasWork = (w?: Work) => !!w && (w.services.length || w.support.length || w.fits.length || w.ideas.length) > 0;

/** The vault's own check of what the reader sent. Anything outside this shape is refused whole. */
export function validWork(raw: unknown): raw is Work {
  const w = raw as Work, keys = (o: object, allowed: string[]) => !!o && typeof o === 'object' && Object.keys(o).every(k => allowed.includes(k));
  const line = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && v.length <= max && !/[<>@\p{Cc}\p{Cf}]/u.test(v);
  const source = (s: WorkSource) => keys(s, ['label', 'url', 'observedAt', 'quote']) && line(s.label, 200) && typeof s.url === 'string' && s.url.length <= 800 && /^https:\/\/[^\s<>"]+$/.test(s.url) &&
    Number.isFinite(Date.parse(s.observedAt)) && (s.quote === undefined || typeof s.quote === 'string' && s.quote.length <= 400 && !/[<>\p{Cc}\p{Cf}]/u.test(s.quote));
  const priority = (p: unknown) => PRIORITIES.some(x => x.name === p);
  return keys(w, ['services', 'support', 'fits', 'ideas']) && (Object.keys(MAX) as (keyof Work)[]).every(k => Array.isArray(w[k]) && w[k].length <= MAX[k]) &&
    w.services.every(s => keys(s, ['name', 'serves', 'subjects', 'source']) && line(s.name, 120) && (s.serves === undefined || line(s.serves, 120)) && source(s.source) &&
      Array.isArray(s.subjects) && s.subjects.length <= 6 && s.subjects.every(x => keys(x, ['iri', 'label']) && typeof x.iri === 'string' && /^https:\/\/agentictrustlabs\.dev\/ns\/organizations#[\w-]{1,120}$/.test(x.iri) && line(x.label, 80))) &&
    w.support.every(s => keys(s, ['kind', 'name', 'amount', 'period', 'source']) && SUPPORT.includes(s.kind) && line(s.name, 200) && source(s.source) &&
      (s.amount === undefined || Number.isFinite(s.amount) && s.amount > 0 && s.amount <= Number.MAX_SAFE_INTEGER) && (s.period === undefined || line(s.period, 20))) &&
    w.fits.every(f => keys(f, ['priority', 'source']) && priority(f.priority) && source(f.source)) &&
    w.ideas.every(i => keys(i, ['title', 'priority', 'objective', 'sources']) && line(i.title, 160) && priority(i.priority) && line(i.objective, 600) && Array.isArray(i.sources) && i.sources.length > 0 && i.sources.length <= 4 && i.sources.every(source));
}
