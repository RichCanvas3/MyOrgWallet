// What an organization does, what kind of nonprofit it is and which faith it belongs to, read from its name. Used only
// where neither the state nor the IRS says, and always labeled as read from the name.
//
// The words come from the IRS's own coded names (scripts/learn-terms.ts). On names held back from that, the cause was right
// four times in five. The kind agreed with Oregon's register, which prints one for each of its 35,000 nonprofits, 85% of the time.
import { causeTerms, kindTerms } from "./classify-terms";
import { nameKey } from "./store";

export type Nature = "religious" | "public-benefit" | "mutual-benefit";

/** Faith traditions, most particular first. The ids are the FaithTradition concepts in the MyOrgWallet ontology. */
const traditions: [string, RegExp][] = [
  ["jehovahs-witnesses", /\bJEHOVAHS? (S )?WITNESS/],
  ["latter-day-saints", /\bLATTER DAY SAINTS?\b/],
  ["adventist", /\bADVENTISTS?\b/],
  ["orthodox", /\b((GREEK|RUSSIAN|SERBIAN|ANTIOCHIAN|UKRAINIAN|COPTIC|ROMANIAN|BULGARIAN|ETHIOPIAN|ERITREAN|EASTERN|MALANKARA|SYRIAC) ORTHODOX|ORTHODOX (CHRISTIAN|CHURCH)|ARMENIAN APOSTOLIC|TEWAHEDO)\b/],
  ["jewish", /\b(JEWISH|SYNAGOGUE|CHABAD|LUBAVITCH|HEBREW|TORAH|YESHIVA[HS]?|HILLEL|KOLLEL|BAIS|BETH (EL|ISRAEL|SHOLOM|SHALOM|JACOB|AM|DAVID|EMETH|TORAH|TIKVAH|TEFILLAH)|CONGREGATION (BETH|BNAI|B NAI|AHAVA[TS]H?|ANSHE|SHAAR[EA]Y?|AGUDA[TS]H?|KEHILLA[TH]*|ADA[TS]H?|OHEL|OR|TEMPLE|EMANU ?EL)|MIKVAH|RABBINICAL|HADASSAH|TEMPLE (BETH|ISRAEL|EMANU|SINAI|SHALOM|SHOLOM|JUDEA|BNAI|B NAI))\b/],
  ["muslim", /\b(ISLAMIC|ISLAM|MUSLIMS?|MOSQUE|MASJID|MASJED|MUSALLAH?|JAMAAT|AHMADIYYA)\b/],
  ["orthodox", /\bORTHODOX\b/],
  ["buddhist", /\b(BUDDHISTS?|BUDDHA|BUDDHISM|ZEN|DHARMA|ZENDO|SANGHA|VIHARA|WAT|VIPASSANA|THERAVADA|SOKA GAKKAI|CHUA)\b/],
  ["hindu", /\b(HINDU|MANDIR|VEDANTA|ISKCON|KRISHNA CONSCIOUSNESS|SWAMINARAYAN|VEDIC)\b/],
  ["sikh", /\b(SIKH|SIKHS|GURDWARA|GURUDWARA|GURUDWARA?H?)\b/],
  ["baptist", /\bBAPTISTS?\b|\bBAUTISTA\b/],
  ["lutheran", /\b(LUTHERAN|LUTHERANS|LUTERANA|ELCA)\b/],
  ["methodist", /\b(METHODISTS?|WESLEYAN|METODISTA|A M E|AME|CME|C M E)\b/],
  ["presbyterian", /\b(PRESBYTERIANS?|PRESBITERIANA|PRESBYTERY)\b/],
  ["episcopal", /\b(EPISCOPAL|EPISCOPALIANS?|ANGLICAN)\b/],
  ["pentecostal", /\b(ASSEMBL(Y|IES) OF GOD|ASAMBLEAS? DE DIOS|PENTECOSTAL|PENTECOSTES|FOURSQUARE|CHURCH OF GOD|IGLESIA DE DIOS|APOSTOLIC|APOSTOLICA|FULL GOSPEL|HOLINESS|COGIC|VINEYARD (CHURCH|CHRISTIAN))\b/],
  ["nazarene", /\bNAZARENE\b|\bNAZARENO\b/],
  ["church-of-christ", /\b(CHURCH(ES)? OF CHRIST|IGLESIA DE CRISTO|DISCIPLES OF CHRIST)\b/],
  ["mennonite-brethren", /\b(MENNONITES?|AMISH|BRETHREN|HUTTERIAN)\b/],
  ["quaker", /\b(QUAKERS?|FRIENDS (MEETING|CHURCH)|SOCIETY OF FRIENDS)\b/],
  ["reformed", /\b(REFORMED|CONGREGATIONAL (CHURCH|UCC|UNITED))\b/],
  ["catholic", /\b(CATHOLICS?|DIOCESES?|DIOCESAN|ARCHDIOCESE|KNIGHTS OF COLUMBUS|CATOLICA|OUR LADY|SACRED HEART|HOLY ROSARY|IMMACULATE (CONCEPTION|HEART)|CARMELITES?|FRANCISCANS?|DOMINICAN (SISTERS|FRIARS)|JESUITS?|BENEDICTINES?|SISTERS OF (ST|SAINT|CHARITY|MERCY|PROVIDENCE|NOTRE DAME|LORETTO|THE (HOLY|SACRED|BLESSED))|ST VINCENT DE PAUL)\b/],
  ["christian", /\b(CHRISTIAN|CHRISTIANS|CHRIST|CHRISTS|JESUS|CHURCH|CHURCHES|CHAPEL|GOSPEL|MINISTRY|MINISTRIES|MINISTERIOS?|IGLESIA|BIBLE|EVANGELICAL|EVANGELISTIC|CALVARY|WORSHIP CENTER|TABERNACLE|CRUCIFIED|CRISTO|CRISTIAN[AO]|EGLISE|PRAYER|MISSIONARY|DISCIPLES)\b/],
];
export function traditionOf(name: string): string | null {
  const key = nameKey(name);
  return traditions.find(([, words]) => words.test(key))?.[0] ?? null;
}

const table = <T extends string>(of: Record<string, [T, string]>) => new Map(Object.values(of).flatMap(([means, words]) => words.split("|").map((w) => { const at = w.lastIndexOf(":"); return [w.slice(0, at), [means, Number(w.slice(at + 1))]] as [string, [T, number]]; })));
const causes = table(causeTerms), kinds = table(kindTerms);
/** Each word and each pair of words beside each other, without numbers. */
export function termsOf(name: string): Set<string> {
  const words = nameKey(name.replace(/['’]/g, "")).split(" ").filter((w) => w && !/^\d+$/.test(w));
  return new Set([...words, ...words.slice(1).map((w, i) => words[i] + " " + w)]);
}
function surest<T>(known: Map<string, [T, number]>, name: string): T | null {
  let best: [T, number] | undefined;
  for (const t of termsOf(name)) { const k = known.get(t); if (k && (!best || k[1] > best[1])) best = k; }
  return best?.[0] ?? null;
}
/** An NTEE major group letter, or null when the name does not say. */
export const causeOf = (name: string): string | null => surest(causes, name);
// The IRS rarely lists these, so its names do not teach them.
const owners = /\b(HOME ?OWNERS?|PROPERTY OWNERS|LOT OWNERS|UNIT OWNERS|CONDOMINIUMS?|CONDO|HOA|POA|TOWNHOMES?|TOWNHOUSES?|COOPERATIVE|OWNERS ASSOCIATION|OWNERS ASSN)\b/;
export const natureOf = (name: string): Nature | null => owners.test(nameKey(name)) ? "mutual-benefit" : surest(kinds, name);
