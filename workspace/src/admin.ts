import { Failure, home } from "./authority";
import { organizationTool, type Fetcher } from "./sos-lookup";
import { schemes } from "../../sos-lookup-mcp/src/concepts";
import type { DirectoryFilters, DirectoryPage, DirectoryQuery, FilterList, Profile } from "../../sos-lookup-mcp/src/records";
import { registers } from "../../sos-lookup-mcp/src/states/registers";

type Person = { address: string; token: string };
type Input = Record<string, unknown>;
type Refusal = { error: string };
export type AdminEnv = {
  SOS_LOOKUP: Fetcher;
  SOS_DIRECTORY: {
    browse(query: DirectoryQuery): Promise<DirectoryPage | Refusal>;
    filters(query: DirectoryQuery): Promise<FilterList | Refusal>;
    profile(ref: string, name: string): Promise<Profile | Refusal>;
  };
};

// Home verifies a current grant from myorgwallet-app.workspace or its governor.
// Neither a picker label, the selected wallet nor the domain custodian confers this role.
export async function adminStatus(who: Person) {
  const unavailable = new Failure(503, "FaithNet Home could not verify your admin access. Try again.");
  const response = await fetch(home + "/connect/related-orgs?view=myorgwallet-admin", {
    headers: { authorization: "Bearer " + who.token },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (response?.status === 401) throw new Failure(401, "Sign in at FaithNet Home again.");
  if (!response?.ok) throw unavailable;
  const result = await response.json().catch(() => null) as { person?: string; admin?: boolean } | null;
  if (result?.person !== who.address || typeof result.admin !== "boolean") throw unavailable;
  return { admin: result.admin };
}

function field(value: unknown, label: string, max: number, min = 1) {
  if (typeof value !== "string" || value.trim().length < min || value.length > max)
    throw new Failure(400, `Enter ${label} between ${min} and ${max} characters.`);
  return value.trim();
}
function stateCode(value: unknown) {
  if (typeof value !== "string" || !Object.hasOwn(registers, value))
    throw new Failure(400, "Choose a US state.");
  return value;
}

function chosenFilters(value: unknown): DirectoryFilters | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Failure(400, "Choose filters from the lists.");
  return Object.fromEntries(Object.entries(value).map(([scheme, id]) => {
    if (!Object.hasOwn(schemes, scheme)) throw new Failure(400, "Choose filters from the lists.");
    return [scheme, field(id, "a filter", 60)];
  }));
}

export async function adminOrganizations(env: AdminEnv, who: Person, input: Input) {
  if (!(await adminStatus(who)).admin)
    throw new Failure(403, "Only MyOrgWallet workspace stewards can open the admin directory.");

  if (input.action === "search") {
    const state = stateCode(input.state);
    return organizationTool(env.SOS_LOOKUP, "organization.search", {
      name: field(input.name, "a company or organization name", 200, state === "CO" ? 2 : 3),
      jurisdiction: "US-" + state,
      limit: 50,
    });
  }
  let request: Promise<Profile | DirectoryPage | FilterList | Refusal>;
  if (input.action === "profile") {
    const ref = field(input.ref, "a registry reference", 120);
    const name = field(input.name, "a name", 500);
    request = env.SOS_DIRECTORY.profile(ref, name);
  } else if (input.action === "browse" || input.action === "filters") {
    const source = input.source;
    if (source !== undefined && source !== "business" && source !== "nonprofit" && source !== "charity")
      throw new Failure(400, "Choose a directory source.");
    const query: DirectoryQuery = {
      source,
      state: input.state === undefined ? undefined : stateCode(input.state),
      name: input.name === undefined ? undefined : field(input.name, "a name", 200, 2),
      cursor: input.cursor === undefined ? undefined : field(input.cursor, "a page reference", 2048),
      filters: chosenFilters(input.filters),
    };
    request = input.action === "filters" ? env.SOS_DIRECTORY.filters(query) : env.SOS_DIRECTORY.browse(query);
  } else {
    throw new Failure(400, "Choose a directory action.");
  }
  const result = await request.catch(() => { throw new Failure(503, "The SOS directory is unavailable. Try again."); });
  if ("error" in result) throw new Failure(400, result.error);
  return result;
}
