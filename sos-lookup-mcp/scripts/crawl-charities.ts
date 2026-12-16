// Reads two charity registries that publish a search and no file, a page at a time, for `npm run load -- charity-file`.
// Both sites allow it: no robots.txt rule, sign-in, CAPTCHA or terms against it. It waits between pages, says what it is,
// and stops when a page does not come back.
//
//   npx tsx scripts/crawl-charities.ts MD|WV <out.jsonl>
import { appendFileSync, writeFileSync } from "node:fs";
import { cells, cookies, plain, tableRows } from "../src/states/read";

const [state, out] = process.argv.slice(2), agent = "org-directory/1", wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ask(url: string, init: RequestInit = {}) {
  for (let tries = 1; ; tries++) try {
    const res = await fetch(url, { ...init, headers: { "user-agent": agent, ...init.headers }, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw Error(String(res.status));
    return res;
  } catch (e) { if (tries === 5) throw Error(`${url} did not answer: ${e}`); await wait(tries * 10_000); }
}
const keep = (rows: unknown[]) => appendFileSync(out!, rows.map((r) => JSON.stringify(r) + "\n").join(""));

/** OneStop shows at most 10,000 entries of one search. Searching for parts of names, from both ends, reaches the rest. */
async function maryland() {
  const seen = new Set<string>(); let total = 0;
  for (const part of ["", "foundation", "associat", "ch", "the", "inc", "an", "er", "on", "es", "i", "o"]) for (const order of ["asc", "desc"]) for (let page = 1; page <= 100; page++) {
    const query = new URLSearchParams({ per_page: "100", page: String(page), sort_direction: order, ...(part && { "filter[2b66e151-641c-474f-af94-7954e5c3443a]": part }) });
    const body = (await (await ask("https://onestop.md.gov/list_views/62f3e1797f7e3200016a3dab/entries?" + query, { headers: { accept: "application/json" } })).json()) as { total_count: number; entries: Record<string, any>[] };
    total ||= body.total_count;
    const fresh = body.entries.filter((e) => !seen.has(e.id));
    for (const e of fresh) seen.add(e.id);
    keep(fresh.map((e) => ({ name: e["f_aedd5545-808f-4725-9b1d-5fa61e994a75"], c: Object.values(e.view_data?.content_element_data ?? {}) })));
    if (page * 100 >= body.total_count) { console.log(`"${part}" ${order}: ${seen.size} of ${total}`); break; }
    if (page === 100) console.log(`"${part}" ${order}: ${seen.size} of ${total}`);
    if (seen.size >= total * 0.998) return;
    await wait(300);
  }
}
async function westVirginia() {
  const site = "https://erls.wvsos.gov/OnlineCharitiesSearch/", first = await ask(site + "Search"), cookie = cookies(first), token = /__RequestVerificationToken" type="hidden" value="([^"]+)/.exec(await first.text())?.[1] ?? "";
  const post = async (path: string, fields: Record<string, string>) => (await ask(site + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", cookie }, body: new URLSearchParams(fields).toString() })).text();
  const rows = (html: string) => tableRows(html).map((r) => cells(r).map(plain)).filter((r) => r.length === 5);
  const html = await post("Search", { __RequestVerificationToken: token }), pages = Number(/Page 1 of (\d+)/.exec(html)?.[1]);
  if (!pages) throw Error("The search page has changed.");
  keep(rows(html));
  for (let p = 2; p <= pages; p++) {
    const next = await post("SearchResultsForPagination", { pageIdx: String(p), pidx: String(p), sortBy: "", sortType: "a", nodeNum: "-1" });
    if (!next.includes(`Page ${p} of`)) throw Error("Page " + p + " did not come back.");
    keep(rows(next));
    if (p % 100 === 0) console.log(p + " of " + pages);
    await wait(400);
  }
}
if (!out || (state !== "MD" && state !== "WV")) throw Error("Say which state and where to write: MD|WV <out.jsonl>");
writeFileSync(out, "");
await (state === "MD" ? maryland() : westVirginia());
