// UPDATE ORGANIZATION, ONE STEP AT A TIME. The agenda works out everything worth asking. This puts it in the one order a
// vetter is led through: which organization this is, who to talk to, where they are, their pages, and what they do.
// The first step holds the others back until a state or tax ID is settled, or the vetter goes on without one. A search
// or a question that helps with the current step is offered as a way on from its card, so nobody has to leave the step.
import { splitPlace } from '../../../sos-lookup-mcp/src/profile/places.js';
import type { HistoryEntry, Purpose } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { registerName, REGISTERS } from '../../../sos-lookup-mcp/src/profile/registers.js';
import { samePerson, roster, current, onRecord, proposal, type Agenda, type Card, type LeadRow, type Next, type Offer, type Step } from './update-agenda.js';
import type { Sites } from './update-sites.js';
import { acceptable, compare, confirms, COVERS, matchDetails, matchOffers, missing as lacking, want, wantKey, WEB, type Compared, type Matched } from './update-match.js';

const KEYS = ['identity', 'contact', 'place', 'web', 'work'] as const;
type Key = typeof KEYS[number];
const LABEL: Record<Key, string> = { identity: 'State and tax ID', contact: 'Primary contact', place: 'Location', web: 'Website and social', work: 'What they do' };
const OF: Record<string, Key> = { contact: 'contact', city: 'place', state: 'place', street: 'place', postalCode: 'place', place: 'place', website: 'web', site: 'web', mission: 'work', topics: 'work' };
const stepOf = (c: Card): Key => c.kind === 'alert' || c.kind === 'match' ? 'identity' : OF[c.topic] ?? 'identity';
const field = (o: Offer) => 'field' in o.change ? o.change.field : 'site' in o.change ? 'site' : 'contact';
const list = (items: string[], and = 'and') => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ` ${and} ` + items.at(-1);
const DAY = 86_400_000;

interface Parts {
  cards: Card[]; ready: Offer[]; ahead: Agenda['ahead']; left: Agenda['left']; offers: Offer[]; gone: Set<string>; reached: boolean; disputed: boolean; newest?: HistoryEntry;
  card(c: Omit<Card, 'more' | 'items' | 'placeholder'> & { items?: Offer[]; placeholder?: string }): Card;
  listing(fields: string[]): string | undefined; people: Offer[]; match: Matched | null; sites?: Sites; unopened?: boolean; now: number;
}

const agrees = (m: Compared) => m.signals.filter(s => s.agrees === 'yes' && s.key !== 'link' && s.key !== 'group' && !s.note?.startsWith('Found on the web')).map(s => ({ number: 'number', name: 'name', place: 'location', website: 'website', people: 'people', phone: 'phone number', work: 'work' })[s.key as 'name']);
/** Which organization this is: the comparison to confirm, or nothing when the numbers are settled. */
function identity(row: LeadRow, p: Parts): { card?: Card; look: boolean } {
  // "Boulder, CO" saved in the city field is still a state to compare by.
  const lead: LeadRow = { ...row, ...splitPlace(row.city, row.state) };
  const { match, gone } = p, held = !!(lead.ein || lead.registration), whole = !!lead.ein && !!(lead.registration || lead.organization);
  const mine = (m: { ein?: string; registration?: string }) => !!lead.ein && m.ein === lead.ein || !!lead.registration && m.registration === current(lead, 'registration');
  const choices = [...matchOffers(match), ...matchDetails(match, lead, p.sites)], rated = match ? compare(lead, p.offers, match, p.sites) : [];
  for (const m of rated) {
    const its = matchOffers(match).filter(o => o.id.startsWith('match-' + m.id + '-'));
    m.items = its.filter(o => !onRecord(lead, o.change) && !(lead.organization && field(o) === 'registration')).map(o => o.id);
    m.numbers = its.map(({ label, value }) => ({ label, value })).reverse();
    // Nothing is taken from an organization with another tax ID than the one on the record.
    if (!lead.ein || !m.ein || m.ein === lead.ein) { const accept = acceptable(lead, m, choices, p.now, p.sites); if (accept) m.accept = accept; }
  }
  const chosen = rated.find(mine), age = match ? p.now - Date.parse(match.at) : Infinity, down = !!match?.looked.length && match.looked.every(l => !l.ok);
  const look = !match || !!p.unopened || (match.v ?? 0) < COVERS || age > (down ? DAY / 24 : 30 * DAY) || !chosen && match.key !== wantKey(want(lead, { states: match.states }));
  const make = (c: Partial<Card> & { text: string }, shown: Compared[] = []): Card => {
    const { items: _, ...rest } = c;
    return { ...p.card({ id: 'match', kind: 'match', topic: 'identity', expects: 'identity', weak: true, placeholder: 'An EIN, a state ID, a city, a website or a name there…', pass: held ? 'It is right, go on' : 'Go on without a number', ...rest,
      items: choices.filter(o => shown.some(m => m.items.includes(o.id) || Object.values(m.accept ?? {}).some(rows => rows.some(r => r.ids.includes(o.id))))), notice: p.listing(['city']) }), ...(shown.length && { matches: shown }), ...(gone.has('match') && { parked: true }) };
  };
  const ways = (top?: Compared): Next[] => {
    const without = top ? lacking(top) : [...(lead.website ? [] : ['website' as const]), ...(lead.city ? [] : ['place' as const])], by = match?.byHand.find(b => b.state === lead.state || top?.places.some(x => x.place.endsWith(b.state)));
    const open: Next[] = [];
    if (top?.fit !== 'strong') {
      if (without.includes('website')) open.push({ label: 'Find their website', do: 'ask', text: 'Find their website' });
      if (without.includes('people' as never)) open.push({ label: 'Find who runs it', do: 'ask', text: 'Who leads this organization?' });
      if (without.includes('place')) open.push({ label: 'I know where they are', do: 'type', placeholder: 'City and state, such as Waco, TX' });
    }
    if (by && !top?.registration) open.push({ label: `Open ${by.name}’s register`, do: 'open', url: by.url });
    return [...open, { label: 'Look in another state', do: 'type', placeholder: 'The state, such as Texas' }, { label: 'Type the number', do: 'type', placeholder: 'EIN 12-3456789, or a state and its number' }];
  };
  if (!match && whole) return { look, card: make({ waiting: 'Match', next: [], text: 'I am checking the numbers on the record against the registers.' }) };
  if (!match) return { look, card: make({ waiting: 'Match', text: held ? `The record has ${lead.ein ? 'EIN ' + lead.ein : registerName(current(lead, 'registration'))}. I am looking for its other number.` : `First, which organization is this? I am looking for ${lead.name} in the state registers and the IRS list.`, next: ways() }) };
  // The registers say these numbers are this organization's. An older search that could not tell does not count against that.
  if (chosen && confirms(lead, chosen) && !chosen.items.length && whole) {
    if (!chosen.accept) return { look };
    const agreed = agrees(chosen), hand = match.byHand.find(b => chosen.places.some(x => x.place.endsWith(b.state))), card = make({ id: 'match:details', weak: false, pass: 'Keep ours, go on', next: hand ? [{ label: `Open ${hand.name}’s register`, do: 'open', url: hand.url }] : [],
      text: `These are the right numbers. The ${list(agreed)} agree. Their filings also give the details below. Tick what should go on the record.`,
      ...(hand && { hint: `They also give an address in ${hand.name}. They may be registered there too, and I cannot search that register myself.` }) }, [chosen]);
    const { parked: _, ...rest } = card;
    return { look, card: { ...rest, ...((gone.has('match:details') || gone.has('match')) && { parked: true }) } };
  }
  // The number on file belongs to the group's joint return, so the main organization's own number is offered in its place.
  const main = chosen?.group?.role === 'return' ? rated.find(m => m.id === chosen.under) : undefined;
  if (main?.items.length && !main.items.some(i => gone.has(i)))
    return { look, card: make({ weak: false, pass: 'Keep ours, go on', next: [], text: `EIN ${lead.ein} only files the joint tax return of IRS group ${main.group!.number}. ${main.name} has its own, ${main.ein}. Use that instead?` }, [main]) };
  if (whole && !p.disputed) return { look };
  const named = chosen?.signals.find(s => s.key === 'name')?.agrees !== 'no';
  if (held && named && (!p.disputed || chosen && confirms(lead, chosen))) {
    if (chosen?.items.length) {
      const state = chosen.items.some(i => i.endsWith('registration')), what = state ? registerName(chosen.registration!) : 'EIN ' + chosen.ein;
      return { look, card: make({ pass: 'Go on without it', next: [], text: `The record has their ${state ? 'tax ID' : 'state ID'}. ${state ? 'The state register' : 'The IRS list'} has them too, as ${what}. Add it?` }, [chosen]) };
    }
    const by = !lead.registration && !lead.organization && match.byHand.find(b => b.state === lead.state || chosen?.places.some(x => x.place.endsWith(b.state)));
    return by ? { look, card: make({ pass: 'Go on with the tax ID', placeholder: by.name + ' and the number', text: `The tax ID is settled. I cannot search ${by.name}’s register myself. If you look them up there, type the number here.`, hint: by.why, next: [{ label: `Open ${by.name}’s register`, do: 'open', url: by.url }] }) } : { look };
  }
  // Once one is in their own town, a namesake in another state with nothing else in common is only noise.
  const said = (m: Compared, key: string) => m.signals.find(s => s.key === key)?.agrees, home = rated.some(m => m.signals.some(s => s.key === 'place' && s.agrees === 'yes' && !s.note?.includes(WEB)) && said(m, 'name') !== 'no');
  const noise = (m: Compared) => home && said(m, 'place') === 'no' && !m.signals.some(s => s.agrees === 'yes' && !['name', 'link', 'group'].includes(s.key)) && !rated.some(x => x.under === m.id || m.under === x.id);
  const shown = rated.filter(m => m === chosen || !noise(m) && m.items.length && !m.items.some(i => gone.has(i))).sort((a, b) => Number(b === chosen) - Number(a === chosen)).slice(0, 5), kin = shown.filter(m => m.under && m.under === shown[0]?.id).length, apart = shown.filter(m => !m.under).length, top = shown[0], reading = p.ahead.some(a => a.purpose === 'Website' || a.purpose === 'Everything');
  if (held) {
    const against = p.newest?.sources.find(s => s.outcome === 'ambiguous_match'), number = lead.ein ? 'EIN ' + lead.ein : registerName(current(lead, 'registration'));
    return { look, card: make({ next: ways(top), text: `The record has ${number}, ${!named ? `which belongs to ${chosen!.name}` : `and ${against?.label ?? 'another source'} does not agree with it`}.${named && /^(?:It names|This EIN) /.test(against?.detail ?? '') ? ' ' + against!.detail : ''} ${shown.length ? 'Compare them below.' : 'Is it right? If not, type the right one.'}` }, shown) };
  }
  if (!top) {
    const own = p.offers.filter(o => !o.choice && ['ein', 'registration'].includes(field(o)) && !onRecord(lead, o.change) && !gone.has(o.id));
    if (own.length) return { look, card: { ...p.card({ id: 'ready:identity', kind: 'ready', topic: 'identity', items: own, text: `The filings I matched give their ${list(own.map(o => field(o) === 'ein' ? 'tax ID' : 'state ID'))}. Is this right?` }), next: ways() } };
    const used = match.looked.filter(l => l.ok).map(l => l.label), asked = match.asked && !match.asked.found ? ` Nothing lists ${match.asked.number}.` : '';
    return { look, card: make({ next: ways(), text: down ? 'The state registers and the IRS list did not answer. I will try again, or you can type the number.'
      : `I searched ${list(used)}${rated.length ? ', and you turned down what I found' : ` and found nobody named ${lead.name}`}.${asked} ${lead.website ? 'The legal name may differ from the one they use.' : 'Their website or legal name would help.'}` }) };
  }
  const at = top.places[0]?.place, who = top.name + (at ? ' in ' + at : ''), agreed = agrees(top);
  const without = lacking(top).map(k => ({ website: 'their website', people: 'the name of someone there', place: 'where they are' })[k]), settle = without.length ? `${list(without, 'or')[0]!.toUpperCase() + list(without, 'or').slice(1)} would settle it.` + (reading ? ' I am looking for that now.' : '') : 'Compare them below.';
  const same = agreed.length ? `The ${list(agreed)} ${agreed.length === 1 && agreed[0] !== 'people' ? 'agrees' : 'agree'}.` : 'Nothing on the record confirms it yet.';
  const group = kin && top.group?.role === 'parent' ? ` It is the main organization of an IRS group. The other ${kin === 1 ? 'tax ID belongs' : kin + ' tax IDs belong'} to the same group, so use this one unless you mean a member.` : '';
  return { look, card: make({ next: ways(top), weak: top.fit !== 'strong', ...(group && { hint: group.trim() }), text: top.fit === 'strong' ? `This looks like ${who}. ${same} Is this them?` : top.fit === 'likely' ? `This is probably ${who}. ${same}${without.length ? ' ' + settle : ''}`
    : lead.state && shown.every(m => said(m, 'place') === 'no') ? `I found ${apart === 1 ? 'an organization' : apart + ' organizations'} with this name, but ${apart === 1 ? 'it is not' : 'none is'} in ${Object.values(REGISTERS).find(r => r.state === lead.state)?.name ?? lead.state}. They may file under another name. ${settle}`
    : apart === 1 ? `One organization fits so far: ${who}. ${same} ${settle}` : `${apart} organizations could be this one. ${settle}` }, shown) };
}

export function inTurn(lead: LeadRow, p: Parts): Agenda {
  const { card, ready, gone } = p, ahead = [...p.ahead], cards = p.cards.map((c): Card => ({ ...c, step: stepOf(c) }));
  const id = identity(lead, p);
  if (id.look) ahead.unshift({ purpose: 'Match', label: 'Looking in the state registers and the IRS list' });
  if (id.card) cards.push({ ...id.card, step: 'identity' });
  const group = (key: Key, topic: Card['topic'], text: string) => {
    const items = ready.filter(o => OF[field(o)] === key);
    if (items.length) cards.push({ ...card({ id: 'ready:' + key, kind: 'ready', topic, items, text, notice: p.listing(items.map(field)), weak: items.every(o => !o.sure) }), step: key });
  };
  group('place', 'place', 'Is this where they are?');
  group('web', 'website', ready.some(o => field(o) === 'website') ? 'Is this their website?' : 'Are these their pages?');
  group('work', 'mission', 'Is this what they do?');
  // Once there is someone to talk to, the others their own website lists are offered together.
  const seats = new Set(cards.filter(c => c.id === 'board').flatMap(c => c.items.map(i => i.id))), offered = p.offers.filter(o => seats.has(o.id)), others = p.reached ? p.people.filter(o => !offered.some(x => x.id === o.id || 'contact' in x.change && 'contact' in o.change && samePerson(x.change.contact, o.change.contact))) : [];
  if (others.length) cards.push({ ...card({ id: 'ready:contact', kind: 'ready', topic: 'contact', items: others, text: others.length === 1 ? 'Their website also gives this. Save it too?' : 'Their website also lists these. Save them too?' }), step: 'contact' });
  const all = [...ready, ...p.people.filter(o => !ready.includes(o))], kinds = new Set(ready.map(o => OF[field(o)]));
  const whole = kinds.size > 1 || all.some(o => o.own) && all.length > 1 ? { ...card({ id: 'ready', kind: 'ready', topic: 'details', items: all, notice: p.listing(all.map(field)), text: all.some(o => o.own) ? proposal(all) : 'This is everything I found. Say yes to save what is ticked.' }), step: 'all' as const } : undefined;

  const first = (c: Card) => c.kind === 'alert' ? 0 : c.kind === 'match' || c.id === 'contact' || c.id === 'ask:contact' ? 1 : c.id === 'board' ? 2 : 3;
  const at = (c: Card) => KEYS.indexOf(c.step as Key);
  cards.sort((a, b) => Number(!!a.parked) - Number(!!b.parked) || at(a) - at(b) || Number(!!a.waiting) - Number(!!b.waiting) || first(a) - first(b));
  const live = cards.filter(c => !c.parked), now = live[0]?.step as Key | undefined;
  const empty: Record<Key, boolean> = { identity: !lead.ein && !lead.registration, contact: !p.reached, place: !lead.city || !lead.state, web: !lead.website, work: !lead.mission || !lead.topics?.length };
  const steps = KEYS.map((key): Step => ({ key, label: LABEL[key], state: key === now ? 'now' : now === 'identity' ? 'locked' : live.some(c => c.step === key) ? 'open' : empty[key] ? 'parked' : 'done' }));
  for (const c of live) if (c.step !== 'identity') {
    const later = steps.find((s, i) => i > at(c) && s.state === 'open'), good = c.kind === 'ready' || c.items.length > 0 && !c.weak, asks = good ? [] : c.more.asks.slice(0, 2).map((q): Next => ({ label: q.replace(/\?$/, ''), do: 'ask', text: q }));
    // Someone on the record with no way to reach them is the next thing to look for.
    const mute = c.step === 'contact' ? roster(lead).find(x => x.name && !x.email && !x.phone && !x.linkedin) : undefined;
    c.next = [...(mute ? [{ label: `Find an email or LinkedIn for ${mute.name}`, do: 'ask', text: `Find an email or LinkedIn for ${mute.name}` } as Next] : []), ...asks, ...(good || c.waiting ? [] : c.more.searches.slice(0, 1).map((s): Next => ({ label: s.label, do: 'look', purpose: s.purpose as Purpose }))),
      ...(whole && c === live[0] ? [{ label: `See all ${all.length} details I found`, do: 'step', step: 'all' } as Next] : []), ...(later ? [{ label: 'Go on to ' + later.label.toLowerCase(), do: 'step', step: later.key } as Next] : [])];
  }
  if (whole && now !== 'identity') cards.push(whole);
  if (!live.length) cards.unshift(card({ id: 'done', kind: 'done', topic: 'details', placeholder: 'Add anything else, or ask a question…', text: !p.left.missing.length ? 'This record is complete.' : 'That is everything I could find. Still open: ' + p.left.missing.join(', ') + '.' }));
  return { cards, ahead, left: p.left, steps };
}
