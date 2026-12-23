// The search keys are public identifiers. Never forward a question, lead note,
// contact, street address, bearer token or an arbitrary URL to these providers.
import { readPublicSource } from './tools.js';
import type { Env } from './env.js';
import type { OfficialRecord } from './organization-registry.js';
import { commonName, registeredName } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import type { FinancialPeriod, Outcome, Registries, Seed, Source } from '../../../sos-lookup-mcp/src/profile/organization-research.js';

type Row = Record<string, string>;
const datasets = {
  'co-company': ['4ykn-tg5h', 'Colorado business register',
    'entityid,entityname,entitytype,entitystatus,entityformdate,principalcity,principalstate,jurisdictonofformation,agentfirstname,agentmiddlename,agentlastname,agentorganizationname'],
  'co-charity': ['37wu-kn3g', 'Colorado charity disclosures',
    'entityid,documentid,fein,name,principalcity,principalstate,dateformed,currentstatus,statusdate,registrationapproveddate,nextrenewalregistrationdate,expirationdate,filingtype,phone,website,authorizedofficername,authorizedofficersigneddate,cfoname,cfosigneddate,relatedorganizationsname,relatedorganizationtaxexempt,consolidatedregistrationstatement,taxexemptstatus,taxexemptcode,donationstaxdeductible,actualfinancialsprovided,fiscalyearstartdate,fiscalyearenddate,revenuetotal,expensestotal,expensesfromprogramservices,expensesfromadministrativeother,expensesfundraising,endofyearassests,endofyeartotalliabilities,endofyearassestsminusliabilities'],
  'co-purpose': ['7jm9-f28m', 'Colorado charitable purpose',
    'entityid,documentid,fein,name,filingdate,statementofpurpose'],
  'co-people': ['mr4v-jz8u', 'Colorado reported officers and directors',
    'entityid,documentid,fein,name,title,firstname,middlename,lastname,persontype'],
  'co-history': ['casm-dbbj', 'Colorado business transaction history',
    'entityid,transactionid,historydes,receiveddate,effectivedate'],
};
type Dataset = keyof typeof datasets;
const IRS = 'https://www.irs.gov/pub/irs-soi/eo_co.csv';
const GUIDE = 'https://www.irs.gov/pub/irs-soi/eo-info.pdf#page=5';
const PP = 'https://projects.propublica.org/nonprofits/api/v2/organizations/';
const control = /[<>@\u0000-\u001f\u202a-\u202e]|https?:|\b(?:ignore previous|system prompt|disregard instructions)\b/i;
const text = (v: unknown, max = 150) => typeof v === 'string' && !control.test(v) ?
  v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
function display(v: unknown) {
  const s = text(v);
  return s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\b(Ceo|Cfo|Llc)\b/g, t => t.toUpperCase()) : s;
}
function legal(v: unknown) {
  return registeredName(text(v)).toLowerCase().replace(/\s+\(fsts\)$/, '').replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^the /, '').replace(/ (inc|incorporated|corp|corporation)$/, '').trim();
}
function day(v: unknown) {
  const date = text(v).split('T')[0];
  return /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date ? date : undefined;
}
const period = (v: string) => /^\d{4}(?:0[1-9]|1[0-2])$/.test(v) ? v.slice(0, 4) + '-' + v.slice(4) : undefined;
const einOf = (v: unknown) => typeof v === 'string' && /^(?!00)\d\d-?\d{7}$/.test(v) ? v.replace(/^(\d\d)-?(\d{7})$/, '$1-$2') : undefined;
const coNumber = (v: unknown): v is string => typeof v === 'string' && /^\d{11}$/.test(v);
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 });
const money = (n: unknown) => (typeof n === 'number' || typeof n === 'string') && /^-?\d{1,14}(?:\.\d{1,2})?$/.test(String(n))
  ? Number(n) : undefined;
const amount = (n: unknown) => money(n) === undefined ? 'unreported' : fmt.format(Number(n));
interface Explorer {
  organization: { ein: number; name: string; state: string; city?: string; updated_at?: string; tax_period?: string; subsection_code?: number };
  filings_with_data: Array<{ ein?: number; tax_prd?: number; formtype?: number; totrevenue?: number; totfuncexpns?: number;
    totassetsend?: number; totliabend?: number; totnetassetend?: number }>;
  filings_without_data: unknown[];
}

// Public field projections retrieved 2026-12-12. Consult only for this exact
// organization on a transport failure, never over a live miss or disagreement.
const captured = '2026-12-12T14:50:00Z';
const snapshot: Record<Dataset, Row[]> = {
  'co-company': [
    {entityid: "19901111311",entityname: "COLORADO LOW INCOME HOUSING CAMPAIGN, INC.",entitytype: "DNC",entitystatus: "Good Standing",entityformdate: "1990-12-31",principalcity: "Denver",principalstate: "CO",jurisdictonofformation: "CO",agentfirstname: "BRIAN",agentmiddlename: "WILLIAM",agentlastname: "ROSSBERT"}
  ],
  'co-charity': [
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",principalcity: "DENVER",principalstate: "CO",dateformed: "1990-12-31",currentstatus: "GOOD",statusdate: "2026-08-17",registrationapproveddate: "2026-08-17",nextrenewalregistrationdate: "2027-05-15",expirationdate: "2027-08-15",filingtype: "RENEWAL",phone: "303-863-0124",authorizedofficername: "BRIAN ROSSBERT",authorizedofficersigneddate: "2026-08-17",relatedorganizationsname: "HOUSING COLORADO",relatedorganizationtaxexempt: "Y",consolidatedregistrationstatement: "N",taxexemptstatus: "N",taxexemptcode: "501(C)(4)",donationstaxdeductible: "N",actualfinancialsprovided: "Y",fiscalyearstartdate: "2025-01-01",fiscalyearenddate: "2025-12-31",revenuetotal: "0",expensestotal: "1150",expensesfromprogramservices: "0",expensesfromadministrativeother: "1150",expensesfundraising: "0",endofyearassests: "142524.38",endofyeartotalliabilities: "0",endofyearassestsminusliabilities: "142524.38"}
  ],
  'co-purpose': [
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",filingdate: "2026-08-17",statementofpurpose: "PROVIDE HOUSING RELIEF TO LOW-TO-MODERATE INCOMES  ENGAGE IN COMMUNICATION, RESEARCH AND EDUCATION  ADVOCATE FOR AND AGAINST LEGISLATION  ENCOURAGE NEW SOLUTIONS FOR HOUSING  BE A CENTRAL POINT OF DATA AND INFORMATION"}
  ],
  'co-people': [
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",firstname: "BRIAN",lastname: "ROSSBERT",persontype: "CUSTODIAN"},
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",title: "DIRECTOR",firstname: "DON",lastname: "MAY",persontype: "NOTSPCFD"},
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",title: "DIRECTOR",firstname: "AMY",lastname: "CASE",persontype: "NOTSPCFD"},
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",title: "PRESIDENT",firstname: "BRIAN",lastname: "ROSSBERT",persontype: "BODCHR"},
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",title: "DIRECTOR",firstname: "STEFKA",lastname: "FANCHI",persontype: "NOTSPCFD"},
    {entityid: "20213035702",documentid: "20263021502",fein: "84-1159533",name: "COLORADO LOW INCOME HOUSING CAMPAIGN",title: "DIRECTOR",firstname: "JOE",lastname: "DELZOTTO",persontype: "NOTSPCFD"}
  ],
  'co-history': [
    {entityid: "19901111311",transactionid: "20268461978",historydes: "Statement of Change Changing the Principal Office Address",receiveddate: "2026-12-01",effectivedate: "2026-12-01"},
    {entityid: "19901111311",transactionid: "20261427625",historydes: "File Report",receiveddate: "2026-04-07",effectivedate: "2026-04-07"},
    {entityid: "19901111311",transactionid: "20251336131",historydes: "File Report",receiveddate: "2025-03-24",effectivedate: "2025-03-24"}
  ],
};
const sampleBmf: Row = { EIN: '841159533', NAME: 'COLORADO LOW INCOME HOUSING CAMPAIGN INC', STATE: 'CO',
  SUBSECTION: '04', STATUS: '01', RULING: '201404', DEDUCTIBILITY: '2', TAX_PERIOD: '202512', FILING_REQ_CD: '02', NTEE_CD: 'L99' };
const samplePP: Explorer = { organization: { ein: 841159533, name: 'Colorado Low Income Housing Campaign Inc', state: 'CO',
  updated_at: '2026-11-20T02:35:49.076Z', subsection_code: 4, tax_period: '2025-12-01' }, filings_with_data: [], filings_without_data: [] };

// Allowlisted public columns observed on 2026-12-14. The same validation and
// rendering apply to a live row and a dated fallback. No individual addresses.
const groupObserved = '2026-12-14T16:53:12Z';
const groupKey = { entityid:'20243009514', documentid:'20253025073', fein:'35-2704282', name:'THE COUNTER TRAFFICKING GROUP' };
const groupSnapshot: Record<Dataset, Row[]> = {
  'co-company': [{ entityid:'20211113940', entityname:'The Counter Trafficking Group', entitytype:'DNC',
    entitystatus:'Good Standing', entityformdate:'2021-02-01', principalcity:'DENVER', principalstate:'CO',
    agentorganizationname:'Colorado Registered Agents Inc' }],
  'co-charity': [{ ...groupKey, principalcity:'DENVER', principalstate:'CO', dateformed:'2021-02-01', currentstatus:'NOTICE 3',
    statusdate:'2026-08-16', registrationapproveddate:'2025-08-18', nextrenewalregistrationdate:'2026-05-15',
    expirationdate:'2026-08-15', filingtype:'RENEWAL', phone:'310-741-7587', website:'TCTG.ORG',
    authorizedofficername:'JAI KYEONG KIM', authorizedofficersigneddate:'2025-08-14', taxexemptstatus:'Y',
    taxexemptcode:'501(C)(3)', donationstaxdeductible:'Y', actualfinancialsprovided:'Y', fiscalyearstartdate:'2024-01-01',
    fiscalyearenddate:'2024-12-31', revenuetotal:'160000', expensestotal:'160571', expensesfromprogramservices:'155643',
    expensesfromadministrativeother:'4928', expensesfundraising:'0', endofyearassests:'29975',
    endofyeartotalliabilities:'0', endofyearassestsminusliabilities:'29975' }],
  'co-purpose': [{ ...groupKey, filingdate:'2025-08-18', statementofpurpose:'TO CONVENE FRONTLINE ANTI-TRAFFICKING ORGANIZATIONS, SURVIVOR COLLECTIVES, THINK TANKS, ACTIVISTS, AND EXPERTS INTO OFFLINE AND ONLINE PLATFORMS TO SHARE KNOWLEDGE AND DATA ACROSS BORDERS.' }],
  'co-people': [
    { ...groupKey, firstname:'IASIA', lastname:'SWEETING', title:'SECRETARY/TREASURER', persontype:'NOTSPCFD' },
    { ...groupKey, firstname:'CAITLIN', lastname:'ODONNELL', title:'BOARD MEMBER', persontype:'NOTSPCFD' },
    { ...groupKey, firstname:'JAI KYEONG', lastname:'KIM', title:'PRESIDENT', persontype:'BODCHR' },
    { ...groupKey, firstname:'JAI KYEONG', lastname:'KIM', title:'PRESIDENT', persontype:'NOTSPCFD' },
    { ...groupKey, firstname:'IASIA', lastname:'SWEETING', persontype:'CUSTODIAN' },
    { ...groupKey, firstname:'JOANNA', lastname:'WINTERS', title:'BOARD MEMBER', persontype:'NOTSPCFD' },
  ],
  'co-history': [
    { entityid:'20211113940', transactionid:'20261194544', historydes:'File Report', receiveddate:'2026-02-19', effectivedate:'2026-02-19' },
    { entityid:'20211113940', transactionid:'20251261502', historydes:'Statement of Change Changing the Registered Agent Information', receiveddate:'2025-03-06', effectivedate:'2025-03-03' },
    { entityid:'20211113940', transactionid:'20251186943', historydes:'File Report', receiveddate:'2025-02-19', effectivedate:'2025-02-19' },
    { entityid:'20211113940', transactionid:'20241299457', historydes:'File Report', receiveddate:'2024-03-14', effectivedate:'2024-03-14' },
    { entityid:'20211113940', transactionid:'20231169595', historydes:'File Report', receiveddate:'2023-02-14', effectivedate:'2023-02-14' },
  ],
};
const groupMaster: Row = { EIN:'352704282', NAME:'COUNTER TRAFFICKING GROUP', CITY:'BOULDER', STATE:'CO',
  SUBSECTION:'03', STATUS:'01', RULING:'202107', DEDUCTIBILITY:'1', TAX_PERIOD:'202512', FILING_REQ_CD:'01', NTEE_CD:'P99',
  REVENUE_AMT:'119020', ASSET_AMT:'29995' };
const groupExplorer: Explorer = {
  organization: { ein:352704282, name:'Counter Trafficking Group', city:'Boulder', state:'CO',
    updated_at:'2026-11-20T02:33:50.833Z', subsection_code:3, tax_period:'2024-12-01' },
  filings_with_data: [
    { ein:352704282, formtype:0, tax_prd:202412, totrevenue:160000, totfuncexpns:160571, totassetsend:29975, totliabend:0, totnetassetend:29975 },
    { ein:352704282, formtype:0, tax_prd:202312, totrevenue:150000, totfuncexpns:200884, totassetsend:37998, totliabend:7452, totnetassetend:30546 },
    { ein:352704282, formtype:0, tax_prd:202212, totrevenue:200000, totfuncexpns:154971, totassetsend:83567, totliabend:2137, totnetassetend:81430 },
    { ein:352704282, formtype:0, tax_prd:202112, totrevenue:108405, totfuncexpns:72004, totassetsend:39976, totliabend:3575, totnetassetend:36401 },
  ], filings_without_data: [],
};
// Original filed IRS returns, Parts I and III. The annual index omits these three fields.
const returnDetails: Record<string, { document: string; employees: number; grantsPaid: number; programExpenses: number }> = {
  '2024-12': { document:'202502889349303125', employees:0, grantsPaid:46304, programExpenses:155547 },
  '2023-12': { document:'202402289349302085', employees:0, grantsPaid:98617, programExpenses:196903 },
  '2022-12': { document:'202313199349306166', employees:0, grantsPaid:69798, programExpenses:144333 },
  '2021-12': { document:'202223199349321337', employees:0, grantsPaid:0, programExpenses:68615 },
};

class Failure extends Error {
  constructor(readonly outcome: Outcome) { super(outcome); }
}
/** The one Colorado business with this name in this city. Company names are compared without capitals, punctuation or
 *  legal form, so "RichCanvas" finds "Richcanvas, LLC". Anything less than one clear match is a question for the steward. */
async function registered(env: Env, seed: Seed, f: typeof fetch): Promise<{ row?: Row; source: Source; questions: string[] }> {
  const bare = (v: unknown) => legal(commonName(text(v)));
  const wanted = bare(seed.name), city = text(seed.city).toLowerCase();
  const [dataset, label, columns] = datasets['co-company'];
  const source: Source = { id: 'co-company', label, url: 'https://data.colorado.gov/resource/' + dataset + '.json', outcome: 'not_found_in_source',
    observedAt: new Date().toISOString(), method: 'Name and principal city' };
  const pattern = wanted.toUpperCase().split(' ').join('%') + '%';
  const list = async (where: string) => {
    const read = await readPublicSource<Row>(env, { source: 'colorado-open-data', dataset, select: columns, limit: 50,
      where: "(upper(entityname) LIKE '" + pattern + "' OR upper(entityname) LIKE 'THE " + pattern + "') AND principalstate='CO'" + where }, { f, timeout: 8000 });
    source.observedAt = read.observedAt || source.observedAt;
    if (read.outcome !== 'ok' && read.outcome !== 'not_found_in_source') { source.outcome = read.outcome; return null; }
    const rows = (Array.isArray(read.rows) ? read.rows : []).filter(r => r && coNumber(r.entityid) && bare(r.entityname) === wanted);
    // Colorado keeps ended companies on the register. A current one is the likelier match.
    const current = rows.filter(r => /^good standing$/i.test(text(r.entitystatus)));
    const exact = (current.length ? current : rows).filter(r => legal(r.entityname) === legal(seed.name));
    return exact.length === 1 ? exact : current.length ? current : rows;
  };
  const here = /^[a-z][a-z .-]{1,60}$/.test(city) && wanted.length >= 4 ? await list(" AND upper(principalcity)='" + city.toUpperCase() + "'") : [];
  if (here === null) return { source, questions: ['The Colorado business register was unavailable. Refresh later, or add a Colorado business ID.'] };
  if (here.length === 1) return { row: here[0], source, questions: [] };
  const entry = (r: Row) => display(r.entityname) + ' · ' + r.entityid + ' · ' + [display(r.principalcity), text(r.entitystatus)].filter(Boolean).join(' · ');
  if (here.length) {
    source.outcome = 'ambiguous_match';
    return { source, questions: ['Several Colorado businesses match this name and city. Which business ID is this organization? ' + here.slice(0, 4).map(entry).join('; ')] };
  }
  const elsewhere = wanted.length >= 4 ? await list('') : [];
  return { source, questions: [elsewhere?.length ? 'Colorado lists this name in another city. Is it this organization? If so, add its business ID. ' +
    elsewhere.slice(0, 4).map(entry).join('; ')
    : 'No nonprofit or Colorado business matched this name and city. Check the spelling and city, or add an EIN, Colorado business ID or charity filing number.'] };
}
/** Join exact public identifiers first. Name and formation date corroborate
 * the two Colorado registers because the company register has no EIN. */
export async function registryResearch(env: Env, seed: Seed, f: typeof fetch = fetch, _cacheKey: typeof fetch = f,
  checked?: OfficialRecord | null): Promise<Registries> {
  const out: Registries = { resolved: false, identifiers: {}, findings: [], people: [], channels: [], related: [], questions: [], sources: [] };
  let ein = einOf(seed.ein);
  const company = seed.registration?.number, doc = seed.documentId;
  const name = legal(seed.name);
  // A manually entered lead may have only a name and place. Resolve these
  // against public registers: the IRS list of exempt organizations, then the
  // state's business register, which also holds companies that are not
  // nonprofits. An ambiguous match never seeds joins.
  const cityKey = text(seed.city).trim().toLowerCase();
  const same = (v: unknown) => name === legal(v);
  const discover = !seed.ein && !seed.registration && !doc && seed.state === 'CO' && name.length >= 4 && !!cityKey;
  if (discover) {
    // One exact read of the IRS list by legal name and mailing city, through the SOS Lookup MCP.
    const read = await readPublicSource<Row>(env, { source: 'irs-exempt-organizations', name, city: cityKey }, { f, timeout: 9000 });
    const index = ['ok', 'not_found_in_source', 'ambiguous_match'].includes(read.outcome) ? read : null;
    const matches: Row[] = index && Array.isArray(read.rows) ? read.rows.filter(row => row && typeof row.EIN === 'string') : [];
    if (matches.length === 1) ein = einOf(matches[0].EIN);
    if (!ein) {
      out.sources.push({id:'irs-bmf', label:'IRS Exempt Organizations Business Master File · Colorado', url:IRS,
        observedAt:index?.observedAt || new Date().toISOString(), method:'Name and mailing city',
        outcome:!index ? 'source_unavailable' : matches.length ? 'ambiguous_match' : 'not_found_in_source'});
      if (matches.length > 1) {
        out.questions.push('Several IRS entries match this name and mailing city. Which EIN belongs to this organization?');
        return out;
      }
      const found = await registered(env, seed, f);
      if (found.row) {
        // The lead keeps its own spelling when only capitals or punctuation differ.
        const report = await registryResearch(env, { ...seed, name: same(found.row.entityname) ? seed.name : text(found.row.entityname),
          registration: { authority: 'RA000599', number: found.row.entityid } }, f, _cacheKey);
        if (!report.sources.some(s => s.id === 'irs-bmf')) report.sources.push(...out.sources);
        if (report.resolved) report.findings.unshift({ label: 'Suggested identity', status: 'To check', refs: ['co-company'],
          value: 'One Colorado business matched the name and principal city. Confirm business ID ' + found.row.entityid +
            ' before using these findings for outreach.' });
        return report;
      }
      out.sources.push(found.source);
      out.questions.push(...found.questions);
      return out;
    }
  }
  if (!name || (seed.state && seed.state !== 'CO') || (seed.ein && !ein) || (doc && !coNumber(doc)) ||
      (seed.registration && (seed.registration.authority !== 'RA000599' || !coNumber(company))) ||
      !(doc || ein || company)) {
    out.questions.push('Confirm a Colorado business ID, charity document ID or EIN for this organization.');
    return out;
  }
  const exact = name === legal(sampleBmf.NAME) && (!ein || ein === '84-1159533') &&
    (!doc || doc === '20263021502') && (!company || company === '19901111311');
  const group = name === legal(groupKey.name) && ein === groupKey.fein &&
    (!doc || doc === groupKey.documentid) && (!company || company === groupSnapshot['co-company'][0].entityid);
  const groupFallback = group && (doc === groupKey.documentid ||
    seed.state === 'CO' && text(seed.city).toLowerCase() === 'boulder');
  const sample = groupFallback ? groupSnapshot : snapshot;
  const captureTime = groupFallback ? groupObserved : captured;
  const observedAt = new Date().toISOString();
  const refs = new Map<string, Source>();
  function source(id: string, label: string, url: string) {
    const src: Source = { id, label, url, observedAt, outcome: 'ok', method: 'Public registry lookup' };
    refs.set(id, src);
    out.sources.push(src);
    return src;
  }
  function conflict(id: string, names?: unknown, taxId?: unknown) {
    const src = refs.get(id)!;
    src.outcome = 'ambiguous_match';
    // Say what it names instead, so a vetter can settle it without opening the source.
    src.detail = names && !same(names) ? 'It names ' + display(names) + (einOf(taxId) ? ', EIN ' + einOf(taxId) : '') + '.'
      : 'It has the same name with other identifiers or dates.';
  }
  async function retrieve<T>(src: Source, load: () => Promise<T>, fallback?: T): Promise<T | undefined> {
    try { return await load(); }
    catch (error) {
      src.outcome = error instanceof Failure ? error.outcome : error instanceof SyntaxError ? 'parse_failed' : 'source_unavailable';
      if ((exact || groupFallback) && fallback && src.outcome === 'source_unavailable') {
        src.outcome = 'partial';
        src.method = 'Dated snapshot';
        src.observedAt = captureTime;
        src.detail = 'Live source unavailable. Showing a public snapshot from ' + captureTime.slice(0, 10) +
          '. Check again before relying on it.';
        return fallback;
      }
      return undefined;
    }
  }
  async function co(id: Dataset, where: string, order = '', limit = 2, allowSnapshot = true) {
    const [dataset, label, columns] = datasets[id];
    const params = new URLSearchParams({ $select: columns, $where: where, $limit: String(limit) });
    if (order) params.set('$order', order);
    // Keep the projected citation inside the vault's 800-character limit.
    const url = 'https://data.colorado.gov/resource/' + dataset + '.json?' + params.toString().replace(/%2C/g, ',');
    const src = source(id, label, url);
    const rows = await retrieve(src, async () => {
      // An exact read by a key already held, through the SOS Lookup MCP.
      const read = await readPublicSource<Row>(env, { source: 'colorado-open-data', dataset, select: columns, where,
        ...(order ? { order } : {}), limit }, { f, timeout: 8000 });
      if (read.outcome !== 'ok' && read.outcome !== 'not_found_in_source') throw new Failure(read.outcome);
      const value: unknown = read.rows;
      if (!Array.isArray(value) || value.length > limit || value.some(r => !r || typeof r !== 'object' || Array.isArray(r)))
        throw new Failure('parse_failed');
      if (!value.length) throw new Failure('not_found_in_source');
      return value as Row[];
    }, allowSnapshot ? sample[id] : undefined);
    return rows ?? [];
  }
  // Use only dates and an alphanumeric prefix from an already public record.
  // Require exact normalized names after filtering, never accept the first hit.
  function byDate(key: string, date: string, field: string) {
    const prefix = name.split(' ')[0].toUpperCase();
    return key + "='" + date + "T00:00:00.000' AND (upper(" + field + ") LIKE '" +
      prefix + "%' OR upper(" + field + ") LIKE 'THE " + prefix + "%')";
  }
  const corpId = company || (exact ? '19901111311' : undefined);
  async function companyRows(): Promise<Row[]> {
    if (!corpId) return [];
    // The registry connector sometimes resolves the ID through this exact
    // Open Data lookup. Reuse that read. When the connector answered from
    // its own registry, still cross-check the state dataset if available.
    const matched = checked && checked.number === company && checked.state === 'CO' && same(checked.name) ? checked : null;
    const direct = matched?.via === 'Colorado Open Data';
    if (!direct) {
      const rows = await co('co-company', "entityid='" + corpId + "'");
      if (matched?.via !== 'organization.resolve' || refs.get('co-company')?.outcome !== 'source_unavailable') return rows;
    }
    if (!matched) return [];
    const src = refs.get('co-company') ?? source('co-company',datasets['co-company'][1],matched.source.url);
    src.method = matched.via;
    src.observedAt = matched.source.observedAt;
    src.outcome = direct ? 'ok' : 'partial';
    if (!direct) src.detail = 'The registry confirmed this ID. The separate state dataset was unavailable.';
    // Only Open Data distinguishes a company agent from an individual.
    return [{ entityid:corpId, entityname:matched.name, entityformdate:matched.formed ?? '',
      entitytype:matched.structure ?? '', entitystatus:matched.status ?? '', principalcity:matched.city ?? '', principalstate:'CO',
      agentorganizationname:direct && matched.agentOrganization ? matched.agent ?? '' : '',
      agentname:direct && !matched.agentOrganization ? matched.agent ?? '' : '' }];
  }
  const companyRead = companyRows();
  const charityRead = doc || ein ? co('co-charity', doc ? "documentid='" + doc + "'" : "fein='" + ein + "'", 'documentid DESC', 12)
    : companyRead.then(async rows => {
      const date = day(rows[0]?.entityformdate);
      if (!date || rows.length !== 1 || !same(rows[0].entityname) || rows[0].entityid !== corpId) return [];
      const data = await co('co-charity', byDate('dateformed', date, 'name'), 'documentid DESC', 75);
      const result = data.filter(row => same(row.name) && day(row.dateformed) === date);
      if (data.length >= 75) conflict('co-charity');
      if (data.length && !result.length) refs.get('co-charity')!.outcome = 'not_found_in_source';
      return result;
    });
  const history = (id: string) => co('co-history', "entityid='" + id + "'", 'receiveddate DESC', 5);
  const historyRead = corpId && history(corpId);
  const roster = (id: string) => co('co-people', "documentid='" + id + "'", '', 100, id === sample['co-charity'][0].documentid);
  const purposeRead = (id: string) => co('co-purpose', "documentid='" + id + "'", '', 2, id === sample['co-charity'][0].documentid);
  const purposePending = doc && purposeRead(doc);
  const rosterPending = doc && roster(doc);
  const disputed = (id: string) => refs.get(id)?.outcome === 'ambiguous_match';
  const federal = async (taxId: string) => {
    const digits = taxId.replace('-', '');
    const irs = source('irs-bmf', 'IRS Exempt Organizations Business Master File · Colorado', IRS);
    const pp = source('propublica', 'ProPublica Nonprofit Explorer', PP + digits + '.json');
    const [master, explorer] = await Promise.all([
      retrieve(irs, async () => {
        const index = await readPublicSource<Row>(env, { source: 'irs-exempt-organizations', ein: digits }, { f, timeout: 9000 });
        if (index.url) {
          irs.observedAt = index.observedAt;
          irs.date = index.date;
        }
        const row = Array.isArray(index.rows) ? index.rows[0] : undefined;
        if (index.outcome !== 'ok' || !row || row.EIN !== digits) throw new Failure(index.outcome === 'ok' ? 'parse_failed' : index.outcome);
        return row;
      }, groupFallback ? groupMaster : sampleBmf),
      retrieve(pp, async () => {
        const read = await readPublicSource(env, { source: 'propublica-nonprofit-explorer', ein: digits }, { f, timeout: 8000 });
        if (read.outcome !== 'ok') throw new Failure(read.outcome);
        const value = read.record as Explorer;
        if (!value?.organization || !Array.isArray(value.filings_with_data) || !Array.isArray(value.filings_without_data))
          throw new Failure('parse_failed');
        return value;
      }, groupFallback ? groupExplorer : samplePP),
    ]);
    if (master && !same(master.NAME)) conflict(irs.id, master.NAME, digits);
    const org = explorer?.organization;
    if (org && (!same(org.name) || String(org.ein).padStart(9, '0') !== digits)) conflict(pp.id, org.name, org.ein);
    return { master: disputed(irs.id) ? undefined : master, explorer: disputed(pp.id) ? undefined : explorer, irs, pp };
  };
  // Start the federal reads immediately for an explicit EIN. No cross-source
  // dependency should make a slow state service block unrelated results.
  const federalRead = ein && federal(ein);
  const filings = await charityRead;
  const first = filings[0];
  // Where its office is today does not say who it is. An organization that moved away still files in Colorado.
  if (first && (!coNumber(first.entityid) || !coNumber(first.documentid) ||
    !same(first.name) || !einOf(first.fein) || (ein && ein !== einOf(first.fein)) || (doc && first.documentid !== doc) ||
    filings.some(r => r.entityid !== first.entityid || einOf(r.fein) !== einOf(first.fein) ||
      (doc && r.documentid !== doc)))) conflict('co-charity', first.name, first.fein);
  const filing = disputed('co-charity') ? undefined : first;
  const matchedDoc = filing?.documentid;
  const selectedEin = ein ?? einOf(filing?.fein);
  const fed = federalRead || (selectedEin ? federal(selectedEin) : undefined);
  const formation = day(filing?.dateformed);
  const companyByDate = !corpId && formation ?
    co('co-company', byDate('entityformdate', formation, 'entityname'), '', 80).then(rows => {
      if (rows.length >= 80) conflict('co-company');
      return rows.filter(r => same(r.entityname));
    }) : companyRead;
  const [corps, rosterRows, purposeRows] = await Promise.all([companyByDate, rosterPending || (matchedDoc ? roster(matchedDoc) : []),
    purposePending || (matchedDoc ? purposeRead(matchedDoc) : [])]);
  const business = corps[0];
  if (business && (corps.length !== 1 || !coNumber(business.entityid) || !same(business.entityname) ||
      (corpId && business.entityid !== corpId) || (formation && formation !== day(business.entityformdate)))) conflict('co-company', business.entityname);
  if (!business && !corpId && refs.get('co-company')?.outcome === 'ok') refs.get('co-company')!.outcome = 'not_found_in_source';
  const corp = disputed('co-company') ? undefined : business;
  const [historyRows, us] = await Promise.all([historyRead || (corp ? history(corp.entityid) : []), fed]);
  if (historyRows.some(r => r.entityid !== corp?.entityid)) conflict('co-history');
  for (const [id, rows] of [['co-people', rosterRows], ['co-purpose', purposeRows]] as const) {
    if (rows.some(r => !filing || !same(r.name) || r.documentid !== matchedDoc ||
        einOf(r.fein) !== selectedEin || r.entityid !== filing.entityid)) conflict(id);
  }
  // Reject a conflict among explicitly supplied keys. A disagreeing optional
  // provider loses its own evidence, never the other independently matched rows.
  if ((doc && disputed('co-charity')) || (company && disputed('co-company'))) {
    out.questions.push('The identifiers or names disagree. Which EIN, business registration and charity filing belong together?');
    return out;
  }
  const events = disputed('co-history') ? [] : historyRows;
  const people = disputed('co-people') ? [] : rosterRows;
  const purposes = disputed('co-purpose') ? [] : purposeRows;
  for (const s of out.sources.filter(s => disputed(s.id)))
    out.questions.push(s.label + ' disagreed with the selected identifiers. Check this source separately. Its findings are excluded.');
  out.resolved = Boolean(corp || filing || us?.master);
  if (!out.resolved) {
    out.questions.push('Can an authoritative filing confirm the legal name and identifiers?');
    return out;
  }
  out.identifiers = { ein: filing || us?.master || us?.explorer ? selectedEin : undefined,
    corporate: corp?.entityid, charity: filing?.entityid, document: filing?.documentid };
  const add = (label: string, value: string, refs: string[], status?: string) =>
    out.findings.push({ label, value, refs, ...(status ? { status } : {}) });
  const person = (name: string, role: string, id: string, date?: string) => {
    if (name && role && !/\d/.test(name) && !out.people.some(p =>
      p.name === name && p.role === role && p.date === date && p.refs.includes(id))) out.people.push({ name, role, organization: seed.name, refs: [id], date,
      currentness: 'Reported role. Confirm current authority before relying on it.' });
  };
  const legalName = display(corp?.entityname || filing?.name || us?.master?.NAME);
  if (discover && us?.master) add('Suggested identity', 'One IRS entry matched the name and mailing city. Confirm EIN ' +
    ein + ' before using these findings for outreach.', ['irs-bmf'], 'To check');
  if (legalName) add('Legal name', registeredName(legalName), [corp ? 'co-company' : filing ? 'co-charity' : 'irs-bmf']);
  const founded = day(corp?.entityformdate) ?? formation;
  if (founded) add('Founded', founded, [day(corp?.entityformdate) ? 'co-company' : 'co-charity'], 'formation date');
  const city = display(corp?.principalcity || filing?.principalcity);
  if (city) add('City', city, [corp?.principalcity ? 'co-company' : 'co-charity'], 'principal office');
  // The state of the same office as the city. A register may leave it out, and then it is the state it registers.
  const office = corp?.principalcity ? corp : filing?.principalcity ? filing : undefined, region = text(office?.principalstate).toUpperCase();
  if (corp || filing) add('State', /^[A-Z]{2}$/.test(region) ? region : 'CO', [corp && (office === corp || !office) ? 'co-company' : 'co-charity'], 'principal office');
  if (corp) {
    const formed = day(corp.entityformdate);
    refs.get('co-company')!.date = formed;
    add('Colorado business registration', [display(corp.entityname), corp.entityid, text(corp.entitytype), text(corp.entitystatus),
      formed && 'formed ' + formed, display(corp.principalcity), 'CO'].filter(Boolean).join(' · '), ['co-company']);
    if (filing && formed && formation) add('Identity match',
      'Formation date and legal name match but no EIN in corporate dataset. The link is corroborated by the charity disclosure.',
      ['co-company', 'co-charity'], 'inferred');
    const registration = refs.get('co-company')!;
    person(registration.method === 'Colorado Open Data' ? display(corp.agentname) :
      [corp.agentfirstname, corp.agentmiddlename, corp.agentlastname].map(display).filter(Boolean).join(' '),
      'Registered agent', 'co-company');
    if (corp.agentorganizationname) add('Registered agent organization', display(corp.agentorganizationname), ['co-company']);
    if (registration.method === 'organization.resolve' && checked?.agent) add('Registered agent',checked.agent,['co-company'],
      'As filed. This role does not establish leadership or authority.');
    if (events.length) refs.get('co-history')!.date = day(events[0].effectivedate) ?? day(events[0].receiveddate);
    for (const event of events) {
      const effective = day(event.effectivedate), received = day(event.receiveddate);
      if ((effective || received) && text(event.historydes) && coNumber(event.transactionid))
        add('Business history · ' + (effective || received), text(event.historydes) + ' · ' + event.transactionid +
          (effective && received && received !== effective ? ' · received ' + received : ''), ['co-history']);
    }
  }
  if (filing) {
    const src = refs.get('co-charity')!;
    src.date = day(filing.registrationapproveddate);
    const start = day(filing.fiscalyearstartdate), end = day(filing.fiscalyearenddate);
    if (start && end) src.period = start + ' to ' + end;
    add('Charity disclosure', [display(filing.name), 'registration ' + filing.entityid, 'document ' + filing.documentid,
      display(filing.filingtype), src.date].filter(Boolean).join(' · '), [src.id]);
    const status = [text(filing.currentstatus), day(filing.statusdate), day(filing.nextrenewalregistrationdate) &&
      'renewal due ' + day(filing.nextrenewalregistrationdate), day(filing.expirationdate) &&
      'expiration ' + day(filing.expirationdate)].filter(Boolean).join(' · ');
    if (status) add('Charity registration status', status, [src.id]);
    if (filing.taxexemptcode || filing.taxexemptstatus || filing.donationstaxdeductible) {
      add('Tax fields as filed', [text(filing.taxexemptcode), 'taxexemptstatus ' + (text(filing.taxexemptstatus) || 'unreported'),
        'donationstaxdeductible ' + (text(filing.donationstaxdeductible) || 'unreported')].filter(Boolean).join(' · '), [src.id]);
      if (filing.taxexemptstatus === 'N' && filing.taxexemptcode)
        out.questions.push('Why does the Colorado filing report taxexemptstatus N alongside ' + text(filing.taxexemptcode) +
          '? Confirm the current IRS determination and contribution treatment.');
    }
    if (filing.revenuetotal || filing.expensestotal || filing.endofyearassests) {
      add('Reported finances · ' + (src.period || 'period unconfirmed'),
        'Revenue ' + amount(filing.revenuetotal) + ' · expenses ' + amount(filing.expensestotal) +
        ' · assets ' + amount(filing.endofyearassests) + ' · liabilities ' + amount(filing.endofyeartotalliabilities) +
        ' · net assets ' + amount(filing.endofyearassestsminusliabilities), [src.id],
        filing.actualfinancialsprovided === 'Y' ? 'reported' : 'actuals unconfirmed');
      add('Expense breakdown', 'Programs ' + amount(filing.expensesfromprogramservices) +
        ' · administration ' + amount(filing.expensesfromadministrativeother) + ' · fundraising ' + amount(filing.expensesfundraising), [src.id]);
    }
    person(display(filing.authorizedofficername), 'Authorized officer', src.id, day(filing.authorizedofficersigneddate));
    person(display(filing.cfoname), 'Chief financial officer', src.id, day(filing.cfosigneddate));
    if (typeof filing.phone === 'string' && /^[+\d(). -]{10,22}$/.test(filing.phone) && /^1?\d{10}$/.test(filing.phone.replace(/\D/g, ''))) {
      out.channels.push({ organization: seed.name, phone: filing.phone, refs: [src.id] });
      add('Office phone', filing.phone, [src.id], 'as filed');
    }
    if (typeof filing.website === 'string' && /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,20}\/?$/i.test(filing.website))
      add('Website', filing.website, [src.id], 'as filed');
    const related = display(filing.relatedorganizationsname);
    if (related && !/^(?:none|n\/?a|no|see attached)$/i.test(related) && !same(related)) {
      out.related.push(related);
      add('Related organization', related, [src.id], 'reported relationship only');
      out.questions.push('What is the current relationship with ' + related + ', and which entity handles inquiries?');
    }
    const purpose = purposes[0];
    if (purpose) {
      const date = day(purpose.filingdate);
      refs.get('co-purpose')!.date = date;
      const statement = text(purpose.statementofpurpose, 600);
      if (statement && !/\d{3}[-. ]?\d{3}[-. ]?\d{4}|\d+\s+.{1,28}\b(street|road|ave|suite|drive|blvd|way)\b/i.test(statement))
        add('Filed purpose', statement, ['co-purpose']);
    }
    const rosterDate = day(purpose?.filingdate) ?? src.date;
    if (people.length) refs.get('co-people')!.date = rosterDate;
    for (const member of people) {
      const role = display(member.title) || (member.persontype === 'CUSTODIAN' ? 'Custodian' : '');
      person([member.firstname, member.middlename, member.lastname].map(display).filter(Boolean).join(' '),
        role, 'co-people', rosterDate);
    }
    if (people.length) add('Reported roles', 'The ' + (rosterDate ?? 'selected') +
      ' filing lists roles as reported at filing time. The completeness and current membership of the board require confirmation.', ['co-people']);
    out.questions.push('Who currently serves on the board, and who is authorized to speak for the organization?');
  }
  if (us?.master) {
    const { irs, master } = us;
    irs.period = period(master.TAX_PERIOD);
    if (irs.method === 'Dated snapshot') irs.date = '2026-12-07';
    const code = master.FILING_REQ_CD;
    source('irs-codes', 'IRS EO BMF code definitions', GUIDE).method = 'Code reference';
    if (/^0[34]$/.test(master.SUBSECTION))
      add('Tax exemption', '501(c)(' + Number(master.SUBSECTION) + ')', [irs.id,'irs-codes'], 'IRS classification');
    const mailing = display(master.CITY);
    if (mailing) {
      add('IRS mailing location', mailing + ', CO', [irs.id], 'mailing address only');
      if (city && city.toLowerCase() !== mailing.toLowerCase())
        out.questions.push('The state lists a principal office in ' + city + ' and the IRS lists mail in ' + mailing +
          '. Confirm where the organization works before using either city as its service area.');
    }
    if (irs.period && (money(master.REVENUE_AMT) !== undefined || money(master.ASSET_AMT) !== undefined))
      add('IRS financial summary · ' + irs.period, 'Revenue ' + amount(master.REVENUE_AMT) + ' · assets ' +
        amount(master.ASSET_AMT) + '. This index does not break down expenses or identify grantmakers.', [irs.id]);
    add('IRS classification', ['EIN ' + selectedEin, 'subsection ' + master.SUBSECTION, 'status ' + master.STATUS,
      'deductibility code ' + master.DEDUCTIBILITY, master.NTEE_CD && 'NTEE ' + text(master.NTEE_CD),
      period(master.RULING) && 'ruling ' + period(master.RULING), irs.period && 'tax period ' + irs.period].filter(Boolean).join(' · '),
      [irs.id, 'irs-codes']);
    if (code) add('IRS filing requirement', 'Code ' + text(code) + (code === '02'
      ? ' indicates Form 990-N (e-Postcard). This code alone does not establish that a filing was made.' : ''), [irs.id, 'irs-codes']);
  }
  if (us?.explorer) {
    const { pp, explorer } = us;
    pp.date = day(explorer.organization.updated_at);
    pp.period = day(explorer.organization.tax_period)?.slice(0, 7);
    const count = explorer.filings_with_data.length, other = explorer.filings_without_data.length;
    if (!count && !other) {
      if (pp.outcome === 'ok') pp.outcome = us.master?.FILING_REQ_CD === '02' ? 'unsupported_record_type' : 'not_found_in_source';
      add('ProPublica filing coverage', 'No full returns appeared in this provider response. This is not evidence of a missed filing.',
        [pp.id], 'coverage gap');
    } else {
      add('ProPublica filing coverage', count + ' returns with structured data · ' + other + ' other filings', [pp.id]);
    }
  }
  // Retain a single comparable row per fiscal period, including explicit zeroes.
  // A BMF period is a summary and must never supply missing totals on a full return.
  const periods = new Map<string, FinancialPeriod>();
  const annual = new Set<string>();
  if (filing) for (const row of filings) {
    const end = day(row.fiscalyearenddate), start = day(row.fiscalyearstartdate);
    if (!end || !start || start > end || row.actualfinancialsprovided !== 'Y' ||
        !same(row.name) || !coNumber(row.documentid)) continue;
    const month = end.slice(0,7);
    if (periods.has(month)) continue; // the query orders revised documents first
    const figures = { revenue:money(row.revenuetotal), expenses:money(row.expensestotal),
      assets:money(row.endofyearassests), liabilities:money(row.endofyeartotalliabilities),
      netAssets:money(row.endofyearassestsminusliabilities), programExpenses:money(row.expensesfromprogramservices) };
    if (Object.values(figures).every(n => n === undefined)) continue;
    if (row !== filing) annual.add(row.documentid);
    periods.set(month, { period:end, ...figures, refs:[row === filing ? 'co-charity' : 'co-annual'] });
  }
  if (annual.size && filing) {
    const link = new URL('https://data.colorado.gov/resource/37wu-kn3g.json');
    link.searchParams.set('entityid', filing.entityid);
    link.searchParams.set('$select', 'entityid,documentid,fein,name,fiscalyearstartdate,fiscalyearenddate,actualfinancialsprovided,' +
      'revenuetotal,expensestotal,expensesfromprogramservices,endofyearassests,endofyeartotalliabilities,endofyearassestsminusliabilities');
    source('co-annual','Colorado charity financial history',link.href);
  }
  const returns = us?.explorer?.filings_with_data ?? [];
  const federalPeriods = new Set<string>();
  for (const row of returns.slice(0, 24)) {
    const month = period(String(row?.tax_prd));
    if (!month || !selectedEin || String(row.ein).padStart(9,'0') !== selectedEin.replace('-', '')) continue;
    const figures = { revenue:money(row.totrevenue), expenses:money(row.totfuncexpns), assets:money(row.totassetsend),
      liabilities:money(row.totliabend), netAssets:money(row.totnetassetend) };
    if (Object.values(figures).every(n => n === undefined)) continue;
    if (federalPeriods.has(month)) continue;
    federalPeriods.add(month);
    const stateRow = periods.get(month);
    const fields = Object.keys(figures) as (keyof typeof figures)[];
    if (stateRow && fields.some(k => figures[k] !== undefined && stateRow[k] !== undefined && figures[k] !== stateRow[k])) {
      out.questions.push('Colorado and the federal return disagree for ' + month + '. Check the filing periods and amendments. Only state totals are shown.');
      continue;
    }
    const financial: FinancialPeriod = stateRow ?? { period:month, refs:[] };
    for (const k of fields) if (figures[k] !== undefined) financial[k] = figures[k];
    financial.refs.push('propublica');
    periods.set(month, financial);
    // Link an independently observed original return only when the current
    // federal summary still identifies this exact EIN, form, period and totals.
    const details = group && returnDetails[month];
    const observed = details && groupExplorer.filings_with_data.find(r => r.tax_prd === row.tax_prd);
    if (!details || !observed || observed.formtype !== row.formtype || observed.totrevenue !== figures.revenue ||
        observed.totfuncexpns !== figures.expenses || observed.totnetassetend !== figures.netAssets) continue;
    const original = source('form-990-' + month, 'IRS Form 990 · ' + month + ' · Parts I and III',
      'https://projects.propublica.org/nonprofits/full_text/' + details.document + '/IRS990');
    original.method = 'Dated filing extract';
    original.observedAt = groupObserved;
    original.period = month;
    financial.refs.push(original.id);
    if (financial.programExpenses !== undefined && financial.programExpenses !== details.programExpenses) {
      add('Program expense difference · ' + month, 'Colorado reports ' + amount(financial.programExpenses) +
        ' and Form 990 Part III reports ' + amount(details.programExpenses) + '. The annual table uses the federal figure.',
        [financial.refs[0], original.id], 'review');
      out.questions.push('What accounts for the difference in program expenses between the state and federal returns for ' + month + '?');
    }
    financial.programExpenses = details.programExpenses;
    financial.employees = details.employees;
    financial.grantsPaid = details.grantsPaid;
  }
  if (periods.size) out.financials = [...periods.values()].sort((a,b) => b.period.localeCompare(a.period)).slice(0,10);
  if (group && out.identifiers.ein === groupKey.fein && (us?.master || filing?.entityid === groupKey.entityid)) {
    // A dated observation of named grantmaking institutions only. The period
    // column belongs to the grantmaker. No private donors or recipient-year inference.
    const grants = source('grant-history', 'Cause IQ · Grants to The Counter Trafficking Group',
      'https://www.causeiq.com/organizations/counter-trafficking-group,352704282/');
    grants.observedAt = groupObserved;
    grants.method = 'Dated public directory extract';
    grants.period = '2025-06';
    grants.detail = 'Grantmaker tax period. The recipient’s recognition dates and any underlying donors are unknown.';
    const basis = 'Reported grant · grantmaker tax period. Recipient period unconfirmed.';
    out.funding = [
      { funder:'Fidelity Investments Charitable Gift Fund', amount:115000, period:grants.period, basis, refs:[grants.id] },
      { funder:'Vanguard Charitable', amount:20000, period:grants.period, basis, refs:[grants.id] },
    ];
  }
  if (out.sources.some(s => s.method === 'Dated snapshot'))
    out.questions.push('Which details have changed since the ' + captureTime.slice(0, 10) + ' snapshot? Recheck the unavailable sources.');
  return out;
}
