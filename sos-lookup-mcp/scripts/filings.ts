// `filings`: finds each organization's newest e-filed Form 990 in the IRS's monthly archives. Only each archive's table of
// contents is downloaded. `audits`: the Federal Audit Clearinghouse's public file, for the contact each nonprofit named.
import { createReadStream } from "node:fs";
import { csv, text } from "../src/states/files";
import { insertMany } from "../src/states/nonprofits";
import { saveSync } from "../src/store";
import { ARCHIVES } from "../src/research";

type Said = (n: number) => void;
/** The connection to the live database drops now and then. The same rows can be written twice. */
async function put(db: D1Database, table: string, columns: string, rows: unknown[][]) {
  for (let tries = 1; ; tries++) try { await insertMany(db, table, columns, rows).run(); return; } catch (e) { if (tries === 5) throw e; await new Promise((r) => setTimeout(r, tries * 3000)); }
}
const headers = { "user-agent": "org-directory/1" };
async function part(url: string, range: string): Promise<{ bytes: Buffer; total: number }> {
  for (let tries = 1; ; tries++) try {
    const res = await fetch(url, { headers: { ...headers, range: "bytes=" + range } });
    if (res.status !== 206) throw Error(String(res.status));
    return { bytes: Buffer.from(await res.arrayBuffer()), total: Number(res.headers.get("content-range")?.split("/")[1]) };
  } catch (e) { if (tries === 4) throw Error(url + ": " + e); await new Promise((r) => setTimeout(r, tries * 5000)); }
}
/** Each filing in an archive: where its entry starts and how long it is. Only the packing a Worker can undo is kept. */
async function contents(url: string): Promise<Map<string, [start: number, size: number]>> {
  const { bytes: tail } = await part(url, "-70000"), end = tail.lastIndexOf("PK\x05\x06", undefined, "latin1"), found = new Map<string, [number, number]>();
  if (end < 0) throw Error(url + " has no table of contents");
  let size = tail.readUInt32LE(end + 12), at = tail.readUInt32LE(end + 16);
  if (at === 0xffffffff || size === 0xffffffff) {
    const big = tail.lastIndexOf("PK\x06\x06", end, "latin1");
    if (big < 0) throw Error(url + " has a table of contents that cannot be read");
    size = Number(tail.readBigUInt64LE(big + 40)); at = Number(tail.readBigUInt64LE(big + 48));
  }
  const { bytes } = await part(url, `${at}-${at + size - 1}`);
  for (let p = 0; p + 46 <= bytes.length && bytes.readUInt32LE(p) === 0x02014b50;) {
    const method = bytes.readUInt16LE(p + 10), n = bytes.readUInt16LE(p + 28), extra = bytes.readUInt16LE(p + 30), note = bytes.readUInt16LE(p + 32);
    let packed = bytes.readUInt32LE(p + 20), start = bytes.readUInt32LE(p + 42);
    const id = /(\d{10,25})_public\.xml$/.exec(bytes.toString("latin1", p + 46, p + 46 + n))?.[1];
    for (let x = p + 46 + n, until = x + extra; x + 4 <= until; x += 4 + bytes.readUInt16LE(x + 2)) if (bytes.readUInt16LE(x) === 1) {
      let v = x + 4; if (bytes.readUInt32LE(p + 24) === 0xffffffff) v += 8;
      if (packed === 0xffffffff) { packed = Number(bytes.readBigUInt64LE(v)); v += 8; }
      if (start === 0xffffffff) start = Number(bytes.readBigUInt64LE(v));
    }
    if (id && [0, 8, 9].includes(method)) found.set(id, [start, packed]);
    p += 46 + n + extra + note;
  }
  return found;
}
export async function filings(db: D1Database, said: Said) {
  const year = new Date().getFullYear(), page = await (await fetch("https://www.irs.gov/charities-non-profits/form-990-series-downloads", { headers })).text();
  const newest = new Map<string, { id: string; archive: string; start: number; size: number; form: string; period: string }>();
  for (const y of [year - 2, year - 1, year]) {
    const res = await fetch(`${ARCHIVES}${y}/index_${y}.csv`, { headers });
    if (!res.ok) throw Error("The IRS returned " + res.status);
    const rows: Record<string, string>[] = [];
    for await (const r of csv(text(res.body!))) if (/^\d{9}$/.test(r.EIN ?? "") && /^990(EZ|PF)?$/.test(r.RETURN_TYPE ?? "")) rows.push({ EIN: r.EIN!, OBJECT_ID: r.OBJECT_ID!, TAX_PERIOD: r.TAX_PERIOD!, RETURN_TYPE: r.RETURN_TYPE!, XML_BATCH_ID: r.XML_BATCH_ID ?? "" });
    // The index can name an archive before the page links to it.
    const listed = [...new Set([...rows.map((r) => r.XML_BATCH_ID!).filter((b) => /^\w+$/.test(b)), ...[...page.matchAll(new RegExp(ARCHIVES + y + "/(\\w+)\\.zip", "g"))].map((m) => m[1]!)])], where = new Map<string, [string, number, number]>();
    for (const archive of listed) {
      const all = await contents(`${ARCHIVES}${y}/${archive}.zip`).catch((e) => { console.warn(String(e)); return new Map<string, [number, number]>(); });
      for (const [id, [start, size]] of all) where.set(id, [archive, start, size]);
    }
    console.log(`${y}: ${listed.length} archives, ${where.size} filings`);
    for (const r of rows) {
      const at = where.get(r.OBJECT_ID ?? ""), had = newest.get(r.EIN ?? "");
      // The last one filed for the latest year is an amended return, where there is one.
      if (at && (!had || had.period <= r.TAX_PERIOD!)) newest.set(r.EIN!, { id: r.OBJECT_ID!, archive: y + "/" + at[0], start: at[1], size: at[2], form: r.RETURN_TYPE!, period: r.TAX_PERIOD! });
    }
  }
  if (newest.size < 200_000) throw Error("Only " + newest.size + " organizations have a filing");
  const all = [...newest];
  for (let i = 0; i < all.length; i += 5000) { await put(db, "filings", "ein, object_id, archive, start, size, form, period", all.slice(i, i + 5000).map(([ein, f]) => [ein, f.id, f.archive, f.start, f.size, f.form, f.period])); said(i); }
  const at = new Date().toISOString();
  await saveSync(db, { state: "FILINGS", phase: "incremental", backfill_started: null, cursor_id: null, high_water: at.slice(0, 10), rows_written: all.length, last_run: at, last_error: null });
  console.log({ filings: all.length });
}
/** Each organization's returns by tax period, from the IRS's yearly indexes alone. A single return is read later by its number. */
export async function filingsPast(db: D1Database, said: Said) {
  const year = new Date().getFullYear(), kept = new Map<string, unknown[]>();
  for (const y of [year - 3, year - 2, year - 1, year]) {
    const res = await fetch(`${ARCHIVES}${y}/index_${y}.csv`, { headers });
    if (!res.ok) { console.warn(`${y}: the IRS returned ${res.status}`); continue; }
    let n = 0;
    // Indexes are read oldest first, and each lists returns in the order they arrived, so a later row for the same period replaces an earlier one.
    for await (const r of csv(text(res.body!))) if (/^\d{9}$/.test(r.EIN ?? "") && /^990(EZ|PF)?$/.test(r.RETURN_TYPE ?? "") && /^\d{6}$/.test(r.TAX_PERIOD ?? "") && /^\d{10,25}$/.test(r.OBJECT_ID ?? "")) { kept.set(r.EIN + r.TAX_PERIOD, [r.EIN, r.TAX_PERIOD, r.OBJECT_ID, r.RETURN_TYPE]); n++; }
    console.log(`${y}: ${n} returns`);
  }
  if (kept.size < 400_000) throw Error("Only " + kept.size + " returns were listed");
  const all = [...kept.values()];
  for (let i = 0; i < all.length; i += 5000) { await put(db, "filings_past", "ein, period, object_id, form", all.slice(i, i + 5000)); said(i); }
  console.log({ filingsPast: all.length });
}
export async function audits(db: D1Database, path: string | undefined, said: Said) {
  const url = "https://app.fac.gov/dissemination/public-data/gsa/full/general.csv", source = path ? createReadStream(path, "utf8") : text((await fetch(url, { headers })).body!);
  const newest = new Map<string, unknown[]>(), oldest = new Date().getFullYear() - 6, clean = (v?: string) => v?.trim().replace(/^GSA_MIGRATION$/, "") || null;
  for await (const r of csv(source as AsyncIterable<string>)) {
    const ein = r.auditee_ein ?? "", year = Number(r.audit_year), had = newest.get(ein);
    if (!/^\d{9}$/.test(ein) || year < oldest || !/^(non-profit|higher-ed)$/.test(r.entity_type!) || (had && (had[2] as number) > year)) continue;
    newest.set(ein, [ein, r.report_id, year, clean(r.fac_accepted_date), clean(r.auditee_contact_name), clean(r.auditee_contact_title), /^[^@\s]+@[^@\s]+\.\w+$/.test(clean(r.auditee_email) ?? "") ? r.auditee_email!.trim().toLowerCase() : null, /^\d{10}$/.test(r.auditee_phone ?? "") ? r.auditee_phone : null, clean(r.auditee_certify_name), clean(r.auditee_certify_title)]);
  }
  if (newest.size < 15_000) throw Error("Only " + newest.size + " audits arrived");
  const all = [...newest.values()];
  for (let i = 0; i < all.length; i += 2000) { await put(db, "audits", "ein, report_id, year, accepted, contact, contact_title, email, phone, signer, signer_title", all.slice(i, i + 2000)); said(i); }
  console.log({ audits: all.length });
}
