// THE PHOTO OF A SAVED PERSON, small, beside their name wherever they are listed. Photos are private to stewards and the steward and
// come from the workspace's vault. One that was never copied is shown from the organization's own page, where a list found it. Rows ask together as they come into view. Without a photo the initials stand.
import { el, updateOrganization } from './session.js';
import { structureOf } from './structure-read.js';

/** Where the organization's own page shows this person. */
export const hostedPhoto = async (lead, key) => (await structureOf(lead).catch(() => null))?.people.find(p => p.key === key)?.photo;
const held = new Map(), waiting = new Map(), shown = new Map(), BATCH = 12;
const id = (lead, key) => lead + ' ' + key;
let timer = 0;
const initials = name => (name ?? '').replace(/^(?:dr|mr|mrs|ms|rev|pastor|lt|col)\b\.?\s*/i, '').split(/\s+/).filter(Boolean).filter((_, i, all) => !i || i === all.length - 1).map(w => w[0]).join('').toUpperCase() || '·';

function draw(node) {
  const photo = held.get(node.dataset.photo);
  node.classList.toggle('pictured', !!photo);
  node.title = photo?.people > 1 ? photo.people + ' people in this photo' : '';
  node.replaceChildren(...(photo ? [el('img', { src: photo.src, alt: '', referrerPolicy: 'no-referrer', onerror: () => node.replaceChildren(node.dataset.initials) }), ...(photo.people > 1 ? [el('b', { textContent: photo.people })] : [])] : [node.dataset.initials]));
}
const redraw = at => { const nodes = shown.get(at); for (const n of nodes ?? []) if (n.isConnected) draw(n); else nodes.delete(n); if (nodes && !nodes.size) shown.delete(at); };

async function send() {
  timer = 0;
  const refs = [...waiting].slice(0, BATCH);
  for (const [at] of refs) waiting.delete(at);
  if (waiting.size) timer = setTimeout(send, 0);
  if (!refs.length) return;
  try {
    const { data } = await updateOrganization({ lead: refs[0][1].lead, do: 'photos', refs: refs.map(([, r]) => r) }, 'Photos');
    const got = new Map((data.photos ?? []).map(p => [id(p.lead, p.person), p]));
    for (const [at] of refs) { const p = got.get(at); held.set(at, p ? { src: `data:${p.type};base64,${p.data}`, people: p.people } : null); redraw(at);
      if (!p) { const [lead, key] = at.split(' '), src = await hostedPhoto(lead, key); if (src && !held.get(at)) { held.set(at, { src }); redraw(at); } } }
  } catch { /* The initials stay. The next visit asks again. */ }
}
const want = (lead, key) => { waiting.set(id(lead, key), { lead, person: key }); timer ||= setTimeout(send, 40); };
const seen = new IntersectionObserver(entries => { for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); const { photo, lead, key } = e.target.dataset; if (held.has(photo)) draw(e.target); else want(lead, key); } }, { rootMargin: '200px' });

/** The round photo of one person on one lead. It is decoration beside the name, so a screen reader hears the name once. */
export function personFace(lead, key, name) {
  const node = el('span', { className: 'person-face', ariaHidden: 'true' });
  setFace(node, lead, key, name);
  return node;
}
/** Points a face at someone else, or at a new spelling of the name. */
export function setFace(node, lead, key, name) {
  const at = id(lead, key), letters = initials(name);
  if (node.dataset.photo === at && node.dataset.initials === letters) return;
  shown.get(node.dataset.photo)?.delete(node);
  Object.assign(node.dataset, { photo: at, lead, key, initials: letters });
  if (!shown.has(at)) shown.set(at, new Set());
  shown.get(at).add(node);
  draw(node);
  if (!held.get(at)) { seen.unobserve(node); seen.observe(node); }
}
/** A steward changed or removed this photo. */
export const facePut = (lead, key, picture) => { const at = id(lead, key); held.set(at, picture ? { src: picture.src, people: picture.people } : null); redraw(at); };
/** Photos of people just saved are copied in the background, so the faces still without one ask again for a minute. */
export function photosComing(lead) {
  for (const wait of [5, 15, 30, 60]) setTimeout(() => { for (const [at, nodes] of shown) if (at.startsWith(lead + ' ') && !held.get(at) && [...nodes].some(n => n.isConnected)) want(lead, at.slice(lead.length + 1)); }, wait * 1000);
}
