// DUPLICATES: on an organization's page, the records merged into it, others that may be the same organization, and merging the
// ones a steward picks into this one. The directory keeps each merged record, marked Merged, with a link here (sos-lookup-mcp/src/merge.ts).
import { el, place, findDuplicates, mergeInto } from './session.js';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const button = (label, onclick, className = '') => el('button', { type: 'button', textContent: label, onclick, className });
const open = (id, name) => el('a', { href: place({ organization: id }), textContent: name || id });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** What a merged record shows instead of its form. */
export function mergedNotice(lead) {
  const into = lead.mergedInto;
  return el('div', { className: 'merged-notice' },
    text('span', 'Merged', 'stage-pill stage-set-aside'),
    el('h1', { tabIndex: -1, textContent: lead.name }),
    el('p', {}, 'This record was a duplicate. It was merged into ', into ? open(into.id, into.name) : text('span', 'another organization'),
      ', which now holds its people, sources and details.'),
    into ? el('a', { href: place({ organization: into.id }), className: 'merged-open', textContent: 'Open ' + (into.name || 'that organization') + ' →' }) : '');
}

/** The records merged here, and the search for more. `reload` opens the page again after a merge. */
export function duplicatesPanel(lead, reload) {
  const box = el('section', { className: 'merge-panel', ariaLabel: 'Duplicates' });
  const said = el('p', { className: 'merge-said', role: 'status' });
  const list = el('div', { className: 'merge-list' });
  const find = button('Find duplicates', () => void look(), 'outline');
  const merged = lead.merged ?? [];
  box.append(el('div', { className: 'merge-bar' },
    merged.length ? el('p', { className: 'merge-here' }, 'Merged into this one: ', ...merged.flatMap((m, i) => [i ? ', ' : '', open(m.id, m.name)])) : text('p', 'Is this organization in the directory twice?', 'merge-here'),
    find), said, list);

  async function look() {
    find.disabled = true; said.textContent = 'Looking for the same organization under other records…'; list.replaceChildren();
    try {
      const found = await findDuplicates(lead.id);
      if (!box.isConnected) return;
      find.disabled = false;
      if (!found.length) { said.textContent = 'No other record looks like this organization.'; return; }
      said.textContent = plural(found.length, 'record may be', 'records may be') + ' this organization. Tick the ones that are, then merge them into this one.';
      choose(found);
    } catch (e) { find.disabled = false; said.textContent = e.message; }
  }

  function choose(found) {
    const picked = new Set();
    const keep = el('select', { name: 'merge-name' });
    const names = () => { const was = keep.value; keep.replaceChildren(...[lead.name, ...found.filter((d) => picked.has(d.id)).map((d) => d.name)].filter((n, i, all) => all.indexOf(n) === i).map((n) => el('option', { value: n, textContent: n }))); keep.value = [...keep.options].some((o) => o.value === was) ? was : lead.name; };
    const go = button('Merge into this one', () => confirmStep(), '');
    go.disabled = true;
    const rows = found.map((d) => {
      const box = el('input', { type: 'checkbox', onchange: () => { box.checked ? picked.add(d.id) : picked.delete(d.id); go.disabled = !picked.size; go.textContent = picked.size ? `Merge ${plural(picked.size, 'record', 'records')} into this one` : 'Merge into this one'; names(); } });
      const facts = [[d.city, d.street].filter(Boolean).join(' · '), d.website?.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), d.ein && 'Tax ID ' + d.ein, plural(d.people, 'person', 'people')].filter(Boolean).join(' · ');
      return el('label', { className: 'merge-row' }, box, el('span', {}, el('strong', {}, open(d.id, d.name)), text('small', facts)), text('span', d.why, 'merge-why'));
    });
    names();
    const actions = el('div', { className: 'merge-actions' }, el('label', { className: 'merge-keep' }, 'Name to keep', keep), go);
    list.replaceChildren(...rows, actions);

    function confirmStep() {
      const chosen = found.filter((d) => picked.has(d.id));
      const yes = button('Merge', async () => {
        yes.disabled = no.disabled = true; said.textContent = 'Merging…';
        try {
          const done = await mergeInto(lead.id, chosen.map((d) => d.id), lead.updatedAt, keep.value !== lead.name ? keep.value : undefined);
          said.textContent = `Merged ${plural(done.merged.length, 'record', 'records')}${done.people ? `, with ${plural(done.people, 'person', 'people')} named there` : ''}. Opening it again…`;
          reload();
        } catch (e) { yes.disabled = no.disabled = false; said.textContent = e.message; }
      });
      const no = button('Cancel', () => list.replaceChildren(...rows, actions), 'outline');
      list.replaceChildren(el('div', { className: 'merge-confirm' },
        el('p', {}, `Merge ${chosen.map((d) => '“' + d.name + '”').join(', ')} into “${keep.value}”?`),
        text('p', 'Each will be marked Merged and link here. Their people, sources, other names and any details this record lacks come here; nothing this record already says is changed.', 'merge-small'),
        el('div', { className: 'merge-actions' }, yes, no)));
      yes.focus();
    }
  }
  return box;
}
