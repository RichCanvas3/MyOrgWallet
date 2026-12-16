// organization.readPublicSource: one exact read of a named public record source, for a caller that already holds the
// key (a State ID, a filing document ID or an EIN). The caller never names a URL: it names a source from the list
// below, and this server builds the request, bounds it and reports how it went. Nothing is followed or redirected.
import { RefError } from "./organization";

export type Outcome =
  | "ok" | "not_found_in_source" | "ambiguous_match" | "rate_limited" | "access_required" | "source_unavailable" | "parse_failed";
type Row = Record<string, string>;
export type SourceContext = { fetch?: typeof fetch; socrataToken?: string; now?: () => Date };

export const PUBLIC_SOURCES = ["colorado-open-data", "irs-exempt-organizations", "propublica-nonprofit-explorer", "nonprofit-search", "irs-form-990", "state-business-register"];
/** Colorado open-data datasets this server reads, by Socrata ID. */
export const coloradoDatasets: Record<string, string> = {
  "4ykn-tg5h": "Colorado business register",
  "37wu-kn3g": "Colorado charity disclosures",
  "7jm9-f28m": "Colorado charitable purpose",
  "mr4v-jz8u": "Colorado reported officers and directors",
  "casm-dbbj": "Colorado business transaction history",
  "u7sb-g482": "Colorado trade names",
};
const IRS = "https://www.irs.gov/pub/irs-soi/eo_co.csv";
const PROPUBLICA = "https://projects.propublica.org/nonprofits/api/v2/organizations/";
const required = ["EIN", "NAME", "STATE", "SUBSECTION", "STATUS", "RULING", "DEDUCTIBILITY", "TAX_PERIOD", "FILING_REQ_CD", "NTEE_CD"];
const optional = ["CITY", "REVENUE_AMT", "ASSET_AMT"];

class Failed extends Error {
  constructor(readonly outcome: Outcome) { super(outcome); }
}
const outcomeOf = (e: unknown): Outcome => (e instanceof Failed ? e.outcome : e instanceof SyntaxError ? "parse_failed" : "source_unavailable");

async function get(ctx: SourceContext, url: string, max: number, headers: Record<string, string> = {}, ms = 8000) {
  const res = await (ctx.fetch ?? fetch)(url, { headers, redirect: "manual", signal: AbortSignal.timeout(ms) });
  if (!res.ok)
    throw new Failed(res.status === 404 ? "not_found_in_source" : res.status === 429 ? "rate_limited"
      : res.status === 401 || res.status === 403 ? "access_required" : res.status >= 500 ? "source_unavailable" : "parse_failed");
  if (Number(res.headers.get("content-length")) > max) throw new Failed("parse_failed");
  return res;
}

type Index = { rows: Map<string, Row | null>; date?: string; observedAt: string };
let cached: { expires: number; lookup: Promise<Index>; fetch: typeof fetch | undefined } | undefined;
// One short-lived, in-memory index per isolate. Only the columns above survive the parse. A failed download is not cached.
async function indexBmf(ctx: SourceContext): Promise<Index> {
  const res = await get(ctx, IRS, 12_000_000, {}, 20000);
  const body = await res.text();
  if (body.length > 12_000_000) throw new Failed("parse_failed");
  const lines = body.split(/\r?\n/);
  const parse = (s: string) =>
    s.includes('"')
      ? (s.match(/(?:"(?:[^"]|"")*"|[^,]*)(?:,|$)/g) || []).map((f) => f.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"'))
      : s.split(",");
  const header = parse(lines.shift() || "");
  const fields = [...required, ...optional].map((name) => ({ name, i: header.indexOf(name) }));
  if (fields.some((f) => f.i === -1 && required.includes(f.name))) throw new Failed("parse_failed");
  const rows: Index["rows"] = new Map();
  for (const line of lines) {
    if (!line) continue;
    const parts = parse(line);
    const row: Row = {};
    for (const { name, i } of fields) row[name] = parts[i]?.trim() ?? "";
    if (!/^\d{9}$/.test(row.EIN!)) continue;
    rows.set(row.EIN!, rows.has(row.EIN!) ? null : row); // null: the EIN is listed twice
  }
  if (!rows.size) throw new Failed("parse_failed");
  const changed = Date.parse(res.headers.get("last-modified") || "");
  return {
    rows,
    date: Number.isFinite(changed) ? new Date(changed).toISOString().slice(0, 10) : undefined,
    observedAt: (ctx.now?.() ?? new Date()).toISOString(),
  };
}
function bmf(ctx: SourceContext) {
  if (cached && cached.fetch === ctx.fetch && cached.expires > Date.now()) return cached.lookup;
  const lookup = indexBmf(ctx).catch((e) => { cached = undefined; throw e; });
  cached = { expires: Date.now() + 12 * 3600_000, lookup, fetch: ctx.fetch };
  return lookup;
}
/** A legal name as the registers compare it: lower case, without punctuation, a leading "the" or a corporate suffix. */
export const legalKey = (v: string) =>
  v.toLowerCase().replace(/\s+\(fsts\)$/, "").replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/^the /, "").replace(/ (inc|incorporated|corp|corporation)$/, "").trim();

// ── every state ──────────────────────────────────────────────────────────────────────────────────────────────────
const PROPUBLICA_SEARCH = "https://projects.propublica.org/nonprofits/api/v2/search.json";
const RETURNS = "https://990-infrastructure.gtdata.org/irs-data/efilexml";
const RETURN_FILE = "https://gt990datalake-rawdata.s3.amazonaws.com/EfileData/XmlFiles/";

/** A business on a state's register, in one shape. No street, email or home address is read from any register. */
export interface RegisterRow {
  authority: string; number: string; name: string; type: string; status: string; city: string; state: string; formed: string;
  agent: string; people: { name: string; role: string }[]; url: string;
}
type Register = { authority: string; label: string; url: string; name: string; number: string; select: string; read(row: Row): Omit<RegisterRow, "authority" | "url"> };
const full = (...parts: (string | undefined)[]) => parts.map((p) => (p ?? "").trim()).filter(Boolean).join(" ");
const dateOf = (v?: string) => (/^\d{4}-\d\d-\d\d/.test(v ?? "") && !v!.startsWith("0001") ? v!.slice(0, 10) : "");
/** State business registers published as open data, with their GLEIF registration authority codes. Colorado has its own datasets above. */
export const stateRegisters: Record<string, Register> = {
  CT: { authority: "RA000600", label: "Connecticut business register", url: "https://data.ct.gov/resource/n7gp-d28j.json", name: "name", number: "accountnumber",
    select: "id,accountnumber,name,business_type,status,billingcity,billingstate,date_registration",
    read: (r) => ({ number: r.accountnumber ?? "", name: r.name ?? "", type: r.business_type ?? "", status: r.status ?? "", city: r.billingcity ?? "", state: r.billingstate ?? "", formed: dateOf(r.date_registration), agent: "", people: [] }) },
  NY: { authority: "RA000628", label: "New York active corporations", url: "https://data.ny.gov/resource/n9v6-gdp6.json", name: "current_entity_name", number: "dos_id",
    select: "dos_id,current_entity_name,entity_type,initial_dos_filing_date,dos_process_city,dos_process_state,location_city,location_state,chairman_name,registered_agent_name",
    read: (r) => ({ number: r.dos_id ?? "", name: r.current_entity_name ?? "", type: r.entity_type ?? "", status: "Active", city: r.location_city ?? r.dos_process_city ?? "", state: r.location_state ?? r.dos_process_state ?? "",
      formed: dateOf(r.initial_dos_filing_date), agent: r.registered_agent_name ?? "", people: r.chairman_name ? [{ name: r.chairman_name, role: "Chief executive officer" }] : [] }) },
  OR: { authority: "RA000631", label: "Oregon active businesses", url: "https://data.oregon.gov/resource/tckn-sxa6.json", name: "business_name", number: "registry_number",
    select: "registry_number,business_name,entity_type,registry_date,associated_name_type,first_name,middle_name,last_name,city,state",
    read: (r) => {
      const who = full(r.first_name, r.middle_name, r.last_name), kind = (r.associated_name_type ?? "").toUpperCase(), office = kind === "PRINCIPAL PLACE OF BUSINESS";
      return { number: r.registry_number ?? "", name: r.business_name ?? "", type: r.entity_type ?? "", status: "Active", city: office ? r.city ?? "" : "", state: office ? r.state ?? "" : "", formed: dateOf(r.registry_date),
        agent: kind === "REGISTERED AGENT" ? who : "", people: who && /^(?:PRESIDENT|SECRETARY|MANAGER|MEMBER)$/.test(kind) ? [{ name: who, role: kind }] : [] };
    } },
  PA: { authority: "RA000632", label: "Pennsylvania registered businesses", url: "https://data.pa.gov/resource/xvd7-5r2c.json", name: "business_name", number: "filing_number",
    select: "filing_number,business_name,typeofbusinessregistration,creationdate,city,state,party_type,first_name,middle_name,last_name",
    read: (r) => ({ number: r.filing_number ?? "", name: r.business_name ?? "", type: r.typeofbusinessregistration ?? "", status: "", city: r.city ?? "", state: r.state ?? "", formed: dateOf(r.creationdate), agent: "",
      people: full(r.first_name, r.last_name) && r.party_type ? [{ name: full(r.first_name, r.middle_name, r.last_name), role: r.party_type }] : [] }) },
  TX: { authority: "RA000637", label: "Texas active franchise taxpayers", url: "https://data.texas.gov/resource/9cir-efmm.json", name: "taxpayer_name", number: "secretary_of_state_sos_or_coa_file_number",
    select: "secretary_of_state_sos_or_coa_file_number,taxpayer_name,taxpayer_organizational_type,taxpayer_city,taxpayer_state,sos_charter_date,sos_status_code",
    read: (r) => ({ number: r.secretary_of_state_sos_or_coa_file_number ?? "", name: r.taxpayer_name ?? "", type: "", status: r.sos_status_code === "A" ? "Active" : "", city: r.taxpayer_city ?? "", state: r.taxpayer_state ?? "", formed: dateOf(r.sos_charter_date), agent: "", people: [] }) },
};
const CT_PRINCIPALS = "https://data.ct.gov/resource/ka36-64k6.json";

const entity = (v: string) => v.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
/** What a filed Form 990, 990-EZ or 990-PF says about who the organization is. Pay, street addresses and the tax preparer are left out. */
export function parseReturn(xml: string) {
  const first = (tag: string, from = xml) => entity(new RegExp("<" + tag + "(?:\\s[^>]*)?>([^<]*)<").exec(from)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const all = (tag: string) => [...xml.matchAll(new RegExp("<" + tag + "(?:\\s[^>]*)?>([^]*?)</" + tag + ">", "g"))].map((m) => m[1]!);
  const filer = all("Filer")[0] ?? "";
  const people = ["Form990PartVIISectionAGrp", "OfficerDirectorTrusteeEmplGrp", "OfficerDirTrstKeyEmplGrp", "OfficerDirTrstKeyEmplInfoGrp"].flatMap(all)
    .map((g) => ({ name: first("PersonNm", g), role: first("TitleTxt", g), former: /<FormerOfcrDirectorTrusteeInd>\s*X/i.test(g) }))
    .filter((p, i, list) => p.name && p.role && list.findIndex((q) => q.name === p.name && q.role === p.role) === i).slice(0, 30);
  const programs = [...all("ProgSrvcAccomActy2Grp"), ...all("ProgSrvcAccomActy3Grp"), ...all("ProgramSrvcAccomplishmentGrp")].map((g) => first("Desc", g) || first("DescriptionProgramSrvcAccomTxt", g));
  return {
    ein: first("EIN", filer), name: [first("BusinessNameLine1Txt", filer), first("BusinessNameLine2Txt", filer)].filter(Boolean).join(" "),
    city: first("CityNm", filer), state: first("StateAbbreviationCd", filer), phone: first("PhoneNum", filer), website: first("WebsiteAddressTxt"),
    mission: first("MissionDesc") || first("ActivityOrMissionDesc") || first("PrimaryExemptPurposeTxt"),
    principalOfficer: first("PrincipalOfficerNm"), formed: first("FormationYr"), form: first("ReturnTypeCd"), period: first("TaxPeriodEndDt"),
    people, programs: [first("Desc"), ...programs].filter((p, i, list) => p.length > 10 && list.indexOf(p) === i).slice(0, 4).map((p) => p.slice(0, 500)),
  };
}

const word = (v: unknown, pattern: RegExp, what: string) => {
  if (typeof v !== "string" || !pattern.test(v)) throw new RefError("Give " + what + ".");
  return v;
};

export async function readPublicSource(ctx: SourceContext, args: Record<string, unknown>) {
  const observedAt = (ctx.now?.() ?? new Date()).toISOString();
  switch (args.source) {
    case "colorado-open-data": {
      const dataset = word(args.dataset, /^[a-z0-9]{4}-[a-z0-9]{4}$/, "a dataset");
      if (!coloradoDatasets[dataset]) throw new RefError("This server does not read the dataset " + dataset + ".");
      const select = word(args.select, /^[a-z0-9_]+(?:,[a-z0-9_]+){0,40}$/, "the columns to select");
      if (typeof args.where !== "string" || !args.where.trim() || args.where.length > 30_000 || /[\u0000-\u001f;]|--/.test(args.where))
        throw new RefError("Give a where clause.");
      const limit = Math.min(Math.max(Number(args.limit) || 2, 1), 2000);
      const params = new URLSearchParams({ $select: select, $where: args.where, $limit: String(limit) });
      if (args.order !== undefined) params.set("$order", word(args.order, /^[a-z0-9_]+(?: (?:ASC|DESC))?(?:, ?[a-z0-9_]+(?: (?:ASC|DESC))?){0,3}$/i, "an order"));
      const url = "https://data.colorado.gov/resource/" + dataset + ".json?" + params.toString().replace(/%2C/g, ",");
      const about = { source: "colorado-open-data", label: coloradoDatasets[dataset], url, observedAt };
      try {
        const max = Math.min(Math.max(Number(args.maxBytes) || 250_000, 1000), 4_000_000);
        const value: unknown = await (
          await get(ctx, url, max, { accept: "application/json", ...(ctx.socrataToken && { "x-app-token": ctx.socrataToken }) })
        ).json();
        if (!Array.isArray(value) || value.length > limit || value.some((r) => !r || typeof r !== "object" || Array.isArray(r)))
          throw new Failed("parse_failed");
        return { ...about, outcome: (value.length ? "ok" : "not_found_in_source") as Outcome, rows: value as Row[] };
      } catch (e) {
        return { ...about, outcome: outcomeOf(e), rows: [] };
      }
    }
    case "irs-exempt-organizations": {
      const about = { source: "irs-exempt-organizations", label: "IRS Exempt Organizations Business Master File · Colorado", url: IRS };
      let index: Index;
      try { index = await bmf(ctx); }
      catch (e) { return { ...about, observedAt, outcome: outcomeOf(e), rows: [] }; }
      const dated = { ...about, observedAt: index.observedAt, ...(index.date && { date: index.date }) };
      if (args.ein !== undefined) {
        const digits = word(args.ein, /^\d{2}-?\d{7}$/, "a nine-digit EIN").replace("-", "");
        const row = index.rows.get(digits);
        return { ...dated, outcome: (row === null ? "ambiguous_match" : row ? "ok" : "not_found_in_source") as Outcome, rows: row ? [row] : [] };
      }
      // By legal name and mailing city: at most two rows, so a caller can tell one match from several.
      const name = legalKey(word(args.name, /^.{4,200}$/s, "a legal name of at least four characters"));
      const city = word(args.city, /^.{1,80}$/s, "a mailing city").trim().toLowerCase();
      const rows: Row[] = [];
      for (const row of index.rows.values()) {
        if (row?.STATE === "CO" && (row.CITY ?? "").toLowerCase() === city && legalKey(row.NAME!) === name) rows.push(row);
        if (rows.length > 1) break;
      }
      return { ...dated, outcome: (rows.length > 1 ? "ambiguous_match" : rows.length ? "ok" : "not_found_in_source") as Outcome, rows };
    }
    case "propublica-nonprofit-explorer": {
      const digits = word(args.ein, /^\d{2}-?\d{7}$/, "a nine-digit EIN").replace("-", "");
      const url = PROPUBLICA + digits + ".json";
      const about = { source: "propublica-nonprofit-explorer", label: "ProPublica Nonprofit Explorer", url, observedAt };
      try {
        const record = (await (await get(ctx, url, 4_000_000, { accept: "application/json" })).json()) as Record<string, unknown>;
        if (!record?.organization || !Array.isArray(record.filings_with_data) || !Array.isArray(record.filings_without_data))
          throw new Failed("parse_failed");
        return { ...about, outcome: "ok" as Outcome, record };
      } catch (e) {
        return { ...about, outcome: outcomeOf(e), record: null };
      }
    }
  }
  if (args.source === "nonprofit-search") {
    const name = word(args.name, /^[^\u0000-\u001f<>]{3,120}$/, "a name of at least three characters"), params = new URLSearchParams({ q: name });
    if (args.state) params.set("state[id]", word(args.state, /^[A-Z]{2}$/, "a two-letter state"));
    const url = PROPUBLICA_SEARCH + "?" + params;
    const about = { source: "nonprofit-search", label: "IRS tax-exempt organizations · ProPublica", url, observedAt };
    try {
      const found = (await (await get(ctx, url, 1_000_000, { accept: "application/json" })).json()) as { organizations?: Record<string, unknown>[] };
      if (!Array.isArray(found?.organizations)) throw new Failed("parse_failed");
      const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
      const rows = found.organizations.slice(0, 25).map((o) => ({ EIN: text(o.ein).padStart(9, "0"), NAME: text(o.name), CITY: text(o.city), STATE: text(o.state), NTEE_CD: text(o.ntee_code), SUBSECTION: text(o.subseccd) }))
        .filter((o) => /^\d{9}$/.test(o.EIN) && o.NAME);
      return { ...about, outcome: (rows.length ? "ok" : "not_found_in_source") as Outcome, rows };
    } catch (e) { return { ...about, outcome: outcomeOf(e), rows: [] }; }
  }
  if (args.source === "irs-form-990") {
    const digits = word(args.ein, /^\d{2}-?\d{7}$/, "a nine-digit EIN").replace("-", "");
    const about = { source: "irs-form-990", label: "IRS Form 990", url: RETURNS + "?ein=" + digits, observedAt };
    try {
      const listed = (await (await get(ctx, about.url, 1_000_000, { accept: "application/json" })).json()) as { body?: { results?: Row[] }; results?: Row[] };
      const filed = (listed.body ?? listed).results;
      if (!Array.isArray(filed)) throw new Failed("parse_failed");
      const latest = filed.filter((r) => r?.EIN === digits && /^990(?:EZ|PF|O)?$/.test(r.FormType ?? "") && typeof r.URL === "string" && r.URL.startsWith(RETURN_FILE) && /^\d{10,25}_public\.xml$/.test(r.URL.slice(RETURN_FILE.length)))
        .sort((x, y) => String(y.TaxPeriod).localeCompare(String(x.TaxPeriod)))[0];
      if (!latest) throw new Failed("not_found_in_source");
      const record = parseReturn(await (await get(ctx, latest.URL!, 8_000_000, {}, 12000)).text());
      if (record.ein !== digits) throw new Failed("parse_failed");
      return { ...about, label: "IRS Form " + (record.form || "990") + (record.period ? " · " + record.period.slice(0, 4) : ""), url: latest.URL!, ...(record.period && { date: record.period }), outcome: "ok" as Outcome, record };
    } catch (e) { return { ...about, outcome: outcomeOf(e), record: null }; }
  }
  if (args.source === "state-business-register") {
    const state = word(args.state, /^[A-Z]{2}$/, "a two-letter state"), register = stateRegisters[state];
    if (!register) return { source: "state-business-register", label: state + " business register", url: "", observedAt, outcome: "unsupported_record_type" as const, rows: [] };
    const number = args.number === undefined ? "" : word(args.number, /^[A-Za-z0-9-]{3,20}$/, "a registration number");
    const bare = (v: string) => legalKey(v.replace(/[\s,]+(?:l\.?\s?l\.?\s?c|ltd|limited)\.?$/i, "")), wanted = number ? "" : bare(word(args.name, /^.{4,200}$/s, "a legal name of at least four characters"));
    if (!number && wanted.length < 4) throw new RefError("Give a legal name of at least four characters.");
    const pattern = wanted.toUpperCase().split(" ").join("%") + "%";
    const where = number ? register.number + "='" + number + "'" : "(upper(" + register.name + ") LIKE '" + pattern + "' OR upper(" + register.name + ") LIKE 'THE " + pattern + "')";
    const read = async (base: string, select: string, filter: string) => {
      const url = base + "?" + new URLSearchParams({ $select: select, $where: filter, $limit: "200" }).toString().replace(/%2C/g, ",");
      const rows: unknown = await (await get(ctx, url, 1_000_000, { accept: "application/json" })).json();
      if (!Array.isArray(rows)) throw new Failed("parse_failed");
      return { url, rows: rows.filter((r): r is Row => !!r && typeof r === "object") };
    };
    const about = { source: "state-business-register", label: register.label, url: register.url, observedAt };
    try {
      const { url, rows } = await read(register.url, register.select, where);
      // One business can take several rows, one for each person or address on its filing.
      const found = new Map<string, RegisterRow & { id?: string }>();
      for (const raw of rows) {
        const row = register.read(raw);
        if (!/^[A-Za-z0-9-]{1,20}$/.test(row.number) || (wanted && bare(row.name) !== wanted)) continue;
        const held = found.get(row.number);
        if (!held) { found.set(row.number, { ...row, authority: register.authority, url: register.url + "?" + register.number + "=" + row.number, ...(raw.id && { id: raw.id }) }); continue; }
        held.city ||= row.city; held.state ||= row.state; held.agent ||= row.agent;
        for (const p of row.people) if (!held.people.some((q) => q.name === p.name && q.role === p.role) && held.people.length < 12) held.people.push(p);
      }
      const all = [...found.values()].slice(0, 10);
      if (state === "CT" && all.length === 1 && /^[A-Za-z0-9]{15,18}$/.test(all[0]!.id ?? ""))
        all[0]!.people = await read(CT_PRINCIPALS, "firstname,lastname,designation", "business_id='" + all[0]!.id + "'").then(
          (r) => r.rows.map((p) => ({ name: full(p.firstname, p.lastname), role: p.designation ?? "" })).filter((p) => p.name && p.role).slice(0, 12), () => []);
      return { ...about, url, outcome: (all.length ? "ok" : "not_found_in_source") as Outcome, rows: all.map(({ id: _id, ...row }) => row) };
    } catch (e) { return { ...about, outcome: outcomeOf(e), rows: [] }; }
  }
  throw new RefError("Name a source: " + PUBLIC_SOURCES.join(", ") + ".");
}
