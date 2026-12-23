import { expect, it } from 'vitest';
import { contactOptions } from '../../../sos-lookup-mcp/src/profile/contact-options.js';
import type { Dossier } from '../../../sos-lookup-mcp/src/profile/organization-research.js';

const name = 'Community Works';
const people = ['Executive Director','Engagement and Communications Manager','Program Director'].map((role,i) =>
  ({role, name:['Jordan Lee','Jo Diaz','Alex Jin'][i],organization:name,refs:['directory']}));
const channels = people.map((p,i) => ({organization:name,name:p.name,refs:p.refs,email:'work'+i+'@example.org'}));
const office = {organization:name,phone:'303-555-1212',refs:['directory']};
const sample:Parameters<typeof contactOptions>[0] = {
  purpose:'Registration', resolved:true, related:[], people, channels:[...channels,office],
  sources:[{id:'directory',url:'https://example.org/staff',label:'Staff',observedAt:new Date().toISOString(),method:'Official website',outcome:'ok'}],
};
it('ranks published responsibilities by purpose, with no office or related fallback',()=>{
  for (const [purpose,index] of [['Identity',0],['Partnership',1],['Program fit',2]] as const) {
    const {primary,offices}=contactOptions({...sample,purpose});
    expect(primary).toMatchObject({name:people[index].name,role:people[index].role,email:channels[index].email,canInvite:true});
    expect(primary?.phone).toBeUndefined();
    expect(offices).toEqual([office]);
  }
  const legacy:Dossier['recommendation']={...office,role:'Organization office',why:'Office',ask:'Who?'};
  expect(contactOptions({...sample,channels:[office],recommendation:legacy}).primary).toBeUndefined();
  expect(contactOptions({...sample,related:[name]}).primary).toBeUndefined();
  expect(contactOptions({...sample,resolved:false}).primary).toBeUndefined();
});
it('rejects copied and unattested links and does not invite from a stale or indexed channel',()=>{
  const shared=channels.map(c=>({...c,email:'shared@example.org',linkedin:'https://linkedin.com/in/other/'}));
  expect(contactOptions({...sample,channels:shared}).primary).toBeUndefined();
  expect(contactOptions({...sample,channels:channels.map(c=>({...c,refs:['other']}))}).primary).toBeUndefined();
  expect(contactOptions({...sample,sources:sample.sources.map(s=>({...s,method:'Brave Search'}))}).primary?.canInvite).toBe(false);
  expect(contactOptions(sample, Date.now()+31*86400000).primary?.canInvite).toBe(false);
});
