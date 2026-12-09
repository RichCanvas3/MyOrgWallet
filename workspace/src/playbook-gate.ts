// Read the workspace assignment through its private MCP vault and re-derive the approved digest on every ask.
import { loadPlaybook, type PlaybookScope } from '@agenticprimitives/harness';

export type ReadSubjectRecord = (subject: string, recordType: string) => Promise<unknown>;

export interface PlaybookLock {
  /** Approved playbooks, keyed by archetype id. Approved by the custodian during assignment. */
  playbooks?: Record<string, { digest?: string; context?: string; assignedAt?: string; agent?: string }>;
}

export type PlaybookGate =
  | { ok: true; playbook: PlaybookScope }
  | { ok: false; code: 'playbookUnavailable'; reason: string; pending: boolean };

const DIGEST = /^0x[0-9a-f]{64}$/;

/** The digests this deployment approved, per archetype. A malformed entry approves nothing. */
export function approvedDigests(lock: PlaybookLock): Map<string, string> {
  const out = new Map<string, string>();
  for (const [archetypeId, p] of Object.entries(lock.playbooks ?? {})) {
    const d = String(p?.digest ?? '').toLowerCase();
    if (DIGEST.test(d)) out.set(archetypeId, d);
  }
  return out;
}

/**
 * Load this agent's playbook the standard way, or refuse.
 *
 * `read` reads a record from the agent's own vault (spec 247). `lock` is the deployed `playbook.lock.json`.
 */
export async function requirePlaybook(
  read: ReadSubjectRecord | undefined,
  agent: string,
  lock: PlaybookLock,
  log: (line: string) => void = console.log,
): Promise<PlaybookGate> {
  const refuse = (reason: string, pending = false): PlaybookGate => {
    log(`[playbook] ${agent}: refused — ${reason}`);
    return { ok: false, code: 'playbookUnavailable', reason, pending };
  };
  const approved = approvedDigests(lock);
  if (!approved.size) return refuse('this deployment has not approved a playbook yet', true);
  if (!read)
    return refuse('this endpoint has no vault reader, so it cannot read its playbook assignment');

  // loadPlaybook swallows a failed read as "no record". Tell the two apart: an outage is not an unassigned agent.
  let readFailed: string | null = null;
  let sawRecord = false;
  const tracked: ReadSubjectRecord = async (subject, recordType) => {
    try {
      const rec = await read(subject, recordType);
      if (rec && typeof rec === 'object') sawRecord = true;
      return rec;
    } catch (e) {
      readFailed = e instanceof Error ? e.message : String(e);
      throw e;
    }
  };

  const said: string[] = [];
  const playbook = await loadPlaybook(
    tracked,
    agent,
    (line) => {
      said.push(line);
      log(line);
    },
    {
      isApproved: ({ digest, archetypeId }) => approved.get(archetypeId) === digest.toLowerCase(),
    },
  ).catch((e: unknown) => {
    said.push(e instanceof Error ? e.message : String(e));
    return null;
  });
  if (playbook) return { ok: true, playbook };

  if (readFailed) return refuse(`its vault could not be read (${readFailed})`);
  if (!sawRecord) return refuse('no playbook is assigned in its vault', true);
  const why = said.join(' ');
  if (/digest mismatch/.test(why))
    return refuse('the assignment in its vault does not hash to its pinned digest');
  if (/invalid/.test(why)) return refuse('the assigned definition does not validate');
  if (/NOT an approved digest|approval check failed/.test(why))
    return refuse('the assigned digest is not approved by this deployment');
  return refuse('the assignment in its vault is not an ap.archetype-assignment.v1 record');
}
