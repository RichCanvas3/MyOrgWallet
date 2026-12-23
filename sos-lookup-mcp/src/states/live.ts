// States whose own public search answers an ordinary request, one integration each: Idaho, Kentucky, New Jersey, Virginia.
// Every read is one lookup a person asked for: a name or a number, never a crawl. Detail pages are opened for at most
// three entries whose name matches exactly.
import { bare, cells, cookies, day, decode, Failed, get, inOrder, join, page, plain, tableRows, type ReadContext } from "./read";
import type { Found, RegisterRow, Wanted } from "./registers";

const details = 3;
const entry = (authority: string, url: string, r: Partial<RegisterRow>): RegisterRow =>
  ({ authority, number: "", name: "", type: "", status: "", city: "", state: "", formed: "", agent: "", people: [], url, ...r });
const query = (w: Wanted) => w.number ?? w.name!.replace(/^the\s+/i, "").trim();
/** Opens the entries whose name is the one asked for. An entry whose detail page fails keeps what the list said. */
async function enrich(rows: RegisterRow[], w: Wanted, open: (r: RegisterRow) => Promise<Partial<RegisterRow>>) {
  const exact = w.number ? rows.slice(0, 1) : rows.filter((r) => bare(r.name) === bare(w.name!)).slice(0, details);
  await Promise.all(exact.map(async (r) => Object.assign(r, await open(r).catch(() => ({})))));
  return rows;
}
/** "LONG BEACH, CA 90802" → its city and state. The street above it is never read. */
const place = (line = "") => { const m = /^([^,\d][^,]*),\s*([A-Z]{2})\b/.exec(line.trim()); return m ? { city: m[1]!.trim(), state: m[2]! } : {}; };

// ── Idaho: the JSON API behind sosbiz.idaho.gov ──────────────────────────────────────────────────────────────────
const ID = "https://sosbiz.idaho.gov";
export async function idaho(ctx: ReadContext, authority: string, w: Wanted): Promise<Found> {
  const res = await get(ctx, ID + "/api/Records/businesssearch", 2_000_000, { method: "POST", headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ SEARCH_VALUE: query(w).replace(/^0+(?=\d)/, ""), STARTS_WITH_YN: !w.number, ACTIVE_ONLY_YN: false }) });
  const body = (await res.json()) as { rows?: Record<string, Record<string, unknown>> };
  if (!body?.rows || typeof body.rows !== "object") throw new Failed("parse_failed");
  const rows = Object.values(body.rows).slice(0, 200).flatMap((r) => {
    const [title = "", type = ""] = Array.isArray(r.TITLE) ? (r.TITLE as string[]) : [], id = String(r.ID ?? "");
    // An assumed business name is a name someone uses, not an organization.
    if (!/^\d+$/.test(id) || /assumed business name|reserv/i.test(type)) return [];
    return [entry(authority, ID + "/search/business", { number: id, name: inOrder(title.replace(/\s*\(\d+\)$/, "")), type, status: String(r.STATUS ?? ""),
      formed: day(String(r.FILING_DATE ?? "")), agent: /^no agent$/i.test(String(r.AGENT ?? "")) ? "" : String(r.AGENT ?? "") })];
  }).filter((r) => !w.number || r.number === w.number.replace(/^0+(?=\d)/, ""));
  await enrich(rows, w, async (r) => {
    const d = (await (await get(ctx, ID + "/api/FilingDetail/business/" + r.number + "/false", 500_000, { headers: { accept: "application/json" } }, 5000)).json()) as { DRAWER_DETAIL_LIST?: { LABEL?: string; VALUE?: string }[] };
    const office = d.DRAWER_DETAIL_LIST?.find((x) => x.LABEL === "Principal Address")?.VALUE ?? "";
    return place(office.split("\n").at(-1));
  });
  return { label: "Idaho Secretary of State", url: ID + "/search/business", rows };
}

// ── Kentucky: a form that needs the hidden fields and session cookie of the page that served it ─────────────────────
const KY = "https://sosbes.sos.ky.gov/BusSearchNProfile/";
function kentuckyProfile(html: string): Partial<RegisterRow> {
  const facts = new Map([...html.matchAll(/class="grid-label">([^<]*)<\/div>\s*<div class="grid-value">([^]*?)<\/div>/g)].map((m) => [plain(m[1]!), m[2]!]));
  const value = (label: string) => plain(facts.get(label) ?? ""), coded = (label: string) => value(label).replace(/^[A-Z]{1,4} - /, "");
  if (!value("Organization Number")) throw new Failed("parse_failed");
  const office = (facts.get("Principal Office") ?? "").split(/<br\s*\/?>/i).map(plain).at(-1) ?? "", city = /^([^,\d][^,]*),\s*([A-Z]{2}),/.exec(office);
  const standing = coded("Standing"), status = coded("Status");
  return { number: value("Organization Number"), name: inOrder(value("Name")), type: join(coded("Company Type"), coded("Profit or Non-Profit") && "(" + coded("Profit or Non-Profit") + ")"),
    status: [status, standing && (/^good$/i.test(standing) ? "Good Standing" : standing + " standing")].filter(Boolean).join(", "),
    formed: day(value("Organization Date") || value("File Date")), agent: plain((facts.get("Registered Agent") ?? "").split(/<br\s*\/?>/i)[0] ?? ""),
    ...(city && { city: city[1]!, state: city[2]! }) };
}
export async function kentucky(ctx: ReadContext, authority: string, w: Wanted): Promise<Found> {
  const url = KY + "Search.aspx", form = await page(ctx, url);
  const fields = new URLSearchParams();
  for (const [tag] of form.html.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = /name="([^"]+)"/.exec(tag)?.[1];
    if (name) fields.set(name, decode(/value="([^"]*)"/.exec(tag)?.[1] ?? ""));
  }
  if (!fields.get("__VIEWSTATE")) throw new Failed("parse_failed");
  fields.set("ctl00$MainContent$ddlSearchBy", "Business Name or Organization Number");
  fields.set("ctl00$MainContent$txtSearch", query(w));
  fields.set("ctl00$MainContent$BSearch", "Search");
  const jar = { cookie: cookies(form.res) };
  const sent = await get(ctx, url, 2_000_000, { method: "POST", headers: { ...jar, "content-type": "application/x-www-form-urlencoded" }, body: fields.toString() }, 8000, true);
  // One match goes straight to its profile.
  const only = sent.status === 302 ? /^\/BusSearchNProfile\/Profile\.aspx\/?\?ctr=(\d+)$/.exec(sent.headers.get("location") ?? "")?.[1] : undefined;
  if (only) {
    const at = KY + "Profile.aspx/?ctr=" + only;
    return { label: "Kentucky Secretary of State", url: at, rows: [entry(authority, at, kentuckyProfile((await page(ctx, at)).html))] };
  }
  const html = await sent.text();
  const rows = tableRows(html).flatMap((r) => {
    const c = cells(r), link = /href="Profile\.aspx\/\?ctr=(\d+)"/.exec(r)?.[1];
    return link && c.length >= 4 ? [entry(authority, KY + "Profile.aspx/?ctr=" + link, { name: inOrder(plain(c[0]!)), number: plain(c[1]!), status: plain(c[2]!).replace(/^[A-Z] - /, ""), type: plain(c[3]!) })] : [];
  }).filter((r) => !w.number || r.number.replace(/^0+/, "") === w.number.replace(/^0+/, ""));
  if (sent.status === 302) throw new Failed("parse_failed");
  if (!rows.length && !/Results? found|no (?:results|records|matches)|not found/i.test(plain(html))) throw new Failed("parse_failed");
  await enrich(rows, w, async (r) => kentuckyProfile((await page(ctx, r.url, {}, 5000)).html));
  return { label: "Kentucky Secretary of State", url, rows };
}

// ── New Jersey: a name search with a request token. It lists the number, city, type and date, and no standing ──────────
const NJ = "https://www.njportal.com/DOR/BusinessNameSearch/Search/BusinessName";
export async function newJersey(ctx: ReadContext, authority: string, w: Wanted): Promise<Found> {
  if (!w.name) throw new Failed("access_required"); // this search has no field for a number
  const form = await page(ctx, NJ), token = /name="__RequestVerificationToken"[^>]*value="([^"]+)"/.exec(form.html)?.[1];
  if (!token) throw new Failed("parse_failed");
  const { html } = await page(ctx, NJ, { method: "POST", headers: { cookie: cookies(form.res), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ BusinessName: query({ name: w.name }), __RequestVerificationToken: token }).toString() });
  if (!/Business Name Search/i.test(html)) throw new Failed("parse_failed");
  const rows = tableRows(html).flatMap((r) => {
    const c = cells(r);
    if (c.length < 5 || !/^\d{10}$/.test(plain(c[1]!))) return [];
    return [entry(authority, NJ, { name: inOrder(plain(c[0]!)), number: plain(c[1]!), city: plain(c[2]!), type: decode(/title="([^"]*)"/.exec(c[3]!)?.[1] ?? "") || plain(c[3]!), formed: day(plain(c[4]!)) })];
  });
  return { label: "New Jersey business records", url: NJ, rows: w.number ? rows.filter((r) => r.number === w.number) : rows };
}

// ── Virginia: the State Corporation Commission's files on data.virginia.gov ─────────────────────────────────────────
const VA = "https://data.virginia.gov/api/3/action/datastore_search";
const virginiaFiles = [
  { id: "9d79f14f-86cd-4ce2-b2da-2df005958e0d", type: "Corporation" },
  { id: "6d55efe1-1784-414a-a38e-ce1f6b4be5fe", type: "Limited liability company" },
];
const virginiaOfficers = "c72f2bcd-13f7-4b10-b9ba-d2c88802661e";
const usState: Record<string, string> = { virginia: "VA", maryland: "MD", "north carolina": "NC", "district of columbia": "DC", "west virginia": "WV", tennessee: "TN", "new york": "NY", pennsylvania: "PA" };
export async function virginia(ctx: ReadContext, authority: string, w: Wanted): Promise<Found> {
  const read = async (id: string, q: object, limit: number) => {
    const url = VA + "?" + new URLSearchParams({ resource_id: id, q: JSON.stringify(q), limit: String(limit) });
    const body = (await (await get(ctx, url, 2_000_000, { headers: { accept: "application/json" } })).json()) as { success?: boolean; result?: { records?: Record<string, unknown>[] } };
    if (!body?.success || !Array.isArray(body.result?.records)) throw new Failed("parse_failed");
    return { url, records: body.result.records.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v ?? "").trim()])) as Record<string, string>) };
  };
  const q = w.number ? { EntityID: w.number } : { Name: bare(w.name!) };
  const files = await Promise.all(virginiaFiles.map(async (f) => ({ ...(await read(f.id, q, 100)), type: f.type })));
  const rows = files.flatMap(({ url, records, type }) => records.filter((r) => r.EntityID && r.Name && (!w.number || r.EntityID === w.number)).map((r) =>
    // The files are from late 2024, so the standing they print is not given as today's.
    entry(authority, url, { number: r.EntityID, name: inOrder(r.Name!), type, city: r.City ?? "", state: usState[(r.State ?? "").toLowerCase()] ?? (/^[A-Z]{2}$/.test(r.State ?? "") ? r.State : ""),
      formed: day(r.IncorpDate), agent: r["RA-Name"] ?? "" })));
  await enrich(rows, w, async (r) => ({ people: (await read(virginiaOfficers, { EntityID: r.number }, 12)).records.filter((o) => o.EntityID === r.number && o.OfficerTitle)
    .map((o) => ({ name: join(o.OfficerFirstName, o.OfficerMiddleName, o.OfficerLastName), role: o.OfficerTitle! })).filter((o) => o.name) }));
  return { label: "Virginia State Corporation Commission · open data, late 2024", url: files[0]!.url, date: "2024-11-14", rows };
}
