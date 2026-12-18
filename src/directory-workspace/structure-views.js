// Three views of how an organization is made up: its chart, its connections, and what the sources say about it. The people, places and
// links come from the directory's `structure` (sos-lookup-mcp/src/community.ts). Nothing here saves anything.
import { el, loadingBlock, place } from './session.js';
import { askDirectory as ask } from '../service/directory';
import { structureOf as read } from './structure-read.js';
import { chartOf, relationLabel } from '../../sos-lookup-mcp/src/profile/community';

const text = (tag, words, className = '') => el(tag, { textContent: words, className });
const group = (className, ...kids) => el('div', { className }, ...kids.filter(Boolean));
const button = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
const external = (href, label) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: label + ' ↗' });
const bare = url => url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');
const initials = name => name.replace(/^(?:(?:the|very|rev|reverend|dr|fr|father|pastor|bishop|deacon|sister|rabbi)\b\.?\s*)+/i, '').replace(/,.*$/, '').split(/\s+/).filter(Boolean).filter((_, i, all) => !i || i === all.length - 1).map(w => w[0]).join('').toUpperCase() || '·';
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

/** The picture from the organization's own page. It is opened from there without saying who asks. Initials stand when it does not load. */
function face(p, className = 'chart-face') {
  const node = el('span', { className, ariaHidden: 'true', textContent: initials(p.name) });
  if (p.photo) { const img = el('img', { src: p.photo, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onload: () => node.replaceChildren(img), onerror: () => {} }); node.append(img); }
  return node;
}

// ── The chart ──
function chart(lead, s) {
  const whole = s.whole && s.whole.units.length > 1 ? s.whole : null, body = group('chart-body');
  const card = (p, org, sub) => el('a', { className: 'chart-person', href: place({ organization: org, person: p.key }) }, face(p), group('', text('strong', p.name), text('span', p.role || 'Role not given'), sub && text('small', sub)));
  const areas = (people, at) => people.length ? chartOf(people).map(a => el('section', { ariaLabel: a.label }, el('h3', {}, a.label, text('span', String(a.people.length))), group('chart-people', ...a.people.map(p => at(p)))))
    : [text('p', 'Nobody is named here yet. The assistant can look for their leaders.', 'chart-empty')];
  const top = (name, under) => group('chart-top', text('strong', name), under && text('span', under));
  function draw(all) {
    for (const b of toggle?.children ?? []) b.setAttribute('aria-pressed', String((b.dataset.all === '1') === all));
    if (!all) return body.replaceChildren(top(lead.name, [lead.city, lead.state].filter(Boolean).join(', ')), ...areas(s.people, p => card(p, lead.id)));
    // Somebody named at several locations is on the chart once, with the fullest title.
    const people = new Map();
    for (const u of whole.units) for (const p of u.people) { const o = people.get(p.id); if (o) { o.at.push(u); if (!o.role && p.role) o.role = p.role; o.photo ||= p.photo; } else people.set(p.id, { ...p, at: [u] }); }
    const sites = whole.units.filter(u => u.id !== whole.id);
    body.replaceChildren(top(whole.name || lead.name, count(sites.length, 'location')),
      el('nav', { className: 'chart-sites', ariaLabel: 'Locations' }, ...sites.map(u => el('a', { href: place({ organization: u.id, panel: 'Chart' }), ...(u.id === lead.id && { ariaCurrent: 'true' }) }, text('strong', u.name), text('span', [u.city, count(u.people.length, 'person', 'people')].filter(Boolean).join(' · '))))),
      ...areas([...people.values()], p => { const at = p.at.filter(u => u.id !== whole.id);
        return card(p, p.at[0].id, at.length === sites.length && sites.length > 1 ? 'All locations' : at.length ? [...new Set(at.map(u => u.city || u.name))].join(', ') : 'Whole organization'); }));
  }
  const toggle = whole && group('view-toggle', ...[['This location', ''], ['Whole organization · ' + whole.units.filter(u => u.id !== whole.id).length, '1']].map(([label, all]) => { const b = button(label, () => draw(!!all)); b.dataset.all = all; return b; }));
  const unsure = s.people.some(p => !p.confirmed) || whole?.units.some(u => u.people.some(p => !p.confirmed));
  draw(!!whole && whole.id === lead.id);
  return [toggle, body, unsure && text('p', 'Names, titles and pictures are from public pages and may be out of date. Areas are read from each title and are not reporting lines.', 'view-note')];
}

// ── Connections ──
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, props = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(props)) n.setAttribute(k, v); n.append(...kids); return n; };
const COLORS = { organization: '#0f766e', site: '#0e7490', network: '#b45309', tradition: '#6d28d9', person: '#475569', web: '#1d4ed8', more: '#64748b' };
const KINDS = { organization: 'Organizations', site: 'Locations', network: 'Networks and partners', tradition: 'Traditions', person: 'People', web: 'Websites' };
const ICONS = { organization: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6', site: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', network: 'M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 8l4 8M17 8l-4 8M8 6h8', tradition: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10', person: 'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM5 20a7 7 0 0 1 14 0', web: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18', more: 'M6 12h.01M12 12h.01M18 12h.01' };
const cut = (s, n = 24) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
const kindOf = r => r.kind === 'site-of' ? r.inverse ? 'site' : 'organization' : r.kind === 'tradition' ? 'tradition' : r.id ? 'organization' : 'network';

/** Everything one step from an organization. */
function around(id, name, s, sites, website) {
  const near = [], people = [];
  for (const r of s.relations) near.push({ type: kindOf(r), id: r.target, name: r.name, under: r.city, label: relationLabel(r.kind, r.inverse), opens: r.id, source: r.source });
  // Sister locations belong in the picture too. Their line runs through the organization over them.
  const over = s.relations.find(r => r.kind === 'site-of' && !r.inverse && r.id);
  if (over) for (const u of s.whole?.units ?? []) if (u.id !== id && u.id !== over.id) near.push({ type: 'site', id: u.id, name: u.name, under: u.city, label: 'Sister location', opens: u.id, from: over.target });
  if (website) near.push({ type: 'web', id: website, name: bare(website), label: 'Website', url: website });
  for (const w of sites) near.push({ type: 'web', id: w.url, name: w.platform, label: 'Profile', url: w.url });
  // Leaders first, as on the chart.
  for (const p of chartOf(s.people).flatMap(a => a.people)) people.push({ type: 'person', id: p.id, name: p.name, label: p.role || 'Named here', person: p, at: id, source: p.source });
  return { center: { type: 'organization', id, name, opens: id }, near, people };
}

function graph(lead, first) {
  const wrap = group('graph-view'), crumb = group('graph-crumb'), board = group('graph-board'), side = el('aside', { className: 'graph-side', ariaLabel: 'Selected' });
  wrap.append(crumb, group('graph-columns', board, side));
  const home = () => show(around(lead.id, lead.name, first, lead.sites ?? [], lead.website));
  async function go(node) {
    board.setAttribute('aria-busy', 'true');
    try {
      if (node.type === 'person') {
        const { people: [p] } = await ask({ action: 'people', id: node.id });
        if (p) show({ center: { ...node, name: p.name }, near: p.organizations.map(o => ({ type: 'organization', id: o.id, name: o.name, label: o.role || 'Named here', opens: o.id, source: o.source })), people: [] });
      } else show(around(node.opens, node.name, await read(node.opens), [], null));
    } catch (error) { side.prepend(text('p', error.message, 'problem')); } finally { board.removeAttribute('aria-busy'); }
  }
  const about = (node, center) => {
    const line = node === center ? '' : node.type === 'person' ? `${node.name}${node.person?.role ? ', ' + node.person.role + ',' : ''} is named at ${center.name}.`
      : center.type === 'person' ? `${center.name} is named here${node.label !== 'Named here' ? ' as ' + node.label : ''}.` : node.type === 'web' ? `A page ${center.name} uses.`
      : { 'Location of': `${center.name} is one location of ${node.name}.`, Location: `${node.name} is one of its locations.`, 'Sister location': `${node.name} is another location of the same organization.`, 'Member of': `${center.name} belongs to ${node.name}. Each member is independent.`, Tradition: `${center.name} says it belongs to this tradition.`, 'Shares a website with': `${center.name} and ${node.name} are on one website. That does not say one runs the other.` }[node.label] ?? `${node.label}: ${node.name}.`;
    const shared = /^(?:tradition|network|named):/.test(node.id);
    side.replaceChildren(...[text('small', KINDS[node.type] === 'People' ? 'Person' : node === center ? 'At the center' : node.label), text('strong', node.name), node.under && text('span', node.under), line && text('p', line), node.source && text('small', 'Source: ' + node.source),
      node !== center && (node.opens || node.type === 'person') && button('Center on ' + (node.type === 'person' ? 'this person' : 'this organization'), () => void go(node), 'outline'),
      node.type === 'person' ? el('a', { href: place({ organization: node.at ?? lead.id, person: node.person?.key }), hidden: !node.person, textContent: 'Open person →' }) : node.opens && node.opens !== lead.id && el('a', { href: place({ organization: node.opens, panel: 'Graph' }), textContent: 'Open organization →' }),
      node.url && external(node.url, 'Open page'), shared && el('a', { href: place({ view: 'profiles', relation: node.id, about: node.name }), textContent: 'Every organization here with this →' })].filter(Boolean));
  };
  function show({ center, near, people }) {
    const W = 1040, H = 660, cx = W / 2, cy = H / 2 - 8, inner = near.slice(0, 10), room = center.type === 'person' ? 0 : 17, outer = people.slice(0, people.length > room ? room - 1 : room), lines = svg('g'), dots = svg('g'), spots = new Map([[center.id, [cx, cy]]]);
    if (people.length > outer.length) outer.push({ type: 'more', id: 'more-people', name: `${people.length - outer.length} more on the chart`, label: '' });
    if (near.length > inner.length) inner[9] = { type: 'more', id: 'more-near', name: `${near.length - 9} more`, label: '' };
    const ring = (list, rx, ry, turn) => list.forEach((n, i) => { const t = turn + i / list.length * Math.PI * 2; spots.set(n.id, [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]); });
    ring(inner, outer.length ? 235 : 330, outer.length ? 148 : 215, -Math.PI / 2 + .3); ring(outer, 435, 276, -Math.PI / 2);
    const picked = node => { for (const g of dots.children) g.classList.toggle('picked', g.dataset.id === node.id); for (const l of lines.children) l.classList.toggle('picked', l.dataset.to === node.id); };
    for (const n of [center, ...inner, ...outer]) {
      const [x, y] = spots.get(n.id), size = n === center ? 30 : n.type === 'person' ? 17 : 18, from = spots.get(n.from) ?? spots.get(center.id);
      if (n !== center) { const l = svg('line', { x1: from[0], y1: from[1], x2: x, y2: y }); l.dataset.to = n.id; lines.append(l); }
      const g = svg('g', { transform: `translate(${x} ${y})`, role: 'button', tabindex: 0, 'aria-label': [n.name, n.label].filter(Boolean).join(', '), class: 'graph-node' + (n === center ? ' center' : '') });
      g.dataset.id = n.id;
      const circle = svg('circle', { r: size, fill: COLORS[n.type] });
      if (n.person?.photo) {
        const clip = svg('clipPath', { id: 'c' + n.id }, svg('circle', { r: size })), img = svg('image', { href: n.person.photo, x: -size, y: -size, width: size * 2, height: size * 2, preserveAspectRatio: 'xMidYMin slice', 'clip-path': `url(#c${n.id})`, referrerpolicy: 'no-referrer' });
        const letters = svg('text', { class: 'letters', y: 4 }, initials(n.name));
        img.addEventListener('error', () => img.remove()); g.append(circle, letters, clip, img);
      } else if (n.type === 'person') g.append(circle, svg('text', { class: 'letters', y: 4 }, initials(n.name)));
      else g.append(circle, svg('path', { d: ICONS[n.type], transform: `scale(${size / 20}) translate(-12 -12)`, class: 'icon' }));
      g.append(svg('text', { y: size + 15, class: 'name' }, cut(n !== center && n.type === 'site' && n.under || n.name, n === center ? 40 : 22)), ...(n !== center && n.label ? [svg('text', { y: size + 28, class: 'role' }, cut(n.label, 26))] : []), svg('title', {}, n.name));
      const choose = () => { if (n.type === 'more') return n.id === 'more-people' ? wrap.dispatchEvent(new CustomEvent('open-chart', { bubbles: true })) : list.querySelector('details').open = true; picked(n); about(n, center); };
      g.addEventListener('click', choose); g.addEventListener('dblclick', () => { if (n !== center && (n.opens || n.type === 'person')) void go(n); });
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } });
      dots.append(g);
    }
    const used = [...new Set([...near, ...people].map(n => n.type))], all = [...near, ...people];
    const list = group('graph-list', group('graph-key', ...used.map(t => { const k = text('span', KINDS[t]); k.style.setProperty('--dot', COLORS[t]); return k; })),
      all.length ? el('details', {}, text('summary', 'All ' + all.length + ' connections as a list'), el('ul', {}, ...all.map(n => el('li', {}, n.url ? external(n.url, n.name) : n.opens ? el('a', { href: place({ organization: n.opens, panel: 'Graph' }), textContent: n.name }) : n.person ? el('a', { href: place({ organization: n.at, person: n.person.key }), textContent: n.name }) : el('a', { href: place({ view: 'profiles', relation: n.id, about: n.name }), textContent: n.name }), ' · ' + n.label)))) : text('p', 'Nothing is linked to this organization yet. Names, locations and networks appear here as they are found.', 'chart-empty'));
    board.replaceChildren(group('graph-scroll', svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Connections of ' + center.name }, lines, dots)), list);
    const away = center.id !== lead.id;
    crumb.replaceChildren('Centered on ', text('strong', center.name), ...(away ? [button('Back to ' + lead.name, home, 'textbtn')] : []));
    picked(center); about(center, center);
    const scroll = board.firstChild; scroll.scrollLeft = (scroll.scrollWidth - scroll.clientWidth) / 2;
  }
  home();
  return [wrap];
}

// ── About, place and sources ──
const inFull = n => n.toLocaleString('en-US'), share = (n, of) => { const p = of ? n / of * 100 : 0; return p && p < 1 ? 'under 1%' : Math.round(p) + '%'; };
/** The town's people from the Census. Said to be the town's, so nobody reads it as the organization's. */
function townsfolk(a) {
  const list = (label, rows, of) => rows.length && group('about-census', text('h4', label), el('ul', {}, ...rows.map(([name, n]) => { const bar = el('i'); bar.style.width = Math.max(1, n / of * 100) + '%'; return el('li', { title: inFull(n) + ' people' }, text('span', name), group('about-bar', bar), text('b', share(n, of))); })));
  return [text('p', inFull(a.people) + ' people live here. ' + share(a.bornAbroad, a.people) + ' were born in another country.'),
    list('Race and origin people reported', a.groups, a.people), list('Language spoken at home, age 5 and over', a.languages.slice(0, 8), a.overFive),
    text('small', 'U.S. Census Bureau, American Community Survey ' + a.years + ', estimates. This describes the town, not the members of this organization.', 'view-note'),
    external('https://data.census.gov/', 'Census Bureau')];
}
const SUPPORT = { corroborated: 'Two or more independent sources agree', attributed: 'One named source gives a name and place', observed: 'One source mentions it' }, WORKING = { likely: 'Probably still working', unclear: 'Not clear whether it still works', unlikely: 'May have closed' };
function about(lead, s) {
  const c = s.community, block = (title, ...kids) => { const own = kids.flat().filter(Boolean); return own.length && el('section', { className: 'about-block' }, text('h3', title), ...own); };
  const more = words => words && (words.length < 420 ? text('p', words) : el('details', {}, el('summary', {}, text('span', words.slice(0, 300).replace(/\s+\S*$/, '') + '…'), text('b', 'Read all')), text('p', words)));
  const fact = (label, value) => value && group('about-fact', text('span', label), value instanceof Node ? value : text('strong', value));
  const links = (kind, inverse) => s.relations.filter(r => r.kind === kind && r.inverse === inverse).map(r => el('a', { href: r.id ? place({ organization: r.id, panel: 'About' }) : place({ view: 'profiles', relation: r.target, about: r.name }), textContent: r.name + (r.city ? ' · ' + r.city : '') }));
  const point = c?.point, box = point && [point.lng - .012, point.lat - .007, point.lng + .012, point.lat + .007].map(n => n.toFixed(5)).join(',');
  const door = [lead.street, lead.city, lead.state].filter(Boolean).join(', ');
  const rows = ['site-of', 'parent', 'tradition', 'network-member', 'partner', 'shares-website'].flatMap(k => [false, true].flatMap(inv => { const l = links(k, inv); return l.length ? [group('about-links', text('span', relationLabel(k, inv) + (inv && l.length > 1 ? 's' : '')), group('', ...l.slice(0, 12), l.length > 12 && text('small', 'and ' + (l.length - 12) + ' more')))] : []; }));
  return [
    block('What its own pages say', more(c?.about), c?.meetings && fact('Meets', c.meetings), fact('Also worships or ministers in', c?.languages?.join(', ')), fact('Founded', c?.founded), fact('Other names', c?.otherNames.join(' · ')), fact('Phone', c?.phone && el('a', { href: 'tel:' + c.phone.split(/[,;]/)[0].replace(/[^+\d]/g, ''), textContent: c.phone })), fact('Email', c?.email && el('a', { href: 'mailto:' + c.email, textContent: c.email }))),
    block('Beliefs, in its own words', more(c?.beliefs)),
    block('Programs', c?.programs.length && el('ul', { className: 'about-programs' }, ...c.programs.map(p => el('li', {}, p.url ? external(p.url, p.name) : p.name)))),
    block('Belongs with', rows),
    block('Location', door && text('p', door), box && el('iframe', { className: 'about-map', title: 'Map of ' + lead.name, loading: 'lazy', referrerPolicy: 'no-referrer', src: `https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${point.lat},${point.lng}` }), point && text('small', point.exact ? 'Placed from its address.' : 'Placed at the town only. The address is not known.', 'view-note'),
      point && external(`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=16/${point.lat}/${point.lng}`, 'Larger map'), c?.mapIds?.map((id, i) => external('https://www.google.com/maps/place/?q=place_id:' + encodeURIComponent(id), 'Google Maps' + (i ? ' ' + (i + 1) : '')))),
    block('Where this came from', c && fact('Agreement', SUPPORT[c.support]), c?.working && fact('Estimate', WORKING[c.working.level] + (c.working.reasons.length ? ' (' + c.working.reasons.join('; ') + ')' : '')), c?.platforms.length && fact('Website runs on', c.platforms.join(', ')),
      c?.sources.map(r => group('about-source', text('strong', r.publisher + (r.count > 1 ? ' · ' + r.count + ' records' : '')), text('span', [r.name, r.place, r.tradition].filter(Boolean).join(' · ')), text('small', 'Seen ' + r.observedAt), r.url && external(r.url, 'Source'))),
      !c && (lead.evidence ?? []).map(e => group('about-source', text('strong', e.source), text('span', 'Gave the ' + e.field), e.url && external(e.url, 'Source')))),
    block('People who live in ' + (s.area?.name ?? lead.city), s.area && townsfolk(s.area)),
    block('Also in ' + (lead.city || 'this town'), s.nearby.length && el('ul', { className: 'about-near' }, ...s.nearby.map(n => el('li', {}, el('a', { href: place({ organization: n.id, panel: 'About' }), textContent: n.name }), n.tradition && text('small', n.tradition))))),
  ];
}

const views = { Chart: chart, Graph: graph, About: about };
export const structurePanels = [['Chart', 'Org chart'], ['Graph', 'Connections'], ['About', 'About & sources']];
/** One panel beside the record, filled when it is first opened. */
export function structureView(lead, openChart) {
  const node = el('section', { className: 'structure-view' });
  node.addEventListener('open-chart', openChart);
  let drawn = '';
  async function draw(name) {
    const key = name + lead.id + lead.updatedAt;
    node.hidden = !views[name];
    if (!views[name] || drawn === key) return;
    drawn = key;
    node.ariaLabel = structurePanels.find(([k]) => k === name)[1];
    node.replaceChildren(loadingBlock('Reading how it is made up…'));
    try { const s = await read(lead.id, lead.updatedAt); if (drawn === key) { node.replaceChildren(...views[name](lead, s).filter(Boolean)); node.scrollTop = 0; } }
    catch (error) { if (drawn === key) { drawn = ''; node.replaceChildren(text('p', error.message, 'problem'), button('Try again', () => void draw(name), 'outline')); } }
  }
  return { node, draw };
}
