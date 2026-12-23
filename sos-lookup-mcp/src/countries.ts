// US states and territories, ISO 3166-1 countries, and how a place is written. No Worker dependencies: the wallet shows
// these too.
import { registers } from "./states/registers";

const territories: Record<string, string> = { AS: "American Samoa", DC: "District of Columbia", GU: "Guam", MP: "Northern Mariana Islands", PR: "Puerto Rico", VI: "U.S. Virgin Islands" };
/** The states, the District of Columbia and the territories, by name. Only the states have a register here. */
export const usAreas: Record<string, string> = Object.fromEntries(
  [...Object.values(registers).map((r) => [r.state, r.name] as const), ...Object.entries(territories)].sort((a, b) => a[1].localeCompare(b[1], "en")),
);
/** The state code of records held for organizations outside all of those. */
export const ABROAD = "XX";

const codes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const names = new Intl.DisplayNames(["en"], { type: "region" });

/** A US territory is under the United States, not here. */
export const countries: Record<string, string> = Object.fromEntries(
  codes.filter((c) => !Object.hasOwn(territories, c)).map((c) => [c, names.of(c) ?? c] as const).sort((a, b) => a[1].localeCompare(b[1], "en")),
);

export type Place = { city?: string | null; region?: string | null; country?: string | null };
/** "Geneva, Switzerland", "Denver, CO", or null when no place is known. */
export function placeName({ city, region, country }: Place) {
  const parts = [city, region !== city && region, country && country !== "US" && countries[country]].filter(Boolean);
  return parts.join(", ") || (country === "US" ? countries.US! : null);
}

const plain = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and").replace(/^the /i, "").replace(/\bSt\. /g, "Saint ").replace(/[^A-Za-z]+/g, " ").trim().toUpperCase();
const byName = new Map([...Object.entries(countries).map(([code, name]) => [plain(name), code] as const), ...Object.entries({
  ENGLAND: "GB", SCOTLAND: "GB", WALES: "GB", "NORTHERN IRELAND": "GB", "GREAT BRITAIN": "GB", "HONG KONG": "HK", MACAU: "MO", TURKEY: "TR", BURMA: "MM", MYANMAR: "MM", "CZECH REPUBLIC": "CZ", "REPUBLIC OF KOREA": "KR",
  KOREA: "KR", "DEMOCRATIC REPUBLIC OF THE CONGO": "CD", "CONGO DEMOCRATIC REPUBLIC OF THE": "CD", CONGO: "CG", "IVORY COAST": "CI", "COTE D IVOIRE": "CI", "WEST BANK": "PS", "GAZA STRIP": "PS", PALESTINE: "PS", HOLLAND: "NL", MICRONESIA: "FM", "FEDERATED STATES OF MICRONESIA": "FM",
  MACEDONIA: "MK", SWAZILAND: "SZ", "CAPE VERDE": "CV", "BRITISH VIRGIN ISLANDS": "VG", "TRINIDAD AND TOBAGO": "TT", "REPUBLIC OF IRELAND": "IE", "PEOPLES REPUBLIC OF CHINA": "CN", "BOSNIA HERZEGOVINA": "BA",
})]);
/** The country a register or tax list names in words. */
export const countryNamed = (name: string): string | null => byName.get(plain(name)) ?? null;
