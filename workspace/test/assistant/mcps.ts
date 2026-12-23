// The two outside MCP servers for tests. A test supplies `outside`: a fetch standing for the public internet (the
// registers, the IRS file, a search engine, an official page) and for the SOS Lookup MCP's `organization.*` tools.
// `mcps(outside)` returns the transport the code under test is given: it answers tool calls to the People &
// Organization Search MCP and the SOS Lookup MCP with the servers' own tool code (fixtures/mcp), which reads `outside`.
import { PEOPLE_ORG_SEARCH_MCP, PUBLIC_SOURCE_TOOL, SOS_LOOKUP_MCP } from '../../src/assistant/tools.js';
import type { McpBinding } from '../../src/assistant/env.js';
import { readPublicSource, RefError } from '../../../sos-lookup-mcp/src/public-source';
import { search, SearchError } from '../../../people-org-search-mcp/src/search';

export interface Keys { braveKey?: string; googleKey?: string; googleEngine?: string; lookup?: string }
/** Every tool call the code under test made: "<server> <tool>". */
export type Calls = string[];

export function mcps(outside: typeof fetch, keys: Keys = {}, calls: Calls = []): typeof fetch {
  const lookupUrl = keys.lookup ?? SOS_LOOKUP_MCP.url;
  const answer = async (run: () => Promise<object>, refusal: (e: unknown) => boolean) => {
    try {
      const structuredContent = await run();
      return Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent } });
    } catch (e) {
      if (!refusal(e)) throw e;
      return Response.json({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: (e as Error).message }] } });
    }
  };
  const served: typeof fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (init?.method !== 'POST' || (url !== lookupUrl && url !== PEOPLE_ORG_SEARCH_MCP.url)) return outside(input, init);
    const { name, arguments: args } = JSON.parse(String(init.body)).params as { name: string; arguments: Record<string, unknown> };
    if (url === PEOPLE_ORG_SEARCH_MCP.url) {
      calls.push(PEOPLE_ORG_SEARCH_MCP.name + ' ' + name);
      // The search server reaches the lookup server at its own fixed address.
      const lookup = { fetch: (_url: RequestInfo | URL, i?: RequestInit) => served(lookupUrl, i) };
      return answer(() => search({ lookup, braveKey: keys.braveKey, googleKey: keys.googleKey, googleEngine: keys.googleEngine, fetch: outside }, args),
        e => e instanceof SearchError);
    }
    calls.push(SOS_LOOKUP_MCP.name + ' ' + name);
    if (name === PUBLIC_SOURCE_TOOL) return answer(() => readPublicSource({ fetch: outside }, args), e => e instanceof RefError);
    return outside(input, init);
  };
  return served;
}
/** The same servers as service bindings, for code that checks whether search is bound. */
export const bound = (outside: typeof fetch, keys: Keys = {}, calls: Calls = []) => {
  const f = mcps(outside, keys, calls);
  const binding: McpBinding = { fetch: (input, init) => f(input, init) };
  return { SOS_LOOKUP_MCP: binding, PEOPLE_ORG_SEARCH_MCP: binding };
};

type Hit = { title: string; url: string; snippet: string };
/**
 * The search server as a binding whose web source answers from `web(query)`. A throw is an engine outage. Official
 * pages, and nothing else, are read from `outside`.
 */
export function searchServer(web: (query: string) => Hit[] | Promise<Hit[]>, outside: typeof fetch = async () => { throw new Error('offline'); }): McpBinding {
  return { fetch: async (_url, init) => {
    const args = JSON.parse(String(init!.body)).params.arguments as { query?: string; pages?: string[] };
    let structuredContent: object;
    if (args.pages) structuredContent = await search({ fetch: outside }, args);
    else {
      let hits: Hit[] | null = null;
      try { hits = await web(args.query ?? ''); } catch { /* reported below as an unavailable engine */ }
      structuredContent = { query: args.query, kind: 'any', decision: [], nonprofits: [], registrations: [], pages: [],
        sources: [{ id: 'web', label: 'Web search', provider: 'Brave Search', status: !hits ? 'unavailable' : hits.length ? 'ok' : 'empty', detail: '' }],
        web: (hits ?? []).map(h => ({ title: h.title, url: h.url, description: h.snippet })) };
    }
    return Response.json({ jsonrpc: '2.0', id: 1, result: { structuredContent } });
  } };
}
