// One person of the people directory: their details on the left, the assistant that gets to know them on the right. Brought over from
// Salt Exchange's person page, without invitations, messages or funder stages. The person belongs to the organization's profile and has
// a people directory ID, which is the only thing about them, with their name, that another system may copy.
import { foldPanel, openPanel } from './panel-fold.js';
import { el, loadingBlock, place, readProfile, recordProfile } from './session.js';
import { updateAssistant } from './update-assistant.js';
import { linkedinProfile, workEmail } from '../../sos-lookup-mcp/src/profile/contact-options';
import { emailLink } from './contact-links.js';
import { personLink, stageBadge, leadPlace } from './organization-page.js';
import { boardRole, CONTACTS, personKey } from '../../sos-lookup-mcp/src/profile/person-record';
import { facePut, hostedPhoto } from './person-photos.js';
import { structureOf } from './structure-read.js';
import { readPicture } from './lead-finances.js';
import { askDirectory } from '../service/directory';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const group = (className, ...kids) => el('div', { className }, ...kids.filter(Boolean));
const button = (label, onclick, className = 'outline') => el('button', { type: 'button', textContent: label, onclick, className });
const day = at => at?.slice(0, 10);
const external = (href, label) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: label + ' ↗' });
const cite = s => /^https:\/\//.test(s.url ?? '') ? external(s.url, [s.label, day(s.observedAt)].filter(Boolean).join(' · ')) : text('span', s.label ?? '');
/** "Board", wherever a person is listed. */
export const personBadges = contact => [contact.board && text('span', 'Board', 'person-tag board')].filter(Boolean);

const SOCIAL = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X']];
const FIELDS = [['name', 'Name', 120, 'text'], ['role', 'Role', 120, 'text'], ['email', 'Work email', 254, 'email'], ['phone', 'Work phone', 40, 'tel'], ['linkedin', 'LinkedIn profile', 160, 'url']];
const memories = new WeakMap();

export async function personPage(root, id, key, view, go, people = place({ view: 'people' })) {
  const shell = el('section', { className: 'lead-workspace person-workspace', ariaLabel: 'Person details' }, loadingBlock('Opening this person…'));
  root.replaceChildren(shell);
  const back = () => el('a', { href: people, className: 'lead-back', textContent: '← Back to people' });
  let lead;
  try { lead = await readProfile(id); }
  catch (error) { if (shell.isConnected) shell.replaceChildren(back(), text('p', error.message, 'empty'), button('Try again', () => personPage(root, id, key, view, go, people))); return; }
  if (!shell.isConnected) return;
  if (!lead) return shell.replaceChildren(back(), text('p', 'This person’s organization is not in the directory.', 'empty'));
  const kept = memories.get(view) ?? new Map();
  memories.set(view, kept);
  const memory = kept.get(id + key) ?? {};
  kept.set(id + key, memory);

  const roster = () => lead.contacts ?? (lead.contact ? [lead.contact] : []);
  let contact = roster().find(c => personKey(c) === key) ?? null, person = null, busy = false;
  // What the directory's own lists say of this person: their duties, and each place that names them.
  let listed = null;
  // Their entry in the people directory: what lists and searches found for reaching them, with where each was found.
  let held = null;
  const title = el('h1', { tabIndex: -1 }), context = group('record-context'), badges = group('person-badges');
  const status = el('p', { className: 'record-status', role: 'status' });
  const save = el('button', { type: 'submit', textContent: 'Save', disabled: true }), discard = button('Discard', () => { fill(); sync(); });
  const inputs = Object.fromEntries(FIELDS.map(([k, , maxLength, type]) => [k, el('input', { name: 'person-' + k, type, maxLength, autocomplete: 'off', oninput: () => sync() })]));
  inputs.board = el('input', { type: 'checkbox', name: 'person-board', onchange: () => sync() });

  const listing = text('small', '', 'record-hint'), directoryId = text('p', '', 'record-hint directory-id');
  const actions = el('section', { className: 'person-reach', ariaLabel: 'Get in touch' });
  const about = group('person-about');
  const photo = group('person-photo'), choose = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true, ariaLabel: 'Photo of this person', onchange: () => { const f = choose.files[0]; choose.value = ''; if (f) void setPhoto(f); } });
  let pictured = '';
  function drawPhoto(p, words = '') {
    const from = p?.source && /^https:/.test(p.source) ? external(p.source, 'From their website') : text('small', p ? 'Added by a steward' : words || 'No photo yet. I look for one on the organization’s own pages.');
    photo.replaceChildren(...[p && el('img', { src: p.src, alt: 'Photo of ' + (shown().name || 'this person'), width: 84, height: 84 }),
      group('', from, p?.people ? text('small', p.people === 1 ? '1 person in this photo' : p.people + ' people in this photo. Check which one is them.') : '', p && words ? text('small', words) : '', button(p ? 'Change photo' : 'Add photo', () => choose.click(), 'textbtn'), p ? button('Remove photo', () => void setPhoto(null), 'textbtn') : '', choose)].filter(Boolean));
  }
  /** Made small in the browser, so the original never leaves this device. */
  async function shrink(file) {
    const image = await createImageBitmap(file), scale = Math.min(1, 320 / Math.min(image.width, image.height)), canvas = el('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return { type: 'image/jpeg', data: canvas.toDataURL('image/jpeg', .82).split(',')[1] };
  }
  async function setPhoto(file) {
    drawPhoto(null, file ? 'Saving the photo…' : 'Removing the photo…');
    try { const { picture } = await readPicture({ lead: id, person: key, image: file && await shrink(file) }); drawPhoto(picture); facePut(id, key, picture); }
    catch (error) { drawPhoto(null, 'That did not work: ' + error.message); }
  }
  /** Only someone saved on the record has a photo here. */
  async function loadPhoto() {
    if (!contact) { const src = await hostedPhoto(id, key); if (!contact) { photo.hidden = !src; if (src) photo.replaceChildren(el('img', { src, alt: 'Photo of ' + (shown().name || 'this person'), width: 84, height: 84, referrerPolicy: 'no-referrer', onerror: () => { photo.hidden = true; } }), group('', text('small', 'Shown from the page that names them.'))); } return; }
    photo.hidden = false;
    if (!contact || pictured === key) return;
    pictured = key;
    drawPhoto(null);
    const reply = await readPicture({ lead: id, person: key }).catch(() => null);
    drawPhoto(reply?.picture);
    if (reply?.picture) facePut(id, key, reply.picture);
  }
  const form = el('form', { className: 'record-fields', noValidate: false },
    text('h2', 'Person'), photo, group('record-contact', ...FIELDS.slice(0, 2).map(field)), group('record-contact', ...FIELDS.slice(2, 4).map(field)), field(FIELDS[4]),
    group('person-tags-form', el('label', { className: 'person-check' }, inputs.board, text('span', 'Board member'))), listing, directoryId);
  function field([k, caption]) { return el('label', {}, caption, inputs[k]); }
  const details = group('record-editor', form, actions, about), tabs = group('record-tabs');
  const value = k => k === 'board' ? inputs.board.checked : inputs[k].value.trim();
  // What the form was last filled with. Typing is measured against it, so a newer read never looks like typing.
  let filled = {};
  const saved = k => filled[k];
  /** The record's own contact, or what research says about someone not saved yet. */
  // Before anyone saves them, the form shows what the directory holds: the title the church gives them, and any email, phone and LinkedIn found.
  const found = () => Object.fromEntries(['email', 'phone', 'linkedin'].filter(k => held?.[k]).map(k => [k, held[k]]));
  const shown = () => contact ?? person?.contact ?? (listed ? { name: listed.name, ...(listed.role && { role: listed.role }), ...found() } : {});
  const dirty = () => Object.keys(inputs).some(k => value(k) !== saved(k));
  function fill() {
    const c = shown();
    filled = { ...Object.fromEntries(FIELDS.map(([k]) => [k, c[k] ?? ''])), board: !!c.board || !contact && !!(person?.board || listed?.board) };
    for (const k of Object.keys(inputs)) if (k === 'board') inputs.board.checked = saved(k); else inputs[k].value = saved(k);
  }
  function say(words, problem = false) { status.textContent = words; status.classList.toggle('problem', problem); }

  function sync() {
    const c = shown(), edited = dirty(), b = c.board;
    title.textContent = title.title = c.name || c.email || 'Unnamed contact';
    document.title = title.textContent + ' · MyOrgWallet';
    badges.replaceChildren(...personBadges({ ...c, ...(filled.board && { board: c.board ?? {} }) }), ...(contact ? [] : [text('span', lead.personIds?.[key] ? 'In the directory · Not confirmed' : 'From research · Not saved', 'person-tag')]));
    listing.textContent = b ? ['Listed on the board', b.source && 'by ' + b.source, b.reported && 'as of ' + b.reported].filter(Boolean).join(' ') + '.' : '';
    const pid = lead.personIds?.[key];
    directoryId.replaceChildren(...(pid ? ['People directory ID · ', el('code', { textContent: pid })] : [contact ? '' : 'Gets a people directory ID when saved.']));
    for (const k of Object.keys(inputs)) inputs[k].classList.toggle('staged', value(k) !== saved(k));
    save.disabled = busy || contact && !edited || !['name', 'email', 'phone', 'linkedin'].some(value);
    save.textContent = contact ? 'Save' : 'Save to contacts';
    discard.hidden = !edited;
    discard.disabled = busy;
    if (edited && !busy) say('Unsaved changes');
    else if (status.textContent === 'Unsaved changes') say('');
    drawActions(edited);
  }

  /** Writes this one person on the newest version, and nothing else on the record. `null` takes them off it. */
  async function write(next) {
    const send = async () => {
      const list = roster(), at = list.findIndex(c => personKey(c) === key);
      if (at < 0 && list.length >= CONTACTS) throw Error('This record already has ' + CONTACTS + ' contacts. Remove one first.');
      const contacts = (next === null ? list.filter((_, i) => i !== at) : at < 0 ? [...list, next] : list.map((c, i) => i === at ? next : c))
        .map(c => ({ ...c, board: c.board ?? null, key: c.key ?? null }));
      return recordProfile({ candidate: id, version: lead.updatedAt, contact: contacts[0] ?? null, contacts });
    };
    const before = JSON.stringify(contact), version = lead.updatedAt;
    let receipt;
    try { receipt = await send(); }
    catch (error) {
      // Someone saved the record since it was read. Go on when they left this person alone.
      const fresh = await readProfile(id);
      if (!fresh || fresh.updatedAt === version || JSON.stringify((fresh.contacts ?? []).find(c => personKey(c) === key) ?? null) !== before) throw error;
      lead = fresh;
      receipt = await send();
    }
    return receipt;
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || save.disabled) return;
    const held = shown(), next = { ...held, name: value('name'), email: value('email'), phone: value('phone') };
    for (const k of ['role', 'linkedin']) if (value(k)) next[k] = value(k); else delete next[k];
    if (value('board')) next.board = held.board ?? (boardRole(held.role) ? board() : {}); else delete next.board;
    delete next.funder;
    // A corrected name keeps this page and its discussion.
    if (personKey({ ...next, key: held.key }) !== key) next.key = key;
    busy = true;
    say('Saving…');
    sync();
    try {
      const row = await write(next);
      if (row) absorb(row, true);
      busy = false;
      say('Saved');
      sync();
      assistant.refresh();
    } catch (error) { busy = false; say(error.message, true); sync(); }
  };
  save.setAttribute('form', form.id = 'person-form');
  /** Where a source lists a person not saved yet. */
  const board = () => { const s = person?.sources?.[0]; return s ? { source: s.label.slice(0, 160), url: s.url, ...(s.observedAt && { reported: day(s.observedAt) }) } : {}; };

  function reach(c, links) {
    const email = c.email?.toLowerCase(), phone = (c.phone ?? '').replace(/[ ().-]/g, '');
    if (email && workEmail(email)) links.append(emailLink(c));
    const ext = /^(\+?\d{7,15})x(\d{1,6})$/.exec(phone);
    if (ext || /^\+?\d{7,15}$/.test(phone)) links.append(el('a', { href: 'tel:' + (ext ? ext[1] + ';ext=' + ext[2] : phone), textContent: c.phone }));
    if (linkedinProfile(c.linkedin ?? '')) links.append(external(c.linkedin, 'LinkedIn'));
    if (c.office && workEmail(c.office)) links.append(group('', text('small', 'Church office'), emailLink({ email: c.office })));
  }
  function drawActions() {
    const c = contact, h = held ?? {}, from = h.from ?? {};
    actions.replaceChildren(text('h2', 'Contact'));
    const links = group('saved-contact');
    if (c) reach(c, links);
    if (c && h.office && workEmail(h.office)) links.append(group('', text('small', 'Church office'), emailLink({ email: h.office })));
    for (const [k, label] of SOCIAL) if (/^https:\/\//.test(h[k] ?? '')) links.append(external(h[k], label));
    const found = group('saved-contact');
    if (!c) reach(h, found);
    const notes = ['email', 'phone', 'linkedin', ...SOCIAL.map(([k]) => k)].filter(k => h[k] && /^https:\/\//.test(from[k] ?? '')).map(k => external(from[k], 'Where the ' + (k === 'email' ? 'email' : k === 'phone' ? 'phone number' : (SOCIAL.find(s => s[0] === k)?.[1] ?? 'LinkedIn') + ' profile') + ' was found'));
    actions.append(...[links.childElementCount ? links : '', found.childElementCount ? group('', text('small', 'Found in public lists and searches. Not confirmed.', 'record-hint'), found) : '',
      notes.length ? group('person-found-at', ...notes) : '',
      !links.childElementCount && !found.childElementCount ? text('p', c ? 'No way to reach them is on the record yet. The assistant can look.' : 'Save this person first.', 'record-hint') : '',
      text('p', 'Kept for MyOrgWallet stewards. Other systems receive the name and people directory ID only.', 'record-hint')].filter(Boolean));
  }
  async function act(words, work) {
    busy = true;
    say(words);
    sync();
    let done = '', failed = false;
    try { done = await work(); } catch (error) { done = error.message; failed = true; }
    busy = false;
    sync();
    say(done || '', failed);
  }
  void structureOf(id).then(s => { listed = s?.people.find(p => p.key === key) ?? null; if (listed && shell.isConnected) { if (!contact && !person?.contact && !dirty()) fill(); sync(); drawAbout(); void loadPhoto();
    if (listed.id) void askDirectory({ action: 'people', id: listed.id }).then(r => { held = r?.people?.[0] ?? null; if (!shell.isConnected) return; if (!contact && !person?.contact && !dirty()) { fill(); sync(); } drawActions(); }).catch(() => {}); } }).catch(() => {});
  function drawAbout() {
    const p = person, name = shown().name || '';
    const section = (heading, ...rows) => rows.length ? el('section', { className: 'person-section', ariaLabel: heading }, text('h2', heading), ...rows) : '';
    about.replaceChildren(...[
      section('What they do', ...(listed?.duties ? [group('person-fact', text('p', listed.duties), listed.url ? external(listed.url, listed.source || 'Source') : text('small', listed.source || ''))] : [])),
      section('What public pages say', ...(p?.facts ?? []).map(f => group('person-fact', text('p', f.text), cite(f)))),
      section('Where they are named', ...(listed?.found ?? []).map(f => group('person-fact', text('span', f.role || 'Title not given'), f.note ? text('small', f.note) : '', f.url ? external(f.url, f.source) : text('small', f.source))), ...(p?.sources ?? []).map(s => group('person-fact', cite(s)))),
      section('Other organizations', ...(p?.also ?? []).map(o => group('person-fact', el('a', { href: personLink(o.lead, o.key), textContent: o.organization }), text('span', [o.role, o.board && 'Board'].filter(Boolean).join(' · ')), text('small', o.sure ? 'The same person' : 'Same name only. Check it is the same person.')))),
      contact && group('person-remove', button('Remove from ' + lead.name, () => {
        if (!confirm('Remove ' + (name || 'this contact') + ' from ' + lead.name + '’s contacts?')) return;
        act('Removing…', async () => { await write(null); go(people); });
      }, 'textbtn')),
    ].filter(Boolean));
  }
  /** Draws a newly read or saved record. Typing that has not been saved stays. */
  function absorb(row, all = false) {
    const typed = all ? [] : Object.keys(inputs).filter(k => value(k) !== saved(k)).map(k => [k, value(k)]);
    row.personIds ??= lead.personIds;
    lead = row;
    contact = roster().find(c => personKey(c) === key) ?? null;
    void loadPhoto();
    if (person) person.contact = contact ?? person.contact;
    fill();
    for (const [k, v] of typed) if (k === 'board') inputs.board.checked = v; else inputs[k].value = v;
    sync();
    drawAbout();
  }
  function showTab(name) {
    panes.dataset.panel = name;
    for (const b of tabs.querySelectorAll('[data-panel]')) b.setAttribute('aria-pressed', String(b.dataset.panel === name));
  }
  const assistant = updateAssistant({
    lead, person: key, memory, archetype: 'directory',
    onLead(row, labels, data) {
      // Other organizations come with the first read only.
      if (data?.person) person = { ...data.person, also: data.log ? data.person.also : person?.also ?? [] };
      if (data?.personIds) row.personIds = data.personIds;
      absorb(row);
      if (labels) { say('Saved'); form.classList.remove('just-saved'); requestAnimationFrame(() => form.classList.add('just-saved')); }
    },
    onStage: () => personPage(root, id, key, view, go, people),
    onShow: () => { showTab('Details'); form.scrollIntoView({ block: 'nearest' }); },
    blocked: () => busy ? 'Wait for the save on the left to finish, then try again.' : contact && dirty() ? 'You have unsaved changes on the left. Save or discard them first.' : '',
    extras: () => [],
  });
  const panes = group('record-panes', details, tabs, assistant.node);
  for (const name of ['Details', 'Assistant']) { const b = button(name, () => { openPanel(panes); showTab(name); }, ''); b.dataset.panel = name; tabs.append(b); }
  foldPanel(panes, tabs);
  context.append(back(), stageBadge(lead));
  shell.replaceChildren(group('record-head', group('record-title', context, title,
    group('person-of', el('a', { href: place({ organization: id, section: 'contacts' }), textContent: lead.name, title: 'Open the organization' }), text('span', leadPlace(lead)), badges)),
  group('record-actions', discard, save)), status, panes);
  showTab('Assistant');
  fill();
  sync();
  drawAbout();
  title.focus({ preventScroll: true });
  assistant.start();
}
