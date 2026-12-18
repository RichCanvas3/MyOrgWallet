// Turns the Colorado church directory (ap-demos, apps/demo-directory) into profiles of this one: each church once, under the listing it
// already has here when the evidence says which that is. It adds the larger organization over a church's locations, who leads each one,
// and who they belong with.
//
// What stays out, on purpose: the demo's made-up records, everything Google Places says except its Place ID (its terms), and the source
// data's guesses at the race of a church, which came from names and photos.
import { officeBox } from "../src/church-contacts";
import { createHash } from "node:crypto";
import { domainOf } from "../src/domains";
import { traditionOf } from "../src/classify";
import { bodyNamed, denominationOf, faithOf } from "./denominations";
import { areaOf, type Community, type Named, type Relation, type SourceRow } from "../src/profile/community";
import { organizationSiteUrl } from "../src/profile/organization-sites";
import { personKey } from "../src/profile/person-record";
import { matchKey, nameKey } from "../src/store";

type Leader = { role: string; name: string; imageUrl?: string; /** The page that names them. */ url?: string; /** What that page says they do. */ duties?: string; /** Who names them, when it is not the church's own list: a label of `publishers`. */ from?: string; note?: string; board?: boolean };
export interface Candidate { crowdChurchId: string; demoId: string; preferredName: string; competingNames: string[]; city?: string; address?: string; website?: string; denominationLabel?: string; denominationUri?: string; sourceRecordIds: string[]; socials: { platform: string; url: string; active?: boolean }[]; leadership?: Leader[]; phone?: string; serviceTimes?: string; foundedYear?: string; sizeTier?: string; techStack?: string[]; missionStatement?: string; about?: string; beliefs?: string; ministries?: string[]; ministryDetails?: { name: string; website?: string }[]; networks?: string[]; partners?: string[]; verificationState: string; liveness?: { status: string; reasons: string[] }; geo?: { lat: number; lng: number; source: string }; places: string[]; /** Found by scripts/church-join: its tax ID, the map listings it has here, and the languages it says it worships in. */ ein?: string; listings?: string[]; languages?: string[]; /** A ministry, a mission or another faith organization, not a congregation. */ organization?: boolean }
export interface Source { id: string; dataset: string; rawName: string; rawCity?: string; rawAddress?: string; rawWebsite?: string; rawDenomination?: string; rawEmail?: string; rawParentOrg?: string; rawNote?: string; observedAt: string; sourceUrl?: string }
export interface Group { orgId: string; name: string; website?: string; campusCandidateIds: string[]; affiliationKind: string; resolutionReason: string }
export interface Exported { candidates: Candidate[]; organizations: Group[]; sources: Source[]; networks: [string, string | null][] }
export interface Held { nonprofits: { ein: string; name: string; dba: string | null; street: string | null; city: string | null; zip: string | null }[]; places: { id: string; name: string; city: string | null; ein: string | null }[]; websites: { o: string; d: string }[] }

export interface Person { id: string; name: string; at: { profile: string; key: string; role: string; board: boolean; photo: string; source: string; url: string; duties: string; found: Named[] }[] }
export interface Built { /** The candidates it was made from. */ from: string[]; id: string; listing: string; keys: string[]; place?: { id: string; name: string; city: string; faith: string | null; organization?: boolean }; fields: Record<string, unknown>; community: Community; relations: Relation[]; how: string }

export const publishers: Record<string, string> = { "denomination-directory": "Denomination directory", "osm-places": "© OpenStreetMap contributors", "overture": "Overture Maps", "irs-list": "IRS tax-exempt organizations", "co-register": "Colorado Secretary of State", "own-site": "Church website", "sbc-list": "Southern Baptist Convention church directory", "web-social-crawl": "Public websites and social pages", "civic-open-data": "Open civic data", "web-tech-crawl": "Church website", "commercial-list": "Commercial church directory, 2023", "web-enrichment": "Church website", "fr-richcanvas": "Front Range church graph, August 2024", "global-church-api": "Global.Church",
  // Who names the people.
  "site-read": "Church website, read December 2026", "irs-990": "IRS Form 990", "archden": "Archdiocese of Denver clergy directory", "pca-list": "Presbyterian Church in America directory", "opc-list": "Orthodox Presbyterian Church directory", "ucc-list": "Rocky Mountain Conference (UCC) directory", "oca-list": "Orthodox Church in America directory", "mennonite-list": "Mountain States Mennonite Conference directory" };
/** Which of two places to believe about a title: the church's own page read now, its denomination, an older list, a tax filing, a register. */
const trust: Record<string, number> = { "site-read": 5, "archden": 4, "pca-list": 4, "opc-list": 4, "ucc-list": 4, "oca-list": 4, "mennonite-list": 4, "irs-990": 2, "co-register": 1 };
/** "Rev. Mark T. Feldmeir" and "MARK FELDMEIR" at one church. */
export const samePerson = (n: string) => { const w = nameKey(tidy(n).replace(/^(?:(?:the|very|most|right|rt\.?|rev(?:erend)?\.?|dr\.?|fr\.?|father|pastor|bishop|deacon|dcn\.?|msgr\.?|mr\.?|mrs\.?|ms\.?|sr\.?|sister|br\.?|brother|rabbi|canon|elder|minister)\s+)+/i, "").replace(/,.*$/, "")).split(" ").filter((x) => x && !/^(?:JR|SR|II|III|IV)$/.test(x)), one = w.length > 2 ? w.filter((x, i) => !i || x.length > 1) : w; return one.length < 2 ? one.join(" ") : one[0] + " " + one.at(-1); };
const hash = (s: string, n = 24) => createHash("sha256").update(s).digest("hex").slice(0, n);
const uuid = (s: string) => { const h = hash(s, 32); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`; };
const small = new Set(["a", "an", "and", "at", "by", "de", "del", "en", "for", "in", "la", "las", "los", "of", "on", "the", "to", "y"]);
const initials = /^(?:lds|sbc|umc|efc|efca|elca|lcms|pca|pcusa|ame|cme|cogic|rccg|noi|usa|co|ucc|ymca|ywca|ii|iii|iv|abf|cctr|brbc|livwe|usafa|nw|ne|sw|se|bv)$/i;
/** "SONRISE APARTMENTS CHURCH" and "denver inner city parish" as names are written. A name with both cases is left alone. */
export function tidy(name: string): string {
  const n = name.normalize("NFC").replace(/[​-‏﻿]/g, "").replace(/\s+/g, " ").replace(/\s*[|]\s*(?:home|welcome).*$/i, "").trim().replace(/[\s,;–-]+$/, "");
  if (/[a-z]/.test(n) && /[A-Z]/.test(n)) return n;
  return n.toLowerCase().split(" ").map((w, i) => initials.test(w) ? w.toUpperCase() : i && small.has(w) ? w : w.replace(/(^|[-(/.'’&"])(\p{L})(?=\p{L}|\.|$)/gu, (m, a: string, b: string) => /['’]/.test(a) && /['’]s$/i.test(w) ? m : a + b.toUpperCase())).join(" ");
}
/** Two people printed as one become two. Null when it does not name a person. */
export function namesIn(printed: string): string[] {
  const n = tidy(printed).replace(/^["'“]+|["'”]+$/g, "");
  if (/\d|@|https?:|\?|\b(?:church|office|staff|team|ministr(?:y|ies)|vacant|tbd|position|open|unknown|contact|parish|school|pastor search|committee)\b/i.test(n) || n.length > 80) return [];
  const pair = /^(\p{L}[\p{L}.'’-]*)\s+(?:&|and)\s+(.+)$/iu.exec(n);
  if (pair) { const last = pair[2]!.trim().split(" "); return last.length < 2 ? [] : [`${pair[1]} ${last.slice(1).join(" ")}`, last.join(" ")].flatMap(namesIn); }
  if (/[&/]|\band\b/i.test(n)) return [];
  const bare = n.replace(/^(?:(?:the|very|most|right|rt\.?|rev(?:erend)?\.?|dr\.?|fr\.?|father|pastor|bishop|deacon|dcn\.?|msgr\.?|mr\.?|mrs\.?|ms\.?|sr\.?|sister|br\.?|brother|rabbi|canon)\s+)+/i, "").replace(/,.*$/, "");
  return bare.split(" ").filter((w) => /\p{L}/u.test(w)).length >= 2 ? [n] : [];
}
const role = (r: string) => { const t = tidy(r).slice(0, 120); return /^(?:leader|contact|staff|member|team)$/i.test(t) ? "" : t; };
const short: Record<string, string> = { SPGS: "Springs", JCT: "Junction", VLG: "Village", FT: "Fort", HTS: "Heights", HGTS: "Heights", "RNCH": "Ranch", LK: "Lake", CTY: "City", PK: "Park", MTN: "Mountain", SPR: "Springs", HGHLNDS: "Highlands", HGLNDS: "Highlands", GRND: "Grand", SPRGS: "Springs", SPRINGSS: "Springs", VILLAG: "Village" };
export const town = (c?: string | null) => { const t = (c ?? "").replace(/,.*$/, "").trim().split(/\s+/).map((w, _, all) => short[w.toUpperCase()] ?? (all.join("") === all.join("").toUpperCase() ? tidy(w) : w)).join(" "); return !t || /unknown|\d/i.test(t) ? "" : /^canon city$/i.test(t) ? "Cañon City" : tidy(t); };
/** "615 Evans St, Erie, CO 80516" is a street and a ZIP code. */
export function streetOf(address?: string, city = ""): { street: string; postalCode: string } {
  const a = (address ?? "").replace(/\s+/g, " ").trim(), postalCode = /(?:CO|Colorado|,)\s*,?\s*(8[01]\d{3})(?:-\d{4})?\b|\b(8[01]\d{3})\s*(?:,?\s*(?:USA|United States))?$/.exec(a)?.slice(1).find(Boolean) ?? "";
  let street = a.replace(/,?\s*(?:USA|United States)\.?$/i, "").replace(/,?\s*\b8[01]\d{3}(?:-\d{4})?\b\.?$/, "").replace(/,?\s*\b(?:CO|Colorado)\b\.?$/i, "").replace(/[\s,]+$/, "");
  if (city && street.toLowerCase().endsWith(city.toLowerCase())) street = street.slice(0, -city.length).replace(/[\s,.]+$/, "");
  return { street: /^\d+\w?\s+\S/.test(street) && street.length <= 120 && !/[<>@]/.test(street) ? tidy(street.split(/,\s*(?=[A-Z][a-z]+$)/)[0]!) : "", postalCode };
}
/** "3325 S Federal Blvd" and "3325 South Federal Boulevard, 80110" are one door. */
export const door = (s: string) => { const w = nameKey(s).split(" ").filter((x) => !/^(?:N|S|E|W|NW|NE|SW|SE|NORTH|SOUTH|EAST|WEST)$/.test(x)); return /^\d/.test(w[0] ?? "") && w[1] ? w[0] + " " + w[1] : ""; };
/** "Saint John's Lutheran Church" and "St Johns Lutheran Church of Denver" in one town. The kind of church stays in the name. */
export const loose = (n: string, city: string) => { const t = nameKey(city), w = " " + matchKey(n.replace(/['’]/g, "")).replace(/\bSAINTS?\b|\bSTS\b/g, "ST").replace(/\b1ST\b/g, "FIRST").replace(/\b(?:CTR|CNTR)\b/g, "CENTER").replace(/\bCMNTY\b/g, "COMMUNITY").replace(/\bUMC\b/g, "UNITED METHODIST").replace(/\bFLWSHP\b/g, "FELLOWSHIP") + " "; const k = (t ? w.replace(" OF " + t + " ", " ").replace(" IN " + t + " ", " ").replace(" " + t + " ", " ") : w).replace(/ (?:THE|CHURCH|OF|AND|A) (?:(?:THE|CHURCH|OF|AND|A) )*/g, " ").trim(); return k.split(" ").length > 1 ? k : matchKey(n); };
const plainWords = new Set("CHURCH THE OF AND A CHAPEL COLORADO CAMPUS MINISTRIES MINISTRY INC CENTER COMMUNITY FELLOWSHIP IN AT DENVER SPRINGS SAINT ST INTERNATIONAL EVANGELICAL".split(" "));
export const telling = (n: string) => matchKey(n.replace(/['’]/g, "").replace(/\b(?:saints?|sts?)\b\.?/gi, "St").replace(/\b1st\b/gi, "First").replace(/\bSDA\b/g, "Seventh day Adventist").replace(/\bUMC\b/g, "United Methodist")).split(" ").filter((w) => w.length > 1 && !plainWords.has(w));
export const alike = (a: string, b: string) => { const x = new Set(telling(a)), y = new Set(telling(b)); if (!x.size || !y.size) return matchKey(a) === matchKey(b) ? 1 : 0; const both = [...x].filter((w) => y.has(w)).length; return both / Math.min(x.size, y.size); };
/** A word that says which denomination, not which church: "American Baptist Churches" is not the name over every Baptist church. */
const kindWords = /\b(?:baptist|lutheran|catholic|methodist|united|presbyterian|episcopal|orthodox|adventist|seventh|day|pentecostal|congregational|christian|bible|american|southern|assembl(?:y|ies)|god|christ|first|reformed|evangelical|free|apostolic|nazarene|church(?:es)?)\b/gi;
const sameHouse = (a: string, b: string) => { const x = a.replace(kindWords, " "), y = b.replace(kindWords, " "); return telling(x).length && telling(y).length ? alike(x, y) >= .5 : matchKey(a) === matchKey(b); };
/** The language or country a congregation names itself by. One that meets in another church's building is still its own church. */
export const tongueOf = (n: string) => /\b(romanian|korean|chinese|vietnamese|hmong|khmer|cambodian|lao|burmese|karen|chin|nepali|bhutanese|indonesian|filipino|japanese|thai|ethiopian|eritrean|oromo|amharic|sudanese|congolese|nigerian|ghanaian|kenyan|liberian|arabic|russian|ukrainian|slavic|polish|german|brazilian|hungarian|finnish|samoan|tongan|marshallese|navajo|indian)\b/i.exec(n)?.[1]?.toLowerCase() ?? (/\b(iglesia|templo|ministerios?|cristiana?|hispan[ao]|hispanic|spanish|dios|bautista|comunidad|casa de|centro cristiano)\b/i.test(n) ? "spanish" : "");
/** Nothing that places an organization which may shelter people is carried over. */
export const guarded = (n: string) => /crisis|domestic violence|safe ?house|shelter|trafficking|women.?s? resource|house of hope|safe haven|\brehab|recovery (?:home|house|center)|sober|transitional|maternity|women.?s? (?:home|refuge|haven)|battered|runaway|asylum|refugee|house of refuge|refuge ministr|woven in refuge|homeless/i.test(n);
export const link = (u?: string) => {
  let t = (u ?? "").trim();
  if (/^https?:\/\/(?:www\.)?google\.[a-z.]+\/url/i.test(t)) try { t = new URL(t).searchParams.get("url") ?? ""; } catch { t = ""; }
  t = /^https?:\/\//i.test(t) ? t : t && /^[\w.-]+\.[a-z]{2,}/i.test(t) ? "https://" + t : "";
  return domainOf(t) && t.length <= 200 && !/[\s<>"]/.test(t) ? t.replace(/[?#].*$/, "") : "";
};
const networkNames: Record<string, string> = { "Converge Rock Mountain": "Converge Rocky Mountain", "Colorado council of churches": "Colorado Council of Churches", "U.S. Conferene of Mennonite Brethren Churches": "U.S. Conference of Mennonite Brethren Churches", "Archdioces of Denver": "Archdiocese of Denver", "the church of jesus christ of latter-day saints": "The Church of Jesus Christ of Latter-day Saints", "Jehovahs Witnesses": "Jehovah’s Witnesses", "The Calvary": "Calvary Chapel", "Disciples of Christ": "Christian Church (Disciples of Christ)" };
const weight: Record<string, number> = { "web-enrichment": 4, "web-social-crawl": 3, "denomination-directory": 3, "commercial-list": 3, "global-church-api": 2 };
const slug = (s: string) => nameKey(s).toLowerCase().replace(/ /g, "-").slice(0, 60);
const clip = (s: string | undefined, n: number) => { const t = (s ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/[ \t]+/g, " ").trim(); return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…"; };

interface Church { c: Candidate[]; name: string; city: string; street: string; zip: string; website: string; parent?: string; ids: string[] }

export function build(x: Exported, held: Held, at: string) {
  const source = new Map(x.sources.map((s) => [s.id, s])), left = { notChurch: 0, merged: 0, names: 0, photos: 0 };
  const rows = (c: Candidate[]) => c.flatMap((k) => k.sourceRecordIds.map((i) => source.get(i)!)).filter(Boolean);
  const read = (c: Candidate): Church => {
    const s = rows([c]), city = town(c.city) || town(s.map((r) => r.rawCity).find((v) => town(v))), key = matchKey(c.preferredName);
    const name = tidy([c.preferredName, ...c.competingNames].filter((n) => matchKey(n) === key).sort((a, b) => Number(/[a-z]/.test(b) && /[A-Z]/.test(b)) - Number(/[a-z]/.test(a) && /[A-Z]/.test(a)))[0] ?? c.preferredName);
    const printed = [c.address, ...s.map((r) => r.rawAddress)].map((a) => streetOf(a, city)), street = printed.find((p) => p.street)?.street ?? "";
    return { c: [c], name, city, street, zip: printed.find((p) => p.postalCode && (!street || door(p.street) === door(street)))?.postalCode ?? printed.find((p) => p.postalCode)?.postalCode ?? "", website: link(c.website) || s.map((r) => link(r.rawWebsite)).find(Boolean) || "", ids: [c.crowdChurchId] };
  };
  let churches = x.candidates.filter((c) => { const no = rows([c]).some((s) => /^not a church/i.test(s.rawNote ?? "")) || nameKey(c.preferredName).length < 3; if (no) left.notChurch++; return !no; }).map(read);
  // ── The same church twice: the same door and a like name, or the same name in the same town where one of them has no address.
  const join = (a: Church, b: Church): Church => { left.merged++; const [m, n] = a.c[0]!.sourceRecordIds.length >= b.c[0]!.sourceRecordIds.length ? [a, b] : [b, a]; return { ...m, c: [...m.c, ...n.c], ids: [...m.ids, ...n.ids], street: m.street || n.street, zip: m.zip || n.zip, website: m.website || n.website, city: m.city || n.city }; };
  const pool = new Map<string, Church[]>();
  for (const ch of churches) {
    const keys = [ch.city && "n" + matchKey(ch.name) + "|" + ch.city, ch.city && "l" + loose(ch.name, ch.city) + "|" + ch.city, door(ch.street) && "d" + door(ch.street) + "|" + ch.city, domainOf(ch.website) && "w" + domainOf(ch.website)].filter(Boolean) as string[];
    const twin = keys.flatMap((k) => pool.get(k) ?? []).find((o) => {
      const sameDoor = door(o.street) && door(o.street) === door(ch.street), sameName = matchKey(o.name) === matchKey(ch.name) || (!!ch.city && o.city === ch.city && loose(o.name, o.city) === loose(ch.name, ch.city)), open = !door(o.street) || !door(ch.street), near = !o.city || !ch.city || o.city === ch.city;
      const d = domainOf(o.website), same = !!d && d === domainOf(ch.website);
      return near && ((sameDoor && (sameName || alike(o.name, ch.name) >= .99 || same)) || (sameName && open && (same || (o.city === ch.city && !(d && domainOf(ch.website))))));
    });
    if (twin) Object.assign(twin, join(twin, ch)); else for (const k of keys.length ? keys : ["x" + ch.ids[0]]) pool.set(k, [...pool.get(k) ?? [], ch]);
  }
  churches = [...new Set([...pool.values()].flat())];
  // ── The same name in the same town again, now without "of <town>": one telephone, one website, or one record that gives no address and
  // nothing that disagrees. Locations of one organization stay apart, and so do names many congregations in a town share.
  const together = new Map<string, Set<string>>(); for (const g of x.organizations) if (g.campusCandidateIds.length > 1) for (const i of g.campusCandidateIds) together.set(i, new Set(g.campusCandidateIds));
  const base = (n: string, city: string) => { const w = " " + matchKey(n.replace(/['’]/g, "")).replace(/\bSAINTS?\b/g, "ST") + " ", t = nameKey(city); return w.replace(new RegExp(` (?:(?:OF|IN|AT) )?${t}(?: (?:CO|COLORADO))? $`), " ").replace(/ (?:THE|OF|IN|AT|A|AND) (?:(?:THE|OF|IN|AT|A|AND) )*/g, " ").trim(); };
  const call = (c: Church) => new Set(c.c.map((k) => (k.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").slice(0, 10)).filter((v) => v.length === 10)), size = (c: Church) => rows(c.c).length, named = new Map<string, Church[]>();
  for (const ch of [...churches].sort((a, b) => size(b) - size(a))) {
    const k = ch.city && base(ch.name, ch.city); if (!k || /LATTER DAY|JEHOVAH|^CHURCH CHRIST$|^(?:SEVENTH DAY ADVENTIST )?CHURCH$/.test(k)) continue;
    const at = k + "|" + ch.city, twin = (named.get(at) ?? []).find((o) => {
      if (tongueOf(o.name) !== tongueOf(ch.name) || o.ids.some((i) => ch.ids.some((j) => together.get(i)?.has(j)))) return false;
      const a = call(o), b = call(ch), d = domainOf(o.website), e = domainOf(ch.website), far = !!door(o.street) && !!door(ch.street) && door(o.street) !== door(ch.street);
      return [...a].some((v) => b.has(v)) || (!!d && d === e) || (!far && ((!(d && e) && !(a.size && b.size)) || (size(o) >= 5 && size(ch) <= 2)));
    });
    if (twin) { Object.assign(twin, join(twin, ch)); churches = churches.filter((c) => c !== ch); } else named.set(at, [...named.get(at) ?? [], ch]);
  }
  const byId = new Map(churches.flatMap((ch) => ch.ids.map((i) => [i, ch] as const)));
  // ── One organization with several locations, or only one website between them.
  const parents: { key: string; name: string; website: string; sites: Church[] }[] = [], sharing: Church[][] = [], networks = new Map<Church, string>();
  for (const g of x.organizations) {
    const sites = [...new Set(g.campusCandidateIds.map((i) => byId.get(i)).filter((v) => !!v))];
    if (g.affiliationKind === "network") { for (const s of sites) networks.set(s, g.name); continue; }
    if (sites.length < 2) continue;
    const name = tidy(g.name), family = sites.filter((s) => sameHouse(name, s.name) || rows(s.c).some((r) => r.rawParentOrg && alike(r.rawParentOrg, name) >= .5));
    if (family.length > 1) { parents.push({ key: g.orgId, name, website: link(g.website), sites: family }); for (const s of family) s.parent = g.orgId; }
    if (family.length < sites.length) sharing.push(sites);
  }
  // ── Which listing of this directory is it?
  const domains = new Map<string, Set<string>>(), index = <T>(list: T[], key: (t: T) => string[]) => { const m = new Map<string, T[]>(); for (const t of list) for (const k of new Set(key(t))) if (k) m.set(k, [...m.get(k) ?? [], t]); return m; };
  for (const w of held.websites) domains.set(w.d, (domains.get(w.d) ?? new Set()).add(w.o));
  const irs = new Map(held.nonprofits.map((n) => [n.ein, n])), place = new Map(held.places.map((p) => [p.id, p]));
  const irsNames = index(held.nonprofits, (n) => [matchKey(n.name), n.dba ? matchKey(n.dba) : ""]), irsDoors = index(held.nonprofits, (n) => [door(n.street ?? "") && door(n.street!) + "|" + town(n.city)]), placeNames = index(held.places, (p) => [matchKey(p.name) + "|" + town(p.city)]);
  const irsLoose = index(held.nonprofits, (n) => town(n.city) ? [n.name, n.dba ?? ""].filter(Boolean).map((v) => loose(v, town(n.city)) + "|" + town(n.city)) : []), placeLoose = index(held.places, (p) => [loose(p.name, town(p.city)) + "|" + town(p.city)]), churchLoose = index(churches, (c) => [loose(c.name, c.city) + "|" + c.city]);
  const one = <T>(l: T[]) => l.length === 1 ? l[0] : undefined;
  /** The IRS organization, and what says so. A name alone is never enough unless nothing else in Colorado has it. */
  function einFor(o: { name: string; city: string; street: string; zip: string; website: string }, whole: boolean): [string, string] | null {
    const key = matchKey(o.name), named = irsNames.get(key) ?? [], near = loose(o.name, o.city) + "|" + o.city, here = o.city ? one(named.filter((n) => town(n.city) === o.city)) ?? ((churchLoose.get(near)?.length ?? 0) < 2 ? one(irsLoose.get(near) ?? []) : undefined) : undefined, doors = irsDoors.get(door(o.street) + "|" + o.city) ?? [];
    const atDoor = one(doors.filter((n) => alike(n.name, o.name) >= .6)) ?? one(doors.filter((n) => n.dba && alike(n.dba, o.name) >= .6));
    if (atDoor) return [atDoor.ein, "address and name"];
    if (here && telling(o.name).length) return [here.ein, "name and town"];
    const d = domainOf(o.website), owner = d ? one([...domains.get(d) ?? []].filter((w) => w.startsWith("ein:")).map((w) => irs.get(w.slice(4))!).filter(Boolean)) : undefined;
    if (owner && (alike(owner.name, o.name) >= .6 || (whole && alike(owner.name, o.name) > 0))) return [owner.ein, "website and name"];
    const only = one(named);
    if (only && telling(o.name).length >= 2 && (whole || (o.zip && only.zip?.startsWith(o.zip)))) return [only.ein, "the only one of that name in Colorado"];
    return null;
  }
  const taken = new Map<string, string>(), out: Built[] = [], profileOf = new Map<Church, string>(), parentId = new Map<string, string>();
  const listings = (o: Church | { name: string; city: string; website: string }) => {
    const near = loose(o.name, o.city) + "|" + o.city, named = placeNames.get(matchKey(o.name) + "|" + o.city) ?? ((churchLoose.get(near)?.length ?? 0) < 2 ? placeLoose.get(near) : undefined) ?? [], d = domainOf(o.website);
    const known = "c" in o ? o.c.flatMap((c) => c.listings ?? []).flatMap((i) => place.get(i) ?? []) : [];
    const web = d ? [...domains.get(d) ?? []].flatMap((w) => place.get(w) ?? []).filter((p) => alike(p.name, o.name) >= .8 && (!o.city || town(p.city) === o.city)) : [];
    return [...new Map([...known, ...named, ...web].map((p) => [p.id, p])).values()];
  };
  /** One of its locations is usually at the address on the tax record. */
  const einOfWhole = (o: { name: string; website: string }, sites: Church[]) => { for (const s of sites) { const doors = irsDoors.get(door(s.street) + "|" + s.city) ?? [], hit = one(doors.filter((n) => alike(n.name, o.name) >= .6 || (n.dba && alike(n.dba, o.name) >= .6))); if (hit) return [hit.ein, "address and name"] as [string, string]; } for (const s of sites) { const hit = einFor({ ...s, name: o.name, website: o.website || s.website }, true); if (hit) return hit; } return null; };
  const joined = (o: object): [string, string] | null => { const n = "c" in o ? one([...new Set((o as Church).c.flatMap((c) => c.ein ?? []))]) : undefined; return n && irs.has(n) ? [n, "address, website or name"] : null; };
  const settle = (o: { name: string; city: string; street: string; zip: string; website: string }, sites: Church[] | null, own: string): { id: string; listing: string; keys: string[]; place?: Built["place"]; how: string; ein: string } => {
    const places = sites ? [] : listings(o), hit = (sites ? einOfWhole(o, sites) : einFor(o, false) ?? joined(o)) ?? (one([...new Set(places.flatMap((p) => p.ein ?? []))]) ? [places.find((p) => p.ein)!.ein!, "map listing matched to the IRS"] as [string, string] : null);
    const keys = places.map((p) => p.id), free = keys.filter((k) => !taken.has(k));
    if (hit && !taken.has("ein:" + hit[0])) { const listing = "ein:" + hit[0]; for (const k of [listing, ...free]) taken.set(k, own); return { id: "ein-" + hit[0], listing, keys: free, how: hit[1], ein: hit[0] }; }
    if (free.length) { for (const k of free) taken.set(k, own); return { id: "d-" + hash(free[0]!), listing: free[0]!, keys: free.slice(1), how: "map listing, by name and town", ein: "" }; }
    const listing = "church:" + hash(own, 12);
    return { id: "d-" + hash(listing), listing, keys: [], place: { id: listing, name: o.name, city: o.city, faith: null }, how: "new", ein: "" };
  };
  const emptyCommunity = (): Community => ({ at, otherNames: [], programs: [], platforms: [], support: "observed", sources: [] });
  // The organization over several locations is settled first: the tax ID is its own, not one location's.
  for (const p of parents) {
    const home = p.sites.find((s) => matchKey(s.name) === matchKey(p.name)) ?? p.sites[0]!, s = settle({ name: p.name, city: home.city, street: home.street, zip: home.zip, website: p.website || home.website }, p.sites, "parent:" + p.key), legal = s.ein ? irs.get(s.ein) : undefined;
    parentId.set(p.key, s.id);
    const community = { ...emptyCommunity(), support: "corroborated" as const, sources: [{ publisher: "Grouped from its locations, which share a website or a name", name: p.name, observedAt: at.slice(0, 10), count: p.sites.length }] };
    out.push({ ...s, from: [], community, relations: [], fields: { name: p.name, city: town(legal?.city) || (new Set(p.sites.map((q) => q.city)).size === 1 ? home.city : ""), state: "CO", website: p.website ? new URL(p.website).origin : "", ein: s.ein, mission: clip(p.sites.flatMap((q) => q.c).map((c) => c.missionStatement).find(Boolean), 1200), source: "Colorado church directory", evidence: [] } });
  }
  for (const ch of churches) {
    const s = settle(ch, null, ch.ids[0]!), all = rows(ch.c), hidden = guarded(ch.name), best = <K extends keyof Candidate>(k: K) => ch.c.map((c) => c[k]).find((v) => v && (!Array.isArray(v) || v.length)) as Candidate[K] | undefined;
    profileOf.set(ch, s.id);
    const first = all.find((r) => r.dataset === "web-enrichment") ?? all[0]!, from = publishers[first.dataset] ?? "Colorado church directory", evidence = (["name", ...(ch.city && !hidden ? ["city", "state"] : []), ...(ch.website ? ["website"] : []), ...(best("missionStatement") ? ["mission"] : []), ...(s.ein ? ["ein"] : [])]).map((field) => field === "ein" ? { field, source: "IRS, matched by " + s.how } : { field, source: from, observedAt: first.observedAt, ...(field === "mission" && /^https:/.test(ch.website) && { url: ch.website }) });
    const sites: { platform: string; url: string }[] = [], names: Record<string, "Facebook" | "Instagram" | "YouTube" | "X" | "TikTok" | "LinkedIn"> = { facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", x: "X", twitter: "X", tiktok: "TikTok", linkedin: "LinkedIn" };
    for (const w of ch.c.flatMap((c) => c.socials).filter((w) => w.active !== false)) {
      const host = /^https?:\/\/(?:www\.|m\.)?([a-z]+)\./i.exec(w.url)?.[1]?.toLowerCase() ?? "", platform = names[host], url = platform && organizationSiteUrl(platform, w.url.replace(/^http:/, "https:").replace(/\/\/m\./, "//www.").replace(/[?#].*$/, ""));
      if (url && !sites.some((v) => v.platform === platform) && sites.length < 10) sites.push({ platform: platform!, url });
    }
    const relations: Relation[] = [], relate = (r: Relation) => { if (r.target !== s.id && !relations.some((o) => o.kind === r.kind && o.target === r.target)) relations.push(r); };
    if (ch.parent) relate({ kind: "site-of", target: parentId.get(ch.parent)!, name: parents.find((p) => p.key === ch.parent)!.name, source: "Its locations share a website or a name" });
    const belongs = [...new Set([...ch.c.flatMap((c) => c.networks ?? []), ...(networks.has(ch) ? [networks.get(ch)!] : [])])].map((n) => { const plain = n.replace(/ \(network\)$/, ""); return networkNames[plain] ?? tidy(plain); });
    const tradition = denominationOf([...all.flatMap((r) => r.rawDenomination ? [{ words: r.rawDenomination, weight: weight[r.dataset] ?? 1, source: publishers[r.dataset] }] : []), ...belongs.filter(bodyNamed).map((words) => ({ words, weight: 4 }))], ch.name);
    if (tradition) relate({ kind: "tradition", target: "tradition:" + tradition.id, name: tradition.label, ...(tradition.source && { source: tradition.source }) });
    for (const name of belongs) if (!bodyNamed(name)) relate({ kind: "network-member", target: "network:" + slug(name), name });
    for (const p of best("partners") ?? []) relate({ kind: "partner", target: "named:" + slug(p), name: tidy(p) });
    for (const r of all) if (r.rawParentOrg && r.rawParentOrg.length <= 80 && !/[;/]/.test(r.rawParentOrg) && !ch.parent && matchKey(r.rawParentOrg) !== matchKey(ch.name)) {
      const up = parents.find((p) => matchKey(p.name) === matchKey(r.rawParentOrg!));
      relate({ kind: "parent", target: up ? parentId.get(up.key)! : "named:" + slug(r.rawParentOrg), name: up?.name ?? tidy(r.rawParentOrg), source: publishers[r.dataset] });
    }
    const languages = [...new Set(ch.c.flatMap((c) => c.languages ?? []))], geo = ch.c.map((c) => c.geo).find((g) => g && g.source !== "locality_centroid") ?? best("geo"), live = best("liveness"), programs = new Map<string, { name: string; url?: string }>();
    for (const m of [...ch.c.flatMap((c) => c.ministryDetails ?? []), ...ch.c.flatMap((c) => (c.ministries ?? []).map((name) => ({ name, website: undefined })))]) { const name = clip(tidy(m.name), 100), url = link(m.website); if (name && !programs.has(nameKey(name))) programs.set(nameKey(name), { name, ...(url && { url }) }); }
    const listed = new Map<string, SourceRow>();
    for (const r of all) { const publisher = publishers[r.dataset] ?? r.dataset, k = publisher + nameKey(r.rawName), o = listed.get(k), url = [r.sourceUrl].find((u) => /^https:\/\//.test(u ?? "")); listed.set(k, o ? { ...o, count: (o.count ?? 1) + 1, observedAt: o.observedAt > r.observedAt ? o.observedAt : r.observedAt } : { publisher, name: clip(r.rawName, 160), observedAt: r.observedAt, ...(!hidden && town(r.rawCity) && { place: town(r.rawCity) }), ...(link(r.rawWebsite) && { website: link(r.rawWebsite) }), ...(r.rawDenomination && { tradition: clip(r.rawDenomination, 100) }), ...(url && { url }) }); }
    const email = all.map((r) => r.rawEmail?.trim().toLowerCase()).find((e) => e && /^[^@\s<>]+@[^@\s<>]+\.[a-z]{2,}$/.test(e)), optional = <K extends string>(k: K, v?: string) => v ? { [k]: v } as Record<K, string> : {};
    const community: Community = {
      at, otherNames: [...new Map([...ch.c.flatMap((c) => c.competingNames), ...ch.c.slice(1).map((c) => c.preferredName)].map((n) => [nameKey(n), clip(tidy(n), 160)])).entries()].filter(([k, n]) => k && k !== nameKey(ch.name) && alike(n, ch.name) > 0).map(([, n]) => n).slice(0, 12),
      ...optional("about", clip(best("about"), 2000)), ...optional("beliefs", clip(best("beliefs"), 2000)), ...optional("meetings", hidden ? "" : clip(best("serviceTimes"), 600)), ...optional("founded", /^\d{4}$/.exec(best("foundedYear") ?? "")?.[0]), ...optional("size", best("sizeTier")), ...optional("phone", clip(best("phone"), 60)), ...optional("email", email),
      ...(languages.length && { languages }),
      programs: [...programs.values()].slice(0, 40), platforms: [...new Set(ch.c.flatMap((c) => c.techStack ?? []))].slice(0, 12),
      ...(geo && !hidden && { point: { lat: +geo.lat.toFixed(5), lng: +geo.lng.toFixed(5), exact: geo.source !== "locality_centroid" } }),
      support: ch.c.some((c) => c.verificationState === "multi_source_corroborated") ? "corroborated" : ch.c.some((c) => c.verificationState === "source_attributed") ? "attributed" : "observed",
      ...(live && { working: { level: live.status === "likely_active" ? "likely" : live.status === "likely_inactive" ? "unlikely" : "unclear", reasons: live.reasons.slice(0, 5).map((r) => clip(r, 200)) } }),
      sources: [...listed.values()].slice(0, 20), ...(ch.c.some((c) => c.places.length) && { mapIds: [...new Set(ch.c.flatMap((c) => c.places))].slice(0, 4) }),
    };
    const faith = tradition ? faithOf(tradition.id) : traditionOf(ch.name);
    // The organization's own facts go on its record. A place that may shelter people at risk keeps no telephone, email or meeting times there.
    const facts = Object.fromEntries(Object.entries({ ...(!hidden && { phone: community.phone, email: officeBox(community.email, ch.website), meetings: community.meetings }), founded: community.founded, size: community.size,
      otherNames: community.otherNames.length ? community.otherNames : undefined, tradition: tradition?.label, languages: community.languages, about: community.about, beliefs: community.beliefs }).filter(([, v]) => v != null && v !== ""));
    out.push({ ...s, ...(s.place && { place: { ...s.place, city: hidden ? "" : ch.city, faith, ...(ch.c.every((c) => c.organization) && { organization: true }) } }), from: ch.ids, community, relations, fields: { name: ch.name.slice(0, 200), city: hidden ? "" : ch.city, state: "CO", ...(!hidden && ch.street && { street: ch.street }), ...(!hidden && ch.zip && { postalCode: ch.zip }), website: ch.website, ein: s.ein, mission: clip(best("missionStatement"), 1200), sites, source: "Colorado church directory", ...facts, evidence: [...evidence, ...Object.keys(facts).map((field) => ({ field, source: from, observedAt: first.observedAt }))] } });
  }
  for (const group of sharing) for (const a of group) for (const b of group) if (a !== b && !(a.parent && a.parent === b.parent)) { const r = out.find((o) => o.id === profileOf.get(a))!; if (r.relations.filter((v) => v.kind === "shares-website").length < 8) r.relations.push({ kind: "shares-website", target: profileOf.get(b)!, name: b.name }); }
  // What every location of an organization says about who it belongs with is said of the organization.
  for (const p of parents) {
    const whole = out.find((o) => o.id === parentId.get(p.key))!, sites = p.sites.map((s) => out.find((o) => o.id === profileOf.get(s))!);
    for (const r of sites[0]!.relations) if ((r.kind === "tradition" || r.kind === "network-member") && sites.every((s) => s.relations.some((v) => v.target === r.target) || !s.relations.some((v) => v.kind === r.kind))) whole.relations.push(r);
  }
  // ── The people. One name within one organization and its locations is one person. The same name at an unrelated church is not.
  const known = new Map<string, string>(), believed = new Map<object, number>(), people = new Map<string, Person>(), pictured = new Map<string, Set<string>>();
  for (const ch of churches) for (const l of ch.c.flatMap((c) => c.leadership ?? [])) if (l.imageUrl) pictured.set(l.imageUrl, (pictured.get(l.imageUrl) ?? new Set()).add(nameKey(l.name)));
  for (const ch of churches) {
    const profile = profileOf.get(ch)!, family = ch.parent ? parentId.get(ch.parent)! : profile, src = rows(ch.c).find((r) => r.dataset === "web-enrichment" || (r.dataset === "own-site" && !!ch.c.some((c) => c.leadership?.some((l) => l.url)))) ?? rows(ch.c).find((r) => ["fr-richcanvas", "denomination-directory"].includes(r.dataset)) ?? rows(ch.c)[0]!;
    for (const l of ch.c.flatMap((c) => c.leadership ?? [])) {
      const names = namesIn(l.name);
      if (!names.length) left.names++;
      for (const name of names) {
        // A person found again under another spelling keeps the directory ID of the first.
        const alias = family + "|" + samePerson(name), id = known.get(alias) ?? "person-" + uuid(family + "|" + nameKey(name)), p = people.get(id) ?? { id, name, at: [] }, title = role(l.role), old = p.at.find((a) => a.profile === profile);
        known.set(alias, id);
        // One picture under several names is a banner or a placeholder, and a couple's picture is not one person's.
        const photo = names.length === 1 && /^https:\/\/[^\s<>"]{6,700}$/.test(l.imageUrl ?? "") && pictured.get(l.imageUrl!)!.size === 1 ? l.imageUrl! : "";
        if (l.imageUrl && !photo) left.photos++;
        people.set(id, p);
        const source = publishers[l.from ?? src.dataset] ?? "Colorado church directory", url = /^https:\/\//.test(l.url ?? "") ? l.url! : !l.from && /^https:\/\//.test(ch.website) ? ch.website : "";
        const entry: Named = { source, ...(title && { role: title }), ...(url && { url }), ...(l.note && { note: l.note }) }, board = l.board ?? (/\b(?:board|trustees?|vestry)\b/i.test(title) && !/pastor|assistant|secretary to/i.test(title)), much = trust[l.from ?? ""] ?? 3;
        if (old) {
          old.photo ||= photo; old.duties ||= l.duties ?? ""; old.board ||= board;
          if (!old.found.some((f) => f.source === source && f.url === entry.url)) old.found.push(entry);
          const was = believed.get(old) ?? 3;
          if (title && (!old.role || much > was || (much === was && areaOf(title) !== "staff" && areaOf(old.role) === "staff"))) { Object.assign(old, { role: title }, l.from && { source, url: url || old.url }); believed.set(old, much); }
          continue;
        }
        const made = { profile, key: personKey({ name }), role: title, board, photo, source, url, duties: l.duties ?? "", found: [entry] }; believed.set(made, much); p.at.push(made);
      }
    }
  }
  return { profiles: out, people: [...people.values()], left };
}
