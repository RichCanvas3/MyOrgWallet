// State charity registries read live, for states whose business register refuses automation. Each answers an ordinary
// search by name, and three print the EIN. What they say is standing with the charity registry, in its own words.
//
// Looked at on 2026-12-16 and left out: Michigan and Hawaii (their terms forbid automated access), Illinois, Alabama,
// Georgia, Mississippi, Kansas, Washington, Tennessee, North Carolina, New Mexico, Oklahoma, Wisconsin, Rhode Island,
// Nevada and New Hampshire (CAPTCHA, bot check or refusal), Maine (robots.txt), West Virginia (24 seconds a search).
import { matchKey } from "../store";
import type { CharityRow } from "./charities";
import { bare, cells, cookies, day, decode, Failed, get, inOrder, page, plain, tableRows, type ReadContext } from "./read";

const digits = (v?: string) => { const d = (v ?? "").replace(/\D/g, ""); return /^\d{9}$/.test(d) && !/^(\d)\1{8}$/.test(d) ? d : ""; };
const row = (registry: string, url: string, r: Partial<CharityRow> & { name: string }): CharityRow =>
  ({ registry, number: "", ein: "", registerNumber: "", status: "", maySolicit: null, city: "", state: "", asOf: "", url, ...r, name: inOrder(r.name) });
const form = (fields: Record<string, string>, cookie = ""): RequestInit =>
  ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie && { cookie }) }, body: new URLSearchParams(fields).toString() });

const MD = "https://onestop.md.gov/list_views/62f3e1797f7e3200016a3dab";
const mdField = { name: "2b66e151-641c-474f-af94-7954e5c3443a", ein: "a87e8739-62de-600d-728c-6300bf865f9e" };
async function maryland(ctx: ReadContext, name: string, ein: string): Promise<CharityRow[]> {
  const params = new URLSearchParams({ ["filter[" + (ein ? mdField.ein : mdField.name) + "]"]: ein ? ein.slice(0, 2) + "-" + ein.slice(2) : name });
  const body = (await (await get(ctx, MD + "/entries?" + params, 2_000_000, { headers: { accept: "application/json" } }, 5000)).json()) as { total_count?: number; entries?: Record<string, any>[] };
  // A filter the site does not know is ignored, and the whole registry comes back.
  if (!Array.isArray(body.entries) || Number(body.total_count) > 5000) throw new Failed("parse_failed");
  return body.entries.map((e) => {
    const said = Object.fromEntries(Object.values((e.view_data?.content_element_data ?? {}) as Record<string, string>).flatMap((v) => [...String(v).matchAll(/<strong>([^<]+):<\/strong>\s*<var>([^<]*)<\/var>/g)].map((m) => [m[1]!.trim(), decode(m[2]!).trim()])));
    // "4825 Cordell Avenue, Suite 204, Bethesda, Maryland, 20814": the street is dropped here.
    const address = (said["Charity Address"] ?? "").split(",").map((p: string) => p.trim());
    const status = said["Registration Status"] ?? "";
    return row("Maryland Secretary of State, Charities", MD, { name: String(e["f_aedd5545-808f-4725-9b1d-5fa61e994a75"] ?? ""), number: said["Charity ID"] ?? "", ein: digits(said["Charity EIN"]), status, maySolicit: status === "Current" ? true : null, city: address.length >= 4 ? address.at(-3)! : "", state: address.length >= 4 && address.at(-2) === "Maryland" ? "MD" : "" });
  });
}

const MN = "https://www.ag.state.mn.us/Charity/Search/";
async function minnesota(ctx: ReadContext, name: string, ein: string): Promise<CharityRow[]> {
  const { html } = await page(ctx, MN + "Results.asp", form({ txtOrg: ein ? "" : name, txtEIN: ein, txtCity: "", sltState: "", cmdSearch: "Search" }), 5000);
  if (!/txtOrg|Conduct New Search|Search Results/i.test(html)) throw new Failed("parse_failed");
  const label = "Minnesota Attorney General, Charities";
  const found = tableRows(html).flatMap((tr) => {
    const id = /CHR_GeneralInfo\.asp\?FederalID=(\d{9})/.exec(tr)?.[1], td = cells(tr);
    if (!id) return [];
    const place = /^(.+?),\s*([A-Z]{2})$/.exec(plain(td[3] ?? ""));
    return [row(label, MN + "CHR_GeneralInfo.asp?FederalID=" + id + "&Yr=CURR&cmdSearch=View", { name: plain(td[1] ?? ""), ein: digits(id), city: place?.[1] ?? "", state: place?.[2] ?? "" })];
  });
  // Standing is on the detail page. Only the entries that can be the answer are opened.
  return Promise.all(found.filter((r) => ein || matchKey(r.name) === matchKey(name)).slice(0, 2).map(async (r) => {
    const detail = await page(ctx, r.url, {}, 5000).catch(() => null);
    return { ...r, status: detail ? plain(/<strong>Status<\/strong><\/td>\s*<td[^>]*>([^]*?)<\/td>/i.exec(detail.html)?.[1] ?? "") : "" };
  }));
}

const OH = "https://charitableregistration.ohioago.gov/Charities/ResearchCharities";
async function ohio(ctx: ReadContext, name: string, ein: string): Promise<CharityRow[]> {
  const { html } = await page(ctx, OH, form({ OrgNameOrDBAName: ein ? "" : name, OrgNameFilterCriteria: "1", EIN: ein && ein.slice(0, 2) + "-" + ein.slice(2), EINFilterCriteria: "3", City: "", StateCode: "" }), 5000);
  if (!/frmResearchCharities/.test(html)) throw new Failed("parse_failed");
  return tableRows(html).map(cells).filter((td) => td.length >= 10).map((td) => {
    const complies = plain(td[8]!), state = plain(td[5]!);
    return row("Ohio Attorney General, Charities", OH, { name: plain(td[0]!), ein: digits(plain(td[2]!)), city: plain(td[4]!), state: state === "Ohio" ? "OH" : "", status: complies === "Yes" ? "In compliance" : complies === "No" ? "Not in compliance" : "" });
  });
}

const SC = "https://search.scsos.com/charities";
const hidden = (html: string) => Object.fromEntries([...html.matchAll(/<input[^>]*type="hidden"[^>]*>/gi)].map((m) => [decode(/name="([^"]*)"/.exec(m[0])?.[1] ?? ""), decode(/value="([^"]*)"/.exec(m[0])?.[1] ?? "")]).filter(([n]) => n));
async function southCarolina(ctx: ReadContext, name: string): Promise<CharityRow[]> {
  const M = "ctl00$MainContent$", first = await page(ctx, SC, {}, 5000), cookie = cookies(first.res), begins = { [M + "dd_CharitySearchOperator"]: "BeginsWith" };
  const list = await page(ctx, SC, form({ ...hidden(first.html), ...begins, [M + "txt_CharitySearchName"]: name, [M + "butt_Search"]: "Search" }, cookie), 5000);
  const found = [...list.html.matchAll(/CharityInfo\('?(\d+)'?\)"?[^>]*>([^<]+)</g)].filter((m) => matchKey(decode(m[2]!)) === matchKey(name)).slice(0, 2);
  const at = (html: string, id: string) => plain(new RegExp('id="MainContent_' + id + '"[^>]*>([^]*?)</span>').exec(html)?.[1] ?? "");
  return Promise.all(found.map(async (m) => {
    const { html } = await page(ctx, SC, form({ ...hidden(list.html), ...begins, [M + "Hidden_CharityID"]: m[1]!, [M + "hButt_GetCharityDetail"]: "Get Charity Detail" }, cookie), 5000);
    const place = /^(.+?),\s*([A-Z]{2})\b/.exec(at(html, "lblCharity_Contact_Address2")), status = at(html, "lblCharityDetail_Status").split(/\.(?:\s|$)/)[0]!.trim();
    return row("South Carolina Secretary of State, Charities", SC, { name: at(html, "lbl_CharityName") || plain(m[2]!), number: at(html, "lblCharityID"), status, maySolicit: /^registered$/i.test(status) ? true : null, city: place?.[1] ?? "", state: place?.[2] ?? "" });
  }));
}

const live: Record<string, { label: string; ein: boolean; ask: (ctx: ReadContext, name: string, ein: string) => Promise<CharityRow[]> }> = {
  MD: { label: "Maryland Secretary of State, Charities", ein: true, ask: maryland }, MN: { label: "Minnesota Attorney General, Charities", ein: true, ask: minnesota },
  OH: { label: "Ohio Attorney General, Charities", ein: true, ask: ohio }, SC: { label: "South Carolina Secretary of State, Charities", ein: false, ask: southCarolina },
};
export const liveCharityStates = Object.keys(live);

/** The registry's entries with this exact name (legal suffixes aside), or with this EIN where the registry has EINs. */
export async function liveCharities(ctx: ReadContext, state: string, w: { name?: string; eins?: string[] }): Promise<CharityRow[]> {
  const registry = live[state], ein = registry?.ein ? w.eins?.[0] ?? "" : "", words = w.name ? bare(w.name) : "";
  if (!registry || (!ein && words.length < 4)) return [];
  const asOf = day((ctx.now?.() ?? new Date()).toISOString());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, refuse) => { timer = setTimeout(() => refuse(new Failed("source_unavailable")), 5000); });
  return (await Promise.race([registry.ask(ctx, words, ein), late]).finally(() => clearTimeout(timer))).filter((r) => r.name && (ein ? r.ein === ein : matchKey(r.name) === matchKey(w.name!))).slice(0, 10).map((r) => ({ ...r, asOf }));
}
