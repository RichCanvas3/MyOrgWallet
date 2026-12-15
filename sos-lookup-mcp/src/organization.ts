// Organization identity: resolves a legal organization from any of its identifiers and assembles its registrations,
// identifiers, status and officers, with PROV-style evidence for every fact (what source, when, and how it was
// matched). An organization is canonical; registrations and identifiers are facts about it, so one company with
// several registrations stays one organization.
import { charitiesByEin, charitiesNamed, charityDetails, entityExtras, type Charity, type Query } from "./colorado-live";
import { formatEin } from "./irs";
import { leiFor, gleif, openCorporates, type LeiRecord } from "./live";
import { samEntities, secCompanies } from "./federal";
import { getAuthority } from "./authorities";
import { asStored, getEntity, matchKey, nameKey, nonprofitByEin, nonprofitsNamed, rankEntities, readSync, searchEntities, type Stored, type StoredNonprofit } from "./store";
import type { Source } from "./types";

export type Context = {
  db: D1Database;
  sources: Source[];
  query: Query;
  openCorporatesToken?: string;
  samKey?: string;
  secUserAgent?: string;
  now?: () => Date;
  /** For organization.readPublicSource: the transport, and the optional Colorado open-data app token. */
  fetch?: typeof fetch;
  socrataToken?: string;
};

/** Registration authority codes from GLEIF's list; registries GLEIF does not list get a local code. */
export const authorities = {
  CO: "RA000599", // Colorado Secretary of State
  CO_CHARITIES: "US-CO-SOS-CHARITIES", // Colorado Secretary of State, charitable solicitations registry
  IRS: "US-IRS-EO", // IRS Exempt Organizations Business Master File
} as const;

type Method = "registry copy" | "registry query" | "identifier match" | "name match";
export type Evidence = {
  id: string;
  claim: string;
  value: string;
  source: string;
  method: Method;
  /** authoritative: the registry states it for this record. probable: linked across registries by name. */
  confidence: "authoritative" | "probable";
  "prov:wasDerivedFrom": string;
  "prov:generatedAtTime": string;
  sourceUpdated?: string | null;
};
export type Identifier = { scheme: string; value: string; authority: string; authorityName: string; evidence: string };
export type Registration = {
  kind: "business" | "charity" | "tax-exempt" | "legal-entity-identifier" | "federal";
  authority: string;
  authorityName: string;
  localId: string;
  legalName: string;
  status: string | null;
  entityType?: string | null;
  formed?: string | null;
  address?: string | null;
  url: string;
  evidence: string;
};
export type Organization = {
  ref: string;
  legalName: string;
  entityType: string | null;
  jurisdictionOfFormation: string | null;
  formed: string | null;
  legalStatus: { status: string | null; goodStanding: boolean; legallyExists: boolean; authority: string | null };
  principalAddress: string | null;
  registeredAgent: string | null;
  website: string | null;
  identifiers: Identifier[];
  registrations: Registration[];
  evidence: Evidence[];
  sources: { source: string; status: string }[];
};

// Colorado statuses under which the entity still legally exists (delinquent entities exist but are not in good standing).
const existing = new Set(["Good Standing", "Delinquent", "Noncompliant", "Exists", "Registered Agent Resigned"]);

export function parseRef(ref: string) {
  const m = /^([A-Za-z0-9-]+):(.+)$/.exec(ref.trim());
  if (!m) throw new RefError("Use a reference like RA000599:19871107741, ein:84-6038762 or lei:5493….");
  const scheme = m[1].toUpperCase(), value = m[2].trim();
  if (scheme === authorities.CO) {
    if (!/^\d{1,20}$/.test(value)) throw new RefError("A Colorado entity ID is numeric.");
    return { kind: "sos" as const, state: "CO", value };
  }
  if (scheme === "EIN") {
    const ein = value.replace(/-/g, "");
    if (!/^\d{9}$/.test(ein)) throw new RefError("An EIN has nine digits.");
    return { kind: "ein" as const, value: ein };
  }
  if (scheme === "LEI") {
    if (!/^[A-Z0-9]{20}$/.test(value.toUpperCase())) throw new RefError("An LEI has 20 letters and digits.");
    return { kind: "lei" as const, value: value.toUpperCase() };
  }
  if (scheme === authorities.CO_CHARITIES || scheme === "CHARITY-CO") {
    if (!/^\d{1,20}$/.test(value)) throw new RefError("A Colorado charity ID is numeric.");
    return { kind: "charity" as const, value };
  }
  if (scheme === "UEI") {
    if (!/^[A-Z0-9]{12}$/.test(value.toUpperCase())) throw new RefError("A UEI has 12 letters and digits.");
    return { kind: "uei" as const, value: value.toUpperCase() };
  }
  throw new RefError("Unknown reference scheme " + m[1] + ".");
}
export class RefError extends Error {}

/** True once the state's synced copy is complete; until then lookups also query the source live. */
async function synced(ctx: Context, source: Source) {
  return (await readSync(ctx.db, source.state))?.phase === "incremental";
}
const live = (source: Source, rows: Record<string, string | undefined>[]) =>
  rows.flatMap((r) => {
    const e = source.toEntity(r as any);
    return e ? [asStored(e)] : [];
  });

/** One entity by ID: the synced copy, or the source itself while the copy is incomplete. */
async function entityById(ctx: Context, source: Source, id: string) {
  const stored = await getEntity(ctx.db, source.state, id);
  if (stored || (await synced(ctx, source))) return stored;
  try {
    return live(source, await source.live.byId(id))[0] ?? null;
  } catch (e) {
    console.warn("Live entity lookup failed", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Entities by name: the synced copy, merged with a live query while the copy is incomplete. */
export async function entitiesNamed(ctx: Context, source: Source, name: string, limit: number) {
  const [stored, done] = await Promise.all([searchEntities(ctx.db, source.state, name, limit), synced(ctx, source)]);
  if (done) return { rows: stored, live: "not needed" };
  try {
    const rows = new Map(stored.map((r) => [r.entity_id, r]));
    for (const r of live(source, await source.live.named(name, limit)))
      // A row copied during the sync may be newer than the live one only if the source changed in between; keep the newest.
      if (!rows.has(r.entity_id) || rows.get(r.entity_id)!.source_updated < r.source_updated) rows.set(r.entity_id, r);
    return { rows: rankEntities([...rows.values()], name).slice(0, limit), live: "ok" };
  } catch (e) {
    console.warn("Live entity search failed", e instanceof Error ? e.message : e);
    return { rows: stored, live: "unavailable" };
  }
}

const coloradoUrl = (id: string) => "https://www.coloradosos.gov/biz/BusinessEntityDetail.do?masterFileId=" + id;
const einDigits = (v: string | null) => (v ? v.replace(/\D/g, "") : "");

class Builder {
  evidence: Evidence[] = [];
  identifiers: Identifier[] = [];
  registrations: Registration[] = [];
  sources = new Map<string, string>();
  constructor(private at: string) {}
  prove(e: Omit<Evidence, "id" | "prov:generatedAtTime">) {
    const id = "ev" + (this.evidence.length + 1);
    this.evidence.push({ id, ...e, "prov:generatedAtTime": this.at });
    return id;
  }
  identify(i: Identifier) {
    if (!this.identifiers.some((x) => x.scheme === i.scheme && x.value === i.value)) this.identifiers.push(i);
  }
  source(name: string, status: string) {
    if (!this.sources.has(name) || status === "ok") this.sources.set(name, status);
  }
}

function sosAddress(e: Stored) {
  return [e.address1, e.address2, e.city, [e.region, e.postal].filter(Boolean).join(" "), e.country].filter(Boolean).join(", ") || null;
}

/** Anchors a reference to its Colorado registration where one can be found, then gathers everything linked to it. */
export async function resolveOrganization(ctx: Context, ref: string): Promise<Organization> {
  const r = parseRef(ref);
  const b = new Builder((ctx.now?.() ?? new Date()).toISOString());
  const co = ctx.sources.find((s) => s.state === "CO")!;
  let entity: Stored | null = null;
  let lei: LeiRecord | null = null;
  let charity: Charity | null = null;
  let nonprofit: StoredNonprofit | null = null;
  let anchorName: string | null = null;

  if (r.kind === "sos") entity = await entityById(ctx, co, r.value);
  if (r.kind === "lei") {
    const found = await leiFor({ lei: r.value });
    b.source("GLEIF", found ? "ok" : "unavailable");
    lei = found?.[0] ?? null;
    if (lei?.registrationAuthority === authorities.CO && lei.registrationNumber)
      entity = await entityById(ctx, co, lei.registrationNumber);
    anchorName = lei?.legalName ?? null;
  }
  if (r.kind === "ein" || r.kind === "charity") {
    if (r.kind === "ein") nonprofit = await nonprofitByEin(ctx.db, r.value);
    try {
      const charities =
        r.kind === "ein"
          ? await charitiesByEin(ctx.query, r.value)
          : (await ctx.query("37wu-kn3g", { $where: `entityid = '${r.value}'`, $order: "registrationapproveddate DESC", $limit: "1" }))
              .map((row) => ({ charityId: row.entityid!, name: row.name!, ein: row.fein ?? null } as Charity));
      charity = charities[0] ?? null;
      b.source("Colorado charity registrations", "ok");
    } catch {
      b.source("Colorado charity registrations", "unavailable");
    }
    if (charity && r.kind === "charity") charity = (await charitiesByEin(ctx.query, einDigits(charity.ein)).catch(() => []))[0] ?? charity;
    if (!nonprofit && charity?.ein) nonprofit = await nonprofitByEin(ctx.db, einDigits(charity.ein));
    anchorName = charity?.name ?? nonprofit?.name ?? null;
  }
  if (r.kind === "uei") {
    const sam = await samEntities(ctx.samKey, { uei: r.value });
    b.source("SAM.gov", sam.status);
    anchorName = sam.matches[0]?.name ?? null;
  }
  // Without a direct Colorado ID, link by name: an exact match on the name without legal suffixes.
  if (!entity && anchorName) {
    const key = matchKey(anchorName);
    entity = (await entitiesNamed(ctx, co, anchorName.replace(/^the\s+/i, ""), 10)).rows.find((e) => matchKey(e.name) === key) ?? null;
  }
  if (!entity && !lei && !charity && !nonprofit && !anchorName)
    throw new RefError("No organization was found for " + ref + ".");

  const legalName = entity?.name ?? lei?.legalName ?? charity?.name ?? nonprofit?.name ?? anchorName!;
  const key = matchKey(legalName);
  b.source("Colorado Secretary of State", entity ? "ok" : "no match");

  if (entity) {
    const ev = b.prove({
      claim: "registered business entity",
      value: `${entity.name} · ${entity.entity_id} · ${entity.status ?? "status unknown"}`,
      source: "Colorado Secretary of State, Business Entities (data.colorado.gov 4ykn-tg5h)",
      method: "registry copy",
      confidence: "authoritative",
      "prov:wasDerivedFrom": coloradoUrl(entity.entity_id),
      sourceUpdated: entity.source_updated,
    });
    b.identify({ scheme: "sos", value: entity.entity_id, authority: authorities.CO, authorityName: "Colorado Secretary of State", evidence: ev });
    b.registrations.push({
      kind: "business", authority: authorities.CO, authorityName: "Colorado Secretary of State", localId: entity.entity_id,
      legalName: entity.name, status: entity.status, entityType: co.form(entity.type), formed: entity.formed,
      address: sosAddress(entity), url: coloradoUrl(entity.entity_id), evidence: ev,
    });
  }

  // LEI: exact link from the Colorado registration (GLEIF records the authority and local ID).
  if (!lei && entity) {
    const found = await leiFor({ authority: authorities.CO, number: entity.entity_id });
    b.source("GLEIF", found ? "ok" : "unavailable");
    lei = found?.[0] ?? null;
  }
  if (lei) {
    const exact = r.kind === "lei" || (entity && lei.registrationNumber === entity.entity_id);
    const ev = b.prove({
      claim: "legal entity identifier",
      value: `${lei.lei} · ${lei.registrationStatus ?? ""}`,
      source: "GLEIF LEI records",
      method: exact ? "identifier match" : "name match",
      confidence: exact ? "authoritative" : "probable",
      "prov:wasDerivedFrom": lei.url,
    });
    b.identify({ scheme: "lei", value: lei.lei, authority: "GLEIF", authorityName: "Global Legal Entity Identifier Foundation", evidence: ev });
    b.registrations.push({
      kind: "legal-entity-identifier", authority: "GLEIF", authorityName: "GLEIF", localId: lei.lei, legalName: lei.legalName,
      status: lei.registrationStatus, address: lei.address, url: lei.url, evidence: ev,
    });
    if (lei.registrationAuthority && lei.registrationNumber && lei.registrationAuthority !== authorities.CO) {
      const authority = await getAuthority(ctx.db, lei.registrationAuthority);
      const ev2 = b.prove({
        claim: "home registration (from LEI record)",
        value: `${lei.registrationAuthority}:${lei.registrationNumber}`,
        source: "GLEIF LEI records",
        method: "identifier match",
        confidence: "authoritative",
        "prov:wasDerivedFrom": lei.url,
      });
      b.identify({
        scheme: "registration", value: lei.registrationNumber, authority: lei.registrationAuthority,
        authorityName: authority?.name ?? lei.registrationAuthority, evidence: ev2,
      });
    }
  }

  // EIN: Colorado charity registrations state it; the IRS lists exempt organizations by name and EIN.
  if (!charity && key.length >= 3) {
    try {
      charity = (await charitiesNamed(ctx.query, key, 10)).find((c) => matchKey(c.name) === key) ?? null;
      b.source("Colorado charity registrations", "ok");
    } catch {
      b.source("Colorado charity registrations", "unavailable");
    }
  }
  if (charity) {
    const linkedBy = r.kind === "charity" || r.kind === "ein" ? "identifier match" : "name match";
    const ev = b.prove({
      claim: "charitable solicitation registration",
      value: `${charity.name} · ${charity.charityId}${charity.ein ? " · EIN " + charity.ein : ""}`,
      source: "Colorado Secretary of State, Charities (data.colorado.gov 37wu-kn3g)",
      method: linkedBy,
      confidence: linkedBy === "identifier match" || !entity ? "authoritative" : "probable",
      "prov:wasDerivedFrom": charity.url,
    });
    b.identify({ scheme: "charity", value: charity.charityId, authority: authorities.CO_CHARITIES, authorityName: "Colorado Secretary of State (charities)", evidence: ev });
    b.registrations.push({
      kind: "charity", authority: authorities.CO_CHARITIES, authorityName: "Colorado Secretary of State (charities)",
      localId: charity.charityId, legalName: charity.name, status: charity.status, entityType: charity.formation,
      address: charity.address, url: charity.url, evidence: ev,
    });
    if (charity.ein && /^\d{9}$/.test(einDigits(charity.ein)))
      b.identify({ scheme: "ein", value: formatEin(einDigits(charity.ein)), authority: "IRS", authorityName: "Internal Revenue Service", evidence: ev });
  }
  b.source("IRS exempt organizations", "ok");
  if (!nonprofit) {
    const ein = b.identifiers.find((i) => i.scheme === "ein");
    nonprofit = ein
      ? await nonprofitByEin(ctx.db, einDigits(ein.value))
      : (await nonprofitsNamed(ctx.db, "CO", [legalName])).find((n) => n.match_key === key) ?? null;
  }
  if (nonprofit) {
    const byId = r.kind === "ein" || b.identifiers.some((i) => i.scheme === "ein" && einDigits(i.value) === nonprofit!.ein);
    const ev = b.prove({
      claim: "tax-exempt organization",
      value: `${nonprofit.name} · EIN ${formatEin(nonprofit.ein)} · 501(c)(${Number(nonprofit.subsection ?? 0) || "?"})`,
      source: "IRS Exempt Organizations Business Master File",
      method: byId ? "identifier match" : "name match",
      confidence: byId || !entity ? "authoritative" : "probable",
      "prov:wasDerivedFrom": "https://www.irs.gov/pub/irs-soi/eo_" + nonprofit.state.toLowerCase() + ".csv",
      sourceUpdated: nonprofit.file_modified,
    });
    b.identify({ scheme: "ein", value: formatEin(nonprofit.ein), authority: "IRS", authorityName: "Internal Revenue Service", evidence: ev });
    b.registrations.push({
      kind: "tax-exempt", authority: authorities.IRS, authorityName: "Internal Revenue Service", localId: formatEin(nonprofit.ein),
      legalName: nonprofit.name, status: "Exempt · 501(c)(" + (Number(nonprofit.subsection ?? 0) || "?") + ")",
      address: [nonprofit.street, nonprofit.city, [nonprofit.state, nonprofit.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      url: "https://apps.irs.gov/app/eos/", evidence: ev,
    });
  }

  // Federal identifiers, each only when configured.
  const [sam, sec] = await Promise.all([
    r.kind === "uei" ? samEntities(ctx.samKey, { uei: r.value }) : samEntities(ctx.samKey, { name: legalName, state: "CO" }),
    secCompanies(ctx.secUserAgent, { name: legalName }),
  ]);
  for (const f of [sam, sec]) {
    b.source(f.source, f.status);
    const m = f.matches.find((x) => matchKey(x.name) === key) ?? (r.kind === "uei" ? f.matches[0] : undefined);
    if (!m) continue;
    const ev = b.prove({
      claim: m.scheme === "uei" ? "federal unique entity identifier" : "SEC central index key",
      value: `${m.name} · ${m.value}${m.status ? " · " + m.status : ""}`,
      source: f.source,
      method: r.kind === "uei" && m.scheme === "uei" ? "identifier match" : "name match",
      confidence: r.kind === "uei" && m.scheme === "uei" ? "authoritative" : "probable",
      "prov:wasDerivedFrom": m.url,
    });
    b.identify({ scheme: m.scheme, value: m.value, authority: f.source, authorityName: f.source, evidence: ev });
  }

  const status = entity?.status ?? (lei?.entityStatus === "ACTIVE" ? "Active (LEI)" : null) ?? charity?.status ?? null;
  return {
    ref: entity ? `${authorities.CO}:${entity.entity_id}` : lei ? `lei:${lei.lei}` : nonprofit ? `ein:${formatEin(nonprofit.ein)}` : ref,
    legalName,
    entityType: entity ? co.form(entity.type) : charity?.formation ?? null,
    jurisdictionOfFormation: entity?.jurisdiction ?? lei?.jurisdiction ?? null,
    formed: entity?.formed ?? null,
    legalStatus: {
      status,
      goodStanding: entity?.status === "Good Standing",
      legallyExists: entity ? existing.has(entity.status ?? "") : lei?.entityStatus === "ACTIVE",
      authority: entity ? "Colorado Secretary of State" : lei ? "GLEIF" : null,
    },
    principalAddress: entity ? sosAddress(entity) : lei?.address ?? charity?.address ?? null,
    registeredAgent: entity?.agent ?? null,
    website: charity?.website ? (/^https?:\/\//i.test(charity.website) ? charity.website : "https://" + charity.website.toLowerCase()) : null,
    identifiers: b.identifiers,
    registrations: b.registrations,
    evidence: b.evidence,
    sources: [...b.sources].map(([source, status]) => ({ source, status })),
  };
}

export type Candidate = {
  ref: string;
  name: string;
  status: string | null;
  entityType: string | null;
  formed: string | null;
  address: string | null;
  ein: string | null;
  einSource: string | null;
  source: string;
};

/** Candidates for a name across every source, each with a reference that organization.resolve accepts. */
export async function searchOrganizations(ctx: Context, name: string, jurisdiction: string, limit = 10) {
  const state = jurisdiction.replace(/^US-/i, "").toUpperCase();
  const co = ctx.sources.find((s) => s.state === state);
  const sources: { source: string; status: string }[] = [];
  const [found, charities, leis, oc, sam, sec] = await Promise.all([
    co ? entitiesNamed(ctx, co, name, limit) : Promise.resolve({ rows: [] as Stored[], live: "not applicable" }),
    state === "CO"
      ? charitiesNamed(ctx.query, name, 8).catch((e) => (console.warn("Charity search failed", e instanceof Error ? e.message : e), null))
      : Promise.resolve([]),
    gleif(name),
    openCorporates(name, state, ctx.openCorporatesToken),
    samEntities(ctx.samKey, { name, state }),
    secCompanies(ctx.secUserAgent, { name }),
  ]);
  const rows = found.rows;
  sources.push({
    source: co ? co.name + " Secretary of State" : "Secretary of State",
    status: !co ? "not synced for " + state : found.live === "unavailable" ? "synced copy only (live search unavailable)" : "ok",
  });
  sources.push({ source: "Colorado charity registrations", status: state !== "CO" ? "not applicable" : charities ? "ok" : "unavailable" });
  const nonprofits = await nonprofitsNamed(ctx.db, state, [name, ...rows.map((r) => r.name), ...(charities ?? []).map((c) => c.name)]);
  sources.push({ source: "IRS exempt organizations", status: "ok" });
  for (const s of [leis, oc, sam, sec]) sources.push({ source: s.source, status: s.status });

  const out: Candidate[] = [];
  const usedCharities = new Set<string>(), usedEins = new Set<string>();
  for (const e of rows) {
    const k = matchKey(e.name);
    const c = (charities ?? []).find((x) => matchKey(x.name) === k && x.ein);
    const n = nonprofits.find((x) => x.match_key === k);
    if (c) usedCharities.add(c.charityId);
    const ein = c?.ein ? einDigits(c.ein) : n?.ein ?? null;
    if (ein) usedEins.add(ein);
    out.push({
      ref: `${authorities.CO}:${e.entity_id}`, name: e.name, status: e.status, entityType: co!.form(e.type), formed: e.formed,
      address: sosAddress(e), ein: ein ? formatEin(ein) : null,
      einSource: c?.ein ? "Colorado charity registration (name match)" : n ? "IRS exempt organizations (name match)" : null,
      source: "Colorado Secretary of State",
    });
  }
  for (const c of charities ?? [])
    if (!usedCharities.has(c.charityId) && !(c.ein && usedEins.has(einDigits(c.ein)))) {
      if (c.ein) usedEins.add(einDigits(c.ein));
      out.push({
        ref: c.ein && einDigits(c.ein).length === 9 ? `ein:${formatEin(einDigits(c.ein))}` : `${authorities.CO_CHARITIES}:${c.charityId}`,
        name: c.name, status: c.status, entityType: c.formation, formed: null, address: c.address,
        ein: c.ein, einSource: c.ein ? "Colorado charity registration" : null, source: "Colorado charity registrations",
      });
    }
  for (const n of nonprofits)
    if (!usedEins.has(n.ein) && n.match_key === matchKey(name)) {
      usedEins.add(n.ein);
      out.push({
        ref: `ein:${formatEin(n.ein)}`, name: n.name, status: "Tax-exempt", entityType: "501(c)(" + (Number(n.subsection ?? 0) || "?") + ")",
        formed: null, address: [n.street, n.city, n.state].filter(Boolean).join(", "), ein: formatEin(n.ein),
        einSource: "IRS exempt organizations", source: "IRS exempt organizations",
      });
    }
  for (const l of leis.matches)
    if (!(l.registrationNumber && rows.some((e) => e.entity_id === l.registrationNumber)))
      out.push({
        ref: `lei:${l.lei}`, name: l.name, status: l.status, entityType: null, formed: null, address: l.address ?? null,
        ein: null, einSource: null, source: "GLEIF (" + (l.jurisdiction ?? "unknown jurisdiction") + ")",
      });
  return {
    query: name,
    jurisdiction: "US-" + state,
    candidates: out.slice(0, limit + 10),
    otherRegistries: [...oc.matches, ...sam.matches, ...sec.matches],
    sources,
  };
}

/** Filing history and trade names: Colorado registrations only. */
export async function filingHistory(ctx: Context, ref: string) {
  const org = await resolveOrganization(ctx, ref);
  const sos = org.identifiers.find((i) => i.authority === authorities.CO);
  if (!sos) return { ref: org.ref, legalName: org.legalName, filings: [], tradeNames: [], note: "No Colorado business registration to read filings from." };
  const extras = await entityExtras(ctx.query, sos.value);
  return {
    ref: org.ref,
    legalName: org.legalName,
    filings: extras.recentFilings,
    tradeNames: extras.tradeNames,
    source: "Colorado Secretary of State, Business Entity Transaction History (casm-dbbj) and Trade Names (u7sb-g482)",
  };
}

export async function officers(ctx: Context, ref: string) {
  const org = await resolveOrganization(ctx, ref);
  const people: { name: string; role: string; source: string }[] = [];
  if (org.registeredAgent) people.push({ name: org.registeredAgent, role: "Registered agent", source: "Colorado Secretary of State" });
  const charity = org.registrations.find((r) => r.kind === "charity");
  let purpose: string | null = null;
  if (charity) {
    const details = await charityDetails(ctx.query, charity.localId);
    for (const o of details.officers) people.push({ name: o.name, role: o.title ?? "Officer", source: "Colorado charity registration" });
    purpose = details.purpose;
  }
  return { ref: org.ref, legalName: org.legalName, people, charitablePurpose: purpose };
}

/** Registry evidence that a person is associated with the organization. It never establishes signing authority. */
export async function verifyRepresentative(ctx: Context, ref: string, personName: string) {
  const who = nameKey(personName);
  if (who.split(" ").length < 2) throw new RefError("Give the person's full name.");
  const { people, legalName, ref: canonical } = await officers(ctx, ref);
  const parts = who.split(" ");
  const matches = people.filter((p) => {
    const k = nameKey(p.name);
    return k === who || (k.includes(parts[0]) && k.includes(parts.at(-1)!));
  });
  return {
    ref: canonical,
    legalName,
    person: personName,
    relationshipEvidence: matches.map((m) => ({ role: m.role, listedName: m.name, source: m.source })),
    relationship: matches.length ? "listed in public registry records" : "not found in public registry records",
    authority: {
      established: false,
      reason:
        "Registry listings show association, not signing authority. A registered agent receives legal notices; an officer listing does not by itself authorize this person to act for the organization.",
      acceptedEvidence: [
        "A resolution or statement of authority signed by an existing authorized officer",
        "A vLEI Official Organizational Role credential",
        "A filed Statement of Authority with the Secretary of State naming the person",
      ],
    },
  };
}

export async function syncStatus(ctx: Context) {
  const rows = await Promise.all(["CO", "IRS:CO", "GLEIF:RA"].map((s) => readSync(ctx.db, s)));
  const [co, irs, ra] = rows;
  return {
    coloradoSecretaryOfState: {
      phase: co?.phase ?? "not started",
      complete: co?.phase === "incremental",
      changesThrough: co?.phase === "incremental" ? co.high_water : null,
      rowsWritten: co?.rows_written ?? 0,
      lastRun: co?.last_run ?? null,
      lastError: co?.last_error ?? null,
    },
    irsExemptOrganizations: { fileModified: irs?.high_water ?? null, rows: irs?.rows_written ?? 0, lastRun: irs?.last_run ?? null, lastError: irs?.last_error ?? null },
    gleifRegistrationAuthorities: { rows: ra?.rows_written ?? 0, lastRun: ra?.last_run ?? null },
    live: ["Colorado charity, trade name and filing datasets", "GLEIF LEI records", ctx.openCorporatesToken ? "OpenCorporates" : "OpenCorporates (no API token)", ctx.samKey ? "SAM.gov" : "SAM.gov (no API key)", ctx.secUserAgent ? "SEC EDGAR" : "SEC EDGAR (no User-Agent)"],
  };
}
