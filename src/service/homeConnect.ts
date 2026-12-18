// CONNECT WITH FAITHNET HOME from the browser, on @agenticprimitives/connect-client. Client `myorgwallet` is a public
// PKCE client: the page starts the request, Home returns to https://myorgwallet.com/ (or the registered local
// origin) with a code, and the page exchanges and verifies it. There is no wallet backend. The workspace ceremonies
// (workspace-create, service-agent-wire, peer-session, org-create) are full-page trips to Home in the same way.
import { createConnectClient } from "@agenticprimitives/connect-client";
import domain from "../../workspace/domain.json";
import { callSkill } from "./workspaceAgent";
import { currentSession, saveSession, type HomeSession } from "./homeSession";

export const home = "https://www.faithnet.me";
export const domainOwner = domain.owner.split(":")[2].toLowerCase();
const clientId = "myorgwallet";
const chainId = 34348;
const flowKey = "mow.connect-flow";
const addressPattern = /^0x[0-9a-f]{40}$/i;
const subjectPattern = new RegExp(
  "^(?:did:pkh:)?eip155:" + chainId + ":(0x[0-9a-fA-F]{40})$",
);

export type Template =
  | "site-login"
  | "org-create"
  | "workspace-create"
  | "service-agent-wire"
  | "peer-session";
type Flow = {
  template: Template;
  delegate: `0x${string}`;
  state: string;
  codeVerifier: string;
  nonce: string;
  authOrigin: string;
  /** The person whose session started a workspace or organization ceremony. */
  person?: string;
};

export function trustsHome(value: string) {
  try {
    const url = new URL(value);
    return (
      url.origin === value &&
      url.protocol === "https:" &&
      !url.port &&
      /^(?:[a-z0-9]+(?:-[a-z0-9]+)*\.)?faithnet\.me$/.test(url.hostname)
    );
  } catch {
    return false;
  }
}
const callback = () => new URL("/", window.location.origin).href;
const connectClient = (delegate: `0x${string}`) =>
  createConnectClient({
    clientId,
    delegate,
    redirectUri: callback,
    resolveAuthOrigin: () => home,
    isAllowedIssuerOrigin: trustsHome,
    scope: "openid profile agent",
  });

/** Starts a Connect request at Home and returns the URL to open. */
export async function startConnect(
  template: Template,
  organization?: string,
  /** What to call a new organization, as its directory record has it. The person can change it at Home. */
  newName = "",
): Promise<string> {
  const session = currentSession();
  const workspaceFlow =
    template === "workspace-create" ||
    template === "service-agent-wire" ||
    template === "peer-session";
  if (workspaceFlow && session?.address.toLowerCase() !== domainOwner)
    throw Error("Sign in as the MyOrgWallet domain custodian to set up the workspace.");
  if (template === "org-create" && !session)
    throw Error("Sign in with your personal FaithNet account first.");
  const response = await fetch(
    home + "/connect/client-info?client_id=" + clientId,
    { cache: "no-store", signal: AbortSignal.timeout(8000) },
  ).catch(() => null);
  if (response?.status === 404)
    throw Error(
      "FaithNet Home has not registered MyOrgWallet yet. The app owner can register myorgwallet at FaithNet Home → Manage → Your apps.",
    );
  if (!response?.ok) throw Error("FaithNet Home could not start Connect. Try again.");
  const { client } = await response.json();
  if (
    client?.client_id !== clientId ||
    !client.redirect_uris?.includes(callback()) ||
    !client.allowed_delegation_templates?.includes(template) ||
    !addressPattern.test(client.delegate)
  )
    throw Error(
      `FaithNet Home must register ${callback()} and the ${template} template for myorgwallet.`,
    );
  const connect = connectClient(client.delegate);
  const start =
    template === "workspace-create"
      ? await connect.startWorkspaceCreation("", domain.charterLabel, {
          purpose: "workspace",
        })
      : template === "org-create"
      ? await connect.startOrgCreation("", newName)
      : await connect.startEnrollment("");
  let url = start.url;
  if (template === "service-agent-wire" || template === "peer-session") {
    if (template === "peer-session" && !organization)
      throw Error("Choose the organization again.");
    const ticket = await callSkill<{ ticket: string; identity: string; target: string }>(
      "myorgwallet.workspace.ceremony-ticket",
      { action: template, target: organization },
    );
    const next = new URL(start.url);
    next.searchParams.set("delegation_template", template);
    next.searchParams.set("grant_org", ticket.identity);
    next.searchParams.set("collect_token", ticket.ticket);
    if (template === "peer-session") next.searchParams.set("peer_target", ticket.target);
    url = next.href;
  }
  const flow: Flow = {
    template,
    delegate: client.delegate,
    state: start.state,
    codeVerifier: start.codeVerifier,
    nonce: start.nonce,
    authOrigin: start.authOrigin,
    ...(template !== "site-login" && session && { person: session.address.toLowerCase() }),
  };
  sessionStorage.setItem(flowKey, JSON.stringify(flow));
  return url;
}

export type ConnectReturn = { returnTo?: "/workspace"; preferredOrg?: string };

/** Finishes the Connect request this tab started, from the `/?code&state` (or ceremony) return. */
export async function completeConnect(params: URLSearchParams): Promise<ConnectReturn> {
  const raw = sessionStorage.getItem(flowKey);
  sessionStorage.removeItem(flowKey);
  const flow = raw ? (JSON.parse(raw) as Flow) : null;
  if (!flow || params.get("state") !== flow.state)
    throw Error("This Connect request expired or does not match this browser. Start again.");
  const previous = currentSession();
  if (flow.person && previous?.address.toLowerCase() !== flow.person)
    throw Error("Your personal session changed. Connect to FaithNet again.");
  if (flow.template === "service-agent-wire" || flow.template === "peer-session") {
    // Approvals are read from the workspace agent. Redirect parameters cannot establish a grant.
    if (params.get("collect_kind") !== flow.template)
      throw Error("The custodian ceremony was cancelled.");
    return { returnTo: "/workspace" };
  }
  const code = params.get("code");
  const issuer = params.get("ac_iss") ?? params.get("iss") ?? flow.authOrigin;
  if (!code || !trustsHome(issuer))
    throw Error("FaithNet Connect was cancelled or returned an invalid response.");
  const connect = connectClient(flow.delegate);
  let stage = "code exchange";
  try {
    const token = await connect.exchangeCode(issuer, code, flow.codeVerifier);
    stage = "ID token";
    const claims = await connect.verifyIdToken(issuer, token.idToken, flow.nonce);
    stage = "smart account";
    const address = subjectPattern.exec(String(claims.sub))?.[1];
    if (!address) throw Error();
    const org = token.org as Record<string, string> | undefined;
    if (flow.template === "workspace-create") {
      if (address.toLowerCase() !== domainOwner)
        throw new ConnectRefusal("Workspace setup requires the original custodian.");
      if (
        org?.kind !== "workspace" ||
        org.person?.toLowerCase() !== domainOwner ||
        org.orgName !== domain.charterLabel + ".workspace" ||
        org.governorName !== domain.charterLabel + ".org" ||
        !addressPattern.test(org.orgAgent) ||
        !addressPattern.test(org.governor)
      )
        throw new ConnectRefusal(
          "Home did not confirm the requested workspace and governing organization. Check workspace setup.",
        );
      return { returnTo: "/workspace" };
    }
    if (flow.template === "org-create") {
      if (
        address.toLowerCase() !== flow.person ||
        org?.person?.toLowerCase() !== flow.person ||
        !addressPattern.test(org.orgAgent ?? "") ||
        org.orgAgent.toLowerCase() === flow.person
      )
        throw new ConnectRefusal(
          "Choose an organization using the same personal smart account you signed in with.",
        );
      return { preferredOrg: org.orgAgent.toLowerCase() };
    }
    const session: HomeSession = {
      idToken: token.idToken,
      issuer,
      address: address as `0x${string}`,
      name: String(claims.agent_name || (claims as { name?: string }).name || "") || undefined,
      expires: Number(claims.exp) * 1000,
    };
    saveSession(session);
    return {};
  } catch (err) {
    if (err instanceof ConnectRefusal) throw err;
    throw Error(`FaithNet sign-in failed during ${stage} verification. Start a new connection.`);
  }
}
class ConnectRefusal extends Error {}
