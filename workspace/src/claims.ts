// CLAIMING AN ORGANIZATION IN THE DIRECTORY. Anyone signed in can find their organization there by its public details. To ask for it, they
// choose an organization agent they steward at Home. When that agent's DNS record is at the website on the directory's record, the claim
// is matched; a directory steward still decides. The DNS record is the one the domain badge uses (domain.ts), read here and never taken
// from the page.
import type { Claim, Claimable } from "../../sos-lookup-mcp/src/profile/claims";
import type { ProfileStore } from "../../sos-lookup-mcp/src/profile/directory";
import { address, Failure } from "./authority";
import { from } from "./directory-assistant";
import { challenge, normalizeDomain, txtRecords } from "./domain";
import type { Step } from "./onboarding";

type Who = { address: string; token: string; account?: { label?: string | null } };
type Input = Record<string, unknown>;
/** Reads Home: the organization, when this person stewards it. */
type Stewarded = (organization: unknown) => Promise<{ address: string; name?: string }>;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function findClaimable(store: ProfileStore, input: Input) {
  const q = { id: text(input.id, 80), name: text(input.name, 120), domain: text(input.domain, 200), state: text(input.state, 2).toUpperCase() };
  return from<{ organizations: Claimable[] }>(store.claimable(Object.fromEntries(Object.entries(q).filter(([, v]) => v))));
}
export async function ownClaims(store: ProfileStore, input: Input, stewarded: Stewarded) {
  return from<{ claims: Claim[] }>(store.claims((await stewarded(input.organization)).address));
}
export async function claimOrganization(store: ProfileStore, who: Who, input: Input, stewarded: Stewarded, records: typeof txtRecords = txtRecords) {
  if (typeof input.organization !== "string" || !address.test(input.organization)) throw new Failure(400, "Choose the organization agent you steward.");
  const agent = await stewarded(input.organization), [found] = (await findClaimable(store, { id: text(input.id, 80) || "-" })).organizations;
  if (!found) throw new Failure(404, "This organization is no longer in the directory.");
  const proof = found.domain ? await challenge(agent.address, normalizeDomain(found.domain)).catch(() => null) : null;
  // DNS that cannot be read now leaves the claim open. It can be checked again.
  const proved = !!proof && (await records(proof.recordName).catch((): string[] => [])).includes(proof.recordValue);
  const { claim } = await from<{ claim: Claim }>(store.claim({ organization: found.id, account: agent.address, accountName: agent.name || agent.address, ...(proved && { proved: proof!.domain }) }, { id: who.address, label: who.account?.label?.trim().slice(0, 80) || "Member" }));
  return { claim, ...(claim.state !== "matched" && claim.state !== "accepted" && proof && { proof }) };
}

/** The guide's next step, with the directory's record of the organization when its website is there. */
export async function withDirectory(step: Step, store: ProfileStore): Promise<Step> {
  if (!["organization", "choose-registration", "domain"].includes(step.step) || !step.facts.domain) return step;
  const found = (await findClaimable(store, { domain: step.facts.domain }).catch(() => ({ organizations: [] }))).organizations.filter((o) => !o.claimed);
  if (!found.length) return step;
  const [one] = found, place = [one!.city, one!.state].filter(Boolean).join(", ");
  return {
    ...step,
    say: step.say + (found.length === 1 ? ` The MyOrgWallet directory lists ${one!.name}${place ? " in " + place : ""} at this website. If it is yours, claim it.` : ` The MyOrgWallet directory lists ${found.length} organizations at this website. If one is yours, claim it.`),
    actions: [...step.actions, { kind: "claim", ...(found.length === 1 ? { id: one!.id } : { domain: step.facts.domain }), label: found.length === 1 ? "Claim " + one!.name : "Find yours in the directory" }],
  };
}
