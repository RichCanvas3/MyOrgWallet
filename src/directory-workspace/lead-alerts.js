// What a funder would ask about, on its own tab. The tab itself carries the colour of the worst alert. The checks are read by the
// assistant (apps/a2a/src/update-checks.ts) and the rules are in packages/authority/organization-alerts.ts. Nothing is decided here.
import { el, place, updateOrganization } from './session.js';
import { ALERT_GROUPS } from '../../sos-lookup-mcp/src/profile/organization-alerts';
import { REGISTERS } from '../../sos-lookup-mcp/src/profile/registers';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const group = (className, ...kids) => el('div', { className }, ...kids.filter(Boolean));
const link = (href, label) => el('a', { href, textContent: label + ' ↗', target: '_blank', rel: 'noopener noreferrer' });
const stateName = code => Object.values(REGISTERS).find(r => r.state === code)?.name ?? code;
const WORD = { red: 'Red', yellow: 'Yellow', green: 'Green' }, MARK = { red: '!', yellow: '!', green: '✓' };
const STANDING = { good: ['In good standing', 'green'], lapsed: ['Lapsed', 'yellow'], barred: ['May not ask for donations', 'red'], unknown: ['Not stated', ''] };
const counts = a => ['red', 'yellow'].map(l => [l, a.items.filter(i => i.level === l).length]).filter(([, n]) => n);

/** @param onRead draws what the assistant should know once the checks were made again here. @param paint colours the tab. */
export function leadAlerts(lead, { onRead, paint } = {}) {
  const node = group('record-section alerts');
  let alerts = null, busy = false, problem = '';
  async function read(again = true) {
    if (busy) return;
    busy = true; problem = ''; draw();
    try {
      // Their returns come first, since most alerts about money need them.
      if (!again && !lead.alerts?.at) await updateOrganization({ lead: lead.id, do: 'finance' }, 'Read their finances').catch(() => {});
      const { data } = await updateOrganization({ lead: lead.id, do: 'checks', ...(again && { again: true }) }, 'Check for alerts');
      if (data.busy) problem = 'These checks are already running. They will appear here.';
      else if (data.alerts) { alerts = data.alerts; if (again && !data.ran) problem = data.note ?? ''; }
      onRead?.();
    } catch (error) { problem = error.message; }
    busy = false; draw();
  }
  const item = a => el('li', { className: 'alert-item ' + a.level }, el('span', { className: 'alert-mark ' + a.level, textContent: MARK[a.level], ariaHidden: 'true' }),
    group('alert-said', group('alert-head', text('strong', a.title), text('span', WORD[a.level], 'alert-word ' + a.level)), text('p', a.detail), a.ask && el('p', { className: 'alert-ask' }, text('span', 'Ask: '), a.ask),
      a.sources.length && group('alert-sources', ...a.sources.map(s => link(s.url, s.label)))));
  function registers(list) {
    if (!list.length) return null;
    return el('div', { className: 'alert-scroll', tabIndex: 0, role: 'region', ariaLabel: 'Standing by state' }, el('table', { className: 'alert-table' },
      el('thead', {}, el('tr', {}, ...['State', 'Register', 'Its word'].map(h => el('th', { scope: 'col', textContent: h })))),
      el('tbody', {}, ...list.map(s => { const [word, level] = STANDING[s.ok]; return el('tr', {}, el('th', { scope: 'row', textContent: stateName(s.state) + (s.home ? ' · home' : '') }),
        el('td', {}, link(s.url, s.kind === 'charity' ? 'Charity registry' : 'Business register'), text('small', [s.number, s.how === 'place' && 'matched by name and place'].filter(Boolean).join(' · '))),
        el('td', {}, el('span', { className: 'alert-word ' + level, textContent: s.status || word, title: word }))); }))));
  }
  function draw() {
    const a = alerts, level = a?.level ?? '';
    paint?.({ level, counts: a ? counts(a) : [] });
    const again = el('button', { type: 'button', className: 'outline', disabled: busy, textContent: busy ? 'Checking…' : a?.at ? 'Check again' : 'Check now', onclick: () => read() });
    const head = group('record-heading', text('h2', 'Alerts'), ...(lead.ein ? [again] : [])), note = problem ? text('p', problem, 'record-hint') : null;
    const tally = a && counts(a).map(([l, n]) => `${n} ${l}`).join(' and ');
    const sum = !lead.ein && !a?.items.length ? 'Add their tax ID first. They are checked by that number, so nobody else’s record is held against them.' : !a ? 'Checking registers, finances and governance…'
      : a.items.length ? a.items.length === 1 ? `${tally} alert: ${a.items[0].title}` : `${tally} alerts to ask about before funding them.` : level === 'green' ? 'Nothing stood out in these checks.' : a.at ? 'No alerts so far, but not every check could be read.' : 'The checks have not been made yet.';
    node.replaceChildren(...[head, el('p', { className: 'alert-sum ' + level, role: 'status' }, text('strong', sum)), note,
      a?.items.length && text('p', 'An alert is a question for the organization. It is not a finding of wrongdoing.', 'record-hint'),
      // A kind of alert this page does not know yet is still shown: none may be counted and left out.
      ...[...new Set([...ALERT_GROUPS, ...(a?.items ?? []).map(i => i.group)])].flatMap(g => { const all = a?.items.filter(i => i.group === g) ?? []; return all.length ? [text('h3', g), el('ul', { className: 'alert-list' }, ...all.map(item))] : []; }),
      a?.standings.length && text('h3', 'What each register says'), a && registers(a.standings),
      a?.passed.length && text('h3', 'Checked, nothing to ask'), a?.passed.length && el('ul', { className: 'alert-passed' }, ...a.passed.map(p => el('li', {}, el('span', { className: 'alert-mark green', textContent: '✓', ariaHidden: 'true' }), p))),
      a?.at && text('h3', 'Not checked here'), a?.at && el('ul', { className: 'alert-open' }, ...a.unread.map(u => text('li', `No answer from ${u}`)),
        el('li', {}, link('https://sam.gov/search/?index=ex', 'Federal exclusion list (SAM.gov)'), ' Groups barred from federal money. Search it by name.'),
        text('li', 'States whose registers only a person can search.')),
      a?.at && text('p', `For tax ID ${lead.ein || 'none'} · checked ${a.at.slice(0, 10)}.`, 'record-hint')].filter(Boolean));
  }
  draw();
  return { node, /** Shows what is kept, and makes the checks when there are none yet. */ load: () => lead.ein && read(false),
    /** The few words a list shows. */ summary: () => alerts && { ...(alerts.level && { level: alerts.level }), red: alerts.items.filter(i => i.level === 'red').length, yellow: alerts.items.filter(i => i.level === 'yellow').length, top: alerts.items.slice(0, 2).map(i => i.title), ...(alerts.at && { at: alerts.at }) }, /** Takes what came with the assistant's reply. */ take(next) { if (busy || !next) return; alerts = next; problem = ''; draw(); } };
}
/** The tab wears the colour, and says it in words too. */
export function paintAlerts(tab, { level, counts: list }) {
  tab.className = 'alert-tab ' + level;
  const n = list.reduce((sum, [, c]) => sum + c, 0);
  tab.replaceChildren(el('span', { className: 'alert-dot', ariaHidden: 'true', textContent: n || (level === 'green' ? '✓' : '') }), 'Alerts');
  tab.ariaLabel = 'Alerts' + (list.length ? ', ' + list.map(([l, c]) => `${c} ${l}`).join(', ') : level === 'green' ? ', green' : ', not complete');
}

/** The alerts of one lead in a few words, for a list. `alerts` is the vault's summary; pressing it opens all of them. */
export function alertButton(lead, { opened } = {}) {
  const pill = el('button', { type: 'button', onclick: () => openAlerts(lead, next => { lead.alerts = next; paint(); opened?.(next); }) });
  function paint() {
    const a = lead.alerts, total = [['red', a?.red], ['yellow', a?.yellow]].filter(([, n]) => n);
    const word = total.length ? total.map(([l, n]) => n + ' ' + l).join(' · ') : a?.level === 'green' ? 'No alerts' : a?.at ? 'None so far' : 'Not checked';
    const level = a?.red ? 'red' : a?.yellow ? 'yellow' : a?.level === 'green' ? 'green' : '', says = a?.top?.[0] ?? (a?.at ? a.level === 'green' ? 'Every check answered' : 'Some checks did not answer' : lead.ein ? 'Open to check them' : 'Needs a tax ID');
    pill.className = 'alert-pill ' + level;
    pill.title = a?.top?.join(' · ') || says;
    pill.ariaLabel = `Alerts for ${lead.name}: ${word}. ${says}`;
    pill.replaceChildren(text('span', word, 'alert-word ' + level), text('small', says));
  }
  paint();
  return pill;
}
function openAlerts(lead, changed) {
  const opener = document.activeElement, dialog = el('dialog', { className: 'alerts-dialog', ariaLabel: 'Alerts for ' + lead.name });
  const all = leadAlerts(lead, { onRead: () => {}, paint: () => {} }), details = place({ organization: lead.id, section: 'alerts' });
  dialog.append(group('alerts-top', text('h2', lead.name), el('button', { type: 'button', className: 'textbtn', textContent: 'Close', onclick: () => dialog.close() })), group('alerts-body', all.node),
    group('alerts-foot', el('a', { href: details, textContent: 'Open its details', onclick: () => dialog.close() })));
  dialog.onclose = () => { const next = all.summary(); if (next) changed(next); dialog.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  (document.querySelector('.directory-workspace') ?? document.body).append(dialog);
  dialog.showModal();
  all.load();
}
