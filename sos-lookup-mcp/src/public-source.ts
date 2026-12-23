// organization.readPublicSource: one exact read of a named public record source, for a caller that already holds the
// key (a State ID, a filing document ID or an EIN). The caller never names a URL: it names a source from the list
// below, and this server builds the request, bounds it and reports how it went. Nothing is followed or redirected.
import { RefError } from "./organization";
import type { Return990 } from "./records";
import { readRegister } from "./states";
import { bare, Failed, get, legalKey, outcomeOf, type Outcome, type ReadContext } from "./states/read";
import { NUMBER, registers } from "./states/registers";

type Row = Record<string, string>;
/** `pay`: also what people are paid, for the workspace only. The public tool never sets it. */
export type SourceContext = ReadContext & { pay?: boolean };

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
// ── every state ──────────────────────────────────────────────────────────────────────────────────────────────────
const PROPUBLICA_SEARCH = "https://projects.propublica.org/nonprofits/api/v2/search.json";
const RETURNS = "https://990-infrastructure.gtdata.org/irs-data/efilexml";
const RETURN_FILE = "https://gt990datalake-rawdata.s3.amazonaws.com/EfileData/XmlFiles/";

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

/** The same filing with what it reports of pay, staff and money. Only the workspace's private binding reads these. */
export function returnFigures(xml: string, ein: string, url: string): Return990 {
  const r = parseReturn(xml);
  if (r.ein !== ein) throw new Failed("parse_failed");
  const first = (tag: string, from = xml) => entity(new RegExp("<" + tag + "(?:\\s[^>]*)?>([^<]*)<").exec(from)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const group = (tag: string) => [...xml.matchAll(new RegExp("<" + tag + "(?:\\s[^>]*)?>([^]*?)</" + tag + ">", "g"))].map((m) => m[1]!);
  const amount = (from: string, ...tags: string[]) => { for (const t of tags) { const v = first(t, from); if (/^-?\d+$/.test(v)) return Number(v); } return null; };
  const paid = ["Form990PartVIISectionAGrp", "OfficerDirectorTrusteeEmplGrp", "OfficerDirTrstKeyEmplGrp", "OfficerDirTrstKeyEmplInfoGrp"].flatMap(group), signer = group("BusinessOfficerGrp")[0] ?? "";
  return {
    url, form: r.form, period: r.period, name: r.name, phone: r.phone, website: r.website, mission: r.mission.slice(0, 1500), formed: r.formed, principalOfficer: r.principalOfficer, programs: r.programs,
    signer: first("PersonNm", signer), signerTitle: first("PersonTitleTxt", signer),
    people: r.people.map((p) => { const g = paid.find((x) => first("PersonNm", x) === p.name && first("TitleTxt", x) === p.role) ?? ""; return { ...p, pay: amount(g, "ReportableCompFromOrgAmt", "CompensationAmt"), otherPay: amount(g, "OtherCompensationAmt", "EmployeeBenefitProgramAmt", "EmployeeBenefitsAmt") }; }),
    revenue: amount(xml, "CYTotalRevenueAmt", "TotalRevenueAmt", "TotalRevAndExpnssAmt"), expenses: amount(xml, "CYTotalExpensesAmt", "TotalExpensesAmt", "TotalExpensesRevAndExpnssAmt"),
    assets: amount(xml, "TotalAssetsEOYAmt") ?? amount(group("Form990TotalAssetsGrp")[0] ?? "", "EOYAmt") ?? amount(xml, "TotalAssetsEOYFMVAmt", "FMVAssetsEOYAmt"),
    employees: amount(xml, "TotalEmployeeCnt"), volunteers: amount(xml, "TotalVolunteersCnt"),
  };
}

/**
 * The same filing in full, for a workspace reviewing the organization: its grants, where its money went, what it owned and owed,
 * how it governs itself and what it explained. Organization totals only: no one person's pay, no street address, no preparer.
 */
export function returnDetail(xml: string) {
  const first = (tag: string, from = xml) => entity(new RegExp("<" + tag + "(?:\\s[^>]*)?>([^<]*)<").exec(from)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const group = (tag: string, from = xml) => [...from.matchAll(new RegExp("<" + tag + "(?:\\s[^>]*)?>([^]*?)</" + tag + ">", "g"))].map((m) => m[1]!);
  const amount = (from: string, ...tags: string[]) => { for (const t of tags) { const v = first(t, from); if (/^-?\d+$/.test(v)) return Number(v); } return null; };
  const yes = (tag: string) => { const v = first(tag).toLowerCase(); return v === "1" || v === "true" || v === "x" ? true : v === "0" || v === "false" ? false : null; };
  /** A balance sheet line: what it was when the year began and when it ended. */
  const line = (tag: string) => { const g = group(tag)[0] ?? ""; return { start: amount(g, "BOYAmt"), end: amount(g, "EOYAmt") }; };
  const spent = (tag: string) => { const g = group(tag)[0] ?? ""; return { total: amount(g, "TotalAmt"), program: amount(g, "ProgramServicesAmt"), management: amount(g, "ManagementAndGeneralAmt"), fundraising: amount(g, "FundraisingAmt") }; };
  const scheduleI = group("IRS990ScheduleI")[0] ?? "";
  const grants = group("RecipientTable", scheduleI).map((g) => ({
    name: [first("BusinessNameLine1Txt", g), first("BusinessNameLine2Txt", g)].filter(Boolean).join(" ").slice(0, 200), ein: /^\d{9}$/.test(first("RecipientEIN", g)) ? first("RecipientEIN", g) : "",
    city: first("CityNm", g), state: first("StateAbbreviationCd", g), amount: amount(g, "CashGrantAmt"), other: amount(g, "NonCashAssistanceAmt"), purpose: first("PurposeOfGrantTxt", g).slice(0, 1500),
  })).filter((g) => g.name).slice(0, 80);
  const notes = group("SupplementalInformationDetail").map((g) => ({ about: first("FormAndLineReferenceDesc", g).slice(0, 120), text: first("ExplanationTxt", g).slice(0, 1500) }))
    .filter((n, i, all) => n.text && all.findIndex((x) => x.about === n.about && x.text === n.text) === i).slice(0, 20);
  // The pay schedule lists some of the people on the officer list a second time. For each of them the two totals are compared,
  // and only the sum of the differences leaves here: no name and no one person's pay.
  const listed = ["Form990PartVIISectionAGrp"].flatMap((t) => group(t)), onJ = group("RltdOrgOfficerTrstKeyEmplGrp");
  const gaps = onJ.flatMap((j) => { const p = listed.find((l) => first("PersonNm", l) === first("PersonNm", j)), total = amount(j, "TotalCompensationFilingOrgAmt");
    return p && total !== null ? [Math.abs((amount(p, "ReportableCompFromOrgAmt") ?? 0) + (amount(p, "OtherCompensationAmt") ?? 0) - total)] : []; });
  const payGap = gaps.length ? gaps.reduce((a, b) => a + b, 0) : null;
  return {
    filed: first("ReturnTs").slice(0, 10), periodStart: first("TaxPeriodBeginDt"),
    money: {
      revenue: amount(xml, "CYTotalRevenueAmt", "TotalRevenueAmt"), revenueBefore: amount(xml, "PYTotalRevenueAmt"),
      expenses: amount(xml, "CYTotalExpensesAmt", "TotalExpensesAmt"), expensesBefore: amount(xml, "PYTotalExpensesAmt"),
      contributions: amount(xml, "CYContributionsGrantsAmt"), contributionsBefore: amount(xml, "PYContributionsGrantsAmt"),
      investmentIncome: amount(xml, "CYInvestmentIncomeAmt"), programRevenue: amount(xml, "CYProgramServiceRevenueAmt", "TotalProgramServiceRevenueAmt"),
      grantsPaid: amount(xml, "CYGrantsAndSimilarPaidAmt"), grantsPaidBefore: amount(xml, "PYGrantsAndSimilarPaidAmt"),
      spent: spent("TotalFunctionalExpensesGrp"), officerPay: spent("CompCurrentOfcrDirectorsGrp"),
      paidToOfficers: amount(xml, "TotalReportableCompFromOrgAmt"), otherPaidToOfficers: amount(xml, "TotalOtherCompensationAmt"),
      cash: line("CashNonInterestBearingGrp"), savings: line("SavingsAndTempCashInvstGrp"), receivable: line("PledgesAndGrantsReceivableGrp"),
      assets: { start: amount(xml, "TotalAssetsBOYAmt"), end: amount(xml, "TotalAssetsEOYAmt") }, liabilities: line("TotalLiabilitiesGrp"), netAssets: line("TotalNetAssetsFundBalanceGrp"),
      payables: line("AccountsPayableAccrExpnssGrp"), owedToInsiders: line("LoansFromOfficersDirectorsGrp"), otherChangesInNetAssets: amount(xml, "OtherChangesInNetAssetsAmt"),
    },
    grants, grantsTotal: grants.reduce((n, g) => n + (g.amount ?? 0), 0),
    governance: {
      votingMembers: amount(xml, "GoverningBodyVotingMembersCnt"), independentMembers: amount(xml, "IndependentVotingMemberCnt"), employees: amount(xml, "TotalEmployeeCnt", "EmployeeCnt"), volunteers: amount(xml, "TotalVolunteersCnt"),
      conflictPolicy: yes("ConflictOfInterestPolicyInd"), whistleblowerPolicy: yes("WhistleblowerPolicyInd"), retentionPolicy: yes("DocumentRetentionPolicyInd"),
      audited: yes("FSAuditedInd"), reviewedByAccountant: yes("AccountantCompileOrReviewInd"), loanToInsider: yes("LoanOutstandingInd"), payReviewedForChief: yes("CompensationProcessCEOInd"),
      // Whether it keeps donor-advised funds: a grant to it may be passed on to somebody else.
      donorAdvisedFunds: yes("DonorAdvisedFundInd"), payGap,
    },
    notes,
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
          await get(ctx, url, max, { headers: { accept: "application/json", ...(ctx.socrataToken && { "x-app-token": ctx.socrataToken }) } })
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
        const record = (await (await get(ctx, url, 4_000_000, { headers: { accept: "application/json" } })).json()) as Record<string, unknown>;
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
      const found = (await (await get(ctx, url, 1_000_000, { headers: { accept: "application/json" } })).json()) as { organizations?: Record<string, unknown>[] };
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
      // The directory knows where each organization's newest filing is, from the IRS's own index. The open index below lags by a year
      // or more, so it is asked only when the directory has nothing.
      // An earlier year is asked for by its tax period. Only the directory can find one, and nothing newer is given in its place.
      const period = args.period === undefined ? "" : word(args.period, /^\d{4}-?\d{2}$/, "a tax period as YYYY-MM").replace("-", "");
      const known = !ctx.db ? null : period ? await ctx.db.prepare("SELECT object_id FROM filings_past WHERE ein = ? AND period = ?").bind(digits, period).first<{ object_id: string }>().catch(() => null)
        : await ctx.db.prepare("SELECT object_id FROM filings WHERE ein = ?").bind(digits).first<{ object_id: string }>().catch(() => null);
      if (period && !known) throw new Failed("not_found_in_source");
      let at = known && /^\d{10,25}$/.test(known.object_id) ? RETURN_FILE + known.object_id + "_public.xml" : "", xml = "";
      if (at) xml = await (await get(ctx, at, 8_000_000, {}, 12000)).text().catch(() => "");
      if (period && (!xml || parseReturn(xml).ein !== digits)) throw new Failed(xml ? "parse_failed" : "source_unavailable");
      if (!xml || parseReturn(xml).ein !== digits) {
        const listed = (await (await get(ctx, about.url, 1_000_000, { headers: { accept: "application/json" } })).json()) as { body?: { results?: Row[] }; results?: Row[] };
        const filed = (listed.body ?? listed).results;
        if (!Array.isArray(filed)) throw new Failed("parse_failed");
        const latest = filed.filter((r) => r?.EIN === digits && /^990(?:EZ|PF|O)?$/.test(r.FormType ?? "") && typeof r.URL === "string" && r.URL.startsWith(RETURN_FILE) && /^\d{10,25}_public\.xml$/.test(r.URL.slice(RETURN_FILE.length)))
          .sort((x, y) => String(y.TaxPeriod).localeCompare(String(x.TaxPeriod)))[0];
        if (!latest) throw new Failed("not_found_in_source");
        at = latest.URL!; xml = await (await get(ctx, at, 8_000_000, {}, 12000)).text();
      }
      const record = ctx.pay ? returnFigures(xml, digits, at) : parseReturn(xml);
      if ("ein" in record && record.ein !== digits) throw new Failed("parse_failed");
      return { ...about, label: "IRS Form " + (record.form || "990") + (record.period ? " · " + record.period.slice(0, 4) : ""), url: at, ...(record.period && { date: record.period }), outcome: "ok" as Outcome, record,
        ...(args.detail === true && { detail: returnDetail(xml) }) };
    } catch (e) { return { ...about, outcome: outcomeOf(e), record: null }; }
  }
  if (args.source === "state-business-register") {
    const state = word(args.state, /^[A-Z]{2}$/, "a two-letter state");
    if (!registers[state]) return { source: "state-business-register", label: state + " business register", url: "", observedAt, outcome: "unsupported_record_type" as const, rows: [] };
    const number = args.number === undefined ? undefined : word(args.number, NUMBER, "a registration number");
    const name = args.name === undefined && number ? undefined : word(args.name, /^[^\u0000-\u001f<>]{4,200}$/, "a legal name of at least four characters");
    if (name && bare(name).length < 4) throw new RefError("Give a legal name of at least four characters.");
    return { source: "state-business-register", observedAt, ...(await readRegister(ctx, state, { name, number })) };
  }
  throw new RefError("Name a source: " + PUBLIC_SOURCES.join(", ") + ".");
}
