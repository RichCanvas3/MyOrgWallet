// Loads published files into the live D1 copy from this machine. The Worker keeps Colorado, Alaska, Iowa, the charity
// registries and the IRS files current by itself; this does the first, large load faster. Florida's quarterly file is on
// an SFTP server a Worker cannot reach, so it is always loaded here, after each release (early January, April, July and
// October).
//
//   npm run load -- florida [path/to/cordata.zip] | alaska | iowa | outside [NY OR CT] | colorado | charities | irs [AL CA ...]
//
// Florida publishes its file, and this login, for public use:
// https://dos.fl.gov/sunbiz/other-services/data-downloads/quarterly-data
import { execFileSync } from "node:child_process";
import { closeSync, createReadStream, mkdtempSync, openSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createInflateRaw } from "node:zlib";
import { colorado } from "../src/colorado";
import { IRS_STATES, irsFile, nonprofit, nonprofitColumns, nonprofitValues } from "../src/irs";
import { columns as charityColumns, readRegistry, registries, values as charityValues } from "../src/states/charities";
import { csv, files, florida, text, zipStart } from "../src/states/files";
import { homeOf } from "../src/states/registers";
import { nameKey } from "../src/store";
import type { Entity } from "../src/types";

type Value = string | number | null | undefined;
const dir = mkdtempSync(join(tmpdir(), "load-"));
const q = (v: Value) => (v == null || v === "" ? "NULL" : typeof v === "number" ? String(v) : "'" + v.replace(/[\u0000-\u001f]/g, " ").replace(/'/g, "''") + "'");
const wrangler = (args: string[]) => execFileSync("npx", ["wrangler", "d1", "execute", "sos-mcp", "--remote", ...args], { encoding: "utf8", maxBuffer: 50_000_000, stdio: ["ignore", "pipe", "pipe"] });
function run(sql: string) {
  const path = join(dir, "load.sql");
  writeFileSync(path, sql);
  for (let tries = 1; ; tries++) try { wrangler(["--yes", "--file", path]); return; } catch (e) {
    if (tries === 4) throw Error("D1 refused the file: " + String((e as { stderr?: string }).stderr ?? e).slice(0, 600));
    execFileSync("sleep", [String(tries * 10)]);
  }
}
const ask = <T>(sql: string) => (JSON.parse(wrangler(["--json", "--command", sql])) as { results: T[] }[])[0]!.results;

/** Rows become multi-row inserts, in files small enough for D1 to import. */
function writer(table: string, columns: string, what: string) {
  let rows: string[] = [], written = 0;
  const flush = () => {
    if (!rows.length) return;
    const statements: string[] = [];
    for (let i = 0; i < rows.length; i += 50) statements.push(`INSERT OR REPLACE INTO ${table} (${columns}) VALUES\n${rows.slice(i, i + 50).join(",\n")};`);
    run(statements.join("\n"));
    written += rows.length; rows = [];
    console.log(`${new Date().toISOString().slice(11, 19)} ${what}: ${written}`);
  };
  return { add(v: Value[]) { rows.push("(" + v.map(q).join(",") + ")"); if (rows.length >= 80_000) flush(); }, flush, get written() { return written + rows.length; } };
}
const entityColumns = "state, entity_id, name, name_key, status, type, jurisdiction, formed, address1, address2, city, region, postal, country, agent, source_updated, ein, people, home";
const entityValues = (e: Entity): Value[] => [e.state, e.entityId, e.name, nameKey(e.name), e.status, e.type, e.jurisdiction, e.formed, e.address1, e.address2, e.city, e.region, e.postal, e.country, e.agent, e.sourceUpdated, e.ein, e.people?.length ? JSON.stringify(e.people) : null, homeOf(e)];
const state = (key: string, high: string, rows: number) => `INSERT OR REPLACE INTO sync_state (state, phase, high_water, rows_written, last_run) VALUES (${q(key)}, 'incremental', ${q(high)}, ${rows}, ${q(new Date().toISOString())});`;

async function register(code: string) {
  const file = files.find((f) => f.state === code)!, at = new Date().toISOString(), w = writer("entities", entityColumns, code);
  const res = await fetch(file.url, { headers: { "user-agent": "Mozilla/5.0 (compatible; sos-lookup-mcp/2.0)" } });
  if (!res.ok) throw Error(code + " returned " + res.status);
  for await (const r of csv(text(res.body!, file.zip ? zipStart : undefined))) { const e = file.read(r, at); if (e) w.add(entityValues(e)); }
  if (w.written < file.least) throw Error(`${code}: only ${w.written} rows arrived`);
  w.flush();
  run(`DELETE FROM entities WHERE state = '${code}' AND source_updated < '${at}';\n` + state(code, at, w.written));
}
async function irs(wanted: string[]) {
  const held = new Map(ask<{ state: string; high_water: string }>("SELECT state, high_water FROM sync_state WHERE state LIKE 'IRS:%'").map((r) => [r.state, r.high_water]));
  const w = writer("nonprofits", nonprofitColumns, "IRS"), done: string[] = [];
  for (const code of wanted.length ? wanted : IRS_STATES) {
    const res = await fetch(irsFile(code)), modified = res.headers.get("last-modified") ?? "";
    if (!res.ok || !modified) throw Error("The IRS returned " + res.status + " for " + code);
    if (held.get("IRS:" + code) === modified) { await res.body?.cancel(); continue; }
    let n = 0;
    for await (const r of csv(text(res.body!))) { const o = nonprofit(r, code === "CO"); if (o) { w.add(nonprofitValues(o, modified)); n++; } }
    if (n < 100) throw Error(code + " looks incomplete");
    done.push(`DELETE FROM nonprofits WHERE state = '${code}' AND file_modified <> ${q(modified)};`, state("IRS:" + code, modified, n));
  }
  w.flush();
  if (done.length) run(done.join("\n"));
}
async function charities() {
  for (const registry of registries) {
    const at = new Date().toISOString(), { rows, asOf } = await readRegistry(registry), w = writer("charities", charityColumns, registry.state + " charities");
    for (const c of rows) w.add(charityValues(c, at));
    w.flush();
    run(`DELETE FROM charities WHERE state = '${registry.state}' AND loaded < '${at}';\n` + state("CHARITY:" + registry.state, asOf, rows.length));
  }
}
/** Carries on from where the Worker's nightly backfill stands, and leaves its position after every file. */
async function coloradoRest() {
  const source = colorado(process.env.SOCRATA_APP_TOKEN), at = ask<{ phase: string; cursor_id: string; rows_written: number; backfill_started: string }>("SELECT * FROM sync_state WHERE state = 'CO'")[0]!;
  if (at.phase !== "backfill") return console.log("Colorado is complete");
  let cursor = at.cursor_id, total = at.rows_written;
  for (;;) {
    const w = writer("entities", entityColumns, "CO from " + cursor);
    let last = false;
    for (let i = 0; i < 4 && !last; i++) {
      let page: Awaited<ReturnType<typeof source.backfill>> | undefined;
      for (let tries = 1; !page; tries++) try { page = await source.backfill(cursor, 20_000); } catch (e) { if (tries === 5) throw e; await new Promise((r) => setTimeout(r, tries * 5000)); }
      for (const r of page) { const e = source.toEntity(r); if (e) w.add(entityValues(e)); }
      cursor = page.at(-1)?.entityid ?? cursor; last = page.length < 20_000;
    }
    total += w.written; w.flush();
    // Changes made since the backfill began are pulled next, by the Worker's own nightly run.
    run(last ? `UPDATE sync_state SET phase = 'incremental', high_water = backfill_started, cursor_id = NULL, rows_written = ${total}, last_run = ${q(new Date().toISOString())}, last_error = NULL WHERE state = 'CO';`
      : `UPDATE sync_state SET cursor_id = ${q(cursor)}, rows_written = ${total} WHERE state = 'CO' AND phase = 'backfill';`);
    if (last) return;
  }
}
async function floridaFile(given?: string) {
  let file = given;
  if (!file) {
    const pass = join(dir, "ask.sh");
    writeFileSync(pass, "#!/bin/sh\necho 'PubAccess1845!'\n", { mode: 0o700 });
    execFileSync("sftp", ["-p", "-o", "StrictHostKeyChecking=accept-new", "-o", "PubkeyAuthentication=no", "Public@sftp.floridados.gov:doc/quarterly/Cor/cordata.zip", dir],
      { env: { ...process.env, SSH_ASKPASS: pass, SSH_ASKPASS_REQUIRE: "force", DISPLAY: "none" }, stdio: "inherit" });
    file = join(dir, "cordata.zip");
  }
  // -p keeps the state's own date on the file: that is how old the answer is.
  const at = statSync(file).mtime.toISOString(), size = statSync(file).size, fd = openSync(file, "r");
  const read = (from: number, length: number) => { const b = Buffer.alloc(length); readSync(fd, b, 0, length, from); return b; };
  const tail = read(size - 65_557, 65_557), end = tail.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end < 0) throw Error("The file is not a complete zip.");
  const parts = tail.readUInt16LE(end + 10), central = read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12)), w = writer("entities", entityColumns, "FL");
  for (let i = 0, p = 0; i < parts; i++) {
    const method = central.readUInt16LE(p + 10), length = central.readUInt32LE(p + 20), local = central.readUInt32LE(p + 42);
    if (length === 0xffffffff || local === 0xffffffff) throw Error("The zip has grown past 4 GB, which this reader does not handle.");
    const head = read(local, 30), start = local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    const raw = createReadStream(file, { start, end: start + length - 1 }), lines = createInterface({ input: (method === 8 ? raw.pipe(createInflateRaw()) : raw).setEncoding("latin1"), crlfDelay: Infinity });
    for await (const line of lines) { const e = florida(line, at); if (e) w.add(entityValues(e)); }
    p += 46 + central.readUInt16LE(p + 28) + central.readUInt16LE(p + 30) + central.readUInt16LE(p + 32);
  }
  closeSync(fd);
  // Rows replace what is held as they load. Only a complete file may remove what it no longer lists.
  if (w.written < 2_000_000) throw Error(`Only ${w.written} records were read. The older rows were kept.`);
  w.flush();
  run(`DELETE FROM entities WHERE state = 'FL' AND source_updated <> '${at}';\n` + state("FL", at, w.written));
}

const [what, ...rest] = process.argv.slice(2);
try {
  if (what === "florida") await floridaFile(rest[0]);
  else if (what === "alaska") await register("AK");
  else if (what === "iowa") await register("IA");
  else if (what === "outside") for (const s of rest.length ? rest : ["NY", "OR", "CT"]) await register(s.toUpperCase());
  else if (what === "colorado") await coloradoRest();
  else if (what === "charities") await charities();
  else if (what === "irs") await irs(rest.map((s) => s.toUpperCase()));
  else throw Error("Say what to load: florida, alaska, iowa, outside, colorado, charities or irs.");
  console.log(what + " is loaded");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
