// Charity lists a person downloaded from a state whose site refuses automated requests. Each state's file has its own
// shape, so each has its own reader. Streets and postal codes in the files are dropped here.
import { execFileSync } from "node:child_process";
import { chmodSync, readFileSync, statSync } from "node:fs";
import sevenZip from "7zip-bin";
import { irsFile } from "../src/irs";
import { csv, text } from "../src/states/files";
import { matchKey } from "../src/store";
import readXlsx from "read-excel-file/node";
import { getDocumentProxy } from "unpdf";
import type { Charity } from "../src/states/charities";
import { cells, decode, inOrder, plain, tableRows } from "../src/states/read";
import { usAreas } from "../src/countries";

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

/** The pages of the Secretary of State's yearly report that list charities: what their heading says, and where the columns start. */
const mississippiLists = [
  { heading: /^Registered Charities in Mississippi Financial/, status: "Registered", may: true, name: 308, at: null },
  { heading: /^Exempt Charities in Mississippi Contact/, status: "Exempt from registration", may: null, name: 378, at: { city: 605, state: 725, zip: 775 } },
  { heading: /501 \(c\) Status Not Applied For/, status: "Registered · 501(c)(3) not applied for", may: null, name: 396, at: { city: 676, state: 772, zip: 822 } },
  { heading: /^Expired Charities/, status: "Registration expired", may: null, name: 396, at: { city: 628, state: 712, zip: 756 } },
];
/** The yearly "Report on Charitable Organizations" PDF. It prints no number for a charity, so its name and city stand in for one. */
async function mississippi(path: string): Promise<Read> {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path))), read: Read = { rows: [], skipped: [] };
  const year = /(\d{4})/.exec(t(((await pdf.getMetadata()).info as { CreationDate?: string }).CreationDate))?.[1];
  if (!year) throw Error("The Mississippi file does not say when it was made.");
  type Line = { down: number; text: string; end: number };
  const web = /^(https?:|www\.)|^\S+\.(org|com|net|edu|us|info|gov|ms|church)\b|@/i, street = /^(\d+\S* \S|[NSEW]\d|Post Office|P\.? ?O\.? |One |c\/o|Suite |Ste\.? )/i, cityLine = /^(.*?),* ([A-Z]{2}) +\d{5}[\d-]*$/;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n), height = page.getViewport({ scale: 1 }).height;
    const items = (await page.getTextContent()).items.flatMap((i) => "str" in i && i.str.trim() ? [{ across: i.transform[4] as number, down: height - (i.transform[5] as number), text: i.str, width: i.width }] : [])
      .sort((a, b) => a.down - b.down || a.across - b.across);
    const heading = t(items.filter((i) => i.down < 62).map((i) => i.text).join(" ")), list = mississippiLists.find((l) => l.heading.test(heading));
    if (!list) { page.cleanup(); continue; }
    const top = Math.max(...items.filter((i) => /^(Organization|Expenses)$/.test(i.text.trim())).map((i) => i.down)) + 4;
    const column = (from: number, to: number) => {
      const lines: Line[] = [];
      for (const i of items) if (i.down > top && i.across >= from && i.across < to) {
        const last = lines.at(-1);
        if (last && i.down - last.down < 4) { last.text += (i.across - last.end > 1.5 ? " " : "") + i.text; last.end = i.across + i.width; } else lines.push({ down: i.down, text: i.text, end: i.across + i.width });
      }
      return lines.map((l) => ({ ...l, text: t(l.text) }));
    };
    const first = column(36, list.name - 4), states = column(list.at?.state ?? 304, list.at?.zip ?? 340).filter((l) => /^[A-Z]{2}$/.test(l.text));
    const cities = list.at ? column(list.at.city, list.at.state) : [];
    states.forEach((entry, k) => {
      const until = (states[k + 1]?.down ?? Infinity) - 4, inside = (l: Line) => l.down > entry.down - 4 && l.down < until;
      const lines = first.filter(inside), place = list.at ? null : lines.map((l) => cityLine.exec(l.text)).find(Boolean);
      // Below the name come its website and, where there is no address column, its street. There, a line belongs to the
      // name only when its first word would not have fitted on the line before.
      let name = lines[0]?.text ?? "";
      for (let i = 1; i < lines.length && i < 5; i++) {
        const before = lines[i - 1]!, next = lines[i]!, word = next.text.split(" ")[0]!.length * ((before.end - 42) / before.text.length);
        if (web.test(next.text) || (!list.at && (cityLine.test(next.text) || street.test(next.text) || before.end + word + 2 < list.name - 8))) break;
        name += " " + next.text;
      }
      const city = place ? place[1]! : t(cities.filter(inside).map((l) => l.text).join(" ")), where = place?.[2] ?? entry.text;
      if (!name || /^(https?:|www\.)|@/i.test(name) || (!list.at && street.test(name) && lines.findIndex((l) => cityLine.test(l.text)) === 1)) { read.skipped.push(`page ${n}: ${name || "no name"} | ${city}`); return; }
      const town = /\d|[,@]./.test(city) ? "" : city.replace(/,$/, "");
      read.rows.push({ state: "MS", id: "NAME:" + matchKey(name) + (town && ":" + town.toUpperCase()), name: inOrder(name), ein: null, register: null, status: list.status, maySolicit: list.may, city: town || null, region: region(where), asOf: year + "-09-30" });
    });
    page.cleanup();
  }
  return read;
}

/** "Current Non-Profit Entities Filing IRS Tax Form 990 with the Attorney General": a numbered table. No EIN. */
async function kentucky(path: string): Promise<Read> {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path))), read: Read = { rows: [], skipped: [] };
  const starts = { id: 0, name: 70, dba: 246, money: 380, year: 562, street: 610, city: 848, state: 920, zip: 970 }, columns = Object.entries(starts).reverse() as [keyof typeof starts, number][];
  type Entry = Record<keyof typeof starts, string>;
  let asOf = "";
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n), height = page.getViewport({ scale: 1 }).height;
    const items = (await page.getTextContent()).items.flatMap((i) => "str" in i && i.str.trim() ? [{ across: i.transform[4] as number, down: height - (i.transform[5] as number), text: i.str }] : [])
      .sort((a, b) => Math.abs(a.down - b.down) < 4 ? a.across - b.across : a.down - b.down);
    const made = /Updated:\s*(\d\d)\/(\d\d)\/(\d{4})/.exec(items.map((i) => i.text).join(" "));
    if (made) asOf = day(made[3]!, made[1]!, made[2]!);
    const top = items.find((i) => t(i.text) === "Filed")?.down, entries: Entry[] = [];
    if (!asOf || top === undefined) throw Error("The Kentucky file's pages have changed.");
    for (const i of items) {
      if (i.down < top + 4 || /^Page \d+ of \d+$/.test(t(i.text))) continue;
      const column = columns.find(([, start]) => i.across >= start)![0];
      if (column === "id") entries.push(Object.fromEntries(columns.map(([c]) => [c, ""])) as Entry);
      const entry = entries.at(-1);
      if (entry) entry[column] += " " + i.text; else read.skipped.push(`page ${n}: ${i.text}`);
    }
    for (const e of entries) {
      // A long city is cut by its column: "WILLIAMSTOW N".
      const id = t(e.id), name = t(e.name).replace(/,? c\/o .*$/i, ""), year = t(e.year), city = t(e.city).replace(/,$/, "").replace(/^(\S{9,}) (\S{1,2})$/, "$1$2");
      if (!/^\d+$/.test(id) || !name) { read.skipped.push(`page ${n}: ${id} | ${name}`); continue; }
      read.rows.push({ state: "KY", id, name: inOrder(name), ein: null, register: null, status: /^\d{4}$/.test(year) ? "Last filed " + year : null, maySolicit: null, city: /\d|,/.test(city) ? null : city || null, region: region(t(e.state)), asOf });
    }
    page.cleanup();
  }
  return read;
}

/** "Gaming Organization Current Licensed Report": nonprofits licensed to run charitable gaming. Not the state's full charity list. */
async function northDakota(path: string): Promise<Read> {
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(path))), read: Read = { rows: [], skipped: [] };
  // The street runs straight into the town, so the town is the longest one the IRS list knows that the address ends with.
  const res = await fetch(irsFile("ND")), towns = new Set<string>();
  if (!res.ok) throw Error("The IRS returned " + res.status + " for ND, whose towns this file needs.");
  for await (const r of csv(text(res.body!))) if (r.CITY) towns.add(t(r.CITY).toUpperCase());
  const longest = [...towns].sort((a, b) => b.length - a.length);
  let asOf = "";
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n), height = page.getViewport({ scale: 1 }).height;
    const items = (await page.getTextContent()).items.flatMap((i) => "str" in i && i.str.trim() ? [{ across: i.transform[4] as number, down: height - (i.transform[5] as number), text: t(i.str) }] : [])
      .sort((a, b) => Math.abs(a.down - b.down) < 3 ? a.across - b.across : a.down - b.down);
    const made = /current as of (\d+)\/(\d+)\/(\d{4})/.exec(items.map((i) => i.text).join(" "));
    if (made) asOf = day(made[3]!, made[1]!.padStart(2, "0"), made[2]!.padStart(2, "0"));
    if (!asOf) throw Error("The North Dakota file does not say when it was made.");
    const numbers = items.filter((i) => i.across < 90 && /^G\d{4}$/.test(i.text));
    numbers.forEach((g, k) => {
      const until = (numbers[k + 1]?.down ?? Infinity) - 3, column = (from: number, to: number) => items.filter((i) => i.across >= from && i.across < to && i.down > g.down - 3 && i.down < until).map((i) => i.text);
      const name = t(column(95, 350).join(" ")), address = " " + t(column(350, 545).join(" ").split(/, ?ND\b/)[0]).toUpperCase(), town = longest.find((c) => address.endsWith(" " + c));
      if (!name) { read.skipped.push(`page ${n}: ${g.text}`); return; }
      read.rows.push({ state: "ND", id: g.text, name, ein: null, register: null, status: "Licensed for charitable gaming", maySolicit: null, city: town ?? null, region: "ND", asOf });
    });
    page.cleanup();
  }
  return read;
}

const months = "January February March April May June July August September October November December".split(" ");
/** The Attorney General's report on annual filings: every charitable trust and organization, with an EIN and a cause but no town. */
async function ohio(path: string): Promise<Read> {
  const table = await readXlsx(path) as unknown as unknown[][] | { data: unknown[][] }[], rows = (Array.isArray(table[0]) ? table : (table[0] as { data: unknown[][] }).data) as unknown[][];
  const top = rows.findIndex((r) => t(r[0]) === "EIN"), made = /as of (\w+) (\d+), (\d{4})/.exec(rows.slice(0, top).flat().map(t).join(" "));
  if (top < 0 || !made || !months.includes(made[1]!)) throw Error("The Ohio file's first rows have changed.");
  const at = Object.fromEntries(["EIN", "Organization Name", "Purpose Category", "Registration Required, Not Required, or Exempt"].map((c) => [c, rows[top]!.map(t).indexOf(c)])), read: Read = { rows: [], skipped: [] };
  if (Object.values(at).some((i) => i < 0)) throw Error("The Ohio file's columns have changed: " + rows[top]!.map(t).join(", "));
  const asOf = day(made[3]!, months.indexOf(made[1]!) + 1, made[2]!.padStart(2, "0"));
  for (const r of rows.slice(top + 1)) {
    const ein = t(r[at.EIN!]).replace(/\D/g, ""), name = t(r[at["Organization Name"]!]), status = t(r[at["Registration Required, Not Required, or Exempt"]!]);
    if (!r.some((c) => t(c))) continue;
    if (!/^\d{9}$/.test(ein) || !name) { read.skipped.push(r.slice(0, 4).map(t).join(" | ")); continue; }
    // Whether it must file says nothing about whether it may ask for donations.
    read.rows.push({ state: "OH", id: "EIN:" + ein, name: inOrder(name), ein, register: null, status: status || null, maySolicit: status === "Dissolved" ? false : null, city: null, region: null, asOf, cause: /^([A-Y]) /.exec(t(r[at["Purpose Category"]!]))?.[1] ?? null });
  }
  return read;
}
const lines = (path: string) => readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as unknown);
const places = Object.fromEntries(Object.entries(usAreas).map(([code, name]) => [name.toUpperCase(), code]));
/** What scripts/crawl-charities.ts read from OneStop: one entry for each year a charity reported. The latest year is kept. */
async function maryland(path: string): Promise<Read> {
  const read: Read = { rows: [], skipped: [] }, newest = new Map<string, number>(), asOf = fileDay(path);
  for (const e of lines(path) as { name: string; c: unknown[] }[]) {
    const said = Object.fromEntries(e.c.flatMap((v) => [...String(v).matchAll(/<strong>([^<]+):<\/strong>\s*<var>([^<]*)<\/var>/g)].map((m) => [m[1]!.trim(), t(decode(m[2]!))])));
    const id = said["Charity ID"] ?? "", name = t(e.name), status = said["Registration Status"] ?? "", year = Number(said["Year Represented"]) || 0, ein = (said["Charity EIN"] ?? "").replace(/\D/g, "");
    if (!/^\d+$/.test(id) || !name) { read.skipped.push(id + " | " + name); continue; }
    if ((newest.get(id) ?? -1) > year) continue;
    newest.set(id, year);
    // "4825 Cordell Avenue, Suite 204, Bethesda, Maryland, 20814": only the town and state are kept.
    const address = (said["Charity Address"] ?? "").split(",").map(t), full = address.length >= 4;
    read.rows.unshift({ state: "MD", id, name: inOrder(name), ein: /^\d{9}$/.test(ein) ? ein : null, register: null, status: status || null, maySolicit: status === "Current" ? true : null,
      city: full ? address.at(-3) || null : null, region: full ? places[address.at(-2)!.toUpperCase()] ?? region(address.at(-2)) : null, asOf });
  }
  // The load keeps the first row it meets for a number, and newer years were put first.
  return read;
}
/** What scripts/crawl-charities.ts read from the online charities search. Fundraising companies are in the same search and are not charities. */
async function westVirginia(path: string): Promise<Read> {
  const read: Read = { rows: [], skipped: [] }, asOf = fileDay(path);
  for (const [id = "", name = "", address = "", kind, status = ""] of lines(path) as string[][]) {
    if (kind !== "Charitable Organizations") continue;
    if (!/^[A-Z]?\d+$/.test(id) || !t(name)) { read.skipped.push(id + " | " + name); continue; }
    const parts = address.split(",").map(t), us = /^USA?$/.test(parts.at(-1) ?? "") && parts.length >= 4;
    read.rows.push({ state: "WV", id, name: inOrder(t(name)), ein: null, register: null, status: status || null, maySolicit: /^(Active|Exempt)$/.test(status) ? true : /^(Closed|Canceled)$/.test(status) ? false : null, city: us ? parts.at(-4) || null : null, region: us ? region(parts.at(-3)) : null, asOf });
  }
  return read;
}
/** The registry's page of charities that use paid fundraisers, saved as HTML: a name and the date it is registered through. */
async function louisiana(path: string): Promise<Read> {
  const read: Read = { rows: [], skipped: [] }, asOf = fileDay(path);
  for (const tr of tableRows(readFileSync(path, "utf8"))) {
    const [name = "", through = ""] = cells(tr).map(plain), d = /^(\d+)\/(\d+)\/(\d{4})$/.exec(through);
    if (!name) continue;
    if (!d) { read.skipped.push(name); continue; }
    const until = day(d[3]!, d[1]!, d[2]!.padStart(2, "0"));
    read.rows.push({ state: "LA", id: "NAME:" + matchKey(name), name: inOrder(name), ein: null, register: null, status: "Registered through " + until, maySolicit: until >= asOf || null, city: null, region: null, asOf });
  }
  return read;
}
/** What the Attorney General's public filing search answered, one JSON record a line. It prints no town. */
async function massachusetts(path: string): Promise<Read> {
  const read: Read = { rows: [], skipped: [] }, asOf = fileDay(path);
  for (const r of lines(path) as Record<string, string | boolean | undefined>[]) {
    const id = t(r.AGO_Charity_Number__c), name = t(r.Organization_Name__c), said = t(r.Charity_Status__c), application = t(r.Application_Status__c), ein = t(r.Employer_Idendification_Number_EIN__c).replace(/\D/g, "");
    // The office marks some records as not for the public, and closes those entered twice or refused.
    if (r.Show_Record_to_Public__c !== true || application === "Rejected" || /^(Closed-Duplicate|Not a Charity)$/.test(said) || /REFER TO AG/i.test(name)) continue;
    if (!/^\d+$/.test(id) || !name) { read.skipped.push(id + " | " + name); continue; }
    // "In-Progress" is the office's word for nearly every charity it accepted, so whether it was accepted says more.
    const status = said && said !== "In-Progress" ? said.replace("Deacivated", "deactivated") : application === "Accepted" ? "Registration accepted" : application;
    read.rows.push({ state: "MA", id, name: inOrder(name), ein: /^\d{9}$/.test(ein) && !/^(\d)\1{8}$/.test(ein) ? ein : null, register: null, status: status || null, maySolicit: /^(Dissolved|Merged, Closed|Trust Terminated)$/.test(said) ? false : null, city: null, region: null, asOf });
  }
  return read;
}
/** What the state's charity search answered, one JSON record a line. Paid fundraisers are in the same search and are not charities. */
async function washington(path: string): Promise<Read> {
  const read: Read = { rows: [], skipped: [] }, asOf = fileDay(path);
  for (const r of lines(path) as Record<string, string | null>[]) {
    const id = t(r.id), name = t(r.name), ein = t(r.ein).replace(/\D/g, ""), ubi = t(r.ubi).replace(/\D/g, ""), status = t(r.status);
    if (!/^(Charity|Trust)/i.test(t(r.type))) continue;
    if (!/^\d+$/.test(id) || !name) { read.skipped.push(id + " | " + name); continue; }
    read.rows.push({ state: "WA", id, name: inOrder(name), ein: /^\d{9}$/.test(ein) && !/^(\d)\1{8}$/.test(ein) ? ein : null, register: /^\d{9}$/.test(ubi) && !/^0+$/.test(ubi) ? ubi : null, status: status || null,
      maySolicit: status === "Active" ? true : /^(Closed|Involuntarily Closed|Merged)$/.test(status) ? false : null, city: t(r.city) || null, region: region(r.state), asOf });
  }
  return read;
}
const fileDay = (path: string) => statSync(path).mtime.toISOString().slice(0, 10);

export const charityFiles: Record<string, { read: (path: string) => Promise<Read>; least: number }> = {
  KS: { read: kansas, least: 5000 },
  KY: { read: kentucky, least: 5000 },
  LA: { read: louisiana, least: 300 },
  MA: { read: massachusetts, least: 40000 },
  MD: { read: maryland, least: 15000 },
  MS: { read: mississippi, least: 10000 },
  ND: { read: northDakota, least: 200 },
  NH: { read: newHampshire, least: 10000 },
  OH: { read: ohio, least: 80000 },
  OR: { read: oregon, least: 20000 },
  WA: { read: washington, least: 15000 },
  WV: { read: westVirginia, least: 8000 },
};
