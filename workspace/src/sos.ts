// Organization lookups for the MyOrgWallet web app, through the organization identity MCP (sos-mcp-faithnet) over
// a service binding. Read-only: search, resolve, and the people and filings the registries list.
import { Failure } from "./authority";

export type Fetcher = { fetch(req: Request): Promise<Response> };

export async function organizationTool(sos: Fetcher, name: string, args: Record<string, unknown>) {
  let res: Response;
  try {
    res = await sos.fetch(
      new Request("https://sos-mcp.faithnet.ai/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      }),
    );
  } catch {
    throw new Failure(503, "The organization registry is unavailable. Try again.");
  }
  const body = (await res.json().catch(() => null)) as {
    result?: { isError?: boolean; structuredContent?: object; content?: { text?: string }[] };
  } | null;
  if (!res.ok || !body?.result) throw new Failure(503, "The organization registry is unavailable. Try again.");
  if (body.result.isError) throw new Failure(400, body.result.content?.[0]?.text ?? "The lookup failed.");
  return body.result.structuredContent ?? {};
}

const text = (v: unknown, what: string, max: number) => {
  if (typeof v !== "string" || !v.trim()) throw new Failure(400, `Give ${what}.`);
  if (v.length > max) throw new Failure(400, `The ${what} is too long.`);
  return v.trim();
};

export const searchOrganizations = async (sos: Fetcher, input: Record<string, unknown>) =>
  organizationTool(sos, "organization.search", {
    name: text(input.name, "an organization name", 200),
    jurisdiction: typeof input.jurisdiction === "string" && input.jurisdiction ? input.jurisdiction : "US-CO",
    limit: 10,
  });

export const resolveOrganization = async (sos: Fetcher, input: Record<string, unknown>) => ({
  organization: await organizationTool(sos, "organization.resolve", { ref: text(input.ref, "a reference", 120) }),
});

export async function organizationDetails(sos: Fetcher, input: Record<string, unknown>) {
  const ref = text(input.ref, "a reference", 120);
  const [people, history] = await Promise.all([
    organizationTool(sos, "organization.getOfficers", { ref }),
    organizationTool(sos, "organization.getFilingHistory", { ref }),
  ]);
  return { people, history };
}

