// Every nonprofit on a state's register, in one table and sorted the same way for every state: the kind (religious, public
// benefit or mutual benefit), the cause and the faith. Each comes from the state where it says, then from the IRS listing
// with the same EIN or name, then from the name itself, and each row says which.
//
// The files hold streets and the names of officers. Neither is stored.
import type { Directory } from "../shards";
import { causeOf, natureOf, traditionOf, type Nature } from "../classify";
import { irsNature } from "../irs";
import { matchKey, readSync, saveSync } from "../store";
import { csv, text } from "./files";
import { day, get, inOrder } from "./read";
import { registers, stateCode } from "./registers";

export interface StateNonprofit {
  number: string; name: string; ein?: string | null; type?: string | null; status?: string | null; city?: string | null; region?: string | null;
  formed?: string | null; home?: string | null; also?: boolean;
  /** Where the state itself says. `charitable`: it says 501(c)(3), which a church can be too. */
  nature?: Nature | null; cause?: string | null; charitable?: boolean;
}
type Row = Record<string, string>;
export interface StateList {
  state: string; label: string; page: string; least: number;
  /** YYYY-MM-DD, for a file the state has stopped updating. It is loaded once, by hand. */
  asOf?: string;
  rows: (from: { db: Directory; fetcher: typeof fetch }) => AsyncIterable<StateNonprofit | null>;
}
const t = (v?: string | null) => v?.replace(/\s+/g, " ").trim() || null;
const numbered = (v?: string) => { const n = v?.trim() ?? ""; return /^[A-Za-z0-9-]{1,20}$/.test(n) ? n : null; };

// ── From each state's own file ─────────────────────────────────────────────────────────────────────────────────────
export function newYork(r: Row): StateNonprofit | null {
  const number = numbered(r.dos_id), name = t(r.current_entity_name), type = t(r.entity_type) ?? "", home = stateCode(r.jurisdiction);
  if (!number || !name) return null;
  const says: Pick<StateNonprofit, "nature" | "cause"> = /RELIGIOUS/.test(type) ? { nature: "religious", cause: "X" } : /BENEVOLENT/.test(type) ? { nature: "mutual-benefit", cause: "Y" }
    : /CEMETERY/.test(type) ? { nature: "mutual-benefit", cause: "Y" } : /CHAMBER OF COMMERCE/.test(type) ? { nature: "mutual-benefit", cause: "S" } : /FIRE/.test(type) ? { nature: "public-benefit", cause: "M" }
    : /HOUSING/.test(type) ? { nature: "public-benefit", cause: "L" } : /LOCAL DEVELOPMENT|LAND BANK/.test(type) ? { nature: "public-benefit", cause: "S" } : /MENTAL HEALTH/.test(type) ? { nature: "public-benefit", cause: "F" } : {};
  return { number, name: inOrder(name), type, status: "Active", city: t(r.location_city), region: t(r.location_state), formed: day(r.initial_dos_filing_date) || null, home: home === "NY" ? null : home, also: !!t(r.jurisdiction) && r.jurisdiction !== "New York", ...says };
}
export function oregon(r: Row): StateNonprofit | null {
  const number = numbered(r.registry_number), name = t(r.business_name), says = t(r.nonprofit_type) ?? "", type = t(r.entity_type);
  if (!number || !name) return null;
  return { number, name: inOrder(name), type: [type, says].filter(Boolean).join(" · "), status: "Active", city: t(r.city), region: t(r.state), formed: day(r.registry_date) || null, also: /^FOREIGN/.test(type ?? ""),
    nature: /RELIGIOUS/.test(says) ? "religious" : /PUBLIC/.test(says) ? "public-benefit" : /MUTUAL/.test(says) ? "mutual-benefit" : null };
}
export function connecticut(r: Row): StateNonprofit | null {
  const number = numbered(r.accountnumber), name = t(r.name), type = t(r.business_type) ?? "", home = stateCode(t(r.state_or_territory_formation) ?? r.formation_place);
  // A reserved name is not an organization.
  if (!number || !name || /Reserv/.test(r.status ?? "")) return null;
  return { number, name: inOrder(name), type, status: t(r.status), city: t(r.billingcity), region: t(r.billingstate), formed: day(r.date_registration) || null, home: home === "CT" ? null : home, also: r.citizenship === "Foreign",
    ...(type === "Religious" ? { nature: "religious" as const, cause: "X" } : type === "Cemetery" ? { nature: "mutual-benefit" as const, cause: "Y" } : {}) };
}
/** One row for each person listed, all with the same name and town. The file gives no status. */
export function pennsylvania(r: Row): StateNonprofit | null {
  const number = numbered(r.filing_number), name = t(r.business_name_source_);
  return number && name ? { number, name: inOrder(name), type: t(r.typeofbusinessregistration), status: null, city: t(r.city), region: t(r.state), formed: day(r.creationdate) || null } : null;
}
const texasStatus: Record<string, string> = { A: "Active", R: "Active", B: "Consolidated", C: "Converted", D: "Dissolved", E: "Expired", F: "Forfeited", J: "Revoked", K: "Forfeited", L: "Forfeited", M: "Merged", N: "Forfeited", P: "Forfeited", T: "Dissolved", W: "Withdrawn" };
// The Comptroller's franchise tax exemption codes, from its record layout.
const texasMembers = new Set("05 06 12 13 15 16 21 22 23 24 25 26 30 31 32 34 35 39 40 41 50 51 52 56 68 69 70 71 72 73".split(" ")), texasCharitable = new Set("03 07 08 11 14 19 27 36 37 53 54 57 66".split(" "));
const texasCause: Record<string, string> = { "04": "X", "74": "X", "05": "Y", "06": "K", "07": "B", "11": "C", "16": "Y", "24": "L", "27": "L", "53": "B", "54": "M", "57": "N" };
/** A Texas taxpayer number that begins with 1 is an EIN between that digit and a check digit. */
export const texasEin = (v?: string) => /^1(\d{9})\d$/.exec(v?.trim() ?? "")?.[1] ?? null;
export function texas(r: Row): StateNonprofit | null {
  const tax = t(r.taxpayer_number), number = numbered(r.secretary_of_state_sos_or_coa_file_number) ?? (tax && "TAX:" + tax), name = t(r.taxpayer_name), code = t(r.current_exempt_reason_code) ?? "", said = t(r.sos_status_code);
  if (!number || !name) return null;
  const status = said ? texasStatus[said] ?? "Inactive" : null;
  return { number, name: inOrder(name), ein: texasEin(tax ?? ""), type: t(r.taxpayer_organizational_type) === "CM" ? "Foreign nonprofit corporation" : "Texas nonprofit corporation",
    // On file, but its right to do business in Texas is forfeited until its tax reports are filed.
    status: status === "Active" && t(r.right_to_transact_business_code) === "N" ? "Not in good standing" : status,
    city: t(r.taxpayer_city), region: t(r.taxpayer_state), formed: day(r.sos_charter_date) || null,
    nature: code === "04" || code === "74" ? "religious" : texasMembers.has(code) ? "mutual-benefit" : null, charitable: texasCharitable.has(code), cause: texasCause[code] ?? null };
}
/** Exempt organizations the Comptroller lists, many of them churches that never incorporated. Last published in 2022. */
export function texasExempt(r: Row): StateNonprofit | null {
  const tax = t(r.tp_id), name = t(r.name);
  return tax && name ? { number: "TAX:" + tax, name: inOrder(name), ein: texasEin(tax), type: "Exempt organization on the tax office's 2022 list", status: null, city: t(r.city), region: t(r.state) } : null;
}
const virginiaStanding: [RegExp, string][] = [[/^Active and/, "Active"], [/Not in Good/i, "Not in good standing"], [/^Merged/, "Merged"], [/^Withdrawn/, "Withdrawn"], [/^Converted|^Domesticated/, "Converted"], [/Voluntarily/, "Voluntarily Dissolved"], [/Revoked/, "Revoked"], [/Terminated/, "Administratively Dissolved"], [/Rejected/, "Rejected"]];
export function virginia(r: Row): StateNonprofit | null {
  const number = numbered(r.EntityID), name = t(r.Name), home = stateCode(r.IncorpState), reason = t(r.StatusReason) ?? "";
  // A filing the state turned down never became an organization.
  if (!number || !name || /^Rejected|^Void/.test(reason)) return null;
  return { number, name: inOrder(name), type: "Nonstock corporation", status: virginiaStanding.find(([words]) => words.test(reason))?.[1] ?? "Inactive", city: t(r.City), region: stateCode(r.State), formed: day(r.IncorpDate) || null, home: home === "VA" ? null : home };
}

/** Rows that share a number arrive together. The last one is kept. */
async function* once(rows: AsyncIterable<StateNonprofit | null>) {
  let held: StateNonprofit | undefined;
  for await (const r of rows) { if (!r) continue; if (held && held.number !== r.number) yield held; held = r; }
  if (held) yield held;
}
async function* portal(fetcher: typeof fetch, url: string, select: string, where: string, order: string, read: (r: Row) => StateNonprofit | null) {
  const res = await get({ fetch: fetcher }, url + "?" + new URLSearchParams({ $select: select, $where: where, $order: order, $limit: "3000000" }), 400_000_000, {}, 300_000);
  for await (const r of csv(text(res.body!))) yield read(r);
}
const ended: Record<string, string> = { "CERTIFICATE OF DISSOLUTION": "Dissolved", "CERTIFICATE OF DISSOLUTION-CANCELLATION": "Dissolved", "DISSOLUTION BY PROCLAMATION": "Administratively Dissolved", "JUDICIAL DISSOLUTION": "Judicially Dissolved", "DISSOLVED BY BOARD OF REGENTS": "Dissolved", "CERTIFICATE OF TERMINATION": "Dissolved", "SURRENDER OF AUTHORITY": "Withdrawn", "ANNULMENT OF AUTHORITY": "Revoked", "CERTIFICATE OF MERGER": "Merged", "CERTIFICATE OF CONSOLIDATION": "Merged" };
/** One organization's filings in New York, oldest first, as a closed nonprofit. */
export function newYorkClosed(filings: Row[]): StateNonprofit | null {
  const last = filings.at(-1)!, n = newYork({ dos_id: last.corpid_num!, current_entity_name: [...filings].reverse().find((f) => f.corp_name?.trim())?.corp_name ?? "", entity_type: last.entitytype!, jurisdiction: "", initial_dos_filing_date: filings[0]!.date_filed!, location_city: "", location_state: "" });
  return n && { ...n, home: last.juris && last.juris !== "NY" ? stateCode(last.juris) : null, also: false, status: ended[[...filings].reverse().find((f) => ended[f.documenttype ?? ""])?.documenttype ?? ""] ?? "Inactive" };
}
const newYorkTypes = (column: string) => ["NOT-FOR-PROFIT", "RELIGIOUS", "BENEVOLENT", "PHFL & NPCL"].map((w) => `${column} like '%${w}%'`).join(" or ");
async function* newYorkRows(fetcher: typeof fetch) {
  const active = new Set<string>();
  for await (const r of portal(fetcher, "https://data.ny.gov/resource/n9v6-gdp6.csv", "dos_id,current_entity_name,entity_type,jurisdiction,initial_dos_filing_date,location_city,location_state", newYorkTypes("entity_type"), "dos_id", (r) => { if (r.dos_id) active.add(r.dos_id.trim()); return newYork(r); })) yield r;
  // That file holds active registrations only. The state's list of every filing has the ones that ended.
  const res = await get({ fetch: fetcher }, "https://data.ny.gov/resource/63wc-4exh.csv?" + new URLSearchParams({ $select: "corpid_num,corp_name,entitytype,documenttype,date_filed,juris", $where: newYorkTypes("entitytype"), $order: "corpid_num,date_filed", $limit: "3000000" }), 400_000_000, {}, 300_000);
  let filings: Row[] = [];
  for await (const r of csv(text(res.body!))) {
    if (!r.corpid_num || active.has(r.corpid_num.trim())) continue;
    if (filings.length && filings[0]!.corpid_num !== r.corpid_num) { yield newYorkClosed(filings); filings = []; }
    filings.push(r);
  }
  if (filings.length) yield newYorkClosed(filings);
}
async function* texasRows(fetcher: typeof fetch) {
  const seen = new Set<string>();
  for await (const r of portal(fetcher, "https://data.texas.gov/resource/9cir-efmm.csv", "taxpayer_number,taxpayer_name,taxpayer_city,taxpayer_state,taxpayer_organizational_type,secretary_of_state_sos_or_coa_file_number,sos_charter_date,sos_status_code,right_to_transact_business_code,current_exempt_reason_code",
    "taxpayer_organizational_type in ('CN','CM','CN ','CM ')", "secretary_of_state_sos_or_coa_file_number,taxpayer_number", (r) => { if (r.taxpayer_number) seen.add(r.taxpayer_number.trim()); return texas(r); })) yield r;
  for await (const r of portal(fetcher, "https://data.texas.gov/resource/8gur-z4cy.csv", "tp_id,name,city,state", "tp_id is not null", "tp_id", texasExempt)) if (r && !seen.has(r.number.slice(4))) yield r;
}
async function* virginiaRows(fetcher: typeof fetch) {
  // StockInd N: a nonstock corporation, which is how Virginia forms a nonprofit. The file pads every value.
  const ask = { resource_id: "9d79f14f-86cd-4ce2-b2da-2df005958e0d", filters: JSON.stringify({ StockInd: "N         " }), fields: "EntityID,Name,StatusReason,IncorpDate,IncorpState,City,State", sort: "_id", limit: "10000" };
  for (let offset = 0; ; offset += 10_000) {
    const body = (await (await get({ fetch: fetcher }, "https://data.virginia.gov/api/3/action/datastore_search?" + new URLSearchParams({ ...ask, offset: String(offset) }), 20_000_000, {}, 120_000)).json()) as { result?: { records?: Row[] } };
    const records = body.result?.records ?? [];
    for (const r of records) yield virginia(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v ?? "").trim()])));
    if (records.length < 10_000) return;
  }
}

// ── From a register held whole in `entities` ────────────────────────────────────────────────────────────────────────
const held: Record<string, string[]> = {
  AK: ["Nonprofit Corporation", "Religious Corporation"],
  CO: ["DNC", "FNC", "UNA", "CS"],
  FL: ["Nonprofit corporation", "Foreign nonprofit corporation", "Nonprofit registration"],
  IA: ["REVISED DOMESTIC NON-PROFIT", "REVISED FOREIGN NON-PROFIT", "REVISED UNIFORM UNINCORPORATED NON-PROFIT ASSOCIATION", "CO-OP NON-PROFIT"],
};
/** States whose every nonprofit is also a row in `entities`. */
export const heldWhole = Object.keys(held);
type Entity = { entity_id: string; name: string; name_key: string; type: string; status: string | null; city: string | null; region: string | null; formed: string | null; home: string | null; ein: string | null };
async function* fromRegister(db: Directory, state: string) {
  for (const type of held[state]!) {
    const { results: statuses } = await db.prepare("SELECT b FROM facets WHERE kind = 'business' AND state = ? AND a = ?").bind(state, type).all<{ b: string }>();
    for (const { b: status } of statuses) for (let key = "", id = ""; ;) {
      const { results } = await db.business(state).prepare(`SELECT entity_id, name, name_key, type, status, city, region, formed, home, ein FROM entities INDEXED BY entities_facets
        WHERE state = ? AND type = ? AND status ${status ? "= ?" : "IS NULL"} AND (name_key, entity_id) > (?, ?) ORDER BY name_key, entity_id LIMIT 5000`).bind(state, type, ...(status ? [status] : []), key, id).all<Entity>();
      for (const e of results) yield { number: e.entity_id, name: e.name, ein: e.ein, type, status: e.status, city: e.city, region: e.region, formed: e.formed, home: e.home, also: true,
        ...(/^(CS|Religious Corporation)$/.test(type) && { nature: "religious" as const, cause: "X" }) } satisfies StateNonprofit;
      if (results.length < 5000) break;
      ({ name_key: key, entity_id: id } = results.at(-1)!);
    }
  }
}
const register = (state: string, least: number): StateList => ({ state, label: registers[state]!.name + " " + registers[state]!.office, page: registers[state]!.page, least, rows: ({ db }) => fromRegister(db, state) });

export const stateLists: StateList[] = [
  register("AK", 7_000), register("CO", 130_000), register("IA", 30_000), register("FL", 450_000),
  { state: "CT", label: "Connecticut Secretary of the State", page: "https://data.ct.gov/d/n7gp-d28j", least: 60_000, rows: ({ fetcher }) => portal(fetcher, "https://data.ct.gov/resource/n7gp-d28j.csv",
    "accountnumber,name,business_type,citizenship,status,date_registration,state_or_territory_formation,formation_place,billingcity,billingstate", "business_type in ('Non-Stock','Religious','Special Chartered','Cemetery','Non-Stock Specially Chartered')", "accountnumber", connecticut) },
  { state: "NY", label: "New York Department of State", page: "https://data.ny.gov/d/n9v6-gdp6", least: 250_000, rows: ({ fetcher }) => newYorkRows(fetcher) },
  // "MAILING ADDRESS" sorts before "PRINCIPAL PLACE OF BUSINESS", so the principal place is the row kept.
  { state: "OR", label: "Oregon Secretary of State", page: "https://data.oregon.gov/d/8kyv-b2kw", least: 30_000, rows: ({ fetcher }) => portal(fetcher, "https://data.oregon.gov/resource/8kyv-b2kw.csv",
    "registry_number,business_name,entity_type,nonprofit_type,registry_date,city,state,associated_name_type", "associated_name_type in ('PRINCIPAL PLACE OF BUSINESS','MAILING ADDRESS')", "registry_number,associated_name_type", oregon) },
  { state: "PA", label: "Pennsylvania Department of State", page: "https://data.pa.gov/d/xvd7-5r2c", least: 150_000, rows: ({ fetcher }) => portal(fetcher, "https://data.pa.gov/resource/xvd7-5r2c.csv",
    "filing_number,business_name_source_,typeofbusinessregistration,creationdate,city,state", "typeofbusinessregistration in ('Domestic Nonprofit Corporation','Foreign Nonprofit Corporation')", "filing_number", pennsylvania) },
  { state: "TX", label: "Texas Comptroller of Public Accounts", page: "https://data.texas.gov/d/9cir-efmm", least: 250_000, rows: ({ fetcher }) => texasRows(fetcher) },
  { state: "VA", label: "Virginia State Corporation Commission", page: "https://data.virginia.gov/dataset/virginia-business-entity-data", least: 90_000, asOf: "2024-11-14", rows: ({ fetcher }) => virginiaRows(fetcher) },
];
export const stateListOf = (state: string) => stateLists.find((l) => l.state === state);

// ── What each one is ────────────────────────────────────────────────────────────────────────────────────────────────
type Asked = { name: string; ein?: string | null; city?: string | null; nature?: Nature | null; cause?: string | null; charitable?: boolean };
export type Sorted = { nature: Nature | null; natureFrom: string | null; cause: string | null; causeFrom: string | null; faith: string | null };
type Listed = { key: string; city: string | null; cause: string | null; subsection: string | null; said: number };
/** Sorts each by what the state says, then the IRS listing with its EIN, then one with its name in that state, then its name. */
export async function sortOut(db: D1Database, state: string, items: Asked[]): Promise<Sorted[]> {
  const keys = items.map((i) => matchKey(i.name)), fields = "n.city, n.cause, n.subsection, (n.ntee IS NOT NULL OR n.church = 1) AS said";
  const [byEin, byName] = (await db.batch<Listed>([
    db.prepare(`SELECT n.ein AS key, ${fields} FROM json_each(?) j CROSS JOIN nonprofits n ON n.ein = j.value`).bind(JSON.stringify([...new Set(items.flatMap((i) => i.ein || []))])),
    db.prepare(`SELECT n.match_key AS key, ${fields} FROM json_each(?) j CROSS JOIN nonprofits n INDEXED BY nonprofits_match ON n.state = ? AND n.match_key = j.value`).bind(JSON.stringify([...new Set(keys)]), state),
  ])).map((r) => { const m = new Map<string, Listed[]>(); for (const l of r.results) m.set(l.key, [...m.get(l.key) ?? [], l]); return m; });
  return items.map((i, n) => {
    const named = byName!.get(keys[n]!) ?? [], city = i.city?.toUpperCase(), listings = [...byEin!.get(i.ein ?? "") ?? [], ...named.filter((l) => l.city === city), ...named.filter((l) => l.city !== city)];
    const coded = listings.find((l) => l.said)?.cause, read = causeOf(i.name);
    const [cause, causeFrom] = i.cause ? [i.cause, "state"] : coded ? [coded, "irs"] : i.nature === "religious" ? ["X", "state"] : read ? [read, "name"] : [null, null];
    const irs = listings.map((l) => irsNature(l.subsection, l.cause)).find(Boolean), guess = natureOf(i.name);
    const [nature, natureFrom] = i.nature ? [i.nature, "state"] : i.charitable ? [cause === "X" ? "religious" as const : "public-benefit" as const, "state"] : irs ? [irs, "irs"] : cause === "X" && causeFrom !== "name" ? ["religious" as const, causeFrom] : guess ? [guess, "name"] : [null, null];
    return { nature, natureFrom, cause, causeFrom, faith: traditionOf(i.name) };
  });
}

const columns = "state, number, name, match_key, ein, type, status, nature, nature_from, cause, cause_from, faith, city, region, formed, home, also_business, as_of, loaded";
/** Many rows in one statement, as JSON. D1 allows a hundred parameters and a thousand statements; this uses one of each. */
export const insertMany = (db: D1Database, table: string, names: string, rows: unknown[][]) =>
  db.prepare(`INSERT OR REPLACE INTO ${table} (${names}) SELECT ${names.split(",").map((_, i) => `value ->> ${i}`).join(", ")} FROM json_each(?)`).bind(JSON.stringify(rows));
const WEEK = 6.5 * 86400_000;
export async function syncStateList(db: Directory, list: StateList, { fetcher = fetch as typeof fetch, now = () => new Date(), force = false, said = (_rows: number) => {} } = {}) {
  const key = "NONPROFITS:" + list.state, last = await readSync(db, key);
  if (!force && (list.asOf || list.state === "FL")) return { state: key, skipped: "loaded by hand" };
  if (!force && last?.last_run && !last.last_error && now().getTime() - Date.parse(last.last_run) < WEEK) return { state: key, skipped: "current" };
  const at = now().toISOString(), asOf = list.asOf ?? at.slice(0, 10);
  let batch: StateNonprofit[] = [], rows = 0;
  const flush = async () => {
    if (!batch.length) return;
    const sorted = await sortOut(db, list.state, batch);
    await insertMany(db, "state_nonprofits", columns, batch.map((n, i) => { const s = sorted[i]!; return [list.state, n.number, n.name, matchKey(n.name) || n.name, n.ein ?? null, n.type ?? null, n.status ?? null, s.nature, s.natureFrom, s.cause, s.causeFrom, s.faith, n.city ?? null, n.region ?? null, n.formed ?? null, n.home ?? null, n.also ? 1 : 0, asOf, at]; })).run();
    rows += batch.length; batch = []; said(rows);
  };
  for await (const n of once(list.rows({ db, fetcher }))) if (batch.push(n) >= 1000) await flush();
  await flush();
  // A short file is a failed download. What was held stays.
  if (rows < Math.max(list.least, (last?.rows_written ?? 0) * 0.8)) throw Error(`${key}: only ${rows} rows arrived`);
  await db.prepare("DELETE FROM state_nonprofits WHERE state = ? AND loaded < ?").bind(list.state, at).run();
  await saveSync(db, { state: key, phase: "incremental", backfill_started: null, cursor_id: null, high_water: asOf, rows_written: rows, last_run: at, last_error: null });
  return { state: key, rows };
}
