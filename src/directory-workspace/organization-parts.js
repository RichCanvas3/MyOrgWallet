// HOW AN ORGANIZATION IS MADE UP, at the top of its overview: an organization over several sites (a church with campuses, a charity
// with chapters, a system with members) lists its parts, and a part names the organization it belongs to and the other parts beside it.
// The same reading draws the org chart (structure-read.js); the relation kinds are the organizations ontology's (work-concepts.ts).
import { el, place } from './session.js';
import { structureOf } from './structure-read.js';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const open = (id, name, extra = '') => el('a', { href: place({ organization: id }), className: 'part-link' }, text('strong', name), extra ? text('span', extra) : '');
// What one part is called, by kind. A church's sites are campuses.
const KINDS = {
  'site-of': church => church ? ['campus', 'campuses', 'Campus of'] : ['location', 'locations', 'Location of'],
  parent: () => ['part', 'parts', 'Part of'],
  chapter: () => ['chapter', 'chapters', 'Chapter of'],
  subsidiary: () => ['subsidiary', 'subsidiaries', 'Subsidiary of'],
};
const count = (n, [one, many]) => `${n} ${n === 1 ? one : many}`;

/** `node` goes at the top of the overview and `badge` beside the title; both stay empty for an organization that stands alone. */
export function organizationParts(lead) {
  const node = el('section', { className: 'org-parts', hidden: true, ariaLabel: 'How it is made up' });
  const badge = el('span', { className: 'part-badge', hidden: true });
  structureOf(lead.id, lead.updatedAt).then(s => {
    const church = s.relations.some(r => r.kind === 'tradition') || /church/i.test(lead.collection ?? '');
    const over = s.relations.find(r => KINDS[r.kind] && !r.inverse && r.id);
    const kind = over?.kind ?? s.relations.find(r => KINDS[r.kind] && r.inverse)?.kind;
    if (!kind) return;
    const words = KINDS[kind](church);
    const units = (s.whole?.units ?? []).filter(u => u.id !== s.whole?.id);
    if (over) {
      const others = units.filter(u => u.id !== lead.id);
      badge.textContent = `${words[2]} ${over.name}`;
      node.append(el('p', { className: 'parts-lead' }, `This is one ${words[0]} of a larger organization: `, open(over.id, over.name, over.city ?? '')),
        others.length ? el('div', { className: 'parts-list' }, text('h3', `Other ${words[1]} (${others.length})`), ...others.map(u => open(u.id, u.name, u.city ?? ''))) : '',
        text('p', `Leaders who serve every ${words[0]} are named on ${over.name} too.`, 'record-hint'));
    } else {
      const parts = units.length ? units : s.relations.filter(r => r.kind === kind && r.inverse && r.id).map(r => ({ id: r.target, name: r.name, city: r.city }));
      if (!parts.length) return;
      badge.textContent = `Multi-site · ${count(parts.length, words)}`;
      node.append(el('p', { className: 'parts-lead' }, `This organization is made up of ${count(parts.length, words)}. Each has its own record, with its own address and people.`),
        el('div', { className: 'parts-list' }, ...parts.map(u => open(u.id, u.name, u.city ?? ''))),
        text('p', `Leaders named at more than one ${words[0]} are named here too.`, 'record-hint'));
    }
    node.prepend(text('h3', over ? `${words[2].replace(/ of$/, '')} · part of a larger organization` : `Made up of ${words[1]}`));
    node.hidden = badge.hidden = false;
  }, () => {});
  return { node, badge };
}
