// One assistant beside the record. It shows the next card, sends what the steward pressed or typed, and asks for the
// research the endpoint names while they work, so the answer is usually there first. It holds no rules: the endpoint
// decides what is offered, checks each value against the saved research again and writes it (apps/a2a/src/update-organization.ts).
import { photosComing } from './person-photos.js';
import { el, place, updateOrganization } from './session.js';

const text = (tag, textContent, className = '') => el(tag, { textContent, className });
const group = (className, ...kids) => el('div', { className }, ...kids.filter(Boolean));
const button = (label, onclick, className = 'outline') => el('button', { type: 'button', textContent: label, onclick, className });
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const day = value => value?.slice(0, 10);
/** "Saved mission, EIN" and "Mission saved", under a heading that already says saved. */
const saved = words => { const rest = words.replace(/^Saved /, '').replace(/ saved$/, ''); return rest[0].toUpperCase() + rest.slice(1); };
const safe = url => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };
const cite = source => safe(source?.url) ? el('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer', className: 'assist-source',
  textContent: [source.label, day(source.observedAt)].filter(Boolean).join(' · ') + ' ↗' }) : text('small', source?.label ?? '');
/** The words a page used, then where they are. The link is there for a steward who wants it and is never the answer itself. */
const basis = (item, className) => group('assist-basis', text('span', item.basis, className),
  item.source && safe(item.source.url) && el('details', { className: 'assist-where' }, text('summary', 'Source'), cite(item.source)));
const said = quote => quote && text('q', quote, 'assist-quote');
/** What each kind of search goes through, shown while it runs. */
const COVERS = {
  Registration: ['State business and charity registers', 'The IRS list and their federal returns', 'Their website'],
  Governance: ['Officers on their filings and federal returns', 'Staff pages and other public pages about them'],
  'Program fit': ['Their filings and federal returns', 'Services, grants and campaigns on public pages', 'Which of our priorities they fit'],
  Everything: ['State registers, the IRS and their federal returns', 'Their website and pages about them', 'Who leads them and how to reach them'],
  Match: ['The IRS list of tax-exempt organizations', 'State business registers', 'What each one filed: people, website, purpose'],
  Finance: ['Their federal tax returns, year by year', 'The newest IRS summary', 'Federal audits, and who signed them'],
  Checks: ['Business and charity registers in about 24 states', 'How it is run, on its own tax return', 'Reports of investigations and lawsuits'],
  Website: ['Address, office phone and email', 'Services, programs, grants and campaigns', 'Who leads them', 'Their social pages'],
  Person: ['Public pages that name them and the organization', 'Their role, other boards and causes', 'A published way to reach them'],
  question: ['What has been found so far', 'Their filings, public pages and web search'],
};
/** What the record shows for a finished step. */
const SHOWS = { identity: ['registration', 'ein'], contact: ['contacts'], place: ['city', 'state'], web: ['website'], work: ['mission', 'topics'], money: ['financials'], alerts: ['alerts'] };
const FIELD = { mission: 'textarea', topics: 'input', website: 'input', city: 'input', state: 'input', name: 'input' };

/**
 * @param lead       the record on the left, kept current by `onLead`
 * @param person     the key of one person on that record. The panel is then about them, and the endpoint runs Update person.
 * @param memory     this record's conversation as drawn in this tab. The workspace keeps it, and returns it on the next visit.
 * @param onLead     (row, labels) draws a newly read or saved row on the left
 * @param blocked    (writesContacts) why a save must wait for the left side, or ''
 * @param onStage    draws the whole record again once it left the list or came back
 * @param onShow     (keys) brings saved details into view on the record
 * @param extras     (card) nodes a finished card adds, such as writing to the contact
 */
export function updateAssistant({ lead, person, memory, archetype, onLead, onStage = () => {}, onShow, blocked, extras = () => [] }) {
  const state = Object.assign(memory, { log: memory.log ?? [], looked: memory.looked ?? [], runRef: memory.runRef });
  let reply, shownCard, touched = false, override = null, waiting = 0, searching = null, stale = false, chain = Promise.resolve(), asking = false, asked = 0, clock = 0, retries = 0;
  const hidden = new Set(), saving = new Set(), kept = state.kept ??= new Set();
  // What the steward asked for and is waiting on, the last thing that finished, and whether to leave the panel where it is.
  let task = null, notice = null, hold = false;
  // The step the steward opened, if not the one they are led to. Registers are looked up beside any other search.
  let focus = null, jump = false, pinned = null, at = null, matching = false, settling = null, lookups = 0, checking = false, checks = 0;
  const acted = () => { notice = null; hold = false; };

  const bar = el('progress', { max: 8, value: 0 }), count = text('span', '');
  const steps = el('ol', { className: 'assist-steps', ariaLabel: 'Steps' }), told = el('div', { className: 'assist-told', role: 'status', hidden: true });
  const live = el('p', { className: 'assist-live', role: 'status', hidden: true });
  const log = el('div', { className: 'assist-log', role: 'log', ariaLabel: 'Conversation', ariaLive: 'polite' });
  const slot = el('div', { className: 'assist-slot' });
  const scroll = el('div', { className: 'assist-scroll', tabIndex: 0, ariaLabel: person ? 'Update this person' : 'Update this organization' }, log, slot);
  const input = el('textarea', { rows: 2, maxLength: 40000, ariaLabel: 'Answer, paste details or ask a question' });
  const submit = el('button', { type: 'submit', textContent: 'Send' });
  const dock = el('div', { className: 'assist-dock', hidden: true });
  const composer = el('form', { className: 'assist-composer' }, input, group('assist-send', text('span', 'Enter to send · Paste anything you already have'), submit));
  const node = el('section', { className: 'record-research record-assistant', ariaLabel: person ? 'Update person' : 'Update organization' },
    group('assist-head', count, bar), steps, told, live, scroll, dock, composer);

  const say = (who, words, more = {}) => { state.log.push({ who, words, ...more }); if (state.log.length > 60) state.log.shift(); };
  const step = (update, words) => updateOrganization({ lead: lead.id, ...(person && { person }), archetype, ...(state.runRef && { runRef: state.runRef }), ...update }, words);

  const serial = () => reply?.steps?.[0]?.key === 'identity';
  function apply(data, labels) {
    // The person or part they asked about stays in front until that is settled, whatever else comes in meanwhile.
    const own = data.cards.find(c => /^(?:who|at):/.test(c.id));
    if (own || data.ran === 'Who') pinned = own ?? null;
    else if (pinned && !data.cards.some(c => c.id === pinned.id)) data.cards.unshift(pinned);
    reply = data;
    // What they asked for opens, even past a step that is not settled. With nothing to ask there, the record shows what it holds.
    if (data.show) { focus = data.show; jump = true; }
    // Beside the panel, the record opens at the same part. On a phone the panel stays in view.
    if (own?.id.startsWith('at:') && matchMedia('(min-width: 826px)').matches) onShow?.(SHOWS[own.step]);
    if (data.unkept) say('problem', 'That exchange could not be added to the discussion. Anything saved to the record is safe.');
    if (data.note) say('agent', data.note);
    // Naming the organization makes a search that found nothing worth running again. The endpoint decides whether it is.
    if (labels?.some(l => l === 'ein' || l === 'registration')) state.looked = [];
    onLead(data.lead, labels, data);
    if (data.photos) photosComing(data.lead.id);
    if (!touched || data.work && !node.querySelector('.assist-work') || !data.cards.some(c => c.id === shownCard)) draw();
    else head();
    ahead();
  }
  // Each step waits for the one before it, so two quick presses never compete over the record's version.
  function queue(work) {
    waiting++;
    head();
    const run = chain.then(work).catch(error => { hidden.clear(); settling = null; say('problem', error.message); draw(); }).finally(() => {
      waiting--;
      // Research finished while something was being saved. Read the record once more so neither is missed.
      if (!waiting && stale) { stale = false; refresh(); }
      head();
    });
    chain = run;
    return run;
  }
  const refresh = (more = {}) => queue(async () => {
    const { data } = await step({ do: 'open', ...more });
    if (!node.isConnected) return;
    if (more.skip) settling = null;
    // The first read brings back what was said before, and an answer that was never confirmed.
    if (data.log) { state.log.unshift(...data.log); state.recalled = true; state.runRef ??= data.runRef; override ??= data.confirm ?? null; }
    apply(data);
  });

  /** `inPlace`: pressed on one finding in the conversation or the evidence, so the panel stays where it is. */
  function save(card, items, typed, unticked = [], inPlace = false) {
    const contact = items.some(i => i.field === 'contact') || typed.some(t => t.contact);
    const why = blocked(contact);
    if (why) { say('problem', why); return draw(); }
    // What comes next depends on what was saved, so nothing new can be pressed until the save is confirmed.
    if (!inPlace) settling = { step: card?.step ?? at, words: 'Saving…' };
    if (card) hidden.add(card.id);
    if (!inPlace) pinned = null;
    focus = null;
    override = null;
    touched = false;
    acted();
    hold = inPlace;
    for (const i of items) saving.add(i.id);
    const entry = { who: 'saved', pending: true, words: 'Saving ' + (items.length + typed.length > 1 ? plural(items.length + typed.length, 'detail') : (items[0]?.label ?? 'this')) + '…' };
    state.log.push(entry);
    draw();
    queue(async () => {
      try {
        const { data } = await step({ do: 'accept', items: items.map(i => i.id), typed, ...(unticked.length && { skip: unticked.map(i => i.id) }) });
        hidden.clear();
        settling = null;
        for (const i of items) saving.delete(i.id);
        if (data.saved) {
          const keys = Object.keys(data.saved.undo.set);
          for (const i of items) kept.add(i.id);
          Object.assign(entry, { words: data.saved.words, undo: data.saved.undo, pending: false, ids: items.map(i => i.id) });
          notice = { ok: true, words: 'Saved to the profile: ' + saved(data.saved.words) + '.', keys, entry };
        }
        else {
          state.log.splice(state.log.indexOf(entry), 1);
          notice = { words: 'Not saved. ' + (data.note ?? 'Try again.') };
          if (data.note === 'Already on the record.') { notice = { ok: true, words: data.note }; for (const i of items) kept.add(i.id); }
        }
        apply(data, data.saved ? Object.keys(data.saved.undo.set) : undefined);
      } catch (error) { for (const i of items) saving.delete(i.id); state.log.splice(state.log.indexOf(entry), 1); notice = { words: 'Not saved. ' + error.message }; throw error; }
    });
  }
  function skip(card) {
    acted();
    if (card === pinned) pinned = null;
    // A part opened by name held no question, so there is nothing to remember as turned down.
    if (card.id.startsWith('at:')) { reply.cards = reply.cards.filter(c => c !== card); focus = null; touched = false; return draw(); }
    hidden.add(card.id);
    settling = { step: card.step, words: 'One moment…' };
    focus = null;
    override = null;
    touched = false;
    // Turning down what was found turns down those findings, not what a later search finds.
    say('skipped', card.kind === 'match' ? 'Not them: ' + (card.matches ?? []).map(m => m.name).join(', ') : 'Skipped ' + (card.items.length ? card.items.map(i => i.label).join(', ') : '“' + card.text + '”'));
    draw();
    refresh({ skip: card.items.length ? card.items.map(i => i.id) : [card.id] }).then(() => { hidden.delete(card.id); });
  }
  /** Takes the organization off the list, or brings it back. The endpoint checks the report again first. */
  function stage(step_, card) {
    const why = blocked(true);
    if (why) { say('problem', why); return draw(); }
    override = null;
    acted();
    queue(async () => { const { data } = await step({ do: step_, ...(card && { card: card.id }) }); apply(data); }).then(onStage);
  }
  function undo(entry) {
    const why = blocked('contacts' in entry.undo.set);
    if (why) { say('problem', why); return draw(); }
    const set = entry.undo;
    delete entry.undo;
    acted();
    for (const id of entry.ids ?? []) kept.delete(id);
    draw();
    queue(async () => { const { data } = await step({ do: 'undo', undo: set }); if (data.note) notice = { ok: true, words: data.note, keys: Object.keys(set.set) }; apply(data, Object.keys(set.set)); });
  }
  function answer(words) {
    const card = override ? null : current();
    say('you', words);
    acted();
    asking = true;
    asked = Date.now();
    draw();
    queue(async () => {
      try {
        const { data } = await step({ do: 'answer', ...(card && { card: card.id }) }, words);
        asking = false;
        if (data.look) { apply(data); return look(data.look.purpose, data.look.label, true, true, { ...(data.look.site && { site: data.look.site }), ...(data.look.state && { state: data.look.state }), ...(data.look.ein && { ein: data.look.ein }), ...(data.look.number && { number: data.look.number }), ...(data.look.name && { name: data.look.name }) }); }
        if (data.answer) { state.runRef = data.answer.runRef ?? state.runRef; say('agent', data.answer.text || 'I found nothing further on that.', { research: data.answer.research, offers: data.answer.offers }); }
        if (data.confirm) override = data.confirm;
        if (data.saved) { const entry = { who: 'saved', words: data.saved.words, undo: data.saved.undo }; state.log.push(entry); notice = { ok: true, words: 'Saved to the profile: ' + saved(entry.words) + '.', keys: Object.keys(entry.undo.set), entry }; }
        touched = false;
        if (data.skip && (override || card)) { if (override) { override = null; apply(data); } else { reply = data; skip(card); } }
        else if (data.yes && card) { reply = data; save(card, card.kind === 'match' ? card.items.filter(i => card.matches[0].items.includes(i.id) || Object.values(card.matches[0].accept ?? {}).some(rows => rows.some(r => r.on && r.ids.includes(i.id)))) : card.kind === 'ready' ? card.items.filter(i => !i.off) : card.items.slice(0, 1), [], card.kind === 'ready' ? card.items.filter(i => i.off) : []); }
        else apply(data, data.saved ? Object.keys(data.saved.undo.set) : undefined);
      } finally { asking = false; }
    });
  }

  // ── One step ahead: the research the record will need is run while the steward answers what is already known.
  function look(purpose, label, asked = false, said = false, more = {}) {
    if (asked) {
      if (task) return;
      touched = false;
      override = null;
      acted();
      if (!said) say('you', label);
      // The same search may already be running ahead, and then its result is the answer. Any other finishes first.
      // A website is read at once, beside any other search.
      const apart = ['Match', 'Who', 'Finance', 'Checks'].includes(purpose) || purpose === 'Website' && searching?.purpose !== purpose;
      task = { purpose, label, since: Date.now(), after: searching && searching.purpose !== purpose && !apart ? searching.label : '' };
      draw();
      if (['Match', 'Who', 'Finance', 'Checks'].includes(purpose) || apart && searching) return void readNow(purpose, label, more);
      if (searching) return;
    } else if (searching) return;
    begin(purpose, label, asked, more);
  }
  async function readNow(purpose, label, more) {
    try {
      const { data } = await step({ do: { Match: 'match', Who: 'who', Finance: 'finance', Checks: 'checks' }[purpose] ?? 'read', ...(['Finance', 'Checks'].includes(purpose) && { again: true }), ...more });
      task = null;
      if (data.busy) notice = { words: data.note ?? 'Another search is still running. Ask again in a moment.' };
      else finished(data, label);
      if (data.looked) say('agent', data.looked);
      if (data.answer) say('agent', data.answer.text, { research: data.answer.research, offers: data.answer.offers });
      if (node.isConnected) { if (waiting) { stale = true; draw(); } else apply(data); }
    } catch (error) {
      task = null;
      notice = { words: (purpose === 'Finance' ? 'Their returns were not read: ' : purpose === 'Checks' ? 'They were not checked: ' : purpose === 'Who' ? 'They were not looked up: ' : purpose === 'Match' ? 'The registers were not searched: ' : 'The website was not read: ') + error.message };
      if (node.isConnected) draw();
    }
  }
  /** Says that what was asked for is done, and brings up anything it needs confirmed. */
  function finished(data, label) {
    const entry = data.saved && { who: 'saved', words: data.saved.words, undo: data.saved.undo };
    notice = entry ? { ok: true, words: 'Saved to the profile: ' + saved(entry.words) + '.', keys: Object.keys(entry.undo.set), entry }
      : { ok: !data.confirm, words: data.confirm ? data.ran === 'Who' ? 'I could not confirm them at this organization.' : data.ran === 'Match' ? 'That number could not be checked.' : 'The website could not be opened.' : 'Finished: ' + label + '.' };
    if (entry) state.log.push(entry);
    if (data.confirm) override = data.confirm;
    // Everything their website says is shown together, since that is what was asked for.
    else if (data.ran === 'Website' && !data.show) focus = 'all';
  }
  function begin(purpose, label, asked, more = {}) {
    searching = { purpose, label };
    // The page may be drawn again during a search. The new panel takes over the one already running.
    const running = state.running = { ...searching, done: find(purpose, asked, more.site).finally(() => { if (state.running === running) state.running = null; }) };
  }
  async function find(purpose, asked, site) {
    if (!asked) state.looked.push(site || purpose);
    head();
    try {
      const { data } = await step(purpose === 'Finance' ? { do: 'finance' } : purpose === 'Website' ? { do: 'read', ...(site && asked && { site }) } : { do: 'research', ...(asked && { purpose }) });
      searching = null;
      const answered = task && task.purpose === purpose ? task : null;
      if (answered) {
        task = null;
        if (data.busy) notice = { words: 'Someone else is searching this record right now. Their findings will appear here.' };
        else finished(data, answered.label);
      }
      // Reading their website always says what it did. Other searches run ahead speak through the next card.
      if (data.looked && (['Website', 'Finance'].includes(purpose) || answered && !asked)) say('agent', data.looked);
      if (data.busy) {
        // Another tab or steward is looking at the same record. Their report will serve here too.
        state.looked = state.looked.filter(p => p !== purpose);
        if (retries++ < 4) setTimeout(() => { if (node.isConnected) refresh(); }, 15000);
        else say('agent', 'Another search of this record is still running. Its findings will be here when you come back.');
      } else {
        if (!data.ran) state.looked = state.looked.filter(p => p !== purpose || retries++ > 2);
      }
      if (!node.isConnected) return;
      // Its note is said once, even when the cards wait for a save to finish.
      if (waiting) { stale = true; if (data.note) say('agent', data.note); if (answered) draw(); }
      else apply(data);
    } catch (error) {
      searching = null;
      if (task?.purpose === purpose) task = null;
      notice = { words: 'The search stopped: ' + error.message };
      say('problem', 'The search stopped: ' + error.message);
      if (node.isConnected) draw();
    }
    head();
    // Only a search that was told to wait starts now. The others are already running beside this one.
    if (task?.after && !searching && node.isConnected) { task.after = ''; begin(task.purpose, task.label, true); draw(); }
  }
  /** Looks for the organization in the registers, beside any other search. It takes a few seconds and decides the first card. */
  async function match() {
    matching = true; lookups++;
    head();
    try {
      const { data } = await step({ do: 'match' });
      if (data.busy) setTimeout(() => { if (node.isConnected) refresh(); }, 5000);
      if (!node.isConnected) return;
      if (waiting) stale = true; else apply(data);
    } catch (error) { lookups = 8; say('problem', 'The registers were not searched: ' + error.message); if (node.isConnected) draw(); }
    finally { matching = false; head(); if (!waiting) ahead(); }
  }
  /** Checks what a funder would ask about, beside everything else. It holds nothing up, and colours the Alerts tab when it is done. */
  async function check() {
    checking = true; checks++;
    head();
    try {
      const { data } = await step({ do: 'checks' });
      if (data.busy) setTimeout(() => { if (node.isConnected) refresh(); }, 15000);
      if (data.looked) say('agent', data.looked);
      if (!node.isConnected) return;
      if (waiting) stale = true; else apply(data);
    } catch (error) { say('problem', 'The checks stopped: ' + error.message); if (node.isConnected) draw(); }
    finally { checking = false; head(); }
  }
  function ahead() {
    if (task || !node.isConnected) return;
    if (!matching && lookups < 8 && reply?.ahead.some(a => a.purpose === 'Match')) void match();
    if (!checking && checks < 3 && reply?.ahead.some(a => a.purpose === 'Checks')) void check();
    const next = reply?.ahead.find(a => !['Match', 'Checks'].includes(a.purpose) && !state.looked.includes(a.site || a.purpose));
    if (next && !searching && node.isConnected) look(next.purpose, next.label, false, false, { site: next.site });
  }

  const open = c => !hidden.has(c.id);
  const locked = () => reply?.cards.some(c => c.step === 'identity' && !c.parked && open(c));
  /** The card of the step they are led to, or of the one they opened. Nothing opens past a first step that is not settled. */
  const current = () => focus && (focus === 'identity' || jump || !locked()) && reply?.cards.find(c => c.step === focus && open(c)) || reply?.cards.find(c => open(c) && !c.parked && c.step !== 'all');
  function go(key) {
    focus = key; jump = false; override = null; touched = false;
    acted();
    const here = reply.steps.find(s => s.key === key);
    // A step that was passed over brings its question back. One that is done shows what was saved.
    if (key !== 'all' && !reply.cards.some(c => c.step === key && open(c))) {
      focus = null;
      if (here?.state === 'parked') return refresh({ do: 'revisit' }).then(() => { focus = key; draw(); });
      return onShow?.(SHOWS[key]);
    }
    draw();
  }
  function head() {
    const left = reply?.left;
    if (left) {
      bar.max = left.total; bar.value = left.done;
      count.textContent = left.done === left.total ? (person ? 'All details known' : 'Record complete') : left.done + ' of ' + left.total + ' details';
      count.title = left.missing.length ? 'Still open: ' + left.missing.join(', ') : '';
    }
    steps.hidden = !reply?.steps?.length;
    steps.className = 'assist-steps' + (serial() ? ' serial' : '');
    const shown = settling ? settling.step : current()?.step;
    if (serial()) {
      const all = reply.steps, on = all.findIndex(s => s.key === shown), settled = all.filter(s => s.state === 'done').length;
      bar.max = all.length; bar.value = settled;
      count.textContent = on >= 0 ? `Step ${on + 1} of ${all.length} · ${all[on].label}` : shown === 'all' ? 'Everything I found' : shown === 'money' ? 'Financials' : shown === 'alerts' ? 'Alerts' : settled === all.length ? 'Record complete' : settled + ' of ' + all.length + ' steps done';
      steps.replaceChildren(...all.map((s, i) => {
        const word = { done: 'done', parked: 'passed over', locked: 'after the first step' }[s.state];
        const press = el('button', { type: 'button', disabled: s.state === 'locked', onclick: () => go(s.key), title: s.label + (word ? ', ' + word : ''), ariaLabel: `${i + 1}. ${s.label}${word ? ', ' + word : ''}`, ...(s.key === shown && { ariaCurrent: 'step' }) },
          text('span', s.state === 'done' ? '✓' : String(i + 1), 'assist-n'), text('span', s.label, 'assist-name'));
        return el('li', { className: s.key === shown ? 'now' : s.state === 'now' ? 'open' : s.state }, press);
      }));
    } else steps.replaceChildren(...(reply?.steps ?? []).map((s, i) => el('li', { className: s.state, ...(s.state === 'now' && { ariaCurrent: 'step' }) },
      text('span', s.state === 'done' ? '✓' : String(i + 1), 'assist-n'), text('span', s.label))));
    told.hidden = !notice;
    told.className = 'assist-told' + (notice?.ok ? ' ok' : '');
    told.replaceChildren(...(notice ? [text('span', (notice.ok ? '✓ ' : '') + notice.words), notice.keys && onShow ? button('Show it', () => onShow(notice.keys), 'textbtn') : '', serial() && notice.entry?.undo ? button('Undo', () => undo(notice.entry), 'textbtn') : ''].filter(Boolean) : []));
    // What the steward asked for has a card of its own. This line is for work done ahead of them.
    const ahead = matching ? 'Looking in the state registers and the IRS list' : searching && task?.purpose !== searching.purpose ? (task ? '' : 'Working ahead: ') + searching.label : '';
    // One line always says whether anything is still running: a turning ring while it is, a still tick once it has stopped.
    const busy = ahead || (waiting ? (saving.size ? 'Saving to the profile' : 'Updating') : task || asking || searching ? 'Working on what you asked' : checking ? 'Checking registers, filings and reports about them' : '');
    const mine = !busy && current();
    live.hidden = !busy && !reply;
    live.className = 'assist-live' + (busy ? '' : ' idle');
    live.textContent = busy ? busy + '…' : 'Research finished. Nothing is running.' + (mine && mine.kind !== 'done' && mine.kind !== 'closed' ? ' The next step is yours.' : '');
    submit.disabled = asking;
  }

  function row(item, extra) {
    // A person's name is the heading, so it is not repeated in the line below it.
    const value = item.value.startsWith(item.label + ' · ') ? item.value.slice(item.label.length + 3) : item.value;
    return group('assist-item', group('assist-fact', text('strong', item.label), text('span', value, 'assist-value'),
      item.was && item.was !== item.value && text('small', 'The record says ' + item.was.replace(/^RA000599:/, 'Colorado ')), said(item.quote), basis(item, item.sure ? 'sure' : 'check'), item.note && text('small', item.note)), extra);
  }
  function evidence(card) {
    const { pages, checked, questions, searches, asks } = card.more;
    // What the card already offers is not repeated beneath it.
    const others = items => items.filter(i => !card.items.some(c => c.id === i.id));
    const people = others(card.more.people), values = others(card.more.values);
    const total = [people.length && plural(people.length, 'person', 'people'), values.length && plural(values.length, 'value'), pages.length && plural(pages.length, 'public finding')].filter(Boolean);
    const use = item => item.saved ? text('small', '✓ On the profile', 'assist-kept') : keep(item, 'Use');
    const section = (title, rows) => rows.length ? group('assist-section', text('h4', title), ...rows) : null;
    const chip = (label, onclick) => button(label, onclick, 'assist-chip');
    const some = nodes => nodes.filter(Boolean);
    const searchable = searches.length ? group('assist-chips', ...(card.next ? [] : asks).map(q => chip(q, () => answer(q))), ...searches.map(s => chip(s.label, () => look(s.purpose, s.label.replace(/ again\b/, ''), true))),
      // Their own pages change: new people, new photos. This reads them again now, whenever they were last read.
      !person && chip('Read their website again', () => look('Website', 'Read their website again', true))) : null;
    return el('details', { className: 'assist-more', open: state.open ?? (!card.step && card.weak && card.kind !== 'done') , ontoggle: event => { if (event.isTrusted) state.open = event.target.open; } },
      ...some([text('summary', total.length ? 'What else I found · ' + total.join(', ') : 'Dig further'), searchable,
      section('People', people.map(p => row(p, use(p)))), section('Every value found', values.map(v => row(v, use(v)))),
      section('From public pages', pages.map(p => group('assist-item', group('assist-fact', text('strong', p.label), text('span', p.value, 'assist-value'), el('details', { className: 'assist-where' }, text('summary', 'Source'), cite(p.source)))))),
      section('I can look into', questions.map(q => chip(q, () => answer(q)))),
      checkedLine(checked)]));
  }
  function checkedLine(checked) {
    const names = ok => checked.filter(c => c.ok === ok).map(c => c.label).join(', '), used = names(true), none = names(false);
    return used || none ? text('p', [used && 'I used ' + used + '.', none && 'Nothing usable came from ' + none + '.'].filter(Boolean).join(' '), 'assist-checked') : null;
  }
  /** Saves one finding where it stands, and shows there that it was saved. */
  function keep(item, label) {
    if (kept.has(item.id)) return text('small', '✓ Saved to the profile', 'assist-kept');
    const press = button(saving.has(item.id) ? 'Saving…' : label, () => save(null, [item], [], [], true), 'outline');
    press.disabled = saving.has(item.id);
    return press;
  }
  /** Shown in place of the question while something the steward asked for is running. */
  function workView() {
    const work = task ?? { label: 'Looking into your question', purpose: 'question', since: asked };
    const time = text('p', '', 'assist-time'), view = el('article', { className: 'assist-card working', ariaLabel: 'Working' },
      text('p', work.after ? 'Next: ' + work.label : work.label + '…', 'assist-say'),
      work.after ? text('p', 'First I am finishing: ' + work.after + '.', 'assist-note') : el('ul', { className: 'assist-covers' }, ...(COVERS[work.purpose] ?? COVERS.Everything).map(line => text('li', line))), time);
    const tick = () => { if (!task && !asking) return; const s = Math.round((Date.now() - work.since) / 1000); time.textContent = 'Working · ' + (s < 60 ? s + ' seconds' : Math.floor(s / 60) + ' min ' + s % 60 + ' s') + '. The result appears here.'; };
    tick();
    clearInterval(clock);
    clock = setInterval(() => view.isConnected ? tick() : clearInterval(clock), 1000);
    return view;
  }
  const first = name => name.split(' ')[0];
  /** What can be done next from here, as tags. Each keeps the steward in the step or takes them on. */
  function ways(card) {
    const chip = (label, onclick) => button(label, onclick, 'assist-chip');
    return group('assist-next', text('span', card.step === 'identity' ? 'What would help' : 'Next'), ...card.next.map(n => n.do === 'ask' ? chip(n.label, () => answer(n.text)) : n.do === 'look' ? chip(n.label, () => look(n.purpose, n.label, true))
      : n.do === 'step' ? chip(n.label + (n.step === 'all' ? '' : ' →'), () => go(n.step)) : n.do === 'open' ? (safe(n.url) ? el('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer', className: 'assist-chip', textContent: n.label + ' ↗' }) : '')
      : chip(n.label, () => { input.placeholder = n.placeholder; input.focus(); })).filter(Boolean));
  }
  /** Goes on without settling the question. Its step stays marked, and opens again when pressed. */
  function pass(card) { acted(); hidden.add(card.id); settling = { step: card.step, words: 'One moment…' }; focus = null; touched = false; say('skipped', card.pass + '.'); draw(); refresh({ skip: [card.id] }).then(() => { hidden.delete(card.id); draw(); }); }
  const MARK = { yes: ['✓', 'Agrees'], partly: ['≈', 'Partly agrees'], no: ['✕', 'Differs'], unknown: ['?', 'Not known yet'] };
  const FIT = { strong: 'Strong match', likely: 'Likely match', possible: 'Not confirmed' };
  /** One organization from the registers beside what is known about this one, line by line. */
  function candidate(card, m, top) {
    const ended = /dissol|revok|delinq|inactive|withdrawn|terminat|suspend|merged/i.test(m.status ?? '');
    const head = group('match-head', text('strong', m.name), m.under ? text('span', { parent: 'Main organization', return: 'Joint tax return only' }[m.group?.role] ?? 'Same group', 'match-fit') : text('span', FIT[m.fit], 'match-fit ' + m.fit), ...(!m.under && m.group?.role === 'parent' ? [text('span', 'Main organization', 'match-fit')] : []));
    const numbers = el('dl', { className: 'match-numbers' }, ...m.numbers.flatMap(n => [text('dt', n.label), text('dd', n.value + (n.label === 'State ID' && m.status ? ' · ' + m.status : ''), ended && n.label === 'State ID' ? 'ended' : '')]),
      ...(m.numbers.some(n => n.label === 'State ID') ? [] : [text('dt', 'State ID'), text('dd', 'Not found in a register I can search', 'none')]),
      ...(m.also ?? []).flatMap(a => [text('dt', 'Also registered'), el('dd', {}, text('span', a.source.label.replace(' business register', '') + ' ' + a.registration.slice(9) + (a.status ? ' · ' + a.status : '')))]));
    const line = s => el('tr', { className: s.agrees, dataset: { line: s.key } }, el('th', { scope: 'row' }, el('span', { className: 'match-mark', title: MARK[s.agrees][1], ariaHidden: 'true', textContent: MARK[s.agrees][0] }), text('span', s.label), text('span', MARK[s.agrees][1], 'sr-only')),
      ...(s.key === 'link' || s.key === 'group' ? [el('td', { colSpan: 2 }, text('span', s.theirs))] : [text('td', s.ours || 'Not known yet', s.ours ? '' : 'none'), el('td', {}, ...(s.key === 'place' && s.theirs ? m.places.map(p => text('span', p.place + ' ', 'match-place')).map((n, i) => (n.append(text('small', m.places[i].from)), n)) : [text('span', s.theirs || 'Not given', s.theirs ? '' : 'none')]))]));
    const rows = m.signals.flatMap(s => [line(s), ...(s.note ? [el('tr', { className: 'match-note' }, text('td', ''), el('td', { colSpan: 2, textContent: s.note }))] : [])]);
    const table = el('table', { className: 'match-table' }, el('thead', {}, el('tr', {}, el('td'), el('th', { scope: 'col', textContent: 'What we know' }), el('th', { scope: 'col', textContent: 'What they filed' }))), el('tbody', {}, ...rows));
    // Each tick stands beside the line it is about. Only one address can be the record's.
    const ticks = Object.entries(m.accept ?? {}).flatMap(([key, rows]) => rows.map(r => ({ ...r, key, box: el('input', { type: 'checkbox', checked: r.on }) })));
    for (const t of ticks) {
      t.box.onchange = () => { touched = true; if (t.box.checked) for (const x of ticks) if (x !== t && x.key === t.key) x.box.checked = false; sync(); };
      table.querySelector(`tr[data-line="${t.key}"] td:last-child`)?.append(el('label', { className: 'match-tick' }, t.box, text('span', t.label)));
    }
    const items = card.items.filter(i => m.items.includes(i.id)), both = items.length > 1, other = m.signals.some(s => s.key === 'number' && s.agrees === 'no');
    const picked = () => card.items.filter(i => ticks.some(t => t.box.checked && t.ids.includes(i.id)));
    const yes = button('', () => save(card, [...items, ...picked()], [], [{ id: 'match:details' }]), !other && top && m.fit !== 'possible' ? '' : 'outline');
    const sync = () => {
      const n = ticks.filter(t => t.box.checked).length, more = n ? plural(n, 'detail') : '';
      yes.textContent = !items.length ? 'Save ' + (n > 1 ? `the ${n} ticked details` : n ? 'the ticked detail' : 'what is ticked') : other ? 'Replace our tax ID with this one'
        : (top && m.fit !== 'possible' ? 'Yes, this is them' : 'This is them') + (both ? ' · save both numbers' : more ? ' · save the number' : '') + (more ? ' and ' + more : '');
      yes.disabled = !items.length && !n;
    };
    sync();
    const sources = el('details', { className: 'assist-where' }, text('summary', 'Sources'), ...[m.register, m.tax, m.filed].filter(Boolean).map(cite));
    const inside = [numbers, table, ...(items.length || ticks.length ? [group('match-act', yes)] : []), sources];
    return top ? group('match', head, ...inside) : el('details', { className: 'match' }, el('summary', {}, head, text('span', [m.places[0]?.place, m.formed && 'formed ' + m.formed, m.numbers[0]?.value].filter(Boolean).join(' · '), 'match-brief')), ...inside);
  }
  function cardView(card) {
    const title = text('p', card.text, 'assist-say'), actions = group('assist-actions');
    const body = [];
    // A question with nothing to press is answered where it is asked, so it never reads as still working.
    const typed = () => {
      const field = el('input', { type: 'text', maxLength: 2000, placeholder: card.placeholder ?? 'Type your answer…', ariaLabel: card.text });
      body.push(el('form', { className: 'assist-answer', onsubmit: event => { event.preventDefault(); const words = field.value.trim(); if (!words || asking) return; override = null; answer(words); } },
        field, el('button', { type: 'submit', textContent: 'Answer' })),
        text('small', card.waiting ? 'I am still looking for this. Answer now if you already know it, or skip it.' : 'Waiting for your answer. Skip it if you do not know.', 'assist-await'));
    };
    if (card.kind === 'ready') {
      const rows = card.items.map(item => {
        const tick = el('input', { type: 'checkbox', checked: !item.off, ariaLabel: item.label, onchange: () => { touched = true; sync(); } });
        let edited = null;
        const kind = FIELD[item.field];
        const edit = kind && button('Edit', () => {
          touched = true;
          edited = el(kind, { value: item.value, ariaLabel: item.label, ...(kind === 'textarea' && { rows: 3 }) });
          line.querySelector('.assist-value').replaceWith(edited);
          edit.remove();
          edited.focus();
        }, 'textbtn');
        const line = row(item, edit);
        line.prepend(tick);
        return { item, tick, node: line, value: () => edited ? edited.value.trim() : item.value };
      });
      const all = button('', () => {
        const keep = rows.filter(r => r.tick.checked && r.value());
        save(card, keep.filter(r => r.value() === r.item.value).map(r => r.item), keep.filter(r => r.value() !== r.item.value).map(r => ({ field: r.item.field, value: r.value() })), rows.filter(r => !r.tick.checked).map(r => r.item));
      }, '');
      const sync = () => { const n = rows.filter(r => r.tick.checked).length; all.textContent = !n ? 'Save' : n === rows.length && n > 1 ? 'Yes, save all ' + n : n === 1 ? 'Yes, save it' : 'Yes, save these ' + n; all.disabled = !n; };
      sync();
      body.push(...rows.map(r => r.node));
      actions.append(all, button('Skip', () => skip(card), 'textbtn'));
    } else if (card.kind === 'difference') {
      body.push(...card.items.map(item => row(item, button(item.value.length > 24 ? 'Use this' : 'Use ' + item.value, () => save(card, [item], []), ''))));
      actions.append(button(card.items[0]?.was ? 'Keep ' + (card.items[0].was.length > 40 ? 'what is there' : card.items[0].was.replace(/^RA000599:/, 'Colorado ')) : 'Skip', () => skip(card)));
    } else if (card.kind === 'contact') {
      body.push(...card.items.map((item, i) => row(item, button(item.label.includes(' ') && !/^Organization/.test(item.label) ? (/@|\d{3}|linkedin/.test(item.value) ? 'Set ' + first(item.label) + ' as contact' : 'Save ' + first(item.label) + '’s name') : 'Save the office line', () => save(card, [item], []), i ? 'outline' : ''))));
      if (!card.items.length) typed();
      actions.append(...(card.items.length ? [button('Someone else', () => input.focus())] : []), button('Skip', () => skip(card), 'textbtn'));
    } else if (card.kind === 'match') {
      body.push(...(card.matches ?? []).map((m, i) => candidate(card, m, i === 0)));
      if (card.matches && !['Go on without it', 'Keep ours, go on', 'It is right, go on'].includes(card.pass)) actions.append(button(card.matches.length > 1 ? 'None of these' : 'Not them', () => skip(card)));
      actions.append(button(card.pass, () => pass(card), /^(?:Keep|It is)/.test(card.pass) ? 'outline' : 'textbtn'));
    } else if (card.kind === 'identity' && card.items.length) {
      body.push(...card.items.map(item => row(item, button('This is them', () => save(card, [item], []), ''))));
      actions.append(button(card.items.length > 1 ? 'None of these' : 'Not them', () => skip(card)));
    } else if (card.kind === 'alert') {
      const { proof } = card;
      title.prepend(text('strong', proof.confirmed ? 'Potentially critical · On the state register' : 'Potentially critical · Unverified', 'assist-flag'));
      body.push(...[said(proof.quote), group('assist-basis', el('details', { className: 'assist-where' }, text('summary', 'Source'), cite(proof.source))), text('p', card.hint, 'assist-note')].filter(Boolean));
      if (card.mark) actions.append(button('Mark ' + card.mark.toLowerCase(), () => stage('close', card), proof.confirmed ? '' : 'outline'));
      actions.append(button('Check the registers again', () => look('Registration', 'Check the registers again', true), proof.confirmed ? 'outline' : ''), button('Keep it on the list', () => skip(card), 'textbtn'));
    } else if (card.kind === 'look') {
      body.push(text('p', card.hint, 'assist-note'));
      actions.append(button('Look them up', () => look('Person', 'Look them up', true), ''), button('No', () => skip(card), 'textbtn'));
    } else if (card.kind === 'done') actions.append(...extras(card), ...(person ? [] : [button('Read their website again', () => look('Website', 'Read their website again', true))]), ...(reply.skipped ? [button('Go back to what was skipped', () => refresh({ do: 'revisit' }))] : []));
    else if (card.kind === 'closed') actions.append(button('Bring it back', () => stage('reopen'), 'outline'), el('a', { href: place(), textContent: 'Back to the directory' }));
    else { if (card.expects && !card.items.length) typed(); actions.append(button(card.pass ?? 'Skip', () => skip(card), card.pass ? 'outline' : 'textbtn')); }
    if (card.notice) body.push(text('p', card.notice, 'assist-notice'));
    if (card.hint && (card.items.length || card.kind === 'match')) body.push(text('small', card.hint));
    return el('article', { className: 'assist-card' + (card.waiting ? ' waiting' : '') + (card.kind === 'alert' ? ' alert' : ''), dataset: { card: card.id } }, title, ...(card.kind === 'ready' && card.items.length > 1 ? [actions, ...body] : [...body, actions.childElementCount ? actions : '']), ...(card.kind === 'closed' ? [] : [evidence(card)]));
  }
  /** What they do, the money around it and where it fits. It is gathered by every search and reading, and needs no answer. */
  function portfolio() {
    const w = reply?.work;
    if (!w) return null;
    const line = (title, value, source, ...more) => group('assist-item', group('assist-fact', text('strong', title), ...[value && text('span', value, 'assist-value'), ...more, said(source.quote),
      el('details', { className: 'assist-where' }, text('summary', 'Source'), cite(source))].filter(Boolean)));
    const section = (title, rows) => rows.length ? group('assist-section', text('h4', title), ...rows) : null;
    const money = { 'grant received': 'Grant from ', 'grant made': 'Grant to ', campaign: 'Campaign: ', 'funding sought': 'Seeks funding: ' };
    const parts = [w.services.length && plural(w.services.length, 'service'), w.support.length && plural(w.support.length, 'grant or campaign', 'grants and campaigns'), w.fits.length && plural(w.fits.length, 'priority', 'priorities'),
      w.candidates.length && plural(w.candidates.length, 'candidate initiative')].filter(Boolean);
    const idea = c => {
      const drop = button('Not a fit', () => { drop.disabled = true; queue(async () => { const { data } = await step({ do: 'idea', items: [c.id], decision: 'dismissed' }); say('agent', 'Turned down “' + c.title + '”.'); apply(data); draw(); }); }, 'textbtn');
      return group('assist-item', group('assist-fact', text('strong', c.title), text('span', c.objective, 'assist-value'), text('small', c.priority + ' · Suggested by AI from the cited pages · Waiting for a steward'),
        el('details', { className: 'assist-where' }, text('summary', 'Source'), ...c.sources.map(cite))), drop);
    };
    return el('details', { className: 'assist-work', open: state.work ?? w.candidates.length > 0, ontoggle: event => { if (event.isTrusted) state.work = event.target.open; } },
      text('summary', 'What they do and where it fits · ' + parts.join(', ')),
      ...[section('Candidate initiative', w.candidates.map(idea)),
        section('Fits our priorities', w.fits.map(f => { const live = w.initiatives.filter(i => i.priority === f.priority); return line(f.priority, live.length ? 'Open initiative: ' + live.map(i => i.title).join(', ') : 'No open initiative yet', f.source); })),
        section('Services', w.services.map(s => line(s.name, s.serves && 'For ' + s.serves, s.source, s.subjects.length && group('assist-tags', ...s.subjects.map(x => text('span', x.label)))))),
        section('Grants and campaigns', w.support.map(s => line(money[s.kind] + s.name, [s.amount && '$' + s.amount.toLocaleString('en-US'), s.period].filter(Boolean).join(' · '), s.source)))].filter(Boolean));
  }
  function confirmView({ text: words, items }) {
    const rows = items.map(item => { const tick = el('input', { type: 'checkbox', checked: true, ariaLabel: item.label });
      return { item, tick, node: group('assist-item', tick, group('assist-fact', text('strong', item.label), text('span', item.value, 'assist-value'), item.was && text('small', 'Replaces ' + item.was))) }; });
    return el('article', { className: 'assist-card', dataset: { card: 'confirm' } }, text('p', words, 'assist-say'), ...rows.map(r => r.node),
      group('assist-actions', button('Save', () => { const typed = rows.filter(r => r.tick.checked).map(r => r.item.change); if (typed.length) save(null, [], typed); }, ''),
        button('Change it', () => { override = null; draw(); input.focus(); }), button('Discard', () => { override = null; draw(); refresh({ discard: true }); }, 'textbtn')));
  }
  function entryView(entry, at) {
    // Earlier days and other stewards are named once, above what they said.
    const line = e => e?.at ? [e.mine ? '' : e.by, day(e.at)].filter(Boolean).join(' · ') : '', heading = line(entry);
    const block = group('assist-entry ' + entry.who + (entry.at && !entry.mine ? ' theirs' : '') + (entry.pending ? ' pending' : ''),
      ...(entry.who === 'saved' && !entry.pending ? [text('strong', '✓ Saved to the profile')] : []), text('p', entry.who === 'saved' && !entry.pending ? saved(entry.words) : entry.words));
    if (heading && heading !== line(state.log[at - 1])) block.prepend(text('small', heading, 'assist-when'));
    for (const item of entry.offers ?? []) block.append(row(item, keep(item, 'Save')));
    const from = entry.research?.sources ?? [];
    if (from.length) block.append(el('details', { className: 'assist-where' }, text('summary', from.length === 1 ? 'From one source' : 'From ' + from.length + ' sources'),
      ...from.map(s => group('assist-from', ...[said(s.quote), cite(s)].filter(Boolean)))));
    if (entry.undo && onShow) block.append(button('Show it', () => onShow(Object.keys(entry.undo.set)), 'textbtn'));
    if (entry.undo) block.append(button('Undo', () => undo(entry), 'textbtn'));
    return block;
  }
  function draw() {
    const card = override || settling ? null : current(), top = scroll.scrollTop, stay = hold;
    shownCard = card?.id;
    // Only this step's exchange is in view. What came before is one press away. The last save is confirmed above, with its Undo.
    if (serial() && !override && !settling && card?.step !== at) { at = card?.step; state.mark = state.log.length; }
    const earlier = serial() ? Math.min(state.mark ?? 0, state.log.length) : 0, views = state.log.map(entryView);
    log.replaceChildren(...(earlier ? [el('details', { className: 'assist-earlier', open: state.earlier ?? false, ontoggle: e => { if (e.isTrusted) state.earlier = e.target.open; } }, text('summary', 'Earlier · ' + plural(earlier, 'message')), ...views.slice(0, earlier))] : []), ...views.slice(earlier).filter((_, i) => !serial() || state.log[earlier + i] !== notice?.entry && !state.log[earlier + i].pending));
    slot.replaceChildren(asking || task ? workView() : override ? confirmView(override) : card ? cardView(card)
      : text('p', settling ? settling.words : reply ? 'One moment…' : 'Opening the record and what is known about it…', 'assist-say'), ...[(!serial() || ['work', 'all', undefined].includes(card?.step)) && portfolio()].filter(Boolean));
    // The ways on sit above the box, so they are in view however long the card is.
    const on = !asking && !task && !override && card?.next?.length ? ways(card) : null;
    dock.hidden = !on;
    dock.replaceChildren(...(on ? [on] : []));
    node.classList.toggle('in-steps', !!serial());
    input.rows = serial() ? 1 : 2;
    input.placeholder = card?.placeholder ?? 'Type an answer, paste details or ask a question…';
    input.disabled = submit.disabled = card?.kind === 'closed';
    head();
    // Keep the latest exchange and the question in view. A tall card is read from its top.
    // A finding saved where it stands leaves the panel where it was.
    if (stay) { scroll.scrollTop = top; return; }
    requestAnimationFrame(() => { const last = log.lastElementChild; scroll.scrollTop = last ? last.offsetTop - 12 : 0; });
  }
  composer.onsubmit = event => {
    event.preventDefault();
    const words = input.value.trim();
    if (!words || asking) return;
    input.value = '';
    override = null;
    answer(words);
  };
  input.onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); composer.requestSubmit(); } };
  function start() {
    const { running } = state;
    if (running) {
      searching = running;
      running.done.then(() => { searching = null; if (node.isConnected) refresh(); });
    }
    return refresh(state.recalled ? {} : { log: true });
  }
  draw();
  /** Saves a card from elsewhere on the page with the press that asked for it. False when there is nothing like it to save. */
  function take(id) {
    const card = reply?.cards.find(c => c.id === id && !hidden.has(c.id));
    if (card) save(card, card.items.filter(i => !i.off), []);
    return !!card;
  }
  return { node, start, take, focus: () => input.focus(), refresh: () => { touched = false; return refresh(state.recalled ? {} : { log: true }); }, busy: () => waiting > 0 };
}
