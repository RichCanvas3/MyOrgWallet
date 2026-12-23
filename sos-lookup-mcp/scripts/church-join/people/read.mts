// Reads every page of a church's own site that can name who serves there, and each person's own page: name, title, what the page says they do, photo address, page.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { readPeoplePage, type PageRead } from "../../../../workspace/src/assistant/people-blocks";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)("playwright") as typeof import("playwright");
const [list, out, chrome] = process.argv.slice(2) as [string, string, string], AGENT = "org-directory/1";
type P = { name: string; lines: string[]; section: string; photo?: string; url: string; title: string; kind: string };
const done: Record<string, { people: P[]; said: { text: string; url: string }[]; pages: string[]; no?: string }> = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
function barred(txt: string, path: string): boolean {
  let agents: string[] = [], open = false; const rules: [string, string][] = [];
  for (const l of txt.split(/\r?\n/)) { const m = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(l); if (!m) continue; const k = m[1]!.toLowerCase(), v = m[2]!.trim();
    if (k === "user-agent") { if (open) { agents = []; open = false; } agents.push(v.toLowerCase()); } else if (k === "allow" || k === "disallow") { open = true; if (agents.some((a) => a === "*" || /claude|anthropic|org-directory/.test(a)) && v) rules.push([k, v]); } }
  const hit = rules.filter(([, v]) => new RegExp("^" + v.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")).test(path)).sort((a, b) => b[1].length - a[1].length)[0];
  return hit?.[0] === "disallow";
}
const robots = async (origin: string) => { try { const r = await fetch(origin + "/robots.txt", { headers: { "user-agent": AGENT }, signal: AbortSignal.timeout(8000) }), t = r.ok ? await r.text() : ""; return /<html/i.test(t) ? "" : t; } catch { return ""; } };
let src = readPeoplePage.toString(); const before = src; src = src.replace(/slice\(0, ?160\)\)\.slice\(0, ?6\)/, "slice(0, 1200)).slice(0, 16)"); if (src === before) throw Error("reader changed");
// Sentences that name a leader in running text.
const SAID = `(() => { const t = document.body.innerText.slice(0, 60000); return t.split(/\\n+/).flatMap(l => /\\b(?:pastor|rev\\.?|reverend|father|fr\\.|rabbi|imam|rector|vicar|priest|minister|elder|bishop|chaplain|founder|director|president|pastora)\\b/i.test(l) && l.length > 8 ? [l.trim().slice(0, 400)] : []).slice(0, 40); })()`;
const BEST = /\b(?:staff|our team|meet (?:the|our)|team|leadership|leaders?|elders?|deacons?|clergy|pastors?|pastoral|board|vestry|council|trustees|rabbi|priests?|equipo|lideres|liderazgo|pastores|personal|who we are|quienes somos)\b/i, GOOD = /\b(?:about|contact|ministr(?:y|ies)|our church|our story|parish office|office|directory|welcome|new here|i'?m new|visit|nosotros|contacto|acerca)\b/i, BADL = /\.(?:pdf|jpe?g|png|docx?|mp[34]|ics)(?:$|\?)|\b(?:sermon|event|calendar|blog|news|give|giving|donat|login|podcast|watch|live|shop|store|product|cart|bulletin|mass-times|tag|category|feed|obituar|employment|job)/i;
const deep = (u: string) => { try { return decodeURIComponent(new URL(u).pathname).replace(/[-_/+.]+/g, " "); } catch { return ""; } };
const rank = (l: { url: string; text: string }) => BADL.test(l.url) ? 0 : BEST.test(l.text) || BEST.test(deep(l.url)) ? 3 : GOOD.test(l.text) || GOOD.test(deep(l.url)) ? 1 : 0;
const key = (u: string) => u.split("#")[0]!.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "").toLowerCase();
const start = () => chromium.launch({ executablePath: chrome, args: ["--disable-gpu", "--disable-dev-shm-usage"] });
let browser = start(), used = 0; const again = new Map<string, number>(); const gone = (e: unknown) => /has been closed|Browser closed|crashed/.test(String(e));
const fresh = async () => { const now = browser, b = await now; if ((!b.isConnected() || ++used > 120) && browser === now) { used = 0; browser = start(); setTimeout(() => void b.close().catch(() => {}), 150_000); } return browser; };
const todo = (JSON.parse(readFileSync(list, "utf8")) as string[]).filter((u) => !done[u]); console.log(todo.length + " to read"); let at = 0, n = 0;
async function one(site: string) {
  const s0 = new URL(site), rules = await robots(s0.origin); if (barred(rules, s0.pathname)) { done[site] = { people: [], said: [], pages: [], no: "robots" }; return; }
  const context = await (await fresh()).newContext({ userAgent: AGENT, viewport: { width: 1280, height: 900 } }), got = { people: [] as P[], said: [] as { text: string; url: string }[], pages: [] as string[] }, until = Date.now() + 150_000;
  try {
    // Pictures load so that the reader can tell a portrait from a banner by its size. None is kept.
    await context.route("**/*", (r) => { const t = r.request().resourceType(); return t === "media" || t === "font" ? r.abort() : t === "image" ? r.continue() : r.continue(); });
    const seen = new Set<string>(), dom = s0.hostname.replace(/^www\./, "");
    const open = async (url: string, kind: string) => {
      if (seen.has(key(url))) return null; seen.add(key(url)); const page = await context.newPage();
      try { const r = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 }); if (!r?.ok()) return null; await page.waitForTimeout(900);
        await page.evaluate("globalThis.__name ??= f => f"); await page.evaluate("(async()=>{const h=Math.min(document.body.scrollHeight,16000);for(let y=0;y<h;y+=800){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}scrollTo(0,0)})()").catch(() => {}); await page.waitForTimeout(300);
        const v = await page.evaluate(`(${src})()`) as PageRead, u = page.url(), said = await page.evaluate(SAID) as string[]; seen.add(key(u)); got.pages.push(u);
        got.people.push(...v.blocks.map((b) => ({ name: b.name, lines: b.lines, section: b.section, ...(b.photo && { photo: b.photo.url }), url: u, title: v.title, kind }))); got.said.push(...said.map((text) => ({ text, url: u }))); return v;
      } finally { await page.close(); } };
    const ok = (u: string) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && x.hostname.replace(/^www\./, "") === dom2 && !barred(rules, x.pathname + x.search); } catch { return false; } };
    let dom2 = dom; const home = await open(site, "home"); if (!home) { done[site] = { ...got, no: "not opened" }; return; } dom2 = new URL(got.pages[0]!).hostname.replace(/^www\./, "");
    const queue = new Map<string, { url: string; r: number }>(); const add = (v: PageRead, plus: number) => { for (const l of v.links) { const r = rank(l); if (r && ok(l.url) && !seen.has(key(l.url)) && !queue.has(key(l.url))) queue.set(key(l.url), { url: l.url, r: r + plus }); } }; add(home, 0);
    if (![...queue.values()].some((q) => q.r >= 3)) { try { const m = await fetch(new URL("/sitemap.xml", got.pages[0]!), { headers: { "user-agent": AGENT }, signal: AbortSignal.timeout(8000) }), t = m.ok ? (await m.text()).slice(0, 2e6) : ""; add({ blocks: [], title: "", links: [...t.matchAll(/<loc>\s*([^<\s]+)/g)].map((x) => ({ url: x[1]!, text: "" })).filter((l) => BEST.test(deep(l.url))).slice(0, 30) }, 0); } catch { /* none */ } }
    const links = new Map<string, { url: string; text: string }>();
    for (let i = 0; i < 9 && queue.size && Date.now() < until; i++) { const q = [...queue.entries()].sort((a, b) => b[1].r - a[1].r || a[1].url.length - b[1].url.length)[0]!; queue.delete(q[0]); const v = await open(q[1].url, q[1].r >= 3 ? "people" : "other").catch((e) => { if (gone(e)) throw e; return null; }); if (v) { add(v, 0); for (const l of v.links) links.set(key(l.url), l); } }
    // Each person's own page, where the list links to one.
    const names = [...new Set(got.people.filter((p) => p.kind === "people").map((p) => p.name))].slice(0, 60); let bios = 0;
    for (const name of names) { if (bios >= 20 || Date.now() > until) break; const w = name.toLowerCase().normalize("NFD").replace(/[^a-z\s-]/g, "").split(/\s+/).filter((x) => x.length > 2), last = w.at(-1), first = w.find((x) => !/^(?:rev|pastor|father|deacon|elder|the)$/.test(x)); if (!last || !first) continue;
      const l = [...links.values()].find((l) => ok(l.url) && !seen.has(key(l.url)) && !BADL.test(l.url) && deep(l.url).toLowerCase().includes(last) && deep(l.url).toLowerCase().includes(first)); if (l) { bios++; await open(l.url, "bio").catch((e) => { if (gone(e)) throw e; }); } }
    done[site] = got;
  } catch (e) { if (gone(e)) throw e; done[site] = { ...got, no: String(e).slice(0, 80) }; } finally { await context.close().catch(() => {}); }
}
const limit = <T,>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(Error("too long")), 240_000))]);
await Promise.all(Array.from({ length: 14 }, async () => { while (at < todo.length) { const u = todo[at++]!; await limit(one(u)).catch((e) => { if (gone(e) && (again.get(u) ?? 0) < 2) { again.set(u, (again.get(u) ?? 0) + 1); todo.push(u); used = 1e6; return; } done[u] ??= { people: [], said: [], pages: [], no: String(e).slice(0, 60) }; }); if (++n % 50 === 0) { writeFileSync(out, JSON.stringify(done)); console.log(n, Object.values(done).filter((d) => d.people.length).length); } } }));
writeFileSync(out, JSON.stringify(done)); console.log("read", n); process.exit(0);
