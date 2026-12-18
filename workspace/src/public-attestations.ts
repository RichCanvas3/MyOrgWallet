import {
  createPublicClient,
  http,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { Failure } from "./authority";

const registry = "0xE135d506b9A9B62e0B5D4F682212c7224aa6566F";
const abi = parseAbi([
  "event Attested(address indexed subject, address indexed issuer, bytes32 indexed credentialType, bytes32 uid)",
  "event JointAttested(address indexed party1, address indexed party2, bytes32 indexed credentialType, bytes32 uid)",
  "function getAttestation(bytes32 uid) view returns ((bytes32 uid,bytes32 schemaId,bytes32 credentialType,bytes32 credentialHash,bytes32 refUID,bytes32 bilateralConsentRef,bytes32 offchainCredentialStatusList,uint64 epochBucket,uint64 revocationEpochBucket,address subject,address party2,address issuer))",
  "function isValid(bytes32 uid) view returns (bool)",
]);
type Hit = { uid: Hex; block: bigint; tx: Hex; parties: string[] };
type Snapshot = { head: bigint; hits: Hit[] };
type Index = { snapshot?: Snapshot };
// The registry first has bytecode on FaithNet at 149504. Earlier blocks cannot contain its events.
const deploymentBlock = 149504n;
const index: Index = {};

export function publicRegistry(reader: PublicClient, cache: Index = {}, firstBlock = 0n) {
  async function sync(): Promise<Snapshot> {
    const previous = cache.snapshot;
    const [chainId, head] = await Promise.all([
      reader.getChainId(), reader.getBlockNumber({ cacheTime: 0 }),
    ]);
    if (chainId !== 34348 || head < firstBlock)
      throw new Failure(503, "The FaithNet registry is unavailable at this block.");
    if (head === previous?.head) return previous;
    const tip = previous && previous.head < head ? previous.head : head;
    const from = previous && tip > firstBlock + 12n ? tip - 12n : firstBlock;
    const hits = previous?.hits ?? [];
    const next = hits.filter((r) => r.block < from);
    for (let page = from; page <= head; page += 20000n) {
      const reads = [];
      for (
        let start = page;
        start < page + 20000n && start <= head;
        start += 5000n
      ) {
        reads.push(
          reader.getLogs({
            address: registry,
            events: [abi[0], abi[1]],
            strict: true,
            fromBlock: start,
            toBlock: start + 4999n < head ? start + 4999n : head,
          }),
        );
      }
      for (const logs of await Promise.all(reads))
        for (const log of logs) {
          const parties =
            log.eventName === "Attested"
              ? [log.args.subject, log.args.issuer]
              : [log.args.party1, log.args.party2];
          if (log.eventName === "JointAttested") {
            const record = await reader.readContract({
              address: registry,
              abi,
              functionName: "getAttestation",
              args: [log.args.uid],
              blockNumber: head,
            });
            if (record.uid !== log.args.uid)
              throw new Failure(
                503,
                "The joint attestation does not match its registry event.",
              );
            parties.push(record.issuer);
          }
          next.push({
            uid: log.args.uid,
            tx: log.transactionHash,
            block: log.blockNumber,
            parties: parties.map((a) => a.toLowerCase()),
          });
        }
    }
    const snapshot = { head, hits: next };
    // Only completed data crosses Worker invocations. An older concurrent read keeps its own view.
    if (!cache.snapshot || cache.snapshot === previous || head > cache.snapshot.head)
      cache.snapshot = snapshot;
    return snapshot;
  }
  return async (accounts: string[]) => {
    const { head, hits } = await sync();
    const subjects = new Set(accounts.map((a) => a.toLowerCase()));
    const matches = hits
      .filter((h) => h.parties.some((p) => subjects.has(p)))
      .reverse();
    return Promise.all(
      matches.map(async (h) => {
        const read = {
          address: registry as Address,
          abi,
          args: [h.uid] as const,
          blockNumber: head,
        };
        const [record, valid] = await Promise.all([
          reader.readContract({ ...read, functionName: "getAttestation" }),
          reader.readContract({ ...read, functionName: "isValid" }),
        ]);
        if (record.uid !== h.uid)
          throw new Failure(
            503,
            "FaithNet returned an inconsistent attestation.",
          );
        return {
          uid: h.uid,
          block: Number(h.block),
          tx: h.tx,
          hash: record.credentialHash,
          schema: record.schemaId,
          type: record.credentialType,
          issuer: record.issuer.toLowerCase(),
          subject: record.subject.toLowerCase(),
          party2: record.party2.toLowerCase(),
          valid,
        };
      }),
    );
  };
}
export async function listPublicAttestations(token: string, accounts: string[]) {
  if (!token)
    throw new Failure(503, "The workspace cannot read the FaithNet registry.");
  // viem owns a request batch scheduler per transport. Keep its timers and pending I/O request-local.
  const reader = createPublicClient({
    cacheTime: 0,
    transport: http("https://rpc.faithnet.io", {
      batch: { batchSize: 4 },
      retryDelay: 1000,
      fetchOptions: { headers: { authorization: "Bearer " + token } },
    }),
  });
  try {
    return await publicRegistry(reader, index, deploymentBlock)(accounts);
  } catch (error) {
    if (error instanceof Failure) throw error;
    // RPC errors may carry request metadata. Only log error types, numeric codes and HTTP status.
    const causes = [];
    for (let cause = error; cause instanceof Error && causes.length < 5; cause = cause.cause) {
      const rpc = cause as Error & { code?: number; status?: number };
      causes.push({ name: rpc.name, code: rpc.code, status: rpc.status });
    }
    console.warn("Public attestation registry read failed", { causes });
    throw new Failure(503, "FaithNet could not complete the registry read. Refresh public attestations to retry.");
  }
}
