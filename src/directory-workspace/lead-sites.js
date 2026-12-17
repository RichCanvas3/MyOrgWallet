// Private, source-attributed suggestions are kept separate from the saved URLs.
// No third-party scripts, embedded social widgets or remote images in the editor.
import { el } from './session.js';
import { organizationImageUrl, organizationSiteUrl, sitePlatforms } from '../../sos-lookup-mcp/src/profile/organization-sites';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const button = (label, onclick, className = 'textbtn') => el('button', { type: 'button', textContent: label, onclick, className });
const host = url => new URL(url).hostname.replace(/^www\./, '');
export const canonical = value => value.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase();
const link = (href, label) => el('a', { href, textContent: label + ' ↗', title: href, target: '_blank', rel: 'noopener noreferrer' });

export function siteOptions(lead, report = lead.research?.[0]) {
  const hints = lead.profileHints;
  const sites = new Map();
  function offer(site) {
    const url = organizationSiteUrl(site.platform, site.url);
    if (!url || !site.source || !/^https:\/\//.test(site.source.url)) return;
    const key = canonical(url);
    if (!sites.has(key)) sites.set(key, { ...site, url });
  }
  if (report?.resolved) {
    for (const site of report.sites ?? []) {
      const source = report.sources.find(s => site.refs.includes(s.id) && ['ok', 'partial'].includes(s.outcome));
      if (source) offer({ ...site, source, checked: source.method === 'Official website' });
    }
  }
  if (hints?.website && report === lead.research?.[0]) {
    offer({ platform: 'Website', url: hints.website, checked: Boolean(hints.checked),
      source: { label: 'Colorado charity filing', url: hints.websiteSource, observedAt: hints.websiteDate } });
    for (const item of hints.links ?? []) offer({ ...item, checked: true,
      source: { label: 'Organization website', url: hints.website, observedAt: hints.checked } });
  }
  return [...sites.values()];
}

// Pictures of other sites are not loaded here.
const preview = () => null;

export function organizationLinks(lead) {
  const node = el('div', { className: 'organization-links' });
  const options = siteOptions(lead);
  const saved = [...(lead.website ? [{ platform: 'Website', url: lead.website }] : []), ...(lead.sites ?? [])];
  const shown = new Set();
  for (const [items, label] of [[saved, 'On file'], [options, 'Suggested']]) {
    const links = el('div', { className: 'site-shortcuts' }, text('small', label));
    for (const item of items) {
      const { platform, url } = item;
      if (shown.has(canonical(url))) continue;
      if (!organizationSiteUrl(platform, url.replace(/^http:/, 'https:'))) continue;
      if (platform === 'Website' && !node.querySelector('img')) {
        const shot = preview(lead, options.find(opt => host(opt.url) === host(url)) ?? item);
        if (shot) node.prepend(shot);
      }
      links.append(link(url, ['Website', 'Other'].includes(platform) ? host(url) : platform));
      shown.add(canonical(url));
    }
    if (links.childElementCount > 1) node.append(links);
  }
  node.hidden = !node.childElementCount;
  return node;
}

export function researchLinks(lead, report, stage) {
  const items = siteOptions(lead, report);
  const box = el('section', { className: 'site-recommendations', hidden: !items.length },
    text('h3', 'Organization links'));
  for (const site of items) {
    const { platform, url, source } = site;
    const fact = el('div', { className: 'site-fact' });
    const address = platform === 'Website' ? host(url) : platform + ' · ' + (new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? host(url));
    fact.append(link(url, address), link(source.url, [source.label, source.observedAt?.slice(0, 10)].filter(Boolean).join(' · ')));
    const saved = platform === 'Website' ? lead.website : lead.sites?.find(s => canonical(s.url) === canonical(url))?.url;
    const row = el('div', { className: 'site-option' }, fact);
    if (platform === 'Website') {
      const shot = preview(lead, site);
      if (shot) row.prepend(shot);
      if (!site.checked) fact.append(text('small', 'Filed address · Website unconfirmed'));
    }
    if (saved && canonical(saved) === canonical(url)) row.append(text('small', 'Saved'));
    else if (stage) {
      const use = button('Use link', () => stage(site), 'outline');
      use.dataset.siteUrl = url;
      use.ariaLabel = 'Use ' + platform + ' link';
      row.append(use);
    }
    box.append(row);
  }
  return box;
}

export function siteEditor(lead, changed) {
  const managed = lead.handoff?.status === 'transferred';
  const list = el('div', { className: 'profile-addresses' });
  const rows = new Map();
  const add = button('Add link', () => append().focus());
  add.hidden = managed;
  const node = el('section', { className: 'profile-sites' },
    el('div', { className: 'record-heading' }, text('strong', 'Organization profiles'), add), list);
  const values = () => [...rows.values()].map(fn => fn()).filter(s => s.url);
  function append(site = {}) {
    const platform = el('select', { ariaLabel: 'Organization platform', disabled: managed },
      ...sitePlatforms.slice(1).map(option => el('option', { value: option, textContent: option, selected: site.platform === option })));
    const input = el('input', { type: 'url', maxLength: 400, ariaLabel: 'Organization profile URL',
      value: site.url ?? '', readOnly: managed, placeholder: 'https://…' });
    const row = el('div', { className: 'profile-address' }, platform, input);
    function sync() {
      const value = input.value.trim();
      input.setCustomValidity(value && !organizationSiteUrl(platform.value, value)
        ? 'Use a direct HTTPS organization page for this platform without tracking parameters.' : '');
      input.classList.toggle('staged', Boolean(value) && !(lead.sites ?? []).some(s => s.platform === platform.value && s.url === value));
    }
    if (!managed) {
      const remove = button('×', () => { rows.delete(row); row.remove(); add.disabled = false; changed(); });
      remove.ariaLabel = 'Remove ' + platform.value + ' link';
      row.append(remove);
      platform.onchange = () => { remove.ariaLabel = 'Remove ' + platform.value + ' link'; sync(); changed(); };
      input.oninput = sync;
    }
    rows.set(row, () => ({ platform: platform.value, url: input.value.trim() }));
    list.append(row);
    add.disabled = rows.size >= 10;
    sync();
    return input;
  }
  function reset() {
    list.replaceChildren();
    rows.clear();
    add.disabled = false;
    for (const item of lead.sites ?? []) append(item);
    node.hidden = managed && !rows.size;
  }
  const dirty = () => JSON.stringify(values()) !== JSON.stringify(lead.sites ?? []);
  function stage(site) {
    const existing = [...rows].find(([, get]) => canonical(get().url) === canonical(site.url));
    if (existing) return existing[0].querySelector('input');
    if (rows.size < 10) return append(site);
    changed('You can save up to 10 organization profile links.');
  }
  function snapshot() {
    const sites = values();
    const sent = [...rows].map(([row, get]) => [row, get()]).filter(([, site]) => site.url);
    return { sites, accept(saved = []) {
      sent.forEach(([row, site], i) => {
        if (!rows.has(row) || !saved[i] || JSON.stringify(rows.get(row)()) !== JSON.stringify(site)) return;
        const input = row.querySelector('input');
        if (input.value !== saved[i].url) input.value = saved[i].url;
        input.classList.remove('staged');
      });
    } };
  }
  reset();
  return { node, dirty, values, reset, stage, snapshot };
}
