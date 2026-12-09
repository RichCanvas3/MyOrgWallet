import { useState } from "react";
import type { Address } from "viem";
import { walletRequest } from "../context/faithnetSession";
import { openRecordAtHome, reserveRecordWindow } from "./faithnetRecords";
import type { StoredRef } from "./walletRecordIndex";

/**
 * Publish a saved badge as a public attestation on FaithNet: the agent asks for a publication ticket for the
 * credential, then Home opens in a popup for the holder (or the organization's steward) to approve.
 */
export function usePublishBadge(home: string | undefined, person: Address) {
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState("");
  async function publish(ref: StoredRef, organization?: Address) {
    if (!home || pending) return;
    if (!ref.type) return setError("Sync the vault to load this badge's type before publishing.");
    const popup = reserveRecordWindow();
    setPending(ref.hash);
    setError("");
    try {
      const proposal = await walletRequest("records/publish", { hash: ref.hash, type: ref.type, organization });
      if (
        proposal.person !== person.toLowerCase() ||
        proposal.hash !== ref.hash ||
        !/^[a-f0-9]{64}$/.test(proposal.ticket) ||
        proposal.organization !== organization ||
        !/^[a-z0-9-]+\.(me|org)$/.test(proposal.handle) ||
        !proposal.handle.endsWith(organization ? ".org" : ".me")
      )
        throw Error("The agent returned an invalid publication request.");
      openRecordAtHome(
        home,
        person,
        { action: "publish", hash: ref.hash, type: ref.type, ticket: proposal.ticket, handle: proposal.handle },
        organization,
        popup
      );
    } catch (e) {
      popup?.close();
      setError((e as Error).message);
    } finally {
      setPending(undefined);
    }
  }
  return { publish, pending, error };
}
