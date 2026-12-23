// WHO AN ORGANIZATION IS, IN ANY STATE. The Colorado adapter (research-sources.ts) joins that state's own datasets. This
// one starts from the national list of tax-exempt organizations, the newest Form 990 and, where a state publishes its
// business register, that register. Every read is one SOS Lookup MCP tool call by public name, state or EIN.
//
// A match is used only when the name and the place agree, or the vetter gave the EIN. Anything less comes back as named
// choices ("Possible identity") for the vetter to press, never as facts about this organization.
import { commonName, type Registries, type Seed, type Source } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { REGISTER_NUMBER, REGISTERS } from '../../../sos-lookup-mcp/src/profile/registers.js';
import type { Env } from './env.js';
import { readPublicSource, type PublicSource } from './tools.js';

type Row = Record<string, string>;
export interface FiledReturn { name: string; city: string; state: string; phone: string; website: string; mission: string; principalOfficer: string; form: string; period: string;
  formed: string; people: { name: string; role: string; former: boolean }[]; programs: string[] }
export interface Registered { authority: string; number: string; name: string; type: string; status: string; city: string; state: string; formed: string; agent: string; people: { name: string; role: string }[]; url: string; ein?: string }
/** What the lookup answers beside a register's rows: how that register is read, and the state charity registry's entries. */
export interface Beside { register?: { name: string; access: string; why?: string; searchPage: string };
  charities?: { registry: string; number: string; name: string; ein: string; registerNumber: string; status: string; maySolicit: boolean | null; city: string; asOf: string; url: string }[];
  /** This name, formed in the state asked about, as other states' registers have it. The number and status are the other state's. */
  registeredElsewhere?: Registered[] }
interface Explorer { organization?: Record<string, unknown>; filings_with_data?: Record<string, unknown>[] }

const unsafe = /[<>@\p{Cc}\p{Cf}]|https?:|\b(?:ignore (?:all |your |previous )*(?:instructions?|rules)|system prompt|disregard instructions)\b/iu;
export const text = (v: unknown, max = 200) => { const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; return s.length <= max && !unsafe.test(s) ? s : ''; };
export const nameKey = (v: string) => commonName(v).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
export const within = (a: string, b: string) => a.length >= 6 && (' ' + b + ' ').includes(' ' + a + ' ');
const small = /^(?:and|of|the|for|in|on|to|at|by|with|a|an)$/i, kept = /^(?:ceo|cfo|coo|cto|llc|usa|us|ii|iii)\.?$/i;
/** Registers print capitals. "PRESIDENT & CEO" → "President & CEO". Mixed case is left as filed. */
export const titled = (v: string) => v !== v.toUpperCase() ? v : v.toLowerCase().replace(/[\p{L}\p{N}'’.]+/gu, (w, at: number) => kept.test(w) ? w.toUpperCase() : at && small.test(w) ? w : w[0]!.toUpperCase() + w.slice(1))
  .replace(/\b(O['’]|Mc)(\p{L})/gu, (_, p: string, l: string) => p + l.toUpperCase());
/** A statement filed in capitals, as sentences. Only names already known keep their capitals. */
export function sentences(v: string, names: string[]) {
  if (v !== v.toUpperCase()) return v;
  let out = v.toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, (_, p: string, l: string) => p + l.toUpperCase());
  out = out.replace(/\bu\.s\.(?=\W)/gi, 'U.S.');
  for (const n of names.map(titled).filter(n => n.length > 2)) out = out.replace(new RegExp('\\b' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), n);
  return out;
}
export const dashed = (v: string) => v.slice(0, 2) + '-' + v.slice(2);
const dollars = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : undefined;
const month = (v: unknown) => /^(\d{4})(0[1-9]|1[0-2])$/.exec(String(v))?.slice(1).join('-');
export const phone = (v: string) => /^1?([2-9]\d\d)([2-9]\d\d)(\d{4})$/.exec(v.replace(/\D/g, ''))?.slice(1).join('-') ?? '';
const siteHost = (v?: string | null) => { try { return new URL(/^https?:/i.test(v ?? '') ? v! : 'https://' + v).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };

const observe = (id: string, read: Pick<PublicSource, 'label' | 'url' | 'observedAt'>, more: Partial<Source> = {}): Source =>
  ({ id, label: read.label, url: read.url, observedAt: read.observedAt || new Date().toISOString(), outcome: 'ok', method: 'Public registry lookup', ...more });

/** What the organization itself filed with the IRS: who runs it, what it does, its website and office line. Added beside any register. */
export async function addFiledReturn(env: Env, out: Registries, seed: Seed, f: typeof fetch) {
  const ein = out.identifiers.ein;
  if (!out.resolved || !ein) return;
  const read = await readPublicSource(env, { source: 'irs-form-990', ein }, { f, timeout: 15_000 });
  const filed = read.record as FiledReturn | null;
  if (read.outcome !== 'ok' || !filed || !Array.isArray(filed.people)) return;
  const names = [nameKey(seed.name), nameKey(out.findings.find(x => x.label === 'Legal name')?.value ?? '')], own = nameKey(filed.name);
  if (!names.some(n => n && (n === own || within(n, own) || within(own, n)))) return;
  const year = filed.period.slice(0, 4), refs = ['form-990'];
  out.sources.push(observe('form-990', read, { date: filed.period || undefined, method: 'Filed with the IRS', detail: 'The organization filed this return itself. Roles are as of that year.' }));
  const add = (label: string, value: string, status?: string) => { if (value) out.findings.push({ label, value, refs, ...(status && { status }) }); };
  const held = (label: string) => out.findings.some(x => x.label === label);
  const mission = sentences(text(filed.mission, 1200), [filed.name, filed.city, seed.name]);
  if (!held('Filed purpose') && mission.length >= 20 && !/\d{3}[-. ]\d{3}[-. ]\d{4}/.test(mission)) add('Filed purpose', mission);
  if (!held('Website') && /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,20}\/?$/i.test(filed.website)) add('Website', siteHost(filed.website), 'as filed');
  for (const p of filed.programs.slice(0, 3)) add('Program on the federal return', sentences(text(p, 500), [filed.name, filed.city]));
  for (const p of filed.people.slice(0, 20)) {
    const name = titled(text(p.name, 80)), role = titled(text(p.role, 100));
    if (!name.includes(' ') || /\d/.test(name) || !role) continue;
    if (p.former) { add('Past role', name + ' · ' + role + ' · ' + year); continue; }
    const last = (s: string) => nameKey(s).split(' '), same = (s: string) => last(s)[0] === last(name)[0] && last(s).at(-1) === last(name).at(-1);
    // A state filing already naming this person in a role stands.
    if (out.people.some(x => same(x.name) && !/registered agent|custodian/i.test(x.role))) continue;
    out.people.push({ name, role, organization: seed.name, refs, date: filed.period, currentness: 'Reported on the ' + year + ' federal return.' });
  }
  const line = phone(filed.phone);
  if (line && !out.channels.some(c => c.phone && phone(c.phone) === line)) out.channels.push({ organization: seed.name, phone: line, refs });
}

export async function nationwideResearch(env: Env, seed: Seed, f: typeof fetch = fetch, suggest = false): Promise<Registries> {
  const out: Registries = { resolved: false, identifiers: {}, findings: [], people: [], channels: [], related: [], questions: [], sources: [] };
  const wanted = nameKey(seed.name);
  let city = text(seed.city, 80).toLowerCase(), state = /^[A-Z]{2}$/.test(seed.state ?? '') ? seed.state! : '';
  if (wanted.length < 3) return out;
  const open = (args: Record<string, unknown>, timeout = 9000) => readPublicSource<Row>(env, args, { f, timeout });
  let ein = /^\d{2}-?\d{7}$/.test(seed.ein ?? '') ? seed.ein!.replace('-', '') : '';
  // A registration on the record names one entry in one state's register.
  const held = seed.registration, formed = held && held.authority !== 'RA000599' ? REGISTERS[held.authority]?.state : undefined;
  const named = formed ? await open({ source: 'state-business-register', state: formed, number: held!.number, ...(wanted.length >= 4 && { name: seed.name.slice(0, 120) }) }) : undefined;
  const chosen = named?.outcome === 'ok' ? (named.rows as unknown as Registered[]).find(r => r.authority === held!.authority && r.number === held!.number) : undefined;
  if (chosen) { state ||= chosen.state || formed!; city ||= chosen.city.toLowerCase(); }
  const given = !!ein || !!held;
  const choices: { text: string; ref: string }[] = [];
  if (!ein) {
    const look = async (where: string) => open({ source: 'nonprofit-search', name: seed.name.slice(0, 120), ...(where && { state: where }) });
    const found = await look(suggest ? '' : state);
    const rows = (found.outcome === 'ok' && Array.isArray(found.rows) ? found.rows : []).filter(r => r && /^\d{9}$/.test(r.EIN ?? '') && text(r.NAME));
    out.sources.push(observe('irs-search', found.url ? found : { label: 'IRS tax-exempt organizations', url: 'https://projects.propublica.org/nonprofits/', observedAt: found.observedAt },
      { method: 'Name and place', outcome: found.outcome === 'ok' ? 'partial' : found.outcome === 'not_found_in_source' ? found.outcome : 'source_unavailable' }));
    const exact = rows.filter(r => nameKey(r.NAME!) === wanted), here = exact.filter(r => city && r.CITY!.toLowerCase() === city && (!state || r.STATE === state));
    // The name and the place agree. A common name with no place is never enough.
    const only = here.length === 1 ? here[0] : !here.length && !city && state && exact.length === 1 ? exact[0] : undefined;
    if (only && !suggest) ein = only.EIN!;
    // Once the record names an organization, other names are no longer put to the vetter.
    else if (!given) for (const r of (here.length ? here : exact.length ? exact : rows.filter(r => within(wanted, nameKey(r.NAME!)) || within(nameKey(r.NAME!), wanted))).slice(0, 4))
      choices.push({ text: titled(r.NAME!) + ' · ' + [titled(r.CITY ?? ''), r.STATE].filter(Boolean).join(', ') + ' · EIN ' + dashed(r.EIN!), ref: 'irs-search' });
  }
  const explorer = ein ? await readPublicSource(env, { source: 'propublica-nonprofit-explorer', ein }, { f, timeout: 9000 }) : undefined;
  const record = explorer?.outcome === 'ok' ? explorer.record as Explorer : undefined, org = record?.organization;
  const listed = org ? text(org.name) : '', key = nameKey(listed), home = org && /^[A-Z]{2}$/.test(String(org.state)) ? String(org.state) : '';
  if (ein && org) {
    if (key !== wanted && !within(key, wanted) && !within(wanted, key)) {
      out.sources.push(observe('irs-record', explorer!, { outcome: 'ambiguous_match', detail: 'This EIN belongs to ' + titled(listed) + '.' }));
      out.questions.push('The EIN on the record belongs to ' + titled(listed) + (home ? ' in ' + home : '') + '. Which is wrong, the EIN or the name?');
      return out;
    }
    out.resolved = true;
    out.identifiers.ein = dashed(ein);
    out.sources.push(observe('irs-record', explorer!, { label: 'IRS tax-exempt record', date: text(org.tax_period, 10) || undefined }));
  }
  // A state's register adds its own number and standing. It also answers for a company the IRS does not list.
  const where = home || state;
  const register = chosen ? named : where && where !== 'CO' && !suggest && wanted.length >= 4 ? await open({ source: 'state-business-register', state: where, name: listed || seed.name }) : undefined;
  const rows = (register?.outcome === 'ok' ? register.rows : undefined) as unknown as Registered[] | undefined;
  const near = (r: Registered) => !!r.city && [city, text(org?.city, 80).toLowerCase()].includes(r.city.toLowerCase());
  const matches = (Array.isArray(rows) ? rows : []).filter(r => r && /^RA\d{6}$/.test(r.authority) && REGISTER_NUMBER.test(r.number) && text(r.name));
  const entry = chosen ?? (matches.filter(near).length === 1 ? matches.find(near) : matches.length === 1 && (out.resolved || !city) ? matches[0] : undefined);
  if (entry && (out.resolved || (state && !choices.length) || chosen)) {
    out.resolved = true;
    out.sources.push(observe('state-register', { label: register!.label, url: entry.url, observedAt: register!.observedAt }));
    out.identifiers.register = entry.authority + ':' + entry.number;
    // Some registers print the EIN. It opens the return this organization filed.
    if (!ein && /^\d{9}$/.test(entry.ein ?? '')) out.identifiers.ein = dashed(entry.ein!);
  } else if (!out.resolved && !given) for (const r of matches.slice(0, 4)) {
    if (!out.sources.some(s => s.id === 'state-register')) out.sources.push(observe('state-register', { label: register!.label, url: register!.url, observedAt: register!.observedAt }, { outcome: 'partial' }));
    choices.push({ text: titled(r.name) + ' · ' + [titled(r.city), where].filter(Boolean).join(', ') + ' · ' + r.authority + ':' + r.number, ref: 'state-register' });
  }
  const beside = (register ?? {}) as Beside, by = beside.register;
  // A register that refuses automated searches is named, with the page where a person can look.
  if (!entry && register?.outcome === 'access_required' && by && /^https:\/\//.test(by.searchPage)) out.sources.push(observe('state-register', { label: by.name + ' business register', url: by.searchPage, observedAt: register.observedAt },
    { outcome: 'access_required', method: 'Search by hand', detail: text(by.why, 240) + ' Search it by name at this link.' }));
  const add = (label: string, value: string, ref: string, status?: string) => { if (value) out.findings.push({ label, value, refs: [ref], ...(status && { status }) }); };
  if (!out.resolved) {
    for (const c of choices) add('Possible identity', c.text, c.ref, 'To check');
    return out;
  }
  const listing = entry && out.identifiers.register ? entry : undefined, base = org ? 'irs-record' : 'state-register';
  if (!given) add('Suggested identity', 'The name and place matched one organization.', base, 'To check');
  add('Legal name', titled(text(listing?.name) || listed), listing ? 'state-register' : base);
  add('City', titled(text(org?.city, 80) || text(listing?.city, 80)), org ? base : 'state-register', org ? 'IRS mailing address' : 'as registered');
  add('State', home || text(listing?.state, 2) || where, base);
  if (listing) {
    add('State registration', out.identifiers.register!, 'state-register');
    add('Register status', text(listing.status, 60), 'state-register');
    add('Founded', text(listing.formed, 10), 'state-register', 'formation date');
    if (listing.agent) out.people.push({ name: titled(text(listing.agent, 80)), role: 'Registered agent', organization: seed.name, refs: ['state-register'] });
    for (const p of listing.people.slice(0, 12)) if (text(p.name, 80) && text(p.role, 60)) out.people.push({ name: titled(text(p.name, 80)), role: titled(text(p.role, 60)), organization: seed.name, refs: ['state-register'],
      currentness: 'As registered with the state.' });
  }
  // The charity registry is matched by EIN or number, or by name and city where it prints neither. Its standing is about asking for donations, not existing.
  const own = out.identifiers.ein?.replace('-', ''), charity = (Array.isArray(beside.charities) ? beside.charities : []).find(c => (own && c.ein === own) || (listing && c.registerNumber === listing.number) ||
    (!c.ein && nameKey(c.name) === (key || wanted) && !!c.city && c.city.toLowerCase() === (text(org?.city, 80) || city).toLowerCase()));
  if (charity && (charity.status || charity.maySolicit !== null) && /^https:\/\//.test(charity.url)) {
    out.sources.push(observe('state-charity', { label: text(charity.registry, 120), url: charity.url, observedAt: register!.observedAt }, { date: text(charity.asOf, 10) || undefined }));
    add('Charity standing', [text(charity.status, 80), charity.number && 'charity number ' + text(charity.number, 30), charity.maySolicit === true && 'may ask for donations', charity.maySolicit === false && 'may not ask for donations'].filter(Boolean).join(' · '), 'state-charity');
  }
  // Another state's entry for an organization formed here. It is matched by EIN, or by name and city, and it never stands in for the home state's number or standing.
  for (const r of (Array.isArray(beside.registeredElsewhere) ? beside.registeredElsewhere : []).slice(0, 10)) {
    const there = REGISTERS[r.authority], town = (text(org?.city, 80) || city).toLowerCase();
    if (!there || !REGISTER_NUMBER.test(r.number) || !/^https:\/\//.test(r.url) || (r.ein && own ? r.ein !== own : nameKey(r.name) !== (key || wanted) || !town || r.city.toLowerCase() !== town)) continue;
    const id = 'registered-' + there.state.toLowerCase();
    if (!out.sources.some(s => s.id === id)) out.sources.push(observe(id, { label: there.name + ' business register', url: r.url, observedAt: register!.observedAt }));
    add('Registered in another state', [there.name + ' ' + r.number, text(r.status, 60)].filter(Boolean).join(' · '), id, 'that state’s record');
  }
  if (!org && out.identifiers.ein) add('Federal EIN', out.identifiers.ein, 'state-register');
  if (org) {
    add('Federal EIN', dashed(ein), base);
    const sub = Number(org.subsection_code), tax = text(org.tax_period, 10);
    add('IRS classification', ['EIN ' + dashed(ein), sub > 0 && '501(c)(' + sub + ')', text(org.ntee_code, 6) && 'NTEE ' + text(org.ntee_code, 6), text(org.ruling_date, 10) && 'exempt since ' + text(org.ruling_date, 10).slice(0, 4)].filter(Boolean).join(' · '), base);
    if (tax) out.sources.find(s => s.id === base)!.period = tax.slice(0, 7);
    const seen = new Set<string>();
    out.financials = (record?.filings_with_data ?? []).flatMap(r => {
      const period = month(r.tax_prd), row = { revenue: dollars(r.totrevenue), expenses: dollars(r.totfuncexpns), assets: dollars(r.totassetsend), liabilities: dollars(r.totliabend), netAssets: dollars(r.totnetassetend) };
      const figures = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined));
      if (!period || seen.has(period) || !Object.keys(figures).length) return [];
      seen.add(period);
      return [{ period, ...figures, refs: [base] }];
    }).slice(0, 10);
  }
  return out;
}
