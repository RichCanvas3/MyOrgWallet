import assert from "node:assert/strict";
import test from "node:test";
import { claimOrganization, withDirectory } from "../src/claims";
import { challenge } from "../src/domain";
import { Failure } from "../src/authority";
import type { ProfileStore } from "../../sos-lookup-mcp/src/profile/directory";

const org = "0x" + "a".repeat(40), who = { address: "0x" + "9".repeat(40), token: "t" };
function store(domain: string | null = "grace.org", claimed = false) {
  const asked: any[] = [], one = { id: "d-1", name: "Grace Church", city: "Dallas", state: "TX", mission: null, website: domain && "https://" + domain, domain, claimed };
  return { asked, claimable: async () => JSON.stringify({ value: { organizations: [one] } }), claim: async (args: any) => { asked.push(args); return JSON.stringify({ value: { claim: { state: args.proved ? "matched" : "open" } } }); } } as unknown as ProfileStore & { asked: any[] };
}
const steward = async () => ({ address: org, name: "Grace" });

test("the DNS record is read here, so a page cannot say it proved a website", async () => {
  const s = store(), { recordValue } = await challenge(org, "grace.org"), input = { id: "d-1", organization: org, proved: "grace.org" };
  const open: any = await claimOrganization(s, who, input, steward, async () => []);
  assert.deepEqual([open.claim.state, open.proof.recordValue, s.asked[0].proved], ["open", recordValue, undefined]);
  const matched: any = await claimOrganization(s, who, input, steward, async () => [recordValue]);
  assert.deepEqual([matched.claim.state, matched.proof, s.asked[1].proved], ["matched", undefined, "grace.org"]);
  const down: any = await claimOrganization(s, who, input, steward, async () => { throw new Failure(503, "DNS"); });
  assert.equal(down.claim.state, "open");
});
test("only a steward of the agent may claim with it", async () => {
  const s = store();
  await assert.rejects(claimOrganization(s, who, { id: "d-1", organization: org }, async () => { throw new Failure(403, "no"); }), { status: 403 });
  await assert.rejects(claimOrganization(s, who, { id: "d-1" }, steward), { status: 400 });
  assert.equal(s.asked.length, 0);
});
test("the guide offers the directory's record at the person's website, in any state", async () => {
  const step = { step: "organization", say: "Nothing found.", facts: { domain: "grace.org" }, actions: [] } as const;
  const next = await withDirectory({ ...step, actions: [] }, store());
  assert.match(next.say, /Grace Church in Dallas, TX/);
  assert.deepEqual(next.actions, [{ kind: "claim", id: "d-1", label: "Claim Grace Church" }]);
  assert.deepEqual((await withDirectory({ ...step, actions: [] }, store("grace.org", true))).actions, []);
  const broken = { claimable: async () => { throw Error("down"); } } as unknown as ProfileStore;
  assert.equal((await withDirectory({ ...step, actions: [] }, broken)).say, "Nothing found.");
});
