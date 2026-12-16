import { Failure, home } from "./authority";
import { organizationTool, type Fetcher } from "./sos-lookup";
import { schemes } from "../../sos-lookup-mcp/src/concepts";
import { findOrganization, type FindEnv } from "./find";
import { countries, usAreas } from "../../sos-lookup-mcp/src/countries";
import type { DirectoryEntry, DirectoryFilters, DirectoryPage, DirectoryQuery, FilterList, NewOrganization, Profile } from "../../sos-lookup-mcp/src/records";
import { registers } from "../../sos-lookup-mcp/src/states/registers";

type Person = { address: string; token: string };
type Input = Record<string, unknown>;
type Refusal = { error: string };
export type AdminEnv = FindEnv & {
  SOS_LOOKUP: Fetcher;
  SOS_DIRECTORY: {
    browse(query: DirectoryQuery): Promise<DirectoryPage | Refusal>;
    filters(query: DirectoryQuery): Promise<FilterList | Refusal>;
    profile(ref: string, name: string): Promise<Profile | Refusal>;
    flag(entries: DirectoryEntry[]): Promise<DirectoryEntry[]>;
    add(organization: NewOrganization, by: string): Promise<{ organization: DirectoryEntry; existed: boolean } | Refusal>;
    remove(id: string): Promise<{ removed: string } | Refusal>;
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

/** A state, the District of Columbia or a territory. Only states have a register to search. */
function areaCode(value: unknown) {
  if (typeof value !== "string" || !Object.hasOwn(usAreas, value)) throw new Failure(400, "Choose a US state or territory.");
  return value;
}
function countryCode(value: unknown) {
  if (typeof value !== "string" || !Object.hasOwn(countries, value)) throw new Failure(400, "Choose a country from the list.");
  return value;
}
function webAddress(value: unknown, label: string) {
  const text = field(value, label, 500);
  try { if (/^https?:$/.test(new URL(text).protocol)) return text; } catch { /* not an address */ }
  throw new Failure(400, `Enter ${label} that starts with https://.`);
}
/** Everything a steward may save, checked again here. The steward's own account is added by the caller. */
function newOrganization(value: unknown): NewOrganization {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Failure(400, "Say which organization to add.");
  const o = value as Input, given = (v: unknown) => v !== undefined && v !== null && v !== "";
  const optional = (v: unknown, label: string, max: number) => given(v) ? field(v, label, max) : undefined;
  const country = given(o.country) ? countryCode(o.country) : undefined, sources = o.sources ?? [];
  if (!Array.isArray(sources) || sources.length > 8) throw new Failure(400, "Give at most 8 sources.");
  const ein = given(o.ein) ? field(o.ein, "an EIN", 10).replace("-", "") : undefined;
  return {
    key: optional(o.key, "a record", 300) ?? "hand:" + crypto.randomUUID(), name: field(o.name, "an organization name", 300),
    kind: optional(o.kind, "a kind", 120), country, region: country === "US" && given(o.region) ? areaCode(o.region) : optional(o.region, "a state or province", 80),
    city: optional(o.city, "a city", 100), website: given(o.website) ? webAddress(o.website, "a website") : undefined, ein,
    source: optional(o.source, "a source", 200) ?? "Entered by hand",
    sources: sources.map((s: Input) => ({ title: field(s?.title, "a source title", 500), url: webAddress(s?.url, "a source address") })),
  };
}

function chosenFilters(value: unknown): DirectoryFilters | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Failure(400, "Choose filters from the lists.");
  return Object.fromEntries(Object.entries(value).map(([scheme, id]) => {
    if (!Object.hasOwn(schemes, scheme)) throw new Failure(400, "Choose filters from the lists.");
    return [scheme, field(id, "a filter", 60)];
  }));
}

/** Marks what the directory already has. A failure here leaves the marks off, and adding checks again. */
const flagged = (env: AdminEnv, entries: DirectoryEntry[]) =>
  entries.length ? env.SOS_DIRECTORY.flag(entries).catch(() => entries) : entries;

export async function adminOrganizations(env: AdminEnv, who: Person, input: Input) {
  if (!(await adminStatus(who)).admin)
    throw new Failure(403, "Only MyOrgWallet workspace stewards can open the admin directory.");

  if (input.action === "search") {
    const state = stateCode(input.state);
    const found = await organizationTool(env.SOS_LOOKUP, "organization.search", {
      name: field(input.name, "an organization name", 200, state === "CO" ? 2 : 3),
      jurisdiction: "US-" + state,
      limit: 50,
    }) as { candidates?: DirectoryEntry[]; stateCharities?: DirectoryEntry[] };
    return {
      ...found,
      ...(found.candidates && { candidates: await flagged(env, found.candidates) }),
      ...(found.stateCharities && { stateCharities: await flagged(env, found.stateCharities) }),
    };
  }
  if (input.action === "find") {
    const near = input.state !== undefined ? usAreas[areaCode(input.state)] : input.country !== undefined ? countries[countryCode(input.country)] : undefined;
    const found = await findOrganization(env, field(input.name, "an organization name", 200, 3), near);
    return { ...found, candidates: await flagged(env, found.candidates) };
  }
  let request: Promise<Profile | DirectoryPage | FilterList | Refusal | { removed: string } | { organization: DirectoryEntry; existed: boolean }>;
  if (input.action === "profile") {
    const ref = field(input.ref, "a registry reference", 120);
    const name = field(input.name, "a name", 500);
    request = env.SOS_DIRECTORY.profile(ref, name);
  } else if (input.action === "add") {
    const organization = newOrganization(input.organization);
    request = env.SOS_DIRECTORY.add(organization, who.address);
  } else if (input.action === "remove") {
    const id = field(input.id, "an organization", 60);
    request = env.SOS_DIRECTORY.remove(id);
  } else if (input.action === "browse" || input.action === "filters") {
    const source = input.source;
    if (source !== undefined && source !== "business" && source !== "nonprofit" && source !== "charity" && source !== "added")
      throw new Failure(400, "Choose a directory source.");
    const query: DirectoryQuery = {
      source,
      state: input.state === undefined ? undefined : areaCode(input.state),
      ...(input.country !== undefined && { country: countryCode(input.country) }),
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
