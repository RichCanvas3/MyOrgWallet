// THE SERVICE WIRE: how this endpoint acts AS the workspace agent without custodying it.
//
// The workspace agent's custodian signs it at the Home's `service-agent-wire` ceremony:
//   delegator      = the workspace agent (env.WORKSPACE_AGENT)
//   delegate       = this endpoint's delegate key (env.DELEGATE_ADDRESS)
//   allowedMethods = the pinned skills below, never the any-skill sentinel
//   timestamp-bounded, revocable on chain
// The endpoint stores it and presents it to its MCP and the agent's vault; they re-verify it. Ported from Gather27.
import { A2A_ANY_SKILL, skillSelector } from '@agenticprimitives/a2a';
import {
  decodeAllowedMethodsTerms,
  decodeAllowedTargetsTerms,
  decodeTimestampTerms,
} from '@agenticprimitives/delegation';

export interface ServiceWire {
  readonly delegator: string;
  readonly delegate: string;
  readonly authority: string;
  readonly caveats: ReadonlyArray<{ enforcer: string; terms: string; args?: string }>;
  readonly salt: string;
  readonly signature: string;
}

/** The skills the custodian is asked to authorize, shown at the ceremony. One skill: serving this workspace. */
export const REQUESTED_SKILLS: readonly string[] = ['workspace.serve'];

export interface WireEnforcers {
  readonly timestamp?: string;
  readonly allowedMethods?: string;
  readonly allowedTargets?: string;
}

/** Check a wire before storing it, so a bad one names its problem while the custodian is still at the ceremony. */
export function checkServiceWireShape(
  wire: ServiceWire,
  expect: { identity: string; delegate: string; skills: readonly string[]; target?: string },
  nowSec: number,
  enforcers: WireEnforcers,
): string | null {
  if ((wire?.delegator ?? '').toLowerCase() !== expect.identity.toLowerCase()) {
    return `wire delegator is ${wire?.delegator}, not the workspace agent ${expect.identity}`;
  }
  if ((wire?.delegate ?? '').toLowerCase() !== expect.delegate.toLowerCase()) {
    return `wire delegate is ${wire?.delegate}, but this endpoint signs with ${expect.delegate}`;
  }
  if (!enforcers.timestamp || !enforcers.allowedMethods || !enforcers.allowedTargets)
    return 'this endpoint has no enforcer addresses configured, so it cannot read a wire';
  const by = (a: string) =>
    (wire.caveats ?? []).find((c) => (c.enforcer ?? '').toLowerCase() === a.toLowerCase());

  if (!Array.isArray(wire.caveats) || wire.caveats.length !== 3)
    return 'the service wire needs exactly the three Home caveats';
  try {
    const targets = decodeAllowedTargetsTerms(by(enforcers.allowedTargets)?.terms as `0x${string}`);
    if (
      targets.length !== 1 ||
      targets[0].toLowerCase() !== (expect.target ?? expect.identity).toLowerCase()
    )
      return 'the service wire targets another workspace';
  } catch {
    return 'wire target terms undecodable';
  }
  const ts = by(enforcers.timestamp);
  if (!ts?.terms) return 'wire must be timestamp-bounded';
  try {
    const w = decodeTimestampTerms(ts.terms as `0x${string}`);
    if (BigInt(nowSec) < w.validAfter || BigInt(nowSec) >= w.validUntil)
      return 'wire is outside its timestamp window';
  } catch {
    return 'wire timestamp terms undecodable';
  }

  const am = by(enforcers.allowedMethods);
  if (!am?.terms) return 'wire must carry an allowedMethods caveat';
  try {
    const selectors = decodeAllowedMethodsTerms(am.terms as `0x${string}`).map((s) => s.toLowerCase());
    if (selectors.includes(A2A_ANY_SKILL.toLowerCase()))
      return 'wire must never carry the any-skill sentinel';
    const missing = expect.skills.filter((s) => !selectors.includes(skillSelector(s).toLowerCase()));
    if (selectors.length !== expect.skills.length) return 'wire methods exceed the requested scope';
    if (missing.length) return `wire allowedMethods does not name: ${missing.join(', ')}`;
  } catch {
    return 'wire allowedMethods terms undecodable';
  }
  return null;
}
