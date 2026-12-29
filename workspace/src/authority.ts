import { verifyAuthorization, type Delegation } from '@agenticprimitives/delegation';
import { createPublicClient, http, type Address } from 'viem';
import { checkServiceWireShape, type ServiceWire } from './service-wire';
import domain from '../domain.json';

export const home = 'https://www.faithnet.me';
export const owner = domain.owner.split(':')[2];
export const address = /^0x(?!0{40}$)[0-9a-f]{40}$/i;
// A permission names the contracts it was signed for. FaithNet's were replaced in place on 2026-12-28 (generation 5): new
// permissions name the first set. One given before names the second, and holds until its own end: those contracts are
// still on the chain, so its signature and any revocation are read there.
const generations = [
  {
    delegationManager: '0xce989BAc7A99F33d4101768F2B09AeA2a1358345',
    timestamp: '0x76dF0b72503277A1e3569D99Dd0087DCA54729BD',
    allowedTargets: '0xc06d148E6E993C229F6Ae9e979d07A988dF26fA4',
    allowedMethods: '0xd37fb3E8C74e2D3bed57fef089CF5DA676c5d596',
  },
  {
    delegationManager: '0x3BBeCcC7a52E1CE04a3BF7E7404D3BCBF566C490',
    timestamp: '0x5A11D8ff4E5Ef341c66C98dFD2441b5858d8e293',
    allowedTargets: '0x8421F81d4F5f7f64F2e518d8b2a12ef4C1d11088',
    allowedMethods: '0x2d1C7730D29Ba8aEE1D02f59eF0BBE88b439560e',
  },
];
/** The current contracts. */
export const methods = generations[0];
export const contractsOf = (wire: ServiceWire) =>
  generations.find((g) =>
    wire.caveats?.some((c) => c.enforcer?.toLowerCase() === g.timestamp.toLowerCase()),
  ) ?? methods;
export interface Kv {
  get(k: string): Promise<string | null>;
  put(k: string, v: string, options?: { expirationTtl: number }): Promise<void>;
  delete(k: string): Promise<void>;
}
export interface AuthorityEnv {
  CHAIN_RPC_TOKEN: string;
  DELEGATE_ADDRESS?: string;
}
export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function namedAgent(name: string) {
  const res = await fetch(home + '/connect/name-info?name=' + encodeURIComponent(name), {
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Failure(503, 'FaithNet Home could not resolve the agent name.');
  const data = (await res.json()) as { exists?: boolean; deployed?: boolean; agent?: string };
  return data.exists && data.deployed && address.test(data.agent ?? '')
    ? data.agent!.toLowerCase()
    : null;
}
export async function organization(token: string, target: unknown, requireSteward = false) {
  if (typeof target !== 'string' || !address.test(target))
    throw new Failure(400, 'Choose an organization from your FaithNet accounts.');
  const res = await fetch(home + '/connect/related-orgs?view=governing-organizations', {
    headers: { authorization: 'Bearer ' + token },
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok)
    throw new Failure(
      res.status === 401 ? 401 : 503,
      'FaithNet could not verify the organization relationship.',
    );
  const data = (await res.json()) as {
    orgs?: { orgAgent: string; orgName: string; relationship: string }[];
  };
  const row = data.orgs?.find(
    (r) =>
      r.orgAgent?.toLowerCase() === target.toLowerCase() &&
      (r.relationship === 'steward' || (!requireSteward && r.relationship === 'member')),
  );
  if (!row) throw new Failure(403, 'This organization is unavailable for your FaithNet account.');
  return { address: target.toLowerCase(), name: row.orgName };
}
export async function verifyWire(
  env: AuthorityEnv,
  wire: ServiceWire | null,
  identity: string,
  target = identity,
) {
  if (!env.DELEGATE_ADDRESS)
    throw new Failure(503, 'The workspace is chartered. FaithNet must provision its signing key before the custodian can authorize the endpoint.');
  if (!wire)
    throw new Failure(
      403,
      target === identity
        ? 'The custodian needs to authorize the workspace endpoint.'
        : 'The custodian needs to authorize questions to this organization in Workspace setup.',
    );
  if (!env.CHAIN_RPC_TOKEN)
    throw new Failure(503, 'The endpoint cannot check authorization on FaithNet.');
  const skill = target === identity ? 'workspace.serve' : 'harness.ask';
  if (
    wire.delegator.toLowerCase() !== identity ||
    wire.authority?.toLowerCase() !== '0x' + 'ff'.repeat(32)
  )
    throw new Failure(403, 'This authorization belongs to a different identity or delegation chain.');
  const contracts = contractsOf(wire);
  const problem = checkServiceWireShape(
    wire,
    { identity, delegate: env.DELEGATE_ADDRESS, skills: [skill], target },
    Math.floor(Date.now() / 1000),
    contracts,
  );
  if (problem) throw new Failure(403, problem);
  const result = await verifyAuthorization({
    publicClient: createPublicClient({
      transport: http('https://rpc.faithnet.io/', {
        fetchOptions: { headers: { authorization: 'Bearer ' + env.CHAIN_RPC_TOKEN } },
      }),
    }),
    delegationManager: contracts.delegationManager as Address,
    delegations: [{ ...wire, salt: BigInt(wire.salt) } as Delegation],
    sender: env.DELEGATE_ADDRESS as Address,
  });
  if (!result.ok)
    throw new Failure(403, 'FaithNet rejected the signature or the delegation was revoked.');
}
