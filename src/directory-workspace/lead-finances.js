// What an organization reported about its money, on its own tab. The figures come from its tax returns, the IRS list and federal
// audits, read by the assistant's finance step (apps/a2a/src/update-finance.ts) and kept in the workspace. Nothing here is estimated.
import { el, updateOrganization } from './session.js';
import { dollars, yearEnding } from '../../sos-lookup-mcp/src/profile/organization-finances';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const group = (className, ...kids) => el('div', { className }, ...kids.filter(Boolean));
const link = (href, label) => el('a', { href, textContent: label + ' ↗', target: '_blank', rel: 'noopener noreferrer' });
const short = period => yearEnding(period).replace(/^(\w{3})\w*/, '$1');
const full = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US');


/** Revenue by year, one column each, oldest on the left. The table below it holds every figure. */
function chart(years) {
  const told = years.filter(y => y.revenue !== undefined).slice(0, 10).reverse();
  if (told.length < 2) return null;
  const top = Math.max(...told.map(y => y.revenue), 1), most = told.find(y => y.revenue === top), last = told.at(-1), tip = text('p', '', 'finance-tip');
  tip.role = 'status';
  const show = y => { tip.textContent = y ? `Year ending ${yearEnding(y.period)} · ${full(y.revenue)}${y.summary ? ' · IRS summary' : ''}` : ''; };
  return el('figure', { className: 'finance-chart' }, text('figcaption', 'Revenue by year'),
    group('finance-plot', ...told.map(y => {
      const bar = el('span', { className: 'finance-bar' + (y.summary ? ' summary' : ''), ariaHidden: 'true' });
      bar.style.height = Math.max(0, y.revenue) / top * 100 + '%';
      const on = () => show(y), off = () => show(null);
      // Only the newest and the highest are labelled. The rest answer to a pointer or the keyboard, and stand in the table.
      return el('button', { type: 'button', className: 'finance-year', ariaLabel: `Year ending ${yearEnding(y.period)}: ${full(y.revenue)}`, onmouseenter: on, onfocus: on, onmouseleave: off, onblur: off, onclick: on },
        el('span', { className: 'finance-column' }, text('span', y === most || y === last ? dollars(y.revenue) : '', 'finance-label'), bar), text('span', y.period.slice(0, 4), 'finance-tick'));
    })), tip);
}
const COLUMNS = [['revenue', 'Revenue'], ['expenses', 'Expenses'], ['assets', 'Assets'], ['netAssets', 'Net assets'], ['officerPay', 'Officers’ pay']];
function table(years) {
  const shown = COLUMNS.filter(([k]) => years.some(y => y[k] !== undefined));
  return el('div', { className: 'finance-scroll', tabIndex: 0, role: 'region', ariaLabel: 'Figures by year' }, el('table', { className: 'finance-table' },
    el('thead', {}, el('tr', {}, el('th', { scope: 'col', textContent: 'Year ending' }), ...shown.map(([, label]) => el('th', { scope: 'col', textContent: label })), el('th', { scope: 'col', textContent: 'From' }))),
    el('tbody', {}, ...years.map(y => el('tr', {}, el('th', { scope: 'row', textContent: short(y.period) }), ...shown.map(([k]) => el('td', { textContent: y[k] === undefined ? '–' : dollars(y[k]), title: y[k] === undefined ? 'Not given' : full(y[k]) })),
      el('td', {}, y.filing ? link(y.filing, 'Return') : text('span', y.summary ? 'IRS summary' : 'Return'))))))); 
}

/** @param onRead draws what the assistant should know once the figures were read again here. */
export function leadFinances(lead, { onRead } = {}) {
  const node = group('record-section finance');
  let finances = null, busy = false, problem = '', known = false;
  async function read() {
    if (busy) return;
    busy = true; problem = ''; draw();
    try {
      const { data } = await updateOrganization({ lead: lead.id, do: 'finance', again: true }, 'Read their finances');
      if (data.busy) problem = 'Their returns are already being read. They will appear here.';
      else if (data.finances) finances = data.finances;
      else problem = data.note ?? data.looked ?? 'Nothing was found.';
      onRead?.();
    } catch (error) { problem = error.message; }
    busy = false; draw();
  }
  function draw() {
    const f = finances, again = el('button', { type: 'button', className: 'outline', disabled: busy, textContent: busy ? 'Reading…' : f ? 'Check again' : 'Read their tax returns', onclick: read });
    const head = group('record-heading', text('h2', 'Financials'), ...(lead.ein ? [again] : []));
    const note = problem ? text('p', problem, 'record-hint') : null;
    if (!f) {
      node.replaceChildren(...[head, text('p', !lead.ein ? 'Add their tax ID first. Returns are found by that number, so nobody else’s figures are shown here.' : busy || !known ? 'Reading their tax returns and audits…' : 'Their tax returns have not been read yet.', 'record-hint'), note].filter(Boolean));
      return;
    }
    const years = [...f.years].sort((a, b) => b.period.localeCompare(a.period)), tile = (label, key) => {
      const y = years.find(x => x[key] !== undefined);
      return y && group('finance-tile', text('span', label), text('strong', dollars(y[key])), text('small', 'Year ending ' + short(y.period)));
    };
    const audit = f.audits[0];
    node.replaceChildren(...[head, text('p', f.headline, 'finance-headline'), f.notes.length && el('ul', { className: 'finance-notes' }, ...f.notes.map(n => text('li', n))), note,
      years.length && group('finance-tiles', tile('Revenue', 'revenue'), tile('Expenses', 'expenses'), tile('Net assets', 'netAssets'), audit?.spent ? group('finance-tile', text('span', 'Federal money spent'), text('strong', dollars(audit.spent)), text('small', 'Year ending ' + short(audit.period))) : null),
      chart(years), years.length && table(years),
      f.audits.length && text('h2', 'Federal audits'),
      ...f.audits.map(a => group('finance-audit', group('', text('strong', 'Year ending ' + yearEnding(a.period)), link(a.url, 'Open the audit')),
        text('p', [a.clean === undefined ? '' : a.clean ? 'Clean opinion on the accounts' : 'No clean opinion on the accounts', a.concerns.length ? 'Reported ' + a.concerns.join(', ') : a.clean ? 'no weaknesses reported' : '', a.firm && 'by ' + a.firm].filter(Boolean).join(' · ')),
        a.programs.length && el('ul', { className: 'finance-programs' }, ...a.programs.map(p => el('li', {}, text('span', p.name), text('strong', dollars(p.amount))))))),
      text('p', ['For tax ID ' + f.ein, 'read ' + f.at.slice(0, 10), f.silent.length && 'no answer from ' + f.silent.join(' or ')].filter(Boolean).join(' · ') + '.', 'record-hint'),
      f.sources.length && group('finance-sources', ...f.sources.map(s => link(s.url, s.label)))].filter(Boolean));
  }
  draw();
  return { node, /** Takes what came with the assistant's reply. */ take(next) { known = true; if (busy) return; finances = next ?? null; if (next) problem = ''; draw(); } };
}

/** A picture of a website or a person, kept in the workspace. It is asked for once the page is drawn, and never holds it up. */
export const readPicture = async ask => { return (await updateOrganization({ do: 'picture', ...ask }, 'Picture')).data; };
/** The website as a visitor sees it, beside its address. Pressing it makes it larger. */
export function sitePicture(lead) {
  const node = el('div', { className: 'site-picture', hidden: true });
  let shown = null, asked = 0;
  async function load(again) {
    const site = lead.website ?? '';
    if (!again && shown === site) return;
    shown = site;
    const turn = ++asked;
    if (!site) { node.hidden = true; node.replaceChildren(); return; }
    node.hidden = false;
    node.replaceChildren(text('small', 'Taking a picture of the website…'));
    const reply = await readPicture({ lead: lead.id, ...(again && { again: true }) }).catch(() => null);
    if (turn !== asked) return;
    const p = reply?.picture, retake = el('button', { type: 'button', className: 'textbtn', textContent: p ? 'Retake' : 'Try again', onclick: () => load(true) });
    if (!p) return node.replaceChildren(text('small', reply?.note ?? (reply?.busy ? 'A picture is being taken.' : 'No picture of this website.')), retake);
    const host = new URL(p.source).hostname.replace(/^www\./, ''), image = el('img', { src: p.src, alt: 'Home page of ' + host, width: 640, height: 400 });
    const frame = el('button', { type: 'button', className: 'site-shot', ariaExpanded: 'false', title: 'Make larger or smaller', onclick: () => { frame.ariaExpanded = String(node.classList.toggle('large')); } }, image);
    node.replaceChildren(frame, group('', link(p.source, host), text('small', 'As seen ' + p.at.slice(0, 10)), retake));
  }
  return { node, load };
}
