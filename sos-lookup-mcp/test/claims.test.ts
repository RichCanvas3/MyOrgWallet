import assert from "node:assert/strict";
import test from "node:test";
import { claim, claimable, claims, decideClaim } from "../src/claims";
import { profileFields } from "../src/profile/fields";
import { listColumns } from "../src/profiles";
import { testDb } from "./d1";

const at = "2026-12-17T00:00:00.000Z", by = { id: "0x" + "9".repeat(40), label: "Pat" }, a = "0x" + "a".repeat(40), b = "0x" + "b".repeat(40);
async function directory() {
  const db = testDb();
  for (const [id, name, website] of [["d-1", "Grace Church", "https://www.grace.org/about"], ["d-2", "Saving Grace", "https://savinggrace.org"], ["d-3", "Grace House", ""]]) {
    const f = profileFields({ name, state: "CO", city: "Erie", website, notes: "Private note" });
    await db.prepare(`INSERT INTO directory_profiles (${listColumns}) VALUES (${Array(12).fill("?").join(",")})`).bind(id, id, name, name!.toUpperCase(), "CO", null, null, null, JSON.stringify(f), at, at, "list").run();
  }
  return db;
}
test("an organization is found by its whole website, its name or its ID, with public details only", async () => {
  const db = await directory(), ids = async (q: object) => (await claimable(db, q)).organizations.map((o) => o.id);
  assert.deepEqual([await ids({ domain: "grace.org" }), await ids({ name: "grace" }), await ids({ id: "d-3" }), await ids({ name: "gr" }), await ids({})], [["d-1"], ["d-1", "d-3", "d-2"], ["d-3"], [], []]);
  assert.deepEqual((await claimable(db, { id: "d-1" })).organizations[0], { id: "d-1", name: "Grace Church", city: "Erie", state: "CO", mission: null, website: "https://www.grace.org/about", domain: "grace.org", claimed: false });
});
test("a claim is matched only by the website on the record, and one agent at most is linked", async () => {
  const db = await directory(), ask = async (account: string, proved?: string, organization = "d-1") => (await claim(db, { organization, account, accountName: "Grace", ...(proved && { proved }) }, by)).claim.state;
  assert.deepEqual([await ask(a), await ask(a, "other.org"), await ask(a, "grace.org"), await ask(a)], ["open", "open", "matched", "matched"]);
  assert.equal(await ask(b), "open");
  assert.equal((await decideClaim(db, { organization: "d-1", account: a, accept: true }, by)).claim.state, "accepted");
  await assert.rejects(decideClaim(db, { organization: "d-1", account: b, accept: true }, by), { status: 409 });
  await assert.rejects(ask("0x" + "c".repeat(40)), { status: 409 });
  assert.equal((await claimable(db, { id: "d-1" })).organizations[0]!.claimed, true);
  assert.deepEqual((await claims(db)).claims.map((c) => [c.account, c.state]), [[b, "open"], [a, "accepted"]]);
  assert.deepEqual((await claims(db, a)).claims.map((c) => c.account), [a]);
});
test("a refusal stands until the website is proved", async () => {
  const db = await directory(), ask = async (proved?: string) => (await claim(db, { organization: "d-1", account: a, accountName: "Grace", ...(proved && { proved }) }, by)).claim.state;
  await ask(); await decideClaim(db, { organization: "d-1", account: a, accept: false }, by);
  assert.deepEqual([await ask(), await ask("grace.org")], ["refused", "matched"]);
});
