// WHAT A FUNDER WOULD WANT TO ASK ABOUT. The checks are public records read by the assistant (apps/a2a/src/update-checks.ts), kept beside
// the lead. The alerts are worked out from them and from the reported finances by plain rules, so the same records always give the same
// colour. An alert is a question for the organization. It is not a finding of wrongdoing.
import { dollars, yearEnding, type Finances } from './organization-finances';

export interface Standing {
  /** Two-letter state. */ state: string; registry: string; kind: 'business' | 'charity'; number: string; name: string; status: string;
  /** `barred`: the registry says it may not ask for donations. */ ok: 'good' | 'lapsed' | 'barred' | 'unknown';
  /** Why this entry is taken to be the same organization. */ how: 'number' | 'place';
  /** The register of the state it belongs to. */ home?: true; type?: string; url: string; observedAt: string;
}
/** What the organization answered about how it is run, on its own tax return. An absent answer is unknown. */
export interface Governance {
  period: string; url: string; voting?: number; independent?: number;
  /** A family or business tie between its officers or directors. */ ties?: boolean; diversion?: boolean; ceased?: boolean; excess?: boolean; loans?: boolean; deals?: boolean; conflictPolicy?: boolean; audited?: boolean;
  /** The highest paid, newest return first. */ pay: { name: string; role: string; amount: number; /** Paid by a related organization. */ related: number }[];
}
export interface Press { kind: string; quote: string; title: string; url: string; observedAt: string }
/** Its home page as it was opened for these checks, and what that page itself says. */
export interface HomePage { /** The address asked for, without www. */ host: string; url: string; at: string; state: 'live' | 'closed' | 'unread'; /** Where it forwards to. */ to?: string; /** Why it counts as closed. */ why?: string;
  /** The page names the organization. */ named?: boolean; /** The page belongs to somebody else, or was taken over. */ strange?: boolean; notices: { kind: string; quote: string }[] }
/** What a home page can say that stops a grant, and what a funder should ask about. */
export const CEASED = 'Closed or closing', BANKRUPT = 'Bankruptcy', JOINED = 'Merged or taken over', NOTICES = [CEASED, BANKRUPT, JOINED, 'Some work suspended', 'Money trouble', 'Investigation or lawsuit'];
export interface Checks {
  ein: string; at: string; standings: Standing[]; governance?: Governance;
  /** Whether the current IRS list of exempt organizations has this tax ID. Absent when it did not answer. */ exempt?: boolean; site?: HomePage;
  /** Others of this name under another tax ID, as the assistant found them. */ namesakes?: { name: string; ein: string; place: string; url: string }[];
  press: Press[]; /** States whose registers answered. */ states: string[]; /** Checks that did not answer. */ silent: string[];
}
export type Level = 'red' | 'yellow' | 'green';
export const ALERT_GROUPS = ['Its own website', 'Registrations', 'Money', 'Audit', 'How it is run', 'Identity', 'Reported elsewhere'] as const;
export interface Alert { id: string; level: 'red' | 'yellow'; group: typeof ALERT_GROUPS[number]; title: string; detail: string; ask?: string; sources: { label: string; url: string }[] }
export interface Alerts { /** Absent when too little could be read to say. */ level?: Level; items: Alert[]; passed: string[]; unread: string[]; at?: string; standings: Standing[] }

const HTTPS = /^https:\/\/[^\s<>"]{4,900}$/, STATE = /^[A-Z]{2}$/;
const line = (v: unknown, max: number, empty = false) => typeof v === 'string' && (empty || !!v.trim()) && v.length <= max && !/[<>\u0000-\u001f]/.test(v);
const day = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)), maybe = (v: unknown) => v === undefined || typeof v === 'boolean', count = (v: unknown) => v === undefined || Number.isSafeInteger(v) && (v as number) >= 0;
const only = (v: object, keys: string[]) => Object.keys(v).every(k => keys.includes(k));
/** Checked where it is received, like everything else that is kept. */
export function validChecks(v: unknown): v is Checks {
  const c = v as Checks, g = c?.governance, w = c?.site;
  return !!c && typeof c === 'object' && only(c, ['ein', 'at', 'standings', 'governance', 'exempt', 'site', 'namesakes', 'press', 'states', 'silent']) && /^\d{2}-\d{7}$/.test(String(c.ein)) && day(c.at) && maybe(c.exempt)
    && Array.isArray(c.standings) && c.standings.length <= 60 && c.standings.every(s => !!s && only(s, ['state', 'registry', 'kind', 'number', 'name', 'status', 'ok', 'how', 'home', 'type', 'url', 'observedAt']) && STATE.test(s.state) && line(s.registry, 120) && ['business', 'charity'].includes(s.kind)
      && line(s.number, 40, true) && line(s.name, 200) && line(s.status, 120, true) && ['good', 'lapsed', 'barred', 'unknown'].includes(s.ok) && ['number', 'place'].includes(s.how) && (s.home === undefined || s.home === true) && (s.type === undefined || line(s.type, 80)) && HTTPS.test(s.url) && day(s.observedAt))
    && (g === undefined || !!g && only(g, ['period', 'url', 'voting', 'independent', 'ties', 'diversion', 'ceased', 'excess', 'loans', 'deals', 'conflictPolicy', 'audited', 'pay']) && /^\d{4}-\d{2}$/.test(g.period) && HTTPS.test(g.url) && count(g.voting) && count(g.independent)
      && [g.ties, g.diversion, g.ceased, g.excess, g.loans, g.deals, g.conflictPolicy, g.audited].every(maybe) && Array.isArray(g.pay) && g.pay.length <= 5 && g.pay.every(p => !!p && only(p, ['name', 'role', 'amount', 'related']) && line(p.name, 80) && line(p.role, 80, true) && Number.isSafeInteger(p.amount) && Number.isSafeInteger(p.related)))
    && (c.namesakes === undefined || Array.isArray(c.namesakes) && c.namesakes.length <= 8 && c.namesakes.every(n => !!n && only(n, ['name', 'ein', 'place', 'url']) && line(n.name, 200) && /^\d{2}-\d{7}$/.test(n.ein) && line(n.place, 120, true) && (n.url === '' || HTTPS.test(n.url))))
    && (w === undefined || !!w && only(w, ['host', 'url', 'at', 'state', 'to', 'why', 'named', 'strange', 'notices']) && line(w.host, 200) && HTTPS.test(w.url) && day(w.at) && ['live', 'closed', 'unread'].includes(w.state) && (w.to === undefined || line(w.to, 200)) && (w.why === undefined || line(w.why, 120)) && maybe(w.named) && maybe(w.strange)
      && Array.isArray(w.notices) && w.notices.length <= 6 && w.notices.every(n => !!n && only(n, ['kind', 'quote']) && NOTICES.includes(n.kind) && line(n.quote, 400)))
    && Array.isArray(c.press) && c.press.length <= 8 && c.press.every(p => !!p && only(p, ['kind', 'quote', 'title', 'url', 'observedAt']) && line(p.kind, 40) && line(p.quote, 400) && line(p.title, 200) && HTTPS.test(p.url) && day(p.observedAt))
    && Array.isArray(c.states) && c.states.length <= 60 && c.states.every(s => STATE.test(s)) && Array.isArray(c.silent) && c.silent.length <= 6 && c.silent.every(s => line(s, 80));
}
export const REGISTERS_DOWN = 'the state registers', RETURN_DOWN = 'the full tax return', PRESS_DOWN = 'web search', LIST_DOWN = 'the IRS list', HOME_DOWN = 'a reading of its home page';
/** What did not answer this time keeps what it said before about the same tax ID. */
export const mergeChecks = (held: Checks | null | undefined, c: Checks): Checks => held?.ein !== c.ein ? c : { ...c,
  standings: [...c.standings, ...held.standings.filter(s => (c.silent.includes(REGISTERS_DOWN) || !c.states.includes(s.state)) && !c.standings.some(x => x.state === s.state && x.kind === s.kind))].slice(0, 60),
  ...(!c.governance && held.governance && { governance: held.governance }), ...(c.exempt === undefined && held.exempt !== undefined && { exempt: held.exempt }), ...(!c.site && c.silent.includes(HOME_DOWN) && held.site && { site: held.site }), ...(c.silent.includes(PRESS_DOWN) && { press: held.press }) };

const LAPSED = /\b(?:merged|dissolv\w*|forfeit\w*|revoked|delinquent|terminated|withdrawn|suspended|cancell?ed|inactive|ended|expired|lapsed|closed)\b|\bnot (?:in (?:compliance|good standing)|active|current|renewed)\b|non-?renewal/i;
/** How a register's own word for an entry is read. A word this does not know is left unknown. */
export const readStanding = (status: string, maySolicit?: boolean | null): Standing['ok'] => maySolicit === false ? 'barred' : LAPSED.test(status) ? 'lapsed'
  : maySolicit === true || /\b(?:active|good|exists?|existing|current|registered|compliant|in compliance|exempt)\b/i.test(status) ? 'good' : 'unknown';

const and = (list: string[]) => list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list.at(-1), percent = (n: number) => Math.round(n * 100) + '%';
const source = (s: Standing) => ({ label: s.registry, url: s.url });

export interface AlertInput {
  finances?: Finances | null; checks?: Checks | null; now: number; stateName: (code: string) => string;
  /** The home register's newest word, when the regular watch found the registration ended. */ ended?: { status: string; url: string; label: string };
  /** Other organizations of the same name with another tax ID. */ namesakes?: { name: string; ein: string; place: string; url: string }[];
  /** The saved website as it was last opened. */ site?: { host: string; state: string; to?: string };
}
export function alertsOf({ finances: f, checks: c, now, stateName, ended, namesakes = [], site }: AlertInput): Alerts {
  const items: Alert[] = [], passed: string[] = [], unread = [...new Set([...c?.silent ?? [], ...f?.silent ?? []])], standings = c?.standings ?? [];
  const raise = (id: string, level: Alert['level'], group: Alert['group'], title: string, detail: string, sources: Alert['sources'], ask?: string) =>
    items.push({ id, level, group, title, detail, ...(ask && { ask }), sources: sources.filter((s, i) => HTTPS.test(s.url) && sources.findIndex(x => x.url === s.url && x.label === s.label) === i).slice(0, 8) });

  // ── Its own home page. What an organization says of itself there needs no second source.
  const w = c?.site, page = w ? [{ label: w.to ?? w.host, url: w.url }] : [], says = (kind: string) => w?.notices.filter(n => n.kind === kind) ?? [], quoted = (list: { quote: string }[]) => list.map(n => `“${n.quote}”`).join(' ');
  const closed = says(CEASED), broke = says(BANKRUPT), joined = says(JOINED), shut = [...closed, ...broke].length > 0;
  if (closed.length) raise('closed', 'red', 'Its own website', 'Its home page says it has closed or is closing', quoted(closed), page, 'Does the organization still run any work, and who would receive a grant?');
  if (broke.length) raise('bankrupt', 'red', 'Its own website', 'Its home page says it is in bankruptcy', quoted(broke) + ' A grant could go to its creditors.', page, 'What is the state of the court case, and who controls its money?');
  if (joined.length) raise('joined', shut ? 'red' : 'yellow', 'Its own website', 'Its home page says it joined another organization', quoted(joined), page, 'Which organization holds the programs, the staff and the tax ID now?');
  for (const [i, n] of (w?.notices ?? []).filter(n => ![CEASED, BANKRUPT, JOINED].includes(n.kind)).entries()) raise('notice-' + i, 'yellow', 'Its own website', 'Its home page reports: ' + n.kind.toLowerCase(), quoted([n]), page, 'What happened, and what has changed since?');
  if (w?.strange) raise('strange', 'red', 'Its own website', 'Its website no longer looks like theirs', `The home page of ${w.to ?? w.host} seems to belong to somebody else, or was taken over.`, page, 'What is your current website?');
  else if (w?.state === 'live' && !w.notices.length && !c!.silent.includes(HOME_DOWN)) passed.push('Its home page opens, and reports no closing or bankruptcy');

  // ── Registrations. The state it belongs to decides whether it exists. Another state decides only what it may do there.
  const home = standings.filter(s => s.home), gone = home.find(s => s.ok === 'lapsed');
  if (ended) raise('home', 'red', 'Registrations', `Its state registration is ${ended.status.toLowerCase()}`, 'The register of the state it belongs to no longer lists it as active. It may not be able to accept a grant.', [ended], 'Is the organization still operating, and under which legal name?');
  else if (gone) raise('home', 'red', 'Registrations', `${stateName(gone.state)} lists it as ${gone.status.toLowerCase()}`, 'This is the register of the state it belongs to. It may not be able to accept a grant.', [source(gone)], 'Is the organization still operating, and under which legal name?');
  else if (home.some(s => s.ok === 'good')) passed.push(`Active on the register of its home state, ${stateName(home.find(s => s.ok === 'good')!.state)}`);
  const barred = standings.filter(s => s.ok === 'barred');
  if (barred.length) raise('barred', 'red', 'Registrations', `It may not ask for donations in ${and(barred.map(s => stateName(s.state)))}`, barred.map(s => `${s.registry} lists it as ${s.status || 'not allowed to solicit'}.`).join(' ') + ' A missed filing can cause this, and it can be put right.', barred.map(source), 'Which filings are missing, and when will they be sent?');
  const lapsed = standings.filter(s => s.ok === 'lapsed' && !s.home), good = standings.filter(s => s.ok === 'good');
  if (lapsed.length) raise('lapsed', 'yellow', 'Registrations', lapsed.length === 1 ? `No longer in good standing in ${stateName(lapsed[0]!.state)}` : `No longer in good standing on ${lapsed.length} other registers`,
    and(lapsed.map(s => `${stateName(s.state)} (${s.kind === 'charity' ? 'charity registry, ' : ''}${s.status.split(' · ')[0]!.toLowerCase()})`)) + '.' + (good.length ? ` Still active on ${good.length === 1 ? '1 register' : good.length + ' registers'}: ${and([...new Set(good.map(s => stateName(s.state)))])}.` : '') + ' An organization that stops working in a state often ends its registration there.',
    lapsed.map(source), 'Which of these did you end on purpose?');
  else if (good.length > 1) passed.push(`Same standing on all ${good.length} registers that list it`);
  const profit = standings.filter(s => /\b(?:for[- ]?)?profit corporation\b/i.test(s.type ?? '') && !/\b(?:non|not)\b|non-?profit/i.test(s.type ?? ''));
  if (profit.length) raise('profit', 'yellow', 'Registrations', `${and(profit.map(s => stateName(s.state)))} lists it as a for-profit corporation`, `The entry is “${profit[0]!.name}”, ${profit[0]!.type}. It is probably an error in the filing, but it conflicts with its tax-exempt status.`, profit.map(source), 'Is this entry yours, and why is it filed as for-profit?');
  if (c?.exempt === false) raise('exempt', f?.years.length ? 'red' : 'yellow', 'Registrations', 'The IRS list of tax-exempt organizations does not have this tax ID', f?.years.length ? 'It has filed tax returns before, so the exemption may have been revoked. A gift may not be deductible.' : 'Churches and members of a larger group can be exempt without being listed.', [{ label: 'IRS Tax Exempt Organization Search', url: 'https://apps.irs.gov/app/eos/' }], 'Please send your IRS determination letter.');
  else if (c?.exempt) passed.push('Tax-exempt on the current IRS list');

  // ── Money, from its own returns.
  const years = [...f?.years ?? []].sort((a, b) => b.period.localeCompare(a.period)), told = years.filter(y => y.revenue !== undefined), last = told[0], filed = years.filter(y => !y.summary && y.revenue !== undefined && y.expenses !== undefined);
  const irs = f?.sources.filter(s => /tax return/i.test(s.label)) ?? [], when = (p: string) => 'the year ending ' + yearEnding(p), age = (p: string) => (now - Date.parse(p + '-28')) / 86_400_000 / 365;
  if (last && told.length > 1) {
    const recent = told.filter(y => Number(last.period.slice(0, 4)) - Number(y.period.slice(0, 4)) <= 5), peak = recent.reduce((a, b) => b.revenue! > a.revenue! ? b : a), low = recent.reduce((a, b) => b.revenue! < a.revenue! ? b : a), drop = peak.revenue! > 0 ? 1 - last.revenue! / peak.revenue! : 0;
    const swing = `${dollars(peak.revenue!)} in ${when(peak.period)}, ${dollars(last.revenue!)} in ${when(last.period)}.`, earlier = told[told.indexOf(peak) + 1], rose = earlier && earlier.revenue! > 0 && peak.revenue! / earlier.revenue! >= 3;
    if (peak.revenue! >= 100_000 && drop >= .5) raise('revenue', drop >= .75 ? 'red' : 'yellow', 'Money', `Revenue fell ${drop > .995 ? 'more than 99%' : percent(drop)} from its ${peak.period.slice(0, 4)} peak`, swing + (rose ? ` The year before the peak it was ${dollars(earlier.revenue!)}.` : '') + ' A swing this large usually means that one contract or funder began or ended.', irs, 'Which funder or contract explains this, and what replaces it?');
    else if (last.revenue! >= 250_000 && low.period < last.period && last.revenue! >= 4 * Math.max(1, low.revenue!)) raise('revenue', 'yellow', 'Money', 'Revenue has grown very fast', `${dollars(low.revenue!)} in ${when(low.period)}, ${dollars(last.revenue!)} in ${when(last.period)}. Controls and staff often lag behind growth like this.`, irs, 'What drove this growth, and will it last?');
    else if (last.revenue! > 0 && told[1]!.revenue! > 0 && last.revenue! / told[1]!.revenue! <= .75) raise('revenue', 'yellow', 'Money', `Revenue fell ${percent(1 - last.revenue! / told[1]!.revenue!)} in one year`, `${dollars(told[1]!.revenue!)} in ${when(told[1]!.period)}, ${dollars(last.revenue!)} in ${when(last.period)}.`, irs, 'What changed?');
    else passed.push('Revenue has been steady');
  }
  const book = years.find(y => y.netAssets !== undefined);
  if (book && book.netAssets! < 0) raise('owes', 'red', 'Money', 'It owes more than it owns', `Debts were ${dollars(-book.netAssets!)} larger than assets at the end of ${when(book.period)}.`, irs, 'How will this be closed, and would a grant go to past debts?');
  // Spending that has since ended says nothing about the reserves needed now.
  else if (book?.expenses && (last?.revenue ?? book.expenses) >= book.expenses / 2 && book.netAssets! / book.expenses * 12 < 1) raise('reserve', 'yellow', 'Money', 'Less than one month of reserves', `Net assets were ${dollars(book.netAssets!)} against ${dollars(book.expenses)} of spending in ${when(book.period)}.`, irs, 'How do you cover a late payment from a funder?');
  else if (book) passed.push('It owns more than it owes');
  const short = filed.slice(0, 3).filter(y => y.expenses! > y.revenue!);
  if (short.length >= 2) raise('deficit', 'yellow', 'Money', `It spent more than it took in, in ${short.length} of its last ${Math.min(3, filed.length)} returns`, and(short.map(y => `${dollars(y.expenses! - y.revenue!)} in ${when(y.period)}`)) + '.', irs, 'What is the plan to break even?');
  else if (filed.length >= 2) passed.push('No run of yearly losses');
  const paid = filed.find(y => y.officerPay !== undefined && y.expenses! > 0);
  if (paid && paid.officerPay! >= 150_000 && paid.officerPay! / paid.expenses! >= .25) raise('pay', 'yellow', 'Money', `Officers’ pay is ${percent(paid.officerPay! / paid.expenses!)} of all spending`, `${dollars(paid.officerPay!)} of ${dollars(paid.expenses!)} in ${when(paid.period)}.`, irs, 'How does the board set this pay?');
  const raised = filed.find(y => y.fundraisingFees !== undefined && (y.contributions ?? 0) > 0);
  if (raised && raised.fundraisingFees! >= 50_000 && raised.fundraisingFees! / raised.contributions! >= .35) raise('fundraisers', 'yellow', 'Money', `Hired fundraisers kept ${percent(raised.fundraisingFees! / raised.contributions!)} of what was given`, `${dollars(raised.fundraisingFees!)} in fees against ${dollars(raised.contributions!)} given, in ${when(raised.period)}.`, irs, 'What are the terms with your fundraisers?');
  if (last && age(last.period) > 2.5) raise('stale', age(last.period) > 3.5 ? 'red' : 'yellow', 'Money', 'No recent tax return', `The newest figures are for ${when(last.period)}. The IRS ends an exemption after three years without a return.`, irs, 'Please send the latest return you filed.');
  else if (last) passed.push('Its filings are recent');

  // ── Federal audits. Their words come from the clearinghouse's own answers.
  const audit = f?.audits[0], open = (a: Finances['audits'][number]) => ({ label: 'Federal audit, ' + yearEnding(a.period), url: a.url });
  if (audit) {
    const same = (w: RegExp) => f!.audits.filter(a => a.concerns.some(x => w.test(x))), said: [string, RegExp, Alert['level'], string, string][] = [
      ['concern', /keep operating/, 'red', 'The auditor doubts that it can keep operating', 'How long does your cash last?'], ['breach', /breach of grant rules/, 'red', 'The audit found a serious breach of grant rules', 'What was the finding, and has it been corrected?'],
      ['controls', /weakness in financial controls/, 'yellow', 'The audit found weak financial controls', 'What has changed since this finding?']];
    for (const [id, w, level, title, ask] of said) if (audit.concerns.some(x => w.test(x))) { const all = same(w); raise('audit-' + id, all.length > 2 ? 'red' : level, 'Audit', title, `Reported for ${when(audit.period)}${all.length > 1 ? `, and in ${all.length} of its last ${f!.audits.length} audits` : ''}.`, all.map(open), ask); }
    if (audit.clean === false) raise('audit-opinion', 'red', 'Audit', 'The auditor did not give a clean opinion on its accounts', `For ${when(audit.period)}.`, [open(audit)], 'Why was the opinion qualified?');
    else if (audit.clean) passed.push('Clean opinion in its newest federal audit');
    const spent = years.find(y => y.period === audit.period)?.expenses;
    if (audit.spent && spent && audit.spent / spent >= .8) raise('federal', 'yellow', 'Money', `${percent(Math.min(1, audit.spent / spent))} of its spending is federal money`, `${dollars(audit.spent)} in ${when(audit.period)}. A change in one federal program could stop its work.`, [open(audit)], 'What happens if a federal award ends early?');
  }

  // ── How it is run, in its own answers on the return.
  const g = c?.governance;
  if (g) {
    const own = [{ label: 'Tax return, ' + yearEnding(g.period), url: g.url }], on = `It said so on its return for ${when(g.period)}.`;
    if (g.diversion) raise('diversion', 'red', 'How it is run', 'It reported that assets were stolen or misused', on, own, 'What was taken, and was it recovered?');
    if (g.excess) raise('excess', 'red', 'How it is run', 'It reported an improper benefit to an insider', on, own, 'Was it repaid?');
    if (g.ceased) raise('ceased', 'red', 'How it is run', 'It reported that it was closing down', on, own, 'Is the organization still operating?');
    if (g.deals) raise('deals', 'yellow', 'How it is run', 'It does business with its own leaders or their families', on, own, 'Who are they, and how was the price set?');
    if (g.loans) raise('loans', 'yellow', 'How it is run', 'Money is lent between it and its insiders', on, own, 'What are the terms?');
    if (g.ties) raise('ties', 'yellow', 'How it is run', 'Some of its leaders are tied by family or business', on, own, 'Which leaders, and who votes when their interests meet?');
    if (g.voting !== undefined && g.independent !== undefined && g.voting > 0) {
      if (g.voting < 3 || g.independent * 2 < g.voting) raise('board', 'yellow', 'How it is run', g.voting < 3 ? `Its board has only ${g.voting} voting ${g.voting === 1 ? 'member' : 'members'}` : 'Most of its board is not independent', `${g.independent} of ${g.voting} voting members are independent, on its return for ${when(g.period)}.`, own, 'Who oversees the chief executive?');
      else passed.push(`${g.independent} of ${g.voting} board members are independent`);
    }
    if (g.conflictPolicy === false) raise('policy', 'yellow', 'How it is run', 'No conflict of interest policy', on, own, 'Will the board adopt one?');
    const size = years.find(y => y.revenue !== undefined)?.revenue ?? 0, most = g.pay.find(p => p.related >= 250_000);
    if (g.audited === false && size >= 1_000_000) raise('unaudited', 'yellow', 'How it is run', 'Its accounts are not independently audited', `Its revenue was ${dollars(size)}. ${on}`, own, 'Can you share reviewed statements?');
    if (most) raise('related-pay', 'yellow', 'How it is run', 'A related organization pays its leader', `${most.name}${most.role ? ', ' + most.role + ',' : ''} was paid ${dollars(most.related)} by a related organization, on the return for ${when(g.period)}.`, own, 'Which organization pays, and what moves between the two?');
  }

  // ── Who this is.
  if (namesakes.length) raise('namesake', 'yellow', 'Identity', 'Another organization uses the same name', `${and(namesakes.slice(0, 4).map(n => `${n.name}${n.place ? ', ' + n.place : ''}, tax ID ${n.ein}`))}. Check the tax ID before any money is sent.`, namesakes.map(n => ({ label: 'IRS record ' + n.ein, url: n.url })));
  const dead = w ? w.state === 'closed' && w : site?.state === 'closed' && site;
  if (dead) raise('site', 'yellow', 'Its own website', 'Its website does not open', `${dead.host} gave no page when it was last tried${w?.why ? ': ' + w.why : ''}.`, page, 'What is your current website?');
  // One page can be wrong about the end of an organization. Two separate ones are asked about first.
  const ending = (c?.press ?? []).filter(p => p.kind === BANKRUPT || p.kind === CEASED);
  if (ending.length) raise('ending', ending.length > 1 ? 'red' : 'yellow', 'Reported elsewhere', ending.length > 1 ? `${ending.length} pages report that it closed or went bankrupt` : 'A page reports that it closed or went bankrupt', quoted(ending) + (ending.length > 1 ? '' : ' This is one page’s word for it and has not been confirmed.'), ending.map(p => ({ label: p.title, url: p.url })), 'Is the organization still operating?');
  for (const [i, p] of (c?.press ?? []).filter(p => !ending.includes(p)).entries()) raise('press-' + i, 'yellow', 'Reported elsewhere', p.kind, `“${p.quote}” This is one page’s word for it and has not been confirmed.`, [{ label: p.title, url: p.url }], 'What happened, and how did it end?');
  if (c && !c.press.length && !c.silent.includes(PRESS_DOWN)) passed.push('No investigation, lawsuit or bankruptcy found in a web search');

  const level = items.some(i => i.level === 'red') ? 'red' : items.length ? 'yellow' : c && last && standings.length && !unread.length ? 'green' : undefined;
  const order = (a: Alert) => (a.level === 'red' ? 0 : 10) + ALERT_GROUPS.indexOf(a.group);
  return { ...(level && { level }), items: items.sort((a, b) => order(a) - order(b)), passed, unread, ...(c && { at: c.at }), standings };
}
/** One line for the assistant's panel. */
export function alertsSaid(a: Alerts): string {
  const red = a.items.filter(i => i.level === 'red'), yellow = a.items.filter(i => i.level === 'yellow'), n = (k: number, word: string) => `${k} ${word} ${k === 1 ? 'alert' : 'alerts'}`;
  if (!a.items.length) return a.level === 'green' ? 'I checked their registers, finances and governance for a funder. Nothing stood out.' : 'No alerts so far, but not every check could be read.';
  return `For a funder there ${a.items.length === 1 ? 'is' : 'are'} ${[red.length && n(red.length, 'red'), yellow.length && n(yellow.length, 'yellow')].filter(Boolean).join(' and ')}. ${(red.length ? red : yellow).slice(0, 3).map(i => i.title).join('. ')}.`;
}
