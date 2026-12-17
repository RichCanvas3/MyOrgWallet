// What the assistant is given to work with: the two MCP servers it reads through, a reading model and a browser. Each is a binding
// in wrangler.toml. A missing one is reported as not configured, and the rest of the assistant goes on.
export interface McpBinding { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
export interface KvLike { get(key: string): Promise<string | null>; put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>; delete(key: string): Promise<void> }
export interface AiBinding { run(model: string, input: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown> }
export interface BrowserRun { quickAction(action: 'screenshot', options: Record<string, unknown>): Promise<Response> }
export interface Env {
  readonly SOS_LOOKUP_MCP?: McpBinding;
  readonly SOS_LOOKUP_MCP_URL?: string;
  /** The People & Organization Search MCP: web search and the reading of public pages. */
  readonly PEOPLE_ORG_SEARCH_MCP?: McpBinding;
  readonly KNOWLEDGE_MCP?: McpBinding;
  readonly DISCOVERY_MCP?: McpBinding;
  /** The model that answers typed words, on Workers AI. */
  readonly AI?: AiBinding;
  readonly ASK_MODEL?: string;
  /** Claude, which reads public pages. */
  readonly ANTHROPIC_API_KEY?: string;
  readonly RESEARCH_MODEL?: string;
  /** A free api.data.gov key for the Federal Audit Clearinghouse. Absent: its shared demo key, good for a few requests an hour. */
  readonly FAC_API_KEY?: string;
  readonly BROWSER?: BrowserRun;
  readonly GRANTS?: KvLike;
}
