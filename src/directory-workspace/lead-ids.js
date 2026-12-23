// WHICH RECORDS ARE THIS ORGANIZATION. A popup lays out every entry the registers hold under a name, already sorted into
// organizations (apps/a2a/src/organization-records.ts). The steward picks one organization, and can tick or clear any record.
// One tax ID and one state ID are the main ones. Everything else ticked is kept beside them. Nothing is saved here.
import { el, place, updateOrganization } from './session.js';
import { idKey, otherIds } from '../../sos-lookup-mcp/src/profile/organization-ids';
import { REGISTERS } from '../../sos-lookup-mcp/src/profile/registers';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const group = (className, ...kids) => el('div', { className }, ...kids.filter(Boolean));
const button = (label, onclick, className = 'textbtn') => el('button', { type: 'button', textContent: label, onclick, className });
const stateName = code => Object.values(REGISTERS).find(r => r.state === code)?.name ?? code;
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const COLOR = { good: 'green', lapsed: 'yellow', barred: 'red', unknown: '' };
const kindOf = r => r.kind === 'ein' ? 'Tax ID' : stateName(r.state) + (r.kind === 'business' ? ' state ID' : ' charity registry');

/** Everything on the form that can tell one organization from another. Of an email address only its domain leaves the page. */
export function cluesOf({ name, city, state, website, ein, contacts = [] }) {
  return { name, city, state, website, ein, mail: [...new Set(contacts.map(c => c.email?.split('@')[1]).filter(Boolean))], phones: contacts.map(c => c.phone).filter(Boolean), people: contacts.map(c => c.name).filter(Boolean) };
}
export const readRecords = async clues => (await updateOrganization({ do: 'records', ...clues }, 'Find its records')).data;

/** Keeps the other numbers of a saved lead. They sit beside the record, so this follows its save. */
export const keepIds = async (lead, ids) => (await updateOrganization({ lead, do: 'ids', ids }, 'Keep its other IDs')).data.otherIds;

const hostOf = v => { try { return new URL(/^https?:/i.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const keyOf = v => (v ?? '').toLowerCase().replace(/\b(?:inc|incorporated|corp|corporation|llc|ltd)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Puts what the web search found beside the register groups. One that is already a group adds its website and description to it. */
export function withWeb(found, hits, clues) {
  const groups = found.groups.map(g => ({ ...g })), site = hostOf(clues.website || '');
  for (const [i, o] of hits.entries()) {
    const at = hostOf(o.website || ''), place = [o.city, o.state].filter(Boolean).join(', ');
    const same = groups.find(g => !g.web && (o.ein ? g.ein === o.ein : o.registration ? g.records.some(r => r.number === o.registration.number && r.authority === o.registration.authority) : at && g.website === at || keyOf(g.name) === keyOf(o.name) && (!o.city || g.place.toLowerCase().startsWith(o.city.toLowerCase()))));
    if (same) { same.website ??= at || undefined; same.about ??= o.detail || undefined; continue; }
    const fits = !!site && at === site, twin = at && groups.find(g => g.website === at);
    groups.push({ id: 'web' + i, web: o, name: o.name, place, ein: o.ein ?? undefined, website: at || undefined, about: o.detail || undefined, facts: [o.registration && 'State ID ' + o.registration.number, 'Found in: ' + o.source].filter(Boolean),
      records: [], fits, reasons: fits ? ['Website matches ' + site] : [], ...(twin && { twin: twin.name }) });
  }
  return { ...found, groups: [...groups.filter(g => !g.web), ...groups.filter(g => g.web).sort((a, b) => Number(b.fits) - Number(a.fits) || Number(keyOf(b.name) === keyOf(clues.name)) - Number(keyOf(a.name) === keyOf(clues.name)))] };
}

/** Opens the popup. Resolves to what was picked, or null. `own` is the record being edited, which may hold these numbers already.
 *  With `add` the main button saves a new lead from the choice, and a second one only fills the form. */
export function chooseRecords(found, { clues, held, own, add, opener = document.activeElement } = {}) {
  const { promise, resolve } = Promise.withResolvers();
  const all = found.groups.flatMap(g => g.records.map(r => Object.assign(r, { in: g, at: g.id + '/' + r.id })));
  const picked = new Set(); let ein = '', main = '', by = 'organization', result = null, web = null;
  const choose = g => { picked.clear(); web = g.web ? g : null; for (const r of g.records) picked.add(r.at); ein = g.records.find(r => r.kind === 'ein')?.at ?? ''; main = g.main ? g.id + '/' + g.main : ''; draw(); };
  const blocked = g => g?.web ? !!g.web.known : g?.known && g.known.id !== own;
  const list = group('ids-list'), total = text('p', '', 'ids-total'), take = save => () => { result = { ...outcome(), save }; dialog.close(); }, use = button('Use these records', take(!!add), ''), review = add && button('Review on the form', take(false), 'outline');
  total.setAttribute('role', 'status');
  const groupBy = el('select', { ariaLabel: 'Group records by', onchange: () => { by = groupBy.value; draw(); } }, ...[['organization', 'Organization'], ['state', 'State'], ['place', 'Location'], ['name', 'Name'], ['standing', 'Standing']].map(([value, label]) => el('option', { value, textContent: label })));
  const dialog = el('dialog', { className: 'ids-dialog', ariaLabel: 'Choose its records' },
    group('ids-top', group('', text('h2', (all.length ? 'Which records are “' : 'Which one is “') + (clues?.name || found.groups[0]?.name) + '”?'), text('p', !all.length ? (found.unread ? 'The registers could not be read just now.' : 'No register has an entry under this name.') + ' These are from the IRS list and the web. Open a website to check, then pick one.' : `Read from the IRS list and the registers of ${found.states} states. Pick one organization. Then tick or clear any record.`)), all.length && el('label', {}, 'Group by', groupBy)),
    list, group('ids-foot', total, group('ids-actions', button('Cancel', () => dialog.close(), 'outline'), review, use)));
  dialog.onclose = () => { dialog.remove(); opener?.focus?.({ preventScroll: true }); resolve(result); };

  const row = (r, named) => {
    const on = picked.has(r.at), mine = r.at === ein || r.at === main, label = kindOf(r) + (r.number ? ' ' + r.number : '');
    const box = el('input', { type: 'checkbox', checked: on, ariaLabel: label + (r.status ? ', ' + r.status : '') + ', ' + r.in.name, disabled: !!blocked(r.in), onchange: () => {
      web = null;
      if (box.checked) { picked.add(r.at); if (r.kind === 'ein') ein ||= r.at; if (r.kind === 'business') main ||= r.at; }
      else {
        picked.delete(r.at);
        const next = kind => all.find(x => x.kind === kind && picked.has(x.at))?.at ?? '';
        if (ein === r.at) ein = next('ein'); if (main === r.at) main = next('business');
      }
      draw(r.at); } });
    box.dataset.at = r.at;
    return el('li', { className: 'ids-row' + (on ? ' on' : '') }, el('label', {}, box, group('', text('span', kindOf(r), 'ids-kind'), text('strong', r.number || 'No number given'))),
      group('ids-where', text('span', [named && r.in.name, r.place].filter(Boolean).join(' · ')), r.in.ein && r.how === 'place' && text('small', 'Same name and place')),
      el('span', { className: 'alert-word ' + COLOR[r.ok], textContent: r.status || 'Not stated' }),
      group('ids-end', mine ? text('span', r.kind === 'ein' ? 'Current tax ID' : 'Main state ID', 'ids-main') : on && r.kind !== 'charity' && button(r.kind === 'ein' ? 'Make current' : 'Make main', () => { if (r.kind === 'ein') ein = r.at; else main = r.at; draw(r.at); }),
        r.url && el('a', { href: r.url, textContent: 'Source ↗', target: '_blank', rel: 'noopener noreferrer', ariaLabel: 'Source of ' + label })));
  };
  function card(g) {
    const some = g === web || g.records.some(r => picked.has(r.at)), mine = g === web || some && g.records.every(r => picked.has(r.at)), near = g.near && found.groups.find(x => x.id === g.near);
    const ended = g.records.filter(r => r.ok === 'lapsed').length, states = new Set(g.records.map(r => r.state).filter(Boolean)).size;
    const pick = el('input', { type: 'radio', name: 'ids-organization', checked: g === web || mine && g.records.some(r => r.at === ein || r.at === main), disabled: !!blocked(g), onchange: () => choose(g) });
    pick.dataset.at = g.id;
    return el('section', { className: 'ids-card' + (some ? ' on' : '') }, ...[
      el('label', { className: 'ids-head' }, pick, group('', text('strong', g.name), text('span', [g.place || (g.web && 'No location given'), g.ein ? 'Tax ID ' + g.ein : 'No tax ID found'].filter(Boolean).join(' · ')),
        group('ids-why', ...g.reasons.map(w => text('span', '✓ ' + w, 'alert-word green')), near && text('span', 'Same name and place as the one above. It may be an earlier tax ID.', 'alert-word yellow'),
          g.twin && text('span', 'Same website as ' + g.twin + '. It may be the same organization.', 'alert-word yellow'),
          g.records.length > 0 && text('small', [plural(g.records.length, 'record'), states > 1 && states + ' states', ended && ended + ' ended'].filter(Boolean).join(' · '))))),
      (g.about || g.facts?.length || g.website) && group('ids-about', g.about && text('p', g.about), g.facts?.length && text('small', g.facts.join(' · ')),
        g.website && el('a', { href: 'https://' + g.website + '/', textContent: g.website + ' ↗', target: '_blank', rel: 'noopener noreferrer' })),
      g.web?.known && group('ids-known', text('span', 'A matching name is already in the ' + g.web.known + '. Check that record before adding another lead.')),
      g.known && group('ids-known', text('span', g.known.id === own ? 'This is the record you are on.' : 'Already in the directory as ' + g.known.name + '. '), g.known.id !== own && el('a', { href: place({ organization: g.known.id }), textContent: 'Open it', onclick: () => dialog.close() })),
      g.records.length > 0 && el('details', { open: some || opened.has(g.id), ontoggle: e => e.target.open ? opened.add(g.id) : opened.delete(g.id) }, text('summary', some ? 'Its records' : 'See its records'), el('ul', {}, ...g.records.map(r => row(r))))].filter(Boolean));
  }
  const opened = new Set();
  function draw(at) {
    const top = list.scrollTop;
    const online = found.groups.filter(g => g.web), listed = found.groups.filter(g => !g.web);
    if (by === 'organization') {
      const first = listed.filter(g => g.fits || g.near && found.groups.find(x => x.id === g.near)?.fits || g.records.some(r => picked.has(r.at))), rest = listed.filter(g => !first.includes(g));
      list.replaceChildren(...first.map(card), ...(first.length && rest.length ? [el('details', { className: 'ids-rest', open: opened.has('rest'), ontoggle: e => e.target.className === 'ids-rest' && (e.target.open ? opened.add('rest') : opened.delete('rest')) },
        text('summary', plural(rest.length, 'other organization') + ' with a similar name'), ...rest.map(card))] : rest.map(card)));
    } else {
      const key = { state: r => stateName(r.state) || 'No state given', place: r => r.place || 'No location given', name: r => r.in.name, standing: r => ({ good: 'Active', lapsed: 'Ended or lapsed', barred: 'May not ask for donations', unknown: 'Not stated' })[r.ok] }[by];
      const parts = Map.groupBy(all, key), order = [...parts.keys()].sort((a, b) => parts.get(b).filter(r => picked.has(r.at)).length - parts.get(a).filter(r => picked.has(r.at)).length || a.localeCompare(b));
      list.replaceChildren(...order.map(k => el('section', { className: 'ids-card' }, text('h3', k + ' · ' + parts.get(k).length), el('ul', {}, ...parts.get(k).map(r => row(r, by !== 'name'))))));
    }
    // Found only on the web: in full when there is nothing else to choose from, and folded away beside register entries.
    if (online.length) list.append(...(listed.length ? [el('details', { className: 'ids-rest', open: web || opened.has('web'), ontoggle: e => e.target.className === 'ids-rest' && (e.target.open ? opened.add('web') : opened.delete('web')) },
      text('summary', online.length + ' more' + ' from the web, without a register entry'), ...online.map(card))] : online.map(card)));
    const missed = found.missed.length ? `No answer from ${found.missed.join(', ')}.` : '';
    list.append(text('p', [missed, 'States whose registers only a person can search are not here.', found.more > 0 && plural(found.more, 'more distant match', 'more distant matches') + ' left out. Add a city or website to narrow it.'].filter(Boolean).join(' '), 'ids-note'));
    const chosen = all.filter(r => picked.has(r.at)), tax = chosen.find(r => r.at === ein), state = chosen.find(r => r.at === main), others = chosen.length - Number(!!tax) - Number(!!state);
    total.textContent = web ? [web.name, web.ein && 'Tax ID ' + web.ein].filter(Boolean).join(' · ') : !chosen.length ? 'Pick an organization to start.' : [tax ? 'Tax ID ' + tax.number : 'No tax ID', state && stateName(state.state) + ' ' + state.number, others && plural(others, 'other ID')].filter(Boolean).join(' · ');
    use.disabled = !chosen.length && !web;
    if (review) review.disabled = use.disabled;
    use.textContent = add ? 'Add as a lead' : web || !all.length ? 'Use this organization' : chosen.length > 1 ? `Use these ${chosen.length} records` : 'Use this record';
    list.scrollTop = top;
    if (at) [...list.querySelectorAll('input[type=checkbox]')].find(b => b.dataset.at === at)?.focus({ preventScroll: true });
  }
  function outcome() {
    if (web) { const o = web.web; return { group: web, web: o, name: o.name, city: o.city ?? '', state: o.state ?? '', website: o.website ?? '', ein: o.ein ?? '', registration: o.registration ?? null, others: [] }; }
    const chosen = all.filter(r => picked.has(r.at)), tax = chosen.find(r => r.at === ein), state = chosen.find(r => r.at === main), g = (tax ?? state ?? chosen[0]).in, registration = state ? { authority: state.authority, number: state.number } : null;
    const [city, code] = g.place.split(', ');
    return { group: g, name: g.name, city: code ? city : '', state: code ?? '', website: g.website ? 'https://' + g.website + '/' : '', ein: tax?.number ?? '', registration, tax, main: state, others: otherIds(chosen.filter(r => r !== tax && r !== state).slice(0, 40), { ein: tax?.number, registration }) ?? [] };
  }
  // Start with what the record already holds, or else with the one organization that agrees with the form.
  const numbers = new Set([held?.ein, held?.registration?.number, ...(held?.others ?? []).map(o => o.number)].filter(Boolean)), ours = all.filter(r => numbers.has(r.number));
  const likely = found.groups.filter(g => g.fits && !blocked(g) && (!g.web || !all.length));
  if (ours.length) {
    const g = (ours.find(r => r.number === held.ein) ?? ours[0]).in;
    choose(g);
    for (const r of ours) picked.add(r.at);
    ein = ours.find(r => r.kind === 'ein' && r.number === held.ein)?.at ?? ein;
    main = ours.find(r => r.kind === 'business' && r.number === held.registration?.number)?.at ?? main;
  } else if (likely.length === 1) choose(likely[0]);
  draw();
  (document.querySelector('.directory-workspace') ?? document.body).append(dialog);
  dialog.showModal();
  return promise;
}

/** The other numbers on a record, each with its register and standing. `find` opens the popup. */
export function idsEditor(lead, changed, find) {
  let items = [], original = '[]';
  const list = el('ul', { className: 'ids-held' }), count = text('strong', '');
  const search = find && button('Find related IDs', async () => {
    search.disabled = true; const was = search.textContent; search.textContent = 'Searching…';
    try { await find(search); } finally { search.disabled = false; search.textContent = was; }
  }), says = text('p', '', 'record-hint');
  says.setAttribute('role', 'status');
  const node = el('section', { className: 'ids-editor' }, group('record-heading', count, search), says, list);
  function draw() {
    count.textContent = 'Other registrations and tax IDs' + (items.length ? ' · ' + items.length : '');
    node.hidden = !items.length && !find;
    list.replaceChildren(...items.map(o => el('li', {}, group('', text('span', kindOf(o) + (o.kind === 'ein' ? ' · earlier or other' : ''), 'ids-kind'), o.url ? el('a', { href: o.url, textContent: (o.number || o.name || 'Entry') + ' ↗', target: '_blank', rel: 'noopener noreferrer' }) : text('strong', o.number || o.name)),
      text('span', o.status || 'Not stated', 'ids-status'), el('button', { type: 'button', className: 'textbtn', textContent: '×', ariaLabel: 'Remove ' + kindOf(o) + ' ' + o.number, onclick: () => { items = items.filter(x => x !== o); draw(); changed(); } }))));
  }
  const reset = () => { items = [...lead.otherIds ?? []]; original = JSON.stringify(items); draw(); };
  reset();
  return { node, reset, values: () => items, dirty: () => JSON.stringify(items) !== original, say: words => { says.textContent = words; },
    set(next) { items = [...new Map(next.map(o => [idKey(o), o])).values()]; draw(); changed(); } };
}
