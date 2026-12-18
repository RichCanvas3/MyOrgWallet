// Skills the MyOrgWallet web app calls over A2A with the person's Home ID token. The web app has no server of its own:
// these read the person's organizations and balance, and prepare Home-verified account badges.
import { address, Failure, home } from "./authority";

export type Organization = {
  address: string;
  name: string;
  relationship: "steward" | "member";
};

/** The organizations Home lists for this person, stewarded first in Home's own order. */
export async function listOrganizations(
  token: string,
  person: string,
): Promise<Organization[]> {
  const res = await fetch(
    home + "/connect/related-orgs?view=governing-organizations",
    {
      headers: { authorization: "Bearer " + token },
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!res.ok)
    throw new Failure(
      res.status === 401 ? 401 : 503,
      "FaithNet Home could not load your organizations. Try again.",
    );
  const { orgs } = (await res.json()) as {
    orgs?: {
      orgAgent?: unknown;
      orgName?: string;
      displayName?: string;
      relationship?: string;
    }[];
  };
  if (!Array.isArray(orgs))
    throw new Failure(503, "FaithNet Home returned an invalid organization list.");
  const seen = new Map<string, Organization>();
  for (const row of orgs) {
    if (typeof row?.orgAgent !== "string") continue;
    const org = row.orgAgent.toLowerCase();
    if (
      !address.test(org) ||
      org === person.toLowerCase() ||
      (row.relationship !== "steward" && row.relationship !== "member") ||
      seen.has(org)
    )
      continue;
    seen.set(org, {
      address: org,
      name: row.displayName || row.orgName || org,
      relationship: row.relationship,
    });
  }
  return [...seen.values()];
}

/** The person's FaithNet balance, read with the endpoint's chain token. */
export async function readBalance(chainToken: string, person: string) {
  if (!chainToken)
    throw new Failure(503, "The endpoint cannot read FaithNet balances.");
  const res = await fetch("https://rpc.faithnet.io/", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + chainToken,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_getBalance",
      params: [person, "latest"],
    }),
    redirect: "manual", // a redirect is not a success response, so it is refused below
    signal: AbortSignal.timeout(15000),
  });
  const body = (await res.json().catch(() => null)) as { result?: unknown } | null;
  if (!res.ok || typeof body?.result !== "string" || !/^0x[0-9a-f]+$/i.test(body.result))
    throw new Failure(503, "FaithNet RPC is unavailable.");
  return BigInt(body.result).toString();
}

const badgeEndpoint = {
  linkedin: { path: "/connect/linkedin", body: { action: "prepare" } },
  google: {
    path: "/connect/account-badge",
    body: { provider: "google", action: "prepare" },
  },
  email: {
    path: "/connect/account-badge",
    body: { provider: "email", action: "prepare" },
  },
} as const;
const badgeName = { linkedin: "LinkedIn", google: "Google", email: "email" };

/** Asks Home to prepare a personal badge. Home verifies the account; the wallet then opens the request at Home. */
async function callHome(token: string, path: string, body: object, failure: string) {
  const res = await fetch(home + path, {
    method: "POST",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    redirect: "manual", // a redirect is not a success response, so it is refused below
    signal: AbortSignal.timeout(15000),
  });
  const result = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
    error?: string;
  };
  if (!res.ok)
    throw new Failure(
      [400, 401, 403, 409, 410, 429, 503].includes(res.status) ? res.status : 502,
      result.error || failure,
    );
  return result;
}

/** Asks Home to prepare a personal badge. For email, Home also sends a code to the address the person entered. */
export async function prepareBadge(
  token: string,
  person: string,
  provider: unknown,
  email?: unknown,
) {
  if (provider !== "linkedin" && provider !== "google" && provider !== "email")
    throw new Failure(400, "Choose LinkedIn, Google or email.");
  if (provider === "email" && (typeof email !== "string" || email.length > 254))
    throw new Failure(400, "Enter a valid email address.");
  const { path, body } = badgeEndpoint[provider];
  const result = await callHome(
    token,
    path,
    provider === "email" ? { ...body, email } : body,
    `Home could not start the ${badgeName[provider]} badge.`,
  );
  if (
    typeof result.state !== "string" ||
    !/^badge-[0-9a-f-]{36}$/.test(result.state) ||
    result.person !== person.toLowerCase()
  )
    throw new Failure(
      409,
      `The ${badgeName[provider]} badge request did not match your individual account.`,
    );
  return {
    provider,
    state: result.state,
    person: result.person,
    ...(provider === "email" && {
      delivery: result.delivery === "logged" ? "logged" : "sent",
      ...(typeof result.devCode === "string" && { devCode: result.devCode }),
    }),
  };
}

/** Relays the emailed code to Home, which signs the email badge once the code matches. */
export async function confirmEmailBadge(token: string, state: unknown, code: unknown) {
  if (typeof state !== "string" || !/^badge-[0-9a-f-]{36}$/.test(state))
    throw new Failure(400, "Start a new email badge.");
  if (typeof code !== "string" || !/^\d{6}$/.test(code.trim()))
    throw new Failure(400, "Enter the 6-digit code.");
  await callHome(
    token,
    "/connect/account-badge",
    { provider: "email", action: "confirm", state, code: code.trim() },
    "Home could not check the code.",
  );
  return { state, verified: true };
}

/**
 * An organization's contact email: Home sends the code and, once it matches, signs the address for the organization.
 * The caller has already checked that the person stewards the organization.
 */
export async function prepareOrgEmail(token: string, person: string, org: string, email: unknown) {
  if (typeof email !== "string" || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
    throw new Failure(400, "Enter a valid email address.");
  const result = await callHome(
    token,
    "/connect/account-badge",
    { provider: "email", action: "prepare", email: email.trim(), holderOrg: org },
    "Home could not send the code.",
  );
  if (typeof result.state !== "string" || !/^badge-[0-9a-f-]{36}$/.test(result.state) || result.person !== person.toLowerCase())
    throw new Failure(409, "The email badge request did not match your account.");
  return {
    state: result.state,
    delivery: result.delivery === "logged" ? "logged" : "sent",
    ...(typeof result.devCode === "string" && { devCode: result.devCode }),
  };
}

export async function confirmOrgEmail(token: string, person: string, org: string, state: unknown, code: unknown) {
  if (typeof state !== "string" || !/^badge-[0-9a-f-]{36}$/.test(state))
    throw new Failure(400, "Start a new email badge.");
  if (typeof code !== "string" || !/^\d{6}$/.test(code.trim())) throw new Failure(400, "Enter the 6-digit code.");
  const result = (await callHome(
    token,
    "/connect/account-badge",
    { provider: "email", action: "confirm", state, code: code.trim() },
    "Home could not check the code.",
  )) as { holderOrg?: string; draft?: { type: string; statement: string; validFrom: string; claims: Record<string, string> } };
  const d = result.draft;
  if (
    result.holderOrg !== org ||
    d?.type !== "EmailCredential" ||
    d.claims?.purpose !== "organization contact" ||
    d.claims.connectedBy !== person.toLowerCase() ||
    typeof d.claims.homeProof !== "string"
  )
    throw new Failure(409, "Home verified a different address or organization.");
  return { draft: d, display: d.claims.email };
}
