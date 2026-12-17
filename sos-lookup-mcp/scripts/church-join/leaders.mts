// Reads who leads each church from the church's own staff page, in a browser, with the workspace's own people reader
// (workspace/src/assistant/people-blocks.ts). Kept: a name with a leadership or staff title printed beside it, the title and the page.
// Not kept: photos, email, phone, and anyone listed without a title or as a child or student. robots.txt is followed page by page.
//   npx tsx scripts/church-join/leaders.mts <sites.json: [url]> <out.json> <path to chrome>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { readPeoplePage, type PageRead } from "../../../workspace/src/assistant/people-blocks";
import { peoplePages } from "../../../workspace/src/assistant/site-people";
const { chromium } = createRequire("/home/barb/gc/saltexchange/package.json")("playwright") as typeof import("playwright");
const [list, out, chrome] = process.argv.slice(2) as [string, string, string], AGENT = "org-directory/1";
const done: Record<string, { people: { name: string; role: string; url: string }[]; pages: number; no?: string }> = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
const ROLE = /\b(?:pastors?|pastora|minister|ministro|reverend|rector|vicar|priest|father|chaplain|rabbi|imam|cantor|bishop|apostle|prophet(?:ess)?|evangelist|elders?|deacons?|deaconess|trustee|warden|vestry|board|clerk|treasurer|president|chair(?:man|woman|person)?|moderator|overseer|director|administrator|administrative assistant|secretary|manager|coordinator|superintendent|organist|choir|music|worship leader|worship|bookkeeper|facilities|custodian|ministry leader|ministries|discipleship|outreach|principal)\b/i;
const NOT = /\b(?:testimon|student of|intern(?:ship)?s?\b|missionar|scholarship|in memory|obituar|birthday|wedding|author of|guest speaker|speaker:|read more about|posted by|by pastor|sermon|series|podcast|bible study|verse|chapter)\b/i, WORDS = /\b(?:church|ministr|worship|service|sunday|jesus|christ\b|god|lord|holy|bible|gospel|street|avenue|colorado|denver|springs|community|youth|kids|children|women|men|group|life|faith|hope|grace|prayer|school|camp|calendar|easter|christmas|advent|lent|mission|campus|north|south|east|west|saint|st\.|lady|sacred|first|new|office|staff|lead|senior|associate|executive|director|pastor|team|care|music|creative|commander|awana|click|here|teaching|elders?|deacons?|trustees?|civil|discourse|cathedral|ridge|coming|continuing|education|formation|region|giving|getting|started|pathway|discipleship|worship|learn|more|about|contact|our|meet|your|welcome|home|page|pages|request|form|registration|upcoming|events?|resources?|leadership|council|committee|finance|financial|building|grounds|hospitality|missions?|outreach|small|groups|adult|senior adults|young|high|middle|elementary|preschool|nursery|sound|media|communications?|administrative|assistant|manager|secretary|treasurer|president|chair|board|member|members|parish|mass|confession|reconciliation|baptism|rite|initiation|knights|columbus|altar|servers?|religious|synod|diocese|presbytery|conference|district|national|international|global|united|american|baptist|lutheran|catholic|methodist|presbyterian|episcopal)\b/i;
function barred(txt: string, path: string): boolean {
  let agents: string[] = [], open = false; const rules: [string, string][] = [];
  for (const l of txt.split(/\r?\n/)) { const m = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(l); if (!m) continue; const k = m[1]!.toLowerCase(), v = m[2]!.trim();
    if (k === "user-agent") { if (open) { agents = []; open = false; } agents.push(v.toLowerCase()); } else if (k === "allow" || k === "disallow") { open = true; if (agents.some((a) => a === "*" || /claude|anthropic|org-directory/.test(a)) && v) rules.push([k, v]); } }
  const hit = rules.filter(([, v]) => new RegExp("^" + v.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")).test(path)).sort((a, b) => b[1].length - a[1].length)[0];
  return hit?.[0] === "disallow";
}
const robots = async (origin: string) => { try { const r = await fetch(origin + "/robots.txt", { headers: { "user-agent": AGENT }, signal: AbortSignal.timeout(8000) }), t = r.ok ? await r.text() : ""; return /<html/i.test(t) ? "" : t; } catch { return ""; } };
const keep = (p: PageRead, url: string) => p.blocks.flatMap((b) => { const role = b.lines.slice(0, 3).map((l) => l.replace(b.name, "").replace(/^[\s,|:–—-]+/, "").trim()).find((l) => l.length > 2 && l.length <= 80 && ROLE.test(l) && !NOT.test(l) && !/[@?]|https?:|\b(?:writer|mystic|read|click|join|visit|sign up|bring|starts? at|\d{1,2}:\d{2})\b/i.test(l) && !/[.!?]\s+\S/.test(l) && l.split(" ").length <= 10); const said = role?.replace(/[\s&,|:–—-]+$/, ""); return said && !WORDS.test(b.name.replace(/^(?:(?:rev|fr|father|pastor|deacon|elder|dr|bishop|rabbi|sister|brother|minister)\.?\s+)+/i, "")) && !/\b(?:children|students?|youth)\b.*\bmembers?\b/i.test(b.section) ? [{ name: b.name, role: said, url }] : []; });
// A long run wears a browser out: a fresh one every 150 sites, and whenever it has gone.
const start = () => chromium.launch({ executablePath: chrome, args: ["--disable-gpu", "--disable-dev-shm-usage"] });
let browser = start(), used = 0; const again = new Map<string, number>();
const gone = (e: unknown) => /has been closed|Browser closed|crashed/.test(String(e));
const fresh = async () => { const now = browser, b = await now; if ((!b.isConnected() || ++used > 150) && browser === now) { used = 0; browser = start(); setTimeout(() => void b.close().catch(() => {}), 90_000); } return browser; };
const todo = (JSON.parse(readFileSync(list, "utf8")) as string[]).filter((u) => !done[u]);
console.log(todo.length + " to read"); let at = 0, n = 0;
async function one(site: string) {
  const origin = new URL(site).origin, rules = await robots(origin), start = new URL(site); if (barred(rules, start.pathname)) { done[site] = { people: [], pages: 0, no: "robots" }; return; }
  const context = await (await fresh()).newContext({ userAgent: AGENT, ignoreHTTPSErrors: false }); let pages = 0; const found = new Map<string, { name: string; role: string; url: string }>();
  try {
    await context.route("**/*", (r) => /^(?:image|media|font)$/.test(r.request().resourceType()) ? r.abort() : r.continue());
    const open = async (url: string) => { const page = await context.newPage(); try { const r = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 }); if (!r?.ok()) return null; await page.waitForTimeout(1200); await page.evaluate("globalThis.__name ??= f => f"); const v = await page.evaluate(`(${readPeoplePage.toString()})()`) as PageRead; pages++; return { v, url: page.url() }; } finally { await page.close(); } };
    const home = await open(site); if (!home) { done[site] = { people: [], pages, no: "not opened" }; return; }
    for (const p of keep(home.v, home.url)) found.set(p.name.toLowerCase(), p);
    for (const url of peoplePages(home.v.links, home.url).filter((u) => { const x = new URL(u); return !barred(rules, x.pathname + x.search); }).slice(0, 3)) { const r = await open(url).catch(() => null); if (r) for (const p of keep(r.v, r.url)) if (!found.has(p.name.toLowerCase())) found.set(p.name.toLowerCase(), p); }
    done[site] = { people: [...found.values()].slice(0, 80), pages };
  } catch (e) { if (gone(e)) throw e; done[site] = { people: [...found.values()], pages, no: String(e).slice(0, 60) }; } finally { await context.close().catch(() => {}); }
}
await Promise.all(Array.from({ length: 12 }, async () => { while (at < todo.length) { const u = todo[at++]!; await one(u).catch((e) => { if (gone(e) && (again.get(u) ?? 0) < 2) { again.set(u, (again.get(u) ?? 0) + 1); todo.push(u); used = 1e6; return; } done[u] = { people: [], pages: 0, no: String(e).slice(0, 60) }; }); if (++n % 50 === 0) { writeFileSync(out, JSON.stringify(done)); console.log(n, Object.values(done).filter((d) => d.people.length).length); } } }));
writeFileSync(out, JSON.stringify(done)); await (await browser).close(); console.log("read", n, "with people", Object.values(done).filter((d) => d.people.length).length, "people", Object.values(done).reduce((s, d) => s + d.people.length, 0)); process.exit(0);
