// Colorado datasets read live (Socrata, data.colorado.gov): small enough, or keyed by entity ID, so a query is fast
// and always current. Charity registrations carry the federal EIN, website and officers that entity records lack.
const base = "https://data.colorado.gov/resource/";
export const datasets = {
  tradeNames: "u7sb-g482",
  charities: "37wu-kn3g",
  charityPeople: "mr4v-jz8u",
  charityPurpose: "7jm9-f28m",
  filings: "casm-dbbj",
} as const;

type Row = Record<string, string | undefined>;
const quote = (s: string) => "'" + s.replace(/'/g, "''") + "'";
const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function socrata(appToken?: string, fetcher: typeof fetch = fetch) {
  return async function query(dataset: string, params: Record<string, string>): Promise<Row[]> {
    const url = new URL(base + dataset + ".json");
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetcher(url, {
      headers: { accept: "application/json", ...(appToken && { "x-app-token": appToken }) },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw Error(`Colorado open data returned ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw Error("Colorado open data returned an invalid result");
    return rows as Row[];
  };
}
export type Query = ReturnType<typeof socrata>;

export type Charity = {
  charityId: string;
  name: string;
  ein: string | null;
  status: string | null;
  formation: string | null;
  website: string | null;
  phone: string | null;
  address: string | null;
  taxExemptStatus: string | null;
  registrationApproved: string | null;
  nextRenewal: string | null;
  url: string;
};
function charity(r: Row): Charity | null {
  if (!r.entityid || !r.name) return null;
  return {
    charityId: r.entityid,
    name: r.name.trim(),
    ein: clean(r.fein),
    status: clean(r.currentstatus),
    formation: clean(r.legalbusinessformation),
    website: clean(r.website),
    phone: clean(r.phone),
    address: [r.principaladdress, r.principalcity, [r.principalstate, r.principalzipcode].filter(Boolean).join(" ")]
      .map(clean).filter(Boolean).join(", ") || null,
    taxExemptStatus: clean(r.taxexemptstatus),
    registrationApproved: clean(r.registrationapproveddate)?.slice(0, 10) ?? null,
    nextRenewal: clean(r.nextrenewalregistrationdate)?.slice(0, 10) ?? null,
    url: base + datasets.charities + ".json?entityid=" + encodeURIComponent(r.entityid),
  };
}
// Sorting server-side makes Socrata scan the whole dataset (seconds); the matches are few, so sort here.
const newestFirst = (rows: Row[]) =>
  rows.sort((a, b) => (b.registrationapproveddate ?? "").localeCompare(a.registrationapproveddate ?? ""));
/** The latest filing per charity: each annual filing is its own row. */
function latestPerCharity(rows: Row[]) {
  const seen = new Map<string, Charity>();
  for (const r of rows) {
    const c = charity(r);
    if (c && !seen.has(c.charityId)) seen.set(c.charityId, c);
  }
  return [...seen.values()];
}
const charityColumns =
  "entityid,name,fein,currentstatus,legalbusinessformation,website,phone,principaladdress,principalcity,principalstate,principalzipcode,taxexemptstatus,registrationapproveddate,nextrenewalregistrationdate";

export async function charitiesNamed(query: Query, words: string, limit = 5) {
  const like = words.toUpperCase().replace(/[%_]/g, " ").trim();
  if (like.length < 3) return [];
  return latestPerCharity(
    await query(datasets.charities, {
      $select: charityColumns,
      $where: `upper(name) like ${quote("%" + like + "%")}`,
      $limit: String(limit * 10),
    }).then(newestFirst),
  ).slice(0, limit);
}

export async function charitiesByEin(query: Query, ein: string) {
  const dashed = ein.slice(0, 2) + "-" + ein.slice(2);
  return latestPerCharity(
    await query(datasets.charities, {
      $select: charityColumns,
      $where: `fein in (${quote(dashed)}, ${quote(ein)})`,
      $limit: "50",
    }).then(newestFirst),
  );
}

export async function charityDetails(query: Query, charityId: string) {
  const [people, purpose] = await Promise.all([
    query(datasets.charityPeople, {
      $select: "documentid,title,firstname,middlename,lastname,businessname",
      $where: `entityid = ${quote(charityId)}`,
      $limit: "500",
    }),
    query(datasets.charityPurpose, {
      $select: "statementofpurpose,filingdate",
      $where: `entityid = ${quote(charityId)}`,
      $order: "filingdate DESC",
      $limit: "1",
    }),
  ]);
  // Each annual filing lists its officers again: the latest filing's list is the current one.
  const latest = people.reduce((m, p) => ((p.documentid ?? "") > m ? p.documentid ?? "" : m), "");
  const officers = new Map<string, { name: string; title: string | null }>();
  for (const p of people) {
    if ((p.documentid ?? "") !== latest) continue;
    const name = [p.firstname, p.middlename, p.lastname].map(clean).filter(Boolean).join(" ") || clean(p.businessname);
    if (name && !officers.has(name.toUpperCase())) officers.set(name.toUpperCase(), { name, title: clean(p.title) });
  }
  return { officers: [...officers.values()], purpose: clean(purpose[0]?.statementofpurpose) };
}

export async function entityExtras(query: Query, entityId: string) {
  const id = quote(entityId);
  const [names, filings] = await Promise.all([
    query(datasets.tradeNames, {
      $select: "tradenamedescription,tradenameform,effectivedate,entitystatus",
      $where: `entityid = ${id}`,
      $limit: "25",
    }),
    query(datasets.filings, {
      $select: "transactionid,historydes,comment,receiveddate,effectivedate",
      $where: `entityid = ${id}`,
      $order: "receiveddate DESC",
      $limit: "10",
    }),
  ]);
  return {
    tradeNames: names
      .map((t) => ({
        name: clean(t.tradenamedescription),
        form: clean(t.tradenameform),
        effective: clean(t.effectivedate)?.slice(0, 10) ?? null,
        status: clean(t.entitystatus),
      }))
      .filter((t) => t.name),
    recentFilings: filings.map((f) => ({
      id: clean(f.transactionid),
      filing: clean(f.historydes),
      comment: clean(f.comment),
      received: clean(f.receiveddate)?.slice(0, 10) ?? null,
    })),
  };
}
