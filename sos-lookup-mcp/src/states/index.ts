// One question, any state: what does this state's business register say about this name or this number?
import { formedIn, getEntity, matchKey, nonprofitByEin, nonprofitsNamed, readSync, searchEntities, type Stored } from "../store";
import { charitiesOf, type CharityRow } from "./charities";
import { liveCharities } from "./charity-search";
import { elsewhere } from "./elsewhere";
import { idaho, kentucky, newJersey, virginia } from "./live";
import { bare, Failed, outcomeOf, type Outcome, type ReadContext } from "./read";
import { registers, type Found, type RegisterInfo, type RegisterRow, type Wanted } from "./registers";
import { readSocrata } from "./socrata";

const live: Record<string, (ctx: ReadContext, authority: string, w: Wanted) => Promise<Found>> = {
  ID: idaho, KY: kentucky, NJ: newJersey, VA: virginia,
  ...Object.fromEntries(["CO", "CT", "NY", "OR", "PA", "TX"].map((s) => [s, (ctx: ReadContext, authority: string, w: Wanted) => readSocrata(ctx, s, authority, w)])),
};

const people = (v: string | null | undefined): RegisterRow["people"] => { try { const p = JSON.parse(v ?? "[]"); return Array.isArray(p) ? p : []; } catch { return []; } };
export const storedRow = (info: RegisterInfo, e: Stored): RegisterRow => ({ authority: info.authority, number: e.entity_id, name: e.name, type: e.type ?? "", status: e.status ?? "", city: e.city ?? "", state: e.region ?? "", formed: e.formed ?? "",
  agent: e.agent ?? "", people: people(e.people), url: info.page, ...(e.ein && { ein: e.ein }), ...(e.home && { formedIn: e.home }) });

async function copied(ctx: ReadContext, info: RegisterInfo, w: Wanted): Promise<Found> {
  const sync = ctx.db && await readSync(ctx.db, info.state);
  if (!ctx.db || sync?.phase !== "incremental") throw new Failed("source_unavailable");
  const one = w.number ? await getEntity(ctx.db, info.state, w.number) : undefined;
  const rows = w.number ? (one ? [one] : []) : await searchEntities(ctx.db, info.state, bare(w.name!), 50);
  return { label: info.name + " " + info.office, url: info.page, ...(sync.high_water && { date: sync.high_water.slice(0, 10) }), rows: rows.map((r) => storedRow(info, r)) };
}

export interface RegisterAnswer {
  label: string; url: string; date?: string; outcome: Outcome; rows: RegisterRow[];
  register: Omit<RegisterInfo, "page"> & { searchPage: string };
  /** The state charity registry's entries, where this server holds one. Their status is standing to ask for donations. */
  charities: CharityRow[];
  /** Tax-exempt organizations the IRS lists with this name in this state, or under an EIN the state gave. */
  taxExempt: { ein: string; name: string; city: string; state: string; subsection: string; ruling: string; asOf: string }[];
  /**
   * Organizations of this name formed in this state and registered in another, as the other state's register has them.
   * The number and status are the other state's. They do not say how the organization stands in this one.
   */
  registeredElsewhere: RegisterRow[];
  /** Lists that could not be read this time. An empty list named here is not an answer. */
  unread?: string[];
}
type Beside = Pick<RegisterAnswer, "charities" | "taxExempt" | "registeredElsewhere" | "unread">;
async function beside(ctx: ReadContext, state: string, w: Wanted, rows: RegisterRow[]): Promise<Beside> {
  const unread: string[] = [], failed = (list: string) => () => { unread.push(list); return []; };
  const given = rows.flatMap((r) => r.ein ?? []), db = ctx.db;
  // A registry that is slow or down leaves this list empty. It never holds up or changes the register's answer.
  const asked = liveCharities(ctx, state, { name: w.name ?? rows[0]?.name, eins: given }).catch(failed("charities"));
  if (!db) { const charities = await asked; return { charities, taxExempt: [], registeredElsewhere: [], ...(unread.length && { unread }) }; }
  // Some registries are both kept here and asked. The registry's own answer is newer, so the copy fills in only what it lacks.
  const current = await asked, kept = await charitiesOf(db, state, { ...w, eins: given }).catch(failed("charities"));
  const charities = [...current, ...kept.filter((k) => !current.some((c) => (c.number && c.number === k.number) || (c.ein && c.ein === k.ein)))];
  const name = w.name ?? rows[0]?.name;
  const registeredElsewhere = !name ? [] : (await formedIn(db, state, bare(name)).catch(failed("registeredElsewhere"))).filter((e) => matchKey(e.name) === matchKey(name)).slice(0, 10)
    .flatMap((e) => { const info = registers[e.state]; return info ? [storedRow(info, e)] : []; });
  const eins = [...new Set([...given, ...registeredElsewhere.flatMap((r) => r.ein ?? []), ...charities.flatMap((c) => c.ein || [])])].slice(0, 10);
  const exempt = async () => [...await nonprofitsNamed(db, state, [w.name, ...rows.slice(0, 5).map((r) => r.name)].filter((n): n is string => !!n)), ...(await Promise.all(eins.map((e) => nonprofitByEin(db, e)))).flatMap((n) => n ?? [])];
  const listed = await exempt().catch(failed("taxExempt"));
  return { ...(unread.length && { unread }), charities: charities.slice(0, 10), registeredElsewhere, taxExempt: [...new Map(listed.map((n) => [n.ein, n])).values()].slice(0, 10).map((n) => ({ ein: n.ein, name: n.name, city: n.city ?? "", state: n.state, subsection: n.subsection ?? "", ruling: n.ruling ?? "",
    asOf: new Date(n.file_modified).toISOString().slice(0, 10) })) };
}
/**
 * The register's entries. By name, only an entry with that legal name counts unless `near` asks for names that start the
 * same way. A by-hand state with nothing in either directory answers "access_required" and names the page to search.
 */
export async function readRegister(ctx: ReadContext, state: string, wanted: Wanted, near = false): Promise<RegisterAnswer> {
  const answer = await ask(ctx, state, wanted, near);
  // The lists beside the register add to its answer. One that cannot be read is named, and the register still answers.
  return { ...answer, ...(await beside(ctx, state, wanted, answer.rows)) };
}
async function ask(ctx: ReadContext, state: string, wanted: Wanted, near: boolean): Promise<Omit<RegisterAnswer, keyof Beside>> {
  const info = registers[state]!, { page, ...rest } = info, register = { ...rest, searchPage: page };
  try {
    const found = await (info.access === "copy" ? copied(ctx, info, wanted) : info.access === "live" ? live[state]!(ctx, info.authority, wanted) : elsewhere(ctx, info, wanted));
    const rows = found.rows.filter((r) => r.name && r.number && (wanted.number ? r.number.replace(/^0+/, "").toUpperCase() === wanted.number.replace(/^0+/, "").toUpperCase() : near || bare(r.name) === bare(wanted.name!))).slice(0, near ? 25 : 10);
    return { label: found.label, url: found.url, ...(found.date && { date: found.date }), outcome: rows.length ? "ok" : info.access === "by hand" ? "access_required" : "not_found_in_source", rows, register };
  } catch (e) {
    return { label: info.name + " " + info.office, url: page, outcome: outcomeOf(e), rows: [], register };
  }
}
