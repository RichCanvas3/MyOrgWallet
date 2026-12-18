// One organization of the directory: its details on the left, the assistant and the full report beside them. Brought over from Salt
// Exchange's lead workspace, without stages, outreach, invitations or campaigns. The directory has one list.
import { el, loadingBlock, place, updateOrganization, readProfile, recordProfile } from './session.js';
import { duplicatesPanel, mergedNotice } from './merge-panel.js';
import { organizationParts } from './organization-parts.js';
import { contactOptions, linkedinProfile, workEmail } from '../../sos-lookup-mcp/src/profile/contact-options';
import { personFace, setFace } from './person-photos.js';
import { emailLink } from './contact-links.js';
import { leadDossier, identifierConflict } from './lead-dossier.js';
import { updateAssistant } from './update-assistant.js';
import { leadFinances, sitePicture } from './lead-finances.js';
import { leadAlerts, paintAlerts } from './lead-alerts.js';
import { structureOf } from './structure-read.js';
import { askDirectory } from '../service/directory';
import { structurePanels, structureView } from './structure-views.js';
import { foldPanel, openPanel } from './panel-fold.js';
import { chooseRecords, cluesOf, idsEditor, keepIds, readRecords } from './lead-ids.js';
import { canonical, siteEditor } from './lead-sites.js';
import { boardRole, CONTACTS, personKey } from '../../sos-lookup-mcp/src/profile/person-record';
import { endedAs } from '../../sos-lookup-mcp/src/profile/organization-research';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const button = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
const back = () => el('a', { href: place(), className: 'lead-back', textContent: '← Back to the directory' });
/** The tabs: [key, label, panel]. A Details tab opens a section of the record; the others open a view of it. Assistant shows only on a phone. */
const TABS = [['organization', 'Overview', 'Details'], ['contacts', 'People', 'Details'], ['Graph', 'Connections', 'Graph'], ['financials', 'Financials', 'Details'],
  ['notes', 'Sources & notes', 'Details'], ['alerts', 'Alerts', 'Details'], ['Assistant', 'Assistant', 'Assistant']];
const topics = value => [...new Set(value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean))];
let thread, drafts;

// Keep the actual editor while its submission is in flight, so an interrupted
// save can return to the original version, contacts, citations and section.
// Nothing is persisted, and drafts never cross actors or portal roles.
const submissions = new Map();
const editorKey = (view, id) => JSON.stringify([view.actor, id]);
const warnOnExit = event => { event.preventDefault(); event.returnValue = true; };
function forgetSubmission(key) {
  submissions.delete(key);
  if (!submissions.size) window.removeEventListener('beforeunload', warnOnExit);
}
/** How a closed organization ended, such as "Dissolved". The directory keeps these. */
export const endedAside = lead => lead.status === 'Closed' ? lead.ended || endedAs(lead) || 'Closed' : '';
export function stageBadge(lead) {
  const ended = endedAside(lead);
  return ended ? text('span', ended, 'stage-pill stage-set-aside') : '';
}
export const personLink = (lead, key) => place({ organization: lead, person: key });
export const leadPlace = lead => [lead.city, lead.state].filter(Boolean).join(', ');

export function savedContactActions(lead, openResearch, organization = lead, pictured = false) {
  const node = el('div', { className: 'saved-contact', role: 'group', ariaLabel: 'Saved contact' });
  let previous, editing;
  function sync(dirty) {
    const contact = lead.contact;
    if (previous === contact && editing === dirty) return;
    previous = contact;
    editing = dirty;
    node.replaceChildren();
    if (dirty) return node.append(text('small', 'Save the contact changes to use these details.'));
    if (contact) {
      const research = button('View research', openResearch, 'textbtn');
      node.append(el('div', { className: 'saved-contact-title' }, ...(pictured && contact.name ? [personFace(organization.id, personKey(contact), contact.name)] : []), text('strong', contact.name || 'Saved contact'), research));
    }
    if (!contact) return;
    const { email, phone, linkedin } = contact;
    const link = (href, value, props = {}) => el('a', { href, textContent: value, ...props });
    if (typeof email === 'string' && workEmail(email))
      node.append(emailLink(contact));
    if (typeof phone === 'string' && /^\+?[\d ().-]{7,40}$/.test(phone)) {
      const number = phone.replace(/[ ().-]/g, '');
      if (/^\+?\d{7,15}$/.test(number)) node.append(link('tel:' + number, phone, { ariaLabel: 'Call ' + phone }));
    }
    if (typeof linkedin === 'string' && linkedinProfile(linkedin)) {
      const address = 'linkedin.com/in/' + linkedin.split('/').slice(4).join('/');
      node.append(link('https://www.' + address, address, { target: '_blank', rel: 'noopener noreferrer', title: 'Open LinkedIn profile' }));
    }
  }
  sync(false);
  return { node, sync };
}

const contactsOf = lead => lead.contacts ?? (lead.contact ? [lead.contact] : []);

// Keep each person's inputs together, including partially typed people when the
// steward switches contacts. Only saved values can be used for outreach.
function contactEditor(lead, openResearch, changed) {
  const list = el('div', { className: 'record-people' });
  const entries = [];
  const managed = false;
  const add = button('Add contact', () => stage({}), 'outline');
  const heading = text('strong', 'Confirmed contacts');
  const node = el('section', { className: 'record-roster', ariaLabel: 'Private contacts' },
    el('div', { className: 'record-heading' }, heading, add), list);
  // Board and key travel with the person. They are not a way to identify one on their own.
  const clean = ({ name = '', email = '', phone = '', role = '', linkedin = '', board, key }) =>
    ({ name: name.trim(), email: email.trim(), phone: phone.trim(),
      ...(role.trim() && { role: role.trim() }), ...(linkedin.trim() && { linkedin: linkedin.trim() }),
      ...(board && { board }), ...(key && { key }) });
  const filled = person => ['name', 'email', 'phone', 'role', 'linkedin'].some(key => person[key]);
  const values = () => entries.map(entry => entry.value()).filter(filled);
  const dirty = () => JSON.stringify(values()) !== JSON.stringify(contactsOf(lead).map(clean));
  const label = person => person.name || person.email || person.phone || person.linkedin || 'New contact';
  function create(person) {
    const details = el('details', { className: 'record-person' });
    const title = text('strong', ''), face = personFace(lead.id, person ? personKey(person) : '', person?.name);
    const badge = text('small', 'Primary');
    const inputs = {};
    function field(key, name, caption, maxLength, type = 'text') {
      const input = el('input', { name, type, maxLength, value: person?.[key] ?? '', readOnly: managed });
      inputs[key] = input;
      input.oninvalid = () => { details.open = true; };
      return el('label', {}, caption, input);
    }
    const record = { ...lead, contact: person };
    const actions = savedContactActions(record, openResearch, lead);
    const tags = { board: el('input', { type: 'checkbox', name: 'contactBoard' }) };
    const tagged = given => { tags.board.checked = !!given?.board; tags.given = given; };
    tagged(person);
    const page = el('a', { textContent: 'Open person →', className: 'person-open' }), idLine = text('small', '', 'record-hint directory-id');
    const entry = { details, inputs, idLine, record, actions, title, face, badge, tags, tagged,
      value() {
        const { board, key } = { ...record.contact, ...tags.given };
        return clean({ ...Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.value])), key,
          board: tags.board.checked && (board ?? {}), });
      } };
    entry.page = page;
    const promote = button('Make primary', () => {
      entries.splice(entries.indexOf(entry), 1);
      entries.unshift(entry);
      list.prepend(details);
      changed('Primary contact changed. Save to confirm.');
    }, 'textbtn');
    const remove = button('Remove', () => {
      entries.splice(entries.indexOf(entry), 1);
      details.remove();
      changed('Contact removed from the form. Discard edits to undo.');
    }, 'textbtn');
    const edit = button('Edit contact', () => {
      edit.hidden = true;
      for (const input of Object.values(inputs)) input.readOnly = false;
      tags.board.disabled = false;
      inputs.name.focus();
    }, 'textbtn');
    edit.hidden = !managed;
    entry.promote = promote;
    details.append(el('summary', {}, face, title, badge), actions.node, idLine,
      el('div', { className: 'record-person-fields' },
        el('div', { className: 'record-contact' }, field('name', 'contactName', 'Contact name', 120), field('role', 'contactRole', 'Role', 120)),
        el('div', { className: 'record-contact' }, field('email', 'email', 'Email', 254, 'email'), field('phone', 'phone', 'Phone', 40, 'tel')),
        field('linkedin', 'linkedin', 'LinkedIn profile', 160, 'url'),
        el('div', { className: 'person-tags-form' }, el('label', { className: 'person-check' }, tags.board, text('span', 'Board member'))),
        el('div', { className: 'record-person-controls' }, page, edit, promote, remove)));
    entry.edit = edit;
    entries.push(entry);
    list.append(details);
    return entry;
  }
  function reset() {
    entries.length = 0;
    list.replaceChildren();
    for (const person of contactsOf(lead)) create(person);
    if (!entries.length && !managed) create(null);
    const index = Number(new URLSearchParams(location.search).get('index'));
    if (entries.length) (entries[index] ?? entries[0]).details.open = true;
  }
  function sync() {
    add.disabled = entries.length >= CONTACTS;
    heading.textContent = 'Confirmed contacts' + (entries.length > 1 ? ' (' + entries.length + ')' : '');
    entries.forEach(({ record, value, inputs, actions, title, face, badge, promote, tags, page, idLine }, index) => {
      const current = value();
      const name = [label(current), current.role, current.board && !/board/i.test(current.role ?? '') && 'Board member'].filter(Boolean).join(' · ');
      page.hidden = !record.contact;
      if (record.contact) page.href = personLink(lead.id, personKey(record.contact));
      face.hidden = !record.contact?.name;
      if (!face.hidden) setFace(face, lead.id, personKey(record.contact), record.contact.name);
      if (title.textContent !== name) title.textContent = name;
      badge.hidden = Boolean(index) || !filled(current);
      promote.hidden = !index || !filled(current);
      let edited = false;
      for (const [key, input] of Object.entries(inputs)) {
        const diff = input.value !== (record.contact?.[key] ?? '');
        input.classList.toggle('staged', diff);
        edited ||= diff;
      }
      edited ||= tags.board.checked !== !!record.contact?.board;
      actions.sync(edited);
      const pid = record.contact && lead.personIds?.[personKey(record.contact)];
      idLine.textContent = pid ? 'People directory ID · ' + pid : record.contact ? '' : 'Gets a people directory ID when saved.';
    });
  }
  function duplicate(selected, current) {
    const normalized = url => url?.toLowerCase().replace(/^https:\/\/(?:www\.)?linkedin\.com\/in\/|\/$/g, '');
    return (selected.email && selected.email.toLowerCase() === current.email.toLowerCase()) ||
      (selected.linkedin && normalized(selected.linkedin) === normalized(current.linkedin)) ||
      (selected.name.toLowerCase() === current.name.toLowerCase() && selected.phone === current.phone &&
        selected.email === current.email && selected.linkedin === current.linkedin);
  }
  /** Someone a report lists on this organization's board is saved as a board member. */
  function seat(person) {
    if (!person.name || person.related || person.organization && person.organization !== lead.name || !boardRole(person.role)) return {};
    const source = lead.research?.flatMap(r => r.people.some(p => p.name === person.name) ? r.sources : []).find(s => person.refs?.includes(s.id));
    const reported = /^\d{4}-\d{2}-\d{2}/.exec(person.date ?? '')?.[0];
    return { board: person.board ?? { ...(reported && { reported }), ...(source && { source: source.label.slice(0, 160) }), ...(source?.url?.startsWith('https://') && { url: source.url }) } };
  }
  function stage(person, quiet = false) {
    const role = person.related ? [person.role, person.organization].filter(Boolean).join(' · ') : person.role;
    const selected = clean({ ...person, ...seat(person), role: role?.slice(0, 120) });
    const same = entries.find(entry => duplicate(selected, entry.value()));
    const free = entries.find(entry => !entry.record.contact && !filled(entry.value()));
    if (!same && !free && entries.length >= CONTACTS) return changed('You can save up to ' + CONTACTS + ' contacts.');
    const entry = same ?? free ?? create(null);
    if (!same) {
      for (const [key, input] of Object.entries(entry.inputs)) {
        input.readOnly = false;
        input.value = selected[key] ?? '';
      }
      entry.tagged(selected);
      entry.edit.hidden = true;
    }
    if (quiet) return;
    for (const row of entries) row.details.open = row === entry;
    changed(same ? 'That contact is already in the form.' : person.name ? 'Contact added to the form. Review before saving.' : '');
    entry.inputs.name.focus({ preventScroll: true });
    entry.details.scrollIntoView({ block: 'nearest' });
  }
  function snapshot() {
    const submitted = entries.map(entry => [entry, entry.value()]).filter(([, person]) => filled(person));
    return {
      // Cleared tags are sent as null. Left out, the workspace would keep what it has.
      contacts: submitted.map(([, person]) => ({ ...person, board: person.board ?? null, key: person.key ?? null })),
      accept(saved) {
        submitted.forEach(([entry, person], i) => {
          const canonical = saved[i];
          if (!canonical) return;
          entry.record.contact = canonical;
          if (entry.tags.board.checked === !!person.board) entry.tagged(canonical);
          for (const [key, input] of Object.entries(entry.inputs)) {
            if (input.value.trim() === (person[key] ?? '') && input.value !== (canonical[key] ?? ''))
              input.value = canonical[key] ?? '';
          }
        });
      },
    };
  }
  reset();
  return { node, sync, reset, stage, dirty, snapshot, values, clean, duplicate };
}

export async function organizationPage(root, id, view, publish = () => {}) {
  const key = editorKey(view, id);
  const existing = submissions.get(key);
  if (existing) {
    root.replaceChildren(existing.shell);
    existing.shell.querySelector('h1')?.focus({ preventScroll: true });
    return;
  }
  const shell = el('section', { className: 'lead-workspace' }, back(), loadingBlock('Reading organization…'));
  root.replaceChildren(shell);
  try {
    const lead = await readProfile(id);
    if (!shell.isConnected) return;
    // A duplicate that was merged says where it went, and is not edited here.
    if (lead.status === 'Merged') { shell.replaceChildren(back(), mergedNotice(lead)); shell.querySelector('h1')?.focus({ preventScroll: true }); return; }
    if (key !== thread?.key) { thread = { key, assistant: {}, panel: 'Assistant' }; drafts = {}; }
    const link = new URLSearchParams(location.search);
    if (link.get('report') === '1') thread.panel = 'Research';
    else if (structurePanels.some(([name]) => name === link.get('panel'))) thread.panel = link.get('panel');
    else if (link.get('section')) thread.panel = 'Details';
    show(shell, lead, thread, drafts, view, publish);
  } catch (error) {
    shell.replaceChildren(back(), text('p', error.message, 'lead-note'),
      button('Try again', () => organizationPage(root, id, view, publish), 'outline'));
  }
}

// What a saved record shows in one input of the form.
const LISTS = ['otherNames', 'languages'], listOf = value => [...new Set(value.split(/\s*[;\n]\s*/).map(t => t.trim()).filter(Boolean))];
const savedValue = (saved, key) => key === 'topics' ? (saved.topics ?? []).join(', ') : LISTS.includes(key) ? (saved[key] ?? []).join('; ') :
  key === 'registration' ? (saved.registration ? saved.registration.authority + ':' + saved.registration.number : '') : saved[key] ?? '';

function show(shell, lead, chat, drafts, view, publish) {
  const fields = new Map();
  const managed = false;
  const sources = el('div', { className: 'record-sources' });
  const evidence = new Map();
  const restoreEvidence = () => {
    evidence.clear();
    for (const item of lead.evidence ?? []) {
      const field = fields.get(item.field);
      if (field) evidence.set(item.field, { item, value: field.original });
    }
  };
  const currentEvidence = () => [...evidence.values()].filter(({ item, value }) =>
    fields.get(item.field).input.value === value).map(({ item }) => item);
  const safe = url => {
    try {
      const target = new URL(url);
      return target.protocol === 'https:' && !target.username && !target.password;
    } catch { return false; }
  };
  const cite = ({ source, url, observedAt }) => {
    const date = observedAt?.slice(0, 10);
    const label = date && !source.includes(date) ? source + ' · ' + date : source;
    return safe(url) ? el('a', { href: url, textContent: label + ' ↗', target: '_blank', rel: 'noopener noreferrer' })
      : text('small', label);
  };
  function field(key, label, maxLength, value, props = {}) {
    const input = el(['notes', 'mission', 'about', 'beliefs', 'meetings'].includes(key) ? 'textarea' : 'input', { name: key, value: value ?? '', maxLength, readOnly: managed, ...props });
    fields.set(key, { label, input, original: input.value });
    return el('label', {}, label, input);
  }
  const group = (className, ...kids) => el('div', { className }, ...kids);
  const status = el('p', { className: 'record-status', role: 'status' });
  const save = el('button', { type: 'submit', textContent: 'Save changes', disabled: true });
  save.setAttribute('form', 'lead-record');
  const reset = button('Discard edits', () => {
    forgetSubmission(chat.key);
    theirs = null;
    for (const f of fields.values()) f.input.value = f.original;
    people.reset();
    profiles.reset();
    ids.reset();
    restoreEvidence();
    changed();
  }, 'outline');
  const title = el('h1', { tabIndex: -1, textContent: lead.name, title: lead.name });
  const parts = organizationParts(lead);
  const people = contactEditor(lead, () => switchTo('Research'), changed);
  const profiles = siteEditor(lead, changed);
  const requested = new URLSearchParams(location.search).get('section');
  let section = ['contacts', 'financials', 'notes', 'alerts'].includes(requested) ? requested : 'organization';
  const sections = el('nav', { className: 'record-sections', ariaLabel: 'Organization details' });
  const tabs = group('record-tabs');
  const head = group('record-head', group('record-title',
    group('record-context', back(), stageBadge(lead), parts.badge), title),
    group('record-actions', reset, save));
  const noteSummary = text('span', '');
  const notePreview = button('', () => {
    chooseSection('notes');
    switchTo('Details');
    fields.get('notes').input.focus();
  }, 'notes-preview');
  notePreview.append(text('strong','Private notes · Edit and view sources'), noteSummary);
  const picture = sitePicture(lead), money = leadFinances(lead, { onRead: () => assistant.refresh() });
  let alertTab = null, alertLook = { level: '', counts: [] };
  const alerts = leadAlerts(lead, { onRead: () => assistant.refresh(), paint: look => { alertLook = look; if (alertTab) paintAlerts(alertTab, look); } });
  const directoryId = el('p', { className: 'record-hint directory-id' });
  const showId = () => directoryId.replaceChildren('Organization directory ID · ', el('code', { textContent: lead.id }), ' · Updated ' + lead.updatedAt.slice(0, 10));
  showId();
  const workspace = [
    directoryId,
    field('name', 'Organization name', 120, lead.name, { required: true, minLength: 2 }),
    field('mission', 'Mission', 1200, lead.mission, { rows: 3, placeholder: 'What does the organization do?' }),
    notePreview,
    group('record-place', field('street', 'Street address', 160, lead.street, { placeholder: 'Private to stewards' }), field('postalCode', 'ZIP', 10, lead.postalCode, { pattern: '[0-9]{5}(-[0-9]{4})?', title: 'Five-digit ZIP code' })),
    group('record-place', field('city', 'City', 80, lead.city), field('state', 'State', 2, lead.state,
      { pattern: '[A-Za-z]{2}', title: 'Two-letter state code', placeholder: 'State' })),
    field('website', 'Website', 200, lead.website, { type: 'url', placeholder: 'https://' }),
    group('record-contact', field('phone', 'Office phone', 60, lead.phone, { type: 'tel' }), field('email', 'Office email', 254, lead.email, { type: 'email' })),
    field('meetings', 'When it meets', 600, lead.meetings, { rows: 2, placeholder: 'Sundays 9:00 and 10:30 AM' }),
    field('otherNames', 'Also known as', 2000, (lead.otherNames ?? []).join('; '), { placeholder: 'Separate names with semicolons' }),
    group('record-contact', field('tradition', 'Tradition', 120, lead.tradition), field('languages', 'Languages', 400, (lead.languages ?? []).join('; '), { placeholder: 'English; Spanish' })),
    group('record-contact', field('founded', 'Year it began', 4, lead.founded, { pattern: '[0-9]{4}', title: 'Four-digit year', inputMode: 'numeric' }), field('size', 'Size', 30, lead.size, { placeholder: 'small, medium, large' })),
    field('about', 'About', 2000, lead.about, { rows: 4, placeholder: 'What it says of itself' }),
    field('beliefs', 'Beliefs', 2000, lead.beliefs, { rows: 3 }),
    ...(managed ? [] : [picture.node]),
    profiles.node,
    field('topics', 'Topics', 326, lead.topics.join(', '), { placeholder: 'Separate up to eight topics with commas' })];
  const reviewResearch = button('', () => {
    openPanel(panes);
    switchTo('Research');
    dossier.latest();
    dossier.focus({preventScroll:true});
    if (identifierConflict(lead.research[0], lead)) dossier.scrollTop = 0;
    else dossier.querySelector('.dossier-results')?.scrollIntoView({ block:'start' });
  }, 'record-review-research');
  function syncResearch() {
    const report = lead.research?.[0];
    reviewResearch.hidden = !report;
    if (report) reviewResearch.replaceChildren(text('strong',identifierConflict(report, lead) ? 'Identity changed · Refresh research →' : 'Review research →'),
      text('span', [report.at.slice(0,10), report.sources.length + ' sources', !report.resolved && 'Check identity'].filter(Boolean).join(' · ')));
  }
  syncResearch();
  // Other states' registrations, ended ones and earlier tax IDs. Picking them fills the form, and Save keeps them.
  const ids = idsEditor(lead, () => changed(), managed ? null : async opener => {
    ids.say('');
    try {
      const contacts = [...people.values()].filter(Boolean), clues = cluesOf({ name: value('name'), city: value('city'), state: value('state'), website: value('website'), ein: value('ein'), contacts });
      const found = await readRecords(clues);
      if (!shell.isConnected) return;
      if (!found.groups.length) return ids.say('No register has an entry under this name.');
      const [authority, number] = value('registration').split(':');
      const pick = await chooseRecords(found, { clues, own: lead.id, opener, held: { ein: value('ein'), registration: number ? { authority, number } : null, others: ids.values() } });
      if (!pick || saving) return;
      // Entries kept before and not in today's answer stay. A register that did not answer takes nothing away.
      const shown = new Set(found.groups.flatMap(g => g.records.map(r => r.kind + r.number)));
      ids.set([...pick.others, ...ids.values().filter(o => !shown.has(o.kind + o.number))]);
      if (pick.ein) fields.get('ein').input.value = pick.ein;
      if (pick.registration && !lead.organization) fields.get('registration').input.value = pick.registration.authority + ':' + pick.registration.number;
      changed('Records chosen. Save to keep them.');
    } catch (error) { ids.say('The registers were not searched: ' + error.message); }
  });
  const org = group('record-section',
    text('h2', 'Organization details'), parts.node, reviewResearch, ...workspace,
    group('record-contact', field('ein', 'EIN', 10, lead.ein, { pattern: '[0-9]{2}-?[0-9]{7}', placeholder: 'XX-XXXXXXX' }),
      field('registration', 'State registration', 80, lead.registration && [lead.registration.authority, lead.registration.number].join(':'),
        { readOnly: true, placeholder: 'The assistant can check this' })),
    ids.node);
  const contacts = group('record-section', people.node,
    group('record-views', button('See them as an org chart', () => switchTo('Chart'), 'outline')),
    listedPeople(),
    text('p', 'Email, phone and LinkedIn stay with MyOrgWallet stewards. Other systems that copy this organization receive each person’s name and people directory ID only.', 'record-hint'));
  const notes = group('record-section', text('h2', 'Private notes'),
    field('notes', 'Notes for stewards', 600, lead.notes, { rows: 5 }),
    text('p', 'Only MyOrgWallet stewards see these notes. Omit personal details about children or survivors.', 'record-hint'),
    field('source', 'Source', 120, lead.source, { placeholder: 'Organization website, filing or referral' }), sources,
    group('record-views', button('Where each fact came from', () => switchTo('About'), 'outline'), button('Full research report', () => switchTo('Research'), 'outline')));
  const panels = { organization: org, contacts, financials: money.node, notes, alerts: alerts.node };
  const facts = el('form', { className: 'record-fields', id: 'lead-record' }, org, contacts, money.node, notes, alerts.node);
  const details = group('record-editor', facts);
  restoreEvidence();
  function stageContact(contact) {
    if (saving) return;
    chooseSection('contacts');
    if (tabs.querySelector('[data-panel="Details"]').getClientRects().length) switchTo('Details');
    people.stage(contact);
    dossier.focusSection('contacts',true);
  }
  const dirtyForm = () => profiles.dirty() || people.dirty() || ids.dirty() || [...fields.values()].some(f => f.input.value !== f.original);
  const fingerprint = () => JSON.stringify([[...fields.values()].map(f => f.input.value), people.values(), profiles.values(), ids.values()]);
  const edits = dirtyForm;
  function stageSite(site) {
    if (managed || saving) return;
    chooseSection('organization');
    if (tabs.querySelector('[data-panel="Details"]').getClientRects().length) switchTo('Details');
    if (site.platform === 'Website') {
      const field = fields.get('website');
      if (field.input.value && field.input.value !== site.url) {
        changed('Check the existing website before replacing it.');
        field.input.focus();
        return;
      }
      field.input.value = site.url;
      evidence.set('website', { value: site.url, item: sourceOf('website', site.source) });
      review('website', 'Website');
    } else {
      const input = profiles.stage(site);
      if (input) { changed('Organization link in the form. Review before saving.'); input.focus(); }
    }
  }
  function sourceOf(field, item) {
    return { field, source: item.label.slice(0, 160), url: item.url, observedAt: item.observedAt };
  }
  function showContext(box,key,latest) {
    const hints = lead.profileHints;
    if (key === 'financials') return;
    if (key === 'notes') {
      const items = currentEvidence();
      const sources = new Map(items.map(item=>[item.url ?? item.source,item]));
      if (hints?.source && !sources.has(hints.source)) sources.set(hints.source,{ source:'Colorado charity filing',url:hints.source,observedAt:hints.date });
      if (sources.size) box.append(text('strong','Sources for this record'),...[...sources.values()].map(cite));
      if (!latest && !sources.size) box.append(text('strong','Evidence to collect'),text('p','Check the latest filing and program descriptions before recording a conclusion.'));
      box.append(text('small','Your notes stay private and are never sent to other systems.'));
      return;
    }
    if (managed || (latest && identifierConflict(latest, lead))) return;
    const primary = latest?.resolved && contactOptions(latest).primary;
    const matches = (hints?.people ?? []).filter(p=>p.name && p.name!==primary?.name);
    for (const person of matches.slice(0,5)) {
      const item = group('hint-person',text('strong',person.name),text('span',person.role || 'Reported contact'),cite(person));
      const inForm = people.values().find(entry=> entry.name && entry.name.toLowerCase()===person.name.toLowerCase());
      const exact = contactsOf(lead).find(entry=>entry.name===person.name && entry.email && entry.email===person.email);
      if (person.email) item.append(exact ? emailLink(exact) : text('span',person.email));
      if (person.phone) item.append(text('span',person.phone));
      if (linkedinProfile(person.linkedin)) item.append(el('a',{href:person.linkedin, target:'_blank', rel:'noopener noreferrer', textContent:'LinkedIn profile ↗'}));
      if (inForm) {
        item.append(text('small',exact ? 'Saved contact' : 'In form'));
        if (!inForm.email && !person.email) item.append(text('small','No professional email found yet. Check the current staff page or ask for a contact.'));
      } else if (lead.status !== 'Closed') item.append(button('Add to contacts',()=>stageContact(person),'outline'));
      box.append(item);
    }
    if (!latest && workEmail(hints?.office ?? '') && hints?.website && safe(hints.website)) {
      // An organization inbox is a separate routing option, never a person's address.
      const office = {name:'Organization office',role:'General inquiries',email:hints.office};
      const saved = contactsOf(lead).find(p=>p.email?.toLowerCase()===hints.office);
      const inForm = people.values().some(p=>p.email?.toLowerCase()===hints.office);
      const item = group('hint-person',text('strong','Organization inbox'),
        saved ? emailLink(saved) : text('span',office.email),
        cite({source:'Organization website',url:hints.website,observedAt:hints.checked}),
        text('small','Use this separate address to ask for an introduction.'));
      if (!saved && !inForm && lead.status !== 'Closed') item.append(button('Add office contact',()=>stageContact(office),'outline'));
      else if (inForm && !saved) item.append(text('small','In form · Save changes to write an email.'));
      box.append(item);
    }
    if (!matches.length && !latest) {
      const saved = people.values().filter(p=>p.name);
      if (saved.length) for (const p of saved) box.append(group('hint-person',text('strong',p.name),
        text('span',p.role || 'Confirm role'), text('small',p.email || p.phone || p.linkedin || 'Find a professional contact channel.')));
      else box.append(text('strong','Find a primary contact'),text('p','Look for a named person with a current role and a published way to reach them.'));
    }
  }
  // Evaluate against today's form, including partially edited contacts and
  // unsaved values. Recheck on click so a report never replaces later edits.
  function previewResearch(report, items) {
    const stale = managed || lead.status === 'Closed' || !report.pasted && (!report.resolved || !lead.research?.includes(report) || report.identityChanged);
    const changedId = !report.pasted && ['name','ein','registration'].some(key => {
      const {input,original} = fields.get(key);
      if (input.value === original) return false;
      if (key === 'name') return input.value !== report.profile?.find(p=>p.field === 'name')?.value;
      if (key === 'ein' && report.identifiers.ein) return input.value.replace('-', '') !== report.identifiers.ein.replace('-', '');
      if (key === 'registration') return input.value !== 'RA000599:' + report.identifiers.corporate;
      return true;
    });
    const mismatch = !report.pasted && identifierConflict(report, lead);
    const roster = people.values();
    const links = profiles.values();
    let slots = 10 - profiles.node.querySelectorAll('.profile-address').length;
    return items.map(({ field, value: proposed, source, person, site, conflict }) => {
      if (stale || saving) return 'Read only';
      if (changedId || mismatch) return 'Check identity first';
      if (conflict) return conflict;
      if (field) {
        const { input, original } = fields.get(field);
        if (input.value.toLowerCase() === proposed.toLowerCase()) return 'In form';
        if (input.value !== original) return 'Keeping your edit';
        if (proposed.length > input.maxLength || source.url.length > 800) return 'Review source';
        if (field === 'topics' && topics(proposed).length > 8) return 'Choose up to eight topics in the form';
        if (input.value) return 'Different value on file';
        return '';
      }
      if (site) {
        if (links.some(item => canonical(item.url) === canonical(site.url))) return 'In form';
        if (!slots) return 'Link limit reached';
        slots--;
        links.push(site);
      }
      if (person) {
        const entry = people.clean(person);
        if (roster.some(item => people.duplicate(entry, item))) return 'In form';
        if (entry.name && roster.some(item => item.name.toLowerCase() === entry.name.toLowerCase())) return 'Check existing contact';
        if (roster.length >= 20) return 'Contact limit reached';
        if (entry.name.length > 120 || (entry.role?.length ?? 0) > 120 || entry.phone.length > 40 ||
            (entry.email && !workEmail(entry.email))) return 'Review source';
        roster.push(entry);
      }
      return '';
    });
  }
  // `replace` marks a row the person ticked. It may then replace the value they were shown, never a later edit.
  function stageResearch(report, items, { save:saveNow = false } = {}) {
    const reasons = previewResearch(report, items);
    const ready = items.filter((item,index) => !reasons[index] ||
      (item.replace && item.field && ['Different value on file','Sources disagree'].includes(reasons[index]) &&
        (item.current ?? '') === fields.get(item.field).input.value && item.value.length <= fields.get(item.field).input.maxLength));
    if (!ready.length) return;
    const untouched = !dirtyForm();
    for (const item of ready) {
      if (item.field) {
        fields.get(item.field).input.value = item.value;
        const citation = sourceOf(item.field, item.source);
        if (item.field === 'topics' && item.current)
          citation.source = ('Added topics from ' + citation.source).slice(0,160);
        evidence.set(item.field, { value:item.value, item:citation });
      } else if (item.site) profiles.stage(item.site);
      else people.stage(item.person, true);
    }
    if (saveNow && untouched) {
      changed();
      savedNote = 'Saved · ' + [...new Set(ready.map(row => row.field ? fields.get(row.field).label : row.label))].join(', ') + ' updated';
      return facts.requestSubmit();
    }
    if (ready.length === 1 && ready[0].field) return review(ready[0].field, ready[0].label);
    const onlyPeople = ready.every(row => row.person);
    if (onlyPeople) chooseSection('contacts');
    if (tabs.querySelector('[data-panel="Details"]').getClientRects().length) switchTo('Details');
    const total = ready.filter(row => row.person).length;
    changed(ready.length + (ready.length === 1 ? ' suggestion' : ' suggestions') +
      ' added' + (total ? ' · ' + total + ' in Contacts' : '') + '. Review before saving.');
  }
  const researchOptions = {
    drafts, stageSite, context:showContext, previewResearch, stageResearch,
    hasEdits: dirtyForm,
    valueOf: key => fields.get(key).input.value,
    // A register often gives a middle name. Say who this looks like instead of offering a second entry.
    onRecordAs(name) {
      const ends = value => { const w = value.toLowerCase().replace(/[.,'’]/g, '').trim().split(/\s+/); return w.length > 1 ? w[0] + ' ' + w.at(-1) : ''; };
      const match = name && ends(name) && people.values().find(p => p.name && ends(p.name) === ends(name));
      return match ? 'On the record as ' + match.name : '';
    },
    noteRole(finding) {
      if (managed || saving) return;
      const {input} = fields.get('notes');
      const combined = [input.value, finding].filter(Boolean).join('\n');
      const duplicate = input.value.split('\n').includes(finding);
      const fits = combined.length <= input.maxLength;
      if (!duplicate && fits) input.value = combined;
      chooseSection('notes');
      switchTo('Details');
      input.focus();
      changed(duplicate ? 'This note is already in the form.' : fits ?
        'Role note added. Review the program and role before saving.' :
        'Your notes are full. Shorten them before adding this finding.');
    },
    reviewRegistry() {
      // The Contacts view deliberately omits the organization's ID fields.
      // Open the same lead's registry view before trying to focus the finding.
      chooseSection('organization');
      switchTo('Research');
      dossier.focusSection('registry');
      dossier.scrollTop = 0;
      const row = dossier.querySelector('[data-identifier="corporate"]');
      (row?.querySelector('button') || row || dossier).focus({ preventScroll: true });
    },
    async start(purpose) {
      if (saving || edits()) {
        throw new Error('Save or discard your edits before researching the saved record.');
      }
      saving = facts.inert = true;
      changed();
      try { const { data } = await updateOrganization({ lead: lead.id, do: 'research', purpose }, 'Research'); if (data.lead) absorb(data.lead); assistant.refresh(); }
      finally {
        saving = facts.inert = false;
        changed();
      }
    },
    stageContact,
    async saveBoard() {
      switchTo('Assistant');
      if (assistant.take('board')) return;
      await assistant.refresh();
      if (!assistant.take('board')) changed('Everyone listed on the board is already in the contacts, or was skipped.');
    },
    stageIdentifier(key, value, item) {
      researchOptions.stageIdentifiers([{field:key,value,item}]);
    },
    stageIdentifiers(items) {
      if (managed || saving || lead.status === 'Closed') return;
      const entered = fields.get('name').input.value;
      if (entered !== lead.name && entered !== lead.research?.[0]?.profile?.find(p=>p.field === 'name')?.value)
        return changed('Check the organization name before using these identifiers.');
      for (const {field:key,value} of items) {
        if (!['ein','registration'].includes(key)) return;
        const field = fields.get(key);
        if (field.input.value && field.input.value !== value)
          return changed('Check the existing ' + field.label + ' before replacing it.');
      }
      for (const {field:key,value,item} of items) {
        fields.get(key).input.value = value;
        evidence.set(key, { value, item });
      }
      review(items[0].field, items.length > 1 ? 'Both identifiers' : fields.get(items[0].field).label);
    },
  };
  let dossier = leadDossier(lead, researchOptions);
  function refreshDossier() {
    syncResearch();
    const updated = leadDossier(lead, researchOptions);
    const offset = dossier.scrollTop;
    dossier.replaceWith(updated);
    dossier = updated;
    dossier.focusSection(section);
    dossier.scrollTop = offset;
  }
  // A colleague may change something that is also being edited here. The form then keeps the version it
  // was typed against, so the workspace refuses the save instead of replacing their change unseen.
  let theirs = null;
  const same = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
  const stillClashes = () => theirs && [...theirs.keys].some(key => key === 'contacts' ? people.dirty() : key === 'sites' ? profiles.dirty() : key === 'otherIds' ? ids.dirty()
    : fields.get(key).input.value !== fields.get(key).original);
  // What the assistant saved is already recorded. Show it without touching anything typed here and not yet saved.
  function absorb(saved, labels) {
    // A reply about something else does not bring these numbers, and takes none away.
    saved.otherIds ??= lead.otherIds ?? [];
    const clean = { people: !people.dirty(), profiles: !profiles.dirty(), ids: !ids.dirty() };
    saved.personIds ??= lead.personIds;
    const stageChanged = saved.status !== lead.status;
    const newer = saved.updatedAt !== lead.updatedAt, researched = saved.research?.[0]?.id !== lead.research?.[0]?.id;
    if (!newer && !researched) return;
    const clash = [...fields].filter(([key, { input, original }]) => {
      const value = savedValue(saved, key);
      return !labels?.includes(key) && input.value !== original && value !== original && input.value !== value;
    }).map(([key]) => key);
    if (!clean.people && !same(contactsOf(saved), contactsOf(lead))) clash.push('contacts');
    if (!clean.profiles && !same(saved.sites, lead.sites)) clash.push('sites');
    if (!clean.ids && !same(saved.otherIds, lead.otherIds)) clash.push('otherIds');
    if (clash.length) theirs = { version: theirs?.version ?? lead.updatedAt, keys: new Set([...theirs?.keys ?? [], ...clash]) };
    for (const key of Object.keys(lead)) if (!(key in saved)) delete lead[key];
    Object.assign(lead, saved);
    publish(saved);
    if (stageChanged && !dirtyForm() && !assistant.busy()) return show(shell, lead, chat, drafts, view, publish);
    for (const [key, field] of fields) {
      const value = savedValue(saved, key), untouched = field.input.value === field.original;
      if (untouched && field.input.value !== value) {
        field.input.value = value;
      }
      field.original = value;
    }
    restoreEvidence();
    if (clean.people) people.reset();
    if (clean.profiles) profiles.reset();
    if (clean.ids) ids.reset();
    if (labels) {
      reveal(labels);
    }
    title.textContent = title.title = saved.name;
    showId();
    refreshDossier();
    changed(clash.length ? 'Someone else changed ' + clash.map(key => fields.get(key)?.label.toLowerCase() ?? (key === 'sites' ? 'links' : key === 'otherIds' ? 'other IDs' : key)).join(', ') + '. Your edits are still here. Discard them to see the latest.' : '');
  }
  function flash(node) {
    node?.classList.remove('just-saved');
    requestAnimationFrame(() => node?.classList.add('just-saved'));
  }
  // Brings what the assistant saved into view on the profile, so the change can be seen where it was made.
  function reveal(keys, asked) {
    const own = ['financials', 'alerts'].find(k => keys.includes(k));
    if (own) { if (asked && tabs.querySelector('[data-panel="Details"]').getClientRects().length) switchTo('Details'); return chooseSection(own); }
    if (asked && tabs.querySelector('[data-panel="Details"]').getClientRects().length) switchTo('Details');
    const nodes = keys.flatMap(key => key === 'contacts' ? people.node : key === 'sites' ? profiles.node ?? [] : fields.get(key)?.input.closest('label') ?? []);
    const section_ = keys.includes('contacts') ? 'contacts' : 'organization';
    if (section_ !== section) chooseSection(section_);
    if (nodes[0]?.getClientRects().length) nodes[0].scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    nodes.forEach(flash);
  }
  const assistant = updateAssistant({
    lead, memory: chat.assistant, archetype: 'directory',
    onLead: (row, labels, data) => { if (data?.personIds) row.personIds = data.personIds; absorb(row, labels); people.sync(); if (!shell.isConnected) return; money.take(data?.finances); alerts.take(data?.alerts); if (!managed) void picture.load(); },
    onStage: () => { if (shell.isConnected && !dirtyForm()) show(shell, lead, chat, drafts, view, publish); },
    onShow: keys => reveal(keys, true),
    blocked: contact => saving ? 'Wait for the save on the left to finish, then try again.'
      : contact && people.dirty() ? 'You have unsaved contact changes on the left. Save or discard them first.'
      : profiles.dirty() ? 'You have unsaved links on the left. Save or discard them first.' : '',
    extras: () => [],
  });
  /** People the directory lists here whom nobody has confirmed. They are on the chart, not among the saved contacts. */
  /** Everyone the people directory names here, with every way to reach them it holds and where each was found, ready to add to the
   *  contacts in one click. Saving makes them confirmed contacts; until then they stay as the lists and searches gave them. */
  function listedPeople() {
    const box = el('section', { className: 'found-people', ariaLabel: 'People found for this organization', hidden: true });
    const link = (href, words) => el('a', { href, textContent: words, target: '_blank', rel: 'noopener noreferrer' });
    void (async () => {
      const all = [];
      for (let cursor = '', pages = 0; pages < 4; pages++) {
        const r = await askDirectory({ action: 'people', profile: lead.id, ...(cursor && { cursor }) });
        all.push(...r.people);
        if (!r.next) break;
        cursor = r.next;
      }
      const saved = new Set(contactsOf(lead).map(c => c.name.trim().toLowerCase()));
      const here = all.map(p => ({ p, at: p.organizations.find(o => o.id === lead.id) })).filter(({ p, at }) => at && !at.confirmed && !saved.has(p.name.trim().toLowerCase()));
      if (!here.length || !shell.isConnected) return;
      const reachable = here.filter(({ p }) => p.email || p.phone || p.linkedin);
      const asContact = ({ p, at }) => ({ name: p.name, role: at.role ?? '', email: p.email ?? '', phone: p.phone ?? '', linkedin: p.linkedin ?? '', key: at.key });
      const addAll = button(`Confirm all ${reachable.length} with contact details`, () => {
        for (const row of reachable) people.stage(asContact(row), true);
        changed(reachable.length + ' contacts added to the form. Save changes to keep them.');
      }, 'outline');
      addAll.hidden = !reachable.length;
      box.hidden = false;
      box.append(group('record-heading', text('strong', `Found for this organization (${here.length})`), addAll),
        text('p', 'From church lists, the organization’s own pages and web searches. Not confirmed until you confirm them and save.', 'record-hint'),
        el('ul', { className: 'found-list' }, ...here.map(({ p, at }) => el('li', {},
          group('found-who', el('a', { href: personLink(lead.id, at.key), textContent: p.name }), at.role ? text('span', at.role) : ''),
          group('found-reach', ...[
            p.email && workEmail(p.email) && emailLink({ email: p.email }),
            p.office && workEmail(p.office) && el('span', {}, 'Church office ', emailLink({ email: p.office })),
            p.phone && el('a', { href: 'tel:' + p.phone.replace(/[^+\d]/g, ''), textContent: p.phone }),
            p.linkedin && linkedinProfile(p.linkedin) && link(p.linkedin, 'LinkedIn'),
            ...[['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X']].map(([k, w]) => /^https:\/\//.test(p[k] ?? '') && link(p[k], w)),
          ].filter(Boolean)),
          group('found-from', ...(at.found ?? [{ source: at.source ?? 'A list', url: at.url }]).slice(0, 3).map(f => f.url && /^https:/.test(f.url) ? link(f.url, f.source) : text('small', f.source))),
          button("Confirm", () => { people.stage(asContact({ p, at })); }, "textbtn")))));
    })().catch(() => {});
    return box;
  }
  const structure = structureView(lead, () => switchTo('Chart'));
  // The record and the views of it are on the left; the assistant that helps fill the record in is on the right, on its own.
  const assistHead = group('assist-head', group('assist-label', text('strong', 'Assistant'), text('span', 'Finds what is new and offers it')));
  const panes = group('record-panes', sections, tabs, details, assistHead, assistant.node, dossier, structure.node);
  foldPanel(panes, assistHead);
  const wide = () => !tabs.querySelector('[data-panel="Assistant"]').getClientRects().length;
  function review(key, name) {
    chooseSection('organization');
    changed(name + ' added to the form. Review before saving.');
    if (tabs.querySelector('[data-panel="Details"]').getClientRects().length) switchTo('Details');
    const { input } = fields.get(key);
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'center' });
  }
  function switchTo(panel) {
    chat.panel = panel;
    const next = place({ organization: lead.id, ...(panel === 'Research' ? { report: '1' } : panel === 'Details' ? { section } : structurePanels.some(([name]) => name === panel) ? { panel } : {}) });
    if (location.pathname + location.search !== next && shell.isConnected) history.replaceState(history.state, '', next);
    panes.dataset.panel = panel;
    // Beside the assistant, the left shows the record when the assistant is what was asked for.
    panes.dataset.left = panel === 'Assistant' ? 'Details' : panel;
    void structure.draw(panel);
    // One row of tabs, each a view of the record. The org chart is a way to see People; the full report and where each fact came from are Sources & notes.
    const left = panel === 'Assistant' && wide() ? 'Details' : panel;
    const on = left === 'Details' ? section : left === 'Chart' ? 'contacts' : left === 'Graph' ? 'Graph' : ['Research', 'About'].includes(left) ? 'notes' : left;
    for (const b of tabs.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === on));
  }
  for (const [key, label, panel] of TABS) {
    const tab = button(label, () => {
      if (panel === 'Assistant') { openPanel(panes); return switchTo('Assistant'); }
      if (panel !== 'Details') return switchTo(panel);
      chat.panel = 'Details';
      chooseSection(key);
    });
    Object.assign(tab.dataset, { panel, tab: key });
    if (key === 'alerts') paintAlerts(alertTab = tab, alertLook);
    tabs.append(tab);
  }
  shell.replaceChildren(head, duplicatesPanel(lead, () => location.reload()), status, panes);
  switchTo(chat.panel);
  const value = k => fields.get(k).input.value.trim();
  const topic = fields.get('topics').input;
  let saving = false, committing = false, sentForm, savedNote = '';
  const returning = head.querySelector('.lead-back');
  const canReturn = () => committing && fingerprint() === sentForm;
  function checkLinks() {
    const included = new Set([value('website'), ...profiles.values().map(s => s.url)].map(canonical));
    for (const option of shell.querySelectorAll('[data-site-url]')) {
      option.disabled = included.has(canonical(option.dataset.siteUrl));
      option.textContent = option.disabled ? 'In form' : 'Use link';
    }
  }
  function changed(message = '') {
    checkLinks();
    dossier.syncReview();
    let dirty = profiles.dirty() || ids.dirty();
    for (const { input, original } of fields.values()) {
      input.classList.toggle('staged', input.value !== original);
      dirty ||= input.value !== original;
    }
    people.sync();
    dirty ||= people.dirty();
    noteSummary.textContent = value('notes') || 'Add anything stewards should know.';
    const list = topics(topic.value);
    topic.setCustomValidity(list.length > 8 || list.some(t => t.length > 40) ? 'Enter up to eight topics of 40 characters each.' : '');
    const citations = currentEvidence();
    sources.replaceChildren(...citations.map(item =>
      group('record-source', text('strong', fields.get(item.field).label), cite(item))));
    const filing = lead.notes?.match(/CO filing (\d+)/i)?.[1];
    if (filing && !citations.some(item => item.url?.includes('documentid=' + filing))) {
      sources.append(cite({ source: 'Colorado filing ' + filing,
        url: 'https://data.colorado.gov/resource/7jm9-f28m.json?documentid=' + filing + '&$select=documentid,filingdate,statementofpurpose' }));
    }
    save.disabled = reset.disabled = !dirty || saving;
    save.setAttribute('aria-busy', String(committing));
    save.textContent = committing ? 'Saving…' : 'Save changes';
    returning.setAttribute('aria-disabled', String(saving && !canReturn()));
    status.textContent = committing ? (canReturn() ? 'Saving… You can go back to the directory or keep editing.'
      : 'Saving the previous edits. Stay here to save the newer changes.')      : message || (dirty ? 'Unsaved changes' : '');
    status.classList.remove('problem');
  }
  const leave = () => {
    if (saving || (edits() && !confirm('Discard unsaved changes to this organization?'))) return false;
    forgetSubmission(chat.key);
    return true;
  };
  returning.onclick = event => { if (!canReturn() && !leave()) event.preventDefault(); };
  facts.oninput = () => changed();
  facts.addEventListener('invalid', event => {
    chooseSection(Object.keys(panels).find(key => panels[key].contains(event.target)) ?? 'organization');
    switchTo('Details');
  }, true);
  shell.onkeydown = event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!save.disabled) facts.requestSubmit();
    }
  };
  save.title = 'Save changes (Ctrl or ⌘ + S)';
  facts.onsubmit = async event => {
    event.preventDefault();
    if (saving || save.disabled) return;
    const [authority, number] = value('registration').split(':');
    const submitted = new Map([...fields].map(([key, field]) => [key, field.input.value]));
    const roster = people.snapshot();
    const addresses = profiles.snapshot(), chosen = ids.dirty() ? ids.values() : null;
    const args = { candidate: lead.id, version: stillClashes() ? theirs.version : lead.updatedAt, contact: roster.contacts[0] ?? null, contacts: roster.contacts };
    if (!managed) Object.assign(args, { sites: addresses.sites, name: value('name'), street: value('street'), postalCode: value('postalCode'), city: value('city'), state: value('state'),
      topics: topics(value('topics')), website: value('website'), source: value('source'),
      registration: number ? { authority, number } : null, mission: value('mission'), ein: value('ein'), evidence: currentEvidence(),
      ...Object.fromEntries(['phone', 'email', 'meetings', 'tradition', 'founded', 'size', 'about', 'beliefs'].map(k => [k, value(k)])), ...Object.fromEntries(LISTS.map(k => [k, listOf(value(k))])),
      notes: value('notes') });
    sentForm = fingerprint();
    const { promise, resolve } = Promise.withResolvers();
    const job = { key: chat.key, id: lead.id, name: lead.name, shell, done: promise, state: 'saving' };
    submissions.set(chat.key, job);
    window.addEventListener('beforeunload', warnOnExit);
    committing = saving = true;
    const done = savedNote || 'Saved';
    savedNote = '';
    changed();
    let confirmed;
    try {
      const saved = await recordProfile(args);
      if (saved) saved.otherIds = lead.otherIds ?? [];
      if (saved?.id !== lead.id || !saved.updatedAt) throw Error('Could not confirm this save. Refresh before trying again.');
      // Only acknowledge the submitted snapshot. Preserve typing that occurred
      // while Home checked access and the workspace recorded this revision.
      const stageChanged = saved.status !== lead.status;
      for (const key of Object.keys(lead)) if (!(key in saved)) delete lead[key];
      Object.assign(lead, saved);
      theirs = null;
      confirmed = saved;
      publish(saved);
      for (const [key, field] of fields) {
        const original = savedValue(saved, key);
        if (field.input.value === submitted.get(key) && field.input.value !== original) field.input.value = original;
        field.original = original;
      }
      restoreEvidence();
      roster.accept(contactsOf(saved));
      addresses.accept(saved.sites);
      if (chosen) {
        // The record is saved by now. If this part fails, the chosen numbers stay on the form as unsaved.
        try { saved.otherIds = lead.otherIds = await keepIds(lead.id, chosen); publish(saved); if (JSON.stringify(ids.values()) === JSON.stringify(chosen)) ids.reset(); ids.say(''); }
        catch (error) { ids.say('The details were saved. These IDs were not: ' + error.message); }
      }
      title.textContent = title.title = saved.name;
      committing = saving = false;
      if (stageChanged && !dirtyForm() && shell.isConnected) {
        show(shell, lead, chat, drafts, view, publish);
        shell.querySelector('.record-status').textContent = done;
        return;
      }
      // The saved record brings its own copy of each report. Draw from it, so what is left can still be used.
      refreshDossier();
      assistant.refresh();
      changed(dirtyForm() ? 'Saved · New edits are unsaved' : done);
    } catch (error) {
      committing = saving = false;
      changed(error.message);
      status.classList.add('problem');
    } finally {
      // A browser Back or sidebar click can detach the editor even with newer
      // edits. Retain those edits too, without silently submitting them.
      if (!confirmed) job.state = 'failed';
      else if (!shell.isConnected && dirtyForm()) job.state = 'edited';
      else forgetSubmission(job.key);
      resolve(confirmed);
    }
  };
  for (const [key, name] of [['organization', 'Organization'], ['contacts', 'Contacts'], ['financials', 'Financials'], ['notes', 'Notes & sources'], ['alerts', 'Alerts']]) {
    const tab = button(name, () => chooseSection(key));
    tab.dataset.sectionKey = key;
    sections.append(tab);
  }
  function chooseSection(key) {
    section = key;
    for (const [name, pane] of Object.entries(panels)) pane.hidden = name !== section;
    for (const tab of sections.children) tab.setAttribute('aria-pressed', String(tab.dataset.sectionKey === key));
    details.scrollTop = dossier.scrollTop = 0;
    panes.dataset.sectionKey = key;
    dossier.focusSection(key);
    switchTo(chat.panel);
    checkLinks();
  }
  chooseSection(section);
  dossier.focusSection(section,true);
  changed();
  assistant.start();
  title.focus({ preventScroll: true });

}
