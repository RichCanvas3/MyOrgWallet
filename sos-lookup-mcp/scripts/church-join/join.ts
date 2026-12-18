// @ts-nocheck — a one-off data script over loosely typed exports.
import { readFileSync, writeFileSync } from "node:fs";
import { tongueOf, door, loose, alike, telling, guarded, town, link, streetOf, tidy } from "../churches";
import { domainOf } from "../../src/domains";
import { matchKey, nameKey } from "../../src/store";
const S = (process.env.CHURCH_DATA + "/"), J = (f: string) => JSON.parse(readFileSync(S + f, "utf8"));
export type R = { src: string; id: string; name: string; alt: string[]; city: string; street: string; zip: string; web: string; phone?: string; lat?: number; lon?: number; denom?: string; hours?: string; conf?: number; origin?: string[]; socials?: string[]; ein?: string; cat?: string; kind?: string; status?: string };
const rows: R[] = [], drop: Record<string, number> = {}; const no = (k: string) => { drop[k] = (drop[k] ?? 0) + 1; };
const congregation = /\b(church|iglesia|chapel|parish|cathedral|synagogue|temple|mosque|masjid|fellowship|tabernacle|congregation|templo|ministerio|ministerios|worship|assembly|baptist|lutheran|methodist|catholic|presbyterian|episcopal|orthodox|nazarene|adventist|pentecostal|apostolic|foursquare|vineyard|kingdom hall|ward|islamic|buddhist|zen|hindu|gurdwara|sikh|quaker|friends meeting|bible|gospel|christian|christ|jesus|god|cristiana?|dios|faith|grace|calvary|community church)\b/i;
const notOne = /\b(school|academy|preschool|daycare|child ?care|learning center|cemetery|mortuary|funeral|thrift|bookstore|book store|store|supply|university|college|seminary|hospital|apartments|foundation|credit union|camp|retreat|hotel|wedding|venue|museum|food (?:bank|pantry)|counseling|radio|publishing|construction|realty|photography|cleaning|consulting|insurance|llc|parking|playground|rectory|parish hall|gymnasium|office building|columbarium|historic(?:al)? (?:site|marker|society)|lodge|masonic|elks|eagles)\b/i;
for (const e of J("val/osm/co.json").elements) {
  const t = e.tags ?? {}, name = t.name?.trim(); if (!name) continue;
  const pow = t.amenity === "place_of_worship", b = /^(church|chapel|cathedral|temple|mosque|synagogue)$/.test(t.building ?? "");
  if (Object.keys(t).some((k) => /^(disused|abandoned|was|demolished|removed):/.test(k)) || t.disused === "yes" || t.historic === "ruins") { no("osm closed"); continue; }
  if (!pow && !(b && congregation.test(name) && !t.amenity && !t.shop && !t.tourism)) { no("osm other kind"); continue; }
  if (notOne.test(name) && !/church|iglesia/i.test(name)) { no("osm not a congregation"); continue; }
  rows.push({ src: "osm", id: `${e.type}/${e.id}`, name, alt: [t.alt_name, t.official_name, t.old_name && "", t["name:es"]].filter(Boolean), city: town(t["addr:city"]), street: t["addr:housenumber"] && t["addr:street"] ? `${t["addr:housenumber"]} ${t["addr:street"]}` : "", zip: (t["addr:postcode"] ?? "").slice(0, 5), web: link(t.website ?? t["contact:website"] ?? t.url), phone: t.phone ?? t["contact:phone"], lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, denom: t.denomination, kind: t["gnis:feature_id"] && !t["addr:street"] && !t.website && !t.phone ? "gnis" : "", hours: t.service_times, cat: t.religion });
}
for (const o of J("val/ov.json")) {
  if (o.state && !/^(US-)?CO$|^Colorado$/i.test(o.state)) { no("overture other state"); continue; }
  if (/closed/.test(o.st ?? "")) { no("overture closed"); continue; }
  const pow = /place_of_worship/.test(o.basic ?? ""), org = o.basic === "religious_organization";
  if (!pow && !(org || (o.basic == null)) ) { no("overture other kind"); continue; }
  if ((notOne.test(o.name) && !/\b(church|iglesia|chapel)\b/i.test(o.name)) || /\b(school|preschool|academy|cemetery|thrift|daycare)\s*$/i.test(o.name)) { no("overture not a congregation"); continue; }
  if (!pow && !/\b(church|iglesia|chapel|parish|cathedral|synagogue|temple|mosque|masjid|fellowship|tabernacle|congregation|templo|ward|assembly of god|baptist|lutheran|worship center|christian center)\b/i.test(o.name)) { if ((o.conf ?? 0) < .6 || !org || /\b(?:wedding|photo|llc|real estate|insurance|construction|salon|spa|tarot|psychic|reiki|astrolog)/i.test(o.name)) { no("overture organization, unsure"); continue; } }
  rows.push({ src: "overture", id: o.id, name: o.name.trim(), alt: [], city: town(o.city), street: streetOf(o.street ?? "", o.city ?? "").street, zip: (o.zip ?? "").slice(0, 5), web: link((o.websites ?? []).find((w: string) => !/facebook|instagram|youtube|google/.test(w))), phone: o.phone ?? undefined, lat: o.lat, lon: o.lon, conf: o.confidence, origin: o.src, socials: [...o.socials ?? [], ...(o.websites ?? []).filter((w: string) => /facebook|instagram|youtube/.test(w))], cat: o.category, kind: pow ? "pow" : "org" });
}
for (const i of [0, 1, 2, 3, 4]) for (const n of J(`church/co/np${i}.json`)) {
  if (n.church !== 1 && n.cause !== "X") continue;
  rows.push({ src: "irs", id: n.ein, ein: n.ein, name: tidy(n.name), alt: n.dba && telling(n.dba).length ? [tidy(n.dba)] : [], city: town(n.city), street: /^\s*(p\.? ?o\.?|box)\b/i.test(n.street ?? "") ? "" : n.street ?? "", zip: (n.zip ?? "").slice(0, 5), web: "" });
}
// The Southern Baptist Convention's own list: its churches, each with a town and ZIP code.
for (const b of J("val/sbc.json")) rows.push({ src: "sbc", id: b.url, name: b.name.replace(/,\s*[A-Z][\w ]+$/, "").replace(/^.* dba /i, ""), alt: / dba /i.test(b.name) ? [b.name.replace(/ dba .*$/i, "")] : [], city: town(b.city), street: "", zip: b.zip, web: link(b.web), phone: b.phone, denom: "Southern Baptist Convention", conf: .9 } as any);
console.log("rows", rows.reduce<Record<string, number>>((m, r) => ({ ...m, [r.src]: (m[r.src] ?? 0) + 1 }), {}), "left out", drop);
// What is here already.
const built = J("church/built2.json").profiles; const have: R[] = built.map((p: any) => ({ src: "here", id: p.id, name: p.fields.name, alt: p.community.otherNames, city: p.fields.city, street: p.fields.street ?? "", zip: p.fields.postalCode ?? "", web: p.fields.website ?? "", lat: p.community.point?.lat, lon: p.community.point?.lng, ein: p.ein, kind: p.relations.some((r: any) => r.kind === "site-of") ? "site" : built.some((q: any) => q.relations[0]?.kind === "site-of" && q.relations[0].target === p.id) ? "whole" : "" }));
const all = [...have, ...rows];
// A city is missing on many map rows: most of the five nearest rows that give one say which.
const cell = (la: number, lo: number) => Math.round(la * 50) + "," + Math.round(lo * 50), grid = new Map<string, R[]>();
for (const r of all) if (r.lat) { const k = cell(r.lat, r.lon!); grid.set(k, [...grid.get(k) ?? [], r]); }
const near = (r: R) => { const out: R[] = [], a = Math.round(r.lat! * 50), b = Math.round(r.lon! * 50); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) out.push(...grid.get(a + i + "," + (b + j)) ?? []); return out; };
export const metres = (a: R, b: R) => a.lat && b.lat ? Math.hypot((a.lat - b.lat) * 111320, (a.lon! - b.lon!) * 85700) : NaN;
let guessed = 0; for (const r of rows) if (!r.city && r.lat) { const c = near(r).filter((x) => x.city && x !== r && x.src !== "irs").sort((a, b) => metres(r, a) - metres(r, b)).slice(0, 5).map((x) => x.city), best = [...new Set(c)].sort((a, b) => c.filter((x) => x === b).length - c.filter((x) => x === a).length)[0]; if (best) { r.city = best; guessed++; } }
// One organization or not.
const parent = all.map((_, i) => i), find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]!));
const index = new Map<string, number[]>(), put = (k: string, i: number) => index.set(k, [...index.get(k) ?? [], i]);
const names = (r: R) => [r.name, ...r.alt];
const like = (a: R, b: R) => Math.max(...names(a).flatMap((x) => names(b).map((y) => alike(x, y))));
const kinds: [string, RegExp][] = [["baptist", /baptist|bautista/i], ["lutheran", /lutheran/i], ["catholic", /catholic|parish/i], ["methodist", /methodist|\bumc\b/i], ["presbyterian", /presbyterian/i], ["episcopal", /episcopal/i], ["orthodox", /orthodox/i], ["nazarene", /nazarene/i], ["adventist", /adventist/i], ["lds", /latter|\blds\b|\bward\b|\bstake\b/i], ["jw", /jehovah|kingdom hall/i], ["christ", /church of christ$/i]];
const kindOf = (r: R) => kinds.filter(([, p]) => p.test(r.name)).map(([k]) => k);
const clash = (a: R, b: R) => { if (tongueOf(a.name) !== tongueOf(b.name) && !(a.alt.length + b.alt.length && names(a).some((x) => names(b).some((y) => matchKey(x) === matchKey(y)))) && !(domainOf(a.web) && domainOf(a.web) === domainOf(b.web))) return true; const x = kindOf(a), y = kindOf(b); return x.length > 0 && y.length > 0 && !x.some((k) => y.includes(k)); };
all.forEach((r, i) => { for (const n of names(r)) { put("l" + loose(n, r.city) + "|" + r.city, i); put("k" + matchKey(n), i); } if (door(r.street)) put("d" + door(r.street) + "|" + r.city, i), r.zip && put("d" + door(r.street) + "|" + r.zip, i); const d = domainOf(r.web); if (d) put("w" + d, i); if (r.ein) put("e" + r.ein, i); if (r.lat) put("g" + cell(r.lat, r.lon!), i); });
function same(a: R, b: R): string {
  if (a.src === b.src && a.src !== "overture") return "";
  if (a.src === "here" && b.src === "here") return "";
  if (a.ein && a.ein === b.ein) return "tax ID";
  if (clash(a, b)) return "";
  const l = like(a, b), m = metres(a, b), sameDoor = !!door(a.street) && door(a.street) === door(b.street), da = domainOf(a.web), web = !!da && da === domainOf(b.web), town1 = !!a.city && a.city === b.city;
  const apart = door(a.street) && door(b.street) && !sameDoor && !(m < 250);
  const nameSame = names(a).some((x) => names(b).some((y) => matchKey(x) === matchKey(y) || (town1 && loose(x, a.city) === loose(y, b.city)))) && (telling(a.name).length > 0 || m < 400 || sameDoor);
  if ((sameDoor && (town1 || (a.zip && a.zip === b.zip))) && (l >= .6 || web)) return "address";
  if (m < 160 && (l >= .6 || web)) return "position";
  if (m < 400 && l >= .99) return "position";
  if (web && (town1 || m < 3000) && !(apart && l < .9) && l >= .5) return "website";
  // The IRS prints an office or home address, so a different door there does not make another church.
  if (nameSame && town1 && (!apart || a.src === "irs" || b.src === "irs") && !(m > 4000)) return "name and town";
  return "";
}
const why: Record<string, number> = {}, members = new Map<number, R[]>(all.map((r, i) => [i, [r]] as [number, R[]]));
// Joined one to the next, a row of neighbours would become one church. So each group joins another only when all of both could be one.
const couldBe = (x: R, y: R) => (x.ein && x.ein === y.ein) || (!clash(x, y) && (like(x, y) >= .5 || (!!door(x.street) && door(x.street) === door(y.street) && !!domainOf(x.web) && domainOf(x.web) === domainOf(y.web))) && !(metres(x, y) > 5000 && x.src !== "irs" && y.src !== "irs"));
let kept = 0;
const linkAll = (list: number[]) => { if (list.length > 400) return; for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) { const i = list[x]!, j = list[y]!; const a = find(i), b = find(j); if (a === b) continue; const w = same(all[i]!, all[j]!); if (!w) continue;
  // Two profiles already here stay two.
  const ha = all[a]!.src === "here", hb = all[b]!.src === "here"; if (ha && hb) continue; const ma = members.get(a)!, mb = members.get(b)!; if (!ma.every((x) => mb.every((y) => couldBe(x, y)))) { kept++; continue; }
  why[w] = (why[w] ?? 0) + 1; const [to, from] = a < b ? [a, b] : [b, a]; parent[from] = to; members.set(to, [...members.get(to)!, ...members.get(from)!]); members.delete(from); } };
for (const l of index.values()) linkAll([...new Set(l)]);
for (const k of grid.keys()) { const [a, b] = k.split(",").map(Number); linkAll([...new Set([0, 1].flatMap((i) => [0, 1].flatMap((j) => index.get("g" + (a! + i) + "," + (b! + j)) ?? [])))]); }
const groups = new Map<number, R[]>(); all.forEach((r, i) => { const f = find(i); groups.set(f, [...groups.get(f) ?? [], r]); });
const g = [...groups.values()], old = g.filter((x) => x[0]!.src === "here"), fresh = g.filter((x) => x[0]!.src !== "here");
const set = (x: R[]) => [...new Set(x.map((r) => r.src))].sort().join("+");
console.log("kept apart", kept, "city worked out", guessed, why, "already here", old.length, "with more evidence", old.filter((x) => x.length > 1).length, "new", fresh.length, fresh.reduce<Record<string, number>>((m, x) => ({ ...m, [set(x)]: (m[set(x)] ?? 0) + 1 }), {}));

// ── The Colorado register, the names Google lists, and the sample records, as a second look. Nothing from Google is kept but the match.
const reg = new Map<string, any[]>(); for (const r of J("val/co-register.json")) { const k = r.k + "|" + town(r.city); reg.set(k, [...reg.get(k) ?? [], r]); }
const registered = (x: R[]) => x.flatMap((r) => names(r).flatMap((n) => reg.get(matchKey(n) + "|" + r.city) ?? [])).sort((a, b) => Number(b.status === "Good Standing") - Number(a.status === "Good Standing"))[0];
const inOwn = new Set(J("church/own-google-only.json").map((r: any[]) => r[0])), google: R[] = J("church/harvest.json").candidates.filter((c: any) => inOwn.has(c.crowdChurchId)).map((c: any) => ({ src: "google", id: c.crowdChurchId, name: c.preferredName, alt: [], city: town(c.city), street: streetOf(c.address, c.city).street, zip: "", web: link(c.website), lat: c.geo?.source === "address" ? c.geo.lat : undefined, lon: c.geo?.lng }));
const gnames = new Set(J("church/own-google-only.json").map((r: any[]) => r[0]));
const hIds = new Set(J("church/harvest.json").sources.map((s: any) => s.id)), seeds: R[] = J("church/graph.json").sources.filter((s: any) => !hIds.has(s.id)).map((s: any) => ({ src: "seed", id: s.id, name: s.rawName, alt: [], city: town(s.rawCity), street: streetOf(s.rawAddress, s.rawCity).street, zip: "", web: link(s.rawWebsite) }));
const at = (r: R) => { const d = domainOf(r.web), ks = ["l" + loose(r.name, r.city) + "|" + r.city, "k" + matchKey(r.name), door(r.street) && "d" + door(r.street) + "|" + r.city, d && "w" + d].filter(Boolean) as string[]; const l = new Set(ks.flatMap((k) => index.get(k) ?? [])); if (r.lat) { const a = Math.round(r.lat * 50), b = Math.round(r.lon! * 50); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const v of index.get("g" + (a + i) + "," + (b + j)) ?? []) l.add(v); } const hit = [...l].filter((i) => all[i]!.src !== r.src && same(r, all[i]!)); return hit.length ? find(hit.sort((a, b) => Number(all[b]!.src === "here") - Number(all[a]!.src === "here"))[0]!) : -1; };
const listed = new Set<number>(), open: (R & { reg?: any })[] = [], tally: Record<string, number> = {}, say = (k: string) => { tally[k] = (tally[k] ?? 0) + 1; };
for (const r of google) { const f = at(r); if (f >= 0) { listed.add(f); say(groups.get(f)![0]!.src === "here" ? "already here" : "new, open source found: " + set(groups.get(f)!)); } else { const q = registered([r]); if (q?.status === "Good Standing") say("state register, good standing"); else say(q ? "state register, " + q.status : "nothing yet"); open.push({ ...r, reg: q }); } }
console.log("google-only", google.length, tally);
const seedOut = new Map<string, string>(); for (const r of seeds) { const f = at(r), k = r.city + " | " + r.name; seedOut.set(k, f < 0 ? "NOT FOUND" : set(groups.get(f)!) + " -> " + groups.get(f)![0]!.name); } console.log("samples", [...seedOut].map(([k, v]) => k + " => " + v).join("\n"));
const verdict = (x: R[], f: number): string => {
  const s = new Set(x.map((r) => r.src)), q = registered(x), good = q?.status === "Good Standing";
  if (s.size > 1) return "two sources";
  if (s.has("irs")) return good ? "IRS and state register" : listed.has(f) ? "IRS and seen on a map" : "weak: IRS only";
  if (good) return "map and state register";
  if (listed.has(f)) return "map, seen on a second map";
  if (s.has("osm")) return x.every((r) => r.kind === "gnis") ? "weak: old map import" : "one map";
  return Math.max(...x.map((r) => r.conf ?? 0)) >= .6 ? "one map" : "weak: unsure map listing";
};
const v: Record<string, number> = {}, result = [...groups].filter(([, x]) => x[0]!.src !== "here").map(([f, x]) => { const w = verdict(x, f); v[w] = (v[w] ?? 0) + 1; return { verdict: w, reg: registered(x), rows: x, google: listed.has(f) }; });
console.log("new", v);
writeFileSync(S + "val/groups.json", JSON.stringify({ old: old.filter((x) => x.length > 1), fresh: result, open }));

// ── The church's own website, read once. It counts when it names the church and places it in Colorado.
const pages = J("val/sites.json"), parts = (p: any) => [...new Set([...(p.ld ?? []).map((l: any) => l.name), p.site, ...String(p.title ?? "").split(/\s+[|–—·:•»-]\s+|\s*\|\s*/), ...(p.h1 ?? [])].filter((x) => typeof x === "string" && x.length > 2 && x.length < 90).map((x: string) => x.trim()))] as string[];
const parked = /domain (?:is |may be )?for sale|buy this domain|parked (?:free|domain)|hugedomains|godaddy\.com\/domainsearch|sedo|casino|slot gacor|judi|coming soon\W*$/i;
export function own(r: { name: string; alt?: string[]; city: string; zip?: string; web: string }, from: any = pages) {
  const p = from[r.web]; if (!p || p.no || parked.test((p.title + " " + p.body).slice(0, 3000))) return null;
  const said = parts(p).find((x) => [r.name, ...r.alt ?? []].some((n) => telling(n).length && alike(x, n) >= .8 && telling(x).length <= telling(n).length + 4)), body = String(p.body), low = body.toLowerCase();
  const namedIn = said ?? (telling(r.name).length && nameKey(body).includes(nameKey(r.name)) ? r.name : undefined);
  const here = (r.city && low.includes(r.city.toLowerCase())) || /\b8[01]\d{3}\b/.test(body) && /\bCO\b|colorado/i.test(body) || (p.phone ?? []).some((n: string) => /^(303|720|970|719|983)/.test(n)) || /colorado/i.test(p.title + p.desc);
  return namedIn && here ? { name: said, page: p } : null;
}
export const tongues: [string, RegExp][] = [["Spanish", /\b(?:en español|servicios? (?:en|de)|spanish[- ](?:language|speaking|service|mass|worship|congregation)|misas? en|hispanic ministry|ministerio hispano|bilingual (?:service|worship|mass|church|congregation))\b/i], ["Korean", /\bkorean[- ](?:language|speaking|service|worship|congregation|ministry)|한국어|예배/i], ["Vietnamese", /\bvietnamese (?:mass|service|language|congregation|ministry)|thánh lễ/i], ["Chinese", /\b(?:mandarin|cantonese|chinese) (?:service|worship|language|congregation|ministry)|中文|主日/i], ["Amharic", /\bamharic[- ](?:language|speaking|service|worship|congregation|ministry|mass|church|fellowship)|አማርኛ/i], ["Arabic", /\barabic (?:service|mass|language|liturgy|worship|congregation)/i], ["Polish", /\bpolish mass|msza/i], ["Russian", /\brussian[- ](?:language|speaking|service)/i], ["American Sign Language", /\b(?:ASL|sign language|deaf (?:ministry|church|service))\b/], ["Swahili", /\bswahili[- ](?:language|speaking|service|worship|congregation|ministry|mass|church|fellowship)/i], ["Nepali", /\bnepali[- ](?:language|speaking|service|worship|congregation|ministry|mass|church|fellowship)/i], ["Burmese", /\bburmese[- ](?:language|speaking|service|worship|congregation|ministry|mass|church|fellowship)/i], ["Karen", /\bkaren (?:service|congregation|language|worship)\b/], ["Tagalog", /\btagalog[- ](?:language|speaking|service|worship|congregation|ministry|mass|church|fellowship)/i], ["Portuguese", /\bportuguese[- ](?:language|speaking|service|worship|congregation|ministry|mass|church|fellowship)|em português/i], ["Hebrew", /\bhebrew (?:service|prayer)/i], ["Latin", /\blatin mass|\bmass in latin/i]];

const good = new Map(result.map((r) => [r, r.rows.map((x) => own(x)).find(Boolean) ?? null] as const)), final: Record<string, number> = {}, take: any[] = [], held: any[] = [];
// At the door of a church on the map, a legal name alone may be that same church.
const doorsTaken = new Map<string, string>(); for (const x of all) if (x.src !== "irs" && door(x.street)) doorsTaken.set(door(x.street) + "|" + x.city, x.name);
const orgs = new Set<object>(), shares = new Map<object, string>(), oldDoors = new Map<string, string>(); for (const h of have) if (door(h.street)) oldDoors.set(door(h.street) + "|" + h.city, h.name);
const towns = new Set<string>(); { const n = new Map<string, number>(); for (const i of [0, 1, 2, 3, 4]) for (const o of J(`church/co/np${i}.json`)) n.set(town(o.city), (n.get(town(o.city)) ?? 0) + 1); for (const [k, v] of n) if (k && v > 1) towns.add(k); for (const l of readFileSync(S + "val/gaz.zip", "utf8").split("\n").slice(1)) { const m = l.split("\t")[3]; if (m) towns.add(m.replace(/ (?:city|town|CDP|city and county|municipality).*$/i, "").trim()); } for (const x of ["Raton", "Baggs", "Aztec", "Austin"]) towns.delete(x); }
const isCongregation = (n: string) => congregation.test(n) && !notOne.test(n) && !/\b(foundation|association|council|conference|synod|diocese|presbytery|district|network|missions?|ministries|ministry|society|institute|federation|alliance)\b(?!.*\b(church|iglesia|temple|templo|chapel|fellowship)\b)/i.test(n);
for (const r of result) {
  const site = good.get(r), s = new Set(r.rows.map((x) => x.src)), only = s.size === 1 && s.has("irs"); let why = r.verdict;
  const mapsite = r.rows.find((x) => x.src !== "irs" && x.web), dead = mapsite && pages[mapsite.web]?.no === "ENOTFOUND";
  if (only) { const o = doorsTaken.get(door(r.rows[0]!.street) + "|" + r.rows[0]!.city); if (door(r.rows[0]!.street) && o && isCongregation(r.rows[0]!.name)) why = "held: at the address of " + o; else if (r.verdict.startsWith("weak")) why = "IRS only"; }
  else if (r.verdict.startsWith("weak")) why = site ? "map and its own website" : "held: " + r.verdict.slice(6);
  else if (site) why += ", and its own website";
  const plain = r.rows.some((x) => isCongregation(x.name) && !/\bhistoric(?:al)?\b|\bformer\b|\bold .*church$/i.test(x.name)) || r.rows.some((x) => /kingdom hall|\bward\b|\bcomunidad\b|\bcasa de\b|\biafcj\b|\bipul\b|\bchua\b|salvation army .*(?:corps|church)|\bcentro (?:cristiano|de adoraci|de alabanza)|avivamiento|\bministerios?\b/i.test(x.name));
  if (!why.startsWith("held") && !plain && !(site && /place_of_worship|church/.test(r.rows[0]!.cat ?? "") && !/ministries|movement|conference|convention|center|school/i.test(r.rows[0]!.name))) { orgs.add(r); if (!s.has("irs") && s.size === 1 && !site && !/minist|mission|christ|jes[uú]|god|dios|gospel|bible|faith|\bfe\b|church|iglesia|chapel|temple|templo|spirit|pray|prayer|worship|salvation|chabad|jewish|hebrew|islam|muslim|masjid|buddh|zen|tibet|dharma|dhamma|shambhala|meditat|hindu|vedanta|sikh|gurdwara|baha|catholic|parish|saint|\bst\b|monaster|abbey|convent|sisters of|friary|quaker|friends meeting|unity|apostol|pentecost|evangel|lds|ipuh|young life|campus crusade|\bcru\b|navigators|disciple|holy|sacred|divin/i.test(r.rows[0]!.name)) why = "held: nothing but its category says it is a faith organization"; }
  // An address already on the map under another name: an old name, or a church that shares the building. One source cannot say which.
  const tenant = r.rows.map((x) => oldDoors.get(door(x.street) + "|" + x.city)).find(Boolean); const strong = r.rows.some((x) => (x.src === "overture" && x.conf! >= .85) || (x.src === "osm" && door(x.street))) || (!only && tongueOf(r.rows[0]!.name) !== tongueOf(tenant ?? ""));
  if (tenant && !why.startsWith("held")) shares.set(r, tenant); if (tenant && !site && s.size === 1 && !strong) why = "held: at the address of " + tenant;
  if (!r.rows.some((x) => x.city && towns.has(x.city))) why = "held: no town given";
  const bare = r.rows.every((x) => telling(x.name).length === 0 && !/church of christ|latter|jehovah/i.test(x.name)) && !r.rows.some((x) => door(x.street)); if (bare && !why.startsWith("held")) why = "held: too plain a name without an address";
  if (s.has("sbc" as any) && why.startsWith("held") && r.rows.some((x) => x.city && towns.has(x.city))) why = "the Southern Baptist list";
  (why.startsWith("held") ? held : take).push({ why, rows: r.rows, reg: r.reg, site, dead: !!dead, shares: shares.get(r), org: orgs.has(r), google: r.google }); const k = why.replace(/(at the address of).*/, "$1 another church"); final[k] = (final[k] ?? 0) + 1;
}
const gt: Record<string, number> = {}; for (const r of open) { const site = r.web ? own(r) : null, q = r.reg?.status === "Good Standing" && isCongregation(r.name) ? r.reg : null; const why = !towns.has(r.city) && !q ? "nothing confirms it" : site?.name && isCongregation(site.name) && /\bCO\b|colorado/i.test(site.page.body + site.page.title + site.page.desc) ? "its own website" : q ? "state register" : "nothing confirms it"; gt[why] = (gt[why] ?? 0) + 1;
  // Only what the website or the register says is taken. What Google says stays behind.
  if (why === "nothing confirms it") held.push({ why: "held: only Google lists it", rows: [{ src: "lead", name: r.name, city: r.city }] });
  else take.push({ why, rows: [{ src: site?.name ? "website" : "register", id: site?.name ? r.web : q!.number, name: tidy((site?.name ?? q!.name).replace(/,\s*(?:a )?colorado nonprofit.*$/i, "")), alt: [], city: site?.name ? (String(site.page.body).toLowerCase().includes(r.city.toLowerCase()) ? r.city : "") : town(q!.city), street: "", zip: "", web: site?.name ? r.web : "" }], reg: q ?? undefined, site }); }
console.log("decided", final, "google-only", gt, "taken", take.length, "held", held.length);
const known: [string, string][] = readFileSync(S + "val/known.txt", "utf8").trim().split("\n").map((l) => l.split("|").map((v) => v.trim()) as [string, string]);
const everyone: [string, string, string][] = [...have.flatMap((h) => names(h).map((n) => [n, h.city, "here"] as [string, string, string])), ...take.flatMap((x) => x.rows.flatMap((r: R) => names(r).map((n) => [n, r.city, "new"] as [string, string, string]))), ...held.flatMap((x) => x.rows.map((r: R) => [r.name, r.city, x.why]))];
for (const [n, c] of known) { const hit = everyone.filter(([m]) => alike(m, n) >= .99 && Math.abs(telling(m).length - telling(n).length) <= 2).sort((a, b) => Number(b[1] === c) - Number(a[1] === c) || Number(a[2].startsWith("held")) - Number(b[2].startsWith("held")))[0]; if (!hit || hit[1] !== c || hit[2].startsWith("held")) console.log("KNOWN", n, "|", c, "=>", hit ? hit.join(" / ") : "missing"); }
writeFileSync(S + "val/decided.json", JSON.stringify({ take, held, old: old.filter((x) => x.length > 1) }));
const front = (x: any) => { const r = x.rows.find((q: R) => q.lat); return r ? r.lon > -105.75 && r.lon < -104.2 && r.lat > 38 : null; };
console.log("front range by map point", take.filter((x) => front(x)).length, "no point", take.filter((x) => front(x) === null).length);
const some = <T>(l: T[], n: number) => l.filter((_, i) => i % Math.max(1, Math.floor(l.length / n)) === 0).slice(0, n);
for (const k of ["one map", "IRS and state register", "map, seen on a second map", "map and its own website", "its own website", "state register"]) { console.log("\n" + k); for (const x of some(take.filter((v) => v.why === k), 12)) console.log("  ", x.rows.map((r: R) => `${r.src}: ${r.name} | ${r.city} | ${r.street} | ${r.web}`).join(" ## "), x.dead ? "(dead site)" : ""); }

// ── Written out for scripts/load.ts churches: the corrected list, what else is known of each, and the churches found.
{
  const today = new Date().toISOString().slice(0, 10), base = J("church/own2.json"), olds = J("val/sites-old.json"), candidates: any[] = base.candidates.map((c: any) => ({ ...c, sourceRecordIds: [...c.sourceRecordIds], socials: [...c.socials ?? []] })), sources: any[] = [...base.sources], cand = new Map(candidates.map((c) => [c.crowdChurchId, c])), madeOf = new Map(built.map((p: any) => [p.id, p.from ?? []]));
  let n = 0; const add = (c: any, s: any) => { const id = "j" + ++n; sources.push({ id, observedAt: today, ...s }); c.sourceRecordIds.push(id); };
  const clean = (u?: string) => { const l = link(u); return l && !/google\.|yelp\.|mapquest/i.test(l) ? l : ""; }, phone = (v?: string) => { const d = String(v ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : ""; };
  const label = (r: R) => r.denom || (/_place_of_worship$/.test(r.cat ?? "") && !/^christian_/.test(r.cat!) ? r.cat!.replace("_place_of_worship", "").replace(/_/g, " ") : "");
  const datasets: Record<string, string> = { osm: "osm-places", overture: "overture", irs: "irs-list", sbc: "sbc-list" };
  const rowSource = (r: any) => ({ dataset: datasets[r.src], rawName: r.name, ...(r.city && { rawCity: r.city }), ...(r.src !== "irs" && r.street && { rawAddress: [r.street, r.city, "CO " + (r.zip || "")].filter(Boolean).join(", ").trim() }), ...(clean(r.web) && pages[r.web]?.no !== "ENOTFOUND" && { rawWebsite: clean(r.web) }), ...(label(r) && { rawDenomination: label(r) }), ...(r.src === "sbc" && { sourceUrl: r.id }), ...(r.src === "osm" && { sourceUrl: "https://www.openstreetmap.org/" + r.id }) });
  /** What a church's own page says: only what is printed there. */
  const fromPage = (c: any, p: any, url: string) => {
    const said = tongues.filter(([, re]) => re.test((p.title + " " + p.desc + " " + p.body))).map(([l]) => l), es = p.lang === "es" ? ["Spanish"] : [], all = [...new Set([...es, ...said])]; if (all.length) c.languages = all;
    for (const u of p.social ?? []) c.socials.push({ platform: "", url: u });
    if (!c.phone && p.phone?.length) c.phone = phone(p.phone[0]); if (!c.about && p.desc?.length > 60) c.about = p.desc;
    const mail = (p.mail ?? []).find((m: string) => /^(?:info|office|church|contact|admin|hello|secretary|parish|welcome|mail|churchoffice|frontdesk)\w{0,12}@/.test(m) && (m.endsWith("@" + domainOf(url)) || /@(?:gmail|yahoo|hotmail|outlook|comcast|aol|msn|live|icloud|q)\.(?:com|net)$/.test(m)));
    if (!c.serviceTimes) { const m = /[^·]{0,60}\b(?:sundays?|saturdays?|domingos?)\b[^·]{0,40}\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)[^·]{0,60}/i.exec(p.body ?? ""); if (m && m[0].length < 170) c.serviceTimes = m[0].trim(); }
    c.liveness = { status: "likely_active", reasons: [`Its own website was read on ${today} and names it.`, ...(c.liveness?.reasons ?? []).slice(0, 3)] };
    add(c, { dataset: "own-site", rawName: p.name ?? c.preferredName, ...(c.city && { rawCity: c.city }), rawWebsite: clean(url), ...(mail && { rawEmail: mail }), sourceUrl: url.replace(/^http:/, "https:") });
  };
  const tally2: Record<string, number> = { gained: 0, wholes: 0, pages: 0, phones: 0, points: 0, languages: 0, taxIds: 0 };
  for (const g of old.filter((x) => x.length > 1)) {
    const h = g[0]!, c = cand.get(madeOf.get(h.id)?.[0]); if (!c) { tally2.wholes++; continue; } tally2.gained++;
    const more = g.filter((r) => r.src !== "here"); for (const r of more) add(c, rowSource(r));
    c.listings = more.filter((r) => r.src === "overture").map((r) => "overture:" + r.id);
    const tax = more.filter((r) => r.src === "irs" && names(r).some((x) => alike(x, h.name) >= .8) && (r.city === h.city || (door(r.street) && door(r.street) === door(h.street)))); if (tax.length === 1 && !h.ein) { c.ein = tax[0]!.ein; tally2.taxIds++; }
    const pt = more.find((r) => r.lat && (r.src === "osm" || (r.conf ?? 0) >= .6)); if (pt && (!c.geo || c.geo.source === "locality_centroid")) { c.geo = { lat: pt.lat, lng: pt.lon, source: "address" }; tally2.points++; }
    if (!c.address) { const a = more.find((r) => r.src !== "irs" && door(r.street)); if (a) c.address = `${a.street}, ${a.city}, CO ${a.zip ?? ""}`.trim(); }
    if (!c.phone) { const f = more.map((r) => phone(r.phone)).find(Boolean); if (f) { c.phone = f; tally2.phones++; } }
    for (const r of more) for (const u of r.socials ?? []) c.socials.push({ platform: "", url: u });
    c.verificationState = "multi_source_corroborated";
  }
  for (const p of built) { const c = cand.get(p.from?.[0]), w = p.fields.website, pg = w && olds[w]; if (c && pg?.no === "ENOTFOUND") { c.liveness = { ...(c.liveness ?? { status: "unknown" }), reasons: [`Its listed website address no longer exists (checked ${today}).`, ...(c.liveness?.reasons ?? []).filter((r: string) => !/crawled and live/i.test(r)).slice(0, 3)] }; tally2.gone = (tally2.gone ?? 0) + 1; } if (!c || !pg || pg.no) continue; const got = own({ name: p.fields.name, alt: p.community.otherNames, city: p.fields.city ?? "", web: w }, olds); if (got) { fromPage(c, { ...got.page, name: got.name }, w); tally2.pages++; if (c.languages) tally2.languages++; } }
  for (const t of take) {
    const rows: any[] = t.rows, best = rows.find((r) => r.src === "osm" || r.src === "overture") ?? rows[0], web = rows.map((r) => r.web).find((w) => w && clean(w) && pages[w]?.no !== "ENOTFOUND" && !parked.test((pages[w]?.title ?? "") + " " + (pages[w]?.body ?? "").slice(0, 2000)));
    const name = [...rows].sort((a, b) => Number(b.src === "osm") - Number(a.src === "osm") || (b.conf ?? 0) - (a.conf ?? 0))[0].name, pt = rows.find((r) => r.lat), ad = rows.find((r) => r.src !== "irs" && door(r.street)), taxes = [...new Set(rows.map((r) => r.ein).filter(Boolean))];
    const c: any = { crowdChurchId: "join:" + rows[0].src + ":" + rows[0].id, demoId: "", preferredName: name, ...(t.org && { organization: true }), competingNames: [...new Set(rows.flatMap((r) => [r.name, ...(r.alt ?? []).filter((x: string) => /[a-z]{3}/i.test(x))]))], city: rows.map((r) => r.city).find(Boolean) ?? "", ...(ad && { address: `${ad.street}, ${ad.city}, CO ${ad.zip ?? ""}`.trim() }), ...(web && { website: clean(web) }), sourceRecordIds: [], socials: rows.flatMap((r) => (r.socials ?? []).map((url: string) => ({ platform: "", url }))), phone: rows.map((r) => phone(r.phone)).find(Boolean), places: [], ...(pt && { geo: { lat: pt.lat, lng: pt.lon, source: "address" } }), ...(taxes.length === 1 && { ein: taxes[0] }), listings: rows.filter((r) => r.src === "overture").map((r) => "overture:" + r.id) };
    for (const r of rows) if (datasets[r.src]) add(c, rowSource(r));
    if (t.why === "IRS only") c.liveness = { status: "unknown", reasons: ["Only the IRS list of tax-exempt organizations names it. It may be the legal name of one listed here under another name."] };
    if (t.reg?.status === "Good Standing" && !/^(one map|map, seen)/.test(t.why)) { add(c, { dataset: "co-register", rawName: t.reg.name, rawCity: town(t.reg.city) }); c.liveness = { status: "likely_active", reasons: ["In good standing on Colorado’s business register."] }; }
    if (t.site) fromPage(c, { ...t.site.page, name: t.site.name }, rows.find((r) => r.web && pages[r.web] === t.site.page)?.web ?? web);
    const kinds = new Set(c.sourceRecordIds.map((i: string) => sources.find((s) => s.id === i)!.dataset)); c.verificationState = kinds.size > 1 ? "multi_source_corroborated" : kinds.has("irs-list") ? "source_attributed" : "observed"; candidates.push(c);
  }
  writeFileSync(S + "church/joined.json", JSON.stringify({ ...base, candidates, sources })); console.log("written", candidates.length, tally2);
  writeFileSync(S + "church/not-confirmed.json", JSON.stringify(held.map((h) => ({ why: h.why.slice(6), name: h.rows[0].name, city: h.rows[0].city }))));
}
