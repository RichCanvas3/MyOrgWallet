// Charity lists a person downloaded from a state whose site refuses automated requests. Each state's file has its own
// shape, so each has its own reader. Streets and postal codes in the files are dropped here.
import { execFileSync } from "node:child_process";
import { chmodSync, readFileSync } from "node:fs";
import sevenZip from "7zip-bin";
import readXlsx from "read-excel-file/node";
import { getDocumentProxy } from "unpdf";
import type { Charity } from "../src/states/charities";
import { inOrder } from "../src/states/read";

type Read = { rows: Charity[]; skipped: string[] };
const t = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const day = (y: number | string, m: number | string, d: number | string) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const region = (v: unknown) => /^[A-Za-z]{2}$/.test(t(v)) ? t(v).toUpperCase() : null;

/** "Charity Website Report", named by its date, e.g. "12.14.26 Charity Website Report.xlsx". No EIN. */
async function kansas(path: string): Promise<Read> {
  const date = /(\d{1,2})\.(\d{1,2})\.(\d{2}) Charity/.exec(path);
  if (!date) throw Error("The Kansas file's name should begin with its date, e.g. 12.14.26.");
  const asOf = day("20" + date[3], date[1]!, date[2]!), table = await readXlsx(path) as unknown as unknown[][] | { data: unknown[][] }[];
  const [head, ...body] = (Array.isArray(table[0]) ? table : (table[0] as { data: unknown[][] }).data) as unknown[][];
  const at = Object.fromEntries(["Contactno", "Name", "Status", "City", "State1"].map((c) => [c, head!.map(t).indexOf(c)]));
  if (Object.values(at).some((i) => i < 0)) throw Error("The Kansas file's columns have changed: " + head!.map(t).join(", "));
  const read: Read = { rows: [], skipped: [] };
  for (const r of body) {
    const id = t(r[at.Contactno!]), name = t(r[at.Name!]), status = t(r[at.Status!]);
    if (!/^\d\d-\d{6}$/.test(id) || !name) { read.skipped.push(r.map(t).join(" | ")); continue; }
    read.rows.push({ state: "KS", id, name: inOrder(name), ein: null, register: null, status: status || null, maySolicit: status === "Registered" ? true : null, city: t(r[at.City!]) || null, region: region(r[at.State1!]), asOf });
  }
  return read;
}

/** The PDF prints some letter pairs as one character, which reads back as another letter. */
const letters = (v: string) => v.normalize("NFKC").replace(/Ʃ/g, "tt").replace(/Ɵ/g, "ti").replace(/Ō/g, "ft").replace(/ƫ/g, "tti");
const standing: Record<string, string> = { G: "Good standing", X: "Not in good standing", S: "Reporting requirement suspended" };
/** The Charitable Trusts Unit's printed list: one line each, in columns that start at the same place on every page. No EIN. */
async function newHampshire(path: string): Promise<Read> {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path)));
  const made = /^D:(\d{4})(\d\d)(\d\d)/.exec(t(((await pdf.getMetadata()).info as { CreationDate?: string }).CreationDate));
  if (!made) throw Error("The New Hampshire file does not say when it was made.");
  const asOf = day(made[1]!, made[2]!, made[3]!), starts = [0, 60, 360, 650, 750, 790, 850, 890], read: Read = { rows: [], skipped: [] };
  type Item = { down: number; across: number; text: string };
  // A name that fills its column arrives joined to the street beside it. Cut it at the space nearest the column's edge.
  const columns = (i: Item, width: number): Item[] => {
    const edge = starts[2]! + 5, at = ((edge - i.across) / width) * i.text.length;
    if (i.across >= edge || i.across + width <= edge + 5) return [i];
    const spaces = [...i.text.matchAll(/ /g)].map((m) => m.index), cut = spaces.sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0] ?? Math.round(at);
    return [{ ...i, text: i.text.slice(0, cut) }, { ...i, across: edge, text: i.text.slice(cut) }];
  };
  for (let n = 1; n <= pdf.numPages; n++) {
    // The page is turned on its side: x counts down the page, y across it. Lines are 14 points apart.
    const items = (await (await pdf.getPage(n)).getTextContent()).items.flatMap((i) => "str" in i && i.str.trim() ? columns({ down: i.transform[4] as number, across: i.transform[5] as number, text: i.str }, i.width) : [])
      .filter((i) => i.down > 70 && i.down < 580).sort((a, b) => a.down - b.down);
    const lines: { down: number; cells: string[] }[] = [];
    for (const i of items) {
      if (!lines.length || i.down - lines.at(-1)!.down > 5) lines.push({ down: i.down, cells: starts.map(() => "") });
      lines.at(-1)!.cells[starts.filter((s) => i.across >= s).length - 1] += i.text;
    }
    // A long name fills the lines above. The line with the number is the entry's last.
    let above: string[] = [];
    for (const { cells } of lines) {
      const [id, name, , city, state, zip, status] = cells.map((c) => t(letters(c)));
      if (!id) { if (name) above.push(name); continue; }
      const full = t([...above, name].join(" ")).replace(/^(.{12,}) \1$/, "$1"), code = (status || /\s([A-Z])$/.exec(zip!)?.[1] || "").toUpperCase();
      above = [];
      if (!/^\d+$/.test(id) || !full) { read.skipped.push(cells.map(t).join(" | ")); continue; }
      // A long city or a narrow state can print into the next column: "Wright Patterson AFBOH", "MA 01880". A city with a digit is a street.
      const tail = /^(.*[a-z. ]|.*AFB)([A-Z]{2})$/.exec(city!), where = region(state) ?? tail?.[2] ?? /^([A-Z]{2}) ?\d/.exec(zip!)?.[1] ?? null;
      const town = t(!region(state) && tail ? tail[1] : city);
      read.rows.push({ state: "NH", id, name: inOrder(full), ein: null, register: null, status: code ? standing[code] ?? "Listed with code " + code : null, maySolicit: code === "G" ? true : null, city: /\d|,/.test(town) ? null : town || null, region: where, asOf });
    }
    if (above.length) read.skipped.push("page " + n + ": " + above.join(" "));
  }
  return read;
}

/** "Charity.zip", the database download: one tilde-separated text file of every registered charity, with EINs. */
async function oregon(path: string): Promise<Read> {
  chmodSync(sevenZip.path7za, 0o755);
  const unzip = (...args: string[]) => execFileSync(sevenZip.path7za, [...args, path, "Charity.txt"], { encoding: "utf8", maxBuffer: 100_000_000 });
  const made = /^Modified = (\d{4}-\d\d-\d\d)/m.exec(unzip("l", "-slt"))?.[1], read: Read = { rows: [], skipped: [] };
  if (!made) throw Error("The Oregon file does not say when it was made.");
  const [head, ...body] = unzip("x", "-so").split(/\r?\n/), names = head!.split("~"), width = names.length + 2;
  const at = Object.fromEntries(["RegistrationNumber", "EIN", "Purpose", "Name", "City", "State"].map((c) => [c, names.indexOf(c)]));
  if (Object.values(at).some((i) => i < 0)) throw Error("The Oregon file's columns have changed: " + names.join(", "));
  // A purpose can hold line breaks and tildes. A record starts with its two numbers, and what follows the purpose is counted from the end.
  const records: string[] = [];
  for (const line of body) if (/^\d+~[^~]*~[^~]*~[^~]*~\d*~/.test(line) || !records.length) records.push(line); else records[records.length - 1] += " " + line;
  for (const record of records) {
    const cells = record.split("~"), more = cells.length - width, after = (c: string) => t(cells[at[c]! + more]);
    const id = t(cells[at.RegistrationNumber!]), name = more < 0 ? "" : after("Name"), ein = t(cells[at.EIN!]);
    if (!/^\d+$/.test(id) || !name) { read.skipped.push([id, name, cells.length].join(" | ")); continue; }
    read.rows.push({ state: "OR", id, name: inOrder(name), ein: /^(?!(\d)\1{8})\d{9}$/.test(ein) ? ein : null, register: null, status: "Registered", maySolicit: null, city: after("City") || null, region: region(after("State")), asOf: made });
  }
  return read;
}

export const charityFiles: Record<string, { read: (path: string) => Promise<Read>; least: number }> = {
  KS: { read: kansas, least: 5000 },
  NH: { read: newHampshire, least: 10000 },
  OR: { read: oregon, least: 20000 },
};
