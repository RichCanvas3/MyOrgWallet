// UPDATE ORGANIZATION, FINANCES. Once the tax ID is known, the yearly figures are read from the returns the organization filed, the
// newest summary from the IRS list, and the audit from the Federal Audit Clearinghouse. An audit also prints who signs for the
// organization and how to reach them, which is often the only published work email of a chief executive. Code reads all of it. No
// model is asked and nothing is estimated.
import { workEmail } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import type { Audit, Finances, FinanceYear, Money } from '../../../sos-lookup-mcp/src/profile/organization-finances.js';
import { isName } from '../../../sos-lookup-mcp/src/profile/profile-text.js';
import type { PublicSource } from './tools.js';
import type { Cited, Offer } from './update-agenda.js';

/** Someone an audit names for the organization. */
export interface Signer { name: string; role: string; email: string; phone: string; source: Cited; quote?: string }
export interface FinanceRead { finances: Finances; people: Signer[] }
export interface FinanceTools {
  read(args: Record<string, unknown>): Promise<PublicSource<Record<string, string>>>;
  /** One table of the Federal Audit Clearinghouse. Null when it did not answer. */
  audits?(table: string, query: Record<string, string>): Promise<Record<string, unknown>[] | null>;
}
const month = (v: unknown) => { const m = /^((?:19|20)\d{2})-?(0[1-9]|1[0-2])/.exec(String(v ?? '')); return m ? m[1] + '-' + m[2] : ''; };
const whole = (v: unknown) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(?:\.\d+)?$/.test(v) ? Number(v) : NaN; return Number.isFinite(n) && Number.isSafeInteger(Math.round(n)) ? Math.round(n) : undefined; };
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[<>\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const CAPS = /^(?:cbiz|kpmg|bdo|rsm|covid-19|tanf|wic|snap|usda|hhs|hud|ceo|cfo|coo|cto|vp|svp|evp|hr|it|ii|iii|llc|llp|pc|cpa|cpas|usa)$/i, SMALL = /^(?:of|and|the|for|to|in|at|on)$/i;
/** Registers print in capitals. A name or title is written as a person would. */
const cased = (s: string) => s.split(' ').map((w, i) => CAPS.test(w.replace(/[.,()]/g, '')) ? w.toUpperCase().replace('CPAS', 'CPAs') : w.length > 1 && w !== w.toUpperCase() ? w : i && SMALL.test(w) ? w.toLowerCase()
  : w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())).join(' ');
const line = (raw: string) => { const m = /(?:\+?1[ .-]?)?\(?([2-9]\d{2})\)?[ .-]{0,3}([2-9]\d{2})[ .-]?(\d{4})(?!\d)(?:\s*,?\s*(?:x|ext\.?|extension)\s*(\d{1,6}))?/i.exec(raw); return m ? `${m[1]}-${m[2]}-${m[3]}${m[4] ? ' x' + m[4] : ''}` : ''; };
const CREDENTIAL = /,?\s*\b(?:Ph\.?\s?D|Ed\.?\s?D|M\.?D|J\.?D|MBA|MSW|LCSW|CPA|MPH|MPA|MA|MS|Esq)\b\.?/gi;

/** The fields of a full return that a vetter reads. A short return leaves most of them out. */
const FIELDS: [Money, string][] = [['revenue', 'totrevenue'], ['expenses', 'totfuncexpns'], ['assets', 'totassetsend'], ['liabilities', 'totliabend'], ['netAssets', 'totnetassetend'], ['contributions', 'totcntrbgfts'], ['programRevenue', 'totprgmrevnue'], ['officerPay', 'compnsatncurrofcr'], ['salaries', 'othrsalwages'], ['fundraisingFees', 'profndraising']];
function yearsOf(record: { organization?: Record<string, unknown>; filings_with_data?: Record<string, unknown>[] }): FinanceYear[] {
  const out = new Map<string, FinanceYear>();
  for (const r of record.filings_with_data ?? []) {
    const period = month(r.tax_prd), filing = String(r.pdf_url ?? '');
    if (!period || out.has(period)) continue;
    const figures = Object.fromEntries(FIELDS.flatMap(([k, f]) => { const n = whole(r[f]); return n === undefined ? [] : [[k, n]]; })) as Partial<Record<Money, number>>;
    if (figures.revenue === undefined && figures.assets === undefined) continue;
    // Net assets are what is owned less what is owed. A return whose own lines differ keeps its own figure.
    if (figures.netAssets === undefined && figures.assets !== undefined && figures.liabilities !== undefined) figures.netAssets = figures.assets - figures.liabilities;
    out.set(period, { period, ...figures, ...(/^https:\/\/projects\.propublica\.org\/[^\s<>"]+$/.test(filing) && { filing }) });
  }
  // The IRS list is updated before the return can be read. Its summary fills only a year that no return covers.
  const o = record.organization ?? {}, newest = month(o.tax_period), revenue = whole(o.revenue_amount), assets = whole(o.asset_amount);
  if (newest && ![...out.keys()].some(p => p >= newest) && (revenue || assets)) out.set(newest, { period: newest, summary: true, ...(revenue !== undefined && { revenue }), ...(assets !== undefined && { assets }) });
  return [...out.values()].sort((a, b) => b.period.localeCompare(a.period)).slice(0, 20);
}

const yes = (v: unknown) => /^yes$/i.test(String(v ?? ''));
/** Who the organization's own plan names as responsible, with the address printed under their name. */
export function signers(plan: string, source: Cited): Signer[] {
  const lines = plan.split(/\r?\n/).map(l => clean(l, 200)).filter(Boolean), out: Signer[] = [];
  for (const [i, l] of lines.entries()) {
    const email = /[a-z0-9._+'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/i.exec(l)?.[0]?.toLowerCase();
    if (!email || !workEmail(email) || out.some(o => o.email === email)) continue;
    for (let j = i; j >= Math.max(0, i - 7); j--) {
      const name = lines[j]!.replace(/^(?:name|contact|responsible person)\s*:\s*/i, '').replace(CREDENTIAL, '').replace(/[,\s]+$/, '');
      const last = name.split(' ').at(-1)!.toLowerCase().replace(/[^a-z]/g, '');
      // The address must spell the surname above it, so that one person's address is never given to another.
      if (!isName(name) || last.length < 3 || !email.split('@')[0]!.replace(/[^a-z]/g, '').includes(last)) continue;
      const role = clean(lines[j + 1], 100), phone = line([l, lines[i + 1] ?? '', lines[i - 1] ?? ''].find(x => line(x)) ?? '');
      out.push({ name: cased(name), role: j + 1 < i && /^[\p{L} ,&/.-]{2,80}$/u.test(role) && !/\b(?:alliance|inc|street|suite)\b/i.test(role) ? role : '', email, phone, source, quote: lines.slice(j, i + 1).join(' · ').slice(0, 300) });
      break;
    }
  }
  return out;
}

export async function readFinances(ein: string, tools: FinanceTools, now = Date.now()): Promise<FinanceRead> {
  const digits = ein.replace('-', ''), at = new Date(now).toISOString(), silent: string[] = [], sources: Finances['sources'] = [], people: Signer[] = [], audits: Audit[] = [];
  const general = () => tools.audits!('general', { auditee_ein: 'eq.' + digits, is_public: 'eq.true', order: 'audit_year.desc,fac_accepted_date.desc', limit: '8' }).catch(() => null);
  const [returns, filed] = await Promise.all([tools.read({ source: 'propublica-nonprofit-explorer', ein: digits }).catch(() => null), tools.audits ? general() : Promise.resolve(undefined)]);
  const record = returns?.outcome === 'ok' ? returns.record as Parameters<typeof yearsOf>[0] | null : null, years = record ? yearsOf(record) : [];
  if (record) sources.push({ label: 'Tax returns and IRS summary', url: 'https://projects.propublica.org/nonprofits/organizations/' + digits, observedAt: returns!.observedAt || at });
  else if (returns?.outcome !== 'not_found_in_source') silent.push('the tax return list');
  if (filed === null) silent.push('the Federal Audit Clearinghouse');
  // An audit sent in again replaces the first one for that year.
  const rows = (filed ?? []).filter((r, i, all) => String(r.auditee_ein) === digits && month(r.fy_end_date) && /^[\w-]{6,60}$/.test(String(r.report_id)) && all.findIndex(x => x.audit_year === r.audit_year) === i).slice(0, 5);
  const page = (r: Record<string, unknown>) => 'https://app.fac.gov/dissemination/summary/' + String(r.report_id);
  for (const r of rows) {
    const opinions = String(r.gaap_results ?? ''), spent = whole(r.total_amount_expended), firm = cased(clean(r.auditor_firm_name, 120));
    const concerns = [yes(r.is_going_concern_included) && 'doubt that they can keep operating', yes(r.is_internal_control_material_weakness_disclosed) ? 'a material weakness in financial controls' : yes(r.is_internal_control_deficiency_disclosed) && 'a significant weakness in financial controls', yes(r.is_material_noncompliance_disclosed) && 'a serious breach of grant rules'].filter((c): c is string => !!c);
    audits.push({ id: String(r.report_id), period: month(r.fy_end_date), url: page(r), ...(spent !== undefined && { spent }), ...(firm && { firm }), ...(opinions && { clean: /^unmodified_opinion$/.test(opinions) }), concerns, programs: [] });
  }
  if (rows[0]) {
    const r = rows[0], source: Cited = { label: 'Federal audit, year ending ' + month(r.fy_end_date), url: page(r), observedAt: at };
    sources.push({ label: 'Federal Audit Clearinghouse', url: source.url, observedAt: at });
    const about = { report_id: 'eq.' + String(r.report_id) };
    const [awards, plans] = await Promise.all([tools.audits!('federal_awards', { ...about, select: 'federal_program_name,amount_expended', order: 'amount_expended.desc', limit: '12' }).catch(() => null), tools.audits!('corrective_action_plans', { ...about, select: 'planned_action', limit: '3' }).catch(() => null)]);
    const programs = new Map<string, number>();
    for (const a of awards ?? []) { const name = cased(clean(a.federal_program_name, 160)), n = whole(a.amount_expended); if (name && n && n > 0) programs.set(name, (programs.get(name) ?? 0) + n); }
    audits[0]!.programs = [...programs].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, amount]) => ({ name, amount }));
    const add = (p: Signer) => { const held = people.find(x => x.name.toLowerCase() === p.name.toLowerCase()); if (held) { held.email ||= p.email; held.phone ||= p.phone; held.role ||= p.role; held.quote ??= p.quote; } else if (isName(p.name)) people.push(p); };
    for (const p of (plans ?? []).flatMap(x => signers(String(x.planned_action ?? ''), source))) add(p);
    // The clearinghouse asks who signs for the organization and whom to ask about the audit. The auditors' own people are left out.
    const email = String(r.auditee_email ?? '').trim().toLowerCase();
    add({ name: cased(clean(r.auditee_certify_name, 80)), role: cased(clean(r.auditee_certify_title, 100)), email: '', phone: '', source });
    add({ name: cased(clean(r.auditee_contact_name, 80)), role: cased(clean(r.auditee_contact_title, 100)), email: workEmail(email) ? email : '', phone: line(String(r.auditee_phone ?? '')), source });
  }
  return { finances: { ein: ein.replace(/^(\d{2})-?(\d{7})$/, '$1-$2'), at, years, audits, sources, silent }, people };
}

const hash = (text: string) => { let h = 5381; for (const c of text) h = (Math.imul(h, 33) ^ c.codePointAt(0)!) >>> 0; return h.toString(36); };
/** The people an audit names, as contacts the vetter can save. Someone with no way to reach them is already known from the return. */
export const signerOffers = (people: Signer[]): Offer[] => people.filter(p => p.email || p.phone).map(p => ({
  id: 'audit-' + hash(p.name + p.email + p.phone), change: { contact: { name: p.name, role: p.role, email: p.email, phone: p.phone } }, label: p.name, value: [p.name, p.role, p.email, p.phone].filter(Boolean).join(' · '),
  source: p.source, sure: true, basis: 'On their federal audit', ...(p.quote && { quote: p.quote }) }));

/** The clearinghouse's public interface. It asks for a free key from api.data.gov. Without one only a few requests an hour are answered. */
export const auditClearinghouse = (key?: string, f: typeof fetch = fetch): NonNullable<FinanceTools['audits']> => async (table, query) => {
  const url = new URL('https://api.fac.gov/' + table);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const r = await f(url.href, { headers: { 'x-api-key': key || 'DEMO_KEY', 'accept-profile': 'api_v1_1_0', accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(12_000) });
  if (!r.ok) { void r.body?.cancel(); return null; }
  const rows = await r.json().catch(() => null);
  return Array.isArray(rows) ? rows as Record<string, unknown>[] : null;
};
