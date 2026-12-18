// States that publish their register on an open-data portal (Socrata): Colorado, Connecticut, New York, Oregon, Pennsylvania, Texas.
import { coloradoForms } from "../colorado";
import { bare, day, Failed, get, join, type ReadContext } from "./read";
import type { Found, RegisterRow, Wanted } from "./registers";

type Row = Record<string, string>;
type Dataset = { label: string; url: string; name: string; number: string; select: string; read(row: Row): Omit<RegisterRow, "authority" | "url"> };
const datasets: Record<string, Dataset> = {
  CO: { label: "Colorado business register", url: "https://data.colorado.gov/resource/4ykn-tg5h.json", name: "entityname", number: "entityid",
    select: "entityid,entityname,entitytype,entitystatus,entityformdate,principalcity,principalstate,agentfirstname,agentmiddlename,agentlastname,agentorganizationname",
    read: (r) => ({ number: r.entityid ?? "", name: r.entityname ?? "", type: (r.entitytype && coloradoForms[r.entitytype]) ?? r.entitytype ?? "", status: r.entitystatus ?? "", city: r.principalcity ?? "", state: r.principalstate ?? "", formed: day(r.entityformdate),
      agent: r.agentorganizationname || join(r.agentfirstname, r.agentmiddlename, r.agentlastname), people: [] }) },
  CT: { label: "Connecticut business register", url: "https://data.ct.gov/resource/n7gp-d28j.json", name: "name", number: "accountnumber",
    select: "id,accountnumber,name,business_type,status,billingcity,billingstate,date_registration",
    read: (r) => ({ number: r.accountnumber ?? "", name: r.name ?? "", type: r.business_type ?? "", status: r.status ?? "", city: r.billingcity ?? "", state: r.billingstate ?? "", formed: day(r.date_registration), agent: "", people: [] }) },
  NY: { label: "New York active corporations", url: "https://data.ny.gov/resource/n9v6-gdp6.json", name: "current_entity_name", number: "dos_id",
    select: "dos_id,current_entity_name,entity_type,initial_dos_filing_date,dos_process_city,dos_process_state,location_city,location_state,chairman_name,registered_agent_name",
    read: (r) => ({ number: r.dos_id ?? "", name: r.current_entity_name ?? "", type: r.entity_type ?? "", status: "Active", city: r.location_city ?? r.dos_process_city ?? "", state: r.location_state ?? r.dos_process_state ?? "",
      formed: day(r.initial_dos_filing_date), agent: r.registered_agent_name ?? "", people: r.chairman_name ? [{ name: r.chairman_name, role: "Chief executive officer" }] : [] }) },
  OR: { label: "Oregon active businesses", url: "https://data.oregon.gov/resource/tckn-sxa6.json", name: "business_name", number: "registry_number",
    select: "registry_number,business_name,entity_type,registry_date,associated_name_type,first_name,middle_name,last_name,city,state",
    read: (r) => {
      const who = join(r.first_name, r.middle_name, r.last_name), kind = (r.associated_name_type ?? "").toUpperCase(), office = kind === "PRINCIPAL PLACE OF BUSINESS";
      return { number: r.registry_number ?? "", name: r.business_name ?? "", type: r.entity_type ?? "", status: "Active", city: office ? r.city ?? "" : "", state: office ? r.state ?? "" : "", formed: day(r.registry_date),
        agent: kind === "REGISTERED AGENT" ? who : "", people: who && /^(?:PRESIDENT|SECRETARY|MANAGER|MEMBER)$/.test(kind) ? [{ name: who, role: kind }] : [] };
    } },
  PA: { label: "Pennsylvania registered businesses", url: "https://data.pa.gov/resource/xvd7-5r2c.json", name: "business_name", number: "filing_number",
    select: "filing_number,business_name,typeofbusinessregistration,creationdate,city,state,party_type,first_name,middle_name,last_name",
    read: (r) => ({ number: r.filing_number ?? "", name: r.business_name ?? "", type: r.typeofbusinessregistration ?? "", status: "", city: r.city ?? "", state: r.state ?? "", formed: day(r.creationdate), agent: "",
      people: join(r.first_name, r.last_name) && r.party_type ? [{ name: join(r.first_name, r.middle_name, r.last_name), role: r.party_type }] : [] }) },
  TX: { label: "Texas active franchise taxpayers", url: "https://data.texas.gov/resource/9cir-efmm.json", name: "taxpayer_name", number: "secretary_of_state_sos_or_coa_file_number",
    select: "secretary_of_state_sos_or_coa_file_number,taxpayer_name,taxpayer_organizational_type,taxpayer_city,taxpayer_state,sos_charter_date,sos_status_code",
    read: (r) => ({ number: r.secretary_of_state_sos_or_coa_file_number ?? "", name: r.taxpayer_name ?? "", type: "", status: r.sos_status_code === "A" ? "Active" : "", city: r.taxpayer_city ?? "", state: r.taxpayer_state ?? "", formed: day(r.sos_charter_date), agent: "", people: [] }) },
};
const CT_PRINCIPALS = "https://data.ct.gov/resource/ka36-64k6.json";

export async function readSocrata(ctx: ReadContext, state: string, authority: string, wanted: Wanted): Promise<Found> {
  const token: Record<string, string> = state === "CO" && ctx.socrataToken ? { "x-app-token": ctx.socrataToken } : {};
  const set = datasets[state]!, quote = (v: string) => v.replace(/'/g, "''");
  const pattern = bare(wanted.name ?? "").toUpperCase().split(" ").join("%") + "%";
  const where = wanted.number ? set.number + "='" + quote(wanted.number) + "'" : "(upper(" + set.name + ") LIKE '" + pattern + "' OR upper(" + set.name + ") LIKE 'THE " + pattern + "')";
  const read = async (base: string, select: string, filter: string) => {
    const url = base + "?" + new URLSearchParams({ $select: select, $where: filter, $limit: "200" }).toString().replace(/%2C/g, ",");
    const rows: unknown = await (await get(ctx, url, 1_000_000, { headers: { accept: "application/json", ...token } })).json();
    if (!Array.isArray(rows)) throw new Failed("parse_failed");
    return { url, rows: rows.filter((r): r is Row => !!r && typeof r === "object") };
  };
  const { url, rows } = await read(set.url, set.select, where);
  // One business can take several rows, one for each person or address on its filing.
  const found = new Map<string, RegisterRow & { id?: string }>();
  for (const raw of rows) {
    const row = set.read(raw);
    if (!/^[A-Za-z0-9-]{1,20}$/.test(row.number)) continue;
    const held = found.get(row.number);
    if (!held) { found.set(row.number, { ...row, authority, url: set.url + "?" + set.number + "=" + row.number, ...(raw.id && { id: raw.id }) }); continue; }
    held.city ||= row.city; held.state ||= row.state; held.agent ||= row.agent;
    for (const p of row.people) if (!held.people.some((q) => q.name === p.name && q.role === p.role) && held.people.length < 12) held.people.push(p);
  }
  const all = [...found.values()];
  const named = wanted.name ? all.filter((r) => bare(r.name) === bare(wanted.name!)) : all;
  if (state === "CT" && named.length === 1 && /^[A-Za-z0-9]{15,18}$/.test(named[0]!.id ?? ""))
    named[0]!.people = await read(CT_PRINCIPALS, "firstname,lastname,designation", "business_id='" + named[0]!.id + "'").then(
      (r) => r.rows.map((p) => ({ name: join(p.firstname, p.lastname), role: p.designation ?? "" })).filter((p) => p.name && p.role).slice(0, 12), () => []);
  return { label: set.label, url, rows: all.map(({ id: _id, ...row }) => row) };
}
