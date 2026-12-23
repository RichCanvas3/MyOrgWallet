// The directory's own storage code (sos-lookup-mcp/src/profiles.ts) under the calls these tests were first written with in Salt Exchange,
// so one set of tests holds in both places.
import { acceptResearch as accepted } from "../../../sos-lookup-mcp/src/profile/accept-research";
import { profileFields } from "../../../sos-lookup-mcp/src/profile/fields";
import * as profiles from "../../../sos-lookup-mcp/src/profiles";
import { nameKey } from "../../../sos-lookup-mcp/src/store";
import { people } from "../../../sos-lookup-mcp/src/people";
export { profileFields as leadFields };
export const acceptResearch = (seed: Parameters<typeof accepted>[0], result: unknown) => ({ kind: "leadResearch", lead: seed.id, dossier: accepted(seed, result) });
export interface Principal { actor: string; grant: string; home?: { role: string; label: string } }
export type Env = { DB: never };
const by = (p: Principal) => ({ id: p.actor, label: p.home?.label ?? "Steward" });
const db = (v: unknown) => v as never;
export const keepDiscussion = (d: unknown, who: Principal, id: unknown, request: unknown, entries: unknown, person?: unknown) => profiles.keepDiscussion(db(d), by(who), id, request, entries, person);
export const readDiscussion = async (d: unknown, who: Principal, id: unknown, person?: unknown) => (await profiles.readDiscussion(db(d), by(who), id, person)).turns;
export const readIds = async (d: unknown, ids: string[]) => new Map(await Promise.all(ids.map(async (id) => [id, (await profiles.readProfile(db(d), id))!.otherIds] as const)));
const steward = { id: "0x1", label: "Steward" };
export const readFinances = async (d: unknown, id: string) => (await profiles.readDiscussion(db(d), steward, id)).finances ?? null;
let sent = 0;
export const keepFinances = (d: unknown, id: string, finance: unknown) => profiles.keepDiscussion(db(d), steward, id, "finances-" + ++sent, [{ who: "agent", words: "", finance }]);
export const readImage = (d: unknown, id: unknown, about: unknown) => profiles.readImage(db(d), id, about);
export const keepImage = (d: unknown, who: Principal, id: unknown, about: unknown, image: unknown) => profiles.keepImage(db(d), by(who), id, about, image);
export async function newProfile(d: any, fields: Record<string, unknown>, id = "d-" + (++sent).toString(16).padStart(24, "0")) {
  const f = profileFields(fields), at = new Date().toISOString();
  await d.prepare("INSERT INTO directory_profiles (id, listing, name, name_key, state, record, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '0x1')").bind(id, id, f.name, nameKey(f.name), f.state ?? "", JSON.stringify(f), at, at).run();
  return id;
}
export async function execute(env: Env, name: string, args: Record<string, any>, who: Principal, _id?: string, _a?: unknown, _b?: unknown, artifact?: unknown): Promise<unknown> {
  const d = db(env.DB);
  switch (name) {
    case "saltexchange.candidates.record": return args.candidate ? { savedLead: (await profiles.recordProfile(d, args, by(who))).saved } : { id: await newProfile(d, Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined))) };
    case "saltexchange.candidates.mark": return profiles.markProfile(d, args, by(who));
    case "saltexchange.candidates.research": return artifact ? profiles.keepResearch(d, args, artifact, by(who)) : { seed: await profiles.profileResearchSeed(d, args) };
    case "saltexchange.candidates.page":
      if (args.people) return { rows: (await people(d, { name: args.q })).people.flatMap((p) => p.organizations.map((o) => ({ key: o.key, board: o.board, contact: { name: p.name, email: p.email ?? "", phone: p.phone ?? "", role: o.role, linkedin: p.linkedin }, lead: { id: o.id, name: o.name } }))) };
      return { rows: args.only ? [await profiles.readProfile(d, args.only)].filter(Boolean) : (await profiles.profilesPage(d, { name: args.q })).profiles };
  }
  throw Error("not in the directory: " + name);
}
