// WHICH RECORDS BELONG TO ONE ORGANIZATION. A name alone brings back every namesake in the country, and one organization is listed
// again in each state it works in. This asks the IRS list and every register a program can read, ties the entries together by tax ID,
// then by name and place, and puts the organization that agrees with what the vetter typed first.
//
// Only the name, place and tax ID are sent to a register. The website, the domain of an email address, phone numbers and people's
// names are compared here and go nowhere. No model is used: the same records always make the same groups.
import { readStanding, type Standing } from '../../../sos-lookup-mcp/src/profile/organization-alerts.js';
import { commonName } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { registeredName } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { splitPlace, towns } from '../../../sos-lookup-mcp/src/profile/places.js';
import { REGISTERS } from '../../../sos-lookup-mcp/src/profile/registers.js';
import type { OtherId } from '../../../sos-lookup-mcp/src/profile/organization-ids.js';
import { dashed, nameKey, phone, sentences, text, titled, within, type Beside, type FiledReturn, type Registered } from './nationwide-registers.js';
import type { PublicSource } from './tools.js';
import type { LeadRow } from './update-agenda.js';
import { READABLE, type CheckTools } from './update-checks.js';

export interface Clues { name: string; /** Public names the web search gave for it. */ also: string[]; city: string; state: string; ein: string; site: string; /** Domains of the email addresses typed, without public mail services. */ mail: string[]; phones: string[]; people: string[] }
export interface IdRecord extends OtherId { id: string; name: string; city: string; place: string; /** How it stands, for its colour. */ ok: Standing['ok'];
  /** Why it is in this group: it prints the tax ID, or it has the same name and place. */ how: 'number' | 'place' }
export interface RecordGroup { id: string; name: string; place: string; ein?: string; website?: string; records: IdRecord[];
  /** What its tax return says of it, to tell it from the others. */ about?: string; facts?: string[];
  /** What agrees with the form. `fits` when that is more than the name. */ reasons: string[]; fits: boolean;
  /** The same name and place as another group under another tax ID, so it may be an earlier number. */ near?: string;
  /** The record of the main state ID, when there is one. */ main?: string; known?: { id: string; name: string } }
export interface Records { groups: RecordGroup[]; /** States read, and those that did not answer. */ states: number; missed: string[]; more: number }

const PUBLIC_MAIL = /^(?:gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|comcast|verizon|att|sbcglobal|protonmail|proton|gmx|zoho|mail)\.[a-z.]+$/;
const host = (v: unknown) => { try { const s = String(v ?? '').trim(); return s ? new URL(/^https?:/i.test(s) ? s : 'https://' + s).hostname.replace(/^www\./, '').toLowerCase() : ''; } catch { return ''; } };
const under = (a: string, b: string) => !!a && !!b && (a === b || a.endsWith('.' + b) || b.endsWith('.' + a));
const town = (v?: string) => (v ?? '').toLowerCase().replace(/[^a-z]+/g, ' ').trim().replace(/ city$/, '');
const ends = (s: string) => { const w = s.toLowerCase().replace(/[^a-z ]+/g, '').trim().split(/\s+/); return w.length > 1 ? w[0] + ' ' + w.at(-1) : ''; };
const spot = (city?: string, state?: string) => [titled((city ?? '').trim()), state].filter(Boolean).join(', ');
const stateName = (code: string) => Object.values(REGISTERS).find(r => r.state === code)?.name ?? code;

/** "Plover House Dba Plover Centers" is two names of one organization. A register knows it by either, never by both at once. */
export const namesIn = (name: string) => [...new Set(name.split(/[\s,(]+(?:d\.?\s?b\.?\s?a\.?|d\/b\/a|a\/?k\/?a|f\/?k\/?a|doing business as|(?:also|formerly) known as|formerly)[\s:,]+/i).map(n => n.replace(/^[\s,(]+|[\s,]+$/g, '').replace(/^([^(]*)\)$/, '$1')))].filter(n => nameKey(n).length >= 2).slice(0, 3);

export function parseClues(raw: unknown): Clues | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, list = (v: unknown, n = 10) => (Array.isArray(v) ? v.slice(0, n) : []).map(x => text(x, 120)).filter(Boolean);
  const ein = text(r.ein, 12).replace('-', ''), state = text(r.state, 2).toUpperCase(), site = host(typeof r.website === 'string' ? r.website.slice(0, 300) : '');
  const at = splitPlace(text(r.city, 80), /^[A-Z]{2}$/.test(state) ? state : '');
  const c = { name: text(r.name, 120), also: list(r.also, 3), ...at, ein: /^\d{9}$/.test(ein) ? ein : '', site: site.includes('.') ? site : '',
    mail: [...new Set((Array.isArray(r.mail) ? r.mail.slice(0, 10) : []).map(host).filter(h => h.includes('.') && !PUBLIC_MAIL.test(h)))], phones: list(r.phones).map(phone).filter(Boolean), people: list(r.people).map(ends).filter(Boolean) };
  return nameKey(c.name).length >= 2 || c.ein ? c : null;
}

type Charity = NonNullable<Beside['charities']>[number];
interface Raw extends Omit<IdRecord, 'id' | 'how' | 'place'> { ein?: string; home?: string; registerNumber?: string }
interface Tax { ein: string; name: string; city: string; state: string; listed?: boolean | null; filed?: FiledReturn | null }

export async function findRecords(asked: Clues, tools: Pick<CheckTools, 'read' | 'listed'>, known: LeadRow[] = [], now = Date.now()): Promise<Records> {
  const c = { ...asked }, at = new Date(now).toISOString(), taxes = new Map<string, Tax>(), raws: Raw[] = [], missed: string[] = [];
  const tax = (ein: string, name: string, city = '', state = '', listed?: boolean) => {
    const held = taxes.get(ein);
    if (!/^\d{9}$/.test(ein) || !text(name)) return;
    if (!held) taxes.set(ein, { ein, name: text(name), city: text(city, 80), state: /^[A-Z]{2}$/.test(state) ? state : '', ...(listed && { listed }) });
    else { if (listed) held.listed = true; held.city ||= text(city, 80); held.state ||= state; }
  };
  if (c.ein) {
    const org = ((await tools.read({ source: 'propublica-nonprofit-explorer', ein: c.ein }).catch(() => null))?.record as { organization?: Record<string, unknown> } | null)?.organization;
    if (org) { tax(c.ein, String(org.name ?? ''), String(org.city ?? ''), String(org.state ?? '')); c.name ||= text(String(org.name ?? ''), 120); }
  }
  // The names typed are one organization's. The others were found, so they are searched and prove nothing by themselves.
  const typed = [...new Set([...namesIn(c.name), taxes.get(c.ein)?.name ?? ''].map(nameKey))].filter(n => n.length >= 2), names = [...new Set([...typed, ...c.also.map(nameKey)])].filter(n => n.length >= 2);
  const exact = (n: string) => typed.includes(nameKey(registeredName(n))), one = (a: string, b: string) => { const [x, y] = [nameKey(a), nameKey(b)]; return x === y || typed.includes(x) && typed.includes(y); }, close = (n: string) => { const k = nameKey(registeredName(n)); return names.some(x => x === k || within(x, k)); };
  if (!names.length) return { groups: [], states: 0, missed: [], more: 0 };

  const put = (r: Raw) => { if (/^https:\/\//.test(r.url ?? '') && !raws.some(x => x.kind === r.kind && x.state === r.state && x.number === r.number && (r.number || x.ein === r.ein))) raws.push(r); };
  const business = (r: Registered, seen: string) => {
    const there = REGISTERS[r.authority], ein = r.ein?.replace('-', '') ?? '', name = registeredName(text(r.name, 200));
    if (!there || !name || !(close(name) || ein && ein === c.ein) || !/^[\w .-]{2,30}$/.test(r.number)) return;
    put({ kind: 'business', number: r.number, state: there.state, authority: r.authority, registry: there.name + ' business register', name: titled(name), status: text(r.status, 120), ok: readStanding(text(r.status, 120)), city: text(r.city, 80), url: r.url, observedAt: seen,
      home: r.state || (r as { formedIn?: string }).formedIn || there.state, ...(/^\d{9}$/.test(ein) && { ein }) });
  };
  const charity = (state: string, r: Charity, seen: string) => {
    const ein = r.ein?.replace('-', '') ?? '', status = text(r.status, 120);
    if (!text(r.name) || !(close(r.name) || ein && ein === c.ein)) return;
    put({ kind: 'charity', number: text(r.number, 40), state, registry: text(r.registry, 120) || stateName(state) + ' charity registry', name: titled(text(r.name, 200)), status, ok: readStanding(status, r.maySolicit), city: text(r.city, 80), url: r.url, observedAt: seen,
      home: (r as { state?: string }).state || '', ...(/^\d{9}$/.test(ein) && { ein }), ...(r.registerNumber && { registerNumber: r.registerNumber }) });
  };
  const states = [...new Set([c.state, ...READABLE])].filter(Boolean), all = states.length, others = new Map<string, { name: string; city: string; state: string }>();
  const ask = async (state: string, name: string) => {
    const search = commonName(name).slice(0, 120), r = await tools.read<never>({ source: 'state-business-register', state, name: search.length >= 4 ? name.slice(0, 120) : search }).catch(() => null) as PublicSource<never> & Beside & { taxExempt?: { ein: string; name: string; city: string; state: string }[] } | null;
    if (!r || ['source_unavailable', 'rate_limited', 'parse_failed'].includes(r.outcome)) return void (missed.includes(stateName(state)) || missed.push(stateName(state)));
    for (const t of r.taxExempt ?? []) if (close(t.name)) tax(t.ein, t.name, t.city, t.state, true);
    for (const x of [...(r.rows ?? []) as unknown as Registered[], ...r.registeredElsewhere ?? []]) business(x, r.observedAt);
    for (const x of r.charities ?? []) charity(state, x, r.observedAt);
  };
  const sweep = async (searched: string[]) => {
    const queue = searched.flatMap(n => states.map(s => [s, n] as const)), lists = Promise.all(searched.flatMap(n => [undefined, ...(c.state ? [c.state] : [])].map(async state => {
      const r = await tools.read({ source: 'nonprofit-search', name: commonName(n).slice(0, 120), ...(state && { state }) }).catch(() => null);
      for (const x of r?.rows ?? []) if (close(x.NAME ?? '')) tax(x.EIN ?? '', x.NAME ?? '', x.CITY ?? '', x.STATE ?? ''); else if (/^\d{9}$/.test(x.EIN ?? '')) others.set(x.EIN!, { name: text(x.NAME), city: x.CITY ?? '', state: x.STATE ?? '' });
    })));
    await Promise.all([lists, ...Array.from({ length: 12 }, async () => { for (let s = queue.shift(); s; s = queue.shift()) await ask(...s); })]);
  };
  const returns = new Map<string, Promise<FiledReturn | null>>();
  const filed = (ein: string) => { let r = returns.get(ein); if (!r) returns.set(ein, r = tools.read({ source: 'irs-form-990', ein }).then(x => x.outcome === 'ok' ? x.record as FiledReturn | null : null, () => null)); return r; };
  const ours = (r: FiledReturn | null) => { const h = host(r?.website); return h.includes('.') && (under(h, c.site) || c.mail.some(m => under(h, m))); };
  // The name the tax ID is filed under is searched too: a register knows "Calvary Bible Evangelical Free Church", not the everyday name.
  const filedName = taxes.get(c.ein)?.name ?? '', everyday = namesIn(c.name);
  await sweep([...new Set([...everyday, ...filedName && !everyday.some(n => nameKey(n) === nameKey(filedName)) ? [filedName] : [], ...c.also])].filter(Boolean));
  // An organization often works under another name than the one it files under. The IRS list names the likely ones, and the one
  // whose return prints the website on the form is it, so the registers are asked again for its filed name.
  if ((c.site || c.mail.length) && others.size && !(await Promise.all([...taxes.keys()].slice(0, 10).map(filed))).some(ours)) {
    const mine = (await Promise.all([...others].slice(0, 10).map(async ([ein, { name }]) => ours(await filed(ein)) ? name : ''))).filter(Boolean).slice(0, 2);
    if (mine.length) { names.push(...mine.map(nameKey)); await sweep(mine); }
  }
  // Or the IRS list itself keeps the everyday name beside the filed one. Churches file no return, so this is the only public tie.
  if (c.state) {
    const there = (ein: string) => Number(towns(c.city).map(town).includes(town(others.get(ein)!.city)));
    const mine = (await Promise.all([...others].filter(([, o]) => o.state === c.state).map(([ein]) => ein).sort((a, b) => there(b) - there(a)).slice(0, 8).map(async ein => {
      const org = ((await tools.read({ source: 'propublica-nonprofit-explorer', ein }).catch(() => null))?.record as { organization?: Record<string, unknown> } | null)?.organization;
      return exact(text(String(org?.sort_name ?? ''), 120)) ? others.get(ein)!.name : '';
    }))).filter(Boolean).slice(0, 2);
    if (mine.length) { names.push(...mine.map(nameKey)); typed.push(...mine.map(nameKey)); await sweep(mine); }
  }
  // A tax ID a state prints is one the IRS gave, also when the IRS no longer lists it.
  for (const r of raws) if (r.ein) tax(r.ein, r.name, r.city, r.home ?? '');

  // ── The likeliest tax IDs are checked against the current list, and the return each one filed says its website, phone and leaders.
  const printed = (ein: string) => raws.filter(r => r.ein === ein).length;
  const rank = (t: Tax) => (t.ein === c.ein ? 20 : 0) + (exact(t.name) ? 6 : 0) + (towns(c.city).map(town).includes(town(t.city)) ? 4 : 0) + (c.state && t.state === c.state ? 2 : 0) + Math.min(printed(t.ein), 3);
  const order = [...taxes.values()].sort((a, b) => rank(b) - rank(a)), kept = order.slice(0, 16);
  await Promise.all(kept.slice(0, 10).map(async t => {
    const [last, listed] = await Promise.all([filed(t.ein), t.listed ? true : tools.listed(t.ein).catch(() => null)]);
    t.listed = listed;
    t.filed = last;
  }));

  // ── Entries with a tax ID join it. The others join the one organization of the same name in the same place.
  const groups: (RecordGroup & { tax?: Tax })[] = kept.map(t => ({ id: t.ein, name: titled(registeredName(t.name)), place: spot(t.city, t.state), ein: dashed(t.ein), reasons: [], fits: false, tax: t, ...(host(t.filed?.website).includes('.') && { website: host(t.filed!.website) }),
    records: [{ id: 'ein|' + t.ein, kind: 'ein', number: dashed(t.ein), state: t.state, registry: 'IRS', name: titled(registeredName(t.name)), city: t.city, place: spot(t.city, t.state), how: 'number', url: 'https://projects.propublica.org/nonprofits/organizations/' + t.ein, observedAt: at,
      ...(t.listed === true ? { status: 'On the current IRS list', ok: 'good' as const } : t.listed === false ? { status: 'Not on the current IRS list', ok: 'lapsed' as const } : { status: '', ok: 'unknown' as const }) }] }));
  const join = (g: RecordGroup, { ein: _ein, home, registerNumber: _n, ...r }: Raw, how: IdRecord['how']) => g.records.push({ ...r, id: [r.kind, r.state, r.number || r.name].join('|'), place: spot(r.city, r.kind === 'business' && r.city && !home ? r.state : home), how } as IdRecord);
  const loose: Raw[] = [];
  for (const r of raws) { const g = r.ein && groups.find(x => x.id === r.ein); if (g) join(g, r, 'number'); else if (!r.ein) loose.push(r); }
  const pinned = (r: Raw) => raws.find(x => x.ein && x.registerNumber && x.state === r.state && x.registerNumber === r.number)?.ein;
  for (const r of loose) {
    const by = pinned(r), same = groups.filter(g => one(g.name, r.name) || one(g.tax?.filed?.name ?? '', r.name));
    const towns = (g: typeof groups[number]) => [g.tax?.city, g.tax?.filed?.city, ...(g.tax ? raws.filter(x => x.ein === g.id).map(x => x.city) : g.records.map(x => x.city))].map(town).filter(Boolean);
    const here = r.city ? same.filter(g => towns(g).includes(town(r.city))) : same.filter(g => (g.tax?.state ?? '') === r.home);
    const g = by ? groups.find(x => x.id === by) : here.length === 1 ? here[0] : here.find(x => x.tax?.listed);
    if (g) join(g, r, by ? 'number' : 'place');
    else { const made = { id: [nameKey(r.name), town(r.city), r.city ? '' : r.state].join('|'), name: r.name, place: spot(r.city, r.home || r.state), records: [], reasons: [], fits: false }; groups.push(made); join(made, r, 'place'); }
  }

  // ── What agrees with the form.
  const scores = new Map<RecordGroup, number>();
  for (const g of groups) {
    let score = 0; const say = (points: number, why: string, strong = true) => { score += points; if (why) g.reasons.push(why); if (strong) g.fits = true; };
    const filed = g.tax?.filed, site = g.website ?? '', cities = [g.tax?.city, filed?.city, ...g.records.map(r => r.city)].map(town);
    if (c.ein && g.id === c.ein) say(20, 'Tax ID matches');
    if (under(site, c.site)) say(12, 'Website matches ' + c.site);
    if (c.mail.some(m => under(site, m) && !under(c.site, m) || under(site, m) && !c.site)) say(8, 'Email address is at ' + site);
    if (filed && c.phones.includes(phone(filed.phone ?? ''))) say(8, 'Phone matches its tax return');
    const leader = (filed?.people ?? []).find(p => c.people.includes(ends(p.name)));
    if (leader) say(7, titled(leader.name) + ' is on its tax return');
    const shared = towns(c.city).find(t => cities.includes(town(t)));
    if (shared) say(3, 'In ' + titled(shared), false);
    else if (c.state && g.records.some(r => r.kind !== 'charity' && r.place.endsWith(c.state))) say(1, 'In ' + stateName(c.state), false);
    if (exact(g.name) || exact(filed?.name ?? '')) score += 4;
    if (filed) {
      const known = [g.name, ...filed.people.map(p => p.name)], head = text(filed.principalOfficer) || filed.people.find(p => !p.former)?.name;
      const about = sentences(text(filed.mission, 2000) || text(filed.programs?.[0], 2000), known);
      if (about) g.about = about.length > 260 ? about.slice(0, 260).replace(/\s+\S*$/, '') + '…' : about;
      g.facts = [head && 'Led by ' + titled(head), /^\d{4}$/.test(filed.formed) && 'Formed ' + filed.formed, filed.phone && filed.phone.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3'), /^\d{4}/.test(filed.period) && 'Tax return to ' + filed.period.slice(0, 7)].filter(Boolean) as string[];
    }
    scores.set(g, score + Math.min(g.records.length, 8) / 10);
  }
  // Nothing but the name and place was given: one organization of this exact name in that place is the likely one.
  if (!groups.some(g => g.fits)) { const near = groups.filter(g => g.reasons.length && exact(g.name)), town = near.filter(g => g.reasons.some(w => /^In /.test(w) && w !== 'In ' + stateName(c.state))), here = town.length ? town : near; if (here.length === 1) here[0]!.fits = true;
    const named = groups.filter(g => g.ein && (exact(g.name) || exact(g.tax?.filed?.name ?? '')));
    if (!here.length && named.length === 1) { named[0]!.fits = true; named[0]!.reasons.push('The only tax ID under this exact name'); } }
  groups.sort((a, b) => Number(b.fits) - Number(a.fits) || scores.get(b)! - scores.get(a)!);
  for (const [i, g] of groups.entries()) {
    const like = groups.slice(0, i).find(x => !x.near && nameKey(x.name) === nameKey(g.name) && (town(x.place.split(',')[0]) === town(g.place.split(',')[0]) || !!g.website && g.website === x.website));
    if (like) { g.near = like.id; g.fits = false; }
    const entries = g.records.filter(r => r.kind === 'business'), home = g.tax?.state || '';
    g.records.sort((a, b) => ['ein', 'business', 'charity'].indexOf(a.kind) - ['ein', 'business', 'charity'].indexOf(b.kind) || Number(b.ok === 'good') - Number(a.ok === 'good') || a.state.localeCompare(b.state));
    const main = entries.find(r => r.state === home && r.ok === 'good') ?? entries.find(r => r.state === home && r.ok === 'unknown') ?? entries.find(r => r.ok === 'good') ?? entries.find(r => r.state === home) ?? entries[0];
    if (main) g.main = main.id;
    const held = known.find(l => g.ein && (l.ein === g.ein || l.otherIds?.some(o => o.number === g.ein)) || l.registration && g.records.some(r => r.kind === 'business' && r.authority === l.registration!.authority && r.number === l.registration!.number));
    if (held) g.known = { id: held.id, name: held.name };
  }
  const shown = groups.slice(0, 24).map(({ tax: _tax, ...g }) => g);
  return { groups: shown, states: all - missed.length, missed: missed.sort(), more: groups.length - shown.length + order.length - kept.length };
}
