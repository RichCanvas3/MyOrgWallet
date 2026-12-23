// CLAIMS: an organization in the directory is a record people gathered. Its own agent is an account its stewards hold at Home. A claim
// asks for the two to be linked (orgn:ListingClaim): open, matched when the account proved it controls the website on the record,
// then accepted or refused by a directory steward. Nothing here changes the record or gives the account any right over it.
// The workspace has checked with Home that the person stewards the account, and read the DNS record itself.
import { domainOf } from "./domains";
import { nameKey } from "./store";
import type { Claim, ClaimFind, Claimable } from "./profile/claims";
import type { Steward } from "./profile/directory";
import { requireThat } from "./profile/fields";

const ACCOUNT = /^0x[0-9a-f]{40}$/, ID = /^[A-Za-z0-9/_-]{1,80}$/;
type Row = { id: string; name: string; city: string | null; state: string; mission: string | null; website: string | null; taken: number };
const COLUMNS = "p.id, p.name, json_extract(p.record, '$.city') AS city, p.state, json_extract(p.record, '$.mission') AS mission, json_extract(p.record, '$.website') AS website, EXISTS (SELECT 1 FROM directory_claims c WHERE c.profile = p.id AND c.state = 'accepted') AS taken FROM directory_profiles p";
const shown = (r: Row): Claimable => ({ id: r.id, name: r.name, city: r.city || null, state: r.state || null, mission: r.mission || null, website: r.website || null, domain: r.website ? domainOf(r.website) : null, claimed: !!r.taken });

/** Organizations somebody may be looking for as their own: by directory ID, by website, or by name. Public details only. */
export async function claimable(db: D1Database, q: ClaimFind): Promise<{ organizations: Claimable[] }> {
  const id = q.id ?? "", name = nameKey(q.name ?? ""), domain = q.domain ? domainOf(q.domain) : null;
  requireThat([q.id, q.name, q.domain, q.state].every((v) => v === undefined || (typeof v === "string" && v.length <= 200)), "Check the search.");
  if (id) {
    requireThat(ID.test(id), "Choose an organization in the directory.");
    return { organizations: (await db.prepare(`SELECT ${COLUMNS} WHERE p.id = ?`).bind(id).all<Row>()).results.map(shown) };
  }
  if (domain) {
    // "grace.org" is also inside "savinggrace.org", so the domain of each is compared whole.
    const { results } = await db.prepare(`SELECT ${COLUMNS} WHERE p.standing = 'Listed' AND instr(lower(json_extract(p.record, '$.website')), ?) > 0 ORDER BY p.name_key LIMIT 60`).bind(domain).all<Row>();
    const own = results.map(shown).filter((o) => o.domain === domain);
    if (own.length || !name) return { organizations: own.slice(0, 10) };
  }
  if (name.length < 3) return { organizations: [] };
  const state = /^[A-Z]{2}$/.test(q.state ?? "") ? q.state! : "";
  const { results } = await db.prepare(`SELECT ${COLUMNS} WHERE p.standing = 'Listed' AND instr(p.name_key, ?1) > 0 AND (?2 = '' OR p.state = ?2) ORDER BY p.name_key = ?1 DESC, p.name_key LIMIT 10`).bind(name, state).all<Row>();
  return { organizations: results.map(shown) };
}

type ClaimRow = { profile: string; name: string; city: string | null; st: string; website: string | null; account: string; account_name: string; person: string; state: Claim["state"]; domain: string | null; asked_at: string; updated_at: string };
const SELECT = "SELECT c.*, p.name, json_extract(p.record, '$.city') AS city, p.state AS st, json_extract(p.record, '$.website') AS website FROM directory_claims c JOIN directory_profiles p ON p.id = c.profile";
const claimOf = (r: ClaimRow): Claim => ({ organization: r.profile, name: r.name, place: [r.city, r.st].filter(Boolean).join(", "), website: r.website || null, account: r.account, accountName: r.account_name, person: r.person, state: r.state, domain: r.domain, askedAt: r.asked_at, updatedAt: r.updated_at });
const held = async (db: D1Database, profile: string, account: string) => { const r = await db.prepare(SELECT + " WHERE c.profile = ? AND c.account = ?").bind(profile, account).first<ClaimRow>(); return r && claimOf(r); };

/** `proved`: the domain the workspace just found this account's DNS record at, or nothing. */
export async function claim(db: D1Database, args: { organization: string; account: string; accountName: string; proved?: string }, by: Steward): Promise<{ claim: Claim }> {
  requireThat(ID.test(args.organization) && ACCOUNT.test(args.account), "Choose an organization in the directory.");
  const [found] = (await claimable(db, { id: args.organization })).organizations, was = await held(db, args.organization, args.account);
  requireThat(found, "This organization is no longer in the directory.", 404);
  if (was?.state === "accepted") return { claim: was };
  requireThat(!found.claimed, "This organization is already linked to its own agent.", 409);
  const domain = args.proved && args.proved === found.domain ? args.proved : null;
  // Asking again after a refusal changes nothing without the proof that was missing.
  if (was && (was.state === "matched" || !domain)) return { claim: was };
  const waiting = await db.prepare("SELECT count(*) AS n FROM directory_claims WHERE account = ? AND state IN ('open', 'matched')").bind(args.account).first<{ n: number }>();
  requireThat(was || (waiting?.n ?? 0) < 5, "This organization agent already has five claims waiting.", 409);
  const at = new Date().toISOString();
  await db.prepare(`INSERT INTO directory_claims (profile, account, account_name, person, state, domain, asked_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
    ON CONFLICT (profile, account) DO UPDATE SET state = excluded.state, domain = excluded.domain, person = excluded.person, account_name = excluded.account_name, updated_at = excluded.updated_at, decided_by = NULL WHERE directory_claims.state IN ('open', 'refused')`)
    .bind(args.organization, args.account, args.accountName.slice(0, 120), by.id, domain ? "matched" : "open", domain, at).run();
  return { claim: (await held(db, args.organization, args.account))! };
}
/** Every claim for directory stewards, those waiting first; or one account's own. */
export async function claims(db: D1Database, account?: string): Promise<{ claims: Claim[] }> {
  requireThat(account === undefined || ACCOUNT.test(account), "Choose an organization.");
  const { results } = await db.prepare(`${SELECT} ${account ? "WHERE c.account = ?" : ""} ORDER BY c.state IN ('open', 'matched') DESC, c.state = 'matched' DESC, c.updated_at DESC LIMIT 200`).bind(...(account ? [account] : [])).all<ClaimRow>();
  return { claims: results.map(claimOf) };
}
export async function decideClaim(db: D1Database, args: { organization: string; account: string; accept: boolean }, by: Steward): Promise<{ claim: Claim }> {
  requireThat(ID.test(args.organization) && ACCOUNT.test(args.account) && typeof args.accept === "boolean", "Choose a claim.");
  const was = await held(db, args.organization, args.account);
  requireThat(was, "This claim is no longer there.", 404);
  const [found] = (await claimable(db, { id: args.organization })).organizations;
  requireThat(!args.accept || was.state === "accepted" || !found?.claimed, "This organization is already linked to another agent. Remove that link first.", 409);
  await db.prepare("UPDATE directory_claims SET state = ?, decided_by = ?, updated_at = ? WHERE profile = ? AND account = ?").bind(args.accept ? "accepted" : "refused", by.id, new Date().toISOString(), args.organization, args.account).run();
  return { claim: (await held(db, args.organization, args.account))! };
}
