// AN ORGANIZATION'S FINANCES, as it reported them. Each year's figures come from a tax return the organization filed. The IRS
// list gives a newer summary before the return itself can be read. An audit of federal money adds the auditor's opinion.
// Figures are whole US dollars for one fiscal year. An absent figure is unknown, never zero.
export const MONEY = ['revenue', 'expenses', 'assets', 'liabilities', 'netAssets', 'contributions', 'programRevenue', 'officerPay', 'salaries', 'fundraisingFees'] as const;
export type Money = typeof MONEY[number];
export interface FinanceSource { label: string; url: string; observedAt: string }
export type FinanceYear = { /** The month the fiscal year ended, as 2024-06. */ period: string; /** Only the IRS summary is out. */ summary?: true; /** The return itself. */ filing?: string } & Partial<Record<Money, number>>;
export interface Audit {
  id: string; period: string; url: string; /** Federal money spent in that year. */ spent?: number; firm?: string; clean?: boolean;
  /** What the auditor reported, in plain words. */ concerns: string[]; programs: { name: string; amount: number }[];
}
export interface Finances { ein: string; at: string; years: FinanceYear[]; audits: Audit[]; sources: FinanceSource[]; /** Sources that did not answer. */ silent: string[] }

const PERIOD = /^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])$/, HTTPS = /^https:\/\/[^\s<>"]{4,600}$/;
const line = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && v.length <= max && !/[<>\u0000-\u001f]/.test(v);
const amount = (v: unknown) => Number.isSafeInteger(v);
/** Checked where it is received, like everything else that is kept. */
export function validFinances(v: unknown): v is Finances {
  const f = v as Finances;
  return !!f && typeof f === 'object' && /^\d{2}-\d{7}$/.test(String(f.ein)) && Number.isFinite(Date.parse(f.at)) && Object.keys(f).every(k => ['ein', 'at', 'years', 'audits', 'sources', 'silent'].includes(k))
    && Array.isArray(f.years) && f.years.length <= 25 && f.years.every(y => PERIOD.test(y?.period) && (y.filing === undefined || HTTPS.test(y.filing)) && (y.summary === undefined || y.summary === true)
      && Object.entries(y).every(([k, n]) => ['period', 'summary', 'filing'].includes(k) || (MONEY as readonly string[]).includes(k) && amount(n)))
    && new Set(f.years.map(y => y.period)).size === f.years.length
    && Array.isArray(f.audits) && f.audits.length <= 8 && f.audits.every(a => line(a?.id, 60) && PERIOD.test(a.period) && HTTPS.test(a.url) && (a.spent === undefined || amount(a.spent)) && (a.firm === undefined || line(a.firm, 120))
      && (a.clean === undefined || typeof a.clean === 'boolean') && Array.isArray(a.concerns) && a.concerns.length <= 8 && a.concerns.every(c => line(c, 200)) && Array.isArray(a.programs) && a.programs.length <= 8 && a.programs.every(p => line(p?.name, 160) && amount(p.amount)))
    && Array.isArray(f.sources) && f.sources.length <= 8 && f.sources.every(s => line(s?.label, 160) && HTTPS.test(s.url) && Number.isFinite(Date.parse(s.observedAt)))
    && Array.isArray(f.silent) && f.silent.length <= 4 && f.silent.every(s => line(s, 80));
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const yearEnding = (period: string) => MONTHS[Number(period.slice(5)) - 1] + ' ' + period.slice(0, 4);
/** $351.9M, $80,400. */
export function dollars(n: number): string {
  const a = Math.abs(n), s = a >= 1e9 ? (a / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e5 ? Math.round(a / 1e3) + 'K' : a.toLocaleString('en-US');
  return (n < 0 ? '-$' : '$') + s.replace('.0', '');
}
/** When a source does not answer, what it said before about the same tax ID stands. */
export const mergeFinances = (held: Finances | null | undefined, f: Finances): Finances => held?.ein !== f.ein || !f.silent.length ? f
  : { ...f, ...(!f.years.length && { years: held.years }), ...(!f.audits.length && { audits: held.audits }), sources: [...f.sources, ...held.sources.filter(s => !f.sources.some(x => x.label === s.label))].slice(0, 8) };
const ASKED: [Money, RegExp, string][] = [['officerPay', /\b(?:(?:ceo|director|president|executives?|officers?|leaders?)\b.*\b(?:paid|pay|salary|salaries|compensation|earn|make)|compensation)\b/, 'Pay of all officers together'], ['netAssets', /\bnet (?:assets|worth)\b|\breserves?\b/, 'Net assets'], ['assets', /\bassets\b/, 'Assets'], ['liabilities', /\b(?:liabilit|debts?\b|owe\b)/, 'Liabilities'],
  ['expenses', /\b(?:expenses?|spend|spent|spending)\b/, 'Expenses'], ['contributions', /\b(?:contributions|donations)\b/, 'Grants and donations received'], ['revenue', /\b(?:revenues?|budget|income|bring in|took in|how (?:big|large))\b/, 'Revenue']];
/** "What was their revenue in 2023?" answered from the returns. A question about causes or programs is left to a search. */
export function moneyAsked(text: string): Money | undefined {
  const t = text.toLowerCase();
  return t.length <= 100 && /\b(?:what|how|show|give|tell|is|are|was|were)\b/.test(t) && !/\b(?:why|because|programs?|from whom|who (?:funds|gave|gives))\b/.test(t) ? ASKED.find(([, w]) => w.test(t))?.[0] : undefined;
}
export function moneyAnswer(text: string, f: Finances): string | undefined {
  const what = moneyAsked(text), year = /\b((?:19|20)\d{2})\b/.exec(text)?.[1], told = [...f.years].sort((a, b) => b.period.localeCompare(a.period)).filter(y => what && y[what] !== undefined), shown = year ? told.filter(y => y.period.startsWith(year)) : told.slice(0, 3);
  if (!what || !told.length) return;
  const label = ASKED.find(([k]) => k === what)![2];
  return (shown.length ? `${label}: ${shown.map(y => `${dollars(y[what]!)} in the year ending ${yearEnding(y.period)}${y.summary ? ' (IRS summary)' : ''}`).join(', ')}.` : `${label}: I have no figure for ${year}. The newest is ${dollars(told[0]![what]!)} for the year ending ${yearEnding(told[0]!.period)}.`)
    + (what === 'officerPay' ? ' The returns I can read do not split this by person.' : '');
}
/** What a vetter should know first. Every sentence is arithmetic on the reported figures, or an auditor's own finding. */
export function financeNotes(f: Finances, now: number): { headline: string; notes: string[] } {
  const years = [...f.years].sort((a, b) => b.period.localeCompare(a.period)), told = years.filter(y => y.revenue !== undefined), [last, before] = told, filed = years.find(y => !y.summary), audit = f.audits[0], notes: string[] = [];
  if (!last) return { headline: f.silent.length ? 'I could not read their financial records just now.' : 'The IRS lists no financial figures for this tax ID.', notes };
  const headline = `Revenue was ${dollars(last.revenue!)} in the year ending ${yearEnding(last.period)}${last.summary ? ', according to the IRS summary. I cannot read the full return yet' : ''}.`;
  const months = before ? (Number(last.period.slice(0, 4)) - Number(before.period.slice(0, 4))) * 12 + Number(last.period.slice(5)) - Number(before.period.slice(5)) : 0;
  if (before && months === 12 && before.revenue! > 0) {
    const change = (last.revenue! - before.revenue!) / before.revenue!;
    if (Math.abs(change) >= .25) notes.push(`Revenue ${change < 0 ? 'fell' : 'rose'} ${Math.abs(change) < 10 ? Math.round(Math.abs(change) * 100) + '%' : 'more than tenfold'} in one year, from ${dollars(before.revenue!)} to ${dollars(last.revenue!)}. Ask them what changed.`);
  }
  if (filed?.revenue !== undefined && filed.expenses !== undefined && filed.expenses > filed.revenue) notes.push(`They spent ${dollars(filed.expenses - filed.revenue)} more than they took in, in the year ending ${yearEnding(filed.period)}.`);
  if (filed?.netAssets !== undefined && filed.netAssets < 0) notes.push(`They owed ${dollars(-filed.netAssets)} more than they owned at the end of ${yearEnding(filed.period)}.`);
  if (audit) notes.push(`The audit for the year ending ${yearEnding(audit.period)}${audit.clean === undefined ? audit.concerns.length ? '' : ' is on file' : audit.clean ? ' gave a clean opinion on the accounts' : ' did not give a clean opinion on the accounts'}${audit.concerns.length ? (audit.clean === undefined ? ' reported ' : audit.clean ? ', and reported ' : ', and reported ') + audit.concerns.join(', ') : ''}.`);
  if (audit?.spent) { const same = years.find(y => y.period === audit.period); notes.push(`${dollars(audit.spent)} of that year’s spending was federal money${same?.expenses ? `, ${Math.round(Math.min(1, audit.spent / same.expenses) * 100)}% of the total` : ''}.`); }
  if (now - Date.parse(last.period + '-28') > 2.5 * 365 * 86_400_000) notes.push('These figures are old. Ask for a recent statement.');
  return { headline, notes };
}
