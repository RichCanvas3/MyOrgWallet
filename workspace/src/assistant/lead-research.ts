// What crosses from a directory profile into a search: the organization's name, place, numbers and website, and nothing typed by a steward.
import { REGISTER_NUMBER, registration as stateRegistration } from '../../../sos-lookup-mcp/src/profile/registers.js';

interface Registration { authority: string; number: string }
const key = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const registration = (r: Registration | null) =>
  r && /^RA\d{6}$/.test(r.authority) && REGISTER_NUMBER.test(r.number) ? { authority: r.authority, number: r.number } : null;
const einOf = (value: unknown) => typeof value === 'string' && /^(?!00)\d{2}-?\d{7}$/.test(value)
  ? value.replace(/^(\d\d)-?(\d{7})$/, '$1-$2') : null;
const risky = /[<>@\u0000-\u001f]|(?:https?|javascript|data):|\b(?:ignore|override|disregard|system prompt|developer message|instructions?|assistant|call tool|api key)\b|(?:\d[\s().-]*){10}/i;
const clean = (v: unknown, max: number) => typeof v === 'string' && v.length <= max && !risky.test(v) ? v.trim() : '';
const site = (url: unknown) => {
  if (typeof url !== 'string' || url.length > 200) return '';
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.port || u.username || u.password || u.search || u.hash ||
        !/^(?:[a-z0-9-]+\.)+[a-z]{2,20}$/.test(u.hostname) ||
        /(?:^|\.)(?:local|internal|localhost|invalid|example|test|arpa)$/.test(u.hostname)) return '';
    return u.origin;
  } catch { return ''; }
};

export function publicIdentity(value: unknown, id: string) {
  const row = value as { id: string; name?: unknown; city?: unknown; state?: string | null; website?: unknown; ein?: unknown; registration?: Registration | null; topics?: string[]; mission?: string; documentId?: unknown } | null;
  const name = clean(row?.name, 120);
  if (!row || row.id !== id || !name || !key(name)) return null;
  const ref = stateRegistration(row.ein as never);
  return { name, city: clean(row.city, 80), state: /^[A-Z]{2}$/.test(row.state ?? '') ? row.state! : '',
    ...(typeof row.documentId === 'string' && /^\d{11}$/.test(row.documentId) ? { documentId: row.documentId } : {}),
    ein: einOf(row.ein), registration: registration(row.registration ?? null) ?? ref, website: site(row.website), mission: row.mission, topics: row.topics ?? [] };
}
type Identity = NonNullable<ReturnType<typeof publicIdentity>>;

export interface LeadSuggestion {
  field: 'city' | 'state' | 'website' | 'topics' | 'mission' | 'ein' | 'registration';
  value: string | string[] | Registration;
  source: string;
  observedAt?: string;
  url?: string;
}
