// State charity registries published as files. They answer for states whose business register refuses automation, and
// some print the business register's own number beside the EIN. A registry says whether an organization may ask for
// donations. It does not say whether the corporation exists, so its status is never given as the register's status.
import { matchKey, readSync, saveSync } from "../store";
import { formatEin } from "../irs";
import type { DirectoryEntry } from "../records";
import { registers } from "./registers";
import { csv, text } from "./files";
import { insertMany, sortOut } from "./nonprofits";
import { day, get, inOrder } from "./read";
import { storeWebsites, website } from "../websites";

export interface Charity { state: string; id: string; name: string; ein: string | null; register: string | null; status: string | null; maySolicit: boolean | null; city: string | null; region: string | null; asOf: string;
  /** The registry's own cause, as an NTEE letter, and the website it prints. */
  cause?: string | null; website?: string | null }
type Row = Record<string, string>;
interface List { url: string; read: (r: Row, asOf: string) => Charity | null; least: number }
/** No `lists`: the state's site refuses automated requests, so a person downloads its file and `npm run load -- charity-file` reads it. */
export interface Registry { state: string; label: string; page: string; lists: List[] }

const t = (v?: string) => v?.replace(/\s+/g, " ").trim() ?? "";
const digits = (v?: string) => { const d = t(v).replace(/\D/g, ""); return /^\d{9}$/.test(d) && !/^(\d)\1{8}$/.test(d) ? d : null; };
export function charity(state: string, r: Omit<Charity, "state">): Charity | null {
  const id = r.id || (r.register ? "SOS:" + r.register : r.ein ? "EIN:" + r.ein : "");
  return id && r.name ? { state, ...r, id, name: inOrder(r.name) } : null;
}

/** Seven digits, or B and eleven. Numbers that start with 8 or 9 are the Franchise Tax Board's, for trusts and associations. */
const californiaNumber = (v?: string) => /^(?:[0-7]\d{6}|B\d{11})$/.test(t(v)) ? t(v) : null;
/** Charities in good standing. The state stopped refreshing this list in August 2026; each row says its own date. */
export const californiaMay = (r: Row): Charity | null => charity("CA", { id: t(r["State Charity Reg#"]), name: t(r.Name), ein: digits(r.FEIN), register: californiaNumber(r["SOS/FTB#"]), status: t(r["Registry Status"]) || null,
  maySolicit: true, city: t(r.City) || null, region: t(r.State) || null, asOf: day(t(r["As-of Date"]).replaceAll("/", "-")) });
/** Charities that may not operate or ask for donations in California. Updated twice a month. */
export const californiaMayNot = (r: Row, asOf: string): Charity | null => charity("CA", { id: t(r["Registration Number"]), name: t(r["Entity Name"]), ein: digits(r.FEIN), register: californiaNumber(r["SOS Entity Number"]),
  status: [t(r["Registration Status"]), t(r["Entity Status"])].filter((s) => s && s !== "Listed").join(" · ") || null, maySolicit: false, city: t(r.City) || null, region: t(r.State) || null, asOf });

/** A credential that was applied for and never given is not a registration, and one held by a person is not an organization's. */
export const connecticut = (r: Row, asOf: string): Charity | null => {
  const status = t(r.status), reason = t(r.statusreason);
  if (/^(EXPIRED APPLICATION|PENDING|DENIED)$/.test(status) || t(r.type) === "INDIVIDUAL") return null;
  const more = reason && !["CURRENT", status].includes(reason) && !/^(ACTIVE|STATUS CHANGED|EXPIRED APPLICATION)$/.test(reason) ? " · " + reason : "", said = (status + more).toLowerCase();
  return charity("CT", { id: t(r.fullcredentialcode), name: t(r.name), ein: null, register: null, status: said ? said[0]!.toUpperCase() + said.slice(1).replace(/· ./g, (m) => m.toUpperCase()) : null,
    maySolicit: /^ACTIVE/.test(status) || null, city: t(r.city) || null, region: t(r.state) || null, asOf });
};

/** Colorado prints the NTEE major group in words. */
const groups: [RegExp, string][] = [[/^ARTS/, "A"], [/^EDUC/, "B"], [/^ENVIR/, "C"], [/^ANIMAL/, "D"], [/^HEALTH/, "E"], [/^MENTAL/, "F"], [/^DISEASES/, "G"], [/^MEDICAL RES/, "H"], [/^CRIME/, "I"], [/^EMPLOY/, "J"], [/^FOOD/, "K"], [/^HOUSING/, "L"], [/^PUBLIC SAF/, "M"], [/^RECREATION/, "N"], [/^YOUTH/, "O"], [/^HUMAN/, "P"], [/^INTERNATIONAL/, "Q"], [/^CIVIL/, "R"], [/^COMMUNITY/, "S"], [/^PHILANTHROPY/, "T"], [/^SCIENCE/, "U"], [/^SOCIAL SCI/, "V"], [/^PUBLIC,SOC/, "W"], [/^RELIGION/, "X"], [/^MUTUAL/, "Y"]];
const coloradoStanding: Record<string, string> = { GOOD: "Good standing", WITHDRAWN: "Withdrawn", EXEMPT: "Exempt from registering", REVOKED: "Revoked", "REGISTRATION DENIED": "Registration denied" };
/** One row for each filing, the oldest first, so the newest is the one kept. */
export const coloradoCharity = (r: Row, asOf: string): Charity | null => {
  const said = t(r.currentstatus).replace(/ ESTIMATE$/, "");
  if (r.registranttypeabbr !== "Charitable Organization") return null;
  return charity("CO", { id: t(r.entityid), name: t(r.name), ein: digits(r.fein), register: null, status: coloradoStanding[said] ?? (/^(NOTICE|REMINDER)/.test(said) ? "Renewal overdue" : t(said) || null), maySolicit: /^(GOOD|EXEMPT)$/.test(said) ? true : /^(WITHDRAWN|REVOKED|REGISTRATION DENIED)$/.test(said) ? false : null,
    city: t(r.principalcity) || null, region: t(r.principalstate) || null, asOf, cause: groups.find(([g]) => g.test(t(r.nteecode1)))?.[1] ?? null, website: t(r.website) || null });
};

const CA = "https://oag.ca.gov/sites/all/files/agweb/pdfs/charities/reports/";
/** Lists are read in order. A later one is newer, and its row replaces an earlier one. */
export const registries: Registry[] = [
  { state: "CA", label: "California Attorney General, Registry of Charities", page: "https://ca-rcf.evokeplatform.com/app/publicPortal/verification", lists: [
    { url: CA + "charities-may-operate.csv", read: californiaMay, least: 120_000 },
    { url: CA + "charities-may-not-operate.csv", read: californiaMayNot, least: 35_000 },
  ] },
  { state: "CO", label: "Colorado Secretary of State, Charities", page: "https://data.colorado.gov/d/37wu-kn3g", lists: [
    { url: "https://data.colorado.gov/resource/37wu-kn3g.csv?" + new URLSearchParams({ $select: "entityid,registranttypeabbr,name,fein,currentstatus,principalcity,principalstate,nteecode1,website,registrationapproveddate", $order: "entityid,registrationapproveddate", $limit: "1000000" }), read: coloradoCharity, least: 200_000 },
  ] },
  { state: "CT", label: "Connecticut Department of Consumer Protection, Public Charities", page: "https://data.ct.gov/d/fw2e-ihkj", lists: [
    { url: "https://data.ct.gov/resource/fw2e-ihkj.csv?$limit=100000&$order=credentialid", read: connecticut, least: 14_000 },
  ] },
  { state: "KS", label: "Kansas Attorney General, Charitable Organizations", page: "https://www.ag.ks.gov/divisions/public-protection/resources/registration-directory-for-charitable-organizations", lists: [] },
  { state: "KY", label: "Kentucky Attorney General, Charities", page: "https://www.ag.ky.gov/Resources/Consumer-Resources/charity/Documents/charity.pdf", lists: [] },
  { state: "LA", label: "Louisiana Department of Justice, Charities", page: "https://www.ag.louisiana.gov/Charity/Registration/Listing", lists: [] },
  { state: "MA", label: "Massachusetts Attorney General, Public Charities", page: "https://masscharities.my.site.com/FilingSearch/s/", lists: [] },
  { state: "MD", label: "Maryland Secretary of State, Charities", page: "https://onestop.md.gov/list_views/62f3e1797f7e3200016a3dab", lists: [] },
  { state: "MS", label: "Mississippi Secretary of State, Report on Charitable Organizations", page: "https://www.sos.ms.gov/content/documents/sec_char/2025Charitable%20Giving%20Annual%20Report2%204.pdf", lists: [] },
  { state: "ND", label: "North Dakota Attorney General, Gaming Organizations", page: "https://attorneygeneral.nd.gov/gaming-licensees/", lists: [] },
  { state: "NH", label: "New Hampshire Department of Justice, Charitable Trusts Unit", page: "https://doj.nh.gov/charitable-trusts/registered-charities.htm", lists: [] },
  { state: "OH", label: "Ohio Attorney General, Charities", page: "https://charitable.ohioago.gov/Research-Charities/View-Charity-Annual-Report-Filings", lists: [] },
  { state: "OR", label: "Oregon Department of Justice, Charities", page: "https://justice.oregon.gov/charities", lists: [] },
  { state: "WA", label: "Washington Secretary of State, Charities", page: "https://ccfs.sos.wa.gov/#/cftSearch", lists: [] },
  { state: "WV", label: "West Virginia Secretary of State, Charities", page: "https://erls.wvsos.gov/OnlineCharitiesSearch/Search", lists: [] },
];
export const registryOf = (state: string) => registries.find((r) => r.state === state);

const columns = "state, charity_id, name, match_key, ein, register_number, status, may_solicit, city, region, cause, cause_from, faith, as_of, loaded";
/** Writes a registry's whole list, each charity with its cause and faith, and takes out what the list no longer has. */
export async function storeCharities(db: D1Database, state: string, rows: Charity[], asOf: string, at: string, said = (_rows: number) => {}) {
  const label = registryOf(state)!.label;
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000), sorted = await sortOut(db, state, part);
    const sites = part.flatMap((c) => website(c.ein ? "ein:" + c.ein : `charity:${state}:${c.id}`, c.website, label) ?? []);
    await db.batch([insertMany(db, "charities", columns, part.map((c, n) => { const s = sorted[n]!; return [c.state, c.id, c.name, matchKey(c.name), c.ein, c.register, c.status, c.maySolicit === null ? null : Number(c.maySolicit), c.city, c.region, s.cause, s.causeFrom, s.faith, c.asOf, at]; })),
      ...(sites.length ? [storeWebsites(db, sites)] : [])]);
    said(i + part.length);
  }
  await db.prepare("DELETE FROM charities WHERE state = ? AND loaded < ?").bind(state, at).run();
  await saveSync(db, { state: "CHARITY:" + state, phase: "incremental", backfill_started: null, cursor_id: null, high_water: asOf, rows_written: rows.length, last_run: at, last_error: null });
}

/** Every charity in the registry's lists, once each. A list that arrives short stops the load before anything is written. */
export async function readRegistry(registry: Registry, fetcher: typeof fetch = fetch) {
  const all = new Map<string, Charity>();
  let newest = "";
  for (const list of registry.lists) {
    const res = await get({ fetch: fetcher }, list.url, 120_000_000, {}, 120_000);
    const modified = new Date(res.headers.get("last-modified") ?? Date.now()).toISOString().slice(0, 10);
    let n = 0;
    for await (const r of csv(text(res.body!))) {
      const c = list.read(r, modified);
      if (!c) continue;
      n++;
      c.asOf ||= modified;
      if (c.asOf > newest) newest = c.asOf;
      // The same organization can sit in an older list under its number and in a newer one without it.
      all.set(c.id, c);
    }
    if (n < list.least) throw Error(`${registry.state}: only ${n} charities arrived from ${list.url.split("/").pop()}`);
  }
  return { rows: [...all.values()], asOf: newest };
}

const WEEK = 6.5 * 86400_000;
export async function syncRegistry(db: D1Database, registry: Registry, { fetcher = fetch as typeof fetch, now = () => new Date(), force = false } = {}) {
  const key = "CHARITY:" + registry.state;
  if (!registry.lists.length) return { state: key, skipped: "loaded by hand" };
  const last = await readSync(db, key);
  if (!force && last?.last_run && !last.last_error && now().getTime() - Date.parse(last.last_run) < WEEK) return { state: key, skipped: "current" };
  const at = now().toISOString(), { rows, asOf } = await readRegistry(registry, fetcher);
  await storeCharities(db, registry.state, rows, asOf, at);
  return { state: key, rows: rows.length };
}

export interface CharityRow { registry: string; number: string; name: string; ein: string; registerNumber: string; status: string; maySolicit: boolean | null; city: string; state: string; asOf: string; url: string }

/** Keep the charity's own standing visible even when there is no linked business or IRS record. */
export function charityEntry(state: string, c: CharityRow): DirectoryEntry {
  const ein = c.ein ? formatEin(c.ein) : null;
  return {
    name: c.name, status: c.status || null, entityType: null, formed: null,
    address: [c.city, c.state].filter(Boolean).join(", ") || null,
    source: c.registry, ein, einSource: ein ? c.registry : null,
    ref: c.registerNumber ? registers[state]!.authority + ":" + c.registerNumber : ein ? "ein:" + ein : null,
    record: { kind: "charity", state, id: c.number, updated: c.asOf, url: c.url, maySolicit: c.maySolicit },
  };
}

type Stored = { charity_id: string; name: string; ein: string | null; register_number: string | null; status: string | null; may_solicit: number | null; city: string | null; region: string | null; as_of: string };
/** The registry's entries with this exact name (legal suffixes aside), this business register number or this EIN. */
export async function charitiesOf(db: D1Database, state: string, w: { name?: string; number?: string; eins?: string[] }): Promise<CharityRow[]> {
  const registry = registryOf(state);
  if (!registry) return [];
  // One indexed read for each, in one request. As a single OR, SQLite reads the state's whole registry.
  const by = (index: string, column: string, value: string) => db.prepare(`SELECT * FROM charities INDEXED BY ${index} WHERE state = ? AND ${column} = ? LIMIT 25`).bind(state, value);
  const reads = [
    ...(w.number ? [by("charities_register", "register_number", w.number)] : w.name ? [by("charities_match", "match_key", matchKey(w.name))] : []),
    ...(w.eins ?? []).map((ein) => by("charities_ein", "ein", ein)),
  ];
  if (!reads.length) return [];
  const found = new Map((await db.batch<Stored>(reads)).flatMap((r) => r.results).map((c) => [c.charity_id, c]));
  const results = [...found.values()].slice(0, 25);
  return results.map((c) => ({ registry: registry.label, number: c.charity_id.includes(":") ? "" : c.charity_id, name: c.name, ein: c.ein ?? "", registerNumber: c.register_number ?? "", status: c.status ?? "",
    maySolicit: c.may_solicit === null ? null : !!c.may_solicit, city: c.city ?? "", state: c.region ?? "", asOf: c.as_of, url: registry.page }));
}
