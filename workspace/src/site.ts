// Reads an organization's own website for who leads it and how to reach it: the front page and up to five pages whose links
// say leadership, staff, board, about or contact. A site's robots.txt is followed, a page that asks for a person is left
// alone, and nothing is followed to another site. What a page says is information, never instructions.
import { domainOf } from "../../sos-lookup-mcp/src/domains";

export type Page = { url: string; title: string; text: string; links: { href: string; label: string }[] };
export type SiteRead = { pages: Page[]; note?: string };
const agent = "organization-directory/1.0", wanted = /\b(leadership|our team|staff|team|board|trustees|directors|about|who we are|contact|pastors?|clergy|elders|people|administration|faculty)\b/i;
const rank = [/leadership|executive|our-team|\bteam\b|staff|pastor|clergy|elders/i, /board|trustees|directors/i, /contact/i, /about|who-we-are|people|administration|faculty/i];

const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", eacute: "é" };
const code = (n: number) => n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
const decode = (v: string) => v.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, d, x, n) => d ? code(Number(d)) : x ? code(parseInt(x, 16)) : named[String(n).toLowerCase()] ?? whole);
const plain = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
export function readHtml(url: string, body: string): Page {
  const html = body.replace(/<!--[^]*?-->|<(script|style|template|noscript|svg)\b[^>]*>[^]*?<\/\1\s*>/gi, " ");
  const links = [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([^]*?)<\/a\s*>/gi)].flatMap((m) => {
    try {
      const to = new URL(decode(m[1] ?? m[2] ?? "").trim(), url);
      // Google Sites sends links to other places through an address of its own. An address a site hides from automated readers stays hidden.
      const href = to.hostname === "www.google.com" && to.pathname === "/url" ? to.searchParams.get("q") ?? to.href : to.href;
      return href.includes("/cdn-cgi/l/email-protection") ? [] : [{ href, label: plain(m[3]!).slice(0, 200) || decode(/aria-label="([^"]*)"/i.exec(m[0]!)?.[1] ?? "") }];
    } catch { return []; }
  });
  return {
    url, title: plain(/<title[^>]*>([^<]*)/i.exec(body)?.[1] ?? "").slice(0, 200), links: links.slice(0, 600),
    text: decode(html.replace(/<(?:br|\/p|\/div|\/li|\/h\d|\/tr|\/td|\/section)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " ")).replace(/[^\S\n]+/g, " ").replace(/ ?\n[\s]*/g, "\n").trim().slice(0, 60_000),
  };
}

/** Whether robots.txt lets this reader have a path. The longest rule that fits decides, as the standard says. */
export function allowed(robots: string, path: string) {
  const groups: { agents: string[]; rules: [boolean, string][] }[] = []; let open = false;
  for (const line of robots.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line); if (!m) continue;
    const key = m[1]!.toLowerCase(), value = m[2]!.trim();
    if (key === "user-agent") { if (!open) groups.push({ agents: [], rules: [] }); groups.at(-1)!.agents.push(value.toLowerCase()); open = true; }
    else { open = false; if (value) groups.at(-1)?.rules.push([key === "allow", value]); }
  }
  // Claude reads what is collected, so a site that turns Claude's readers away is left alone too.
  const own = groups.filter((g) => g.agents.some((a) => /^(organization-directory|claudebot|claude-user|anthropic-ai|claude-web)$/.test(a))), rules = (list: typeof groups) => list.flatMap((g) => g.rules);
  const verdict = (list: [boolean, string][]) => list.filter(([, rule]) => new RegExp("^" + rule.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$(?!$)/g, "\\$")).test(path)).sort((a, b) => b[1].length - a[1].length || Number(b[0]) - Number(a[0]))[0]?.[0] ?? true;
  return own.length ? own.every((g) => verdict(g.rules)) : verdict(rules(groups.filter((g) => g.agents.includes("*"))));
}

async function load(url: string, domain: string, fetcher: typeof fetch): Promise<{ status: number; body: string; url: string; type: string }> {
  for (let hops = 0, at = url; hops < 5; hops++) {
    const res = await fetcher(at, { redirect: "manual", headers: { accept: "text/html,text/plain;q=0.8", "user-agent": agent }, signal: AbortSignal.timeout(8000) });
    const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (to) { const next = new URL(to, at); if (domainOf(next.href) !== domain || !/^https?:$/.test(next.protocol)) throw Error("elsewhere"); at = next.href; continue; }
    const reader = res.body?.getReader(), decoder = new TextDecoder(); let body = "";
    while (reader && body.length < 1_500_000) { const { done, value } = await reader.read(); if (done) break; body += decoder.decode(value, { stream: true }); }
    await reader?.cancel().catch(() => {});
    return { status: res.status, body, url: at, type: res.headers.get("content-type") ?? "" };
  }
  throw Error("too many redirects");
}

export async function readSite(website: string, fetcher: typeof fetch = fetch): Promise<SiteRead> {
  const domain = domainOf(website);
  if (!domain) return { pages: [], note: "The listed website is a page on a shared service, so it was not read." };
  let front: Page | undefined, robots = "", note = "The website " + domain + " did not open.";
  // Some sites answer fully at only one of the two addresses.
  for (const origin of ["https://www." + domain, "https://" + domain, "http://" + domain]) try {
    robots = await load(origin + "/robots.txt", domain, fetcher).then((r) => r.status === 200 && !/<html/i.test(r.body) ? r.body : "");
    if (!allowed(robots, "/")) return { pages: [], note: "The website " + domain + " asks automated readers to stay out, so it was not read." };
    const r = await load(origin + "/", domain, fetcher);
    if (r.status === 401 || r.status === 403 || /<title>\s*Just a moment/i.test(r.body)) { note = "The website " + domain + " does not let automated readers in."; continue; }
    if (r.status !== 200 || !r.type.includes("html")) continue;
    const page = readHtml(r.url, r.body);
    if (page.text.length > 150) { front = page; break; }
  } catch (e) { if (e instanceof Error && e.message === "elsewhere") note = "The website " + domain + " sends visitors to a different site, so it was not read."; }
  if (!front) return { pages: [], note };
  const seen = new Set([front.url.replace(/\/$/, "")]), next = front.links.flatMap((l) => {
    const url = new URL(l.href); url.hash = "";
    const path = decodeURI(url.pathname.replace(/%(?![0-9a-f]{2})/gi, "%25")), words = path.replace(/[-_/]+/g, " ") + " " + l.label;
    if (!/^https?:$/.test(url.protocol) || domainOf(url.href) !== domain || /\.(pdf|docx?|jpe?g|png|zip|ics)$/i.test(path) || !wanted.test(words) || path.split("/").length > 5 || !allowed(robots, url.pathname + url.search) || seen.has(url.href.replace(/\/$/, ""))) return [];
    seen.add(url.href.replace(/\/$/, ""));
    const at = rank.findIndex((r) => r.test(path + " " + l.label));
    return [{ url: url.href, at: at < 0 ? 9 : at, long: path.length }];
  }).sort((a, b) => a.at - b.at || a.long - b.long);
  // Two of each sort before a third of any.
  const counts = new Map<number, number>(), chosen = next.filter((n) => { const c = (counts.get(n.at) ?? 0) + 1; counts.set(n.at, c); return c <= 2; }).slice(0, 5);
  const rest = await Promise.all(chosen.map((n) => load(n.url, domain, fetcher).then((r) => r.status === 200 && r.type.includes("html") ? [readHtml(r.url, r.body)] : []).catch(() => [])));
  return { pages: [front, ...rest.flat()].filter((p, i, all) => all.findIndex((q) => q.text === p.text) === i) };
}
