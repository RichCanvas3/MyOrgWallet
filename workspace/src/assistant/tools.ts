// THE MCP SERVERS THIS ENDPOINT CALLS, AND THE ONE WAY TO CALL THEM.
//
// Everything this endpoint learns about a person or an organization from outside the workspace comes through one of
// two MCP servers, both kept in the MyOrgWallet repository:
//
//   SOS Lookup MCP                      an exact record by a key already held: a State ID, a filing document ID or an
//                                       EIN. Secretary of State, IRS and ProPublica records (`organization.*` tools).
//   People & Organization Search MCP    finding people or organizations by words, kind and place. One tool, `search`.
//                                       That server decides whether to ask public records (through the SOS Lookup
//                                       MCP), Brave or Google, and says which it used.
//
// Two more hold what is already known rather than what is looked up fresh:
//
//   Knowledge MCP                       the workspace's own knowledge base (apps/knowledge): the steward-approved
//                                       directory the vault sends it, the published ontology graph, and public web
//                                       excerpts read during research. Searched by meaning (`knowledge.search`).
//   Discovery MCP                       the town's public knowledge graph of named agents (ap-town): organizations,
//                                       people, services and what they offer (`search_agents`, `get_agent`).
//
// No module here fetches a search engine, a register or a website itself. Whether the code or a model decided to
// look something up, the lookup is a `tools/call` made by `callTool`, and each one is written to the log by name.
import type { Env, McpBinding } from './env.js';

export interface McpServer { id: string; name: string; url: string }
export const SOS_LOOKUP_MCP: McpServer = { id: 'sos-lookup-mcp', name: 'SOS Lookup MCP', url: 'https://sos-lookup-mcp.faithnet.ai/mcp' };
/** Reached over its service binding only: this address is not routed on the public internet. */
export const PEOPLE_ORG_SEARCH_MCP: McpServer = { id: 'people-org-search-mcp', name: 'People & Organization Search MCP',
  url: 'https://people-org-search-mcp.internal/mcp' };
/** The workspace knowledge base. Reached over its service binding only. */
export const KNOWLEDGE_MCP: McpServer = { id: 'knowledge-mcp', name: 'Knowledge MCP', url: 'https://knowledge-mcp.internal/mcp' };
/** The town's discovery knowledge graph. Reached over its service binding only: it has no public hostname. */
export const DISCOVERY_MCP: McpServer = { id: 'discovery-mcp', name: 'Discovery MCP', url: 'https://discovery-mcp.internal/mcp' };
/** The search server's one tool. */
export const SEARCH_TOOL = 'search';
/** The SOS Lookup MCP's exact read of a named public record source. */
export const PUBLIC_SOURCE_TOOL = 'organization.readPublicSource';

export interface ToolCall {
  server: string; tool: string;
  /** Who decided to make the call. The call itself is the same either way. */
  by: 'code' | 'model';
  ok: boolean; ms: number; error?: string;
}
export class ToolError extends Error {
  /** `refused`: the server answered and declined. `unavailable`: no usable answer arrived. */
  constructor(readonly kind: 'refused' | 'unavailable', message: string) { super(message); }
}
export interface CallOptions {
  /** The transport when the server has no service binding here (tests, a local run). */
  f?: typeof fetch;
  timeout?: number; maxBytes?: number; by?: ToolCall['by'];
  /** Collects this request's calls, for a caller that reports them. */
  calls?: ToolCall[];
}

const binding = (env: Env, server: McpServer): McpBinding | undefined =>
  server === SOS_LOOKUP_MCP ? env.SOS_LOOKUP_MCP : server === PEOPLE_ORG_SEARCH_MCP ? env.PEOPLE_ORG_SEARCH_MCP
    : server === KNOWLEDGE_MCP ? env.KNOWLEDGE_MCP : server === DISCOVERY_MCP ? env.DISCOVERY_MCP : undefined;
const address = (env: Env, server: McpServer) => (server === SOS_LOOKUP_MCP && env.SOS_LOOKUP_MCP_URL) || server.url;

// Bound both wire time and decompressed size, including streams without a Content-Length.
async function body(res: Response, max: number) {
  if (!res.ok || res.redirected || !res.body || Number(res.headers.get('content-length')) > max) {
    await res.body?.cancel();
    throw new ToolError('unavailable', 'unavailable');
  }
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let bytes = 0, text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    if ((bytes += value.byteLength) > max) {
      await reader.cancel();
      throw new ToolError('unavailable', 'the answer exceeds the limit');
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** One MCP `tools/call`. Returns the tool's structured content; throws a ToolError otherwise. */
export async function callTool<T = Record<string, unknown>>(env: Env, server: McpServer, tool: string,
  args: Record<string, unknown>, options: CallOptions = {}): Promise<T> {
  const started = Date.now();
  const call: ToolCall = { server: server.name, tool, by: options.by ?? 'code', ok: false, ms: 0 };
  try {
    const bound = binding(env, server);
    const init: RequestInit = {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(options.timeout ?? 20000),
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
    };
    const res = bound ? await bound.fetch(address(env, server), init) : await (options.f ?? fetch)(address(env, server), init);
    const reply = await body(res, options.maxBytes ?? 2_000_000) as { jsonrpc?: string; id?: unknown; error?: { message?: string };
      result?: { isError?: boolean; structuredContent?: T; content?: { text?: string }[] } } | null;
    if (!reply?.result || reply.error) throw new ToolError('unavailable', 'unavailable');
    if (reply.result.isError) throw new ToolError('refused', String(reply.result.content?.[0]?.text ?? 'refused').slice(0, 200));
    call.ok = true;
    return (reply.result.structuredContent ?? JSON.parse(reply.result.content?.[0]?.text ?? '{}')) as T;
  } catch (error) {
    const failure = error instanceof ToolError ? error : new ToolError('unavailable', 'unavailable');
    call.error = failure.message;
    throw failure;
  } finally {
    call.ms = Date.now() - started;
    options.calls?.push(call);
    console.log('tool call', JSON.stringify(call));
  }
}

export type Outcome = 'ok' | 'not_found_in_source' | 'ambiguous_match' | 'rate_limited' | 'access_required' | 'source_unavailable' | 'parse_failed';
export interface PublicSource<Row = Record<string, string>> {
  source: string; label: string; url: string; observedAt: string; date?: string; outcome: Outcome;
  rows?: Row[]; record?: unknown;
}
/** An exact read of a named public record source, through the SOS Lookup MCP. A failed call reads as an unavailable source. */
export async function readPublicSource<Row = Record<string, string>>(env: Env, args: Record<string, unknown>,
  options: CallOptions = {}): Promise<PublicSource<Row>> {
  try { return await callTool<PublicSource<Row>>(env, SOS_LOOKUP_MCP, PUBLIC_SOURCE_TOOL, args, { maxBytes: 5_000_000, ...options }); }
  catch { return { source: String(args.source), label: '', url: '', observedAt: new Date().toISOString(), outcome: 'source_unavailable', rows: [], record: null }; }
}

export interface SearchSource { id: string; label: string; provider: string | null; status: 'ok' | 'empty' | 'unavailable' | 'skipped'; detail: string }
export interface SearchAnswer {
  query: string; kind: string; decision: string[]; sources: SearchSource[];
  nonprofits: Record<string, string | null>[]; registrations: Record<string, string | null>[];
  web: { title?: unknown; url?: unknown; description?: unknown }[];
  pages: { url: string; outcome: Outcome; body: string }[];
}
/** The one search call. The server chooses the sources. */
export const search = (env: Env, args: Record<string, unknown>, options: CallOptions = {}) =>
  callTool<SearchAnswer>(env, PEOPLE_ORG_SEARCH_MCP, SEARCH_TOOL, args, options);

/** One official page, read by the search server. Nothing here requests a website directly. `reading` is for a page read for its words: redirects
 *  are followed, a long page is cut, and `url` says where it was read. Without it the page is exactly the address asked for, or nothing. */
export async function readPage(env: Env, url: string, limit: number, options: CallOptions = {}, reading = false): Promise<{ outcome: Outcome; body: string; url?: string }> {
  try {
    const answer = await search(env, { pages: [url], maxPageBytes: limit, ...(reading && { partialPages: true, followRedirects: true }) }, { timeout: 11_000, maxBytes: limit * 3 + 64 * 1024, ...options });
    const page = Array.isArray(answer.pages) ? answer.pages[0] : undefined;
    return page && typeof page.body === 'string' ? { outcome: page.outcome, body: page.outcome === 'ok' ? page.body : '', ...(page.url && { url: page.url }) }
      : { outcome: 'source_unavailable', body: '' };
  } catch { return { outcome: 'source_unavailable', body: '' }; }
}
