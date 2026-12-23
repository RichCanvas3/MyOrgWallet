// SOS Lookup MCP over Streamable HTTP (JSON responses): organization identity tools over Secretary of State, IRS, GLEIF and
// federal registries. Every tool is read-only; syncing runs only on the Worker's schedule.
import { PHASES, published, publishedPage } from "./profiles";
import type { ProfileQuery, PublishedProfile } from "./profile/directory";
import { Refusal } from "./profile/fields";
import { searchAuthorities } from "./authorities";
import { findNonprofits } from "./store";
import { PUBLIC_SOURCES, readPublicSource } from "./public-source";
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
    "The organization: <registration authority>:<registration number> such as RA000599:<Colorado entity ID> or RA000607:<Idaho number>, ein:<EIN>, lei:<LEI>, US-CO-SOS-CHARITIES:<charity ID> or uei:<UEI>. organization.search returns these.",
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
    "Find a legal organization by name across the business register of the state you name (all 50 states; organization.syncStatus says how each is read), Colorado charity registrations, IRS tax-exempt organizations (EINs), GLEIF LEIs and, when configured, OpenCorporates, SAM.gov and SEC. Returns candidates with a ref for the other tools.",
    {
      name: { type: "string", minLength: 2, maxLength: 200 },
      jurisdiction: { type: "string", default: "US-CO", description: "US-<state>, any of the 50 states." },
      limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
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
  tool(
    "organization.findNonprofits",
    "List IRS tax-exempt organizations in a state by city, by NTEE code (what the organization does, e.g. P for human services, I21 for youth violence prevention) and by words in the name. Returns a name, city, state, EIN and NTEE code for each, and the total that match. Use it to find organizations of a kind in a place; use organization.search to find one by name.",
    {
      state: { type: "string", default: "CO", description: "Two-letter state, any of the 50." },
      city: { type: "string", maxLength: 80 },
      ntee: { type: "string", maxLength: 4, description: "An NTEE major group letter or a longer code prefix." },
      keyword: { type: "string", maxLength: 100, description: "Words that must appear in the name." },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      offset: { type: "integer", minimum: 0, default: 0 },
    },
  ),
  tool(
    "organization.readPublicSource",
    "One exact read of a named public record source by a key the caller already holds. colorado-open-data: rows of a Colorado Secretary of State dataset (business register 4ykn-tg5h, charity disclosures 37wu-kn3g, charitable purpose 7jm9-f28m, reported officers mr4v-jz8u, transaction history casm-dbbj, trade names u7sb-g482) by select, where, order and limit. irs-exempt-organizations: the IRS Business Master File row for an EIN, or for a legal name and mailing city. propublica-nonprofit-explorer: the filing summary for an EIN, any state. nonprofit-search: IRS tax-exempt organizations in any state by name. irs-form-990: what the newest open Form 990 for an EIN says: mission, website, office phone, officers and programs. state-business-register: the business with this legal name or number on any of the 50 state registers. 13 states are read from the state itself. The others refuse automated searches: their answer comes from the state's charity registry, GLEIF or OpenCorporates (the row's `via`) or is access_required, and `register.searchPage` is where a person can look. Beside the rows, `taxExempt` lists the IRS tax-exempt organizations of that name in the state (all 50 states), and `charities` the state charity registry's entries with their standing to ask for donations (California, Maryland, Minnesota, Ohio and South Carolina). `registeredElsewhere` lists organizations of that name formed in the state and registered in another one (from AK, CO, CT, FL, NY and OR): the number and status there are the other state's. `unread` names a list that could not be read, so its being empty means nothing. Returns the source's URL, when it was read and an outcome (ok, not_found_in_source, ambiguous_match, rate_limited, access_required, source_unavailable, parse_failed).",
    {
      source: { type: "string", enum: PUBLIC_SOURCES },
      state: { type: "string", description: "nonprofit-search (optional) and state-business-register: a two-letter state." },
      number: { type: "string", description: "state-business-register: the registration number, in place of a name or with one. New Jersey needs the name too." },
      dataset: { type: "string", description: "colorado-open-data: the dataset ID." },
      select: { type: "string", description: "colorado-open-data: comma-separated columns." },
      where: { type: "string", description: "colorado-open-data: the SoQL filter." },
      order: { type: "string" },
      limit: { type: "integer", minimum: 1, maximum: 2000, default: 2 },
      maxBytes: { type: "integer", minimum: 1000, maximum: 4000000, default: 250000 },
      ein: { type: "string", description: "Nine digits, with or without the hyphen." },
      name: { type: "string", description: "A name: irs-exempt-organizations (with city), nonprofit-search or state-business-register." },
      city: { type: "string" },
      period: { type: "string", description: "irs-form-990: the tax period of an earlier return to read, as YYYY-MM. Without it the newest return is read." },
      detail: { type: "boolean", description: "irs-form-990: also return the filing in full as `detail`: grants with each recipient's EIN, where the money went, what it owned and owed, governance, and its explanations. Organization totals only." },
    },
    ["source"],
  ),
  tool(
    "organization.getProfile",
    "The MyOrgWallet directory's own profile of an organization: what it does, its phase and topics, website, place, identifiers and the source of each. Its directory ID stays the same, so a system that copies it can keep the ID and ask again. People are not in this answer.",
    { ref: { type: "string", description: "A directory ID such as ein-123456789, or an EIN." } }, ["ref"],
  ),
  tool(
    "organization.listProfiles",
    "Organizations that have a directory profile, 50 at a time, by phase, topic, state, list or part of the name. With `since`, the ones changed after that time, oldest change first, so a copy can be kept current. Give `next` back as `cursor` for the next page.",
    {
      name: { type: "string" }, state: { type: "string", description: "Two letters, such as CO." },
      phase: { type: "string", enum: PHASES }, topic: { type: "string", description: "Such as foster care." },
      collection: { type: "string", description: "A list the directory loaded." }, since: { type: "string", description: "A date or time, such as 2026-12-17." }, cursor: { type: "string" },
    },
  ),
  tool("organization.syncStatus", "How current each synced registry is, how each of the 50 state registers is read, and which live sources are configured."),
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
      return searchOrganizations(ctx, query, jurisdiction, Math.min(Math.max(Number(args.limit) || 10, 1), 50));
    }
    case "organization.findNonprofits": {
      const state = typeof args.state === "string" && /^[A-Za-z]{2}$/.test(args.state.trim()) ? args.state.trim().toUpperCase() : "CO";
      const opt = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
      const city = opt(args.city, 80), ntee = opt(args.ntee, 4), keyword = opt(args.keyword, 100);
      if (!city && !ntee && !keyword) throw new RefError("Give a city, an NTEE code or a keyword.");
      const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 100), offset = Math.max(Number(args.offset) || 0, 0);
      const found = await findNonprofits(ctx.db, { state, city, ntee, keyword, limit, offset });
      const ein = (v: string) => v.slice(0, 2) + "-" + v.slice(2);
      return {
        total: found.total, offset, source: "IRS Exempt Organizations Business Master File",
        // A place is the city and state. The street the IRS lists is left out: a caller listing organizations has no use for it.
        organizations: found.rows.map((r) => ({ ref: "ein:" + ein(r.ein), name: r.name, dba: r.dba, city: r.city, state: r.state,
          ein: ein(r.ein), ntee: r.ntee, subsection: r.subsection, ruling: r.ruling })),
      };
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
    case "organization.readPublicSource":
      return readPublicSource({ db: ctx.db, fetch: ctx.fetch, socrataToken: ctx.socrataToken, openCorporatesToken: ctx.openCorporatesToken, now: ctx.now }, args);
    case "organization.getProfile": {
      const p = await published(ctx.db, str(args.ref, "a directory ID or an EIN")).catch(asRefError);
      if (!p) throw new RefError("The directory has no profile of this organization yet.");
      return unnamed(p);
    }
    case "organization.listProfiles": {
      const { name, state, phase, topic, collection, since, cursor } = args as ProfileQuery, page = await publishedPage(ctx.db, { name, state, phase, topic, collection, since, cursor }).catch(asRefError);
      return { ...page, profiles: page.profiles.map(unnamed) };
    }
    case "organization.syncStatus":
      return syncStatus(ctx);
  }
  throw new RefError("Unknown tool " + name + ".");
}

/** This endpoint answers anyone, so nobody's name is in it. A system with its own agreement reads names and IDs over DirectoryFeed (index.ts). */
const unnamed = ({ people: _people, ...profile }: PublishedProfile) => profile;
const asRefError = (e: unknown): never => { throw e instanceof Refusal ? new RefError(e.message) : e; };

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
          serverInfo: { name: "sos-lookup-mcp", title: "SOS Lookup MCP", version: "2.0.0" },
          instructions:
            "SOS Lookup MCP: organization identity from Secretary of State, IRS and GLEIF records. Start with organization.search to get a ref, then organization.resolve. Registry data establishes that an organization exists and who is listed for it; it never establishes that a person may act for it.",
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
