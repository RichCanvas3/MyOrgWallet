// WHAT A COMMUNITY LIST ADDS TO A PROFILE: how an organization is made up, who it belongs with, and what its own pages say. The terms
// are the shared organizations ontology's (Skills, domains/organizations): orgn:WorkingRelationship, orgn:LeadershipArea and
// orgn:SourceDocument. None of it is a register's word, so each part keeps the source that gave it.
import { leadershipAreas, relationshipKinds } from "../work-concepts";

export type RelationKind = "site-of" | "network-member" | "tradition" | "partner" | "parent" | "shares-website";
/** One relationship as it is kept: `profile` is the one it belongs to, `target` a directory ID, or a key such as "tradition:lutheran". */
export interface Relation { kind: RelationKind; target: string; name: string; source?: string }
/** The same relationship as a page shows it, from either end. `id` is set when the other side has a profile. */
export interface ShownRelation { kind: RelationKind; inverse: boolean; target: string; name: string; id?: string; city?: string; state?: string; source?: string }
export interface SourceRow { publisher: string; name: string; observedAt: string; place?: string; website?: string; tradition?: string; url?: string; count?: number }
export interface Community {
  at: string;
  /** Each name a source used, when it is not the profile's own. */
  otherNames: string[];
  about?: string; beliefs?: string; meetings?: string; founded?: string; size?: string; phone?: string; email?: string;
  /** Other languages it says it worships or ministers in. Its own words on its own site, never worked out from names or pictures. */
  languages?: string[];
  programs: { name: string; url?: string }[]; platforms: string[];
  /** Where it meets. Absent for an organization that may shelter people. */
  point?: { lat: number; lng: number; exact: boolean };
  /** "corroborated": two or more independent sources agree. */
  support: "corroborated" | "attributed" | "observed";
  /** A guess from how recent the sources are, never a register's word. */
  working?: { level: "likely" | "unclear" | "unlikely"; reasons: string[] };
  sources: SourceRow[]; mapIds?: string[];
}
/** Someone on an organization's chart. */
/** One place that names a person at an organization: who says so, the title there, its page, and what else it adds, such as hours or the year. */
export interface Named { source: string; role?: string; url?: string; note?: string }
export interface ChartPerson { id: string; key: string; name: string; role?: string; board: boolean; confirmed: boolean; photo?: string; source?: string; url?: string; /** What a page says they do there. */ duties?: string; found?: Named[] }
export interface ChartUnit { id: string; name: string; city?: string; people: ChartPerson[] }
/** The people who live in a town, from the Census Bureau. It describes the town and says nothing about who belongs to an organization. */
export interface Area { name: string; years: string; people: number; groups: [string, number][]; bornAbroad: number; overFive: number; languages: [string, number][] }
export interface Structure { area?: Area; community?: Community; relations: ShownRelation[]; people: ChartPerson[]; /** The organization over this one, with each of its locations, when it has more than one. */ whole?: { id: string; name: string; units: ChartUnit[] }; nearby: { id: string; name: string; tradition?: string }[] }

// A title says which part of the organization somebody works in. Sites publish titles everywhere and charts almost nowhere.
const signs: Record<string, RegExp> = {
  "senior-leadership": /\b(?:lead|senior|founding|head|co-?lead|sr\.?)\s+(?:pastor|minister|rabbi|priest|elder)\b|^(?:pastors?|minister|rector|priest|vicar|rabbi|imam|bishop|reverend|(?:co-?)pastor|parochial vicar|senior minister|president|founder|ceo|(?:co-)?executive director)$|chief executive/i,
  executive: /\bexecutive\b(?!.*\bassistant\b)|\bchief\b|\bc[of]o\b|vice president/i,
  teaching: /teaching|preaching|theolog|discipleship|faith formation/i,
  site: /campus|\bsite pastor\b|location pastor/i,
  worship: /worship|music|creative|production|choir|organist|accompanist|\barts?\b|audio|video/i,
  children: /\bkids?\b|child|preschool|nursery|elementary|family|families/i,
  youth: /student|youth|middle school|high school|next ?gen|young adult|college/i,
  connection: /group|connect|community life|membership|assimilation|men.s|women.s|equipping/i,
  care: /\bcare\b|counsel|prayer|recovery|support|chaplain|visitation/i,
  outreach: /outreach|mission|global|compassion|justice|local impact|evangel/i,
  communications: /communic|marketing|media|digital|\bweb\b|brand|content|graphic/i,
  welcome: /guest|hospitality|welcome|first impression|usher|greeter/i,
  operations: /facilit|operation|financ|account|bookkeep|\bhr\b|human resources|admin|office|\bit\b|technolog|assistant|secretary|receptionist|custod|business/i,
  governance: /\belders?\b|\bboard\b|trustee|overseer|deacon|treasurer|chairman|\bchair\b|warden|vestry|council/i,
};
const order = leadershipAreas.map((a) => a.id);
export function areaOf(role?: string, board = false): string {
  const r = role?.trim() ?? "";
  if (board && !/pastor|director|minister/i.test(r)) return "governance";
  return order.find((id) => signs[id]?.test(r)) ?? "staff";
}
const rank = (r = "") => /^(?:lead|senior|founding|head)|\brector$/i.test(r) ? 0 : /executive|chief/i.test(r) ? 1 : /pastor|minister|priest/i.test(r) ? 2 : /director/i.test(r) ? 3 : 4;
/** People by the area their title names, in the order of the ontology's list. */
export function chartOf(people: ChartPerson[]): { id: string; label: string; people: ChartPerson[] }[] {
  const by = new Map<string, ChartPerson[]>();
  for (const p of people) { const id = areaOf(p.role, p.board); by.set(id, [...by.get(id) ?? [], p]); }
  return leadershipAreas.flatMap(({ id, label }) => by.has(id) ? [{ id, label, people: by.get(id)!.sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name)) }] : []);
}
/** "Location of", or from the other end "Location". */
export const relationLabel = (kind: RelationKind, inverse = false) => { const k = relationshipKinds.find((r) => r.id === kind); return (inverse ? k?.inverse : k?.label) ?? k?.label ?? "Related to"; };
