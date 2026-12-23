import Dexie, { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import type { AccountRole } from "./faithnetRecords";

export type CredentialRef = {
  hash: string;
  draftHash?: string;
  issuer: AccountRole;
  type?: string;
  platform?: "LinkedIn" | "Google";
  /** What a badge shows: the connected account's name or the verified email address. */
  display?: string;
  uid?: string;
};
export type StoredRef = CredentialRef & {
  wallet: string;
  org: string;
  updated: number;
};
type Index = { refs: StoredRef[]; synced?: number };
type Pending = {
  state: string;
  person: string;
  org: string;
  holderOrg?: string;
  issuer: AccountRole;
  action?: string;
  type?: string;
  hash?: string;
  draftHash?: string;
  display?: string;
  started?: number;
};
export type RecordReturn =
  | { kind: "sync"; refs: CredentialRef[] }
  | { kind: "receipt"; ref: CredentialRef };

const db = new Dexie("MyOrgWalletRecordReferences");
db.version(1).stores({ credentials: "[wallet+hash],wallet", syncs: "wallet" });
const credentials = db.table<StoredRef, [string, string]>("credentials");
const syncs = db.table<
  { wallet: string; started: number; synced: number },
  string
>("syncs");
const scope = (person: string, org: string) =>
  ["34348", person.toLowerCase(), org.toLowerCase()].join("/");
const approvalKey = "mow.record-approval";
const returnKey = "mow.record-return";
const digest = (s: unknown): s is string =>
  typeof s === "string" && /^0x[a-f\d]{64}$/i.test(s);
const validRole = (s: unknown): s is AccountRole =>
  s === "personal" || s === "organization" || s === "myorgwallet";
function reference(value: Partial<CredentialRef>): CredentialRef {
  if (
    !value ||
    !digest(value.hash) ||
    !validRole(value.issuer) ||
    (value.uid !== undefined && !digest(value.uid))
  )
    throw Error("Invalid credential reference from Home.");
  return {
    hash: value.hash.toLowerCase(),
    ...(digest(value.draftHash) && {
      draftHash: value.draftHash.toLowerCase(),
    }),
    issuer: value.issuer,
    ...(typeof value.type === "string" &&
      /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(value.type) && { type: value.type }),
    ...(value.type === "SocialAccountCredential" &&
      (value.platform === "LinkedIn" || value.platform === "Google") && {
        platform: value.platform,
      }),
    ...(typeof value.display === "string" &&
      value.display.trim() && { display: value.display.trim().slice(0, 200) }),
    ...(value.uid && { uid: value.uid.toLowerCase() }),
  };
}
export function parseRecordReturn(
  raw: string,
  pending: Pending | null,
  person: string,
  org: string
): RecordReturn {
  const result = JSON.parse(raw);
  if (!pending || !result || pending.state !== result.state || !pending.state)
    throw Error("This Home response does not match a pending wallet request.");
  if (scope(pending.person, pending.org) !== scope(person, org))
    throw Error(
      "Switch to the individual and organization you used at Home to finish loading these records."
    );
  if (
    pending.holderOrg
      ? result.scope !== "organization" ||
        result.organization?.toLowerCase() !==
          pending.holderOrg.toLowerCase() ||
        org.toLowerCase() !== pending.holderOrg.toLowerCase()
      : result.scope === "organization" || result.organization !== undefined
  )
    throw Error("Home returned a result for a different vault.");
  if (Array.isArray(result.references)) {
    if (pending.action !== "browse" && pending.action !== "personal")
      throw Error("Unexpected credential list from Home.");
    const refs: CredentialRef[] = result.references.map((r: CredentialRef) =>
      reference({
        hash: r.hash,
        type: r.type,
        issuer: r.issuer,
        platform: r.platform,
      })
    );
    if (
      refs.some(
        (r) => (r.issuer === "myorgwallet") !== (pending.action === "personal")
      )
    )
      throw Error("These records belong to a different vault.");
    return { kind: "sync", refs };
  }
  const ref = reference({
    hash: result.hash,
    uid: result.uid,
    type: result.type ?? pending.type,
    ...(pending.action === "linkedin" && { platform: "LinkedIn" }),
    ...(pending.action === "google" && { platform: "Google" }),
    ...(pending.action === "issue" && { draftHash: pending.draftHash }),
    ...(["linkedin", "google", "email"].includes(pending.action ?? "") && {
      display: result.display,
    }),
    // An issued record keeps the summary this window wrote when it made the request.
    ...(pending.action === "issue" && typeof pending.display === "string" && { display: pending.display }),
    issuer: result.issuer ?? pending.issuer,
  });
  if (
    (pending.action === "publish" &&
      (!ref.uid ||
        (pending.hash && pending.hash.toLowerCase() !== ref.hash))) ||
    ((pending.action === "linkedin" || pending.action === "google") &&
      (ref.type !== "SocialAccountCredential" ||
        ref.uid ||
        ref.issuer !== "myorgwallet")) ||
    (pending.action === "email" &&
      (ref.type !== "EmailCredential" ||
        ref.uid ||
        ref.issuer !== "myorgwallet")) ||
    pending.action === "personal" ||
    (pending.action !== "browse" &&
      pending.issuer !== ref.issuer &&
      !(result.scope === "personal" && ref.issuer === "myorgwallet"))
  )
    throw Error("Home returned a different credential or issuer.");
  return { kind: "receipt", ref };
}
export function captureWalletReturn() {
  const params = new URLSearchParams(location.hash.slice(1));
  const cancelled = params.get("walletCancelled");
  const raw = params.get("walletResult");
  if (cancelled) {
    const pending = JSON.parse(sessionStorage.getItem(approvalKey) || "null");
    if (cancelled === pending?.state) {
      sessionStorage.removeItem(approvalKey);
      sessionStorage.removeItem(returnKey);
      history.replaceState(history.state, "", location.pathname);
      if (sessionStorage.getItem("mow.approval-window") === cancelled) {
        sessionStorage.removeItem("mow.approval-window");
        window.close();
      }
    }
    return;
  }
  if (!raw) return;
  try {
    const pending = JSON.parse(sessionStorage.getItem(approvalKey) || "null");
    if (pending?.state && JSON.parse(raw)?.state === pending.state)
      sessionStorage.setItem(returnKey, raw);
  } catch {
    /* The records page can still process the original fragment. */
  }
}
export async function acceptWalletReturn(
  person: string,
  organizations: string[]
): Promise<RecordReturn | undefined> {
  const fragment = new URLSearchParams(location.hash.slice(1)).get(
    "walletResult"
  );
  const raw = fragment || sessionStorage.getItem(returnKey);
  if (!raw) return;
  const pending: Pending | null = JSON.parse(
    sessionStorage.getItem(approvalKey) || "null"
  );
  const org =
    pending?.org === "personal"
      ? "personal"
      : organizations.find(
          (a) => a.toLowerCase() === pending?.org?.toLowerCase()
        );
  if (!org)
    throw Error(
      "Choose the organization used at Home to load these credentials."
    );
  const result = parseRecordReturn(raw, pending, person, org);
  const target =
    !pending!.holderOrg &&
    result.kind === "receipt" &&
    result.ref.issuer === "myorgwallet"
      ? "personal"
      : org;
  const wallet = scope(person, target),
    updated = Date.now(),
    started = pending!.started ?? updated;
  await db.transaction("rw", credentials, syncs, async () => {
    const previous = await credentials.where("wallet").equals(wallet).toArray();
    const byHash = new Map(previous.map((r) => [r.hash, r]));
    const incoming = result.kind === "sync" ? result.refs : [result.ref];
    if (result.kind === "sync") {
      const last = await syncs.get(wallet);
      if (last && last.started > started) return;
      const hashes = new Set(incoming.map((r) => r.hash));
      await credentials.bulkDelete(
        previous
          .filter(
            (r) =>
              (r.issuer === "myorgwallet") ===
                (pending!.action === "personal") &&
              !hashes.has(r.hash) &&
              r.updated <= started
          )
          .map((r) => [wallet, r.hash])
      );
      await syncs.put({ wallet, started, synced: updated });
    }
    await credentials.bulkPut(
      incoming.map((ref) => ({
        ...byHash.get(ref.hash),
        ...ref,
        wallet,
        org: target.toLowerCase(),
        updated,
      }))
    );
  });
  // React StrictMode or a second navigation can consume the same receipt concurrently.
  if (sessionStorage.getItem(returnKey) === raw)
    sessionStorage.removeItem(returnKey);
  if (
    JSON.parse(sessionStorage.getItem(approvalKey) || "null")?.state ===
    pending!.state
  )
    sessionStorage.removeItem(approvalKey);
  if (
    fragment &&
    location.pathname === "/records" &&
    new URLSearchParams(location.hash.slice(1)).get("walletResult") === raw
  )
    history.replaceState(history.state, "", location.pathname);
  if (sessionStorage.getItem("mow.approval-window") === pending!.state) {
    sessionStorage.removeItem("mow.approval-window");
    // Notify the requesting tab only after the verified reference is committed to shared IndexedDB.
    try {
      const channel = new BroadcastChannel("mow.record-receipts");
      channel.postMessage({
        state: pending!.state,
        person,
        org: target,
        result,
      });
      channel.close();
    } catch {
      /* Dexie still delivers the saved reference to other open tabs. */
    }
    window.close();
  }
  return result;
}
export function useCredentialRefs(person: string, org?: string) {
  const wallet = scope(person, org || "");
  const [value, setValue] = useState<{ index?: Index; error?: string }>({});
  useEffect(() => {
    const subscription = liveQuery(() =>
      db.transaction("r", credentials, syncs, async () => ({
        refs: (
          await credentials
            .where("wallet")
            [org ? "equals" : "startsWith"](wallet)
            .toArray()
        ).sort((a, b) => b.updated - a.updated),
        synced: (await syncs.get(wallet))?.synced,
      }))
    ).subscribe({
      next: (index) => setValue({ index }),
      error: () =>
        setValue({
          error: "This browser could not read the saved credential references.",
        }),
    });
    return () => subscription.unsubscribe();
  }, [wallet, org]);
  return value;
}
