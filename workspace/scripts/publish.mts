// Publish only into the existing domain owned by the signed-in Skills custodian.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { validateAgentHarnessDefinition, definitionDigest } from '@agenticprimitives/capability-claims';
import lock from '../domain.json';

const root = process.env.SKILLS_REPO;
const source = async (path: string) => {
  if (root) return readFileSync(resolve(root, path), 'utf8');
  return execFileSync(
    'gh',
    [
      'api',
      '-H',
      'Accept: application/vnd.github.raw+json',
      'repos/agentictrustlabs/skills/contents/' + path + '?ref=' + lock.revision,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
};
const base = 'https://skills-a2a-production.richardpedersen3.workers.dev';
const context = '/context/contexts/myorgwallet';
const publish = process.argv[2] !== 'check';
let token = '';
if (publish) {
  const raw = readFileSync(process.env.SKILLS_SESSION_FILE ?? '/tmp/skills-session.json', 'utf8').trim();
  token = raw.startsWith('{') ? JSON.parse(raw).token : raw;
}
async function api(method: string, path: string, body?: unknown, missingOK = false) {
  const r = await fetch(base + path, {
    method,
    redirect: 'error',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (missingOK && r.status === 404) return {};
  if (!r.ok) throw Error(method + ' ' + path + ' returned ' + r.status);
  return r.json() as Promise<any>;
}
const domain = await api('GET', context);
if (domain.owner.toLowerCase() !== lock.owner || domain.id !== 'myorgwallet')
  throw Error('The domain owner has changed.');
if (publish) {
  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  if (claims.exp * 1000 <= Date.now() || claims.sub.toLowerCase() !== domain.owner.toLowerCase())
    throw Error('A current Skills session from the MyOrgWallet domain owner is required.');
}
const packs = publish
  ? JSON.parse(await source('ontology/myorgwallet/archetypes.json'))
  : [
      { id: lock.archetype, agentType: 'workspace' },
      { id: 'myorgwallet-issuer', agentType: 'person' },
    ];
if (publish) {
  const ontology = await source('ontology/myorgwallet/tbox.ttl');
  const previous = await api('GET', context + '/ontology');
  if (!previous.turtle.includes(ontology))
    await api('PUT', context + '/ontology', { turtle: previous.turtle + '\n' + ontology });
  const workspace = packs.find((p: any) => p.agentType === 'workspace');
  for (const ref of [...workspace.skills, ...packs.map((p: any) => 'skill:archetypes/' + p.id)]) {
    const id = ref.slice(6);
    const content = await source((id.startsWith('archetypes/') ? '' : 'skills/') + id + '/SKILL.md');
    const current = await api(
      'GET',
      '/skill?skillset=public&id=' + encodeURIComponent(ref),
      undefined,
      true,
    );
    if (current.content !== content || current.status !== 'published')
      await api('POST', '/publish', {
        skillset: 'public',
        domain: 'myorgwallet',
        namespace: id.split('/')[0],
        content,
        status: 'published',
      });
  }
  for (let i = 0; i < workspace.skills.length; i++) {
    const capability = workspace.capabilities[i],
      skill = workspace.skills[i];
    await api('POST', context + '/capabilities', {
      id: capability.replaceAll('.', '-'),
      capabilityId: capability,
      label: capability.split('.').slice(1).join(' '),
    });
    await api('POST', context + '/link', { skill, capability, class: workspace.classes[i] });
  }
  for (const p of packs) {
    const path = context + '/archetypes/' + p.id;
    await api('POST', context + '/archetypes', { id: p.id, label: p.label, description: p.description });
    for (const v of [
      { kind: p.kindIri },
      ...p.classes.map((c: string) => ({ class: c })),
      ...['skill:archetypes/' + p.id, ...p.skills].map((skill) => ({ skill })),
      ...p.capabilities.map((c: string) => ({ capability: c.replaceAll('.', '-') })),
    ])
      await api('POST', path + '/attach', v);
  }
}
let workspaceDigest = '';
for (const p of packs) {
  const compiled = await api('GET', context + '/archetypes/' + p.id + '/definition');
  if (
    !compiled.definition ||
    !validateAgentHarnessDefinition(compiled.definition).ok ||
    definitionDigest(compiled.definition) !== compiled.digest ||
    compiled.warnings?.length
  )
    throw Error('Invalid compiled playbook for ' + p.id);
  if (p.id === lock.archetype) workspaceDigest = compiled.digest;
  console.log(p.id, compiled.digest);
}

if (publish) {
  const r = await fetch('https://myorgwallet-a2a-faithnet.richardpedersen3.workers.dev/releases/sync', {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ digest: workspaceDigest }),
  });
  const receipt = (await r.json()) as { storedDigest?: string; error?: string };
  if (!r.ok || receipt.storedDigest !== workspaceDigest)
    throw Error(receipt.error || 'MCP vault did not confirm publication.');
  console.log('Verified MyOrgWallet MCP vault release', receipt.storedDigest);
}
