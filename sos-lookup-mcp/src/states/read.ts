// Bounded reads and the small parsing helpers the state adapters share.
import type { Directory } from "../shards";
export type Outcome =
  | "ok" | "not_found_in_source" | "ambiguous_match" | "rate_limited" | "access_required" | "source_unavailable" | "parse_failed";
export class Failed extends Error {
  constructor(readonly outcome: Outcome) { super(outcome); }
}
export const outcomeOf = (e: unknown): Outcome => (e instanceof Failed ? e.outcome : e instanceof SyntaxError ? "parse_failed" : "source_unavailable");

export interface ReadContext {
  fetch?: typeof fetch; socrataToken?: string; openCorporatesToken?: string; now?: () => Date;
  /** The D1 copy, for states that publish files. Absent in callers that only test live reads. */
  db?: Directory;
}
const agent = "Mozilla/5.0 (compatible; sos-lookup-mcp/2.0)";

export async function get(ctx: ReadContext, url: string, max: number, init: RequestInit = {}, ms = 8000, redirects = false) {
  const res = await (ctx.fetch ?? fetch)(url, { redirect: "manual", signal: AbortSignal.timeout(ms), ...init, headers: { "user-agent": agent, ...(init.headers as Record<string, string>) } });
  // AWS answers 202 with an empty page when it wants a browser to prove itself.
  if (res.headers.get("x-amzn-waf-action")) throw new Failed("access_required");
  if (redirects && res.status === 302) return res; // the caller reads where it points; it is never followed here
  if (!res.ok)
    throw new Failed(res.status === 404 ? "not_found_in_source" : res.status === 429 ? "rate_limited"
      : res.status === 401 || res.status === 403 ? "access_required" : res.status >= 500 ? "source_unavailable" : "parse_failed");
  if (Number(res.headers.get("content-length")) > max) throw new Failed("parse_failed");
  return res;
}
export async function page(ctx: ReadContext, url: string, init: RequestInit = {}, ms = 8000) {
  const res = await get(ctx, url, 2_000_000, init, ms), html = await res.text();
  if (html.length > 2_000_000) throw new Failed("parse_failed");
  // A site that starts asking for a CAPTCHA is a site to stop reading, not a page with no results.
  if (/g-recaptcha|cf-turnstile|h-captcha|<title>Just a moment/i.test(html)) throw new Failed("access_required");
  return { res, html };
}
/** The cookies a page set, to send back with the form it served. */
export const cookies = (res: Response) =>
  (typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie") ?? ""]).map((c) => c.split(";")[0]!).filter(Boolean).join("; ");

const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decode = (v: string) => v.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, d, x, n) =>
  d ? String.fromCodePoint(Number(d)) : x ? String.fromCodePoint(parseInt(x, 16)) : named[String(n).toLowerCase()] ?? whole);
export const plain = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
export const cells = (html: string) => [...html.matchAll(/<td\b[^>]*>([^]*?)<\/td>/gi)].map((m) => m[1]!);
export const tableRows = (html: string) => [...html.matchAll(/<tr\b[^>]*>([^]*?)<\/tr>/gi)].map((m) => m[1]!);

/** "5/17/1954", "05171954" or "1954-05-17T00:00:00" as 1954-05-17. Anything that is not a real day is "". */
export function day(v?: string | null) {
  const t = (v ?? "").trim(), us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t), packed = /^(\d\d)(\d\d)(\d{4})$/.exec(t), iso = /^(\d{4})-(\d\d)-(\d\d)/.exec(t);
  const [y, m, d] = us ? [us[3], us[1], us[2]] : packed ? [packed[3], packed[1], packed[2]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!y || Number(y) < 1600) return "";
  const out = y + "-" + m!.padStart(2, "0") + "-" + d!.padStart(2, "0");
  return Number.isFinite(Date.parse(out)) && new Date(out).toISOString().slice(0, 10) === out ? out : "";
}
/** Registers file "SALVATION ARMY (THE)" and "SALVATION ARMY, THE". The article goes back in front. */
export const inOrder = (name: string) => name.replace(/\s+/g, " ").trim().replace(/^(.+?),?\s*(?:\(THE\)|,\s*THE)$/i, (_, rest: string) => (/[a-z]/.test(rest) ? "The " : "THE ") + rest);
export const join = (...parts: (string | null | undefined)[]) => parts.map((p) => (p ?? "").trim()).filter(Boolean).join(" ");

/** A legal name as the registers compare it: lower case, without punctuation, a leading "the" or a corporate suffix. */
export const legalKey = (v: string) =>
  v.toLowerCase().replace(/\s+\(fsts\)$/, "").replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/^the /, "").replace(/ (inc|incorporated|corp|corporation)$/, "").trim();
/** The same, also without "LLC" and "Ltd". */
export const bare = (v: string) => legalKey(v.replace(/[\s,]+(?:l\.?\s?l\.?\s?c|ltd|limited)\.?$/i, ""));
