// This Worker has no public route. Only the A2A service holds its MCP binding.
import {
  definitionDigest,
  validateAgentHarnessDefinition,
  type AgentHarnessDefinitionV1,
} from '@agenticprimitives/capability-claims';
import { address, type Kv } from './authority';
import kit from '../domain.json';

export const recordType = 'archetype.assignment';
export function approvedDefinition(value: unknown): value is AgentHarnessDefinitionV1 {
  if (!value || typeof value !== 'object') return false;
  const d = value as AgentHarnessDefinitionV1;
  return (
    validateAgentHarnessDefinition(d).ok &&
    d.archetypeId === 'skill:archetypes/' + kit.archetype &&
    d.applicableAgentTypes.length === 1 &&
    d.applicableAgentTypes[0] === 'workspace' &&
    Object.keys(d.sourceCommitments).length === Object.keys(kit.sourceCommitments).length &&
    Object.entries(kit.sourceCommitments).every(([ref, hash]) => d.sourceCommitments[ref] === hash) &&
    d.tools.length === 4 &&
    [
      'myorgwallet.wallet.answer',
      'myorgwallet.organizations.ask',
      'myorgwallet.credentials.draft',
      'myorgwallet.attestations.draft',
    ].every((id) => d.tools.some((t) => t.id === id))
  );
}
export async function vaultResponse(request: Request, store: Kv) {
  if (request.method !== 'POST' || new URL(request.url).pathname !== '/mcp')
    return new Response(null, { status: 404 });
  const rpc = (await request.json()) as {
    jsonrpc: string;
    id: string;
    method: string;
    params: { name: string; arguments: { subject: string; recordType: string; record?: any } };
  };
  if (rpc.method === 'initialize')
    return Response.json({
      jsonrpc: '2.0',
      id: rpc.id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'myorgwallet-mcp-vault', version: '1.0.0' },
      },
    });
  if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
  if (rpc.method === 'tools/list')
    return Response.json({
      jsonrpc: '2.0',
      id: rpc.id,
      result: {
        tools: ['vault.storeRelease', 'vault.release', 'vault.get', 'vault.put'].map((name) => ({
          name,
          description: {
            'vault.storeRelease':
              'Store the compiled MyOrgWallet Skills release by its verified digest.',
            'vault.release': 'Read the reviewed workspace playbook release.',
            'vault.get': 'Read the playbook assigned to a workspace.',
            'vault.put': 'Assign a validated playbook to a workspace.',
          }[name],
          inputSchema: {
            type: 'object',
            properties: {
              subject: { type: 'string' },
              recordType: { const: recordType },
              ...(['vault.put', 'vault.storeRelease'].includes(name)
                ? { record: { type: 'object' } }
                : {}),
            },
            required: [
              ...(['vault.get', 'vault.put'].includes(name) ? ['subject'] : []),
              'recordType',
              ...(['vault.put', 'vault.storeRelease'].includes(name) ? ['record'] : []),
            ],
          },
        })),
      },
    });
  const args = rpc.params?.arguments;
  const refuse = (message: string) =>
    Response.json({ jsonrpc: '2.0', id: rpc.id, error: { code: -32602, message } });
  if (rpc.jsonrpc !== '2.0' || rpc.method !== 'tools/call' || !args || args.recordType !== recordType)
    return refuse('Unknown MCP operation.');
  if (rpc.params.name === 'vault.storeRelease') {
    const release = args.record;
    if (
      release?.digest !== kit.releaseDigest ||
      release.warnings?.length ||
      !approvedDefinition(release.definition) ||
      definitionDigest(release.definition) !== release.digest
    )
      return refuse('The published release does not match the reviewed MyOrgWallet kit.');
    const key = 'release/' + release.digest;
    const serialized = JSON.stringify({
      definition: release.definition,
      digest: release.digest,
      warnings: [],
    });
    const existing = await store.get(key);
    if (!existing || JSON.stringify(JSON.parse(existing)) !== serialized)
      await store.put(key, serialized);
  }
  if (rpc.params.name === 'vault.release' || rpc.params.name === 'vault.storeRelease') {
    const release = JSON.parse((await store.get('release/' + kit.releaseDigest)) ?? 'null');
    if (
      !release ||
      !approvedDefinition(release.definition) ||
      definitionDigest(release.definition) !== kit.releaseDigest ||
      release.digest !== kit.releaseDigest
    )
      return refuse('The reviewed workspace release is unavailable.');
    return Response.json({
      jsonrpc: '2.0',
      id: rpc.id,
      result: {
        content: [{ type: 'text', text: release.digest }],
        structuredContent: { record: release },
      },
    });
  }
  if (!address.test(args.subject))
    return refuse('A workspace smart account is required for an assignment.');
  const key = args.subject.toLowerCase() + '/' + recordType;
  if (rpc.params.name === 'vault.put') {
    const r = args.record;
    if (
      r?.type !== 'ap.archetype-assignment.v1' ||
      !approvedDefinition(r.definition) ||
      r.archetypeId !== r.definition.archetypeId ||
      r.archetypeVersion !== r.definition.archetypeVersion ||
      definitionDigest(r.definition) !== r.definitionDigest
    )
      return refuse('Invalid MyOrgWallet playbook assignment.');
    await store.put(key, JSON.stringify(r));
  } else if (rpc.params.name !== 'vault.get') return refuse('Unknown MCP tool.');
  const stored = JSON.parse((await store.get(key)) ?? 'null');
  return Response.json({
    jsonrpc: '2.0',
    id: rpc.id,
    result: {
      content: [{ type: 'text', text: JSON.stringify(stored) }],
      structuredContent: { record: stored },
    },
  });
}
export default {
  fetch: (request: Request, env: { RECORDS: Kv }) => vaultResponse(request, env.RECORDS),
};
