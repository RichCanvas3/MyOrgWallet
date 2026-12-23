import { describe, expect, it, vi } from 'vitest';
import { organizationImageUrl, organizationSiteUrl, type Dossier, type Registries, type Seed } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { acceptResearch } from './store';
import type { Env } from '../../src/assistant/env.js';
import { professionalContacts as contacts } from '../../src/assistant/professional-contacts.js';
import { bound, mcps } from './mcps.js';

// `outside` stands for the official pages and the search engine. The code reaches them only through `search` tool
// calls to the People & Organization Search MCP, which `mcps` serves over it. A search key here means that server
// is bound and holds the key.
const professionalContacts = (e: Env, s: Parameters<typeof contacts>[1], r: Parameters<typeof contacts>[2], outside: typeof fetch) => {
  const key = (e as { WEB_SEARCH_KEY?: string }).WEB_SEARCH_KEY;
  if (e.PEOPLE_ORG_SEARCH_MCP) return contacts(e, s, r, mcps(outside));
  return contacts((key ? bound(outside, { braveKey: key }) : {}) as Env, s, r, mcps(outside, { braveKey: key }));
};

const seed: Seed = {id:'SX-test', name:'CASA of Jefferson and Gilpin Counties', state:'CO', ein:'84-1530736',
  purpose:'Partnership', topics:[], version:'1', documentId:'20263004965', registration:{authority:'RA000599',number:'20001022715'}};
const registry: Registries = {
  resolved:true, identifiers:{ein:seed.ein!,corporate:seed.registration!.number,charity:'20033002596',document:seed.documentId},
  people:[], channels:[], related:[], questions:[],
  findings:[{label:'Website',value:'WWW.CASAJEFFCOGILPIN.COM',refs:['co-charity']}],
  sources:[{id:'co-charity', label:'Colorado charity disclosures', outcome:'ok', observedAt:'2026-12-12',
    url:'https://data.colorado.gov/resource/37wu-kn3g.json?documentid=' + seed.documentId}],
};
const home = 'https://www.casajeffcogilpin.com/';
const logo = home + 'wp-content/uploads/2023/01/casa-logo-2.webp';
const icon = home + 'wp-content/uploads/2026/06/cropped-Untitled-design-39-192x192.webp';
const office = '<a href="mailto:info@casajeffcogilpin.com">Info</a>';
const footer = '<footer><a href="https://www.facebook.com/CASAJeffcoGilpin/">Facebook</a>' +
  '<a href="https://www.instagram.com/casajeffcogilpin/?hl=en">Instagram</a></footer>';

async function research(html:string, status = 200):Promise<Dossier> {
  const f = vi.fn(async () => new Response(html, {status}));
  const result = await professionalContacts({} as Env,seed,registry,f);
  expect(f).toHaveBeenCalledOnce();
  expect(f).toHaveBeenCalledWith(home + 'our-staff/',expect.objectContaining({redirect:'manual'}));
  return {...registry, purpose:seed.purpose, summary:'Read official page', coverage:[], sites:result.sites,
    sources:[...registry.sources,...result.sources],channels:result.channels};
}
const save = (dossier:Dossier) => acceptResearch(seed,{id:seed.id,version:seed.version,dossier});

describe('organization destinations', () => {
  it('selects canonical organization links and a logo only from an identified official page',async()=>{
    const report = await research(office + '<meta property="og:image" content="' + icon + '">' +
      '<img class="custom-logo" src="' + logo + '">' +
      '<a href="https://www.linkedin.com/company/casajeffcogilpin/">Outside footer</a>' +
      '<footer><a href="https://www.linkedin.com/in/casajeffcogilpin/">Individual</a>' +
      '<a href="https://www.linkedin.com/company/another-org/">Partner</a>' +
      '<a href="https://x.com/otherperson">Individual</a></footer>' +
      '<script><footer><a href="https://x.com/casajeffcogilpin">Hidden</a></footer></script>' + footer);
    expect(report.sites).toEqual([
      {platform:'Website', url:home, image:logo, refs:['official-staff']},
      {platform:'Facebook', url:'https://www.facebook.com/CASAJeffcoGilpin/', refs:['official-staff']},
      {platform:'Instagram', url:'https://www.instagram.com/casajeffcogilpin/',refs:['official-staff']},
    ]);
    expect(save(report).dossier).toBe(report);
  });
  it('retains a filed homepage without a network dependency and never fetches media',async()=>{
    const report = await research('',403);
    expect(report.sites).toEqual([{platform:'Website',url:home,refs:['co-charity']}]);
    expect(save(report).dossier).toBe(report);
    const fallback = await research(office + '<link rel="icon" href="' + icon + '">' +
      '<meta property="og:image" content="https://justicedefensefund.org/img/default-share-image.jpg">');
    expect(fallback.sites?.[0].image).toBe(icon);
    expect((await research(office + '<meta name="og:image" content="' + logo + '">')).sites?.[0].image).toBe(logo);
    expect((await research(office + '<img src="' + logo + '?recipient=unique" class="logo">')).sites?.[0].image).toBeUndefined();
  });
  it('refuses unknown sources, unsupported images, unrelated organizations and person/search URLs at the vault',async()=>{
    const report = await research(office + footer);
    const [web, fb] = report.sites!;
    for (const sites of [
      [{...web,image:'https://other.org/tracker'}], [{...web,image:'https://justicedefensefund.org/img/favicon.png'}],
      [{...web,refs:['missing']}], [{...web,url:'https://other.org/'}], [web,{...fb,refs:['co-charity']}],
      [web,{...fb,url:'https://www.facebook.com/PersonName/'}], [web,{...fb,image:icon}], [web,fb,fb],
      [web,{...fb,platform:'LinkedIn' as const,url:'https://www.linkedin.com/in/individual/'}],
      [web,{...fb,url:'https://www.facebook.com/search?query=CASA'}], [{...web,url:'https://user@example.org/'}]
    ]) expect(()=>save({...report, sites})).toThrow(/unsafe/);
    expect(()=>save({...report,resolved:false})).toThrow(/unsafe/);
    expect(()=>save({...report,sources:report.sources.map(s=>({...s,method:'Brave Search'}))})).toThrow(/unsafe/);
  });
  it('treats links as typed destinations, with an independent exact asset list',()=>{
    for (const value of ['https://www.linkedin.com/in/private/','https://www.linkedin.com/company/profile/?q=track',
      'https://www.linkedin.com.attacker.org/company/real/', 'http://www.linkedin.com/company/insecure/'])
      expect(organizationSiteUrl('LinkedIn',value)).toBeNull();
    expect(organizationSiteUrl('LinkedIn','https://linkedin.com/company/casa/')).toBe('https://www.linkedin.com/company/casa/');
    for(const value of ['https://127.0.0.1/', 'https://google.com/search','https://bit.ly/short','https://facebook.com/sharer'])
      expect(organizationSiteUrl('Other',value)).toBeNull();
    expect(organizationImageUrl(logo)).toBe(logo);
    for(const url of [logo + '?track', logo + '#hash', home + 'unknown.jpg', 'data:image/png,xx', null])
      expect(organizationImageUrl(url)).toBeNull();
  });
});
