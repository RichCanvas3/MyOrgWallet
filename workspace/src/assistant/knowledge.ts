// The vocabulary a page reader chooses topics from: the work topics of the shared organizations ontology, with the phase each
// belongs to. MyOrgWallet keeps no separate knowledge base. What was found before is on the profile itself.
import { workPhases, workTopics } from '../../../sos-lookup-mcp/src/work-concepts';
import type { Env } from './env.js';
import type { CallOptions } from './tools.js';

export interface Grounds { topics: { id: string; subject: string; label: string; meaning: string }[]; memory: { source: string; title: string; text: string; observedAt?: string }[]; status: string }
const phase = new Map(workPhases.map(p => [p.id, p]));
const topics = workTopics.map((t, i) => ({ id: 't' + (i + 1), subject: t.iri, label: t.label, meaning: [t.also && 'Also ' + t.also.toLowerCase() + '.', phase.get(t.phase)!.label + ': ' + phase.get(t.phase)!.meaning].filter(Boolean).join(' ') }));
export async function groundResearch(_env: Env, _name: string, _about: string, _options: CallOptions = {}): Promise<Grounds> { return { topics, memory: [], status: 'ok' }; }
