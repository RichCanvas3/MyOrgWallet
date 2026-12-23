// The assistant and report beside a record fold into a narrow strip and open again. The choice is kept in this browser, so it
// stays the same from one organization or person to the next. On a phone the panels are tabs and nothing folds.
import { el } from './session.js';
const KEY = 'mow-directory-panel';
let folded = false;
try { folded = localStorage.getItem(KEY) === 'folded'; } catch { /* Storage is optional. */ }
const show = panes => {
  panes.classList.toggle('folded', folded);
  const toggle = panes.querySelector('.panel-fold');
  toggle.title = folded ? 'Open the assistant panel' : 'Fold the assistant panel away';
  toggle.ariaLabel = toggle.title;
  toggle.ariaExpanded = String(!folded);
};
function keep(panes, next) {
  folded = next;
  try { localStorage.setItem(KEY, next ? 'folded' : 'open'); } catch { /* Keep this tab's choice. */ }
  show(panes);
}
export function foldPanel(panes, tabs) {
  const toggle = el('button', { type: 'button', className: 'panel-fold', onclick: () => keep(panes, !folded) });
  toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M15 4v16M7 9l3 3-3 3"/></svg>';
  tabs.prepend(toggle);
  show(panes);
}
/** Something on the page leads into the panel, so it opens. */
export const openPanel = panes => { if (folded) keep(panes, false); };
