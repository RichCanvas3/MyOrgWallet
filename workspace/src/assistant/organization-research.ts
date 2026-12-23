// The organization research tools share the caller's private candidate MCP. Only a server-created seed
// can reach the source adapters. No URLs, people or arbitrary tools are supplied by the planner.
import { addBrief, briefFor, type Brief, type BriefInput } from './organization-brief.js';
import { exploreWeb } from './organization-inquiry.js';
import { organizationSearch, searchBound } from './organization-search.js';
import { officialRecord } from './organization-registry.js';
import { DEFAULT_ASK_MODEL, workersAiClient } from './workers-ai.js';
import {candidateProfile} from './candidate-profile.js';
import {contactOptions} from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import { plan } from './plan.js';
import type {Dossier, Professional, Registries, Seed, Source} from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import {addFiledReturn, nationwideResearch} from './nationwide-registers.js';
import {registryResearch} from './research-sources.js';
import {professionalContacts} from './professional-contacts.js';
import {domain} from '../../../sos-lookup-mcp/src/profile/research-sites.js';
import type {Env} from './env.js';

const phases = ['organization.get_research_context','registry.lookup','contacts.find_channels','knowledge.ground','web.collect','model.read_evidence','evidence.reconcile','research.save_artifacts'];
/** Reading pages may take this long in all. A vetter works on other details meanwhile. */
const DRILL_MS = 80_000;
export type Progress = (phase:string, step:number)=>Promise<void>;

const sourcesFor = (s:Source) => ({label:s.label, outcome:s.outcome, detail:s.detail || s.date || 'Checked ' + s.observedAt.slice(0,10)});
function reconcile(seed:Seed, registry:Registries, contact:Professional): Dossier {
  const {resolved,identifiers} = registry;
  const findings = [...registry.findings,...contact.findings];
  const people = [...registry.people,...contact.people];
  const channels = [...registry.channels,...contact.channels];
  const questions = [...new Set([...registry.questions,...contact.questions])];
  const sources = [...registry.sources,...contact.sources].map(source => {
    if (source.id === 'co-company' && identifiers.corporate && /^\d{11}$/.test(identifiers.corporate))
      return {...source,url:'https://data.colorado.gov/resource/4ykn-tg5h.json?entityid=' + identifiers.corporate +
        '&$select=entityid,entityname,entitytype,entitystatus,entityformdate,principalcity,principalstate,agentfirstname,agentmiddlename,agentlastname,agentorganizationname'};
    if (source.id !== 'co-charity') return source;
    // Keep the citation focused on the returned filing, with no street or registered-agent address.
    const link = new URL(source.url);
    if (identifiers.document && /^\d{11}$/.test(identifiers.document)) {
      link.search = '';
      link.searchParams.set('documentid',identifiers.document);
    }
    link.searchParams.set('$select','entityid,documentid,fein,name,principalcity,principalstate,registrationapproveddate,dateformed,currentstatus,statusdate,expirationdate,nextrenewalregistrationdate,filingtype,phone,website,authorizedofficername,authorizedofficersigneddate,cfoname,cfosigneddate,relatedorganizationsname,taxexemptstatus,taxexemptcode,fiscalyearstartdate,fiscalyearenddate,revenuetotal,expensestotal,expensesfromprogramservices,endofyearassests,endofyeartotalliabilities,endofyearassestsminusliabilities');
    return {...source,url:link.href.replace(/%2C/g,',')};
  });
  const coverage:Dossier['coverage'] = sources.map(sourcesFor);
  for (const [field,label,ids] of [
    ['ein','Federal EIN',['co-charity','irs-bmf','propublica']],
    ['corporate','Colorado business ID',['co-company']],
    ['charity','Charity registration',['co-charity']],
    ['document','Filing document',['co-charity','co-purpose']],
  ] as const) {
    const value = identifiers[field];
    if (!value || findings.some(f=>f.value===value)) continue;
    const refs = ids.filter(id=>sources.some(s=>s.id===id && ['ok','partial'].includes(s.outcome)));
    if (refs.length) findings.push({label,value,refs:[...refs],status:'Reported'});
  }
  // A named officer and an institutional line are separate findings. Only combine them when
  // the channel source explicitly identifies that person. Never pick a related board by title.
  const options = contactOptions({resolved, people, channels, sources, purpose:seed.purpose,
    related:registry.related, recommendation: contact.recommendation});
  const person = options.primary;
  const recommendation = person ? {
    name: person.name, organization: person.organization, role: person.role,
    email: person.email, phone: person.phone, linkedin: person.linkedin,
    refs: person.refs, why: person.why!, ask: person.ask!,
  } : undefined;
  if (!resolved) {
    coverage.push({label:'Contact research', outcome:'ambiguous_match',detail:'Paused until identity is resolved.'});
  } else if (!contact.sources.length) {
    coverage.push({label:'Professional website',outcome:'partial',detail:'No confirmed staff page was retrieved.'});
  }
  coverage.push({label:'Organization agents',outcome:'unsupported_record_type',detail:'Agent discovery and outreach were not run.'});
  const profile = candidateProfile(registry,contact,findings);
  const direct = people.some(p=>!p.related && !/registered agent/i.test(p.role));
  const reviewSite = findings.some(f=>f.label === 'Website integrity');
  const office = channels.some(c => !c.name && c.organization === seed.name && (c.email || c.phone));
  const summary = !resolved ? 'No register settled which organization this is, so nothing below is a fact about it yet.'
    : [seed.name + ' matched the checked records.', direct ? 'Check the dated roles below for a program contact.' : 'No current leadership role confirmed.',
        reviewSite ? 'Confirm control of the website and contact details independently before outreach.' : '',
        recommendation ? 'Confirm authority before granting access.' : office ? 'Use the published office channel to confirm who can represent the organization.' : direct ? 'No direct contact confirmed. Use the named roles below to find a current professional channel.' : 'No named contact was confirmed.'].filter(Boolean).join(' ');
  return {purpose:seed.purpose, resolved, identifiers, summary, findings, people, channels, sources, coverage, questions,
    ...(profile.length ? {profile} : {}), ...(registry.financials?.length ? {financials:registry.financials} : {}),
    ...(registry.funding?.length ? {funding:registry.funding} : {}),
    ...(contact.sites?.length ? {sites:contact.sites} : {}), related:registry.related, ...(recommendation ? {recommendation} : {})};
}

/** Colorado publishes its registers in full, so a Colorado organization is joined across them. Nothing else is assumed to be in Colorado. */
async function identify(env:Env,seed:Seed,f:typeof fetch,direct:typeof fetch,exact:Awaited<ReturnType<typeof officialRecord>>) {
  const colorado = seed.state === 'CO' || seed.registration?.authority === 'RA000599' || !!seed.documentId;
  if (!colorado) {
    const found = await nationwideResearch(env,seed,f);
    const value = (label:string) => found.findings.find(item=>item.label === label)?.value;
    // The national list places it in Colorado after all.
    return found.resolved && value('State') === 'CO' && found.identifiers.ein
      ? registryResearch(env,{...seed,state:'CO',ein:found.identifiers.ein,city:seed.city ?? value('City')},f,direct,exact) : found;
  }
  const found = await registryResearch(env,seed,f,direct,exact);
  // A Colorado office of an organization formed elsewhere is in no Colorado register. Name who it may be.
  if (!found.resolved && seed.ein && !seed.registration && !seed.documentId) {
    // The EIN says who it is. The state on the record may be where it works rather than where it was formed.
    const named = await nationwideResearch(env,{...seed,state:null},f);
    if (named.resolved) return named;
  }
  if (found.resolved || seed.ein || seed.registration || seed.documentId || found.sources.some(s=>s.outcome === 'ambiguous_match' || s.outcome === 'source_unavailable')) return found;
  const wider = await nationwideResearch(env,seed,f,true);
  return {...found, findings:[...found.findings,...wider.findings], sources:[...found.sources,...wider.sources]};
}

/** The vault keeps a report of at most 60,000 characters. Quotes are shortened first, then raw search excerpts go. Facts stay. */
function fit(report:Dossier) {
  const size = () => JSON.stringify(report).length;
  for (const limit of [700,300]) if (size() > 54_000) for (const s of report.sources) if ((s.detail?.length ?? 0) > limit) s.detail = s.detail!.slice(0,limit).replace(/\s*“[^”]*$/,'');
  while (size() > 54_000) {
    const at = report.findings.map(item=>/^Possible (?:web match|professional connection)$|^Program on the federal return$|^Filing requirement/.test(item.label)).lastIndexOf(true);
    if (at < 0) return;
    report.findings.splice(at,1);
  }
}
export async function runResearch(env:Env,seed:Seed,progress?:Progress,f:typeof fetch=fetch, expand=true, brief=briefFor(env,{f})):Promise<Dossier> {
  if (plan.outreach !== false || plan.maxLinks !== 1 || plan.steps.join('/') !== phases.join('/'))
    throw Error('The deployed research plan needs review.');
  // Registers and search share the first 25 seconds. Reading pages has what is left of the plan's budget.
  const started = Date.now(), end = started+plan.timeoutMs, deadline = Math.min(end,started+25000);
  const bounded:typeof fetch = (input,init={}) => {
    const signal = AbortSignal.timeout(Math.max(1,deadline-Date.now()));
    // Here research makes one kind of request: a tool call to one of the two MCP servers.
    if (init.method !== 'POST' || !/\/mcp$/.test(new URL(String(input instanceof Request ? input.url : input)).pathname)) throw Error('Research reads through its MCP tools only.');
    return f(input,{...init,redirect:'manual',signal:init.signal ? AbortSignal.any([signal,init.signal]) : signal});
  };
  await progress?.(plan.steps[1]!,2);
  // Name abbreviations are common on the funnel. Only expand a shorter
  // name after an exact business registration match. The authenticated
  // selection and all supplied EIN/document checks remain in force.
  const exact = expand && seed.registration ? await officialRecord(env,seed.registration,f) : null;
  const norm = (s:string) => ' ' + s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim() + ' ';
  const canonical = exact && norm(seed.name).length >= 6 && norm(exact.name).includes(norm(seed.name))
    ? {...seed, name:exact.name} : seed;
  const registry = await identify(env,canonical,bounded,f,exact);
  await progress?.(plan.steps[2]!,3);
  const additional = async () => {
    // A conflict between records stops here. An organization no register lists can still have public pages, which are
    // offered as possible matches and never become facts about it. Ask searches for the same name.
    const open = !registry.resolved && !registry.sources.some(s=>s.outcome === 'ambiguous_match') &&
      !seed.registration && !seed.ein && !seed.documentId;
    if (!expand || !(registry.resolved || open) || !searchBound(env)) return;
    const field = (key:string) => registry.findings.find(item=>item.label === key)?.value;
    const legal = field('Legal name') ?? (open ? seed.name : undefined);
    if (!legal) return;
    const agent = registry.people.find(p=>p.role === 'Registered agent')?.name;
    const focus = seed.purpose === 'Everything' ? 'everything' : seed.purpose === 'Governance' ? 'leadership' :
      seed.purpose === 'Program fit' ? 'programs' : 'profile';
    return exploreWeb(legal, field('City') || (open && seed.city) || '', field('State') || (open && seed.state) || '', registry.identifiers.corporate, agent, focus,
      query=>organizationSearch(env,query,bounded),env.AI ? {client:workersAiClient(env.AI),name:env.ASK_MODEL || DEFAULT_ASK_MODEL} : null,
      Math.min(deadline,Date.now()+9000));
  };
  const filed = expand ? addFiledReturn(env,registry,seed,f).catch(()=>undefined) : undefined;
  const [contact,web] = await Promise.all([registry.resolved && registry.sources.some(s=>s.id.startsWith('co-') || s.id === 'irs-bmf') ? professionalContacts(env,seed,registry,bounded) :
    {people:[],channels:[],findings:[],questions:[],sources:[]},additional().catch(()=>undefined),filed]);
  let reading:Brief|null|undefined;
  // A register conflict stops here too. Nothing is read about an organization that cannot be told from another.
  const name = registry.findings.find(item=>item.label === 'Legal name')?.value ?? seed.name;
  const clear = registry.resolved || !registry.sources.some(s=>s.outcome === 'ambiguous_match');
  const stated = registry.findings.find(item=>item.label === 'Website')?.value;
  const home = seed.website || (stated && domain(stated) ? 'https://' + stated.replace(/^https?:\/\//i,'').replace(/\/.*$/,'').toLowerCase() + '/' : null);
  if (expand && clear && searchBound(env)) {
    const value = (label:string) => registry.findings.find(item=>item.label === label)?.value;
    const city = value('City') ?? seed.city ?? '', state = value('State') ?? seed.state ?? '';
    const held:Record<string,unknown> = {mission:value('Filed purpose'),website:home,city,state,topics:seed.topics.length,
      people:registry.people.some(p=>!p.related && p.role !== 'Registered agent'),contact:[...registry.channels,...contact.channels].some(c=>c.name && (c.email || c.phone))};
    const input:Omit<BriefInput,'grounds'> = {name,city,state,purpose:seed.purpose,memory:seed.memory,website:home,
      leaders:[...registry.people,...contact.people].filter(p=>!p.related && p.role !== 'Registered agent').slice(0,8).map(({name,role})=>({name,role})),
      missing:Object.keys(held).filter(key=>!held[key]),
      known:[...registry.findings.filter(item=>['Legal name','City','State','Filed purpose','Website','IRS classification'].includes(item.label)).map(({label,value})=>({label,value})),
        ...registry.people.filter(p=>!p.related).slice(0,8).map(p=>({label:p.role,value:p.name}))],
      hits:(web?.items ?? []).filter(item=>item.scope === 'name').slice(0,8).map(item=>({label:item.label,excerpt:item.excerpt,url:item.url}))};
    reading = await brief(input,started+DRILL_MS,step=>progress?.(step,plan.steps.indexOf(step)+1)).catch(()=>undefined);
  }
  await progress?.(plan.steps[6]!,7);
  const report = reconcile(seed,registry,contact);
  if (web) {
    const unavailable = web.checks.some(s=>s.includes('unavailable'));
    report.coverage.push({label:'Public search',outcome:web.items.length ? (unavailable ? 'partial' : 'ok') :
      unavailable ? 'source_unavailable' : 'not_found_in_source',
      detail:web.checks.join(' · ')});
    const fresh = web.items.filter(e=>e.url.length <= 800 && !report.sources.some(s=>s.url===e.url));
    for (const e of fresh.slice(0,seed.purpose === 'Everything' ? 8 : 4)) {
      const id = 'web-observation-' + report.sources.length;
      report.sources.push({id,label:e.label,url:e.url,observedAt:new Date().toISOString(),outcome:'partial',
        method:'Public search excerpt',detail:'Check the original publication and affiliation before relying on this result.'});
      report.findings.push({label:e.scope==='related' ? 'Possible professional connection' : 'Possible web match',
        status:'Review',value:e.excerpt,refs:[id]});
    }
    if (!web.items.length && web.checks.length && web.checks.every(s=>s.includes('unavailable')))
      report.summary += ' Web search was unavailable, so no website was checked.';
    else if (!registry.resolved && web.items.length) report.summary += ' The web results below are possible matches to check.';
  } else if (expand && registry.resolved && seed.purpose === 'Everything') {
    report.coverage.push({label:'Public search',outcome:'source_unavailable',
      detail:'The public search service was unavailable. Review the other sources or refresh later.'});
  }
  if (reading !== undefined) {
    addBrief(report,reading,seed.name);
    if (reading?.trace.kept) report.summary += ' Public pages were read for what the registers do not hold. Each line links to the page that says it.';
  }
  fit(report);
  // Hash the retained source extraction. Never archive a whole response with private addresses or unrelated people.
  const claims = [...report.people,...report.channels,...report.findings,...(report.sites ?? []),
    ...(report.profile ?? []), ...(report.financials ?? []), ...(report.funding ?? [])];
  await Promise.all(report.sources.map(async source => {
    const rows = claims.filter(c => c.refs.includes(source.id));
    if (!rows.length) return;
    const bytes = new TextEncoder().encode(JSON.stringify(rows));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    source.hash = Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  }));
  return report;
}
