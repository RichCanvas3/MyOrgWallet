// Federal identifiers, each on only when configured:
// - SAM.gov Entity Management API (UEI): needs SAM_API_KEY. Written to the published v3 response shape; untested
//   against the live API until a key is configured.
// - SEC EDGAR (CIK): the SEC requires a User-Agent naming the operator and a contact (SEC_USER_AGENT).
export type FederalMatch = {
  scheme: "uei" | "cik";
  value: string;
  name: string;
  status: string | null;
  address?: string | null;
  url: string;
};
export type FederalResult = { source: string; status: "ok" | "unavailable" | "not configured"; matches: FederalMatch[] };

export async function samEntities(
  key: string | undefined,
  by: { name?: string; uei?: string; state?: string },
  fetcher: typeof fetch = fetch,
): Promise<FederalResult> {
  const source = "SAM.gov";
  if (!key) return { source, status: "not configured", matches: [] };
  try {
    const url = new URL("https://api.sam.gov/entity-information/v3/entities");
    url.searchParams.set("api_key", key);
    if (by.uei) url.searchParams.set("ueiSAM", by.uei);
    if (by.name) url.searchParams.set("legalBusinessName", by.name);
    if (by.state) url.searchParams.set("physicalAddressProvinceOrStateCode", by.state);
    const res = await fetcher(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw Error();
    const body = (await res.json()) as { entityData?: any[] };
    return {
      source,
      status: "ok",
      matches: (body.entityData ?? []).slice(0, 5).flatMap((e) => {
        const r = e.entityRegistration ?? {};
        const a = e.coreData?.physicalAddress ?? {};
        if (!r.ueiSAM) return [];
        return [{
          scheme: "uei" as const,
          value: r.ueiSAM,
          name: r.legalBusinessName ?? r.ueiSAM,
          status: r.registrationStatus ?? null,
          address: [a.addressLine1, a.city, a.stateOrProvinceCode, a.zipCode].filter(Boolean).join(", ") || null,
          url: "https://sam.gov/entity/" + encodeURIComponent(r.ueiSAM),
        }];
      }),
    };
  } catch {
    return { source, status: "unavailable", matches: [] };
  }
}

/** Companies with SEC tickers (company_tickers.json): name to CIK. Cached for a day at the edge. */
export async function secCompanies(
  userAgent: string | undefined,
  by: { name?: string; cik?: string },
  fetcher: typeof fetch = fetch,
): Promise<FederalResult> {
  const source = "SEC EDGAR";
  if (!userAgent) return { source, status: "not configured", matches: [] };
  try {
    const res = await fetcher("https://www.sec.gov/files/company_tickers.json", {
      headers: { "user-agent": userAgent, accept: "application/json" },
      signal: AbortSignal.timeout(10000),
      cf: { cacheTtl: 86400, cacheEverything: true },
    } as RequestInit);
    if (!res.ok) throw Error();
    const rows = Object.values((await res.json()) as Record<string, { cik_str: number; ticker: string; title: string }>);
    const want = by.name?.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
    const matches = rows
      .filter((r) =>
        by.cik
          ? String(r.cik_str) === String(Number(by.cik))
          : !!want && r.title.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().startsWith(want),
      )
      .slice(0, 5)
      .map((r) => ({
        scheme: "cik" as const,
        value: String(r.cik_str).padStart(10, "0"),
        name: r.title,
        status: "SEC filer · " + r.ticker,
        url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=" + r.cik_str,
      }));
    return { source, status: "ok", matches };
  } catch {
    return { source, status: "unavailable", matches: [] };
  }
}
