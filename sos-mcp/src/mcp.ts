// MCP over Streamable HTTP (JSON responses): organization identity tools over Secretary of State, IRS, GLEIF and
// federal registries. Every tool is read-only; syncing runs only on the Worker's schedule.
import { searchAuthorities } from "./authorities";
import {
  RefError,
  filingHistory,
  officers,
  resolveOrganization,
  searchOrganizations,
  syncStatus,
  verifyRepresentative,
  type Context,
} from "./organization";

const ref = {
  type: "string",
  description:
    "The organization: RA000599:<Colorado entity ID>, ein:<EIN>, lei:<LEI>, US-CO-SOS-CHARITIES:<charity ID> or uei:<UEI>. organization.search returns these.",
};
const tool = (name: string, description: string, properties: object = {}, required: string[] = []) => ({
  name,
  description,
  inputSchema: { type: "object", properties, required },
  annotations: { readOnlyHint: true, openWorldHint: true },
});
const tools = [
  tool(
    "organization.search",
    "Find a legal organization by name across the Secretary of State (Colorado synced), Colorado charity registrations, IRS tax-exempt organizations (EINs), GLEIF LEIs and, when configured, OpenCorporates, SAM.gov and SEC. Returns candidates with a ref for the other tools.",
    {
      name: { type: "string", minLength: 2, maxLength: 200 },
      jurisdiction: { type: "string", default: "US-CO", description: "US-<state>. Colorado is synced today." },
      limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
    },
    ["name"],
  ),
  tool(
    "organization.resolve",
    "The canonical organization for a ref: legal name, type, formation, legal status, address, registered agent, website, every registration and identifier found, and the evidence for each.",
    { ref },
    ["ref"],
  ),
  tool("organization.getRegistrations", "Every registration of the organization: business, charity, tax-exempt, LEI and home-jurisdiction registrations, each by registration authority and local ID.", { ref }, ["ref"]),
  tool("organization.getIdentifiers", "The organization's identifiers (Secretary of State ID, EIN, LEI, charity ID, UEI, CIK) with the authority that issued each.", { ref }, ["ref"]),
  tool(
    "organization.verifyLegalStatus",
    "Whether the organization legally exists and is in good standing, according to its registration authority, with the evidence.",
    { ref },
    ["ref"],
  ),
  tool("organization.getFilingHistory", "Recent Secretary of State filings and registered trade names (DBAs).", { ref }, ["ref"]),
  tool("organization.getOfficers", "People the registries list for the organization: the registered agent and, for charities, officers and directors, plus the charitable purpose.", { ref }, ["ref"]),
  tool("organization.getEvidence", "The PROV evidence behind each fact: source, retrieval time, how it was matched, and confidence.", { ref }, ["ref"]),
  tool(
    "organization.verifyRepresentative",
    "Whether public registries list a person in a role for the organization. Reports relationship evidence only: registry data never establishes signing authority.",
    { ref, personName: { type: "string", minLength: 3, maxLength: 120 } },
    ["ref", "personName"],
  ),
  tool(
    "organization.listRegistrationAuthorities",
    "Look up registration authorities in GLEIF's directory (about 1,150 registries) by code, country code or name, e.g. RA000599 or 'Colorado'.",
    { query: { type: "string", minLength: 2, maxLength: 100 } },
    ["query"],
  ),
  tool("organization.syncStatus", "How current each synced registry is, and which live sources are configured."),
];

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };
const reply = (id: Rpc["id"], body: object) => Response.json({ jsonrpc: "2.0", id: id ?? null, ...body });
const str = (v: unknown, name: string, max = 200) => {
  if (typeof v !== "string" || !v.trim()) throw new RefError(`Give ${name}.`);
  return v.trim().slice(0, max);
};

export async function callTool(ctx: Context, name: string, args: Record<string, unknown>): Promise<object> {
  switch (name) {
    case "organization.search": {
      const query = str(args.name, "a name");
      if (query.length < 2) throw new RefError("Enter at least two characters.");
      const jurisdiction = typeof args.jurisdiction === "string" && args.jurisdiction.trim() ? args.jurisdiction : "US-CO";
      return searchOrganizations(ctx, query, jurisdiction, Math.min(Math.max(Number(args.limit) || 10, 1), 25));
    }
    case "organization.resolve":
      return resolveOrganization(ctx, str(args.ref, "a ref"));
    case "organization.getRegistrations": {
      const o = await resolveOrganization(ctx, str(args.ref, "a ref"));
      return { ref: o.ref, legalName: o.legalName, registrations: o.registrations };
    }
    case "organization.getIdentifiers": {
      const o = await resolveOrganization(ctx, str(args.ref, "a ref"));
      return { ref: o.ref, legalName: o.legalName, identifiers: o.identifiers };
    }
    case "organization.verifyLegalStatus": {
      const o = await resolveOrganization(ctx, str(args.ref, "a ref"));
      const primary = o.registrations.find((r) => r.kind === "business") ?? o.registrations[0];
      return {
        ref: o.ref,
        legalName: o.legalName,
        ...o.legalStatus,
        asOf: o.evidence.find((e) => e.id === primary?.evidence)?.sourceUpdated ?? null,
        evidence: o.evidence.filter((e) => e.id === primary?.evidence),
      };
    }
    case "organization.getFilingHistory":
      return filingHistory(ctx, str(args.ref, "a ref"));
    case "organization.getOfficers":
      return officers(ctx, str(args.ref, "a ref"));
    case "organization.getEvidence": {
      const o = await resolveOrganization(ctx, str(args.ref, "a ref"));
      return { ref: o.ref, legalName: o.legalName, evidence: o.evidence, sources: o.sources };
    }
    case "organization.verifyRepresentative":
      return verifyRepresentative(ctx, str(args.ref, "a ref"), str(args.personName, "the person's name", 120));
    case "organization.listRegistrationAuthorities":
      return { authorities: await searchAuthorities(ctx.db, str(args.query, "a code, country or name", 100)) };
    case "organization.syncStatus":
      return syncStatus(ctx);
  }
  throw new RefError("Unknown tool " + name + ".");
}

export async function mcpResponse(request: Request, ctx: Context) {
  if (request.method !== "POST")
    return new Response("Use POST for MCP requests.", { status: 405, headers: { allow: "POST" } });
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
          serverInfo: { name: "sos-mcp", title: "Organization identity (Secretary of State, IRS, GLEIF)", version: "2.0.0" },
          instructions:
            "Start with organization.search to get a ref, then organization.resolve. Registry data establishes that an organization exists and who is listed for it; it never establishes that a person may act for it.",
        },
      });
    case "ping":
      return reply(rpc.id, { result: {} });
    case "tools/list":
      return reply(rpc.id, { result: { tools } });
    case "tools/call": {
      const name = rpc.params?.name;
      const args = rpc.params?.arguments ?? {};
      if (typeof name !== "string" || typeof args !== "object")
        return reply(rpc.id, { error: { code: -32602, message: "Give a tool name and arguments." } });
      try {
        const result = await callTool(ctx, name, args);
        return reply(rpc.id, { result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } });
      } catch (e) {
        if (!(e instanceof RefError)) console.warn("Organization tool failed", name, e instanceof Error ? e.message : e);
        return reply(rpc.id, {
          result: {
            isError: true,
            content: [{ type: "text", text: e instanceof RefError ? e.message : "The registry data is unavailable. Try again." }],
          },
        });
      }
    }
  }
  return reply(rpc.id, { error: { code: -32601, message: "Unknown method " + rpc.method + "." } });
}
