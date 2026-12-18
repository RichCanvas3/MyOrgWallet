// A by-hand state's registration, as other public records hold it. A state's charity registry may print the number. GLEIF records the state's own registration number for every
// organization with an LEI. OpenCorporates copies most state registers and needs an API token. Neither is the state, so
// each row says where it came from and carries no standing that the state did not give.
import { openCorporates } from "../live";
import { charitiesOf } from "./charities";
import { get, inOrder, type ReadContext } from "./read";
import type { Found, RegisterInfo, RegisterRow, Wanted } from "./registers";

const LEI = "https://api.gleif.org/api/v1/lei-records";
async function gleif(ctx: ReadContext, info: RegisterInfo, w: Wanted): Promise<RegisterRow[]> {
  const params = new URLSearchParams({ "filter[entity.registeredAt]": info.authority, "page[size]": "50" });
  if (w.number) params.set("filter[entity.registeredAs]", w.number);
  else params.set("filter[entity.legalName]", w.name!.replace(/^the\s+/i, "").replace(/[\s,]+(?:inc|incorporated|corp|corporation|llc|l\.l\.c|ltd)\.?$/i, ""));
  const body = (await (await get(ctx, LEI + "?" + params, 2_000_000, { headers: { accept: "application/vnd.api+json" } })).json()) as { data?: { attributes?: any }[] };
  return (body.data ?? []).flatMap(({ attributes: a }) => {
    const e = a?.entity;
    if (!e?.registeredAs || e.registeredAt?.id !== info.authority || !e.legalName?.name) return [];
    const office = e.headquartersAddress ?? {};
    return [{ authority: info.authority, number: String(e.registeredAs).trim(), name: inOrder(e.legalName.name), type: "", status: "", city: office.city ?? "", state: /^US-[A-Z]{2}$/.test(office.region ?? "") ? office.region.slice(3) : "",
      formed: String(e.creationDate ?? "").slice(0, 10), agent: "", people: [], url: "https://search.gleif.org/#/record/" + encodeURIComponent(a.lei), via: "GLEIF" }];
  });
}
async function corporates(ctx: ReadContext, info: RegisterInfo, w: Wanted): Promise<RegisterRow[]> {
  if (!ctx.openCorporatesToken || !w.name) return [];
  const found = await openCorporates(w.name, info.state, ctx.openCorporatesToken, ctx.fetch ?? fetch);
  return found.matches.filter((m) => m.registrationNumber && (!w.number || m.registrationNumber === w.number)).map((m) => ({ authority: info.authority, number: m.registrationNumber!, name: inOrder(m.name), type: "", status: m.status ?? "",
    city: "", state: "", formed: m.incorporationDate ?? "", agent: "", people: [], url: m.url, via: "OpenCorporates" }));
}
/** The state's charity registry, where it prints the business register's number. */
async function registered(ctx: ReadContext, info: RegisterInfo, w: Wanted): Promise<RegisterRow[]> {
  if (!ctx.db) return [];
  return (await charitiesOf(ctx.db, info.state, w)).filter((c) => c.registerNumber).map((c) => ({ authority: info.authority, number: c.registerNumber, name: c.name, type: "", status: "", city: c.city, state: c.state, formed: "", agent: "", people: [],
    url: info.page, via: c.registry, ...(c.ein && { ein: c.ein }) }));
}
export async function elsewhere(ctx: ReadContext, info: RegisterInfo, w: Wanted): Promise<Found> {
  const [lei, oc, held] = await Promise.all([gleif(ctx, info, w).catch(() => []), corporates(ctx, info, w).catch(() => []), registered(ctx, info, w).catch(() => [])]);
  // OpenCorporates copies the register itself, so its row stands first; the charity registry adds the EIN.
  const rows: RegisterRow[] = [];
  for (const r of [...oc, ...held, ...lei]) {
    const same = rows.find((x) => x.number === r.number);
    if (!same) rows.push(r);
    else { same.ein ??= r.ein; same.formed ||= r.formed; same.city ||= r.city; same.state ||= r.state; }
  }
  return { label: info.name + " registration, from " + ([...new Set(rows.map((r) => r.via))].join(" and ") || "GLEIF"), url: rows[0]?.url ?? info.page, rows };
}
