import type { Channel, Dossier, Person, Purpose } from './organization-research';

export const linkedinProfile = (value: string) => /^https:\/\/(?:www\.)?linkedin\.com\/in\/[a-z0-9-]{2,96}\/?$/i.test(value);
export const workEmail = (value: string) => value.length <= 254 && /^[a-z0-9._+'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(value);
type Contact = Person & Channel & { canEmail: boolean; canInvite: boolean; why?: string; ask?: string };
type Report = Pick<Dossier, 'purpose'|'people'|'resolved'|'sources'|'channels'|'recommendation'|'related'>;
const key = (v: string) => v.trim().replace(/\s+/g,' ').toLowerCase();
const same = (a: Channel, b: Channel) => !!a.name && !!b.name && key(a.name) === key(b.name) && key(a.organization) === key(b.organization);
const questions = {
  Everything: 'Who can help us confirm your public profile, current programs and opportunities to work together?',
  Registration: 'Who should register and maintain your organization’s profile in MyOrgWallet?',
  Identity: 'Can you confirm the organization’s current legal name and who represents it?',
  Governance: 'Who can confirm the current board and its officers?',
  Partnership: 'Who handles new community partnerships and introductions?',
  'Program fit': 'Who can discuss your current programs and the communities they serve?',
};
function fit(role: string, purpose: Purpose) {
  if (purpose === 'Partnership' && /partnership|engagement|community relations/i.test(role)) return 8;
  if (purpose === 'Program fit' && /program|services|advocacy/i.test(role)) return 8;
  if (purpose === 'Governance' && /board chair|chairperson|board president|secretary/i.test(role)) return 8;
  if (/^(?:interim )?(?:executive director|chief executive|ceo\b|president\b)/i.test(role)) return 7;
  if (/authorized officer|executive officer|chair|operations director/i.test(role)) return 5;
  if (/director|chief|officer|president/i.test(role)) return 4;
  return /registered agent/i.test(role) ? 0 : 2;
}

// A shared source must actually connect the name, role and channel. Never assign
// an office line, transfer a title between entities, or merge two reporting periods.
export function contactOptions(report: Report, now = Date.now()) {
  const sources = new Map(report.sources.filter(s => ['ok','partial'].includes(s.outcome)).map(s => [s.id, s]));
  const channels = report.channels.filter(c => c.refs.some(r => sources.has(r)));
  const offices = channels.filter(c => !c.name && (c.phone || c.email));
  const recommended = report.recommendation;
  const ranked = report.people.map(person => {
    const related = !!person.related || report.related.some(o => key(o) === key(person.organization));
    const contact: Contact = { ...person, related, canEmail: false, canInvite: false, refs: [...person.refs] };
    const linked = channels.filter(c => same(c, person) && c.refs.some(r => person.refs.includes(r) && sources.has(r)));
    const match = (field: 'email'|'linkedin'|'phone') => {
      const values = new Set(linked.map(c => c[field]).filter(Boolean));
      if (values.size !== 1) return;
      const value = [...values][0]!;
      if (field === 'email' && !workEmail(value) || field === 'linkedin' && !linkedinProfile(value)) return;
      if (channels.some(c => c[field]?.toLowerCase() === value.toLowerCase() && !same(c, person))) return;
      contact[field] = value;
    };
    match('email'); match('linkedin'); match('phone');
    const published = linked.some(c => c.email && c.email === contact.email && c.refs.some(id => {
      const source = sources.get(id);
      const age = now - Date.parse(source?.observedAt ?? '');
      return person.refs.includes(id) && source?.method === 'Official website' && age >= -60000 && age <= 30*86400000;
    }));
    // A related organization's published staff may answer questions without
    // acquiring any authority to register the organization under review.
    contact.canEmail = report.resolved && published;
    contact.canInvite = !related && contact.canEmail;
    const backed = !!(recommended?.name && same(recommended, person) && recommended.refs.every(id => sources.has(id)) &&
      ((recommended.email && recommended.email === contact.email) || (recommended.linkedin && recommended.linkedin === contact.linkedin) ||
      (recommended.phone && recommended.phone === contact.phone)));
    if (backed) {
      contact.why = recommended!.why;
      contact.ask = recommended!.ask;
      contact.refs = [...new Set([...recommended!.refs, ...contact.refs])];
    }
    const reachable = !!(contact.email || contact.linkedin || contact.phone);
    const grade = fit(person.role, report.purpose);
    const eligible = report.resolved && reachable && (related ? backed : grade > 0);
    const priority = (eligible ? 100 : 0) + (related ? 0 : 30) + (reachable ? 12 : 0) + grade +
      (published ? 3 : contact.email ? 1 : 0);
    return {contact, eligible, priority};
  }).sort((a,b) => b.priority - a.priority);
  const people = ranked.map(x => x.contact);
  const primary = ranked.find(x => x.eligible)?.contact;
  if (primary) {
    primary.why ??= 'The published role of ' + primary.role + ' is a starting point for ' + (report.purpose === 'Everything' ? 'questions about the organization.' : report.purpose.toLowerCase() + ' questions.');
    primary.ask ??= questions[report.purpose];
  }
  return {people, offices, primary};
}
