import test from "node:test";
import assert from "node:assert/strict";
import { publicRegistry } from "../src/public-attestations";
import { requestPublication, publishSkill } from "../src/publication";
const person = "0x" + "1".repeat(40),
  other = "0x" + "2".repeat(40),
  hash = "0x" + "3".repeat(64),
  uid = "0x" + "4".repeat(64);
test("one request can finish a registry read while another request is still scanning", async () => {
  const cache = {};
  const start = 149504n;
  let signalStarted!: () => void;
  let failScan!: (reason: Error) => void;
  const started = new Promise<void>((resolve) => {
    signalStarted = resolve;
  });
  const blocked = new Promise<never>((_, reject) => {
    failScan = reject;
  });
  const reader = {
    getChainId: async () => 34348,
    getBlockNumber: async () => start + 1n,
    getLogs: async ({ fromBlock }: { fromBlock: bigint }) => {
      assert.equal(fromBlock, start);
      return [];
    },
  };
  const slow = {
    ...reader,
    getLogs: () => {
      signalStarted();
      return blocked;
    },
  };
  const first = publicRegistry(slow as never, cache, start)([person]);
  await started;
  try {
    assert.deepEqual(
      await publicRegistry(reader as never, cache, start)([other]),
      []
    );
  } finally {
    failScan(new Error("scan interrupted"));
    await assert.rejects(first, /interrupted/);
  }
  const cached = {
    ...reader,
    getLogs: () => assert.fail("rescan of a completed head"),
  };
  assert.deepEqual(
    await publicRegistry(cached as never, cache, start)([person]),
    []
  );
});
test("lists both registry event kinds, scopes accounts, and observes revocation", async () => {
  let valid = true,
    head = 5040n;
  const reader = {
    getChainId: async () => 34348,
    getBlockNumber: async () => head,
    getLogs: async ({ fromBlock }: { fromBlock: bigint }) =>
      fromBlock === 0n
        ? [
            {
              eventName: "JointAttested",
              args: { uid, party1: other, party2: person },
              transactionHash: hash,
              blockNumber: 3n,
              logIndex: 0,
            },
          ]
        : [],
    readContract: async ({ functionName }: { functionName: string }) =>
      functionName === "isValid"
        ? valid
        : {
            uid,
            credentialHash: hash,
            issuer: other,
            subject: other,
            party2: person,
          },
  };
  const list = publicRegistry(reader as never);
  assert.equal((await list([person]))[0].hash, hash);
  assert.equal((await list([other]))[0].uid, uid);
  assert.deepEqual(await list(["unrelated"]), []);
  head++;
  valid = false;
  assert.equal((await list([person]))[0].valid, false);
});
test("workspace routes only the opaque intent reference to the resolved holder and checks the reply", async (t) => {
  const rows = new Map<string, string>();
  const store = {
    put: async (k: string, v: string) => {
      rows.set(k, v);
    },
    get: async (k: string) => rows.get(k) ?? null,
    delete: async () => {},
  };
  let forwarded = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://www.faithnet.me/connect/reverse-name?"))
      return Response.json({ address: person, name: "holder.me" });
    assert.equal(url, "https://edge.faithnet.io/api/a2a/holder.me");
    const { id, params } = JSON.parse(String(init.body));
    const data = params.message.parts[0].data;
    assert.deepEqual(Object.keys(data).sort(), ["skill", "step", "ticket"]);
    assert.equal(data.skill, publishSkill);
    assert.equal(data.step, "propose");
    assert.equal(
      JSON.parse(rows.get("publication/" + data.ticket)!).hash,
      hash
    );
    forwarded++;
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        message: {
          role: "ROLE_AGENT",
          parts: [
            {
              data: {
                skill: publishSkill,
                status: "approval-required",
                ticket: data.ticket,
                person: forwarded === 1 ? person : other,
                hash,
              },
            },
          ],
        },
      },
    });
  });
  const who = { address: person, token: "relying-id" };
  assert.equal(
    (await requestPublication(store, who, hash, "EvidenceCredential")).handle,
    "holder.me"
  );
  await assert.rejects(
    requestPublication(store, who, hash, "EvidenceCredential"),
    /has not accepted/
  );
  await assert.rejects(
    requestPublication(store, who, "bad", "EvidenceCredential"),
    /saved credential/
  );
});
test("an organization request goes to the named org and preserves the individual requester", async (t) => {
  const rows = new Map<string, string>();
  const store = {
    put: async (k: string, v: string) => {
      rows.set(k, v);
    },
    get: async (k: string) => rows.get(k) ?? null,
    delete: async () => {},
  };
  let handle = "example.org";
  let reportedHolder = other;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/reverse-name")) {
      assert.equal(new URL(url).searchParams.get("address"), other);
      return Response.json({ address: other, name: handle });
    }
    assert.equal(url, "https://edge.faithnet.io/api/a2a/example.org");
    const { id, params } = JSON.parse(String(init.body));
    const { ticket } = params.message.parts[0].data;
    const intent = JSON.parse(rows.get("publication/" + ticket)!);
    assert.equal(intent.person, person);
    assert.equal(intent.organization, other);
    return Response.json({
      id,
      result: {
        message: {
          role: "ROLE_AGENT",
          parts: [
            {
              data: {
                skill: publishSkill,
                status: "approval-required",
                person,
                holder: reportedHolder,
                hash,
                ticket,
              },
            },
          ],
        },
      },
    });
  });
  const propose = () =>
    requestPublication(
      store,
      { address: person, token: "relying-id" },
      hash,
      "EvidenceCredential",
      other
    );
  assert.deepEqual((await propose()).organization, other);
  reportedHolder = person;
  await assert.rejects(propose(), /has not accepted/);
  handle = "example.me";
  await assert.rejects(propose(), /primary agent name/);
});
