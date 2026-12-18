// THE FRONT RANGE CHURCH LIST'S CONTACTS: a row names a church, its pastor and how to reach them (an email, a phone, a LinkedIn profile).
// The list is the demo directory's own (~/ap-demos/apps/demo-directory/src/data/incoming/church-list-merged.tsv). Each row is matched to
// one profile, by its website and then by its name in its town, and its contact details go to that pastor there. Stewards see them;
// other systems are given only the person's name and directory ID. `npm run load -- church-contacts <list>` runs it (scripts/load.ts).
import { nameKey } from "./store";

/** An address that reaches an office, not one person. */
export const OFFICE = /^(?:info|office|admin|contact|church|hello|secretary|welcome|churchoffice|parish|parishoffice|mail|frontdesk|reception)\d*@/i;
/** A mailbox of the organization itself, not of one person: a role address (office@, info@, connect@…) at its own web domain, or at a free
 *  mailbox when it says "office" or "church". A person's own address belongs with the person, never on the organization's record. */
const ROLE = /^(?:info|office|offices|admin|administrator|adminassist|contact|contactus|church|churchoffice|hello|secretary|welcome|parish|parishoffice|mail|frontdesk|reception|connect|care|team|staff|pastor|pastors|youth|youthgroup|worship|prayer|events|communications|media|finance|accounting|bookkeeper|ministry|ministries|missions|kids|children|students|outreach|general|questions|ask|help|support|rectory|wardens|clerk|elders|deacons|music)\d*@/;
const FREE = /@(?:gmail|yahoo|hotmail|outlook|aol|msn|comcast|icloud|live|me|att|sbcglobal|earthlink|q|centurylink|protonmail)\.(?:com|net)$/;
export function officeBox(email: string | undefined, website: string | undefined): string | undefined {
  const e = email?.trim().toLowerCase();
  if (!e || !/^[^@\s<>]+@[^@\s<>]+\.[a-z]{2,}$/.test(e)) return undefined;
  if (FREE.test(e)) return /office|church/.test(e.split("@")[0]!) ? e : undefined;
  let host = "";
  try { host = new URL(website ?? "").hostname.replace(/^www\./, ""); } catch { return undefined; }
  const domain = e.split("@")[1]!, ours = !!host && (domain === host || host.endsWith("." + domain) || domain.endsWith("." + host));
  return ours && ROLE.test(e) ? e : undefined;
}
export interface Social { facebook?: string; x?: string; instagram?: string }
export interface ListRow extends Social { church: string; town: string; website: string; pastor: string; email: string; phone: string; linkedin: string }
/** A person's own profile on Facebook, X or Instagram, as one address; a page, post, group or search is not one. */
export function socialOf(kind: keyof Social, value: string): string {
  const v = value.trim().replace(/^http:/i, "https:").split(/[?#]/)[0]!.replace(/\/$/, "");
  const m = kind === "facebook" ? /^https:\/\/(?:[a-z-]+\.)?facebook\.com\/(?!groups\/|events\/|pages\/|watch|photo|story|share|reel|media|hashtag|login|search)((?:people\/[^/]+\/\d+)|[A-Za-z0-9.]{5,})$/i.exec(v)
    : kind === "x" ? /^https:\/\/(?:www\.|mobile\.)?(?:twitter|x)\.com\/(?!search|hashtag|i\/|intent|share|home)([A-Za-z0-9_]{1,15})$/i.exec(v)
    : /^https:\/\/(?:www\.)?instagram\.com\/(?!p\/|reel\/|explore\/|stories\/)([A-Za-z0-9._]{2,30})$/i.exec(v);
  return m ? { facebook: "https://www.facebook.com/", x: "https://x.com/", instagram: "https://www.instagram.com/" }[kind] + m[1] : "";
}
export interface Place { id: string; name: string; city: string | null; website: string | null; top: string | null }
export interface Held { profile: string; person: string; key: string; name: string; role: string | null; source: string | null; url: string | null; confirmed: number; /** The email they already have, if any. */ email?: string | null }

const host = (u: string | null | undefined) => (u ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0]!.replace(/\.$/, "");
// A mail service's or a whole denomination's site says nothing about which church a row is; some rows give their email's domain as
// their website.
const SHARED = /(?:^|\.)(?:gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|aol|icloud|me|mac|comcast|att|sbcglobal|bellsouth|verizon|q|centurylink|earthlink|juno|protonmail|proton|gmx|mail|zoho|ucc|umc|umcmission|elca|pcusa|lcms|episcopalchurch|sbc|ag|nazarene|adventist|archden|diocs|usccb|wesleyan|efca|covchurch|rca|crcna|ccdisciples|disciples|abc-usa|abhms|nbcusa|cogic|ame-church|amechurch|pcanet|opc|uua|unity|foursquare|vineyardusa|acts29|calvarychapel|assemblies)\.(?:com|org|net|us)$/i;
const EMAIL = /^[^@\s<>"]+@[^@\s<>"]+\.[a-z]{2,}$/i;

/** The rows of the tab-separated list, by its column names. */
export function readList(text: string): ListRow[] {
  const [head, ...lines] = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split("\t").map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim()));
  const at = (k: string) => head!.indexOf(k), get = (r: string[], k: string) => (at(k) >= 0 ? r[at(k)] ?? "" : "");
  return lines.map((r) => {
    const email = get(r, "Contact").toLowerCase(), li = get(r, "linkedin");
    const social: Social = Object.fromEntries((["facebook", "x", "instagram"] as const).map((k) => [k, socialOf(k, get(r, k === "x" ? "twitter" : k))]).filter(([, v]) => v));
    return { active: get(r, "active"), ...social, church: get(r, "name"), town: get(r, "location"), website: get(r, "website"), pastor: get(r, "Pastor"),
      email: EMAIL.test(email) ? email : "", phone: /\d{3}\D*\d{4}/.test(get(r, "phone")) ? get(r, "phone").slice(0, 40) : "",
      linkedin: /linkedin\.com\/in\/[^\s/?#]+/i.test(li) ? "https://www." + /linkedin\.com\/in\/[^\s/?#]+/i.exec(li)![0].toLowerCase() : "" };
  }).filter((r) => r.church && r.active !== "0").map(({ active: _a, ...r }) => r);
}

/** The profile a row is about: the one with its website (the organization over several of them, when they share it), else the only
 *  one of its name in its town. Null when it cannot be told. */
export function placeOf(row: ListRow, places: Place[]): Place | null {
  const byId = new Map(places.map((p) => [p.id, p])), town = nameKey(row.town.split(/[,;/]/)[0] ?? ""), h = host(row.website);
  const sameSite = h && !SHARED.test(h) ? places.filter((p) => host(p.website) === h) : [];
  if (sameSite.length === 1) return sameSite[0]!;
  if (sameSite.length > 1) {
    const tops = new Set(sameSite.map((p) => p.top ?? p.id));
    if (tops.size === 1) return byId.get([...tops][0]!) ?? sameSite.find((p) => !p.top) ?? null;
    const here = sameSite.filter((p) => nameKey(p.city ?? "") === town);
    if (here.length === 1) return here[0]!;
  }
  const inTown = places.filter((p) => nameKey(p.city ?? "") === town), named = inTown.filter((p) => nameKey(p.name) === nameKey(row.church));
  if (named.length === 1) return named[0]!;
  // "Mission Hills" is Mission Hills Church: the only one in town whose name has all its telling words, and no others but these.
  const mine = telling(row.church);
  if (mine.length < 2 && !(mine.length === 1 && mine[0]!.length > 5)) return null;
  const like = inTown.filter((p) => { const theirs = telling(p.name); return mine.every((w) => theirs.includes(w)) && theirs.every((w) => mine.includes(w) || PLAIN.has(w)); });
  return like.length === 1 ? like[0]! : null;
}
const SHORT: Record<string, string> = { CTR: "CENTER", CHR: "CHURCH", CH: "CHURCH", GDN: "GARDEN", MTN: "MOUNTAIN", ST: "SAINT", STS: "SAINTS", FELLOWSHP: "FELLOWSHIP", MINISTRY: "MINISTRIES", UMC: "METHODIST" };
// Words any church's name may add or leave out.
const PLAIN = new Set("CHURCH THE OF A AN AND AT IN COMMUNITY FELLOWSHIP CHAPEL CENTER INC CO COLORADO MINISTRIES PARISH CONGREGATION".split(" "));
const telling = (n: string) => [...new Set(nameKey(n).split(/\s+/).map((w) => SHORT[w] ?? w).filter((w) => w && !PLAIN.has(w)))];

const TITLES = /^(?:(?:the\s+)?(?:rev(?:erend)?|pastor|pr|fr|father|dr|bishop|elder|apostle|prophet|minister|mr|mrs|ms|sr|senior|lead|very|rt)\.?\s+)+/i;
const tidy = (n: string) => n.replace(TITLES, "").replace(/\s*,?\s*(?:jr|sr|ii|iii|phd|dmin|d\.min)\.?$/i, "").trim();
/** One name as people write it: "LEE BROWN" is Lee Brown. */
export const titled = (n: string) => n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase()) : n;
/** The people a pastor column names: "John & Jane Smith" is two. */
export function namesIn(pastor: string): string[] {
  const parts = pastor.split(/\s*(?:&|\band\b|\/|,|;)\s*/i).map((s) => titled(tidy(s))).filter((s) => /\p{L}{2,}/u.test(s));
  const last = parts.at(-1)?.split(/\s+/).at(-1);
  return parts.map((p) => (p.split(/\s+/).length === 1 && last && parts.length > 1 ? p + " " + last : p));
}
const words = (n: string) => nameKey(tidy(n)).split(/\s+/).filter(Boolean);
const near = (a: string, b: string) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return d + (a.length - i) + (b.length - j) <= 1; };
/** Whether two written names are one person: the same names, or the same last name and first initial, or one letter apart. */
export function sameName(a: string, b: string): boolean {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return false;
  if (x.join(" ") === y.join(" ")) return true;
  const [fx, lx] = [x[0]!, x.at(-1)!], [fy, ly] = [y[0]!, y.at(-1)!];
  if (x.length === 1 || y.length === 1) return false;
  return (lx === ly && (fx === fy || (fx[0] === fy[0] && (fx.length === 1 || fy.length === 1 || fx.startsWith(fy) || fy.startsWith(fx))))) || (fx === fy && lx.length > 3 && near(lx, ly));
}
/** Whether an email's own part is this person's name: will@, jmoore@, tshirk@, mattwolf@. */
export function emailOf(email: string, name: string): boolean {
  const local = email.split("@")[0]!.toLowerCase().replace(/[^a-z]/g, ""), w = words(name).map((s) => s.toLowerCase().replace(/[^a-z]/g, ""));
  const [first, last] = [w[0] ?? "", w.at(-1) ?? ""];
  return !!local && ((last.length > 2 && local.includes(last)) || (first.length > 2 && local.startsWith(first)) || (!!first && !!last && local === first[0]! + last));
}

export interface ListContact extends Social { profile: string; name: string; email: string; phone: string; linkedin: string; held: Held | null; mailbox: boolean }
/** What each row gives, one entry for each person it names. The email, phone and LinkedIn profile go to the one whose name the email is
 *  (or the LinkedIn address) when it names two; with one pastor, all of it is theirs. */
export function contactsOf(rows: ListRow[], places: Place[], held: Held[]): { contacts: ListContact[]; unplaced: ListRow[]; nobody: number } {
  const at = new Map<string, Held[]>(), family = new Map<string, string[]>();
  for (const h of held) at.set(h.profile, [...at.get(h.profile) ?? [], h]);
  for (const p of places) if (p.top) family.set(p.top, [...family.get(p.top) ?? [], p.id]);
  const contacts: ListContact[] = [], unplaced: ListRow[] = [];
  let nobody = 0;
  for (const row of rows) {
    const names = namesIn(row.pastor);
    const reach = (x: ListRow | ListContact) => !!(x.email || x.phone || x.linkedin || x.facebook || x.x || x.instagram);
    if (!names.length) { if (reach(row)) nobody++; continue; }
    if (!reach(row)) continue;
    const place = placeOf(row, places);
    if (!place) { unplaced.push(row); continue; }
    const top = place.top ?? place.id, near_ = [place.id, top, ...family.get(top) ?? []].flatMap((id) => at.get(id) ?? []);
    const owner = names.length === 1 ? names[0]! : names.find((n) => row.email && emailOf(row.email, n)) ?? names.find((n) => row.linkedin && emailOf(row.linkedin.split("/in/")[1]! + "@x", n)) ?? names[0]!;
    for (const name of names) {
      // Somebody already named there, or at another site of the same organization, keeps their entry; the details are added to it.
      const mine = name === owner, known = (at.get(place.id) ?? []).find((x) => sameName(x.name, name)) ?? near_.find((x) => sameName(x.name, name)) ?? null;
      if (!mine) continue;
      contacts.push({ profile: known?.profile ?? place.id, name: known?.name ?? name, email: row.email, phone: row.phone, linkedin: row.linkedin,
        ...(row.facebook && { facebook: row.facebook }), ...(row.x && { x: row.x }), ...(row.instagram && { instagram: row.instagram }),
        held: known, mailbox: !!row.email && !emailOf(row.email, name) });
    }
  }
  return { contacts: contacts.filter((c) => c.email || c.phone || c.linkedin || c.facebook || c.x || c.instagram), unplaced, nobody };
}
