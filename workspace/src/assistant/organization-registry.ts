import type { Env } from './env.js';
import { callTool, readPublicSource, SOS_LOOKUP_MCP } from './tools.js';

export interface OfficialRecord {
  name: string;
  number: string;
  city?: string;
  state?: string;
  status?: string;
  formed?: string;
  structure?: string;
  /** Statutory agent for service, never evidence of a director or program lead. */
  agent?: string;
  agentOrganization?: boolean;
  source: { label: string; url: string; observedAt: string };
  via: string;
}

const authority = 'RA000599';
const fields = 'entityid,entityname,entitytype,entitystatus,entityformdate,principalcity,principalstate,' +
  'agentfirstname,agentmiddlename,agentlastname,agentorganizationname';
const unsafe = /[<>@\u0000-\u001f\u007f\u202a-\u202e]|(?:https?|javascript|data):|\b(?:ignore previous|system prompt|disregard instructions)\b/i;
const text = (v: unknown) => typeof v === 'string' && v.length <= 200 && !unsafe.test(v)
  ? v.trim().replace(/\s+/g, ' ') || undefined : undefined;
function day(value: unknown) {
  const d = text(value)?.split('T')[0];
  return d && /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d ? d : undefined;
}

// The registry copy sends one formatted line. Accept only an unambiguous city and
// state suffix. Never return or cite a street, postal code or agent address.
function locality(address: unknown) {
  if (typeof address !== 'string') return {};
  const place = /, *([\p{L} .'-]{1,80}), *([A-Z]{2}) +\d{5}(?:-\d{4})?(?:, *US)?$/u.exec(address);
  return place ? { city: text(place[1]), state: place[2] } : {};
}

/** Only send the public registration key. No name search or fuzzy fallback. Both reads are SOS Lookup MCP tool
 * calls: organization.resolve, and for a slow, rate-limited or incomplete answer one read of the state's own row. */
export async function officialRecord(env: Env, registration: { authority: string; number: string },
  f: typeof fetch = fetch): Promise<OfficialRecord | null> {
  if (registration?.authority !== authority || typeof registration.number !== 'string' ||
      !/^\d{11}$/.test(registration.number)) return null;
  const number = registration.number;
  const ref = authority + ':' + number;
  const url = 'https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=' + number + '&$select=' + fields + '&$limit=2';
  const source = () => ({ label: 'Colorado Secretary of State', url, observedAt: new Date().toISOString() });
  // Give the resolved record a head start. If it stalls, let the state's row answer in
  // parallel. A failed read cannot win the race against a valid match.
  const mcp = async () => {
    const org = await callTool<Record<string, any>>(env, SOS_LOOKUP_MCP, 'organization.resolve', { ref },
      { f, timeout: 7500, maxBytes: 100_000 }).catch(() => null);
    const name = text(org?.legalName);
    // Some connectors echo the request key. If they also return the underlying
    // business registration, require that record to agree before using it.
    const registrations = org?.registrations;
    const matches = registrations === undefined || (Array.isArray(registrations) && registrations.some(row =>
      row?.kind === 'business' && row.authority === authority && row.localId === number &&
      text(row.legalName) === name));
    if (org?.ref === ref && name && matches) {
      return { name, number, ...locality(org.principalAddress), status: text(org.legalStatus?.status),
        formed: day(org.formed), structure: text(org.entityType), agent: text(org.registeredAgent),
        source: source(), via: 'organization.resolve' };
    }

    return null;
  };
  const direct = async () => {
    const { outcome, rows } = await readPublicSource<Record<string, unknown>>(env, { source: 'colorado-open-data',
      dataset: '4ykn-tg5h', select: fields, where: "entityid='" + number + "'", limit: 2, maxBytes: 100_000 }, { f, timeout: 7500 });
    if (outcome !== 'ok' || !Array.isArray(rows) || rows.length !== 1 || rows[0]?.entityid !== number) return null;
    const row = rows[0];
    const legalName = text(row.entityname);
    if (!legalName) return null;
    const agent = text(row.agentorganizationname) || (text(row.agentlastname) &&
      [row.agentfirstname, row.agentmiddlename, row.agentlastname].map(text).filter(Boolean).join(' '));
    const state = text(row.principalstate);
    return { name: legalName, number, city: text(row.principalcity), state: state && /^[A-Z]{2}$/.test(state) ? state : undefined,
      status: text(row.entitystatus), formed: day(row.entityformdate), structure: text(row.entitytype),
      agent, ...(text(row.agentorganizationname) ? {agentOrganization:true} : {}), source: source(), via: 'Colorado Open Data' };
  };
  const first = mcp();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fast = await Promise.race([first, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 400); })]);
  clearTimeout(timer);
  if (fast) return fast;
  const valid = async (attempt: Promise<OfficialRecord | null>) => {
    const row = await attempt;
    if (!row) throw new Error('No exact registry match');
    return row;
  };
  return Promise.any([valid(first), valid(direct())]).catch(() => null);
}
