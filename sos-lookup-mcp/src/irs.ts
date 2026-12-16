// IRS Exempt Organizations Business Master File (irs.gov/pub/irs-soi/eo_<state>.csv): EINs of tax-exempt
// organizations in all 50 states, D.C., the territories and abroad. Each file is published monthly, so a sync reloads it whenever it changes.
import { ABROAD, countries, countryNamed, usAreas } from "./countries";
import { csv, text as decoded } from "./states/files";
import { causeOf, traditionOf, type Nature } from "./classify";
import { matchKey } from "./store";

export type Nonprofit = {
  ein: string;
  name: string;
  dba: string | null;
  street: string | null;
  city: string | null;
  state: string;
  /** For state XX, when the IRS says. */
  country: string | null;
  zip: string | null;
  subsection: string | null;
  ntee: string | null;
  ruling: string | null;
  deductibility: string | null;
  /** The IRS lists it as a church. Most churches have no NTEE code. */
  church: boolean;
  /** A cause letter: from the NTEE code, from its being a church, or read from the name. */
  cause: string | null;
  faith: string | null;
};
const members = new Set("05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 21 22 23 24 25 26 27".split(" "));
/** The kind of nonprofit an IRS listing amounts to. A 501(c)(4) can be either, so it says nothing. */
export const irsNature = (subsection: string | null, cause: string | null): Nature | null => cause === "X" ? "religious" : subsection === "03" ? "public-benefit" : members.has(subsection ?? "") ? "mutual-benefit" : null;

const text = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

/** "12-3456789", the way an EIN is written. */
export const formatEin = (ein: string) => ein.slice(0, 2) + "-" + ein.slice(2);

/** The 50 states. The IRS publishes one file for each. */
export const IRS_STATES = "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
/** The states' files, and the IRS's own for the District of Columbia, for Puerto Rico, and for everywhere else. */
export const IRS_FILES = [...IRS_STATES, "DC", "PR", ABROAD];
/** The states a file's rows are kept under. */
export const irsCovers = (file: string) => file === ABROAD ? [ABROAD, "AS", "GU", "MP", "VI"] : [file];
export const irsFileFor = (state: string) => irsCovers(ABROAD).includes(state) ? ABROAD : state;
export const irsFileOf = (state: string) => irsFile(irsFileFor(state));
export const irsFile = (state: string) => "https://www.irs.gov/pub/irs-soi/eo_" + state.toLowerCase() + ".csv";

/** One row of the file. The street is kept for Colorado only, where the identity tools already use it. */
export function nonprofit(r: Record<string, string>, street: boolean): Nonprofit | null {
  const ein = r.EIN?.trim(), name = text(r.NAME), given = text(r.STATE), abroad = !given || !Object.hasOwn(usAreas, given), state = abroad ? ABROAD : given;
  // Abroad, the IRS prints the country where the city goes, and the city in the street line, which is not kept. Military
  // mail (APO, FPO) and the three Pacific nations with US postal codes keep their city.
  const country = !abroad ? null : given && Object.hasOwn(countries, given) && ["FM", "MH", "PW"].includes(given) ? given : given ? null : countryNamed(r.CITY ?? "");
  if (!ein || !/^\d{9}$/.test(ein) || !name) return null;
  return { ein, name, state, dba: text(r.SORT_NAME), street: street ? text(r.STREET) : null, city: abroad && !given && country ? null : text(r.CITY), country, zip: street ? text(r.ZIP) : null, subsection: text(r.SUBSECTION), ntee: text(r.NTEE_CD), ruling: text(r.RULING), deductibility: text(r.DEDUCTIBILITY),
    church: r.FOUNDATION?.trim() === "10", cause: text(r.NTEE_CD)?.[0] ?? (r.FOUNDATION?.trim() === "10" ? "X" : causeOf(name)), faith: traditionOf(name) };
}
export const nonprofitColumns = "ein, name, dba, match_key, street, city, state, country, zip, subsection, ntee, ruling, deductibility, church, cause, faith, file_modified";
export const nonprofitValues = (n: Nonprofit, modified: string) =>
  [n.ein, n.name, n.dba, matchKey(n.name), n.street, n.city, n.state, n.country, n.zip, n.subsection, n.ntee, n.ruling, n.deductibility, Number(n.church), n.cause, n.faith, modified];

/** Reloads the state's IRS file when it has changed since the last load. Returns the rows written. */
export async function syncNonprofits(db: D1Database, state: string, fetcher: typeof fetch = fetch) {
  const key = "IRS:" + state;
  const last = await db.prepare("SELECT high_water, rows_written FROM sync_state WHERE state = ?").bind(key).first<{ high_water: string; rows_written: number }>();
  const res = await fetcher(irsFile(state), {
    headers: last?.high_water ? { "if-modified-since": last.high_water } : {},
    signal: AbortSignal.timeout(300000),
  });
  if (res.status === 304) return 0;
  if (!res.ok) throw Error(`The IRS returned ${res.status} for ${state}`);
  const modified = res.headers.get("last-modified") ?? new Date().toUTCString();
  if (modified === last?.high_water) { await res.body?.cancel(); return 0; }
  const insert = db.prepare(`INSERT OR REPLACE INTO nonprofits (${nonprofitColumns}) VALUES (${nonprofitColumns.split(",").map(() => "?").join(",")})`);
  let batch: Nonprofit[] = [], rows = 0;
  const flush = async () => { if (batch.length) await db.batch(batch.map((n) => insert.bind(...nonprofitValues(n, modified)))); rows += batch.length; batch = []; };
  // Read as it arrives: California's file is 35 MB, too much to hold as rows.
  for await (const r of csv(decoded(res.body!))) {
    const n = nonprofit(r, state === "CO");
    if (n && batch.push(n) >= 1000) await flush();
  }
  await flush();
  // A short file is a failed download. What was held stays, and the next run reads the file again.
  if (rows < Math.max(100, (last?.rows_written ?? 0) * 0.8)) throw Error(`The IRS file for ${state} looks incomplete`);
  // Organizations the IRS no longer lists for this state leave with the old file.
  await db.prepare("DELETE FROM nonprofits WHERE state IN (SELECT value FROM json_each(?)) AND file_modified <> ?").bind(JSON.stringify(irsCovers(state)), modified).run();
  await db
    .prepare(
      `INSERT INTO sync_state (state, phase, high_water, rows_written, last_run) VALUES (?, 'incremental', ?, ?, ?)
       ON CONFLICT (state) DO UPDATE SET high_water = excluded.high_water, rows_written = excluded.rows_written,
       last_run = excluded.last_run, last_error = NULL`,
    )
    .bind(key, modified, rows, new Date().toISOString())
    .run();
  return rows;
}

/** Every state, until the deadline. A state whose file has not changed costs one short request. The stalest goes first. */
export async function syncAllNonprofits(db: D1Database, deadline: number, fetcher: typeof fetch = fetch) {
  const { results } = await db.prepare("SELECT state, last_run FROM sync_state WHERE state LIKE 'IRS:%'").all<{ state: string; last_run: string | null }>();
  const ran = new Map(results.map((r) => [r.state, r.last_run ?? ""]));
  const done: Record<string, number> = {}, failed: string[] = [];
  for (const state of [...IRS_FILES].sort((a, b) => (ran.get("IRS:" + a) ?? "").localeCompare(ran.get("IRS:" + b) ?? ""))) {
    if (Date.now() >= deadline) break;
    try {
      const n = await syncNonprofits(db, state, fetcher);
      if (n) done[state] = n;
    } catch (e) {
      failed.push(state);
      await db.prepare("UPDATE sync_state SET last_error = ? WHERE state = ?").bind((e instanceof Error ? e.message : String(e)).slice(0, 300), "IRS:" + state).run();
    }
  }
  return { loaded: done, failed };
}
