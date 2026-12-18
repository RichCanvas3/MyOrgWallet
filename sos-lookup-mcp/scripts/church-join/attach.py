# Puts the leaders read from church sites, and the Southern Baptist list, onto the joined records.
import json,re,glob,collections,html,unicodedata
S=__import__('os').environ['CHURCH_DATA'] + '/'
j=json.load(open(S+'church/joined.json')); b=json.load(open(S+'church/built3.json')); L=json.load(open(S+'church/leaders.json'))
cand={c['crowdChurchId']:c for c in j['candidates']}; has={a['profile'] for p in b['people'] for a in p['at']}
by=collections.defaultdict(list); dom=lambda u:re.sub(r'^https?://(www\.)?','',u.lower()).split('/')[0]
for p in b['profiles']:
    if p['from'] and p['fields'].get('website'): by[dom(p['fields']['website'])].append(p)
sites=collections.defaultdict(set); TONGUE=re.compile(r'iglesia|templo|ministerio|korean|chinese|vietnamese|espa|hispan|ethiop|school|preschool|daycare|youth',re.I)
TITLE=re.compile(r'(?i)\b(?:pastor[a]?|pastors|ministers?|ministro|reverend|rector|vicar|priest|chaplain|rabbi|imam|cantor|bishop|apostle|prophet(?:ess)?|evangelist|elders?|deacons?|deaconess|diácono|trustee|warden|clerk|treasurer|president|chair|chairman|chairwoman|chairperson|moderator|overseer|directors?|director[a]|administrators?|assistant|secretary|managers?|coordinators?|coordinator|superintendent|organist|pianist|choirmaster|leaders?|bookkeeper|custodian|principal|board member|member at large|founders?|abbot|abbess|prioress|monk|teacher|liaison|specialist|accountant|engineer|technician|officer|head|lama|roshi|sensei|guiding teacher|sexton|musician|associate|staff)\b')
HEAD=re.compile(r'^(?:watch|stay|latest|speaker|informes?|teachings?|multi|see|view|find|follow|connect|discover|explore|special|weekly|daily|recent|current|past|next|previous|all|every|this|that|these|what|when|where|who|why|how|in|on|at|for|with|and|or|not|no|yes|you|we|they|he|she|it|is|are|be|was|live|online|digital|virtual|free|full|part|time|times|job|jobs|career|careers|open|position|positions|privacy|terms|cookie|copyright|sermon|sermons|series|message|messages|blog|podcast|video|photo|gallery|nuestr[oa]s?|horarios?|servicios?|eventos|noticias|inicio)$',re.I)
for u,d in L.items():
    for x in d['people']: sites[x['name'].lower()].add(dom(u))
# One name on many unrelated sites is a template, a hymn writer or a heading.
often={n for n,s in sites.items() if len(s)>3}; n=0; orgs=0; drop=collections.Counter(); sample=[]
ROLEWORD=re.compile(r'^(?:pastor|elder|deacon|director|minister|secretary|treasurer|chair|president|worship|music|assistant|manager|coordinator|administrator|bookkeeper|organist|clerk|trustee|senior|associate|lead|executive|children|youth|family)s?$',re.I)
k=0
for u,d in L.items():
    ps=by.get(dom(u))
    if not ps or any(p['id'] in has for p in ps): continue
    # A denomination's own site, or one many share, names the denomination's officers.
    if len(ps)>3 or re.search(r'(^|\.)(nazarene|ag|umc|elca|lcms|pcusa|sbc|episcopalchurch|ucc|efca|uua|pcanet|opc|rca|crcna|foursquare|vineyardusa|adventist|cofchrist|archden|diopueblo|diocs|episcopalcolorado|coloradobaptists|rmselca|mtnskyumc|iafcj|apostolicassembly|upci|cogic|churchofgod|calvarycca|acts29|jw|lds|churchofjesuschrist|salvationarmy\w*|abcrm)\.(org|net|com|church)$',dom(u)): drop['a shared site']+=1; continue
    good=[]
    for x in d['people']:
        w=x['name'].split()
        if x['name'].lower() in often: drop['many sites']+=1; continue
        if any(ROLEWORD.match(t.strip('.,')) for t in (w if not re.match(r'(?i)pastor|elder|deacon|minister',w[0]) else w[1:])): drop['title words']+=1; continue
        if any(HEAD.match(t.strip('.,:')) for t in re.split(r'[\s-]+',x['name'])): drop['a heading']+=1; continue
        if len(x['role'].split())>9 or x['role'].endswith('.') or re.match(r'(?i)^(?:(?:our|other|meet (?:the|our)|about (?:the|our)) )?(?:ministries|worship|music|pastors?\'? ?(?:page|corner)|leadership|discipleship|outreach|elders|deacons|board)$',x['role']): drop['not a title']+=1; continue
        if not TITLE.search(x['role']) or re.search(r'(?i)[!?]|\b(?:service|services|song|songs|about|through|page|contact us|welcome|click|word from|letter|message|search|opening|apply|hiring|needed|wanted)\b',x['role']) or re.search(r'&|\band\b',x['name']) and re.search(r'(?i)word|sacrament|friends|symbols',x['name']): drop['no title']+=1; continue
        x['role']=re.sub(r'(?i)^(?:meet )?(?:our|the) ','',x['role']).strip()
        if x['role'].lower()==x['name'].lower() or re.search(r'\b(19|20)\d\d\b',x['role']): drop['role']+=1; continue
        good.append(x)
    if not good: continue
    p=max(ps,key=lambda p:(not TONGUE.search(p['fields']['name']) or len(ps)==1,len(p['community']['sources']),-len(p['fields']['name']))); c=cand.get(p['from'][0])
    if not c: continue
    c['leadership']=[*(c.get('leadership') or []),*[{'name':x['name'],'role':x['role'],'url':x['url']} for x in good]]; n+=len(good); orgs+=1
    if not any(s.startswith('ow') for s in c['sourceRecordIds']):
        k+=1; i='ow%d'%k; j['sources'].append({'id':i,'dataset':'own-site','rawName':p['fields']['name'],'rawWebsite':u,'observedAt':'2026-12-17','sourceUrl':good[0]['url']}); c['sourceRecordIds'].append(i)
    sample.append((p['fields']['name'],[(x['name'],x['role']) for x in good[:4]]))
print('leaders',n,'at',orgs,'left out',dict(drop)); import random; random.seed(3); [print('  ',s) for s in random.sample(sample,min(25,len(sample)))]
# Southern Baptist Convention church pages: name, town, ZIP, telephone, website.
out=[]
for f in glob.glob(S+'val/den/p/*.html'):
    t=open(f,encoding='utf8',errors='replace').read(); x=html.unescape(re.sub(r'<[^>]+>','|',re.sub(r'<(script|style)[\s\S]*?</\1>',' ',t))); m=re.search(r'back to church search results([\s\S]*?)Thanks to our friends',x)
    if not m: continue
    l=[v.strip() for v in re.split(r'[|\n]+',m[1]) if v.strip()]; a=[v for v in l if re.search(r',\s*CO\s+8[01]\d{3}',v)]
    if not a: continue
    q=re.search(r'([^,]+),\s*CO\s+(8[01]\d{3})',a[0]); out.append({'name':l[0],'city':q[1].strip(),'zip':q[2],'phone':next((v for v in l if re.fullmatch(r'\d{3}-\d{3}-\d{4}',v)),''),'web':next((v for v in l if v.startswith('http')),''),'url':'https://churches.sbc.net/church/%s/'%f.split('/')[-1][:-5]})
print('baptist list in Colorado',len(out),out[:3]); json.dump(out,open(S+'val/sbc.json','w')); json.dump(j,open(S+'church/joined-people.json','w'))
