// Private funnel suggestions only. A filing signature is historical evidence,
// never permission to represent an organization, email it or assign a role.
export type ProfilePerson = {
  name: string; role: string; email?: string; phone?: string; linkedin?: string;
  source: string; url: string; observedAt: string;
};
type Lead = {
  name?: string; state?: string | null; ein?: string | null; website?: string | null;
  registration?: {authority:string; number:string} | null;
  research?: {resolved:boolean; identifiers?:{corporate?:string; ein?:string; document?:string}}[];
};
const observedAt = '2026-12-12';
const normalized = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ein = (s?: string | null) => typeof s === 'string' && /^\d\d-?\d{7}$/.test(s) ? s.replace(/^(\d\d)-?/, '$1-') : '';
function host(value:string) {
  try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function profilePeople(row: Lead): ProfilePerson[] {
  const key = ein(row.ein), filing = officers[key];
  if (!filing || row.state !== 'CO' || row.registration?.authority !== 'RA000599' ||
      row.registration.number !== filing[0] || typeof row.name !== 'string' ||
      normalized(row.name) !== normalized(filing[1])) return [];
  const latest = row.research?.[0], ids = latest?.identifiers;
  if (latest?.resolved === false || (ids?.corporate && ids.corporate !== filing[0]) ||
      (ids?.ein && ein(ids.ein) !== key) || (ids?.document && ids.document !== filing[2])) return [];
  const listing = staff[key];
  if (listing && (!row.website || host(row.website) === host(listing.url))) {
    // Staff entries are independent of the filing, even for a similar name.
    return listing.people.map(person => ({ ...person, source: 'Official staff page', url:listing.url, observedAt }));
  }
  const [, , document, name, signed] = filing;
  return [{ name, role:'Authorized officer (as filed)', observedAt,
    source:'Colorado charity disclosure · signed ' + signed,
    url:'https://data.colorado.gov/resource/37wu-kn3g.json?documentid=' + document +
      '&$select=documentid,name,fein,authorizedofficername,authorizedofficersigneddate' }];
}

// Colorado Secretary of State, 37wu-kn3g, read 2026-12-12 by the exact document IDs
// from the reviewed CO records. Checked filing EIN, legal name and state.
// [business ID, legal name, charity filing document, authorized officer, signature date]
const officers: Record<string, [string, string, string, string, string]> = {
  "85-1451255": ["20201518921", "Justice Defense Fund", "20263035476", "Morgan Perry", "2026-11-20"],
  "99-4026346": ["20241747809", "Youth Rising-Up Initiative", "20263012579", "Mitchell Peritz", "2026-05-12"],
  "47-4070550": ["20151332256", "Life for the Innocent", "20263014315", "Chris Semmens", "2026-05-13"],
  "32-0478531": ["20141587411", "BV HOPE", "20263012401", "Elizabeth A Ritchie", "2026-05-04"],
  "33-1273830": ["20248220369", "PROJECT CHILD RESCUE", "20263025751", "Michael Hall", "2026-08-17"],
  "84-3011272": ["20191730467", "From Silenced To Saved", "20263013160", "Jenelle Goodrich", "2026-05-07"],
  "84-0444740": ["19971015630", "JOY INTERNATIONAL, INCORPORATED", "20263027362", "Alyssa McKinley", "2026-08-19"],
  "46-3904608": ["20131589408", "New Horizons House", "20243011005", "Jonathan Ripley Spencer", "2024-04-30"],
  "45-3449348": ["20111542558", "Sarah's Home Corp.", "20263028785", "Jeffrey M Winters", "2026-09-16"],
  "45-5577586": ["20121343910", "Seven Sisters International", "20263025808", "Donald Hughes", "2026-08-17"],
  "45-2859472": ["20111432425", "CALLIES BACKYARD FOUNDATION INC", "20263025920", "Michaela Idhammar", "2026-09-02"],
  "84-2978145": ["20191724962", "Valkyrie Gives", "20263034946", "Christina Brinkerhoff", "2026-11-14"],
  "84-4017336": ["20198015910", "Battlement to the Bells Task Force Foundation", "20263017249", "Dina Prieto", "2026-04-30"],
  "86-3193160": ["20208079087", "Women Optimizing Women", "20263012809", "Candice Redman", "2026-05-05"],
  "42-2902958": ["20261674367", "The Red Flags Rescue Project, Inc.", "20263016787", "Dana Rutledge", "2026-06-05"],
  "27-3371710": ["20121048399", "Bannered Host Ministries", "20263019554", "Debra Mayes-Spivey", "2026-07-13"],
  "42-3265671": ["20261738064", "Live EmpowerED", "20263020177", "Erica Singh", "2026-07-21"],
  "84-1305384": ["19941140504", "CHILD AND FAMILY ADVOCACY PROGRAM", "20263032833", "Ivan Maurice Jackson", "2026-11-02"],
  "74-2328814": ["19871555839", "Response: Help for Survivors of Domestic Violence and Sexual Assault", "20263011602", "Shannon Meyer", "2026-04-30"],
  "26-3124442": ["20081412981", "iEmpathize Inc.", "20263028384", "Mariana Loboguerrero", "2026-09-10"],
  "57-1185029": ["20031242136", "Illuminate Colorado Inc.", "20263035674", "Jillian Fabricius", "2026-11-25"],
  "27-0662292": ["20091372305", "Laboratory to Combat Human Trafficking", "20263021772", "Amanda A Finger", "2026-07-31"],
  "27-1476937": ["20111171610", "Human Trafficking Task Force of Southern Colorado", "20263025223", "Barb Arbuthnot", "2026-08-15"],
  "46-1384815": ["20121628999", "THE EXODUS ROAD, INC.", "20263025854", "Laura Parker", "2026-08-17"],
  "52-2187487": ["19991220767", "Freedom 58 Project Incorporated", "20263026716", "Libby Swenson", "2026-09-09"],
  "99-3038146": ["20241437212", "Hope Homes International", "20263035276", "Amy Guthrie", "2026-11-16"],
  "84-2512469": ["20191627685", "Kindred Kids Child Advocacy Center, Inc.", "20263024687", "Lori K Jenkins", "2026-08-13"],
  "45-5464778": ["20121316764", "River Bridge Regional Center, Inc.", "20263016746", "Blythe Tardie", "2026-06-23"],
  "31-1581377": ["19971171394", "ChildSafe Colorado, Inc.", "20263033420", "Kathleen Baumgardner", "2026-11-09"],
  "84-1128554": ["19911014802", "WESTERN SLOPE CENTER FOR CHILDREN", "20263033834", "Tami Hunt", "2026-11-10"],
  "83-2789396": ["20181964855", "Porchlight, A Family Justice Center", "20263024438", "Candace Cooledge", "2026-08-12"],
  "47-3572074": ["20151177057", "ALIGHT (Alliance to Lead Impact in Global Human Trafficking)", "20263010874", "Marianna Kosharovsky", "2026-04-28"],
  "37-2097793": ["20231590196", "Lotus Foundation", "20263022068", "Heather Starr", "2026-08-06"],
  "27-4129360": ["20101640639", "RESTORE INNOCENCE", "20263034784", "Sues Hess", "2026-11-13"],
  "39-3244861": ["20251776760", "Sweetgrass Advocacy", "20263003590", "Monycka Snowbird", "2026-02-03"],
  "39-3920370": ["20251908187", "Golden Thread Collaborative", "20263032857", "Elizabeth Downey", "2026-11-20"],
  "84-0571145": ["19871188887", "ATTENTION, INC.", "20263023553", "Moni Lucero", "2026-08-07"],
  "45-2663126": ["20111573578", "CASA OF THE NINTH", "20263003369", "Traci Gurley-Tomashosky", "2026-02-02"],
  "84-1530736": ["20001022715", "CASA OF JEFFERSON AND GILPIN COUNTIES", "20263004965", "Leah Varnell", "2026-02-16"],
  "84-0984449": ["19871613112", "VOICES FOR CHILDREN, INC.", "20263004182", "Margaret Bachrach", "2026-02-06"],
  "43-2634539": ["20268319235", "Just Show-Up Foundation", "20263036140", "Michael Peterson", "2026-11-18"],
};

// Public staff listings read on 2026-12-12 with the official page adapters.
// Only named work channels published together with these roles are retained.
const staff: Record<string, {url:string; people: Pick<ProfilePerson, 'name'|'role'|'email'|'linkedin'>[]}> = {
  "57-1185029": {url:"https://illuminatecolorado.org/meet-our-team/", people:[
    {"name": "Anne Auld", "role": "Co-Executive Director", "email": "aauld@illuminatecolorado.org"},
    {"name": "Jillian Adams Fabricius", "role": "Co-Executive Director", "email": "jfabricius@illuminatecolorado.org"},
    {"name": "Colleen Gibley-Reed", "role": "Director of Education", "email": "cgibleyreed@illuminatecolorado.org"},
  ]},
  "84-0984449": {url:"https://vfcboulder.org/our-team", people:[
    {"name": "Margaret Bachrach", "role": "Chief Executive Officer", "email": "margaret@bouldervfc.org"},
    {"name": "Jenny Cassin", "role": "Program Officer", "email": "jenny@bouldervfc.org"},
    {"name": "Jessica Schultz", "role": "Development and Operations Officer", "email": "jessica@bouldervfc.org"},
  ]},
  "84-1530736": {url:"https://www.casajeffcogilpin.com/our-staff/", people:[
    {"name": "Melissa Hellmuth", "role": "Executive Director", "email": "melissahellmuth@casajeffcogilpin.com", "linkedin": "https://www.linkedin.com/in/melissahellmuth/"},
    {"name": "Toni-Anne Nunez", "role": "Director of Development", "email": "toniannenunez@casajeffcogilpin.com", "linkedin": "https://www.linkedin.com/in/toni-anne-nunez-676821275/"},
    {"name": "Leah Varnell", "role": "Interim Program Director", "email": "leahvarnell@casajeffcogilpin.com", "linkedin": "https://www.linkedin.com/in/leah-varnell-93839511/"},
  ]},
};

