/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// WHERE THE PEOPLE ARE ON A PAGE. This runs inside the browser, in the page itself, so it sees what a visitor sees once scripts,
// styles and lazy pictures have run. It finds each thing that reads like a name, then grows a box around it until the box would
// take in the next name: that is one person's block, whatever the site is built with. The idea is from churchflow, which learned
// the class names of the block; measuring by names needs no class names. Nothing here decides who is a leader (site-people.ts).
export interface Block {
  /** The line that reads like a name. */ name: string; /** The lines beside it, nearest first. */ lines: string[]; /** The heading above it. */ section: string;
  email: string; phone: string; linkedin: string;
  /** The picture in the block: its number on the page, for taking a picture of it, and its address. */ photo?: { mark: number; url: string };
}
export interface PageRead { blocks: Block[]; links: { url: string; text: string }[]; title: string }

/** Self-contained: it is sent to the page as text, so it uses nothing from outside itself. */
export function readPeoplePage(): PageRead {
  interface Item { text: string; el: Element; heading: boolean }
  const items: Item[] = [], clean = (s: string) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'NAV', 'FOOTER', 'FORM', 'IFRAME', 'SELECT', 'TEXTAREA']);
  let held: { text: string; el: Element | null } = { text: '', el: null };
  const flush = () => {
    const text = clean(held.text);
    if (text.length > 1 && held.el && items.length < 6000) items.push({ text, el: held.el, heading: !!held.el.closest('h1,h2,h3,h4') });
    held = { text: '', el: null };
  };
  const walk = (node: Node) => {
    if (node.nodeType === 3) { if (clean(node.textContent ?? '')) { held.el ??= node.parentElement; held.text += node.textContent; } else if (held.text) held.text += ' '; return; }
    if (!(node instanceof Element) || SKIP.has(node.tagName.toUpperCase())) return;
    if (node.tagName === 'BR') { flush(); return; }
    const style = getComputedStyle(node);
    // A closed tab or accordion still lists people. Anything else that is hidden is not on the page.
    if (style.visibility === 'hidden' || style.display === 'none' && !node.closest('[role=tabpanel],details,[class*=tab],[class*=accordion]')) return;
    const block = style.display !== 'inline' && style.display !== 'contents';
    if (block) flush();
    for (const child of [...node.childNodes, ...(node.shadowRoot?.childNodes ?? [])]) walk(child);
    if (block) flush();
  };
  walk(document.body);

  const TITLES = /^(?:(?:the )?(?:rev(?:erend)?|fr|father|dr|mr|mrs|ms|prof|pastor|deacon|elder|bishop|rabbi|sister|brother|hon(?:orable)?|judge|chief|sgt|lt|capt|col|gen)\b\.? )+/i;
  const AFTER = /,? (?:ph\.?d|m\.?d|ed\.?d|j\.?d|esq|m\.?b\.?a|m\.?s\.?w|l\.?c\.?s\.?w|m\.?a|m\.?s|b\.?a|r\.?n|c\.?p\.?a|m\.?div|d\.?min|jr|sr|ii|iii|iv|lpc|lmft|mph|mpa|cfre)\b\.?/gi;
  const NOT = /\b(?:our|the|about|contact|us|team|staff|board|meet|home|welcome|news|events?|donate|give|volunteer|program|services?|mission|vision|values|history|privacy|policy|learn|read|more|view|sign|log|join|get|involved|help|support|partners?|sponsors?|office|address|phone|email|street|avenue|road|suite|department|school|church|ministr\w+|center|foundation|inc|llc|association|council|committee|university|college|hospital|group|company|director|manager|president|officer|chair\w*|trustee|treasurer|secretary|coordinator|executive|senior|pastor|members?|leadership|advisory|emeritus|january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|united|states|new york|all rights|follow|share|menu|search|close|back|next|previous|photo|image|annual|report|impact|story|stories|human|trafficking|women|men|children|youth|family|families|community|safe|house|project|network|professional|driver|specialist|assistant|associate|analyst|advisor|adviser|administrator|administrative|accountant|bookkeeper|counselor|therapist|clinician|supervisor|intern|engineer|developer|designer|consultant|advocate|liaison|teacher|instructor|educator|principal|attorney|lawyer|nurse|technician|receptionist|founder|co-founder|owner|partner|deputy|vice|chief|lead|operations|affairs|external|internal|finance|development|marketing|communications?|outreach|engagement|strategic|data|systems?|training|resources|industries|agencies|initiatives|campus|location|weekend|select|choose|video|player|download|reject|accept|cookies?|international|national|global)\b/i;
  const WORD = /^(?:\p{Lu}[\p{L}'’-]*\.?|(?:\p{Lu}\.){2,3}|(?:de|del|der|den|di|da|dos|du|la|le|van|von|bin|al|st)\.?|["“'‘(]\p{Lu}[\p{L}'’-]*["”'’)])$/u;
  const named = (s: string) => {
    const t = clean(s.replace(TITLES, '').replace(AFTER, '')).replace(/[,;:]$/, ''), parts = t.split(' ');
    if (t.length < 4 || t.length > 60 || NOT.test(t)) return false;
    const joined = parts.filter(p => /^(?:&|and|\+)$/i.test(p)).length, words = parts.filter(p => !/^(?:&|and|\+)$/i.test(p));
    return joined <= 1 && words.length >= 2 && words.length <= (joined ? 6 : 5) && words.every(w => WORD.test(w)) && /^\p{Lu}[\p{L}'’-]+$/u.test(words.at(-1)!.replace(/\.$/, '')) && words.filter(w => w.replace(/\P{L}/gu, '').length > 1).length >= 2;
  };
  /** A line that is a name, or begins with one: "Jane Doe, Director". */
  const nameIn = (s: string) => { if (s.length > 160) return ''; if (named(s)) return s; const head = s.split(/\s*(?:,|\||–|—| - |:|\()\s*/)[0]!; return head !== s && named(head) ? head : ''; };
  const people = items.flatMap((item, i) => { const name = nameIn(item.text); return name ? [{ i, name, item }] : []; }).slice(0, 400);

  const pictures = [...document.querySelectorAll<HTMLElement>('img, [style*="background"], [class*=image], [class*=photo], [class*=avatar], [class*=headshot]')].flatMap((el, mark) => {
    const box = el.getBoundingClientRect(), img = el instanceof HTMLImageElement ? el : null;
    const raw = img ? img.currentSrc || img.src : /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(el).backgroundImage)?.[1] ?? '';
    if (box.width < 60 || box.height < 60 || box.width > 1100 || !/^https:/.test(raw) || /\.svg(?:$|\?)|logo|icon|placeholder|sprite/i.test(raw.split('/').pop() ?? '')) return [];
    el.setAttribute('data-sx-photo', String(mark));
    return [{ el, mark, url: raw, size: box.width * box.height }];
  });

  // A site builder may lay each photo and each name out as separate pieces of one grid, so no box holds both. Then the photo
  // standing just above a name, or just left of it, is theirs: each photo goes to the name nearest it, and to no other.
  const spot = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left + scrollX, right: r.right + scrollX, top: r.top + scrollY, bottom: r.bottom + scrollY }; };
  const places = people.map(p => spot(p.item.el));
  const beside = new Map<number, (typeof pictures)[number]>(), far = new Map<number, number>();
  for (const p of pictures) {
    if (people.some(q => p.el.contains(q.item.el))) continue;
    const at = spot(p.el);
    let best = -1, least = Infinity;
    for (const [n, name] of places.entries()) {
      if (name.right <= name.left) continue;
      const middle = (name.left + name.right) / 2, level = (name.top + name.bottom) / 2;
      const above = middle > at.left && middle < at.right && name.top >= at.bottom - 8 ? name.top - at.bottom : Infinity;
      const left = level > at.top && level < at.bottom && name.left >= at.right - 8 ? name.left - at.right : Infinity;
      const gap = Math.min(above < 160 ? above : Infinity, left < 120 ? left : Infinity);
      if (gap < least) { least = gap; best = n; }
    }
    if (best >= 0 && least < (far.get(best) ?? Infinity)) { far.set(best, least); beside.set(best, p); }
  }

  const blocks = people.flatMap(({ i, name, item }, n): Block[] => {
    const next = people[n + 1], last = people[n - 1], other = (el: Element) => people.some(p => p.name !== name && el.contains(p.item.el));
    let box = item.el;
    while (box.parentElement && box.parentElement !== document.body && !/^(?:MAIN|BODY|HTML)$/.test(box.parentElement.tagName) && !other(box.parentElement)) box = box.parentElement;
    let inside = items.filter(x => x !== item && box.contains(x.el)), links: Element = box;
    // A page of one person, or a long article: only what is close to the name is theirs.
    if (inside.length > 40) inside = inside.filter(x => Math.abs(items.indexOf(x) - i) <= 4);
    // Names and roles in one flat run, with nothing around each person: what follows up to the next name is theirs.
    if (!inside.length) inside = items.slice(i + 1, Math.min(next?.i ?? items.length, i + 4));
    const near = [...inside].sort((a, b) => Math.abs(items.indexOf(a) - i) - Math.abs(items.indexOf(b) - i)).map(x => x.text);
    const rest = item.text === name ? [] : [item.text];
    const above = items.slice(0, i).reverse().find(x => x.heading && !box.contains(x.el) && !nameIn(x.text))?.text ?? '';
    const held = pictures.filter(p => box.contains(p.el)).sort((a, b) => b.size - a.size);
    // Beside a bare name, the picture just before it is theirs when no other name stands between.
    const before = held.length || box !== item.el ? undefined : pictures.filter(p => p.el.compareDocumentPosition(item.el) & 4 && (!last || last.item.el.compareDocumentPosition(p.el) & 4)).at(-1);
    const photo = held[0] ?? before ?? beside.get(n), href = (q: string) => links.querySelector<HTMLAnchorElement>(q)?.href ?? '';
    const mail = href('a[href^="mailto:"]').replace(/^mailto:/i, '').split('?')[0]!, written = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(near.slice(0, 6).join(' '))?.[0] ?? '';
    let email = mail || written; try { email = decodeURIComponent(email); } catch { /* as written */ }
    return [{ name, lines: [...rest, ...near].map(l => l.slice(0, 160)).slice(0, 6), section: above.slice(0, 100), email: email.trim().toLowerCase(),
      phone: href('a[href^="tel:"]').replace(/^tel:/i, ''), linkedin: href('a[href*="linkedin.com/in/"]'), ...(photo && { photo: { mark: photo.mark, url: photo.url } }) }];
  });
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].slice(0, 800).map(a => ({ url: a.href.split('#')[0]!, text: clean(a.textContent ?? '').slice(0, 80) }));
  return { blocks, links, title: clean(document.title).slice(0, 160) };
}
