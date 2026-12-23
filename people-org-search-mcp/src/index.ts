// People & Organization Search MCP, over Streamable HTTP (JSON responses). One read-only tool: `search`.
//
// A tool call is answered only when it arrives over a service binding, where the caller addresses INTERNAL below.
// A request routed by the public hostname can list the tool and read /health, and nothing more: the search keys
// held here cannot be spent from outside.
import { search, SearchError, tool, type Deps, type Fetcher } from "./search";

export interface Env {
  SOS_LOOKUP?: Fetcher;
  BRAVE_SEARCH_KEY?: string;
  GOOGLE_SEARCH_KEY?: string;
  GOOGLE_SEARCH_ENGINE?: string;
}
export const INTERNAL = "people-org-search-mcp.internal";
export const SERVER = { name: "people-org-search-mcp", title: "People & Organization Search MCP", version: "1.0.0" };

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };
const reply = (id: Rpc["id"], body: object) => Response.json({ jsonrpc: "2.0", id: id ?? null, ...body });
const deps = (env: Env): Deps => ({
  lookup: env.SOS_LOOKUP,
  braveKey: env.BRAVE_SEARCH_KEY?.trim() || undefined,
  googleKey: env.GOOGLE_SEARCH_KEY?.trim() || undefined,
  googleEngine: env.GOOGLE_SEARCH_ENGINE?.trim() || undefined,
});

export async function mcpResponse(request: Request, d: Deps) {
  if (request.method !== "POST") return new Response("Use POST for MCP requests.", { status: 405, headers: { allow: "POST" } });
  const rpc = (await request.json().catch(() => null)) as Rpc | null;
  if (!rpc || Array.isArray(rpc) || rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string")
    return reply(null, { error: { code: -32600, message: "Send one JSON-RPC 2.0 request." } });
  if (rpc.id === undefined) return new Response(null, { status: 202 }); // notifications
  switch (rpc.method) {
    case "initialize":
      return reply(rpc.id, {
        result: {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: SERVER,
          instructions:
            "People & Organization Search MCP: call search once and say what you are looking for. The server chooses among public records (the SOS Lookup MCP), Brave Search and Google, and reports which it used. For an exact record by State ID or EIN, call the SOS Lookup MCP instead.",
        },
      });
    case "ping":
      return reply(rpc.id, { result: {} });
    case "tools/list":
      return reply(rpc.id, { result: { tools: [tool] } });
    case "tools/call": {
      if (new URL(request.url).hostname !== INTERNAL)
        return reply(rpc.id, { error: { code: -32001, message: "Search is answered only over this server's service binding." } });
      if (rpc.params?.name !== tool.name || typeof (rpc.params?.arguments ?? {}) !== "object")
        return reply(rpc.id, { error: { code: -32602, message: "This server has one tool: search." } });
      try {
        const result = await search(d, rpc.params.arguments ?? {});
        console.log("search", JSON.stringify({ kind: result.kind, sources: result.sources.map((s) => [s.id, s.provider, s.status]) }));
        return reply(rpc.id, { result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } });
      } catch (e) {
        if (!(e instanceof SearchError)) console.warn("search failed", e instanceof Error ? e.message : e);
        return reply(rpc.id, {
          result: { isError: true, content: [{ type: "text", text: e instanceof SearchError ? e.message : "Search is unavailable. Try again." }] },
        });
      }
    }
  }
  return reply(rpc.id, { error: { code: -32601, message: "Unknown method " + rpc.method + "." } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return mcpResponse(request, deps(env));
    if (pathname === "/health") {
      const d = deps(env);
      return Response.json(
        {
          ok: true, server: SERVER.name, title: SERVER.title, mcp: "/mcp", tool: tool.name,
          sources: {
            "SOS Lookup MCP": d.lookup ? "bound" : "not bound",
            "Brave Search": d.braveKey ? "configured" : "not configured",
            "Google Programmable Search": d.googleKey && d.googleEngine ? "configured" : "not configured",
          },
        },
        { headers: { "cache-control": "no-store" } },
      );
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
