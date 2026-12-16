// States that publish their register as a file: Alaska (a daily CSV), Iowa (a zipped CSV) and Florida (a quarterly
// fixed-width file of every corporation and LLC). Rows go into the same D1 table as Colorado. Alaska and Iowa are
// pulled by this Worker once a week. Florida is on an SFTP server, which a Worker cannot reach, so
// scripts/load.ts loads it after each quarterly release.
//
// The files hold street addresses. They are not stored: only the city and state of the main office are kept.
import type { Directory } from "../shards";
import { readSync, saveSync, writeEntities } from "../store";
import type { Entity } from "../types";
import { day, get, inOrder, join } from "./read";

type Row = Record<string, string>;
const or = (v?: string) => v?.trim() || null;
const blank = { address1: null, address2: null, postal: null, country: null };

/** CSV text as rows keyed by the header, one at a time. Quoted fields may hold commas, quotes and line breaks. */
export async function* csv(chunks: AsyncIterable<string>): AsyncGenerator<Row> {
  let header: string[] | undefined, fields: string[] = [], field = "", quoted = false, closed = false, cr = false;
  for await (const chunk of chunks) for (const c of chunk) {
    if (quoted) { if (closed) { if (c === '"') { field += '"'; closed = false; continue; } quoted = closed = false; } else if (c === '"') { closed = true; continue; } else { field += c; continue; } }
    if (c === '"' && !field) { quoted = true; continue; }
    if (c === ",") { fields.push(field); field = ""; continue; }
    if (c === "\r") { cr = true; continue; }
    if (c === "\n") {
      cr = false;
      fields.push(field); field = "";
      if (!header) header = fields.map((f) => f.replace(/^﻿/, "").replace(/^"|"$/g, "").trim());
      else if (fields.length > 1) yield Object.fromEntries(header.map((h, i) => [h, fields[i] ?? ""]));
      fields = [];
      continue;
    }
    if (cr) { field += " "; cr = false; }
    field += c;
  }
  if (header && (field || fields.length)) { fields.push(field); yield Object.fromEntries(header.map((h, i) => [h, fields[i] ?? ""])); }
}

export function alaska(r: Row, at: string): Entity | null {
  const id = r.ENTITYNUMBER?.trim() ?? "", name = or(r.LEGALNAME), type = or(r.CORPTYPE);
  // Name registrations and reservations hold a name. They are not organizations.
  if (!/^[A-Z0-9]{1,20}$/i.test(id) || !name || !type || /\bname\b/i.test(type)) return null;
  return { ...blank, state: "AK", entityId: id, name: inOrder(name), status: or(r.STATUS), type, jurisdiction: or(r.HOMESTATE), formed: day(r.AKFORMEDDATE) || null,
    city: or(r.ENTITYPHYSCITY) ?? or(r.ENTITYMAILINGCITY), region: or(r.ENTITYPHYSSTATEPROVINCE) ?? or(r.ENTITYMAILINGSTATEPROVINCE), agent: or(r.REGISTEREDAGENT), sourceUpdated: at };
}
export function iowa(r: Row, at: string): Entity | null {
  const id = r.corp_number?.trim() ?? "", name = or(r.legal_name);
  if (!/^\d{1,20}$/.test(id) || !name) return null;
  return { ...blank, state: "IA", entityId: id, name: inOrder(name), status: "Active", type: or(r.corporation_type?.replace(/^\d+ - /, "")), jurisdiction: null, formed: day(r.effective_date) || null,
    city: or(r.ho_city), region: or(r.ho_state), agent: or(r.registered_agent), sourceUpdated: at };
}

const titles: Record<string, string> = { P: "President", D: "Director", T: "Treasurer", S: "Secretary", V: "Vice President", C: "Chair", M: "Manager", PRES: "President", DIRE: "Director", DIR: "Director", TREA: "Treasurer", TR: "Treasurer",
  SECR: "Secretary", SEC: "Secretary", VP: "Vice President", VICE: "Vice President", CHAI: "Chair", CHMN: "Chair", TRUS: "Trustee", CEO: "CEO", CFO: "CFO", COO: "COO", EXEC: "Executive", ED: "Executive Director" };
/** Florida keeps four characters for a title: "PD" and "P, D" are President and Director. */
export function floridaRole(code: string) {
  const c = code.trim().toUpperCase();
  if (titles[c]) return titles[c];
  const parts = /^[PDTSVC]+$/.test(c) ? [...c] : c.split(/[^A-Z]+/).filter(Boolean);
  const read = parts.map((p) => titles[p]);
  return read.length && read.every(Boolean) ? [...new Set(read)].join(", ") : "Officer or director";
}
/** The state's filing types. A type not listed here is kept as the state codes it. */
const floridaKinds: Record<string, string> = { DOMP: "Profit corporation", DOMNP: "Nonprofit corporation", FORP: "Foreign profit corporation", FORNP: "Foreign nonprofit corporation", FLAL: "Limited liability company", FORL: "Foreign limited liability company",
  DOMLP: "Limited partnership", FORLP: "Foreign limited partnership", NPREG: "Nonprofit registration", TRUST: "Declaration of trust", COOP: "Cooperative" };
const nonprofitKinds = new Set(["DOMNP", "FORNP", "NPREG"]);
/** One 1,440-character record of cordata or npcordata, laid out as the state's corporate file definition says. */
export function florida(line: string, at: string): Entity | null {
  const f = (from: number, to: number) => line.slice(from - 1, to).trim();
  const id = f(1, 12), name = f(13, 204), kind = f(206, 220);
  // An agent designation names an agent for service. It is not an organization.
  if (line.length < 1400 || !/^[A-Z0-9]{5,12}$/.test(id) || !name || kind === "AGENT") return null;
  // Officers are kept for nonprofits, whose people this service is asked about. A company's owners are not.
  const people: { name: string; role: string }[] = [];
  if (nonprofitKinds.has(kind)) for (let o = 669; o < 669 + 6 * 128; o += 128) {
    const middle = f(o + 39, o + 46), who = join(f(o + 25, o + 38), middle.length === 1 ? middle : "", f(o + 5, o + 24));
    if (f(o + 4, o + 4) === "P" && who.includes(" ")) people.push({ name: who, role: floridaRole(f(o, o + 3)) });
  }
  const ein = f(481, 494).replace(/\D/g, "");
  return { ...blank, state: "FL", entityId: id, name: inOrder(name), status: f(205, 205) === "A" ? "Active" : "Inactive", type: floridaKinds[kind] ?? or(kind),
    jurisdiction: or(f(504, 505)), formed: day(f(473, 480)) || null, city: or(f(305, 332)), region: or(f(333, 334)), agent: or(f(545, 586).replace(/\s+/g, " ")),
    sourceUpdated: at, ein: /^\d{9}$/.test(ein) && !/^(\d)\1{8}$/.test(ein) ? ein : null, people };
}

export async function* text(stream: ReadableStream<Uint8Array>, skip?: (head: Uint8Array) => number) {
  const reader = stream.getReader(), decoder = new TextDecoder();
  let head = skip ? new Uint8Array() : undefined;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let part = value;
    if (head) {
      const joined = new Uint8Array(head.length + part.length);
      joined.set(head); joined.set(part, head.length);
      if (joined.length < 4096) { head = joined; continue; }
      part = joined.subarray(skip!(joined)); head = undefined;
    }
    yield decoder.decode(part, { stream: true });
  }
  if (head) yield decoder.decode(head.subarray(skip!(head)));
}
/** Where the first file in a zip starts. Iowa stores it uncompressed; what follows it parses as rows without an ID. */
export function zipStart(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 30 || v.getUint32(0, true) !== 0x04034b50) throw Error("The file is not a zip");
  if (v.getUint16(8, true) !== 0) throw Error("The zip is compressed; this reader expects a stored file");
  return 30 + v.getUint16(26, true) + v.getUint16(28, true);
}

// New York, Oregon and Connecticut answer live. Only their out-of-state registrants are copied, so that a lookup in the
// state where one was formed finds it. These rows are not the register: live.ts and socrata.ts still answer for the state.
const outside = (state: string, id?: string, name?: string, rest: Partial<Entity> = {}, at = ""): Entity | null =>
  /^[A-Za-z0-9-]{1,20}$/.test(id?.trim() ?? "") && name?.trim() ? { ...blank, state, entityId: id!.trim(), name: inOrder(name), status: "Active", type: null, jurisdiction: null, formed: null, city: null, region: null, agent: null, ...rest, sourceUpdated: at } : null;
export const newYork = (r: Row, at: string) => outside("NY", r.dos_id, r.current_entity_name, { type: or(r.entity_type), jurisdiction: or(r.jurisdiction), formed: day(r.initial_dos_filing_date) || null, city: or(r.location_city), region: or(r.location_state) }, at);
export const oregon = (r: Row, at: string) => outside("OR", r.registry_number, r.business_name, { type: or(r.entity_type), jurisdiction: or(r.jurisdiction), formed: day(r.registry_date) || null, city: or(r.city), region: or(r.state) }, at);
export const connecticut = (r: Row, at: string) => outside("CT", r.accountnumber, r.name, { status: or(r.status), type: or(r.business_type), jurisdiction: or(r.state_or_territory_formation) ?? or(r.formation_place), formed: day(r.date_registration) || null, city: or(r.billingcity), region: or(r.billingstate) }, at);
const portal = (url: string, select: string, where: string) => url + "?" + new URLSearchParams({ $select: select, $where: where, $limit: "3000000" });

const WEEK = 6.5 * 86400_000;
export const files: { state: string; url: string; read: (r: Row, at: string) => Entity | null; least: number; zip?: boolean }[] = [
  { state: "AK", url: "https://www.commerce.alaska.gov/cbp/DBDownloads/CorporationsDownload.CSV", read: alaska, least: 50_000 },
  { state: "IA", url: "https://idh-be.iowa.gov/api/v1/datasets/554/rows.csv", read: iowa, zip: true, least: 200_000 },
  { state: "NY", read: newYork, least: 250_000, url: portal("https://data.ny.gov/resource/n9v6-gdp6.csv", "dos_id,current_entity_name,entity_type,jurisdiction,initial_dos_filing_date,location_city,location_state", "jurisdiction is not null and jurisdiction != 'New York'") },
  { state: "OR", read: oregon, least: 40_000, url: portal("https://data.oregon.gov/resource/tckn-sxa6.csv", "registry_number,business_name,entity_type,jurisdiction,registry_date,city,state", "associated_name_type = 'PRINCIPAL PLACE OF BUSINESS' and jurisdiction is not null and jurisdiction != 'OR'") },
  { state: "CT", read: connecticut, least: 40_000, url: portal("https://data.ct.gov/resource/n7gp-d28j.csv", "accountnumber,name,business_type,status,date_registration,state_or_territory_formation,formation_place,billingcity,billingstate", "citizenship = 'Foreign'") },
];
export async function syncFile(db: Directory, file: (typeof files)[number], { fetcher = fetch as typeof fetch, now = () => new Date(), force = false } = {}) {
  const last = await readSync(db, file.state);
  if (!force && last?.last_run && !last.last_error && now().getTime() - Date.parse(last.last_run) < WEEK) return { state: file.state, skipped: "current" };
  const at = now().toISOString();
  const res = await get({ fetch: fetcher }, file.url, 400_000_000, {}, 300_000);
  let batch: Entity[] = [], rows = 0;
  const flush = async () => { await writeEntities(db, batch, 1000); rows += batch.length; batch = []; };
  for await (const r of csv(text(res.body!, file.zip ? zipStart : undefined))) {
    const e = file.read(r, at);
    if (e && batch.push(e) >= 5000) await flush();
  }
  await flush();
  // A short file is a failed download. Keep what is held, and keep answering from it.
  if (rows < Math.max(file.least, (last?.rows_written ?? 0) * 0.8)) throw Error(`${file.state}: only ${rows} rows arrived`);
  await db.business(file.state).prepare("DELETE FROM entities WHERE state = ? AND source_updated < ?").bind(file.state, at).run();
  await saveSync(db, { state: file.state, phase: "incremental", backfill_started: null, cursor_id: null, high_water: at, rows_written: rows, last_run: at, last_error: null });
  return { state: file.state, rows };
}
