// One row per field of the record: what is on file, what was found, and where. A steward ticks what to keep and saves it
// in one step. The editor decides what may be staged (previewResearch); nothing here writes.
import { account, el } from './session.js';
import { readProfileText } from '../../sos-lookup-mcp/src/profile/profile-text';
import { registerName } from '../../sos-lookup-mcp/src/profile/registers';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const ORDER = ['mission', 'website', 'city', 'state', 'topics', 'ein', 'registration', 'name'];
const LABELS = { mission: 'Mission', website: 'Website', city: 'City', state: 'State', topics: 'Topics', ein: 'EIN', registration: 'State registration', name: 'Legal name' };
const DIFFERENT = 'Different value on file', DISAGREE = 'Sources disagree';
const choosable = reason => !reason || reason === DIFFERENT || reason === DISAGREE;
const shown = (field, value) => field === 'registration' ? registerName(value) : value;

/** @param items rows from the report or the pasted text · refs(item) → the citation node */
export function recordUpdate({ lead, report, items, refs, options, title, missing = true }) {
  const rank = item => item.field ? ORDER.indexOf(item.field) : item.site ? 10 : 20;
  const rows = [...items].sort((a, b) => rank(a) - rank(b)).map(item => {
    const name = item.field ? LABELS[item.field] : item.label;
    const check = el('input', { type: 'checkbox', ariaLabel: name, onchange: () => {
      row.touched = true;
      // Two sources may offer the same field. Only one value can be saved.
      if (check.checked && item.field) for (const other of rows) if (other !== row && other.item.field === item.field) { other.check.checked = false; other.touched = true; }
      panel.sync();
    } });
    const current = text('span', '', 'update-current'), state = text('small', '');
    const node = el('div', { className: 'update-row', role: 'group', ariaLabel: name }, el('label', {}, check, text('strong', name)), current,
      el('div', { className: 'update-found' }, text('span', item.field ? shown(item.field, item.value) : [item.value, item.person?.note].filter(Boolean).join(' · ')), refs(item), state));
    const row = { item, check, current, state, node, touched: false };
    return row;
  });
  const heading = text('strong', ''), gaps = text('p', '', 'dossier-hint'), note = text('p', '', 'dossier-hint');
  const chosen = () => rows.filter(r => r.check.checked && !r.check.disabled);
  const apply = save => {
    panel.sync();
    const picked = chosen();
    if (picked.length) options.stageResearch(report, picked.map(({ item }) => ({ ...item, replace: true })), { save });
  };
  const save = el('button', { type: 'button', onclick: () => apply(true) });
  const draft = el('button', { type: 'button', className: 'outline', textContent: 'Edit first', onclick: () => apply(false) });
  const panel = el('section', { className: 'dossier-review record-update', ariaLabel: title }, heading,
    ...(rows.length ? [el('div', { className: 'update-row update-head', ariaHidden: 'true' }, text('span', 'Field'), text('span', 'On the record'), text('span', 'Found')), ...rows.map(r => r.node),
      el('div', { className: 'dossier-row update-actions' }, save, draft), note] : []), gaps);
  panel.sync = () => {
    const reasons = options.previewResearch(report, rows.map(r => r.item));
    const draftOpen = options.hasEdits();
    rows.forEach((row, i) => {
      const { item, check, current, state } = row, reason = item.hold || reasons[i];
      check.disabled = !choosable(reason);
      if (check.disabled) check.checked = false;
      // New details are ticked. A value already on file, a legal name and an uncertain person wait for a decision.
      else if (!row.touched) check.checked = !reason && item.field !== 'name' && !item.ask;
      const now = item.field ? options.valueOf(item.field) : '';
      current.textContent = now ? shown(item.field, now) : reason === 'In form' || item.hold ? 'Same' : item.field ? 'Empty' : 'Not listed';
      current.classList.toggle('blank', !now && reason !== 'In form' && !item.hold);
      state.textContent = reason === 'In form' ? 'Already on the record' : reason === DIFFERENT ? item.field === 'topics' ? 'Adds to the topics on file' : 'Tick to replace what is on file' :
        reason === DISAGREE ? 'Sources disagree · Choose one' : reason || item.ask || '';
      row.node.classList.toggle('done', reason === 'In form');
    });
    const count = chosen().length, open = rows.filter(r => !r.check.disabled).length;
    heading.textContent = open ? title : rows.length ? 'Everything found is already on the record' : 'Nothing found to add';
    save.textContent = (draftOpen ? 'Add to my unsaved edits' : 'Update record') + ' · ' + count;
    save.disabled = !count;
    save.hidden = draft.hidden = !open;
    draft.hidden ||= draftOpen;
    draft.disabled = !count;
    note.textContent = !open ? '' : draftOpen ? 'You have unsaved edits. These are added to them, and nothing is saved until you choose Save changes.' : 'Saves the ticked rows to this record now, with their sources.';
    const none = ORDER.filter(f => f !== 'name' && !options.valueOf(f) && !rows.some(r => r.item.field === f));
    gaps.textContent = missing && none.length ? 'Still empty, and not found: ' + none.map(f => LABELS[f].replace(/^(?!EIN)./, c => c.toLowerCase())).join(', ') + '.' : '';
  };
  panel.sync();
  return panel;
}

/** A box for whatever the steward already has on the organization. It fills the same rows. The text stays in this tab. */
export function pasteProfile({ lead, options, open }) {
  const kept = (options.drafts.pasted ??= {});
  const held = kept[lead.id] ??= { text: '', read: '' };
  const area = el('textarea', { rows: 5, maxLength: 40000, value: held.text, ariaLabel: 'Text about this organization',
    placeholder: 'Paste a profile, an email or a page about ' + lead.name, oninput: () => { held.text = area.value; } });
  const status = el('p', { role: 'status', className: 'dossier-hint' }), result = el('div', { className: 'update-result' });
  const panel = el('details', { className: 'record-paste', open: open || !!held.read }, text('summary', 'Add details from text you have'),
    text('p', 'An answer from ChatGPT, an email or a web page. It is read in this browser, and only what you tick is saved.', 'dossier-hint'),
    area, el('div', { className: 'dossier-row' }, el('button', { type: 'button', textContent: 'Find details in this text', onclick: () => {
      if (!area.value.trim()) { status.textContent = 'Paste some text first.'; return area.focus(); }
      held.read = area.value;
      draw();
    } })), status, result);
  let review;
  function draw() {
    const found = readProfileText(held.read, lead.name);
    const source = { id: 'pasted', label: 'Text pasted by ' + (account?.label || 'a steward'), url: '', observedAt: new Date().toISOString(), outcome: 'ok' };
    const unsure = found.mentions ? '' : 'The text does not name ' + lead.name;
    const base = { source, refs: ['pasted'], ...(unsure && { ask: unsure }) };
    const items = [...found.fields.map(({ field, value }) => {
      const current = options.valueOf(field);
      const topics = field === 'topics' && [...new Set([...current.split(','), ...value.split(',')].map(t => t.trim().toLowerCase()).filter(Boolean))].join(', ');
      return { ...base, field, label: LABELS[field], value: topics || value, current, ...(field === 'registration' && lead.organization && { hold: 'The organization confirms its own registration' }) };
    }), ...found.sites.map(site => ({ ...base, site: { ...site, source, refs: ['pasted'] }, label: site.platform, value: site.url })),
    ...found.people.map(person => ({ ...base, person: { ...person, organization: lead.name }, label: person.name || 'Organization office',
      value: [person.name && person.role, person.email, person.phone, person.linkedin].filter(Boolean).join(' · ') || 'Role not stated', ...(options.onRecordAs(person.name) && { hold: options.onRecordAs(person.name) }) }))];
    status.textContent = !items.length ? 'No details were recognised. Use lines such as “Website: example.org” or “Executive Director: Full Name”, or type them into the record.' : unsure ? unsure + '. Check that it is about this organization.' : '';
    review = items.length ? recordUpdate({ lead, report: { id: 'pasted', pasted: true, sources: [source] }, items, options, missing: false, title: 'Found in your text', refs: () => text('small', 'From your text', 'dossier-hint') }) : null;
    result.replaceChildren(...(review ? [review] : []));
  }
  // Drawn once the editor is ready to say what may be staged.
  panel.syncReview = () => { if (held.read && !review) draw(); review?.sync(); };
  return panel;
}
