// Colorado Secretary of State business entities, from the state's open data ("Business Entities in Colorado",
// data.colorado.gov 4ykn-tg5h, refreshed daily). Rows are paged by entity ID for the backfill and by the dataset's
// own update time afterwards, so a sync can stop and resume anywhere.
import type { Entity, Source } from "./types";

const dataset = "https://data.colorado.gov/resource/4ykn-tg5h.json";
const columns = [
  ":updated_at",
  "entityid",
  "entityname",
  "principaladdress1",
  "principaladdress2",
  "principalcity",
  "principalstate",
  "principalzipcode",
  "principalcountry",
  "entitystatus",
  "jurisdictonofformation",
  "entitytype",
  "entityformdate",
  "agentfirstname",
  "agentmiddlename",
  "agentlastname",
  "agentsuffix",
  "agentorganizationname",
].join(",");

/** Colorado entity type codes, as the old good-standing service described them. Unknown codes pass through. */
export const coloradoForms: Record<string, string> = {
  DLLC: "limited liability company",
  FLLC: "foreign limited liability company",
  DPC: "corporation",
  "DPC-PBC": "public benefit corporation",
  FPC: "foreign corporation",
  DNC: "nonprofit corporation",
  FNC: "foreign nonprofit corporation",
  DLP: "limited partnership",
  FLP: "foreign limited partnership",
  DLLP: "limited liability partnership",
  FLLP: "foreign limited liability partnership",
  DLLLP: "limited liability limited partnership",
  FLLLP: "foreign limited liability limited partnership",
  GP: "general partnership",
  FO: "foreign other",
  UNA: "unincorporated nonprofit association",
  DLCA: "limited cooperative association",
  "DLCA-PBC": "public benefit limited cooperative association",
  FCOOP: "foreign cooperative",
  CS: "corporation sole",
};

type Row = Record<string, string | undefined>;
const text = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function coloradoEntity(row: Row): Entity | null {
  const id = row.entityid?.trim();
  const name = text(row.entityname);
  if (!id || !/^\d{1,20}$/.test(id) || !name || !row[":updated_at"]) return null;
  const person = [row.agentfirstname, row.agentmiddlename, row.agentlastname, row.agentsuffix]
    .map(text)
    .filter(Boolean)
    .join(" ");
  return {
    state: "CO",
    entityId: id,
    name,
    status: text(row.entitystatus),
    type: text(row.entitytype),
    jurisdiction: text(row.jurisdictonofformation),
    formed: row.entityformdate ? row.entityformdate.slice(0, 10) : null,
    address1: text(row.principaladdress1),
    address2: text(row.principaladdress2),
    city: text(row.principalcity),
    region: text(row.principalstate),
    postal: text(row.principalzipcode),
    country: text(row.principalcountry),
    agent: text(row.agentorganizationname) ?? (person || null),
    sourceUpdated: row[":updated_at"]!,
  };
}

/** Socrata's floating timestamps: compare without the trailing Z. */
const floating = (iso: string) => iso.replace(/Z$/, "");

export function colorado(appToken?: string, fetcher: typeof fetch = fetch): Source {
  async function page(params: Record<string, string>, timeout = 60000) {
    const url = new URL(dataset);
    url.searchParams.set("$select", columns);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetcher(url, {
      headers: { accept: "application/json", ...(appToken && { "x-app-token": appToken }) },
      signal: AbortSignal.timeout(timeout),
    });
    if (!res.ok) throw Error(`Colorado open data returned ${res.status}`);
    const rows = (await res.json()) as Row[];
    if (!Array.isArray(rows)) throw Error("Colorado open data returned an invalid page");
    return rows;
  }
  return {
    state: "CO",
    name: "Colorado",
    detailUrl: (entityId) =>
      "https://www.coloradosos.gov/biz/BusinessEntityDetail.do?masterFileId=" + encodeURIComponent(entityId),
    form: (type) => (type ? coloradoForms[type] ?? type : null),
    async backfill(afterId, limit) {
      const rows = await page({
        $order: "entityid",
        $limit: String(limit),
        ...(afterId && { $where: `entityid > ${BigInt(afterId)}` }),
      });
      return rows;
    },
    async changes(since, afterId, limit) {
      const at = floating(since);
      if (!/^\d{4}-\d\d-\d\dT[\d:.]+$/.test(at)) throw Error("Invalid sync high-water mark");
      return page({
        $order: ":updated_at,entityid",
        $limit: String(limit),
        $where: afterId
          ? `:updated_at > '${at}' OR (:updated_at = '${at}' AND entityid > ${BigInt(afterId)})`
          : `:updated_at > '${at}'`,
      });
    },
    toEntity: coloradoEntity,
    live: {
      byId: (entityId) =>
        /^\d{1,20}$/.test(entityId) ? page({ $where: `entityid = '${entityId}'`, $limit: "1" }, 10000) : Promise.resolve([]),
      named(text, limit) {
        const prefix = text.toUpperCase().replace(/[%_]/g, " ").replace(/'/g, "''").trim();
        if (prefix.length < 2) return Promise.resolve([]);
        return page(
          {
            $where: `upper(entityname) like '${prefix}%' OR upper(entityname) like 'THE ${prefix}%'`,
            $limit: String(Math.min(limit * 5, 100)),
          },
          10000,
        );
      },
    },
  };
}
