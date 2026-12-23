// WHICH CHURCH BODY A CONGREGATION BELONGS TO, read from the words each source printed and from its own name. The demo directory's own
// mapping is not used: it filed Pentecostal churches under "Episcopal Church". The ids are the Denomination and FaithTradition concepts
// in the MyOrgWallet ontology. A body is said only when a source names it. "Baptist" alone stays the family.
import { schemes } from "../src/concepts";
import { denominations } from "../src/work-concepts";

/** Most particular first. The first that fits is taken. */
const bodies: [string, RegExp][] = [
  ["latter-day-saints", /latter[- ]?day|\blds\b/], ["jehovahs-witnesses", /jehovah/], ["community-of-christ", /community of christ/], ["christian-science", /christian science|christ,? scientist/],
  ["african-methodist-episcopal", /african methodist episcopal(?! zion)|\ba\.?m\.?e\b\.?(?! zion)/], ["methodist", /methodist episcopal/], ["united-methodist", /united methodist|\bumc\b/], ["free-methodist", /free methodist/], ["wesleyan", /^wesleyan$|wesleyan church/],
  ["southern-baptist", /southern baptist|\bsbc\b|baptistsbc/], ["american-baptist", /american baptist(?! association)/], ["baptist-bible-fellowship", /baptist bible fellowship/], ["conservative-baptist", /conservative baptist/], ["regular-baptist", /regular baptist/], ["converge", /\bconverge\b|baptist general conference/],
  ["presbyterian-usa", /presbyterian.*\bu\.?s\.?a\b|\bpc ?\(?usa\b/], ["eco-presbyterian", /covenant order/], ["evangelical-presbyterian", /evangelical presbyterian|\bepc\b/], ["presbyterian-in-america", /presbyterian church in america|\bpca\b/],
  ["evangelical-lutheran-in-america", /evangelical lutheran (?:church )?in america|\belca\b/], ["lutheran-missouri-synod", /missouri|\blcms\b/], ["wisconsin-lutheran-synod", /wisconsin|\bwels\b/],
  ["roman-catholic", /roman catholic/], ["anglican-in-north-america", /\bacna\b|anglican church in north america/], ["episcopal", /anglican/], ["episcopal-church", /\bepiscopal\b/],
  ["greek-orthodox", /greek orthodox/], ["antiochian-orthodox", /antiochian/], ["orthodox-in-america", /orthodox church in america/], ["oriental-orthodox", /oriental orthodox|\b(?:coptic|ethiopian|eritrean|tewah|malankara|syriac|armenian apostolic)/],
  ["assemblies-of-god", /assembl(?:y|ies) of god|pentecostalaog|asambleas? de dios/], ["foursquare", /foursquare|cuadrangular/], ["church-of-god-in-christ", /god in christ|cogic/], ["pentecostal-church-of-god", /pentecostal church of god/], ["church-of-god-of-prophecy", /of prophecy/], ["church-of-god-cleveland", /church of god.*cleveland/], ["church-of-god-anderson", /church of god.*anderson/],
  ["united-pentecostal", /united pentecostal/], ["pentecostal-holiness", /pentecostal holiness/], ["vineyard", /\bvineyard\b/], ["nazarene", /nazaren/], ["adventist", /adventis/], ["salvation-army", /salvation ?army/],
  ["disciples-of-christ", /disciples of christ/], ["united-church-of-christ", /united church of christ|\bucc\b/], ["christian-reformed", /christian reformed/], ["reformed-in-america", /reformed church in america/],
  ["evangelical-free", /evangelical free|\befca?\b/], ["evangelical-covenant", /evangelical covenant|^covenant(?: church)?$/], ["christian-and-missionary-alliance", /missionary alliance|\bc&ma\b/], ["calvary-chapel", /calvary chapel/], ["metropolitan-community", /metropolitan community church/],
  ["baptist", /baptis/], ["lutheran", /lutheran/], ["methodist", /methodis/], ["presbyterian", /presbyterian/], ["orthodox", /\borthodox\b/], ["catholic", /\bcatholic\b/], ["pentecostal", /pentecostal|apostolic|charismatic|full gospel|church of god(?!.*(?:seventh|7th))/], ["mennonite-brethren", /mennonit|anabaptis|brethren/], ["quaker", /quaker/], ["church-of-christ", /church(?:es)? of christ/], ["reformed", /reformed|calvinis|congregational/],
];
const loose = /non-? ?denominational|\bindependent\b|interdenominational|bible church|^bible$|^community$/;
const label = new Map([...schemes.faith.concepts, ...denominations].map((d) => [d.id, d.label])), family = new Map(denominations.map((d) => [d.id, d.faith]));
export const faithOf = (id: string) => family.get(id) ?? id;
export interface Said { words: string; weight: number; source?: string }
const read = (words: string, name: boolean) => { const t = words.toLowerCase().replace(/[’]/g, "'"); return bodies.find(([, r]) => r.test(t))?.[0] ?? (!name && loose.test(t) ? "non-denominational" : null); };
const group = (id: string) => id === "non-denominational" || faithOf(id) === "christian" ? id : faithOf(id);

/** The one tradition the sources agree on most: first the family, then the body within it that the best source names. */
export function denominationOf(said: Said[], name: string): { id: string; label: string; source?: string } | null {
  const own = read(name, true), all = [...(own ? [{ id: own, weight: 6, source: "Its name" }] : []), ...said.flatMap((s) => { const id = read(s.words, false); return id ? [{ id, weight: s.weight, source: s.source }] : []; })];
  const score = new Map<string, number>();
  for (const s of all) score.set(group(s.id), (score.get(group(s.id)) ?? 0) + s.weight);
  const best = [...score].sort((a, b) => b[1] - a[1])[0]?.[0];
  const within = all.filter((s) => group(s.id) === best).sort((a, b) => Number(family.has(b.id)) - Number(family.has(a.id)) || b.weight - a.weight)[0];
  return within ? { id: within.id, label: label.get(within.id)!, ...(within.source && { source: within.source }) } : null;
}
/** A network that is itself a church body, such as "Assemblies of God". */
export const bodyNamed = (network: string) => { const id = read(network, true); return id && (family.has(id) || ["nazarene", "latter-day-saints", "adventist", "jehovahs-witnesses"].includes(id)) && id !== "non-denominational" ? id : null; };
