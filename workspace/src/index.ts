import { claimOrganization, findClaimable, ownClaims, withDirectory } from "./claims";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { createHash, randomBytes } from "node:crypto";
import type { Address } from "viem";
import { definitionDigest } from "@agenticprimitives/capability-claims";
import {
  home,
  owner,
  Failure,
  namedAgent,
  organization,
  verifyWire,
  type Kv,
  type AuthorityEnv,
} from "./authority";
import { AuthError, verifyRequest } from "./home-session";
import { requirePlaybook } from "./playbook-gate";
import { approvedDefinition, recordType } from "./vault";
import {
  answerWithPlaybook,
  askOrganization,
  type Ai,
  type SigningEnv,
} from "./harness";
import type { ServiceWire } from "./service-wire";
import domain from "../domain.json";
import {
  issuerConfiguration,
  issuerStatus,
  issueStatement,
  issueValidation,
  registerIssuer,
  workspaceAgent,
  type IssuerEnv,
} from "./issuer";
import { publishSkill, requestPublication, validTicket } from "./publication";
import { listPublicAttestations } from "./public-attestations";
import {
  confirmEmailBadge,
  listOrganizations,
  prepareBadge,
  prepareOrgEmail,
  confirmOrgEmail,
  readBalance,
} from "./wallet-skills";
import { organizationDetails, resolveOrganization, searchOrganizations, type Fetcher } from "./sos-lookup";
import { adminOrganizations, adminStatus, type AdminEnv } from "./admin";
import { directoryAssistant, type DirectoryEnv } from "./directory-assistant";
import { vetOrganization } from "./vet";
import { registrationDraft } from "./registration";
import { challenge, checkDomain, normalizeDomain } from "./domain";
import { nextStep, onboardingInput } from "./onboarding";

interface Env extends AuthorityEnv, SigningEnv, IssuerEnv, AdminEnv {
  GRANTS: Kv;
  /** Home account names that may use the site while it is coming soon (comma separated). A secret, so a deploy keeps it. */
  EARLY_ACCESS?: string;
  MCP: { fetch(req: Request): Promise<Response> };
  SKILLS: { fetch(req: Request): Promise<Response> };
  SOS_LOOKUP: Fetcher;
  /** The profiles and people beside the directory's own listings. */
  SOS_DIRECTORY: AdminEnv["SOS_DIRECTORY"] & DirectoryEnv["SOS_DIRECTORY"];
  AI: Ai;
}
// The MyOrgWallet web app calls /a2a from these origins with the person's Home ID token.
const walletOrigins = new Set([
  "https://myorgwallet.com",
  "https://myorgwallet.faithnet.ai",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
]);
// Other FaithNet apps may ask this workspace to find an organization and draft its registration badge, with their own
// Home ID token. These are reads of public registries: nothing is signed, and nothing about the caller is disclosed.
// Issuing still needs the holder's approval at Home (myorgwallet.credential.issue), and a validated registration its
// validator's (myorgwallet.validation.issue).
const partnerOrigins = new Set([
  "https://saltexchange.faithnet.town",
  "https://saltexchange.faithnet.estate",
  "https://saltexchange-web-faithnet.richardpedersen3.workers.dev",
]);
const partnerSkills = new Set([
  "myorgwallet.org.search",
  "myorgwallet.org.resolve",
  "myorgwallet.org.details",
  "myorgwallet.org.registration-draft",
  "myorgwallet.org.vet",
]);
const skillsOrigins = new Set([
  "https://skills.faithnet.io",
  "https://skills.faithnet.town",
  "https://skills-web-7ar.pages.dev",
  "http://localhost:5190",
]);
const app = new Hono<{ Bindings: Env }>();
/** Who may use the site before it opens: Home account names, comma separated, in the EARLY_ACCESS setting. None set lets nobody in. */
export const earlyAccess = (env: { EARLY_ACCESS?: string }, names: string[]) => {
  const allowed = (env.EARLY_ACCESS ?? "").split(",").map((n) => n.trim().toLowerCase()).filter(Boolean);
  return names.some((n) => allowed.includes(n));
};
const session = (r: Request, auds = "myorgwallet") =>
  verifyRequest(r, { HOME_URL: home, SESSION_AUDS: auds });
const workspaceName = domain.charterLabel + ".workspace";
const workspace = () => namedAgent(workspaceName);
const wireKey = (identity: string, peer?: string) =>
  "wire/" + identity + "/" + (peer ?? "service");
const read = async <T>(store: Kv, key: string): Promise<T | null> =>
  JSON.parse((await store.get(key)) ?? "null");
app.use("*", async (c, next) => {
  const origin = c.req.header("origin");
  if (
    origin &&
    ((c.req.path === "/releases/sync" && skillsOrigins.has(origin)) ||
      (c.req.path === "/a2a" && (walletOrigins.has(origin) || partnerOrigins.has(origin))) ||
      /^https:\/\/(?:[a-z0-9-]+\.)?faithnet\.me$/.test(origin))
  ) {
    c.header("access-control-allow-origin", origin);
    c.header("vary", "Origin");
    c.header("access-control-allow-headers", "authorization,content-type,a2a-version");
    c.header("access-control-allow-methods", "GET,POST,OPTIONS");
  }
  c.header("cache-control", "no-store");
  if (c.req.method === "OPTIONS") return c.body(null, 204);
  await next();
});
app.onError((e, c) => {
  if (!(e instanceof Failure || e instanceof AuthError))
    console.warn("Workspace request failed", e.name, e.message);
  return c.json(
    {
      error:
        e instanceof Failure || e instanceof AuthError
          ? e.message
          : "The workspace service is unavailable.",
    },
    (e instanceof Failure ? e.status : e instanceof AuthError ? 401 : 503) as ContentfulStatusCode,
  );
});
app.get("/.well-known/agent-card.json", (c) =>
  c.json({
    name: workspaceName,
    description:
      "Answer wallet questions, prepare record drafts and consult the selected FaithNet organization.",
    version: "1.0.0",
    supportedInterfaces: [
      {
        url: new URL("/a2a", c.req.url).href,
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    capabilities: { streaming: false, pushNotifications: false },
    skills: [
      {
        id: "myorgwallet.credential.issue",
        name: "Issue a holder-provided statement",
        description:
          "Issue a private credential under the organization’s registered issuing key.",
        tags: ["credentials"],
      },
      {
        id: publishSkill,
        name: "Request holder publication",
        description:
          "Route a credential reference to its holder for attestation on FaithNet.",
        tags: ["attestations"],
      },
      {
        id: "myorgwallet.attestations.list",
        name: "Public attestations",
        description: "Read the connected account’s attestations from FaithNet.",
        tags: ["attestations"],
      },
      {
        id: "myorgwallet.account.organizations",
        name: "Your organizations",
        description: "List the organizations FaithNet Home shows for the connected person.",
        tags: ["accounts"],
      },
      {
        id: "myorgwallet.account.balance",
        name: "Balance",
        description: "Read the connected person's FaithNet balance.",
        tags: ["accounts"],
      },
      {
        id: "myorgwallet.badge.prepare",
        name: "Prepare a personal badge",
        description: "Ask FaithNet Home to prepare a LinkedIn, Google or email verification for the person's vault. For email, Home sends a code to the address.",
        tags: ["credentials"],
      },
      {
        id: "myorgwallet.badge.confirm",
        name: "Confirm an email badge",
        description: "Relay the emailed 6-digit code to FaithNet Home, which signs the email badge.",
        tags: ["credentials"],
      },
      {
        id: "myorgwallet.org.search",
        name: "Find an organization",
        description: "Search the Secretary of State, charity, IRS and GLEIF registries by name: state ID, status, type and EIN where public.",
        tags: ["organizations"],
      },
      {
        id: "myorgwallet.org.resolve",
        name: "Organization identity",
        description: "Every registration and identifier for an organization (state ID, EIN, LEI, charity ID), with the evidence for each.",
        tags: ["organizations"],
      },
      {
        id: "myorgwallet.org.details",
        name: "Organization people and filings",
        description: "The registered agent, charity officers and recent Secretary of State filings and trade names.",
        tags: ["organizations"],
      },
      {
        id: "myorgwallet.org.registration-draft",
        name: "State registration badge draft",
        description: "The claims and statement for an organization's State registration badge, from its Secretary of State record. The issuer checks them again before signing.",
        tags: ["organizations", "credentials"],
      },
      {
        id: "myorgwallet.org.vet",
        name: "Vet a registration",
        description: "Compare an organization and a person with a Secretary of State record, the people it lists and the attestations both have published, and report each check with a score. Read-only: nothing is issued.",
        tags: ["organizations", "vetting"],
      },
      {
        id: "myorgwallet.validation.issue",
        name: "Issue a validated registration",
        description: "A validator who checked an organization's Secretary of State registration approves at FaithNet Home; the workspace checks the registry again and signs a credential about the organization that names the validator.",
        tags: ["organizations", "credentials"],
      },
      {
        id: "myorgwallet.domain.challenge",
        name: "Domain & website badge record",
        description: "The DNS TXT record an organization publishes to prove it controls a domain.",
        tags: ["organizations", "credentials"],
      },
      {
        id: "myorgwallet.domain.check",
        name: "Check a domain",
        description: "Read the organization's TXT record over DNS and, when it is published, return the Domain & website badge's claims: registration date from RDAP and, when the site loads, its address and name.",
        tags: ["organizations", "credentials"],
      },
      {
        id: "myorgwallet.org-email.prepare",
        name: "Organization email code",
        description: "Ask FaithNet Home to send a code to an organization's contact address.",
        tags: ["organizations", "credentials"],
      },
      {
        id: "myorgwallet.org-email.confirm",
        name: "Confirm an organization email",
        description: "Relay the code to FaithNet Home, which signs the address for the organization; the steward then issues it into the organization's vault.",
        tags: ["organizations", "credentials"],
      },
      {
        id: "myorgwallet.onboard.next",
        name: "Next badge",
        description: "From the badges a person and their organization hold, the next step: a work email gives the domain, the website gives the name, the name finds the state registration.",
        tags: ["onboarding"],
      },
      {
        id: "myorgwallet.directory.find",
        name: "Find an organization to claim",
        description: "Find an organization in the MyOrgWallet directory by its website, name or directory ID. Public details only.",
        tags: ["directory", "onboarding"],
      },
      {
        id: "myorgwallet.directory.claim",
        name: "Claim an organization",
        description: "Ask to link an organization in the directory to the organization agent this person stewards. A DNS record at the website on file matches the claim, and a directory steward decides.",
        tags: ["directory", "onboarding"],
      },
      {
        id: "myorgwallet.directory.claims",
        name: "An organization's claims",
        description: "The claims an organization agent has made in the directory, and where each stands. For its stewards.",
        tags: ["directory", "onboarding"],
      },
      {
        id: "myorgwallet.admin.status",
        name: "Admin access",
        description: "Check the signed-in person’s current stewardship of the MyOrgWallet workspace.",
        tags: ["admin"],
      },
      {
        id: "myorgwallet.admin.organizations",
        name: "SOS organization directory",
        description: "Workspace stewards can browse synced records, search a state by name, read a registry profile, and collect an organization's leader, contacts and finances from public filings and its own website.",
        tags: ["admin", "organizations"],
      },
      {
        id: "myorgwallet.admin.directory",
        name: "Directory assistant",
        description: "Workspace stewards keep an organization's profile and the people reported there: check its state and tax ID, read its website, returns, audits and registers, find who leads it, and save what is confirmed with its source.",
        tags: ["admin", "organizations"],
      },
      {
        id: "myorgwallet.workspace.status",
        name: "Workspace status",
        description: "Report the workspace charter, endpoint, issuer and playbook state.",
        tags: ["workspace"],
      },
      {
        id: "myorgwallet.workspace.playbook",
        name: "Assign the playbook",
        description: "The custodian assigns the reviewed playbook release to the workspace.",
        tags: ["workspace"],
      },
      {
        id: "myorgwallet.workspace.ceremony-ticket",
        name: "Custodian ceremony ticket",
        description: "Issue a ten-minute ticket for a service-agent-wire or peer-session ceremony at Home.",
        tags: ["workspace"],
      },
      {
        id: "workspace.serve",
        name: "MyOrgWallet chat",
        description: "Answer using the wallet playbook.",
        tags: ["wallet", "credentials", "attestations"],
      },
    ],
    securitySchemes: {
      homeSession: {
        httpAuthSecurityScheme: { scheme: "Bearer", bearerFormat: "JWT" },
      },
    },
    securityRequirements: [{ schemes: { homeSession: { list: [] } } }],
  }),
);
app.get("/health", async (c) =>
  c.json({
    workspace: await workspace(),
    delegate: c.env.DELEGATE_ADDRESS ?? null,
    domain: "myorgwallet",
  }),
);
async function identity() {
  const id = await workspace();
  if (!id)
    throw new Failure(
      409,
      "The MyOrgWallet custodian needs to charter the workspace in Workspace setup.",
    );
  return id;
}
// Home binds the active custodian to the ticket subject. Only the hash of this ten-minute,
// single-purpose ticket is stored. The person's Home bearer never travels in a ceremony URL.
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
type Ticket = { action: string; target: string; identity: string; sub: string };
async function ceremonyTicket(
  env: Env,
  person: Awaited<ReturnType<typeof session>>,
  action: unknown,
  target: unknown,
) {
  if (person.address !== owner)
    throw new Failure(403, "Sign in as the MyOrgWallet custodian.");
  const id = await identity();
  if (action !== "service-agent-wire" && action !== "peer-session")
    throw new Failure(400, "Unknown ceremony.");
  const peer =
    action === "peer-session"
      ? (await organization(person.token, target)).address
      : id;
  if (action === "peer-session" && peer === id)
    throw new Failure(400, "Select a different organization.");
  if (!env.DELEGATE_ADDRESS)
    throw new Failure(
      503,
      "The estate has not provisioned the workspace delegate key.",
    );
  const ticket = [
    Buffer.from(JSON.stringify({ typ: "MOW-TICKET", alg: "opaque" })).toString(
      "base64url",
    ),
    Buffer.from(
      JSON.stringify({
        sub: person.sub,
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString("base64url"),
    randomBytes(32).toString("base64url"),
  ].join(".");
  await env.GRANTS.put(
    "ticket/" + hash(ticket),
    JSON.stringify({ action, target: peer, identity: id, sub: person.sub }),
    { expirationTtl: 600 },
  );
  return { ticket, identity: id, target: peer };
}
async function ticketFor(req: Request, env: Env) {
  const key =
    "ticket/" +
    hash(req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
  const ticket = await read<Ticket>(env.GRANTS, key);
  if (
    !ticket ||
    ticket.identity !== (await workspace()) ||
    ticket.sub.toLowerCase() !== domain.owner
  )
    throw new Failure(401, "The custodian ceremony has expired. Start again.");
  return { ticket, key };
}
app.get("/admin/signer-address", async (c) => {
  const { ticket } = await ticketFor(c.req.raw, c.env);
  if (
    c.req.query("identity") &&
    c.req.query("identity")!.toLowerCase() !== ticket.identity
  )
    throw new Failure(
      403,
      "The requested identity differs from the chartered workspace.",
    );
  return c.json({
    identity: ticket.identity,
    delegate: c.env.DELEGATE_ADDRESS,
    skills: ["workspace.serve"],
  });
});
for (const [route, action] of [
  ["service-wire", "service-agent-wire"],
  ["peer-session", "peer-session"],
])
  app.post("/admin/" + route, async (c) => {
    const { ticket, key } = await ticketFor(c.req.raw, c.env);
    const { wire, target } = await c.req.json();
    if (
      ticket.action !== action ||
      (action === "peer-session" && target?.toLowerCase() !== ticket.target)
    )
      throw new Failure(
        403,
        "This ceremony was approved for a different recipient.",
      );
    await verifyWire(c.env, wire, ticket.identity, ticket.target);
    await c.env.GRANTS.put(
      wireKey(
        ticket.identity,
        action === "peer-session" ? ticket.target : undefined,
      ),
      JSON.stringify(wire),
    );
    await c.env.GRANTS.delete(key);
    return c.json({ ok: true });
  });
async function mcp(env: Env, tool: string, subject?: string, record?: unknown) {
  const response = await env.MCP.fetch(
    new Request("https://vault.internal/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: crypto.randomUUID(),
        method: "tools/call",
        params: { name: tool, arguments: { subject, recordType, record } },
      }),
    }),
  );
  const body = (await response.json()) as {
    error?: unknown;
    result?: { structuredContent: { record: any } };
  };
  if (!response.ok || body.error || !body.result)
    throw new Failure(
      503,
      "The MyOrgWallet MCP vault could not complete the playbook request.",
    );
  return body.result.structuredContent.record;
}
// Publication can deposit only the fixed, reviewed registry release. Assignment requires the custodian.
app.post("/releases/sync", async (c) => {
  const origin = c.req.header("origin");
  if (origin && !skillsOrigins.has(origin))
    throw new Failure(403, "Use the MyOrgWallet kit in Skills.");
  const { digest } = await c.req.json();
  if (digest !== domain.releaseDigest)
    throw new Failure(
      409,
      "The published digest differs from the reviewed MyOrgWallet kit.",
    );
  const response = await c.env.SKILLS.fetch(
    new Request(
      "https://skills-a2a-production.richardpedersen3.workers.dev/context/contexts/myorgwallet/archetypes/myorgwallet-agent/definition",
      { redirect: "manual", signal: AbortSignal.timeout(12000) },
    ),
  );
  if (!response.ok)
    throw new Failure(
      503,
      "The Skills registry could not return the published workspace playbook.",
    );
  const published = (await response.json()) as {
    definition: unknown;
    digest: string;
    warnings?: string[];
  };
  if (
    published.warnings?.length ||
    published.digest !== digest ||
    !approvedDefinition(published.definition) ||
    definitionDigest(published.definition) !== digest
  )
    throw new Failure(409, "The Skills definition failed verification.");
  const stored = await mcp(c.env, "vault.storeRelease", undefined, published);
  if (
    stored?.digest !== digest ||
    !approvedDefinition(stored.definition) ||
    definitionDigest(stored.definition) !== digest
  )
    throw new Failure(
      503,
      "The MCP vault could not confirm the stored release.",
    );
  return c.json({
    storedDigest: digest,
    archetype: stored.definition.archetypeId,
  });
});
async function workspaceStatus(
  env: Env,
  who: Awaited<ReturnType<typeof session>>,
  target: unknown,
) {
  const id = await workspace(),
    peer = typeof target === "string" ? target : undefined;
  const approved = id ? await env.GRANTS.get("approved/" + id) : null;
  const issuance = await issuerStatus(env);
  return {
    workspaceName,
    governorName: domain.charterLabel + ".org",
    workspace: id,
    delegate: env.DELEGATE_ADDRESS ?? null,
    custodian: who.address === owner,
    issuerKeyConfigured: issuance.provisioned,
    issuerFacetRegistered: issuance.ready,
    issuerStatusMessage: issuance.message,
    serviceAuthorized: !!(id && (await env.GRANTS.get(wireKey(id)))),
    peerAuthorized: !!(
      id &&
      peer &&
      (await organization(who.token, peer)) &&
      (await env.GRANTS.get(wireKey(id, peer.toLowerCase())))
    ),
    approvedDigest: approved,
  };
}
async function assignPlaybook(
  env: Env,
  who: Awaited<ReturnType<typeof session>>,
) {
  if (who.address !== owner)
    throw new Failure(403, "Sign in as the MyOrgWallet custodian.");
  const id = await identity();
  await verifyWire(env, await read(env.GRANTS, wireKey(id)), id);
  const result = await mcp(env, "vault.release", id);
  if (
    !approvedDefinition(result?.definition) ||
    result.digest !== domain.releaseDigest ||
    definitionDigest(result.definition) !== result.digest
  )
    throw new Failure(
      409,
      "The reviewed MyOrgWallet playbook release is unavailable in the MCP vault.",
    );
  const { definition, digest } = result;
  const stored = await mcp(env, "vault.put", id, {
    type: "ap.archetype-assignment.v1",
    archetypeId: definition.archetypeId,
    archetypeVersion: definition.archetypeVersion,
    definitionDigest: digest,
    definition,
  });
  if (stored?.definitionDigest !== digest)
    throw new Failure(
      503,
      "The vault could not confirm this playbook assignment.",
    );
  await env.GRANTS.put("approved/" + id, digest!);
  return { ok: true, digest };
}
app.get("/issuer/status", async (c) => c.json(await issuerStatus(c.env)));
app.get("/issuer/configuration", async (c) => {
  if ((await identity()) !== workspaceAgent)
    throw new Failure(409, "The chartered workspace has changed.");
  return c.json(await issuerConfiguration(c.env));
});
app.post("/issuer/register", async (c) => {
  if ((await identity()) !== workspaceAgent)
    throw new Failure(409, "The chartered workspace has changed.");
  return c.json(await registerIssuer(c.env, await c.req.json()));
});
app.post("/publication/resolve", async (c) => {
  const ticket = c.req.header("authorization")?.replace(/^Bearer /, "");
  if (!validTicket(ticket))
    throw new Failure(401, "Invalid publication reference.");
  const intent = await read<{ expires: number }>(
    c.env.GRANTS,
    "publication/" + ticket,
  );
  if (!intent || intent.expires <= Date.now() / 1000)
    throw new Failure(
      410,
      "The publication request has expired. Open it again from MyOrgWallet.",
    );
  return c.json(intent);
});
type Who = Awaited<ReturnType<typeof session>>;
/** Web app skills: each takes the verified Home session and the request's data part. */
const walletSkills: Record<
  string,
  // `keep` lets work already begun finish after the answer is sent.
  (env: Env, who: Who, input: Record<string, unknown>, keep: (work: Promise<unknown>) => void) => Promise<object>
> = {
  // Answers only for someone the coming-soon gate lets in: the site asks this right after Home sign-in.
  "myorgwallet.access": async () => ({ open: true }),
  "myorgwallet.account.organizations": async (env, who) => ({
    organizations: await listOrganizations(who.token, who.address),
  }),
  "myorgwallet.account.balance": async (env, who, input) => {
    // The person's own account, or an organization Home lists for them.
    const account =
      input.account === undefined || String(input.account).toLowerCase() === who.address
        ? who.address
        : (await organization(who.token, input.account)).address;
    return { account, wei: await readBalance(env.CHAIN_RPC_TOKEN, account) };
  },
  "myorgwallet.badge.prepare": (env, who, input) =>
    prepareBadge(who.token, who.address, input.provider, input.email),
  "myorgwallet.badge.confirm": (env, who, input) =>
    confirmEmailBadge(who.token, input.state, input.code),
  "myorgwallet.org.search": (env, who, input) => searchOrganizations(env.SOS_LOOKUP, input),
  "myorgwallet.org.resolve": (env, who, input) => resolveOrganization(env.SOS_LOOKUP, input),
  "myorgwallet.org.details": (env, who, input) => organizationDetails(env.SOS_LOOKUP, input),
  "myorgwallet.org.registration-draft": (env, who, input) => registrationDraft(env.SOS_LOOKUP, input),
  // Automated vetting: registry, listed people and published attestations compared, nothing issued.
  "myorgwallet.org.vet": (env, who, input) =>
    vetOrganization(env.SOS_LOOKUP, input, {
      attestations: (accounts) => listPublicAttestations(env.CHAIN_RPC_TOKEN, accounts),
    }),
  // Domain badges belong to an organization the person stewards.
  "myorgwallet.domain.challenge": async (env, who, input) =>
    challenge((await organization(who.token, input.organization, true)).address, normalizeDomain(input.domain)),
  "myorgwallet.domain.check": async (env, who, input) =>
    checkDomain((await organization(who.token, input.organization, true)).address, normalizeDomain(input.domain)),
  "myorgwallet.org-email.prepare": async (env, who, input) =>
    prepareOrgEmail(who.token, who.address, (await organization(who.token, input.organization, true)).address, input.email),
  "myorgwallet.org-email.confirm": async (env, who, input) =>
    confirmOrgEmail(who.token, who.address, (await organization(who.token, input.organization, true)).address, input.state, input.code),
  "myorgwallet.onboard.next": async (env, who, input) =>
    withDirectory(await nextStep(env.SOS_LOOKUP, onboardingInput(input)), env.SOS_DIRECTORY),
  // The directory's record of an organization, linked to the agent its stewards hold at Home.
  "myorgwallet.directory.find": (env, who, input) => findClaimable(env.SOS_DIRECTORY, input),
  "myorgwallet.directory.claims": (env, who, input) =>
    ownClaims(env.SOS_DIRECTORY, input, (org) => organization(who.token, org, true)),
  "myorgwallet.directory.claim": (env, who, input) =>
    claimOrganization(env.SOS_DIRECTORY, who, input, (org) => organization(who.token, org, true)),
  "myorgwallet.admin.status": (_env, who) => adminStatus(who),
  "myorgwallet.admin.organizations": adminOrganizations,
  "myorgwallet.admin.directory": async (env, who, input, keep) =>
    // Apart from the reply's own `person`, which names who is signed in.
    ({ answer: await directoryAssistant(env as unknown as DirectoryEnv, who, input, keep) }),
  "myorgwallet.workspace.status": (env, who, input) =>
    workspaceStatus(env, who, input.target),
  "myorgwallet.workspace.playbook": (env, who) => assignPlaybook(env, who),
  "myorgwallet.workspace.ceremony-ticket": (env, who, input) =>
    ceremonyTicket(env, who, input.action, input.target),
};
app.post("/a2a", async (c) => {
  let id: unknown = null;
  try {
    const rpc = await c.req.json();
    id = rpc.id;
    if (rpc.jsonrpc !== "2.0" || rpc.method !== "SendMessage")
      throw new Failure(400, "Use A2A SendMessage.");
    const msg = rpc.params?.message;
    if (
      msg?.role === "ROLE_USER" &&
      msg.parts?.length === 1 &&
      ["myorgwallet.credential.issue", "myorgwallet.validation.issue"].includes(msg.parts[0]?.data?.skill)
    ) {
      if ((await identity()) !== workspaceAgent)
        throw new Failure(409, "The chartered workspace has changed.");
      // Neither needs a session: the holder's, or the validator's, signature over the approval is the authority.
      const result = await (msg.parts[0].data.skill === "myorgwallet.validation.issue" ? issueValidation : issueStatement)(c.env, msg.parts[0].data);
      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          message: {
            messageId: crypto.randomUUID(),
            role: "ROLE_AGENT",
            parts: [{ data: result }],
          },
        },
      });
    }
    const skill = msg?.parts?.[0]?.data?.skill;
    // A partner app's token is accepted for the registry lookups only; every other skill needs MyOrgWallet's own.
    const who = await session(
      c.req.raw,
      typeof skill === "string" && partnerSkills.has(skill) ? "myorgwallet,saltexchange" : "myorgwallet",
    );
    // Coming soon: only the accounts named in EARLY_ACCESS come in. A partner app's registry lookups are not the site.
    if (!(typeof skill === "string" && partnerSkills.has(skill)) && !earlyAccess(c.env, who.names))
      throw new Failure(403, "MyOrgWallet is coming soon.");
    const walletSkill =
      msg?.role === "ROLE_USER" && msg.parts?.length === 1 && typeof skill === "string"
        ? walletSkills[skill]
        : undefined;
    if (walletSkill) {
      const data = await walletSkill(c.env, who, msg.parts[0].data, (work) => c.executionCtx.waitUntil(work));
      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          message: {
            role: "ROLE_AGENT",
            messageId: crypto.randomUUID(),
            parts: [{ data: { skill, person: who.address, ...data } }],
          },
        },
      });
    }
    if (
      msg?.role === "ROLE_USER" &&
      msg.parts?.length === 1 &&
      msg.parts[0]?.data?.skill === publishSkill
    ) {
      const { hash, type } = msg.parts[0].data;
      const target = msg.metadata?.organization;
      const org = target === undefined ? undefined : (await organization(who.token, target, true)).address;
      const proposal = await requestPublication(c.env.GRANTS, who, hash, type, org);
      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          message: {
            role: "ROLE_AGENT",
            messageId: crypto.randomUUID(),
            parts: [{ data: { skill: publishSkill, ...proposal } }],
          },
        },
      });
    }
    if (
      msg?.role === "ROLE_USER" &&
      msg.parts?.length === 1 &&
      msg.parts[0]?.data?.skill === "myorgwallet.attestations.list"
    ) {
      const org = msg.metadata?.organization;
      const accounts = [who.address];
      if (org !== undefined)
        accounts.push((await organization(who.token, org)).address);
      const records = await listPublicAttestations(
        c.env.CHAIN_RPC_TOKEN,
        accounts,
      );
      return c.json({
        jsonrpc: "2.0",
        id,
        result: {
          message: {
            role: "ROLE_AGENT",
            messageId: crypto.randomUUID(),
            parts: [
              {
                data: {
                  skill: "myorgwallet.attestations.list",
                  person: who.address,
                  records,
                },
              },
            ],
          },
        },
      });
    }
    const question = msg?.parts?.[0]?.text;
    if (
      msg?.role !== "ROLE_USER" ||
      msg.parts.length !== 1 ||
      typeof question !== "string" ||
      !question.trim() ||
      question.length > 2000
    )
      throw new Failure(400, "Send a question of up to 2,000 characters.");
    const org = msg.metadata?.organization
      ? await organization(who.token, msg.metadata.organization)
      : null;
    const sa = await identity();
    await verifyWire(c.env, await read(c.env.GRANTS, wireKey(sa)), sa);
    const digest = await c.env.GRANTS.get("approved/" + sa);
    const gate = await requirePlaybook(
      (subject) => mcp(c.env, "vault.get", subject),
      sa,
      {
        playbooks: {
          ["skill:archetypes/" + domain.archetype]: { digest: digest ?? "" },
        },
      },
    );
    if (!gate.ok)
      throw new Failure(
        409,
        "The workspace needs an approved playbook in its MCP vault. " +
          gate.reason +
          ".",
      );
    const answer = await answerWithPlaybook(
      gate.playbook,
      question.trim(),
      org,
      c.env.AI,
      async (followUp) => {
        if (!org) throw new Failure(400, "Select an organization first.");
        const peer = await read<ServiceWire>(
          c.env.GRANTS,
          wireKey(sa, org.address),
        );
        await verifyWire(c.env, peer, sa, org.address);
        return askOrganization(
          c.env,
          sa as Address,
          org,
          followUp,
          peer as never,
        );
      },
      async (scope) => {
        if (scope === "organization" && !org)
          return "Select an organization in Connected accounts to read its public attestations.";
        const address = scope === "person" ? who.address : org!.address;
        const rows = await listPublicAttestations(c.env.CHAIN_RPC_TOKEN, [
          address,
        ]);
        const title =
          scope === "person" ? "your individual account" : org!.name;
        if (!rows.length)
          return (
            "FaithNet has no public attestations for " +
            title +
            " (" +
            address +
            ")."
          );
        return (
          "FaithNet shows " +
          rows.length +
          " public attestation" +
          (rows.length === 1 ? "" : "s") +
          " for " +
          title +
          ".\n" +
          rows
            .slice(0, 10)
            .map(
              (r) =>
                (r.valid ? "Valid" : "Revoked") +
                " · " +
                r.uid +
                " · credential " +
                r.hash,
            )
            .join("\n") +
          (rows.length > 10
            ? "\nOpen Credentials and attestations for the complete list."
            : "")
        );
      },
    );
    return c.json({
      jsonrpc: "2.0",
      id,
      result: {
        message: {
          messageId: crypto.randomUUID(),
          role: "ROLE_AGENT",
          parts: [{ text: answer.text }],
          metadata: {
            sourceOrganization: answer.sourceOrganization ?? null,
            sourceName: answer.sourceName ?? null,
            playbookDigest: gate.playbook.digest,
          },
        },
      },
    });
  } catch (e) {
    const status =
      e instanceof Failure ? e.status : e instanceof AuthError ? 401 : 502;
    if (status === 502)
      console.warn("A2A request failed", e instanceof Error ? e.name + ": " + e.message : e);
    // c.json keeps the CORS headers the middleware set, so the page can read the error.
    return c.json(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32001,
          message:
            e instanceof Failure || e instanceof AuthError
              ? e.message
              : "The workspace could not complete this question.",
        },
      },
      status as ContentfulStatusCode,
    );
  }
});
export default app;
