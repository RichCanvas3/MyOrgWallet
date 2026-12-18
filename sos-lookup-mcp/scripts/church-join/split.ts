// @ts-nocheck — a one-off data script over loosely typed exports.
import { readFileSync, writeFileSync } from "node:fs";
import { buildDirectoryGraph } from "/home/barb/ap-demos/apps/demo-directory/src/lib/directory-service";
import { harvestRecords } from "/home/barb/ap-demos/apps/demo-directory/src/data/harvest";
import { alike, door, loose, telling, tongueOf, town } from "../churches";
import { matchKey, nameKey } from "../../src/store";
import { domainOf } from "../../src/domains";
const S = (process.env.CHURCH_DATA + "/church/"), x = JSON.parse(readFileSync(S + "own.json", "utf8")), raw = new Map(harvestRecords().map((r: any) => [r.id, r]));
const kinds: [string, RegExp][] = [["sda", /adventist|\bsda\b/i], ["sdb", /seventh[- ]day baptist/i], ["orthodoxpres", /orthodox presbyterian/i], ["baptist", /baptist|bautista/i], ["lutheran", /lutheran|luteran|missouri synod/i], ["catholic", /catholic|cat[oó]lica/i], ["methodist", /methodist|metodista|\bumc\b/i], ["presbyterian", /presbyterian|\bpca\b|\bpcusa\b/i], ["episcopal", /episcopal|anglican/i], ["orthodox", /orthodox/i], ["nazarene", /nazarene|nazareno/i], ["lds", /latter|\blds\b|mormon/i], ["jw", /jehovah/i], ["science", /scientist|christian science/i], ["coc", /church(?:es)? of christ\b(?!.*(scien|united))(?<!united church of christ)/i], ["ucc", /congregational|united church of christ|\bucc\b/i], ["cofc", /community of christ/i], ["apostolic", /apostolic|apost[oó]lica/i], ["mennonite", /mennonite/i], ["ag", /assembl(?:y|ies) of god|asambleas? de dios/i], ["cog", /church(?:es)? of god\b/i], ["covenant", /\bcovenant\b/i], ["efree", /evangelical free|\befca?\b/i], ["vineyard", /vineyard/i], ["foursquare", /foursquare/i], ["reformed", /\breformed\b/i], ["wesleyan", /wesleyan/i], ["brethren", /brethren/i], ["cma", /\balliance\b/i], ["disciples", /disciples/i], ["unitarian", /unitarian/i], ["unity", /\bunity\b/i], ["quaker", /friends|quaker/i]];
const kindOf = (n: string) => kinds.find(([, k]) => k.test(n ?? ""))?.[0] ?? "";
const info = (r: any) => ({ r, city: town(r.rawCity), door: door((r.rawAddress ?? "").replace(/,.*$/, "")), web: domainOf(r.rawWebsite ?? ""), kind: kindOf(r.rawName), label: kindOf(r.rawName) || kindOf(r.rawDenomination), loose: loose(r.rawName, town(r.rawCity)), key: matchKey(r.rawName) });
// A denomination's own site, or a directory's, is on many churches and says nothing about which one.
const siteUse = new Map<string, Set<string>>(); for (const r of raw.values() as any) { const d = domainOf(r.rawWebsite ?? ""); if (d) siteUse.set(d, (siteUse.get(d) ?? new Set()).add(matchKey(r.rawName) + town(r.rawCity))); }
const ownSite = (d: string) => !!d && (siteUse.get(d)?.size ?? 0) <= 8;
type I = ReturnType<typeof info>;
const sharedSite = (a: I, b: I) => ownSite(a.web) && a.web === b.web, sameDoor = (a: I, b: I) => !!a.door && a.door === b.door;
const words = (a: I) => telling(a.r.rawName.replace(/\bmt\b\.?/gi, "Mount")).filter((w) => !nameKey(a.city).split(" ").includes(w)).sort().join(" ");
/** One name, one denomination, one town: a church that moved or has a new website. Not so for names many congregations in a town share. */
const sameName = (a: I, b: I) => { const w = words(a); if (!w || /^(lds|jw|coc)$/.test(a.label)) return a.key === b.key && !(a.door && b.door && a.door !== b.door); return a.key === b.key || a.loose === b.loose || (w === words(b) && (a.label === b.label || !a.label || !b.label)); };
/** 0: not the same on this alone. Higher is surer. */
const bond = (a: I, b: I) => { const l = alike(a.r.rawName, b.r.rawName), bare = telling(a.r.rawName).length < 2 || telling(b.r.rawName).length < 2;
  if (sharedSite(a, b)) return 5; if (sameDoor(a, b) && (l >= .5 || a.loose === b.loose)) return 5; if (a.key === b.key) return 4; if (a.label === b.label && a.label && sameName(a, b)) return 3; if (a.loose === b.loose) return 3; if (sameDoor(a, b)) return 2; return l >= .99 && (!bare || (a.label && a.label === b.label)) ? 2 : l >= .66 && !bare ? 1 : 0; };
const clash = (a: I, b: I) => { if (sharedSite(a, b)) return false; if (tongueOf(a.r.rawName) !== tongueOf(b.r.rawName)) return true;
  if (a.kind && b.kind && a.kind !== b.kind) return true; if (sameDoor(a, b)) return false;
  if (a.label && b.label && a.label !== b.label && (a.kind || b.kind || a.key !== b.key)) return true;
  const other = !!a.door && !!b.door && a.door !== b.door, site = ownSite(a.web) && ownSite(b.web) && a.web !== b.web;
  return (other || site) && !sameName(a, b); };
let lost = 0; const out: any[] = [], split: string[] = [];
for (const c of x.candidates) {
  const rows = c.sourceRecordIds.map((i: string) => raw.get(i)).filter(Boolean) as any[], g: any[][] = [];
  const list = rows.map(info); let groups = list.map((x) => [x]);
  for (;;) { let best = 0, at: [number, number] | null = null; for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) { let m = 0; for (const a of groups[i]!) for (const b of groups[j]!) m = Math.max(m, bond(a, b)); const score = m * 100 + Math.min(99, groups[i]!.length + groups[j]!.length); if (m && score > best && !groups[i]!.some((a) => groups[j]!.some((b) => clash(a, b)))) { best = score; at = [i, j]; } } if (!at) break; groups[at[0]] = [...groups[at[0]]!, ...groups[at[1]]!]; groups.splice(at[1], 1); }
  g.push(...groups.map((k) => k.map((x) => x.r)));
  // Only where each part says where it is or what its website is. A bare name says too little to stand apart.
  const solid = g.filter((k) => k.some((r) => door((r.rawAddress ?? "").replace(/,.*$/, "")) || domainOf(r.rawWebsite ?? "")));
  if (solid.length < 2) { out.push(c); continue; }
  split.push(c.crowdChurchId); solid.sort((a, b) => b.length - a.length);
  lost += g.filter((k) => !solid.includes(k)).length; console.log(c.preferredName, "|", c.city, "=>", solid.map((k) => k[0].rawName + " x" + k.length).join("  ##  "));
  for (const k of solid) for (const [i, n] of (buildDirectoryGraph(k) as any).candidates.entries()) out.push({ ...n, demoId: c.demoId, places: [], family: undefined, crowdChurchId: (k === solid[0] ? c.crowdChurchId : c.crowdChurchId + "/" + k.map((r) => r.id).sort()[0]) + (i ? "/" + i : "") });
}
writeFileSync(S + "own2.json", JSON.stringify({ ...x, candidates: out })); console.log("parts too thin to stand alone", lost); console.log("split", split.length, "from", x.candidates.length, "to", out.length);
