import { useCallback, useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { callSkill } from "./workspaceAgent";
import type { StoredRef } from "./walletRecordIndex";

export type OnboardingAction =
  | { kind: "badge"; badge: "email" | "linkedin" | "google"; label: string }
  | { kind: "ask"; field: "website" | "name"; label: string }
  | { kind: "registration"; ref: string; label: string }
  | { kind: "lookup"; name: string; label: string }
  | { kind: "choose-organization"; label: string }
  | { kind: "claim"; id?: string; domain?: string; label: string }
  | { kind: "domain"; domain?: string; label: string }
  | { kind: "org-email"; email?: string; label: string };
export type OnboardingCandidate = {
  ref: string;
  name: string;
  status: string | null;
  entityType: string | null;
  formed: string | null;
  address: string | null;
  ein: string | null;
};
export type OnboardingStep = {
  step: string;
  say: string;
  facts: Record<string, string>;
  actions: OnboardingAction[];
  candidates?: OnboardingCandidate[];
};
const badgeOf = (r: StoredRef) => ({ type: r.type, platform: r.platform, display: r.display });

/**
 * The guide: the agent reads the badges held so far (and any answer) and says what comes next. It runs again
 * whenever the badges or the chosen organization change.
 */
export function useOnboarding(
  refs: StoredRef[] | undefined,
  organization?: { address: Address; name?: string; relationship: string } | null
) {
  const [step, setStep] = useState<OnboardingStep>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const run = useRef(0);
  const personal = (refs ?? []).filter((r) => r.issuer === "myorgwallet" && r.org === "personal");
  const orgRefs = organization ? (refs ?? []).filter((r) => r.org === organization.address.toLowerCase()) : [];
  const signature = JSON.stringify([personal.map(badgeOf), orgRefs.map((r) => r.type), organization?.address, organization?.relationship]);

  const ask = useCallback(
    async (answer: { website?: string; name?: string } = {}) => {
      if (!refs) return;
      const id = ++run.current;
      setLoading(true);
      setError("");
      try {
        const next = await callSkill<OnboardingStep>("myorgwallet.onboard.next", {
          badges: personal.map(badgeOf),
          ...(organization && {
            organization: { name: organization.name ?? "", relationship: organization.relationship, badges: orgRefs.map(badgeOf) },
          }),
          ...answer,
        });
        if (id === run.current) setStep(next);
      } catch (e) {
        if (id === run.current) setError((e as Error).message);
      } finally {
        if (id === run.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, !!refs]
  );
  useEffect(() => {
    void ask();
  }, [ask]);
  /** The field the guide is waiting for, so typed chat goes to it. */
  const awaiting = step?.actions.find((a): a is Extract<OnboardingAction, { kind: "ask" }> => a.kind === "ask")?.field;
  return { step, loading, error, ask, awaiting };
}
