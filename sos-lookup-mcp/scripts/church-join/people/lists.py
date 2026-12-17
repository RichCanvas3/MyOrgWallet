# Clergy that denominations name church by church, matched to the directory by website, telephone, street door, or name and town.
import json,re,html,glob,collections
import os; S=os.environ['CHURCH_DATA'].rstrip('/')+'/'; D=S+'ppl/den/'
b=json.load(open(S+'church/built4.json'))['profiles']
def tx(t):
    t=re.sub(r'<(script|style)[\s\S]*?</\1>',' ',t); return [v.strip() for v in html.unescape(re.sub(r'<[^>]+>','\n',t)).replace('\xa0',' ').split('\n') if v.strip()]
rd=lambda p:open(p,errors='replace').read(); rows=[]
dom=lambda u:re.sub(r'^https?://(www\.)?|^www\.','',(u or '').strip().lower()).split('/')[0]
# Archdiocese of Denver
for p in sorted(glob.glob(D+'arch/p-*.html')):
    t=rd(p); x=tx(t); j=[k for k,v in enumerate(x) if v.startswith('Back to dir')]; e=[k for k,v in enumerate(x) if v.startswith('© 20')]
    if not j or not e: continue
    x=[v for v in x[j[0]+1:e[0]]]; a=next((k for k,v in enumerate(x) if re.match(r'^\d+\w? .*[A-Za-z]',v) and k>3),None); z=next((v for v in x if re.fullmatch(r'8\d{4}(-\d+)?',v)),'')
    r=next((k for k,v in enumerate(x) if k>2 and re.search(r'(?i)pastor|vicar|deacon|administrator|rector|chaplain|bishop|residence|resident|director|president|assist',v)),None)
    if a is None or r is None or a<=r+0: continue
    role=x[r]; role='Deacon, retired' if 'Ret' in role and 'eacon' in role else role
    if re.search(r'(?i)resid|retired$|vicar for clergy',role) and 'Deacon' not in role: continue
    name=' '.join([re.sub(r'\s*\(Ret\.?\)','',x[0])]+x[1:3]); name=re.sub(r'^(?:Msgr\. Msgr\.)','Msgr.',name); ph=re.search(r'<img[^>]*src="(https://archden\.org/wp-content/uploads/[^"]+)"[^>]*class="[^"]*(?:clergy|abcfsl)',t)
    if not ph:
        m=[u for u in re.findall(r'src="(https://archden\.org/wp-content/uploads/[^"]+\.(?:jpe?g|png))"',t) if re.search(r'(?i)priest-photos|_crop|deacon|clergy|'+re.escape(x[2].split()[-1]),u)]; ph=m and m[0]
    else: ph=ph[1]
    if ph and re.search('avatar|placeholder|logo',ph): ph=''
    u=re.search(r'<link rel="canonical" href="([^"]+)"',t)
    for at in ([x[a-1]]): rows.append({'src':'archden','church':at,'street':x[a],'city':x[a+1],'zip':z,'url':u[1] if u else '','people':[{'name':name,'role':role,'photo':ph or ''}]})
# Presbyterian Church in America
for r in re.findall(r'<tr[^>]*>([\s\S]*?)</tr>',rd(D+'pcaco.html')):
    c=[html.unescape(re.sub(r'<[^>]+>|\s+',' ',v)).strip() for v in re.findall(r'<td[^>]*>([\s\S]*?)</td>',r)]
    if len(c)>=7 and c[2]=='CO' and c[-1]: rows.append({'src':'pca-list','church':c[0],'city':c[1],'phone':c[3],'web':c[5],'url':'https://presbyteryportal.pcanet.org/ac/directory','people':[{'name':re.sub(r'\s+',' ',c[-1]),'role':'Pastor'}]})
# Orthodox Presbyterian Church
t=rd(D+'opc.html')
for m in re.findall(r'<h3[^>]*>([\s\S]*?)</h3>([\s\S]*?)(?=<h3|$)',t):
    q=re.search(r'(?i)pastors?:?\s*</?[^>]*>?\s*([^<]+)',m[1]); rows.append({'src':'opc?','church':re.sub('<[^>]+>','',m[0]).strip(),'people':[],'raw':re.sub(r'\s+',' ',re.sub('<[^>]+>','|',m[1]))[:600]})
# United Church of Christ, Rocky Mountain Conference
x=tx(rd(D+'ucc.html')); cur=None
for i,v in enumerate(x):
    if re.match(r'^[A-Z][\w. ]+\s*[-–]\s*\S',v) and i+1<len(x) and (re.match(r'^\(|^[A-Z]{2}$|^\d{3}-',x[i+1])): cur={'src':'ucc-list','church':re.split(r'\s*[-–]\s*',v,maxsplit=1)[1],'city':re.split(r'\s*[-–]\s*',v)[0],'people':[],'url':'https://rmcucc.org/church-directory/'}; rows.append(cur); continue
    if not cur: continue
    if re.fullmatch(r'\d{3}-\d{3}-\d{4}',v): cur.setdefault('phone',v)
    if re.search(r', (?:CO|UT|WY) \d{5}',v): cur['addr']=v; cur['street']=v
    if v.startswith('www.') or v.startswith('http'): cur.setdefault('web',v)
    m=re.match(r'^((?:(?:Sr\.?|Senior|Assoc\.?|Associate|Interim|Co-?|Designated|Transitional|Settled|Lead|Bridge|Acting)\s*)*(?:Pastors?|Ministers?))\s*:\s*(.+)$',v) or (lambda k:k and (None,k[2],k[1]))(re.match(r'^((?:Rev\.|Pastor|Dr\.)[^,@:]+),\s*((?:\w+ )?(?:Pastor|Minister))',v))
    if m:
        role,n=(m[1],m[2]) if not m[0] is None and not isinstance(m,tuple) else (m[1],m[2])
        n=re.sub(r'\(.*?\)|,\s*$','',n).strip(); role=role.replace('Sr.','Senior').replace('Assoc.','Associate')
        if re.search(r'(?i)vacant|search|supply|tbd|none|@|\d',n): continue
        for y in re.split(r'\s*(?:/|;| and (?=Rev|Dr|Pastor))\s*',n): cur['people'].append({'name':y.strip(),'role':re.sub('s$','',role)})
# Orthodox Church in America
for p in glob.glob(D+'oca/*.html'):
    t=rd(p); x=tx(t)
    if 'Parish Contacts' not in x: continue
    i=x.index('Parish Contacts'); h=x.index('Deanery:')-4 if 'Deanery:' in x else i; k=next((n for n,v in enumerate(x) if v=='/' and x[n-1]=='Parishes'),None); a=next((v for v in x[:i] if re.search(r', CO 8\d{4}',v)),''); st=x[x.index('Address')+1] if 'Address' in x else ''
    ppl=[{'name':re.sub(r'^Dn\.','Deacon',re.sub(r'^(?:V\.|Archpriest) Rev','Rev',x[n])),'role':x[n+1]} for n in range(i,min(i+40,len(x)-1)) if re.match(r'(?:V\. |Very )?Rev\.|Dn\.|Fr\.|Archpriest|Archimandrite|Protodeacon|Igumen|Hieromonk|Mother|Abbess',x[n]) and re.search(r'(?i)rector|priest|deacon|pastor|administrator|attached|abbess|superior|in charge',x[n+1]) and len(x[n+1])<50]
    rows.append({'src':'oca-list','church':x[k+1] if k else '','city':a.split(',')[0],'street':st,'web':next((v for v in x[:i] if re.fullmatch(r'[\w.-]+\.(?:org|net|com|us|church)',v)),''),'url':'https://www.oca.org/parishes/'+p.split('/')[-1][:-5],'people':ppl})
M='https://mountainstatesmc.org/congregations/'
for c,t,w,ps in [('Living Light of Peace','Arvada','livinglightofpeace.org',[('Dwight Scull','Pastor'),('Rebecca Scull','Pastor')]),('First Mennonite Church','Denver','fmcdenver.org',[('Randy Spaulding','Pastor')]),('Glennon Heights Mennonite Church','Lakewood','glennonheightsmenno.org',[('Ryan Koch','Pastor')]),('Rocky Mountain Hmong Mennonite Church','Thornton','rmhmc.org',[('Chaiya Hadtasunsern','Pastor')]),('Beth-El Mennonite Church','Colorado Springs','',[('Jordan Farrell','Pastor'),('Hannah Martin','Associate Pastor of Children')]),('Boulder Mennonite Church','Boulder','bouldermennonite.org',[('Terry Zimmerly','Transitional Pastor')]),('Fort Collins Mennonite Fellowship','Fort Collins','fcmennonite.org',[('Steve Ramer','Pastor')]),('Emmanuel Mennonite Church','La Junta','',[('Derek Hutchinson','Pastor')])]: rows.append({'src':'mennonite-list','church':c,'city':t,'web':w,'url':M,'people':[{'name':n,'role':r} for n,r in ps]})
nk=lambda n:re.sub(r'\s+',' ',re.sub(r'\b(the|of|church|parish|catholic|presbyterian|in|at|a|and|inc|ucc|congregational|united|christ)\b',' ',re.sub(r'[^a-z0-9 ]',' ',re.sub(r'\bsaint\b','st',re.sub(r"['’.]",'',n.lower()))))).strip()
def door(s):
    w=[v for v in re.sub(r'[^A-Z0-9 ]',' ',(s or '').upper()).split() if not re.fullmatch(r'N|S|E|W|NORTH|SOUTH|EAST|WEST',v)]; return w[0]+' '+w[1] if len(w)>1 and w[0][0].isdigit() else ''
ph=lambda s:re.sub(r'\D','',s or '')[-10:]
bd=collections.defaultdict(list); bp=collections.defaultdict(list); bw=collections.defaultdict(list); bn=collections.defaultdict(list)
for p in b:
    f=p['fields']; c=p['community']
    if not p['from']: continue
    if f.get('street'): bd[door(f['street']),(f.get('city') or '').lower()].append(p); bd[door(f['street']),f.get('postalCode') or '-'].append(p)
    if ph(c.get('phone')): bp[ph(c['phone'])].append(p)
    if f.get('website'): bw[dom(f['website'])].append(p)
    bn[nk(f['name']),(f.get('city') or '').lower()].append(p)
out=[]; how=collections.Counter(); miss=[]
cath=lambda p:bool(re.search(r'(?i)\b(st|saint|our lady|holy|sacred|shrine|cathedral|catholic|spirit|good shepherd|all souls|risen|light of|queen|notre|nativity|church of|christ|guardian|immaculate|blessed|assumption|ascension|presentation|annunciation|transfiguration|most precious|mother|john|mary|spirit|school)\b',p['fields']['name'])) and not re.search(r'(?i)lutheran|methodist|episcopal|baptist|orthodox|school|academy|foundation|child|anglican|knights|presbyter',p['fields']['name'])
for r in rows:
    if not r['people']: continue
    if r['src']=='archden':
        m=re.match(r'Appointed \w+ at (.+?) in ([A-Z][\w ]+?)(?: and| ?,|$)',r['church'])
        if m: r['church'],r['city'],r['street']=m[1],m[2],''
        r['church']=re.sub(r'\s*\([^)]*\)|\s+-\s+[A-Z][\w ]+$|,.*$|\bParish\b.*$','',r['church']).strip()
        if re.search(r'(?i)effective|retired|^appointed|hospital|medical',r['church']): r['church']=''
    c=(r.get('city') or '').lower(); got=[]
    for l,w in((bw.get(dom(r.get('web') or '-'),[]),'website'),(bp.get(ph(r.get('phone')) or '-',[]),'telephone'),((bd.get((door(r.get('street')),c),[]) or bd.get((door(r.get('street')),r.get('zip') or '-'),[])) if door(r.get('street')) else [],'street'),(bn.get((nk(r['church']),c),[]),'name and town')):
        l=[p for p in l if r['src']!='archden' or cath(p)]
        if l and len({p['id'] for p in l})<=4: got=sorted(l,key=lambda p:-len(p['community']['sources'])); how[r['src'],w]+=1; break
    if not got and r['src']=='archden' and r['church']:
        w={x for x in nk(r['church']).split() if x!='st'}
        l=[p for p in b if p['from'] and w and (p['fields'].get('city') or '').lower()==c and cath(p) and w<=set(nk(p['fields']['name']).split())]
        if l: got=sorted(l,key=lambda p:-len(p['community']['sources'])); how['archden','words of the name']+=1
    if got: out.append({**r,'id':got[0]['id'],'to':got[0]['fields']['name']})
    else: miss.append((r['src'],r['church'],r.get('city'),r.get('street')))
json.dump(out,open(S+'ppl/lists.json','w')); print(len(rows),len(out),dict(how)); print('people',sum(len(r['people']) for r in out)); print('missed',len(miss),sorted(set(miss),key=str)[:50])
print([ (r['church'],r['raw']) for r in rows if r['src']=='opc?'][:2])
import random; random.seed(2)
for r in random.sample(out,18): print(r['src'],r['church'],'=>',r['to'],[(p['name'],p['role'],bool(p.get('photo'))) for p in r['people']])
