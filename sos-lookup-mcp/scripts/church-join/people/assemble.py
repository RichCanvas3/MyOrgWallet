# Puts everyone found onto their organization, with who names them, and looks at each portrait: kept only when exactly one face is in it.
import json,re,collections,sys
import os; S=os.environ['CHURCH_DATA'].rstrip('/')+'/'; D=S+'ppl/'; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); import people as P
j=json.load(open(S+'church/joined-people.json')); b=P.b; R=json.load(open(D+'site-people.json')); W=json.load(open(D+'where.json')); L=json.load(open(D+'lists.json')); faces=json.load(open(D+'faces.json')) if P.os.path.exists(D+'faces.json') else {}
cand={c['crowdChurchId']:c for c in j['candidates']}; prof={p['id']:p for p in b['profiles']}; by=collections.defaultdict(list); dom=P.dom
for p in b['profiles']:
    if p['from'] and p['fields'].get('website'): by[dom(p['fields']['website'])].append(p)
TONGUE=re.compile(r'iglesia|templo|ministerio|korean|chinese|vietnamese|espa|hispan|ethiop|school|preschool|daycare|youth|academy|cemetery|foundation',re.I)
SHELTER=re.compile(r'shelter|safe ?house|domestic|crisis|trafficking|women.s home|recovery|transitional|safe haven|battered|runaway|homeless|refugee|maternity|safe shelter',re.I)
BODY=re.compile(r'(^|\.)(nazarene|ag|umc|elca|lcms|pcusa|sbc|episcopalchurch|ucc|efca|uua|pcanet|opc|rca|crcna|foursquare|vineyardusa|adventist|cofchrist|archden|diopueblo|diocs|episcopalcolorado|coloradobaptists|rmselca|mtnskyumc|iafcj|apostolicassembly|upci|cogic|churchofgod|calvarycca|acts29|jw|lds|churchofjesuschrist|salvationarmy\w*|abcrm|dwtx|ymca|redrockschurch)\.(org|net|com|church)$')
add=collections.defaultdict(list); n=collections.Counter(); wrong=[]
def put(pid,x):
    p=prof.get(pid)
    if not p or not p['from'] or p['from'][0] not in cand: n['no record']+=1; return
    add[pid].append(x); n[x['from']]+=1
for u,ps in R.items():
    if not ps: continue
    w=W.get(u) or []; hosts=by.get(dom(u),[])
    if not hosts: n['site not matched']+=1; continue
    towns={(h['fields'].get('city') or '') for h in hosts}
    if not any(c[0].isdigit() or c.startswith('phone') for c in w):
        tx=' '.join(l for q in P.site[u]['people'] for l in q['lines']+[q['title'],q['section']])+' '.join(s['text'] for s in P.site[u]['said'])
        if not ('Colorado' in w and any(t and t in tx for t in towns)): wrong.append((u,[h['fields']['name'] for h in hosts][:2],w,len(ps))); n['site of another place, or unclear']+=1; continue
    if BODY.search(dom(u)): n['a shared site']+=1; continue
    if len(hosts)>3:
        # One organization with many locations: its people go on the organization itself when the directory has it.
        par=collections.Counter(r['target'] for h in hosts for r in h['relations'] if r['kind']=='site-of'); same=[h for h in hosts if P.norm(h['fields']['name']).split()[:2]==P.norm(hosts[0]['fields']['name']).split()[:2]]
        if not par or par.most_common(1)[0][1]<len(hosts)*.5: n['a site many share']+=1; continue
        kids=[h for h in hosts if any(r['target']==par.most_common(1)[0][0] for r in h['relations'])]
    else: kids=hosts
    path=re.sub(r'^https?://[^/]+/?','',u).rstrip('/')
    exact=[h for h in kids if path and re.sub(r'^https?://[^/]+/?','',h['fields']['website']).rstrip('/')==path]
    h=max(exact or kids,key=lambda p:(not TONGUE.search(p['fields']['name']),len(p['community']['sources']),-len(p['fields']['name'])))
    for x in ps: put(h['id'],{'name':x['name'],'role':re.sub(r'(?i)\b(pastor|elder|minister|director|leader|founder|deacon)s\b',r'\1',x['role']) if re.search(r'&| and ',x['name']) else x['role'],'url':x['url'],'duties':x['duties'],'imageUrl':x['photo'],'from':'site-read'})
for r in L:
    for x in r['people']: put(r['id'],{'name':x['name'],'role':x['role'],'url':r['url'],'imageUrl':x.get('photo') or '','from':r['src']})
import datetime
shel={p['id'] for p in b['profiles'] if SHELTER.search(p['fields']['name'])}
for e,v in P.irs.items():
    if v['id'] in shel: continue
    y=v['period']; when=datetime.date(int(y[:4]),int(y[4:]),1).strftime('%B %Y')
    if int(y[:4])<2022: continue
    seen=set()
    for x in v['people']:
        nm=re.sub(r'\s+',' ',x['name']).strip()
        if x['former'] or P.ORG.search(nm) or len(nm.split())<2 or len(nm.split())>5 or re.search(r'\d|[/&]',nm) or P.norm(nm) in seen: continue
        seen.add(P.norm(nm)); t=re.sub(r'\s+',' ',x['role']).strip(); t=t.title() if t.isupper() and len(t)>4 else t
        t=re.sub(r'(?i)^dir\.?$','Director',t); t=re.sub(r'(?i)^(?:sec|secy)\.?$','Secretary',t); t=re.sub(r'(?i)^(?:treas)\.?$','Treasurer',t); t=re.sub(r'(?i)^(?:pres)\.?$','President',t); t=re.sub(r'\b(Ceo|Cfo|Coo)\b',lambda m:m[0].upper(),t)
        if re.search(r'(?i)\b(?:former|past|thru|until|resigned|deceased|ended|termed|left)\b|\d',t): continue
        try: hrs=float(x['hours'])
        except Exception: hrs=0
        note='In the filing for the year ending '+when+((f', {hrs:g} hour'+('' if hrs==1 else 's')+' a week') if hrs else '')
        put(v['id'],{'name':nm,'role':t or 'Officer or director','url':'https://projects.propublica.org/nonprofits/organizations/'+str(int(e)),'from':'irs-990','note':note,'board':bool(re.search(r'(?i)\b(?:board|trustee|director|chair\w*|president|secretary|treasurer|member)\b',t)) and not re.search(r'(?i)exec\w*\.? di|(?:sr|senior)\.? director|vice president \w|ministr\w* director|director of|program director|assistant|ceo|cfo|coo|pastor',t)})
# The registered agent, where nobody else is named. Somebody who is agent for several organizations is their lawyer or accountant.
many=collections.Counter(P.norm(a) for a in P.ag.values() if a)
for pid,r in P.reg.items():
    a=P.ag.get(r['number']) or ''
    if pid in add or pid in shel or not a or many[P.norm(a)]>2 or P.ORG.search(a) or not 2<=len(a.split())<=5 or re.search(r'\d|[/&]',a): continue
    if 'ood' not in r['status']: continue
    w=[P.norm(x).strip('.,') for x in P.bare(a).split()]
    if not P.first[w[0]] : n['agent not clearly a person']+=1; continue
    put(pid,{'name':a,'role':'Registered agent','url':'','from':'co-register','note':'Receives legal mail for the organization. Not always somebody who serves there.'})
# Portraits
older=[l for c in j['candidates'] for l in c.get('leadership') or [] if l.get('imageUrl','').startswith('https://')]
urls={x['imageUrl'] for v in add.values() for x in v if x.get('imageUrl')}|{l['imageUrl'] for l in older}; json.dump(sorted(urls),open(D+'photos.json','w'))
for l in older:
    if faces.get(l['imageUrl'],0)>1: l.pop('imageUrl'); n['older picture with several people']+=1
for v in add.values():
    for x in v:
        if x.get('imageUrl') and (faces.get(x['imageUrl'])!=1 or P.re.search(r'(?i)\b(?:student|intern|junior|teen)\b',x['role'])): x.pop('imageUrl'); n['picture not of one person']+=1
for pid,v in add.items():
    c=cand[prof[pid]['from'][0]]; c['leadership']=[*(c.get('leadership') or []),*[{k:z for k,z in x.items() if z not in('',None)} for x in v]]
j['candidates']=[c for c in j['candidates'] if c['preferredName'].lower()!='protect our winters']
json.dump(j,open(S+'church/joined-found.json','w')); print(dict(n)); print('organizations',len(add),'pictures',len(urls)); json.dump(wrong,open(D+'wrong.json','w')); print('wrong or unclear',len(wrong),wrong[:25])
