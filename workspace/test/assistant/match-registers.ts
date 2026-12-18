// Invented registers for the match tests and the browser walk. Two organizations share a name, and the state entry and the tax entry of the
// right one give different cities, as real ones often do.
const at = '2026-12-16T12:00:00.000Z';
const OURS = '123456789', OTHER = '987654321';
const returns: Record<string, object> = {
  [OURS]: { ein: OURS, name: 'LANTERN ROUTE ALLIANCE', city: 'PUEBLO', state: 'CO', phone: '7195550142', website: 'WWW.LANTERNROUTE.EXAMPLE.ORG', mission: 'TRAINS BUS DRIVERS TO RECOGNIZE AND REPORT CHILD TRAFFICKING.', principalOfficer: '', formed: '2014', form: '990', period: '2024-12-31',
    people: [{ name: 'ROWAN ELLERY', role: 'DIRECTOR', former: false }, { name: 'IMOGEN HART', role: 'EXECUTIVE DIRECTOR', former: false }], programs: [] },
  [OTHER]: { ein: OTHER, name: 'LANTERN ROUTE ALLIANCE INC', city: 'TAMPA', state: 'FL', phone: '', website: '', mission: 'PRESERVES HISTORIC LIGHTHOUSES ON THE GULF COAST.', principalOfficer: '', formed: '1998', form: '990', period: '2024-12-31', people: [{ name: 'PAT QUILL', role: 'PRESIDENT', former: false }], programs: [] } };
export const asked: Record<string, unknown>[] = [];
export async function registers(args: Record<string, unknown>): Promise<any> {
  asked.push(args);
  const base = { source: args.source, label: String(args.source), url: 'https://registers.example.org/' + args.source, observedAt: at, outcome: 'not_found_in_source', rows: [] as unknown[] };
  const name = String(args.name ?? '').toLowerCase(), ours = /lantern route/.test(name);
  if (args.source === 'nonprofit-search') {
    const rows = ours ? [{ EIN: OTHER, NAME: 'Lantern Route Alliance Inc', CITY: 'Tampa', STATE: 'FL' }, { EIN: OURS, NAME: 'Lantern Route Alliance', CITY: 'Denver', STATE: 'CO' }, { EIN: '111111111', NAME: 'Route 66 Museum', CITY: 'Tulsa', STATE: 'OK' }].filter(r => !args.state || r.STATE === args.state) : [];
    return { ...base, outcome: rows.length ? 'ok' : base.outcome, rows };
  }
  if (args.source === 'irs-form-990') return returns[String(args.ein)] ? { ...base, label: 'IRS Form 990 · 2024', outcome: 'ok', record: returns[String(args.ein)] } : { ...base, record: null };
  if (args.source === 'propublica-nonprofit-explorer') return returns[String(args.ein)] ? { ...base, outcome: 'ok', record: { organization: { name: (returns[String(args.ein)] as any).name, city: (returns[String(args.ein)] as any).city, state: (returns[String(args.ein)] as any).state } } } : { ...base, record: null };
  if (args.state === 'GA') return { ...base, outcome: 'access_required', register: { name: 'Georgia', access: 'by hand', why: 'The state’s site refuses automated requests.', searchPage: 'https://ecorp.example.org/search' } };
  if (args.state === 'CO' && (ours || args.number === '20141234567')) return { ...base, outcome: 'ok', rows: [{ authority: 'RA000599', number: '20141234567', name: 'Lantern Route Alliance', type: 'nonprofit corporation', status: 'Good Standing', city: 'Pueblo', state: 'CO', formed: '2014-03-02', agent: 'Imogen Hart', people: [], url: 'https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=20141234567' }] };
  return base;
}
/** The same registers with a foundation of a similar name and its own tax ID, and the right organization registered in a second state. */
export async function crowded(args: Record<string, unknown>): Promise<any> {
  const r = await registers(args);
  if (args.source === 'nonprofit-search' && (!args.state || args.state === 'DE') && /lantern route/i.test(String(args.name))) return { ...r, outcome: 'ok', rows: [{ EIN: '332222222', NAME: 'Lantern Route Alliance Owner Operators Foundation', CITY: 'Dover', STATE: 'DE' }, ...r.rows] };
  if (args.source === 'state-business-register' && args.state === 'TX') return { ...r, outcome: 'ok', rows: [{ authority: 'RA000637', number: '0801234567', name: 'Lantern Route Alliance', type: 'foreign nonprofit corporation', status: 'Active', city: 'Pueblo', state: 'CO', formed: '2016-01-05', agent: 'Imogen Hart', people: [], url: 'https://data.texas.gov/resource/9cir-efmm.json' }] };
  return r;
}
export const FOUNDATION = '33-2222222';
/** The same registers where one name and city carry three tax IDs of one IRS group: the main organization, a member, and the number of the joint return. */
export const GROUP = { main: '12-3456789', member: '44-4444444', joint: '55-1111111' };
export async function grouped(args: Record<string, unknown>): Promise<any> {
  const r = await registers(args), ein = String(args.ein ?? ''), places: Record<string, [number, string | null]> = { '123456789': [6, null], '444444444': [9, 'Harbor Light School'], '551111111': [9, 'Group Return'] };
  if (args.source === 'nonprofit-search' && /lantern route|harbor light/i.test(String(args.name)) && (!args.state || args.state === 'CO')) return { ...r, outcome: 'ok', rows: ['551111111', '444444444', ...(r.rows.length ? [] : ['123456789'])].map(EIN => ({ EIN, NAME: 'Lantern Route Alliance', CITY: 'Denver', STATE: 'CO' })).concat(r.rows) };
  if (args.source === 'propublica-nonprofit-explorer' && places[ein]) return { ...r, outcome: 'ok', record: { organization: { name: 'Lantern Route Alliance', city: 'Denver', state: 'CO', exemption_number: 7080, affiliation_code: places[ein][0], sort_name: places[ein][1] } } };
  return r;
}
/** Pretend websites: the address on the federal return forwards to the one in use, another is for sale, and one refuses programs. */
export const opens: string[] = [];
export async function visit(url: string): Promise<{ outcome: string; body: string; url?: string }> {
  opens.push(url);
  const host = new URL(url).hostname.replace(/^www\./, ''), page = (at: string, body: string) => ({ outcome: 'ok', url: at, body });
  if (host === 'lanternroute.example.org' || host === 'lantern.example.org') return page('https://lantern.example.org/', '<title>Lantern Route Alliance</title><p>We train bus drivers.</p>');
  if (host === 'other.example.org') return page(url, '<title>Welcome</title><p>A working page.</p>');
  if (host === 'sale.example.org') return page(url, '<title>sale.example.org</title><p>This domain is for sale.</p>');
  if (host === 'line.example.org') return page(url, '<meta http-equiv="refresh" content="0; url=https://lantern.example.org/">');
  if (host === 'social.example.org') return page('https://www.facebook.com/lantern', '<title>Lantern Route Alliance</title>');
  if (host === 'guarded.example.org') return { outcome: 'access_required', body: '', url };
  return { outcome: 'source_unavailable', body: '', url };
}
