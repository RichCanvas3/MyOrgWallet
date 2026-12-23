// The full report on one organization, from Salt Exchange's dossier. It is read here by stewards only. A published role never grants authority.
import { personFace } from './person-photos.js';
import { boardRole, personKey } from '../../sos-lookup-mcp/src/profile/person-record';
import { account, el, loadingBlock } from './session.js';
import { contactOptions, linkedinProfile, workEmail } from '../../sos-lookup-mcp/src/profile/contact-options';
import { emailLink } from './contact-links.js';
import { canonical, researchLinks, siteOptions } from './lead-sites.js';
import { researchPurposes, reusableResearch } from '../../sos-lookup-mcp/src/profile/organization-research';
import { pasteProfile, recordUpdate } from './record-update.js';

/** The Colorado register's own entry, when the report has it. */
const companyRecord = report => {
  const id = report?.identifiers?.corporate, url = 'https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=' + id + '&';
  if (!report?.resolved || report.identityChanged || !/^\d{11}$/.test(id)) return;
  return report.sources.find(s => s.id === 'co-company' && s.outcome === 'ok' && s.url?.startsWith(url) && Number.isFinite(Date.parse(s.observedAt)));
};
const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const group = (className, ...kids) => el('div', { className }, ...kids);
const button = (label, onclick, className = 'outline') =>
  el('button', { type: 'button', textContent: label, className, onclick });
const details = (title, ...kids) => el('details', {}, text('summary', title), ...kids);
const label = (title, control) => el('label', {}, title, control);
const when = value => value ? new Date(value).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
const safe = url => {
  try {
    const link = new URL(url);
    return link.protocol === 'https:' && !link.username && !link.password;
  } catch { return false; }
};
const link = (url, name) => safe(url)
  ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: name + ' ↗' }) : text('span', name);

const outcomes = {
  ok: 'Checked', partial: 'Partial', not_found_in_source: 'No match in this source',
  ambiguous_match: 'Conflicting matches', unsupported_record_type: 'Record type unsupported',
  access_required: 'Access required', rate_limited: 'Rate limit reached',
  source_unavailable: 'Source unavailable', parse_failed: 'Could not read source',
};
const date = value => value?.slice(0, 10);
const list = items => el('ul', {}, ...items.map(item => text('li', item)));
const hint = message => text('p', message, 'dossier-hint');
const flag = outcome => text('span', outcomes[outcome] || outcome, outcome === 'ok' ? 'checked' : 'limited');
const hasEmail = item => workEmail(item.email ?? '');
const supported = source => ['ok', 'partial'].includes(source.outcome);
const relatedTo = (report, item) => item.related || report.related.some(org => org.toLowerCase() === item.organization.toLowerCase());
export const websiteConcern = report => report?.findings.find(fact => /^website integrity$/i.test(fact.label));
function mismatched(report, lead) {
  if (report.identityChanged === true) return true;
  const { ein, corporate } = report.identifiers;
  return Boolean((ein && lead.ein && ein.replace('-', '') !== lead.ein.replace('-', '')) ||
    (corporate && lead.registration && (lead.registration.authority !== 'RA000599' || lead.registration.number !== corporate)));
}
export function identifierConflict(report, lead) {
  // Match the vault's stop conditions for reuse. A failed lookup leaves the
  // last matched report available, but a subsequent identity dispute blocks it.
  return mismatched(report, lead) || (lead.research?.indexOf(report) > 0 && report.resolved && !reusableResearch(lead).includes(report));
}

function evidenceFor(report) {
  const sources = new Map(report.sources.map(source => [source.id, source]));
  const cited = record => [...new Set(record.refs)].map(id => sources.get(id)).filter(Boolean);
  const refs = record => group('dossier-refs', ...cited(record).map(item => {
    const checked = item.observedAt && (item.method === 'Dated snapshot' ? 'Snapshot ' : item.method === 'Public page read by AI' ? 'Read by AI ' : 'Checked ') + date(item.observedAt);
    const title = item.label.replace(/ · dated snapshot$/i, '');
    return link(item.url, [title, item.id === 'co-company' ? '' : date(item.date), checked].filter(Boolean).join(' · '));
  }));
  return { cited, refs };
}

const warning = 'Use this contact for an introduction. Confirm current affiliation and authority before granting access or accepting a decision.';

// Only a source can supply a person's channels. Never fill a missing email or
// phone with the office line or with a similarly named person's information.
function channels(contact, interactive, lead, report) {
  const box = group('dossier-channels');
  const status = el('span', { className: 'dossier-hint', role: 'status' });
  const append = (kind, value, node) => {
    const row = group('channel-value', node);
    if (interactive) row.append(button('Copy ' + kind, async () => {
      try {
        await navigator.clipboard.writeText(value);
        status.textContent = 'Copied ' + kind + '.';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = 'Clipboard unavailable. Copy the selected text or link manually.';
      }
    }, 'textbtn'));
    box.append(row);
  };
  if (hasEmail(contact)) append('email', contact.email, interactive
    ? emailLink(contact)
    : text('span', contact.email));
  else box.append(text('span', 'No published email', 'channel-missing'));
  if (contact.phone && /^\+?[\d ().-]{7,28}$/.test(contact.phone)) {
    const href = 'tel:' + contact.phone.replace(/[^+\d]/g, '');
    append('phone', contact.phone, interactive ? el('a', { href, textContent: contact.phone, ariaLabel: 'Call ' + contact.phone }) : text('span', contact.phone));
  }
  const profile = contact.linkedin;
  if (linkedinProfile(profile)) {
    const direct = link(profile, profile.replace(/^https:\/\/(www\.)?/i, ''));
    direct.ariaLabel = 'Open LinkedIn profile for ' + contact.name + ' · ' + direct.textContent;
    direct.title = profile;
    append('LinkedIn', profile, interactive ? direct : text('span', profile));
  }
  else if (interactive && contact.name && contact.organization) {
    // A manual search is not evidence of a profile. Include public fields only.
    const query = new URLSearchParams({ keywords: contact.name + ' ' + contact.organization });
    const search = link('https://www.linkedin.com/search/results/people/?' + query, 'Search LinkedIn by name');
    search.className = 'channel-search';
    search.title = 'Opens search results for ' + contact.name + ' at ' + contact.organization;
    box.append(group('channel-lookup', text('span', 'No LinkedIn profile in this source'), search));
  }
  box.append(status);
  return box;
}

/** Board members a report names who are not among the contacts as board members yet. */
function unsavedBoard(report, lead) {
  const held = (lead.contacts ?? (lead.contact ? [lead.contact] : [])).filter(c => c.board).map(c => c.name.toLowerCase());
  return [...new Map(report.people.filter(p => !p.related && p.organization === lead.name && boardRole(p.role) && !held.includes(p.name.toLowerCase())).map(p => [p.name.toLowerCase(), p])).values()];
}
function peopleSection(report, lead, options, editable, evidence, { people, offices, primary }) {
  const section = group('dossier-people', text('h3', 'People and roles · ' + people.length));
  const counts = [['email','work email'],['linkedin','LinkedIn profile'],['phone','work phone']].map(([field, name]) => {
    const total = new Set(people.filter(p => !p.related && p[field]).map(p => p[field])).size;
    return total ? total + ' ' + name + (total > 1 ? 's' : '') : '';
  }).filter(Boolean);
  if (counts.length) section.append(hint(counts.join(' · ')));
  if (!people.length) section.append(hint('No named contact was found in these sources.'));
  else if (editable && lead.contact) section.append(hint('Add people to the contact list, then review and save.'));
  const listed = editable ? unsavedBoard(report, lead) : [];
  if (listed.length && options.saveBoard) section.append(group('dossier-board', text('strong', listed.length + (listed.length === 1 ? ' person here is on the board and not saved' : ' people here are on the board and not saved')),
    hint('Save them as board members. Nobody is emailed.'), button(listed.length === 1 ? 'Save them' : 'Save all ' + listed.length, options.saveBoard)));
  const outreach = editable && report.resolved;
  function card(contact) {
    const first = contact === primary;
    const named = Boolean(contact.name);
    const related = relatedTo(report, contact);
    const sources = evidence.cited(contact).filter(supported);
    const active = Boolean(editable && report.resolved && sources.length);
    const entry = group((named ? 'dossier-person' : 'dossier-office') + (first ? ' dossier-contact' : ''));
    if (first) entry.append(text('strong', 'Recommended contact', 'dossier-label'));
    const role = [contact.role, contact.organization].filter(Boolean).join(' · ');
    const filed = /^Reported role\b/i.test(contact.currentness) || sources.length && sources.every(s => /^co-|^irs-|^filing$/.test(s.id));
    const saved = named && (lead.contacts ?? (lead.contact ? [lead.contact] : [])).find(c => c.name?.toLowerCase() === contact.name.toLowerCase());
    const badges = group('dossier-row', ...(saved ? [personFace(lead.id, personKey(saved), saved.name)] : []), text(first ? 'h3' : 'strong', contact.name || contact.organization, 'person-name'));
    if (related) badges.append(text('span', 'Related organization', 'affiliation-tag'));
    entry.append(badges);
    if (named) entry.append(text('p', role));
    if (first && named) {
      entry.append(evidence.refs(contact));
    }
    const checked = date(contact.date);
    const info = [filed ? 'Filing · current role unconfirmed' : '', checked && !contact.currentness?.includes(checked) ? checked : '',
      !filed && contact.currentness].filter(Boolean);
    const context = group('dossier-row role-context', hint(info.join(' · ')));
    if (!first && named && sources.length) context.append(details('Sources · ' + sources.length, evidence.refs(contact)));
    if (info.length || context.childElementCount > 1) entry.append(context);
    entry.append(channels(contact, active && outreach, lead, report));
    if (active) {
      const actions = group('dossier-actions contact-actions');
      if (named) actions.append(button('Add contact to form', () => options.stageContact(contact)));
      else if (!related && contact.organization === lead.name)
        actions.append(button('Use office contact', () => options.stageContact({ ...contact, role:'Organization office' })));
      if (actions.childElementCount) entry.append(actions);
    }
    if (contact.ask) entry.append(group('contact-question', text('strong', 'What to ask'), text('p', contact.ask)));
    if (first) entry.append(details('Why this contact?', ...(contact.why ? [text('p', contact.why)] : []), hint(warning)));
    else if (contact.why) entry.append(text('p', contact.why));
    if (!named) entry.append(evidence.refs(contact));
    return entry;
  }
  const officePage = report.sources.find(s => s.id === 'official-office' && s.method === 'Official website' && s.outcome === 'ok' && safe(s.url));
  const routing = group('dossier-offices', text('h3', 'Office contacts · ' + (offices.length + Number(!!officePage))),
    hint('Ask the office who handles this request. These channels reach the organization.'),
    ...(officePage && outreach ? [link(officePage.url, 'Open office contact page')] : []), ...offices.map(card));
  const hasOffice = offices.length || officePage && outreach;
  if (!primary && hasOffice) section.append(routing);
  const ordered = primary ? [primary, ...people.filter(p => p !== primary)] : people;
  if (primary) section.append(card(primary));
  section.append(...ordered.slice(primary ? 1 : 0, 3).map(card));
  if (people.length > 3) section.append(details('More people · ' + (people.length - 3), ...ordered.slice(3).map(card)));
  if (primary && hasOffice) section.append(routing);
  return section;
}

// Only a Colorado business number may become a Colorado registration. A charity filing cannot.
function identifiersOf(lead, report, cited) {
  return ['ein', 'corporate'].flatMap(key => {
    const value = report.identifiers[key], registry = key === 'corporate' && companyRecord(report);
    const finding = registry ? { refs:[registry.id] } : value && report.findings.find(row => row.value === value);
    const primary = finding && cited(finding).find(supported);
    if (!primary || !(key === 'ein' ? /^\d{2}-?\d{7}$/.test(value) : registry)) return [];
    return [{ field:key === 'ein' ? 'ein' : 'registration', value:key === 'ein' ? value : 'RA000599:' + value, primary, refs:finding.refs }];
  });
}

const profileLabels = { name:'Legal name', mission:'Mission', city:'City', state:'State', website:'Website', topics:'Suggested topics' };
// Only explicit, supported proposals can reach the editor. Free text, grant
// history and affiliations are evidence to read, never inferred endorsements.
function suggestions(lead, report, contacts, cited, options, editable) {
  const items = [];
  const offer = (record, row) => {
    const source = cited(record).find(s => supported(s) && safe(s.url));
    if (source) items.push({ ...row, source, refs:record.refs });
  };
  for (const fact of report.profile ?? []) {
    if (!Object.hasOwn(profileLabels, fact.field)) continue;
    const prior = lead[fact.field];
    const current = Array.isArray(prior) ? prior.join(', ') : prior;
    const value = fact.field === 'topics' ? [...new Set([...(prior || []), ...fact.value].map(v=>v.toLowerCase()))].join(', ') : fact.value;
    offer(fact, { label:profileLabels[fact.field], field:fact.field, value, current });
  }
  for (const site of siteOptions(lead, report)) {
    if (!site.refs) continue; // A separate directory hint is outside this saved report.
    if (site.platform === 'Website') {
      if (!items.some(i => i.field === 'website' && canonical(i.value) === canonical(site.url)))
        offer(site, { label:'Website', field:'website', value:site.url, current:lead.website });
    } else offer(site, { label:site.platform, site, value:site.url });
  }
  const same = s => s.trim().replace(/\s+/g, ' ').toLowerCase();
  // Similar spellings warrant review. They are never proof of a shared identity.
  const nameKey = name => {
    const words = same(name).replace(/['’.-]/g,'').split(' ');
    return words[0] + ' ' + words.at(-1);
  };
  for (const contact of [...contacts.people, ...contacts.offices]) {
    if (relatedTo(report, contact) || same(contact.organization) !== same(lead.name)) continue;
    const label = contact.name || 'Organization office';
    offer(contact, { label, person:contact.name ? contact : { ...contact, role:label },
      value:[contact.role,contact.email,contact.phone,contact.linkedin].filter(Boolean).join(' · '),
      ...(/registered agent/i.test(contact.role) && { ask:'Receives legal mail. This does not show who runs the organization' }),
      ...(options.onRecordAs?.(contact.name) && { hold:options.onRecordAs(contact.name) }) });
  }
  if (editable) for (const { field, value, primary, refs } of identifiersOf(lead, report, cited))
    items.push({ field, label:field === 'ein' ? 'EIN' : 'State registration', value, source:primary, refs, current:options.valueOf(field) });
  // A saved copy of an old website must not bypass a later warning.
  const concern = lead.research.slice(0, lead.research.indexOf(report) + 1).some(websiteConcern);
  for (const row of items) {
    if (row.field && items.some(other => row.field === other.field && same(row.value) !== same(other.value)))
      row.conflict = 'Sources disagree';
    if (row.person?.name && items.some(other => other !== row && other.person?.name && nameKey(other.person.name) === nameKey(row.person.name)))
      row.conflict = 'Similar names or roles · Review in People';
    if (concern && (row.field === 'website' || row.site || cited(row).some(s => s.method === 'Official website')))
      row.conflict = 'Confirm website information separately';
  }
  return items;
}

const usd = new Intl.NumberFormat('en-US', { style:'currency', currency:'USD', minimumFractionDigits:0, maximumFractionDigits:2 });
const measures = { revenue:'Revenue', expenses:'Expenses', assets:'Assets', liabilities:'Liabilities', netAssets:'Net assets',
  programExpenses:'Program expenses', grantsPaid:'Grants paid', employees:'Employees' };
const financialNote = fact => /^(IRS financial summary|Program expense difference)/i.test(fact.label);
function financialEvidence(report, refs, findingRow) {
  const section = group('dossier-financial', text('h3', 'Financial records'),
    hint('Reported USD by period. A missing figure is unknown. Overlapping filings are shown separately.'));
  for (const fact of report.findings.filter(financialNote)) section.append(findingRow(fact));
  const periods = [...(report.financials ?? [])].sort((a,b) => b.period.localeCompare(a.period));
  for (const row of periods) {
    const values = el('dl', {});
    for (const [field,label] of Object.entries(measures)) {
      const value = row[field];
      if (Number.isFinite(value)) values.append(el('div', {}, text('dt', label),
        text('dd', field === 'employees' ? value.toLocaleString('en-US') : usd.format(value))));
    }
    if (values.childElementCount)
      section.append(group('dossier-entry', text('strong', 'Period ending ' + row.period), values, refs(row)));
  }
  if (report.funding?.length) {
    section.append(text('h3', 'Reported funding', 'dossier-funding'),
      hint('These records describe past funding. A grant alone does not establish a current relationship or endorsement.'));
    for (const row of report.funding) section.append(group('dossier-entry', group('dossier-row',
      text('strong', row.funder), text('strong', usd.format(row.amount))), text('p', row.period + ' · ' + row.basis), refs(row)));
  }
  return section;
}

const isOverview = fact => /^(?:Possible o|O)verview$/.test(fact.label);
function reportView(report, lead, options, latest, section) {
  const { cited, refs } = evidenceFor(report);
  const content = group('dossier-results');
  const conflict = identifierConflict(report, lead);
  const canStage = !conflict && report.resolved && lead.status !== 'Closed';
  const editable = latest && canStage;
  content.append(group('dossier-summary', text('h3', report.purpose === 'Everything' ? 'Full organization research' : report.purpose + ' research'),
    hint(when(report.at) + ' · ' + (conflict ? 'Identifiers differ' : report.resolved ? 'Identity matched' : 'Identity unresolved')), text('p', report.summary)));
  // What the pages say, in a few sentences, each checked against what it cites.
  const overview = report.findings.find(isOverview);
  if (overview) content.append(group('dossier-summary dossier-overview', text('strong', overview.label === 'Overview' ? 'What it does' : 'What it may be · identity not confirmed'),
    text('p', overview.value), hint(overview.status), refs(overview)));
  const concern = websiteConcern(report);
  const contacts = contactOptions(report);
  const unique = new Set();
  contacts.people = contacts.people.filter(person => {
    const key = JSON.stringify([person.name,person.role,person.organization,person.date,person.currentness,person.related,person.refs]);
    if (unique.has(key)) return false;
    unique.add(key);
    return true;
  });
  if (canStage && options.previewResearch && options.stageResearch && ['organization','contacts'].includes(section)) {
    const items = suggestions(lead, report, contacts, cited, options, editable)
      .filter(item => (section !== 'contacts' || item.person) && (latest || item.field !== 'name'));
    if (items.length || section === 'organization') content.append(recordUpdate({ lead, report, items, refs, options,
      missing:section === 'organization', title:section === 'contacts' ? 'People to add to the record' : 'Update this record' }));
  } else if (section === 'organization' && report.profile?.length) {
    const profile = details('Researched profile', ...report.profile.filter(fact => Object.hasOwn(profileLabels, fact.field))
      .map(fact => group('dossier-entry', text('strong', profileLabels[fact.field]),
        text('p', Array.isArray(fact.value) ? fact.value.join(', ') : fact.value), refs(fact))));
    content.append(profile);
  }
  // The record comes first. Everything behind it stays one click away.
  const head = content;
  const folded = section === 'organization' && content.querySelector('.record-update');
  const rest = folded ? group('dossier-results') : content;
  if (folded) head.append(el('details', { className:'dossier-full', open:!!options.drafts.fullReport,
    ontoggle:event => { options.drafts.fullReport = event.target.open; } }, text('summary', 'Full report · people, filings and sources'), rest));
  const jumps = group('dossier-jumps');
  rest.append(jumps);
  if (concern) rest.append(group('dossier-boundary', text('strong', concern.label), text('p', concern.value), refs(concern)));
  const sites = researchLinks(lead, report, editable && report.resolved ? options.stageSite : null);
  if (!sites.hidden) rest.append(sites);
  // A recommended contact can be written to or invited from here, so it stays in view.
  const peopleNode = peopleSection(report, lead, options, editable, { cited, refs }, contacts);
  if (folded && contacts.primary) folded.after(peopleNode);
  else rest.append(peopleNode);
  if (report.related.length) {
    rest.append(group('dossier-boundary', text('strong', 'Related organizations'), list(report.related),
      hint('Keep these records separate. A published role at a related organization does not establish authority here.')));
  }
  const ids = group('dossier-identifiers', text('h3', 'Identifiers'));
  const proposed = [];
  for (const [key, name] of [['ein', 'Federal EIN'], ['corporate', 'Colorado business ID'], ['charity', 'Charity registration'], ['document', 'Filing document']]) {
    const value = report.identifiers[key];
    const registry = key === 'corporate' && companyRecord(report);
    const finding = registry ? {refs: [registry.id]} : value && report.findings.find(row => row.value === value);
    const item = group('dossier-id', text('span', name), text('strong', value || 'Unconfirmed'));
    item.dataset.identifier = key;
    item.tabIndex = -1;
    const primary = finding && cited(finding).find(source => ['ok', 'partial'].includes(source.outcome));
    if (finding) item.append(refs(finding));
    // Only a Colorado business number may become a Colorado registration. A charity filing cannot.
    const federal = key === 'ein' && /^\d{2}-?\d{7}$/.test(value);
    const state = registry;
    if (key === 'corporate' && value) {
      const saved = lead.registration;
      item.append(hint(!registry ? 'A matching Colorado business record is still needed. Check the source before linking this ID.' :
        saved && (saved.number !== value || saved.authority !== 'RA000599') ?
          'Saved ID · ' + saved.number + '. Resolve this conflict first.' :
        saved ? 'On the record.' :
        'Not on the record yet.'));
    }
    if (editable && report.resolved && primary && (federal || state)) {
      const field = federal ? 'ein' : 'registration';
      const formatted = federal ? value : 'RA000599:' + value;
      const saved = federal ? lead.ein : lead.registration && lead.registration.authority + ':' + lead.registration.number;
      if (saved && federal) item.append(hint(saved.replace('-', '') === formatted.replace('-', '') ? 'On record' : 'Differs from the saved record. Check identity first.'));
      if (!saved) {
        const fact = { field, value:formatted, item:{ field, source:primary.label.slice(0,160),
          ...(safe(primary.url) ? { url:primary.url } : {}), ...(primary.observedAt ? { observedAt:primary.observedAt } : {}) } };
        proposed.push(fact);
        item.append(button(federal ? 'Add EIN to form' : 'Add registration to form',
          () => options.stageIdentifier(field, formatted, fact.item)));
      }
    }
    ids.append(item);
  }
  if (proposed.length === 2 && options.stageIdentifiers)
    ids.append(button('Use both identifiers', () => options.stageIdentifiers(proposed)));
  if (proposed.length) ids.append(hint('Save the identifiers that match.'));
  rest.append(ids);
  const findingRow = fact => group('dossier-entry', text('strong', fact.label), text('p', fact.value),
    ...(fact.status ? [hint(fact.status)] : []), refs(fact));
  if (report.financials?.length || report.funding?.length || report.findings.some(financialNote))
    rest.append(financialEvidence(report, refs, findingRow));
  if (report.questions.length) rest.append(group('dossier-questions', text('h3', 'Open questions'), list(report.questions)));
  const limits = report.findings.filter(fact => fact.status === 'coverage gap' || fact.label === 'IRS filing requirement');
  if (limits.length) rest.append(group('dossier-questions', text('h3', 'Filing limits'), ...limits.map(findingRow)));
  const categories = [
    ['Conflicts','Conflicting evidence', /conflict|disagree|mismatch|ambiguous|difference|cross-check/i],
    ['Web','Found on the web · check each one', /^possible |on public pages/i],
    ['Programs','Programs and resources', /resource|program|initiative|service/i],
    ['Affiliations','Affiliations and potential partners', /affiliat|partner|network|membership|collaborat|related|coalition/i],
    ['Filings','Filing history', /history|filing|financ|form 990|tax|irs|revenue|asset|expense/i],
    ['Facts','Organization facts', /.*/],
  ].map(([label,name,pattern]) => ({label, name, pattern, rows:[]}));
  for (const fact of report.findings) {
    if (limits.includes(fact) || fact === concern || isOverview(fact) || financialNote(fact)) continue;
    categories.find(group => group.pattern.test(fact.label + ' ' + (fact.status || ''))).rows.push(fact);
  }
  const findings = [];
  for (const {label,name,rows} of categories) {
    if (!rows.length) continue;
    const box = details(name + ' · ' + rows.length, ...rows.map(findingRow));
    box.open = label === 'Conflicts' || label === 'Web';
    box.className = 'dossier-findings';
    rest.append(box);
    findings.push([label, box]);
  }
  const coverage = details('Research coverage · ' + report.coverage.length,
    ...report.coverage.map(step => group('dossier-entry', group('dossier-row', text('strong', step.label), flag(step.outcome)), hint(step.detail))));
  coverage.open = report.coverage.length <= 5;
  rest.append(coverage);
  const sources = details('Source evidence · ' + report.sources.length,
    ...report.sources.map(source => group('dossier-entry', group('dossier-row', link(source.url, source.label), flag(source.outcome)),
      hint([source.date && 'Dated ' + date(source.date), source.period, 'Checked ' + when(source.observedAt), source.method].filter(Boolean).join(' · ')),
      ...(source.detail ? [text('p', source.detail)] : []), ...(source.hash ? [text('code', 'Extract SHA-256 · ' + source.hash)] : []))));
  rest.append(sources);
  rest.append(details('Research record', hint('Run ' + report.id), hint('Requested by ' + report.by), hint(when(report.at))));
  for (const [label,target] of [['People', '.dossier-people'], ['Identifiers', '.dossier-identifiers'],
    ['Financials', '.dossier-financial'], ['Funders', '.dossier-funding'], ['Questions', '.dossier-questions'],
    ...findings, ['Sources', sources]]) {
    const node = typeof target === 'string' ? head.querySelector(target) : target;
    if (node) jumps.append(button(label, () => {
      if (node.tagName === 'DETAILS') node.open = true;
      node.tabIndex = -1;
      node.focus({preventScroll:true});
      node.scrollIntoView({block:'start'});
    }, 'textbtn'));
  }
  return content;
}

export function leadDossier(lead, options) {
  const panel = el('section', { className: 'lead-dossier', ariaLabel: 'Organization research', tabIndex: 0 });
  const history = lead.research ?? [];
  const purpose = el('select', { ariaLabel: 'Research purpose' }, ...researchPurposes.map(value =>
    el('option', { value, textContent: value, selected: value === history[0]?.purpose })));
  const status = el('div', { role: 'status', className: 'dossier-status' });
  const submit = button(history.length ? 'Refresh research' : 'Run research', async () => {
    purpose.disabled = submit.disabled = true;
    status.replaceChildren(loadingBlock('Research in progress…'),
      hint('Checking published sources. You can review the findings and any gaps when the search finishes.'));
    try {
      await options.start(purpose.value);
    } catch (error) {
      status.replaceChildren(text('p', error.message, 'problem'));
    } finally {
      purpose.disabled = submit.disabled = false;
    }
  }, '');
  const toolbar = group('dossier-run', label('Research purpose', purpose), submit);
  const title = text('h2', 'Organization research');
  const leadIn = group('dossier-focus');
  const focus = {
    registry: ['Colorado registry check','Identity',['Compare the legal name and city with Colorado’s business register.','Use the business ID for registration. Charity and filing numbers identify different records.']],
    organization: ['Organization research','Everything',['Match the organization to registration and tax filings.','Find its mission, programs, locations, website and public profiles.','Look for leadership, office contacts, financial records, funders and partnerships.']],
    contacts: ['Contact research','Everything',['Find who manages the program and who can represent the organization.','Check dated evidence of a current role and direct professional contact details.']],
    financials: ['Funding research','Program fit',['Check grants and campaigns on their filings and public pages.','Find who funds them now.']],
    alerts: ['Risk research','Everything',['Check each register, filing and report behind an alert.','Find what the organization has said about it.']],
    notes: ['Evidence research','Everything',['Check filing dates and the original sources behind each claim.','Find conflicting information and questions for the organization.']],
  };
  const responsibility = hint('');
  panel.append(title, responsibility);
  const transferred = false;
  if (lead.status === 'Closed') {
    purpose.disabled = submit.disabled = true;
    status.append(hint('Reopen this organization to run new research.'));
  }
  const results = group('dossier-history');
  const reuse = hint(history.length ? 'Reuse a saved report below. Refresh to check the web and save a new dated report.'
    : 'Everything checks all available sources. The report stays with this organization in the directory.');
  panel.append(toolbar, reuse, status);
  if (transferred) panel.append(hint('Approved partners can review eligible details in Organization profile. Their profile stays unchanged until they save.'));
  const managedRecord = transferred || lead.status === 'Closed';
  const noted = history[0]?.resolved && history[0].profile?.length;
  const paste = !managedRecord && options.stageResearch ? pasteProfile({ lead, options, open:!noted && !lead.mission }) : null;
  panel.append(leadIn, ...(paste ? [paste] : []), results);
  const select = el('select', { ariaLabel: 'Research history' }, ...history.map((report, index) =>
    el('option', { value: index, textContent: (index === 0 ? 'Latest · ' : '') + report.purpose + ' · ' + when(report.at) })));
  if (history.length) toolbar.prepend(label('Research history · ' + history.length, select));
  // Keep each report immutable. Choosing a section only changes the presentation.
  const choices = {};
  let section;
  purpose.onchange = () => { choices[section] = purpose.value; };
  function show() {
    const [name,preferred,checks] = focus[section];
    const index = Number(select.value);
    responsibility.textContent = index || submit.disabled ? 'Research requested by ' + (history[index]?.by || 'the workspace') :
      (account?.label ? account.label + ' · ' : '') + 'AI assists with research. You review the evidence and choose what is saved.';
    title.textContent = name;
    panel.setAttribute('aria-label', name);
    panel.dataset.focus = section;
    if (!purpose.disabled) purpose.value = choices[section] ?? preferred;
    leadIn.replaceChildren();
    results.replaceChildren();
    if (section === 'registry') {
      leadIn.append(text('strong', [lead.name, lead.city, lead.state].filter(Boolean).join(' · ')),
        text('p', 'Compare the name and city with the registry source. Link only a matching business ID. A person’s authority needs a separate check.'));
    } else if (!index && section !== 'organization') options.context?.(leadIn, section, history[0]);
    leadIn.hidden = !leadIn.childElementCount;
    if (paste) { paste.hidden = section !== 'organization'; paste.syncReview(); }
    if (!history.length) {
      if (section === 'organization') {
        const sites = researchLinks(lead, undefined, submit.disabled || transferred ? null : options.stageSite);
        if (!sites.hidden) results.append(sites);
      }
      results.append(group('dossier-start', text('h3', 'What the agent will check'),list(checks)),
        hint('Research stays with MyOrgWallet stewards. No email is sent.'));
      return;
    }
    const report = history[index];
    const body = reportView(report,lead,options,index === 0,section);
    if (section === 'registry') {
      const ids = body.querySelector('.dossier-identifiers');
      ids.prepend(ids.querySelector('h3'), ids.querySelector('[data-identifier=corporate]'));
      body.replaceChildren(ids, hint('Federal EIN, charity registration and filing document numbers are separate from the Colorado business ID.'));
    } else if (section === 'contacts') {
      const people = body.querySelector('.dossier-people');
      if (people) body.replaceChildren(...body.querySelectorAll('.dossier-review'), people, ...body.querySelectorAll('.dossier-boundary'));
    } else if (section === 'notes') {
      for (const element of body.querySelectorAll('.site-recommendations,.dossier-people,.dossier-identifiers,.dossier-jumps,.dossier-review')) element.remove();
      const evidence = [...body.children].find(child=>child.querySelector('summary')?.textContent.startsWith('Source evidence'));
      if (evidence) { evidence.open = true; body.prepend(evidence); }
    }
    if (identifierConflict(report, lead)) results.append(group('dossier-questions',
      text('strong', mismatched(report, lead) ? 'Identity changed · Read only' : 'Later identity conflict · Read only'),
      text('p','Check the saved name and identifiers, then refresh research.')));
    else if (index) results.append(hint('Earlier report · Check the source dates before reusing details.'));
    else if (!report.resolved || report.purpose !== 'Everything') {
      const previous = history.findIndex((entry, i) => i > 0 && entry.resolved &&
        (!report.resolved || entry.purpose === 'Everything') && !identifierConflict(entry, lead));
      if (previous > 0) {
        const saved = history[previous];
        results.append(button('Open saved ' + (saved.purpose === 'Everything' ? 'full report' : saved.purpose + ' report') +
          ' · ' + date(saved.at), () => {
          select.value = String(previous);
          show();
          select.focus();
        }));
      }
    }
    results.append(body);
  }
  select.onchange = show;
  panel.syncReview = () => { results.querySelector('.dossier-review')?.sync(); paste?.syncReview(); };
  panel.latest = () => { select.value = '0'; panel.focusSection('organization', true); };
  panel.reviewLeadership = () => {
    if (history.length) select.value = '0';
    if (!purpose.disabled) choices[section] = 'Governance';
    show();
  };
  panel.focusSection = (key,force = false) => {
    if (key === section && !force) return;
    if (key === 'registry' && history.length) select.value = '0';
    section = key;
    show();
  };
  if (!options.context) panel.focusSection('organization');
  return panel;
}
