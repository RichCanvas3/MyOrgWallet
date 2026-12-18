// LinkedIn profiles a church's own pages link to, with the words around each link, so that a link is given only to the person it sits
// beside (people/linkedin.py). Reads the home page and the pages that list who serves there, as found by read.mts, honouring robots.txt.
// LinkedIn itself is never read. Usage: tsx linkedin-links.mts <sites.json: {site: [pages]}> <out.json>
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [list, out] = process.argv.slice(2) as [string, string], AGENT = "org-directory/1";
type Link = { url: string; page: string; before: string; text: string; after: string };
const done: Record<string, { links: Link[]; no?: string }> = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
const todo = Object.entries(JSON.parse(readFileSync(list, "utf8")) as Record<string, string[]>).filter(([s]) => !done[s]);

function barred(txt: string, path: string): boolean {
  let agents: string[] = [], open = false; const rules: [string, string][] = [];
  for (const l of txt.split(/\r?\n/)) {
    const m = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(l); if (!m) continue;
    const k = m[1]!.toLowerCase(), v = m[2]!.trim();
    if (k === "user-agent") { if (open) { agents = []; open = false; } agents.push(v.toLowerCase()); }
    else if (k === "allow" || k === "disallow") { open = true; if (v && agents.some((a) => a === "*" || /claude|anthropic|org-directory/.test(a))) rules.push([k, v]); }
  }
  const hit = rules.filter(([, v]) => new RegExp("^" + v.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")).test(path)).sort((a, b) => b[1].length - a[1].length)[0];
  return hit?.[0] === "disallow";
}
const get = async (url: string) => { const r = await fetch(url, { headers: { "user-agent": AGENT }, redirect: "follow", signal: AbortSignal.timeout(12_000) }); return r.ok ? (await r.text()).slice(0, 3_000_000) : ""; };
const words = (h: string) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();

async function one(site: string, pages: string[]) {
  const origin = new URL(site).origin;
  let rules = ""; try { rules = await get(origin + "/robots.txt"); if (/<html/i.test(rules)) rules = ""; } catch { /* None. */ }
  const links: Link[] = [];
  for (const page of pages) {
    try {
      const u = new URL(page);
      if (u.origin !== origin || barred(rules, u.pathname)) continue;
      const html = await get(page);
      for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']*linkedin\.com\/in\/[^"'?#\s]+)[^"']*["'][^>]*>([\s\S]{0,400}?)<\/a>/gi)) {
        const at = m.index!, end = at + m[0].length;
        links.push({ url: m[1]!.replace(/^http:/, "https:"), page, before: words(html.slice(Math.max(0, at - 1500), at)).slice(-300), text: words(m[2]!).slice(0, 120), after: words(html.slice(end, end + 600)).slice(0, 150) });
      }
    } catch { /* A page that will not open is skipped. */ }
  }
  done[site] = { links };
}

let at = 0, n = 0;
const worker = async () => { while (at < todo.length) { const [s, p] = todo[at++]!; await one(s, p); if (++n % 100 === 0) { writeFileSync(out, JSON.stringify(done)); console.log(`${n} of ${todo.length} sites`); } } };
await Promise.all(Array.from({ length: 16 }, worker));
writeFileSync(out, JSON.stringify(done));
console.log(`${n} sites read; ${Object.values(done).reduce((s, d) => s + d.links.length, 0)} LinkedIn links`);
