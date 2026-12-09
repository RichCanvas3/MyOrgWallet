// IRS Exempt Organizations Business Master File (irs.gov/pub/irs-soi/eo_<state>.csv): EINs of tax-exempt
// organizations. Each state's file is small and published monthly, so a sync reloads it whenever it changes.
import { matchKey } from "./store";

export type Nonprofit = {
  ein: string;
  name: string;
  dba: string | null;
  street: string | null;
  city: string | null;
  state: string;
  zip: string | null;
  subsection: string | null;
  ntee: string | null;
  ruling: string | null;
  deductibility: string | null;
};

/** RFC 4180 rows: quoted fields may hold commas, quotes ("") and newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows.filter((r) => r.some((f) => f));
}

const text = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function parseNonprofits(csv: string): Nonprofit[] {
  const [header, ...rows] = parseCsv(csv);
  const col = (name: string) => header?.indexOf(name) ?? -1;
  const at = {
    ein: col("EIN"), name: col("NAME"), street: col("STREET"), city: col("CITY"), state: col("STATE"),
    zip: col("ZIP"), subsection: col("SUBSECTION"), ruling: col("RULING"), deductibility: col("DEDUCTIBILITY"),
    ntee: col("NTEE_CD"), dba: col("SORT_NAME"),
  };
  if (Object.values(at).some((i) => i < 0)) throw Error("The IRS file's columns changed");
  const out: Nonprofit[] = [];
  for (const r of rows) {
    const ein = r[at.ein]?.trim(), name = text(r[at.name]), state = text(r[at.state]);
    if (!ein || !/^\d{9}$/.test(ein) || !name || !state) continue;
    out.push({
      ein, name, state,
      dba: text(r[at.dba]), street: text(r[at.street]), city: text(r[at.city]), zip: text(r[at.zip]),
      subsection: text(r[at.subsection]), ntee: text(r[at.ntee]), ruling: text(r[at.ruling]),
      deductibility: text(r[at.deductibility]),
    });
  }
  return out;
}

/** "12-3456789", the way an EIN is written. */
export const formatEin = (ein: string) => ein.slice(0, 2) + "-" + ein.slice(2);

/** Reloads the state's IRS file when it has changed since the last load. Returns the rows written. */
export async function syncNonprofits(db: D1Database, state: string, fetcher: typeof fetch = fetch) {
  const key = "IRS:" + state;
  const last = await db.prepare("SELECT high_water FROM sync_state WHERE state = ?").bind(key).first<{ high_water: string }>();
  const res = await fetcher("https://www.irs.gov/pub/irs-soi/eo_" + state.toLowerCase() + ".csv", {
    headers: last?.high_water ? { "if-modified-since": last.high_water } : {},
    signal: AbortSignal.timeout(120000),
  });
  if (res.status === 304) return 0;
  if (!res.ok) throw Error(`The IRS returned ${res.status} for ${state}`);
  const modified = res.headers.get("last-modified") ?? new Date().toUTCString();
  if (modified === last?.high_water) return 0;
  const rows = parseNonprofits(await res.text());
  if (rows.length < 100) throw Error(`The IRS file for ${state} looks incomplete`);
  const insert = db.prepare(
    `INSERT INTO nonprofits (ein, name, dba, match_key, street, city, state, zip, subsection, ntee, ruling,
      deductibility, file_modified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (ein) DO UPDATE SET name = excluded.name, dba = excluded.dba, match_key = excluded.match_key,
      street = excluded.street, city = excluded.city, state = excluded.state, zip = excluded.zip,
      subsection = excluded.subsection, ntee = excluded.ntee, ruling = excluded.ruling,
      deductibility = excluded.deductibility, file_modified = excluded.file_modified`,
  );
  for (let i = 0; i < rows.length; i += 400)
    await db.batch(
      rows.slice(i, i + 400).map((n) =>
        insert.bind(n.ein, n.name, n.dba, matchKey(n.name), n.street, n.city, n.state, n.zip, n.subsection,
          n.ntee, n.ruling, n.deductibility, modified),
      ),
    );
  // Organizations the IRS no longer lists for this state leave with the old file.
  await db.prepare("DELETE FROM nonprofits WHERE state = ? AND file_modified <> ?").bind(state, modified).run();
  await db
    .prepare(
      `INSERT INTO sync_state (state, phase, high_water, rows_written, last_run) VALUES (?, 'incremental', ?, ?, ?)
       ON CONFLICT (state) DO UPDATE SET high_water = excluded.high_water, rows_written = excluded.rows_written,
       last_run = excluded.last_run, last_error = NULL`,
    )
    .bind(key, modified, rows.length, new Date().toISOString())
    .run();
  return rows.length;
}
