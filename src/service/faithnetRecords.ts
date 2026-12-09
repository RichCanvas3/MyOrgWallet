import { useEffect, useState } from "react";
import { callSkill } from "./workspaceAgent";
import { CREDENTIAL_TYPE } from "@agenticprimitives/attestations";
import {
  VC_CONTEXT_V2,
  EIP712_SIG_2026_CONTEXT,
  credentialHash,
  type VerifiableCredential,
} from "@agenticprimitives/verifiable-credentials";
import { keccak256, toBytes, type Address } from "viem";

export type RecordKind = "credential" | "attestation";
export type AccountRole = "personal" | "organization" | "myorgwallet";
export const walletIssuer = {
  name: "myorgwallet-app.org",
  address: "0xdb2f1e360F7CD39EaF8031c9f7Bd18a517d07fDB" as Address,
};
export const credentialFields: Record<string, string[]> = {
  Evidence: [],
  OrganizationStatement: [],
  IndividualIdentity: ["name"],
  OrganizationIdentity: ["name"],
  OrganizationMembership: ["name", "role"],
  Agent: ["agentDomain"],
  IndividualAccount: ["accountName", "accountDid", "accountBalance"],
  OrganizationAccount: [
    "accountName",
    "accountDid",
    "accountBalance",
    "coaCode",
    "coaCategory",
  ],
  AccountDelegation: [
    "accountName",
    "accountDid",
    "coaCode",
    "coaCategory",
    "delegationReference",
  ],
  SocialAccount: ["platform", "accountName", "profileUrl"],
  DomainRegistration: ["domain", "creationDate", "registrar", "recordName"],
  NameRegistration: ["name", "creationDate"],
  StateRegistration: [
    "name",
    "registrationNumber",
    "registrationAuthority",
    "jurisdiction",
    "status",
    "entityType",
    "formationDate",
    "address",
    "ein",
    "asOf",
  ],
  Email: ["email", "purpose"],
  Website: ["url", "websiteType"],
  Insurance: ["policyType", "policyNumber"],
};
export const credentialTypes = Object.keys(credentialFields);
const schemaNames = new Map<string, string>(
  credentialTypes.map((type) => [
    keccak256(toBytes("myorgwallet/" + type + "Credential")),
    type,
  ])
);
export function publicAttestationLabel(type: string, schema: string) {
  const name =
    (type === CREDENTIAL_TYPE.Evidence && schemaNames.get(schema)) ||
    Object.entries(CREDENTIAL_TYPE).find(([, hash]) => hash === type)?.[0];
  return name
    ? name.replace(/([a-z])([A-Z])/g, "$1 $2") + " attestation"
    : "Attestation";
}
export function prepareRecord(
  statement: string,
  subject: Address,
  type = "Evidence",
  claims?: Record<string, string>
) {
  return {
    "@context": [VC_CONTEXT_V2],
    type: ["VerifiableCredential", type + "Credential"],
    issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
    validFrom: new Date().toISOString(),
    credentialSubject: {
      id: "did:pkh:eip155:34348:" + subject.toLowerCase(),
      statement,
      ...(claims && Object.keys(claims).length > 0 && { claims }),
    },
  };
}
export function personalDraft(
  doc: VerifiableCredential,
  person: Address
): VerifiableCredential {
  if (doc.proof)
    throw Error(
      "Import the issuer-signed file or recover the original statement at Home."
    );
  return {
    ...doc,
    issuer: "eip155:34348:" + walletIssuer.address.toLowerCase(),
    credentialSubject: {
      ...doc.credentialSubject,
      id: "did:pkh:eip155:34348:" + person.toLowerCase(),
    },
  };
}
export function draftCredentialHash(doc: VerifiableCredential) {
  const contexts = Array.from(
    new Set([...doc["@context"], VC_CONTEXT_V2, EIP712_SIG_2026_CONTEXT])
  );
  return credentialHash({ ...doc, "@context": contexts });
}
export function chatStorageKey(person: string, org: string) {
  return "mow.chat.34348." + person.toLowerCase() + "." + org.toLowerCase();
}
export type ChatDraft = {
  id: string;
  kind: RecordKind;
  holderOrg?: Address;
  issuer: AccountRole;
  document: VerifiableCredential;
};
export function readChatDrafts(person: string, org: string): ChatDraft[] {
  try {
    const records = JSON.parse(
      sessionStorage.getItem(chatStorageKey(person, org)) || "{}"
    ).records;
    return Array.isArray(records)
      ? records.filter(
          (r) =>
            typeof r?.id === "string" &&
            ["personal", "organization", "myorgwallet"].includes(r.issuer) &&
            ["credential", "attestation"].includes(r.kind) &&
            Array.isArray(r.document?.["@context"]) &&
            Array.isArray(r.document.type) &&
            typeof r.document.credentialSubject?.statement === "string"
        )
      : [];
  } catch {
    return [];
  }
}
export type RecordRequest =
  | { action: "browse"; org: Address }
  | { action: "personal" }
  | { action: BadgeAction; state: string; outcome?: "ready" }
  | {
      action: "import";
      document: VerifiableCredential;
      issuerSignature: string;
    }
  | { action: "issue"; document: VerifiableCredential; display?: string }
  | {
      action: "publish";
      hash: string;
      type: string;
      ticket: string;
      handle: string;
    };
// Reserve during the click, before requesting a publication ticket.
export function reserveRecordWindow(): Window | null {
  const popup = window.open("", "_blank", "popup,width=560,height=720");
  if (popup) {
    popup.opener = null;
    popup.document.title = "MyOrgWallet approval";
    popup.document.body.textContent = "Preparing your FaithNet Home request…";
  }
  return popup;
}
/** Personal account badges verified by FaithNet Home and issued into the individual's vault. */
export type BadgeAction = "linkedin" | "google" | "email";
export const badgeLabel: Record<BadgeAction, string> = {
  linkedin: "LinkedIn",
  google: "Google",
  email: "email",
};
const badgeType: Record<BadgeAction, string> = {
  linkedin: "SocialAccountCredential",
  google: "SocialAccountCredential",
  email: "EmailCredential",
};
const isBadge = (action: string): action is BadgeAction => action in badgeType;
type Prepared = { provider: BadgeAction; state: string; person: string; delivery?: string; devCode?: string };
const validState = (state: unknown): state is string =>
  typeof state === "string" && /^badge-[0-9a-f-]{36}$/.test(state);

/** LinkedIn or Google: the agent prepares the badge, then Home opens in a popup, verifies, and asks to approve. */
export function useAccountBadge(
  action: "linkedin" | "google",
  home: string | undefined,
  person: Address,
  enabled = true
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setPending(false);
    setError("");
  }, [action, home, person, enabled]);

  async function start() {
    if (!enabled || !home || pending) return;
    // Opened during the click, before any request, so browsers allow it. Without it, the page goes to Home.
    const popup = reserveRecordWindow();
    setPending(true);
    setError("");
    try {
      const result = await callSkill<Prepared>("myorgwallet.badge.prepare", { provider: action });
      if (!validState(result.state))
        throw Error("The " + badgeLabel[action] + " badge request did not match your individual account.");
      openRecordAtHome(home, person, { action, state: result.state }, undefined, popup);
    } catch (err) {
      popup?.close();
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  return { start, pending, error };
}

/** Email: the person enters the address and code here; Home only asks to approve the verified badge. */
export function useEmailBadge(home: string | undefined, person: Address) {
  const [state, setState] = useState<string>();
  const [devCode, setDevCode] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  function reset() {
    setState(undefined);
    setDevCode(undefined);
    setError("");
  }
  async function sendCode(email: string) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const result = await callSkill<Prepared>("myorgwallet.badge.prepare", {
        provider: "email",
        email: email.trim(),
      });
      if (!validState(result.state)) throw Error("The email badge request did not match your account.");
      setState(result.state);
      setDevCode(result.devCode);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  /** Returns true when Home's approval has opened. */
  async function verify(code: string) {
    if (pending || !state || !home) return false;
    const popup = reserveRecordWindow();
    setPending(true);
    setError("");
    try {
      await callSkill("myorgwallet.badge.confirm", { state, code: code.trim() });
      openRecordAtHome(home, person, { action: "email", state, outcome: "ready" }, undefined, popup);
      return true;
    } catch (err) {
      popup?.close();
      setError((err as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }
  return { state, devCode, pending, error, sendCode, verify, reset };
}
export function openRecordAtHome(
  home: string,
  person: Address,
  request: RecordRequest,
  holderOrg?: Address,
  approvalWindow?: Window | null
) {
  const homeUrl = new URL(home);
  if (isBadge(request.action) && holderOrg)
    throw Error("Verify " + badgeLabel[request.action] + " using your personal vault.");
  if (
    homeUrl.protocol !== "https:" ||
    !/^(?:[a-z0-9-]+\.)?faithnet\.me$/.test(homeUrl.hostname) ||
    homeUrl.origin !== home
  )
    throw Error("Choose a verified FaithNet Home.");
  const state = "state" in request ? request.state : crypto.randomUUID();
  const org =
    holderOrg ?? (request.action === "browse" ? request.org : "personal");
  const issuer = "myorgwallet";
  const fields =
    request.action === "issue"
      ? {
          type: request.document.type.at(-1),
          statement: request.document.credentialSubject.statement,
          validFrom: request.document.validFrom,
          claims: request.document.credentialSubject.claims,
        }
      : request.action === "publish"
      ? {
          hash: request.hash,
          type: request.type,
          ticket: request.ticket,
          handle: request.handle,
        }
      : request.action === "import"
      ? {
          document: request.document,
          issuerSignature: request.issuerSignature,
        }
      : {};
  const singleApproval =
    request.action === "issue" ||
    request.action === "publish" ||
    isBadge(request.action);
  const popup =
    (request.action === "issue" || request.action === "publish") && approvalWindow === undefined
      ? reserveRecordWindow()
      : approvalWindow;
  if (popup?.closed) throw Error("The approval window was closed.");
  const pending = JSON.stringify({
    state,
    person,
    ...(holderOrg && { holderOrg }),
    org,
    issuer,
    action: request.action,
    started: Date.now(),
    ...(request.action === "issue" && {
      draftHash: draftCredentialHash(request.document),
      ...(request.display && { display: request.display.slice(0, 200) }),
    }),
    hash: request.action === "publish" ? request.hash : undefined,
    type:
      isBadge(request.action)
        ? badgeType[request.action]
        : "document" in request
        ? request.document.type.at(-1)
        : undefined,
  });
  // The same-origin callback verifies the receipt in the window that made this request.
  // Its own tab storage survives the trip through Home, including an identity-provider redirect.
  const store = popup ? popup.sessionStorage : sessionStorage;
  store.removeItem("mow.record-return");
  store.setItem("mow.record-approval", pending);
  if (popup) {
    store.setItem("mow.approval-window", state);
    sessionStorage.setItem("mow.waiting-for-approval", state);
  }
  homeUrl.pathname = "/wallet-record";
  if (singleApproval) homeUrl.searchParams.set("from", "myorgwallet");
  homeUrl.hash = new URLSearchParams({
    request: JSON.stringify({
      state,
      person,
      ...(holderOrg && { holderOrg }),
      ...(request.action === "browse" && { org: request.org }),
      action: request.action,
      ...("outcome" in request && request.outcome && { outcome: request.outcome }),
      ...fields,
    }),
    // Home returns here only when this origin is registered for client myorgwallet.
    wallet: window.location.origin,
  }).toString();
  if (popup) popup.location.replace(homeUrl.href);
  else window.location.assign(homeUrl);
}

type RegistrationDraft = { type: "StateRegistration"; claims: Record<string, string>; statement: string; display: string };
/**
 * An organization's State registration badge: the agent builds the claims from the Secretary of State record, the
 * steward approves at Home in a popup, and the workspace checks the record again before signing it into the
 * organization's vault.
 */
export function useRegistrationBadge(
  home: string | undefined,
  person: Address,
  organization?: { address: Address; relationship: string } | null
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const steward = organization?.relationship === "steward";
  async function start(ref: string) {
    if (!home || pending) return false;
    if (!organization || !steward) {
      setError("Choose an organization you steward in the top bar.");
      return false;
    }
    const popup = reserveRecordWindow();
    setPending(true);
    setError("");
    try {
      const draft = await callSkill<RegistrationDraft>("myorgwallet.org.registration-draft", { ref });
      if (draft.type !== "StateRegistration" || !draft.claims?.registrationNumber)
        throw Error("The registration draft did not match the record you chose.");
      const document = prepareRecord(draft.statement, organization.address, "StateRegistration", draft.claims);
      openRecordAtHome(home, person, { action: "issue", document, display: draft.display }, organization.address, popup);
      return true;
    } catch (err) {
      popup?.close();
      setError((err as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }
  return { start, pending, error, ready: !!home && steward };
}

export type DomainRecord = { domain: string; recordName: string; recordType: string; recordValue: string };
type DomainCheck = DomainRecord &
  (
    | { verified: false; found: string[] }
    | { verified: true; type: "DomainRegistration"; claims: Record<string, string>; statement: string; display: string }
  );
/**
 * An organization's Domain badge: the steward publishes a DNS TXT record for the organization, the agent reads it,
 * and Home asks to approve. The workspace reads the record again before signing.
 */
export function useDomainBadge(
  home: string | undefined,
  person: Address,
  organization?: { address: Address; relationship: string } | null
) {
  const [record, setRecord] = useState<DomainRecord>();
  const [notYet, setNotYet] = useState<string[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const steward = organization?.relationship === "steward";
  useEffect(() => {
    setRecord(undefined);
    setNotYet(undefined);
    setError("");
  }, [organization?.address]);
  async function getRecord(domain: string) {
    if (!organization || !steward) return setError("Choose an organization you steward in the top bar.");
    setPending(true);
    setError("");
    setNotYet(undefined);
    try {
      setRecord(await callSkill<DomainRecord>("myorgwallet.domain.challenge", { domain, organization: organization.address }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  /** Returns true when Home's approval has opened. */
  async function checkAndAdd() {
    if (!home || !organization || !record || pending) return false;
    const popup = reserveRecordWindow();
    setPending(true);
    setError("");
    try {
      const r = await callSkill<DomainCheck>("myorgwallet.domain.check", {
        domain: record.domain,
        organization: organization.address,
      });
      if (!r.verified) {
        popup?.close();
        setNotYet(r.found);
        return false;
      }
      const document = prepareRecord(r.statement, organization.address, "DomainRegistration", r.claims);
      openRecordAtHome(home, person, { action: "issue", document, display: r.display }, organization.address, popup);
      return true;
    } catch (e) {
      popup?.close();
      setError((e as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }
  return { record, notYet, pending, error, getRecord, checkAndAdd, reset: () => setRecord(undefined), ready: !!home && steward };
}

export type WebsiteProof = {
  url: string;
  host: string;
  dns: { recordName: string; recordType: string; recordValue: string };
  meta: string;
};
type WebsiteCheck = WebsiteProof &
  (
    | { verified: false; reason: string }
    | { verified: true; type: "Website"; claims: Record<string, string>; statement: string; display: string }
  );
/** An organization's Website badge: proven by the domain's DNS record or a meta tag on the home page. */
export function useWebsiteBadge(
  home: string | undefined,
  person: Address,
  organization?: { address: Address; relationship: string } | null
) {
  const [proof, setProof] = useState<WebsiteProof>();
  const [notYet, setNotYet] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const steward = organization?.relationship === "steward";
  useEffect(() => {
    setProof(undefined);
    setNotYet(undefined);
    setError("");
  }, [organization?.address]);
  async function getProof(url: string) {
    if (!organization || !steward) return setError("Choose an organization you steward in the top bar.");
    setPending(true);
    setError("");
    setNotYet(undefined);
    try {
      setProof(await callSkill<WebsiteProof>("myorgwallet.website.challenge", { url, organization: organization.address }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  /** Returns true when Home's approval has opened. A site on a proven domain needs no proof step: pass its host. */
  async function checkAndAdd(host = proof?.host) {
    if (!home || !organization || !host || pending) return false;
    const popup = reserveRecordWindow();
    setPending(true);
    setError("");
    setNotYet(undefined);
    try {
      const r = await callSkill<WebsiteCheck>("myorgwallet.website.check", { url: host, organization: organization.address });
      if (!r.verified) {
        popup?.close();
        setNotYet(r.reason);
        return false;
      }
      const document = prepareRecord(r.statement, organization.address, "Website", r.claims);
      openRecordAtHome(home, person, { action: "issue", document, display: r.display }, organization.address, popup);
      return true;
    } catch (e) {
      popup?.close();
      setError((e as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }
  return { proof, notYet, pending, error, getProof, checkAndAdd, reset: () => setProof(undefined), ready: !!home && steward };
}

type OrgEmailDraft = {
  draft: { type: string; statement: string; validFrom: string; claims: Record<string, string> };
  display: string;
};
/**
 * An organization's contact email: Home sends a code to the address and signs it for the organization; the steward
 * then approves its issue into the organization's vault.
 */
export function useOrgEmailBadge(
  home: string | undefined,
  person: Address,
  organization?: { address: Address; relationship: string } | null
) {
  const [state, setState] = useState<string>();
  const [devCode, setDevCode] = useState<string>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const steward = organization?.relationship === "steward";
  function reset() {
    setState(undefined);
    setDevCode(undefined);
    setError("");
  }
  useEffect(reset, [organization?.address]);
  async function sendCode(email: string) {
    if (pending || !organization || !steward) return;
    setPending(true);
    setError("");
    try {
      const r = await callSkill<{ state: string; devCode?: string }>("myorgwallet.org-email.prepare", {
        email: email.trim(),
        organization: organization.address,
      });
      if (!validState(r.state)) throw Error("The email badge request did not match your account.");
      setState(r.state);
      setDevCode(r.devCode);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  /** Returns true when Home's approval has opened. */
  async function verify(code: string) {
    if (pending || !state || !home || !organization) return false;
    const popup = reserveRecordWindow();
    setPending(true);
    setError("");
    try {
      const { draft, display } = await callSkill<OrgEmailDraft>("myorgwallet.org-email.confirm", {
        state,
        code: code.trim(),
        organization: organization.address,
      });
      if (draft.type !== "EmailCredential" || draft.claims.purpose !== "organization contact")
        throw Error("Home verified a different address.");
      // Home signed this exact draft, its time included: the document carries it unchanged.
      const document = {
        ...prepareRecord(draft.statement, organization.address, "Email", draft.claims),
        validFrom: draft.validFrom,
      };
      openRecordAtHome(home, person, { action: "issue", document, display }, organization.address, popup);
      reset();
      return true;
    } catch (e) {
      popup?.close();
      setError((e as Error).message);
      return false;
    } finally {
      setPending(false);
    }
  }
  return { state, devCode, pending, error, sendCode, verify, reset, ready: !!home && steward };
}
