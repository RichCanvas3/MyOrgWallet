// Live sources, called at lookup time: GLEIF (free, no key) and OpenCorporates (when an API token is configured).
// Each returns a uniform result and never throws: a source that fails is reported, not fatal.

export type LiveMatch = {
  source: "GLEIF" | "OpenCorporates";
  name: string;
  /** The company number at its registration authority (a Secretary of State ID for US states). */
  registrationNumber: string | null;
  jurisdiction: string | null;
  status: string | null;
  lei?: string;
  incorporationDate?: string | null;
  address?: string | null;
  url: string;
};
export type LiveResult = { source: LiveMatch["source"]; status: "ok" | "unavailable" | "not configured"; matches: LiveMatch[] };

const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function gleif(name: string, fetcher: typeof fetch = fetch): Promise<LiveResult> {
  try {
    const url = new URL("https://api.gleif.org/api/v1/lei-records");
    url.searchParams.set("filter[fulltext]", name);
    url.searchParams.set("filter[entity.legalAddress.country]", "US");
    url.searchParams.set("page[size]", "5");
    const res = await fetcher(url, { headers: { accept: "application/vnd.api+json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw Error();
    const body = (await res.json()) as { data?: { attributes: any }[] };
    return {
      source: "GLEIF",
      status: "ok",
      matches: (body.data ?? []).map(({ attributes: a }) => {
        const e = a.entity ?? {};
        const addr = e.legalAddress ?? {};
        return {
          source: "GLEIF" as const,
          name: clean(e.legalName?.name) ?? a.lei,
          registrationNumber: clean(e.registeredAs),
          jurisdiction: clean(e.jurisdiction),
          status: clean(e.status),
          lei: a.lei,
          address: [...(addr.addressLines ?? []), addr.city, addr.region, addr.postalCode].filter(Boolean).join(", ") || null,
          url: "https://search.gleif.org/#/record/" + encodeURIComponent(a.lei),
        };
      }),
    };
  } catch {
    return { source: "GLEIF", status: "unavailable", matches: [] };
  }
}

export async function openCorporates(
  name: string,
  state: string,
  token: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<LiveResult> {
  if (!token) return { source: "OpenCorporates", status: "not configured", matches: [] };
  try {
    const url = new URL("https://api.opencorporates.com/v0.4/companies/search");
    url.searchParams.set("q", name);
    url.searchParams.set("jurisdiction_code", "us_" + state.toLowerCase());
    url.searchParams.set("per_page", "5");
    url.searchParams.set("api_token", token);
    const res = await fetcher(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw Error();
    const body = (await res.json()) as { results?: { companies?: { company: any }[] } };
    return {
      source: "OpenCorporates",
      status: "ok",
      matches: (body.results?.companies ?? []).map(({ company: c }) => ({
        source: "OpenCorporates" as const,
        name: clean(c.name) ?? "",
        registrationNumber: clean(c.company_number),
        jurisdiction: clean(c.jurisdiction_code),
        status: clean(c.current_status),
        incorporationDate: clean(c.incorporation_date),
        address: clean(c.registered_address_in_full),
        url: clean(c.opencorporates_url) ?? "https://opencorporates.com",
      })),
    };
  } catch {
    return { source: "OpenCorporates", status: "unavailable", matches: [] };
  }
}

export type LeiRecord = {
  lei: string;
  legalName: string;
  jurisdiction: string | null;
  registrationAuthority: string | null;
  registrationNumber: string | null;
  entityStatus: string | null;
  registrationStatus: string | null;
  nextRenewal: string | null;
  legalForm: string | null;
  address: string | null;
  url: string;
};
function leiRecord(a: any): LeiRecord {
  const e = a.entity ?? {};
  const addr = e.legalAddress ?? {};
  return {
    lei: a.lei,
    legalName: e.legalName?.name ?? a.lei,
    jurisdiction: e.jurisdiction ?? null,
    registrationAuthority: e.registeredAt?.id ?? null,
    registrationNumber: e.registeredAs ?? null,
    entityStatus: e.status ?? null,
    registrationStatus: a.registration?.status ?? null,
    nextRenewal: a.registration?.nextRenewalDate?.slice(0, 10) ?? null,
    legalForm: e.legalForm?.id ?? null,
    address: [...(addr.addressLines ?? []), addr.city, addr.region, addr.postalCode].filter(Boolean).join(", ") || null,
    url: "https://search.gleif.org/#/record/" + encodeURIComponent(a.lei),
  };
}

/** The LEI for a registration (authority code + local ID), or one LEI record: exact identifier matches. */
export async function leiFor(
  by: { lei?: string; authority?: string; number?: string },
  fetcher: typeof fetch = fetch,
): Promise<LeiRecord[] | null> {
  try {
    const url = by.lei
      ? new URL("https://api.gleif.org/api/v1/lei-records/" + encodeURIComponent(by.lei))
      : new URL("https://api.gleif.org/api/v1/lei-records");
    if (!by.lei) {
      url.searchParams.set("filter[entity.registeredAs]", by.number!);
      url.searchParams.set("filter[entity.registeredAt.id]", by.authority!);
    }
    const res = await fetcher(url, { headers: { accept: "application/vnd.api+json" }, signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return [];
    if (!res.ok) throw Error();
    const body = (await res.json()) as { data: any };
    return (Array.isArray(body.data) ? body.data : [body.data]).map((d: any) => leiRecord(d.attributes));
  } catch {
    return null;
  }
}
