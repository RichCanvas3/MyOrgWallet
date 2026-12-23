import { expect, it } from 'vitest';
import type { Seed } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { acceptResearch } from './store';
import { runResearch as research } from '../../src/assistant/organization-research.js';
import { mcps, searchServer } from './mcps.js';

// The transport a test supplies stands for the public sources. Research reaches them only as tool calls to the two
// MCP servers, which `mcps` serves over it.
const runResearch = (e: Env, s: Seed, progress: Parameters<typeof research>[2], outside: typeof fetch) => research(e, s, progress, mcps(outside));
import type { Env } from '../../src/assistant/env.js';

const seed:Seed={id:'SX-00009/1',name:'Colorado Low Income Housing Campaign Inc',state:'CO',city:'Denver',
  ein:'84-1159533',documentId:'20263021502',purpose:'Registration',topics:[],version:'2026-12-12T14:00:00Z'};
it('hands a source-backed brief through the actual vault validator when live sources are offline',async()=>{
  const phases:string[]=[];
  const report=await runResearch({} as Env,seed,async phase=>{phases.push(phase);},async()=>{throw Error('Offline')});
  expect(phases).toEqual(['registry.lookup','contacts.find_channels','evidence.reconcile']);
  expect(report.identifiers).toEqual({ein:seed.ein,corporate:'19901111311',charity:'20213035702',document:'20263021502'});
  expect(report.recommendation).toMatchObject({name:'Brian Rossbert',organization:'Housing Colorado',refs:['co-charity','hc-staff']});
  expect(report.people.filter(p=>p.organization==='Housing Colorado').every(p=>p.related)).toBe(true);
  expect(report.questions.join(' ')).toMatch(/board/i);
  expect(report.sources.some(s=>s.method==='Dated snapshot' && /^[0-9a-f]{64}$/.test(s.hash ?? ''))).toBe(true);
  for (const value of Object.values(report.identifiers))
    expect(report.findings.some(f=>f.value===value && f.refs.length)).toBe(true);
  const receipt=acceptResearch(seed,{id:seed.id,version:seed.version,dossier:report});
  expect(receipt.lead).toBe(seed.id);
  expect(receipt.kind).toBe('leadResearch');
});
it('stops before web expansion when the identity cannot be linked',async()=>{
  const report=await runResearch({} as Env,{...seed,documentId:undefined,ein:null},undefined,async()=>{throw Error('Unexpected lookup')});
  expect(report.resolved).toBe(false);
  expect(report.recommendation).toBeUndefined();
  expect(report.people).toHaveLength(0);
  expect(report.questions.length).toBeGreaterThan(0);
});

it('lets the model direct public search while keeping unverified excerpts out of fields and contacts',async()=>{
  const queries:string[] = [], prompts:string[] = [];
  const request:Seed = {...seed,city:'Boulder',name:'Counter Trafficking Group',ein:'35-2704282',
    documentId:'20253025073',topics:['private vetter assessment']};
  const runtime = {
    AI:{run:async (_model: string, params:unknown)=>{
      prompts.push(JSON.stringify(params));
      return {response:JSON.stringify({next:prompts.length === 1 ? 'leadership' : 'stop', evidence:[0]})};
    }},
    PEOPLE_ORG_SEARCH_MCP:searchServer(async q=>{
      queries.push(q);
      const hits = [{title:'Colorado bulletin',url:'https://regional.example/bulletin',
        snippet:'The Counter Trafficking Group runs a training program in Denver.'},
        {title:'A different organization',url:'https://wrong.example/board',snippet:'Another organization has a director.'}];
      return hits;
    }),
  } as unknown as Env;
  const dossier=await runResearch(runtime,request,undefined,async()=>{throw Error('offline')});
  expect(prompts.length).toBeGreaterThan(0);
  expect(queries.some(q=>q.includes('leadership'))).toBe(true);
  expect(JSON.stringify([queries,prompts,dossier])).not.toMatch(/private vetter assessment|wrong\.example/);
  const match=dossier.findings.find(f=>f.value.includes('training program'));
  expect(match).toMatchObject({status:'Review'});
  expect(dossier.sources.find(s=>match!.refs.includes(s.id))).toMatchObject({method:'Public search excerpt',outcome:'partial'});
  expect(JSON.stringify([dossier.profile,dossier.channels,dossier.people])).not.toContain('training program');
  expect(acceptResearch(request,{id:request.id,version:request.version,dossier}).kind).toBe('leadResearch');
});

it('researches all sections together and keeps broad web leads separate from reusable public facts',async()=>{
  const request:Seed = {...seed,purpose:'Everything',name:'Counter Trafficking Group',city:'Boulder',
    ein:'35-2704282',documentId:'20253025073',topics:['private vetter assessment']};
  const queries:string[]=[];
  const runtime = { PEOPLE_ORG_SEARCH_MCP:searchServer(async query=>{
    queries.push(query);
    const direction = ['programs','leadership','funding'].find(term=>query.includes(term)) ?? 'profile';
    const hits = [{title:'Colorado bulletin', url:'https://regional.example/'+direction,
      snippet:'The Counter Trafficking Group shared news about '+direction+' in Denver.'},
      {title:'Wrong record',url:'https://other.example/group',snippet:'A different Denver group has a program.'}];
    return hits;
  })} as unknown as Env; // no model binding
  const dossier=await runResearch(runtime,request,undefined,async()=>{throw Error('offline')});
  expect(new Set(queries).size).toBe(queries.length);
  for (const term of ['programs','leadership','funding']) expect(queries.filter(q=>q.includes(term))).toHaveLength(1);
  expect(dossier.findings.filter(f=>f.label==='Possible web match')).toHaveLength(4);
  expect(dossier.findings.filter(f=>f.label==='Possible web match').every(f=>f.status==='Review')).toBe(true);
  expect(dossier.sources.filter(s=>s.method==='Public search excerpt').every(s=>s.hash && s.outcome==='partial')).toBe(true);
  expect(dossier.profile?.map(f=>f.field).sort()).toEqual(['city','mission','name','state','topics','website']);
  expect(dossier.people.some(person=>person.role==='President')).toBe(true);
  expect(dossier.channels.some(channel=>channel.email && !channel.name)).toBe(true);
  expect(dossier.financials?.length).toBe(4);
  expect(dossier.funding?.length).toBe(2);
  expect(JSON.stringify([queries,dossier])).not.toMatch(/private vetter assessment|other\.example|SX-00009/);
  expect(JSON.stringify([dossier.profile,dossier.channels,dossier.people])).not.toContain('shared news');
  expect(acceptResearch(request,{id:request.id,version:request.version,dossier}).kind).toBe('leadResearch');
});

const registered: Seed = {id:seed.id,name:'Meadow Learning',state:'CO',city:'Denver',version:seed.version,purpose:'Everything',
  registration:{authority:'RA000599',number:'20011000001'},topics:[]};

it('reuses the exact state lookup and keeps useful web findings if one direction fails',async()=>{
  const lookups:string[]=[];
  const runtime={ PEOPLE_ORG_SEARCH_MCP:searchServer(async query=>{
    if (query.includes('leadership')) throw Error('Unavailable');
    const hits=[{title:'Training',url:'https://example.org/training',
      snippet:'Meadow Learning Center runs a training program in Denver.'}];
    return hits;
  })} as unknown as Env;
  const dossier=await runResearch(runtime,registered,undefined,async url=>{
    if (!String(url).includes('4ykn-tg5h')) throw Error('offline');
    lookups.push(String(url));
    return Response.json([{entityid:registered.registration!.number,entityname:'Meadow Learning Center',
      principalcity:'Denver',principalstate:'CO',agentorganizationname:'Meadow Services',agentaddress1:'Private'}]);
  });
  expect(lookups).toHaveLength(1);
  expect(dossier.resolved).toBe(true);
  expect(dossier.people).toEqual([]);
  expect(dossier.findings).toContainEqual(expect.objectContaining({label:'Registered agent organization',value:'Meadow Services'}));
  expect(dossier.coverage).toContainEqual(expect.objectContaining({label:'Public search',outcome:'partial'}));
  expect(dossier.sources.filter(s=>s.method==='Public search excerpt')).toHaveLength(1);
  expect(JSON.stringify(dossier)).not.toContain('Private');
  expect(acceptResearch(registered,{id:registered.id,version:registered.version,dossier}).kind).toBe('leadResearch');
});

it('retains an exact registry match during a state outage but stops on conflicts',async()=>{
  const number=registered.registration!.number;
  const run = async (conflict:boolean) => runResearch({} as Env,registered,undefined,async (url,init)=>{
    if (init?.method==='POST') return Response.json({result:{structuredContent:{
      ref:'RA000599:'+number,legalName:'Meadow Learning Center',principalAddress:'123 Private Ave, Denver, CO 80001, US',
      registeredAgent:'Meadow Services'}}});
    if (conflict && String(url).includes('4ykn-tg5h')) return Response.json([{
      entityid:number,entityname:'Different organization',principalstate:'CO'}]);
    throw Error('offline');
  });
  const report=await run(false);
  expect(report.resolved).toBe(true);
  expect(report.sources).toContainEqual(expect.objectContaining({id:'co-company',method:'organization.resolve',outcome:'partial'}));
  expect(report.identifiers.corporate).toBe(number);
  expect(report.people).toEqual([]);
  expect(report.coverage).toContainEqual(expect.objectContaining({label:'Public search',outcome:'source_unavailable'}));
  expect(JSON.stringify(report)).not.toContain('123 Private');
  expect(acceptResearch(registered,{id:registered.id,version:registered.version,dossier:report}).kind).toBe('leadResearch');
  const other=await run(true);
  expect(other.resolved).toBe(false);
  expect(other.profile).toBeUndefined();
  expect(other.sources).toContainEqual(expect.objectContaining({id:'co-company',outcome:'ambiguous_match'}));
});

const studio: Seed = {id:seed.id,name:'BrightLoom LLC',state:'CO',city:'Erie',version:seed.version,purpose:'Everything',ein:null,registration:null,topics:[]};
const pages = searchServer(async () => [
  {title:'BrightLoom',url:'https://www.brightloom3.com/about',snippet:'BrightLoom is an independent research studio that offers design services.'},
  {title:'Workshop participants',url:'https://workshop.example/people',snippet:'Jordan Example, founder of BrightLoom, leads a session.'},
  {title:'Brightloom yarn',url:'https://yarn.example/shop',snippet:'Brightloom yarn supports every project.'},
]);
it('finds the pages of a company known only by name and city, though they name neither its form nor its city',async()=>{
  const dossier=await runResearch({PEOPLE_ORG_SEARCH_MCP:pages} as unknown as Env,studio,undefined,async url=>{
    const u=String(url);
    if (u.includes('eo_co.csv')) return new Response('EIN,NAME,STATE,SUBSECTION,STATUS,RULING,DEDUCTIBILITY,TAX_PERIOD,FILING_REQ_CD,NTEE_CD,CITY\n');
    return Response.json(u.includes('4ykn-tg5h') ? [{entityid:'20251000001',entityname:'Brightloom LLC',entitystatus:'Good Standing',principalcity:'Erie',principalstate:'CO',
      entityformdate:'2025-05-06T00:00:00.000',agentfirstname:'JORDAN',agentmiddlename:'LEE',agentlastname:'EXAMPLE'}] : []);
  });
  expect(dossier).toMatchObject({resolved:true,identifiers:{corporate:'20251000001'}});
  expect(dossier.sources.filter(s=>s.method==='Public search excerpt').map(s=>new URL(s.url).hostname).sort()).toEqual(['workshop.example','www.brightloom3.com']);
  expect(JSON.stringify([dossier.profile,dossier.people,dossier.channels])).not.toMatch(/research studio|workshop/);
  expect(acceptResearch(studio,{id:studio.id,version:studio.version,dossier}).kind).toBe('leadResearch');
});
it('still offers web results to check when no register lists the organization, and says when search was down',async()=>{
  const none:typeof fetch=async url=>String(url).includes('eo_co.csv') ? new Response('EIN,NAME,STATE,SUBSECTION,STATUS,RULING,DEDUCTIBILITY,TAX_PERIOD,FILING_REQ_CD,NTEE_CD,CITY\n') : Response.json([]);
  const found=await runResearch({PEOPLE_ORG_SEARCH_MCP:pages} as unknown as Env,studio,undefined,none);
  expect(found.resolved).toBe(false);
  expect(found.findings).toEqual([expect.objectContaining({label:'Possible web match',status:'Review'})]);
  expect(found.summary).toMatch(/possible matches/);
  expect(acceptResearch(studio,{id:studio.id,version:studio.version,dossier:found}).kind).toBe('leadResearch');
  const down=await runResearch({PEOPLE_ORG_SEARCH_MCP:searchServer(async()=>{throw Error('down')})} as unknown as Env,studio,undefined,none);
  expect(down.summary).toMatch(/Web search was unavailable/);
});
