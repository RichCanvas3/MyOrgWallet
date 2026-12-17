// Faith places and websites from files on this machine: Overture's map data (overture-places.sql), the federal survey of
// private schools, and the IRS's list of small nonprofits' yearly notices. What each file says about streets, phones and
// people is never read into a row.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { causeOf, traditionOf } from "../src/classify";
import { usAreas } from "../src/countries";
import { csv } from "../src/states/files";
import { insertMany } from "../src/states/nonprofits";
import { inOrder } from "../src/states/read";
import { matchKey, saveSync } from "../src/store";
import { domainOf, storeWebsites, website, type Website } from "../src/websites";

type Said = (n: number) => void;
/** Overture's categories that name a tradition. The rest are only "Christian", so the name is asked first. */
const mapped: [RegExp, string][] = [[/^baptist/, "baptist"], [/^roman_catholic/, "catholic"], [/^pentecostal/, "pentecostal"], [/^anglican/, "episcopal"], [/^methodist/, "methodist"], [/^lutheran/, "lutheran"], [/orthodox|^armenian/, "orthodox"], [/^jehovah/, "jehovahs-witnesses"],
  [/^jewish/, "jewish"], [/^muslim/, "muslim"], [/^buddhist/, "buddhist"], [/^hindu/, "hindu"], [/^sikh/, "sikh"]];
export function faithOf(name: string, category: string): string | null {
  const said = mapped.find(([c]) => c.test(category))?.[1], read = traditionOf(name);
  // A name that says more than the map is believed, unless the two name different things: then the map's is kept.
  if (said) return said;
  return read ?? (/christian|protestant/.test(category) ? "christian" : null);
}
/** The school survey's orientation codes, from its codebook. */
const orientation: Record<string, string> = { 1: "catholic", 2: "methodist", 3: "mennonite-brethren", 4: "pentecostal", 5: "baptist", 6: "mennonite-brethren", 7: "reformed", 8: "christian", 9: "church-of-christ", 10: "pentecostal", 11: "pentecostal", 12: "nazarene", 13: "church-of-christ", 14: "episcopal", 15: "quaker", 16: "orthodox", 17: "muslim", 18: "jewish", 19: "latter-day-saints", 20: "lutheran", 21: "lutheran", 22: "lutheran", 23: "lutheran", 24: "mennonite-brethren", 25: "methodist", 26: "pentecostal", 27: "presbyterian", 28: "adventist" };
type Place = { id: string; state: string; name: string; faith: string | null; place: string; city: string | null; asOf: string; website?: string | null };

async function* overture(path: string): AsyncGenerator<Place> {
  for await (const r of csv(createReadStream(path, "utf8") as AsyncIterable<string>)) {
    const state = r.state?.trim().toUpperCase() ?? "";
    // A shop that sells to churches is not one, and a place with no state cannot be listed.
    if (!Object.hasOwn(usAreas, state) || /supply_store/.test(r.category!) || !r.name?.trim()) continue;
    yield { id: "overture:" + r.id, state, name: r.name, faith: faithOf(r.name, r.category!), place: /place_of_worship|shrine|landmark/.test(r.category + " " + r.basic) ? "place-of-worship" : "religious-organization", city: r.city?.trim() || null, asOf: r.release!.slice(0, 10), website: r.website };
  }
}
async function* schools(path: string): AsyncGenerator<Place> {
  for await (const r of csv(createReadStream(path, "latin1") as AsyncIterable<string>)) {
    // RELIG 3 is a school with no religious orientation.
    if (!/^[12]$/.test(r.RELIG?.trim() ?? "") || !r.PPIN || !r.PINST || !Object.hasOwn(usAreas, r.PSTABB!.trim())) continue;
    yield { id: "nces:" + r.PPIN.trim(), state: r.PSTABB!.trim(), name: r.PINST, faith: orientation[r.ORIENT!.trim()] ?? traditionOf(r.PINST), place: "religious-school", city: r.PCITY?.trim() || null, asOf: "2024-06-30" };
  }
}
const columns = "id, state, name, match_key, faith, place, city, ein, as_of, loaded";
export async function faithPlaces(db: D1Database, places: string, survey: string, said: Said) {
  const at = new Date().toISOString(); let batch: Place[] = [], n = 0, linked = 0, sites = 0;
  const flush = async () => {
    // The IRS organization with this name in this town, when there is only one.
    const { results } = await db.prepare(`SELECT j.key AS i, min(n.ein) AS ein FROM json_each(?) j CROSS JOIN nonprofits n INDEXED BY nonprofits_match ON n.state = j.value ->> 0 AND n.match_key = j.value ->> 1
      WHERE n.city = j.value ->> 2 GROUP BY 1 HAVING count(*) = 1`).bind(JSON.stringify(batch.map((p) => [p.state, matchKey(p.name), p.city?.toUpperCase() ?? ""]))).all<{ i: number; ein: string }>();
    const eins = new Map(results.map((r) => [r.i, r.ein]));
    const web = batch.flatMap((p, i) => [p.id, ...(eins.has(i) ? ["ein:" + eins.get(i)] : [])].flatMap((owner) => website(owner, p.website, "Overture Maps") ?? []));
    await db.batch([insertMany(db, "faith_places", columns, batch.map((p, i) => [p.id, p.state, inOrder(p.name), matchKey(p.name) || p.name, p.faith, p.place, p.city, eins.get(i) ?? null, p.asOf, at])), ...(web.length ? [storeWebsites(db, web)] : [])]);
    n += batch.length; linked += eins.size; sites += web.length; batch = []; said(n);
  };
  for (const from of [overture(places), schools(survey)]) for await (const p of from) if (batch.push(p) >= 1000) await flush();
  if (batch.length) await flush();
  if (n < 300_000) throw Error("Only " + n + " places were read. The older rows were kept.");
  await db.prepare("DELETE FROM faith_places WHERE loaded < ? AND id NOT LIKE 'church:%'").bind(at).run();
  await saveSync(db, { state: "FAITH:PLACES", phase: "incremental", backfill_started: null, cursor_id: null, high_water: at, rows_written: n, last_run: at, last_error: null });
  console.log({ places: n, linkedToIrs: linked, websites: sites });
}

/** `postcards`: the IRS's 990-N text file. EIN, year and website are the only fields used, and only for organizations listed. */
export async function websiteFile(db: D1Database, what: string, path: string, said: Said) {
  if (what !== "postcards") throw Error("Say what the file is: postcards.");
  const newest = new Map<string, [number, string]>();
  for await (const line of createInterface({ input: createReadStream(path, "latin1"), crlfDelay: Infinity })) {
    const f = line.split("|"), ein = f[0]!, year = Number(f[1]), site = f[7]?.trim() ?? "";
    if (/^\d{9}$/.test(ein) && domainOf(site) && (newest.get(ein)?.[0] ?? 0) < year) newest.set(ein, [year, site]);
  }
  const all = [...newest]; let kept = 0;
  for (let i = 0; i < all.length; i += 2000) {
    const part = all.slice(i, i + 2000), { results } = await db.prepare("SELECT n.ein FROM json_each(?) j CROSS JOIN nonprofits n ON n.ein = j.value").bind(JSON.stringify(part.map(([ein]) => ein))).all<{ ein: string }>(), listed = new Set(results.map((r) => r.ein));
    const rows: Website[] = part.flatMap(([ein, [, site]]) => listed.has(ein) ? website("ein:" + ein, site, "IRS Form 990-N") ?? [] : []);
    if (rows.length) await storeWebsites(db, rows).run();
    kept += rows.length; said(i + part.length);
  }
  console.log({ websites: kept });
}

const month = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" "), dated = (v?: string) => { const m = /^(\d\d)-([A-Z]{3})-(\d{4})$/.exec(v?.trim() ?? ""); return m ? `${m[3]}-${String(month.indexOf(m[2]!) + 1).padStart(2, "0")}-${m[1]}` : null; };
/** The IRS's list of exemptions it ended, without those it gave back or lists as exempt again. The street is not kept. */
export async function revokedFile(db: D1Database, path: string, said: Said) {
  const at = new Date().toISOString(), newest = new Map<string, unknown[]>();
  for await (const line of createInterface({ input: createReadStream(path, "latin1"), crlfDelay: Infinity })) {
    const [ein = "", name = "", dba, , city, state = "", , country, subsection, revoked, , back] = line.split("|").map((v) => v.trim());
    if (!/^\d{9}$/.test(ein) || !name || country !== "US" || !Object.hasOwn(usAreas, state)) continue;
    if (back) { newest.delete(ein); continue; }
    newest.set(ein, [ein, name, matchKey(name) || name, dba || null, city || null, state, subsection || null, causeOf(name), traditionOf(name), dated(revoked), at.slice(0, 10), at]);
  }
  if (newest.size < 800_000) throw Error("Only " + newest.size + " organizations were read");
  const all = [...newest.values()]; let kept = 0;
  for (let i = 0; i < all.length; i += 2000) {
    const part = all.slice(i, i + 2000), { results } = await db.prepare("SELECT n.ein FROM json_each(?) j CROSS JOIN nonprofits n ON n.ein = j.value").bind(JSON.stringify(part.map((r) => r[0]))).all<{ ein: string }>(), exempt = new Set(results.map((r) => r.ein));
    const rows = part.filter((r) => !exempt.has(r[0] as string));
    if (rows.length) await insertMany(db, "revocations", "ein, name, match_key, dba, city, state, subsection, cause, faith, revoked, as_of, loaded", rows).run();
    kept += rows.length; said(i + part.length);
  }
  await db.prepare("DELETE FROM revocations WHERE loaded < ?").bind(at).run();
  await saveSync(db, { state: "REVOKED:ALL", phase: "incremental", backfill_started: null, cursor_id: null, high_water: at, rows_written: kept, last_run: at, last_error: null });
  console.log({ revoked: kept });
}
