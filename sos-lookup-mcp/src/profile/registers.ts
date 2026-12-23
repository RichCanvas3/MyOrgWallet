// EVERY STATE'S BUSINESS REGISTER, by its GLEIF registration authority code. A state registration is written
// "<code>:<number>", such as RA000599:19871234567. The SOS Lookup MCP keeps how each one is read.
const list: [string, string, number][] = [
  ['AL', 'Alabama', 595], ['AK', 'Alaska', 594], ['AZ', 'Arizona', 597], ['AR', 'Arkansas', 596], ['CA', 'California', 598],
  ['CO', 'Colorado', 599], ['CT', 'Connecticut', 600], ['DE', 'Delaware', 602], ['FL', 'Florida', 603], ['GA', 'Georgia', 604],
  ['HI', 'Hawaii', 605], ['ID', 'Idaho', 607], ['IL', 'Illinois', 608], ['IN', 'Indiana', 609], ['IA', 'Iowa', 606],
  ['KS', 'Kansas', 610], ['KY', 'Kentucky', 611], ['LA', 'Louisiana', 612], ['ME', 'Maine', 615], ['MD', 'Maryland', 614],
  ['MA', 'Massachusetts', 613], ['MI', 'Michigan', 616], ['MN', 'Minnesota', 617], ['MS', 'Mississippi', 619], ['MO', 'Missouri', 618],
  ['MT', 'Montana', 620], ['NE', 'Nebraska', 623], ['NV', 'Nevada', 627], ['NH', 'New Hampshire', 624], ['NJ', 'New Jersey', 625],
  ['NM', 'New Mexico', 626], ['NY', 'New York', 628], ['NC', 'North Carolina', 621], ['ND', 'North Dakota', 622], ['OH', 'Ohio', 629],
  ['OK', 'Oklahoma', 630], ['OR', 'Oregon', 631], ['PA', 'Pennsylvania', 632], ['RI', 'Rhode Island', 633], ['SC', 'South Carolina', 634],
  ['SD', 'South Dakota', 635], ['TN', 'Tennessee', 636], ['TX', 'Texas', 637], ['UT', 'Utah', 638], ['VT', 'Vermont', 640],
  ['VA', 'Virginia', 639], ['WA', 'Washington', 641], ['WV', 'West Virginia', 643], ['WI', 'Wisconsin', 642], ['WY', 'Wyoming', 644],
];
export const REGISTERS: Record<string, { state: string; name: string }> =
  Object.fromEntries(list.map(([state, name, code]) => ['RA000' + code, { state, name }]));
/** Registers number as they like: 20131107524, F1066861, 000-454-525, 602 896 851, 34824516K. */
export const REGISTER_NUMBER = /^(?=.*\d)[A-Za-z0-9](?:[A-Za-z0-9 .-]{0,28}[A-Za-z0-9])?$/;
/** "RA000632:1019676" in its two parts, or null. */
export function registration(ref: unknown): { authority: string; number: string } | null {
  const at = typeof ref === 'string' ? ref.indexOf(':') : -1, authority = at < 0 ? '' : (ref as string).slice(0, at), number = (ref as string)?.slice?.(at + 1);
  return /^RA\d{6}$/.test(authority) && REGISTER_NUMBER.test(number) ? { authority, number } : null;
}
/** "RA000632:1019676" → "Pennsylvania 1019676". */
export const registerName = (value: string) => value.replace(/^(RA\d{6}):/, (whole, code: string) => (REGISTERS[code]?.name ?? whole.slice(0, -1)) + ' ');
