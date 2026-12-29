import app from '../src/index';
import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedDefinition, recordType, vaultResponse } from '../src/vault';
import { requirePlaybook } from '../src/playbook-gate';
import { answerWithPlaybook } from '../src/harness';
import { organization, verifyWire } from '../src/authority';
import { checkServiceWireShape } from '../src/service-wire';
import { contractsOf, methods } from '../src/authority';
import {
  encodeAllowedMethodsTerms,
  encodeAllowedTargetsTerms,
  encodeTimestampTerms,
} from '@agenticprimitives/delegation';
import { skillSelector } from '@agenticprimitives/a2a';
import release from '../releases/myorgwallet-agent.json';
import domain from '../domain.json';

const workspace = '0x00000000000000000000000000000000000000a1';
const delegate = '0x00000000000000000000000000000000000000b1';
const peer = '0x00000000000000000000000000000000000000c1';
const org = { address: peer, name: 'example.org' };
const key = release.definition.archetypeId;
const lock = { playbooks: { [key]: { digest: release.digest } } };
const record = {
  type: 'ap.archetype-assignment.v1',
  archetypeId: key,
  archetypeVersion: release.definition.archetypeVersion,
  definitionDigest: release.digest,
  definition: release.definition,
};

test('MCP release and assignment are distinct, and every question reads the assigned instructions', async () => {
  const values = new Map<string, string>([['release/' + release.digest, JSON.stringify(release)]]);
  const store = {
    get: async (k: string) => values.get(k) ?? null,
    put: async (k: string, v: string) => {
      values.set(k, v);
    },
    delete: async (k: string) => {
      values.delete(k);
    },
  };
  const call = async (name: string, value?: unknown) => {
    const r = await vaultResponse(
      new Request('https://private/mcp', {
        method: 'POST',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: '1',
          method: 'tools/call',
          params: { name, arguments: { subject: workspace, recordType, record: value } },
        }),
      }),
      store,
    );
    return r.json() as Promise<any>;
  };
  assert.ok(approvedDefinition(release.definition));
  assert.equal(
    (await call('vault.release')).result.structuredContent.record.digest,
    domain.releaseDigest,
  );
  const reader = async () => (await call('vault.get')).result.structuredContent.record;
  assert.equal((await requirePlaybook(reader, workspace, lock, () => {})).ok, false);
  assert.equal(
    (await call('vault.put', record)).result.structuredContent.record.definitionDigest,
    release.digest,
  );
  const gate = await requirePlaybook(reader, workspace, lock, () => {});
  assert.ok(gate.ok);
  let calls = 0;
  const askPeer = async (question: string) => {
    assert.equal(question, 'How many reviewers are required?');
    calls++;
    return 'Our policy requires two reviewers.';
  };
  const ai = (consultOrganization: boolean) => ({
    run: async (_model: string, opts: { messages: { role: string; content: string }[] }) => {
      assert.ok(opts.messages[0].content.includes(gate.playbook.instructions));
      return {
        response: {
          consultOrganization,
          organizationQuestion: 'How many reviewers are required?',
          answer: 'A credential records an issuer’s claims about a subject.',
        },
      };
    },
  });
  assert.match(
    (await answerWithPlaybook(gate.playbook, 'What is a credential?', org, ai(false), askPeer)).text,
    /issuer/,
  );
  assert.equal(calls, 0);
  for (const scope of ['person', 'organization'] as const) {
    const registryAnswer = 'The registry returned one public attestation for the ' + scope + '.';
    const selector = { run: async () => ({ response: { readAttestations: scope, consultOrganization: false } }) };
    const result = await answerWithPlaybook(
      gate.playbook, 'List public attestations', scope === 'person' ? null : org, selector,
      askPeer, async (selected) => {
        assert.equal(selected, scope);
        return registryAnswer;
      },
    );
    assert.equal(result.text, registryAnswer);
    assert.equal(calls, 0);
  }
  assert.deepEqual(
    await answerWithPlaybook(gate.playbook, 'What is our review policy?', org, ai(true), askPeer),
    { text: 'Our policy requires two reviewers.', sourceOrganization: peer, sourceName: 'example.org' },
  );
  assert.equal(calls, 1);
  await assert.rejects(
    answerWithPlaybook(gate.playbook, 'Review policy?', org, ai(true), async () => {
      throw Error('peer refused');
    }),
    /peer refused/,
  );
  const changed = structuredClone(record);
  changed.definition.instructions += ' additional instructions';
  assert.ok((await call('vault.put', changed)).error);
  values.set(workspace + '/' + recordType, JSON.stringify(changed));
  assert.equal((await requirePlaybook(reader, workspace, lock, () => {})).ok, false);
});

test('a peer approval names exactly one recipient and only harness.ask', () => {
  const now = Math.floor(Date.now() / 1000);
  const expect = { identity: workspace, delegate, skills: ['harness.ask'], target: peer };
  const caveats = [
    { enforcer: methods.timestamp, terms: encodeTimestampTerms(0, now + 500) },
    { enforcer: methods.allowedTargets, terms: encodeAllowedTargetsTerms([peer]) },
    {
      enforcer: methods.allowedMethods,
      terms: encodeAllowedMethodsTerms([skillSelector('harness.ask')]),
    },
  ];
  const wire = {
    delegator: workspace,
    delegate,
    caveats,
    authority: '0x' + 'ff'.repeat(32),
    signature: '0x00',
    salt: '1',
  };
  assert.equal(checkServiceWireShape(wire, expect, now, methods), null);
  assert.ok(checkServiceWireShape(wire, { ...expect, target: workspace }, now, methods));
  assert.ok(checkServiceWireShape(wire, { ...expect, skills: ['workspace.serve'] }, now, methods));
  assert.ok(checkServiceWireShape(wire, expect, now + 501, methods));
});

test('a permission is checked against the contracts it names', () => {
  const wire = (enforcer: string) => ({ caveats: [{ enforcer, terms: '0x' }] }) as unknown as Parameters<typeof contractsOf>[0];
  assert.equal(contractsOf(wire(methods.timestamp)), methods);
  const earlier = contractsOf(wire('0x5a11d8ff4e5ef341c66c98dfd2441b5858d8e293'));
  assert.notEqual(earlier.delegationManager, methods.delegationManager);
  // Another chain's contracts, or none: the current ones, which such a permission does not satisfy.
  assert.equal(contractsOf(wire('0x' + '1'.repeat(40))), methods);
});

test('a chartered workspace reports the next available authorization step', async () => {
  const env = { CHAIN_RPC_TOKEN: 'fixture' };
  await assert.rejects(verifyWire(env, null, workspace), /provision its signing key/);
  await assert.rejects(verifyWire({ ...env, DELEGATE_ADDRESS: delegate }, null, workspace),
    /custodian needs to authorize the workspace endpoint/);
});

test('organization selection is checked against the token holder at Home', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://www.faithnet.me/connect/related-orgs?view=governing-organizations');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture');
    return Response.json({ orgs: [{ orgAgent: peer, orgName: org.name, relationship: 'member' }] });
  });
  assert.deepEqual(await organization('fixture', peer), org);
  await assert.rejects(organization('fixture', workspace), /unavailable/);
  await assert.rejects(organization('fixture', 'https://example.com'), /Choose an organization/);
});

test('publishing reads the verified registry release, stores through MCP, and leaves assignments untouched', async (t) => {
  const values = new Map<string, string>();
  let writes = 0;
  const store = {
    get: async (k: string) => values.get(k) ?? null,
    put: async (k: string, v: string) => {
      writes++;
      values.set(k, v);
    },
    delete: async (k: string) => {
      values.delete(k);
    },
  };
  const source = t.mock.fn(async (request: Request) => {
    assert.equal(request.url,
      'https://skills-a2a-production.richardpedersen3.workers.dev/context/contexts/myorgwallet/archetypes/myorgwallet-agent/definition');
    assert.equal(request.headers.has('authorization'), false);
    return Response.json(release);
  });
  const env = {
    MCP: { fetch: (request: Request) => vaultResponse(request, store) },
    SKILLS: { fetch: source },
    GRANTS: store,
    AI: { run: async () => ({}) },
    CHAIN_RPC_TOKEN: 'fixture',
  };
  const sync = (digest: string) =>
    app.request(
      '/releases/sync',
      {
        method: 'POST',
        headers: { origin: 'https://skills.faithnet.io', 'content-type': 'application/json' },
        body: JSON.stringify({ digest }),
      },
      env,
    );
  assert.equal((await sync('unapproved')).status, 409);
  assert.equal(source.mock.callCount(), 0);
  const posted = await sync(release.digest);
  assert.equal(posted.status, 200);
  assert.equal(posted.headers.get('access-control-allow-origin'), 'https://skills.faithnet.io');
  assert.deepEqual(await posted.json(), { storedDigest: release.digest, archetype: key });
  assert.deepEqual([...values.keys()], ['release/' + release.digest]);
  assert.equal((await sync(release.digest)).status, 200);
  assert.equal(writes, 1);
});

test('a partner app may reach /a2a from its own origin, and no other origin may', async () => {
  const preflight = (origin: string) =>
    app.request('/a2a', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST' } }, {});
  const partner = await preflight('https://saltexchange.faithnet.town');
  assert.equal(partner.status, 204);
  assert.equal(partner.headers.get('access-control-allow-origin'), 'https://saltexchange.faithnet.town');
  assert.equal((await preflight('https://elsewhere.example')).headers.get('access-control-allow-origin'), null);
  // A lookup still needs a Home sign-in.
  const unsigned = await app.request(
    '/a2a',
    {
      method: 'POST',
      headers: { origin: 'https://saltexchange.faithnet.town', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: { message: { role: 'ROLE_USER', parts: [{ data: { skill: 'myorgwallet.org.search', name: 'x' } }] } } }),
    },
    {},
  );
  assert.equal(((await unsigned.json()) as { error?: { message?: string } }).error?.message, 'Connect at Home first.');
});
