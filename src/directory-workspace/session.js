// What these screens need from the rest of the website: making elements, and one way to reach the directory assistant.
// They draw plain elements, as they did in Salt Exchange. DirectoryWorkspace.tsx puts them on the page.
import { askDirectory as ask } from '../service/directory';

export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag), { dataset, ...rest } = props;
  Object.assign(node, rest);
  if (dataset) Object.assign(node.dataset, dataset);
  node.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return node;
}
export function loadingBlock(words = 'Loading…') {
  const block = el('p', { className: 'loading-block' }, el('span', { className: 'loading-turn', ariaHidden: 'true' }), words);
  block.setAttribute('role', 'status');
  return block;
}
export const account = { label: 'A MyOrgWallet steward' };
/** The address of a directory page: the list, one organization or one person there. It carries IDs and keys, never a name or an email. */
export const place = (at = { view: 'profiles' }) => '/admin?' + new URLSearchParams(Object.entries(at).filter(([, v]) => v));
const held = ({ profile, personIds }) => ({ ...profile, personIds: personIds ?? {} });

export const readProfile = async id => held(await ask({ action: 'read', id }));
/** Others that may be this same organization, and merging the chosen ones into it (src/merge.ts says what is kept). */
export const findDuplicates = async id => (await ask({ action: 'duplicates', id })).duplicates;
export const mergeInto = (into, from, version, name) => ask({ action: 'merge', into, from, version, ...(name && { name }) });
export const recordProfile = async args => held(await ask({ action: 'record', record: args }));
/** One step of the assistant. The words are what the steward typed, or a short name for the button. */
export async function updateOrganization(update, words = '') {
  const data = update.do === 'photos' ? await ask({ action: 'photos', refs: update.refs })
    : await ask({ action: 'update', update, text: words || update.do, requestId: crypto.randomUUID() });
  return { text: '', data };
}
