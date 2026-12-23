// A place is one city and one state. Sources and people write both in one line, and a church or clinic may name each town it meets in.
import { REGISTERS } from './registers';

const CODES = new Map<string, string>([['dc', 'DC'], ['district of columbia', 'DC'], ...Object.values(REGISTERS).flatMap(r => [[r.state.toLowerCase(), r.state], [r.name.toLowerCase(), r.state]] as [string, string][])]);
/** "Boulder, CO" → Boulder and CO. "Boulder, Erie & Thornton, Colorado" keeps its towns and gives CO. A state already given stays, and one that disagrees is left in the words. */
export function splitPlace(city?: string | null, state?: string | null): { city: string; state: string } {
  const town = (city ?? '').trim(), held = (state ?? '').trim().toUpperCase(), m = /^(.*[\p{L}.])(?:\s*,\s*|\s+(?=[A-Z]{2}$))([\p{L}. ]+)$/u.exec(town), code = m && CODES.get(m[2]!.replace(/\./g, '').trim().toLowerCase());
  return code && (!held || held === code) ? { city: m![1]!.trim(), state: code } : { city: town, state: held };
}
/** Each town in "Boulder, Erie & Thornton". */
export const towns = (city?: string | null): string[] => (city ?? '').split(/\s*(?:,|&|\/|;|\band\b(?=\s+[A-Z]))\s*/).map(t => t.trim()).filter(Boolean);
