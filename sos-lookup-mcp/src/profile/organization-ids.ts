// THE OTHER NUMBERS OF ONE ORGANIZATION. It has one current tax ID and one main state ID. Beside them it may hold registrations in
// other states, some of them ended, and a tax ID it used before. They are kept on the lead, as private as the rest of it.
import { REGISTER_NUMBER } from './registers';
export type IdKind = 'ein' | 'business' | 'charity';
export interface OtherId { kind: IdKind; number: string; state: string; authority?: string; registry?: string; name?: string; status?: string; url?: string; observedAt?: string }
export const OTHER_IDS = 40;
export const idKey = (o: Pick<OtherId, 'kind' | 'number' | 'state'>) => [o.kind, o.kind === 'ein' ? '' : o.state, o.number.replace('-', '')].join('|');
const words = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
/** Each entry checked and kept once, without the two main numbers. Null when one of them is not a number from a register. */
export function otherIds(raw: unknown, main: { ein?: string | null; registration?: { authority: string; number: string } | null } = {}): OtherId[] | null {
  if (!Array.isArray(raw) || raw.length > OTHER_IDS) return null;
  const out = new Map<string, OtherId>();
  for (const r of raw as Record<string, unknown>[]) {
    const kind = r?.kind as IdKind, state = words(r?.state, 2), number = words(r?.number, 40), authority = words(r?.authority, 8), url = words(r?.url, 800), observedAt = words(r?.observedAt, 35);
    if (!['ein', 'business', 'charity'].includes(kind) || state && !/^[A-Z]{2}$/.test(state) || url && !/^https:\/\/[^\s"]+$/.test(url) || observedAt && !Number.isFinite(Date.parse(observedAt))) return null;
    if (kind === 'ein' ? !/^\d{2}-\d{7}$/.test(number) : !state || (kind === 'business' ? !/^RA\d{6}$/.test(authority) || !REGISTER_NUMBER.test(number) : !!number && !/^[\w .\/#-]{1,40}$/.test(number))) return null;
    if (kind === 'ein' && number === main.ein || kind === 'business' && authority === main.registration?.authority && number === main.registration?.number) continue;
    const o: OtherId = { kind, number, state }, more = { authority, registry: words(r.registry, 120), name: words(r.name, 200), status: words(r.status, 120), url, observedAt };
    for (const [k, v] of Object.entries(more)) if (v) o[k as 'name'] = v;
    if (!out.has(idKey(o))) out.set(idKey(o), o);
  }
  return [...out.values()];
}
