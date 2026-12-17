// Public organization research: one `search` call to the People & Organization Search MCP, which chooses the web
// source (Brave, then Google) and says which answered. The caller supplies public organization search terms, never
// the conversation, workspace record or contact details. Results are untrusted, transient
// pointers for a person to check. No URL in a result is fetched by this adapter.
import { linkedinProfile } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { organizationSiteUrl, sitePlatforms } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';
import type { Env } from './env.js';
import { PEOPLE_ORG_SEARCH_MCP, search } from './tools.js';

type Hit = { title: string; url: string; snippet: string };
type SearchResult = { via: string; hits: Hit[]; status: 'ok' | 'empty' | 'unavailable' };
const maxHits = 8, maxBytes = 512 * 1024;
const instruction = /\b(?:ignore (?:all |your |previous )*(?:instructions?|prompts?|rules)|system prompt|developer message|call tool|api key)\b/i;

function plain(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  const clean = value.slice(0, 4096)
    .replace(/&(?:amp|#38);/gi, '&').replace(/&(?:lt|#60);/gi, '<').replace(/&(?:gt|#62);/gi, '>')
    .replace(/&(?:quot|#34);/gi, '"').replace(/&(?:apos|#39|#x27);/gi, "'").replace(/&nbsp;/gi, ' ')
    .replace(/<(script|style)\b[^>]*>[^]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, '')
    .replace(/[<>\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, limit);
  return instruction.test(clean) ? '' : clean;
}

function destination(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 1024 || !value.startsWith('https://') || /[\s\\\p{Cc}\p{Cf}]/u.test(value)) return null;
  // Strip attribution and fragments only. An unknown query can identify a different page or redirect.
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if ([...url.searchParams.keys()].some(k => !/^(?:utm_\w+|gclid|fbclid)$/i.test(k))) return null;
  const clean = value.split(/[?#]/, 1)[0];
  if (linkedinProfile(clean)) return clean;
  for (const platform of sitePlatforms) {
    const link = organizationSiteUrl(platform, clean);
    if (link) return link;
  }
  return null;
}

function normalize(via: string, rows: unknown, filedDomain?: string): SearchResult {
  if (!Array.isArray(rows)) throw new Error('No search result list.');
  const seen = new Set<string>(), hits: Hit[] = [];
  for (const row of rows.slice(0, 40)) {
    const url = destination(row?.url);
    if (!url || seen.has(url)) continue;
    // A result for the exact filed domain may be an excerpt with no title.
    // Never substitute a title when one was explicitly rejected as unsafe.
    const title = row?.title == null && filedDomain && new URL(url).hostname.replace(/^www\./, '') === filedDomain
      ? filedDomain : plain(row?.title, 180);
    if (!title) continue;
    seen.add(url);
    hits.push({ title, url, snippet: plain(row.snippet ?? row.description ?? row.summary, 420) });
    if (hits.length === maxHits) break;
  }
  return { via, hits, status: hits.length ? 'ok' : 'empty' };
}

/** Whether this deployment can search at all: the People & Organization Search MCP is reached over its binding. */
export const searchBound = (env: Env) => !!env.PEOPLE_ORG_SEARCH_MCP;

export async function organizationSearch(env: Env, query: string, f: typeof fetch = fetch, filedDomain?: string): Promise<SearchResult> {
  let via = PEOPLE_ORG_SEARCH_MCP.name;
  const unavailable = (): SearchResult => ({ via, hits: [], status: 'unavailable' });
  if (typeof query !== 'string' || query.length > 240 || query.trim().length < 2 ||
      /[\p{Cc}\p{Cf}@<>?]|:\/\/|\b0x[\da-f]{40}\b|\b\d{3}-\d{2}-\d{4}\b|(?:\d[\s().-]*){10}/iu.test(query) ||
      instruction.test(query)) return unavailable();
  const q = query.trim().replace(/\s+/g, ' ');
  try {
    const answer = await search(env, { query: q, max: maxHits }, { f, timeout: 9000, maxBytes });
    const web = Array.isArray(answer.sources) ? answer.sources.find(s => s?.id === 'web') : undefined;
    // Name the server, and the engine it chose when it says so.
    if (web && typeof web.provider === 'string' && /^(?:Brave Search|Google Programmable Search)$/.test(web.provider)) via += ' · ' + web.provider;
    if (!web || web.status === 'unavailable' || web.status === 'skipped') return unavailable();
    return normalize(via, answer.web, filedDomain);
  } catch { return unavailable(); }
}
