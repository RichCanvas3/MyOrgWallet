# From what was read to people: a real name, a title the page prints beside it or over the list, what it says they do, a portrait, and the page.
import json,re,collections,os,sys,unicodedata,html,glob
import os; S=os.environ['CHURCH_DATA'].rstrip('/')+'/'; D=S+'ppl/'
b=json.load(open(S+'church/built4.json')); site={}
for i in(1,2):
    if os.path.exists(D+f'o{i}.json'): site.update(json.load(open(D+f'o{i}.json')))
irs=json.load(open(D+'irs990.json')); ag=json.load(open(D+'agents.json')); reg=json.load(open(D+'register.json'))
dom=lambda u:re.sub(r'^https?://(www\.)?','',(u or '').lower()).split('/')[0]
PRE=re.compile(r"^(?:(?:the|very|most|right|rt|rev|revd|reverend|dr|fr|father|pastor|pastora|pr|bishop|archbishop|deacon|dcn|msgr|monsignor|mr|mrs|ms|miss|sr|sister|br|brother|rabbi|canon|elder|minister|mother|imam|cantor|apostle|prophet|prophetess|evangelist|chaplain|prof|hon|lt|col|maj|major|captain|capt|lead|senior|associate|assistant|executive|youth|worship|interim|founding|ps)\b\.?\s*)+",re.I)
SUF=re.compile(r",?\s+(?:ph\.?d|m\.?div|d\.?min|th\.?[md]|m\.?d|ed\.?d|j\.?d|esq|mba|msw|lcsw|m\.?a|m\.?s|b\.?a|rn|cpa|jr|sr|ii|iii|iv|lpc|lmft|sj|s\.j|o\.?p|ofm|osb|cfre|bcc)\b\.?.*$",re.I)
bare=lambda n:SUF.sub('',PRE.sub('',n.strip())).strip(' ,.')
norm=lambda s:unicodedata.normalize('NFD',s).encode('ascii','ignore').decode().lower()
first=collections.Counter(); last=collections.Counter()
def learn(n):
    w=[norm(x).strip(".,") for x in bare(n).split()]
    if 2<=len(w)<=4 and all(re.fullmatch(r"[a-z'-]+",x) for x in w): first[w[0]]+=1; last[w[-1]]+=1
for v in irs.values():
    for p in v['people']: learn(p['name'])
ORG=re.compile(r'\b(inc|llc|llp|pllc|p\.?c|ltd|corp\w*|company|co|church|iglesia|ministr\w*|services?|agents?|law|attorneys?|district|council|archdiocese|diocese|association|foundation|center|temple|chapel|fellowship|assembly|management|conference|school|congregation|group|trust|associates|solutions|advantage|parish|society|mission|house|board|treasurer|president|pastor|secretary|office|synod|presbytery|partners)\b',re.I)
for a in ag.values():
    if a and not ORG.search(a): learn(a)
for p in b['people']: learn(p['name'])
low=collections.Counter()
for v in site.values():
    for p in v['people']:
        for l in p['lines']: low.update(set(re.findall(r'\b[a-z]{3,}\b',l)))
STOP=set('church ministry ministries worship service services sunday jesus christ god lord holy bible gospel street avenue colorado denver springs community youth kids children women men group life prayer school camp calendar easter christmas advent lent mission campus north south east west lady sacred new office staff team care creative click here teaching elders deacons trustees cathedral ridge coming education region giving getting started pathway learn more about contact our meet your welcome home page request form registration upcoming events resources leadership council committee finance building grounds hospitality missions outreach small groups adult senior adults young high middle elementary preschool nursery sound media communications administrative manager secretary treasurer president chair board member members parish mass confession reconciliation baptism rite knights columbus altar servers religious synod diocese presbytery conference district national international global united american baptist lutheran catholic methodist presbyterian episcopal statement core values beliefs vision history story happy food pantry bank connection card newsletter privacy policy donate give watch live online sermons sermon join us visit plan day night morning evening week month year time times at in on with park lakewood aurora arvada boulder greeley loveland longmont littleton parker castle rock fort collins pueblo wheat thornton westminster brighton golden englewood centennial spirit trinity creek valley mountain hills plains city county state road center saints blessed virgin immaculate heart father son cross king'.split())
# Never a pastor of today: the Bible, saints and writers that church pages name.
FAMOUS=re.compile(r"\b(?:jesus|apostle paul|john the|king (?:james|david)|martin luther|john (?:calvin|wesley|paul ii|piper|knox|macarthur|owen)|charles (?:spurgeon|wesley|stanley)|c\.? ?s\.? lewis|billy graham|pope |francis chan|tim(?:othy)? keller|thomas aquinas|mother teresa|dietrich|rick warren|max lucado|andy stanley|david jeremiah|a\.? ?w\.? tozer|jonathan edwards|augustine of|francis of|ignatius|mary baker eddy|joseph smith|ellen white|dave ramsey|henri nouwen|r\.? ?c\.? sproul|craig groeschel|steven furtick|matt chandler|priscilla shirer|beth moore|joyce meyer|joel osteen|brigham|kirk cousins|oswald chambers)\b",re.I)
def person(n):
    n=re.sub(r'\s+',' ',n).strip(); x=bare(n)
    if FAMOUS.search(n) or re.search(r'\d|[@!?/:;]|\b(?:and|&|y)\b',x): return ''
    w=[t for t in re.split(r'\s+',x) if t]
    if not 2<=len(w)<=5: return ''
    k=[norm(t).strip(".,'\"“”()") for t in w]
    if any(t in STOP for t in k if t not in('holly','grace','heart','king','park','cross','parker','golden','young','small','day','rich','story','creek','hills','lent','christ')) : return ''
    real=[t for t in k if len(t)>1]
    if len(real)<2: return ''
    known=first[k[0]]>0 or (len(k)>1 and first[k[1]]>0 and len(k[0])<=2); kl=last[k[-1]]>0
    wordy=[t for t in real if low[t]>=2 and not first[t] and not last[t]]
    if wordy: return ''
    if known and (kl or low[k[-1]]<2): return x
    if not known and all(low[t]==0 for t in real): return x
    return ''
TITLE=re.compile(r"(?i)\b(?:pastor(?:a|al)?|pastors|co-?pastors?|ministers?|ministro|reverend|rector|vicar|priest|chaplain|rabbi|imam|cantor|bishop|apostle|prophet(?:ess)?|evangelist|elders?|deacons?|deaconess|diácono|anciano|trustee|warden|clerk|treasurer|president|presidente|chair|chairman|chairwoman|chairperson|co-?chair|moderator|overseer|directors?|directora?|administrators?|administrative assistant|office assistant|assistant|secretary|secretaria|tesorer[oa]|managers?|coordinators?|co-?ordinator|coordinadora?|superintendent|organist|pianist|accompanist|choirmaster|leaders?|líder|bookkeeper|custodian|sexton|principal|board member|council member|vestry member|member at large|founders?|co-?founder|abbot|abbess|prioress|prior|teacher|liaison|specialist|accountant|technician|officer|lama|roshi|sensei|musician|associate|ceo|cfo|coo|counselor|worship arts|steward|shepherd|catechist|facilitator|dean|parish nurse|receptionist|webmaster|librarian|historian|planter|communications|facilities)\b")
BADT=re.compile(r"(?i)[!?]|https?:|@|\b(?:click|read more|learn more|about|welcome|service times?|services|songs?|through|page|message|search|apply|hiring|needed|wanted|testimon|student of|scholarship|in memory|obituar|birthday|wedding|author of|guest speaker|speaker:|posted by|sermon|series|podcast|bible study|verse|chapter|lesson|join|visit|sign up|starts? at|am|pm|deceased|former|past|retired from|emeritus of|intern|interns|student leaders?|seminarian|will|part \d|\(?retired\)?|seeking|vacan\w+|endure|acolyte|confirmand|youth member|scout|sponsored|supported by|missionary to|report|news|letter|meeting|minutes|agenda|calendar|email|phone|call|contact)\b|\d{1,2}:\d{2}|\b(?:19|20)\d\d\b")
PLAINT=re.compile(r"(?i)^(?:our |the |meet (?:the|our) )?(?:ministries|worship|music|pastors?['’]?s? ?(?:page|corner|desk|blog)?|leadership|discipleship|outreach|elders|deacons|board|staff|leaders|directors|trustees|officers|pastoral staff|church staff|our team|leadership team|youth leaders|communications|facilities)$")
def title(l,name):
    l=re.sub(re.escape(name),'',l,flags=re.I); l=re.sub(r'\s+',' ',l); l=re.sub(r'^\s*(?:title|position|role)\s*:\s*','',l,flags=re.I)
    l=re.sub(r'\(?\b\(?\d{3}\)?[ .-]?\d{3}[ .-]\d{4}.*$','',l); l=re.split(r'\s[|•·]\s|\s{2,}|\sEmail\b|\s-\sext',l)[0]; l=re.sub(r"^[\s,|:–—\-•·*()]+|[\s,|:&–—\-•·*(]+$",'',l)
    if not 3<=len(l)<=90 or len(l.split())>11 or PLAINT.match(l) or BADT.search(l) or re.search(r'[.!?]\s+\S',re.sub(r'\b(?:Rev|Dr|Fr|Sr|Jr|St|Asst|Assoc|Admin|Dir)\.','',l)) or not TITLE.search(l): return ''
    if re.search(r"(?i)^(?:he|she|they|we|i|his|her|as|is|was|has|in|at|for|with|and)\b",l): return ''
    l=re.sub(r'(?i)^(?:meet )?(?:our|the) ','',l)
    if re.search(r':\s*\S+ \S+ \S+',l): return ''
    if l.count('(')!=l.count(')'): l=l.strip('()') if l.count('(')+l.count(')')==1 and not re.search(r'\w[()]\w| [()]|[()] ',l.strip('()')) else ''
    if any(not TITLE.search(g) and person(g) or re.match(r'(?i)(?:rev\.?|pastor|minister|elder|deacon)\s+\S+\s+\S+$',g) and person(g) for g in re.split(r'\s*(?:[,/;]|\s[–—-]\s)\s*',l)): return ''
    if l.isupper() and re.search(r'[A-Z]{5}',l): l=l.title().replace("'S","'s").replace(' Of ',' of ').replace(' And ',' and ').replace(' The ',' the ').replace(' For ',' for ')
    return l.rstrip('.')
GROUP=[(r'elders?(?: board| team)?|board of elders|ancianos|session','Elder'),(r'deacons?(?: board)?|board of deacons|diaconate|diáconos','Deacon'),(r'trustees|board of trustees','Trustee'),(r'vestry(?: members)?','Vestry member'),(r'(?:church |governing |executive )?board(?: of directors| members)?|directors','Board member'),(r'(?:church |parish |congregation(?:al)? )?council(?: members)?','Council member'),(r'parish finance council|finance council','Finance council member')]
def over(s):
    s=re.sub(r"(?i)^(?:(?:our|the|meet|current|\d{4}(?:-\d{2,4})?)\s+)+|[:\s]+$",'',s.strip())
    for r,t in GROUP:
        if re.fullmatch('(?i)'+r,s): return t
    return ''
DUTY=re.compile(r"(?i)\b(?:oversee|oversees|overseeing|leads?|leading|responsib\w+|serves? as|serving as|manages?|managing|coordinat\w+|directs?|directing|teach(?:es|ing)?|preach(?:es|ing)?|provides?|supports?|handles?|supervis\w+|organiz\w+|shepherd\w*|pastor(?:s|ing|ed)|in charge of|plans?|equips?|equipping|administer\w*|facilitat\w+|develops?|helps?|cares? for|assists?|runs|maintains?|joined (?:the|our)|has been (?:the|our|a|an|on|with|serving|pastor)|has served|ordained|became (?:the|our)|founded|planted|started (?:the|this))\b")
PRIV=re.compile(r"(?i)\b(?:degree|graduat\w+|universit\w+|colleges?|seminary|bachelor\w*|master\w*|licen[sc]\w+|credential\w*|resident\w*|previously|prior to|formerly|before (?:joining|coming|moving)|moved|mom|dad|mother|father|you|your|I|my|me|parent\w*|wife|husband|spouse|married|marri\w+|daughters?|sons?|kids|grand\w*|children (?:and|who|are|named)|\w+ children\b|family of|hobb\w+|enjoys?|free time|spare time|loves? (?:to|spending|hiking|the)|born|grew up|raised|native of|cancer|surgery|divorc\w+|addict\w+|alcohol\w*|prison|abus\w+|died|widow\w*|dog|dogs|cat|cats|golf\w*|fishing|hiking|skiing|coffee|favorite|birthday|salvation story|got saved|was saved|sexual\w*|depress\w+|lives in|resides?|home in)\b")
def duties(lines,name,others,bio=False):
    ks=[norm(t) for t in bare(name).split() if len(t)>2]; out=[]
    for l in lines:
        if len(l)<50: continue
        for s in re.split(r'(?<=[.!?])\s+(?=[A-Z“"])',re.sub(r'\b(Rev|Dr|Fr|Sr|Jr|St|Mr|Mrs|Ms)\.\s',r'\1~ ',l)):
            s=s.replace('~','.').strip(); n=norm(s)
            if not 30<=len(s)<=320 or not s[-1] in '.!”"' or not DUTY.search(s) or PRIV.search(s) or re.search(r'https?:|@|\d{3}[-.]\d{4}|[?]',s): continue
            if not (any(re.search(r'\b'+re.escape(k)+r'\b',n) for k in ks) or (bio or any(re.search(r'\b'+re.escape(k)+r'\b',norm(l)) for k in ks)) and re.match(r'(?i)(?:as (?:our|the|an?)|he|she|they|his|her|their|in (?:his|her|this)|responsible)\b',s)): continue
            if any(re.match(re.escape(o),n) for o in others if o not in ks): continue
            out.append(s)
            if sum(map(len,out))>380: break
        if sum(map(len,out))>380: break
    t=' '.join(dict.fromkeys(out)); return t[:600]
NOTPAGE=re.compile(r"(?i)(?:sermon|event|news|blog|article|story|stories|testimon|missionar|obituar|memorial|student|youth-group|scholarship|author|speaker|history|past-pastors|partners?/|retreat|conference)")
SAIDP=re.compile(r"\b((?:(?:Lead|Senior|Sr\.?|Associate|Assistant|Executive|Interim|Founding|Youth|Worship|Family|Co-)\s*)?Pastor|Rector|Rabbi|Vicar|Chaplain|Imam|Bishop)(?:\s+is|\s*[:,–-]|,? the)?\s+((?:(?:Rev|Dr|Fr)\.?\s+|Reverend\s+|Father\s+)*[A-Z][a-zà-ÿ'’]+(?:\s+[A-Z]\.)?\s+[A-Z][A-Za-zà-ÿ'’-]+)\b")
def read(u,v):
    got={}; keyof=lambda n:(lambda w:w[0]+' '+w[-1])([norm(t).strip('.') for t in bare(n).split()])
    alln={norm(bare(p['name']).split()[0]) for p in v['people'] if person(p['name'])}
    for p in sorted(v['people'],key=lambda p:('bio','people','other','home').index(p['kind'])):
        n=person(p['name']); pa=re.sub(r'^https?://[^/]+','',p['url'])
        if not n or NOTPAGE.search(pa) and p['kind']!='bio' or re.search(r'(?i)\b(?:students?|interns?|youth council|acolytes|missionar\w+|guest speakers?|former|past (?:pastors|presidents)|in memor\w+|history|seminarians?)\b',p['section']): continue
        lead=PRE.match(p['name']); own=p['name'] if re.match(r'(?i)\s*(?:\w+ )?(?:pastor|rabbi|bishop|elder|deacon|chaplain|imam|cantor|apostle|minister)\b',p['name']) else ''
        t=next((x for x in (title(l,p['name']) for l in p['lines'][:4]) if x),'')
        if not t and p['kind'] in('people','bio'): t=over(p['section'])
        if not t and own and p['kind'] in('people','bio','other'): t=(re.search(r'(?i)((?:(?:lead|senior|associate|assistant|executive|youth|worship|interim)\s+)?(?:pastor|rabbi|bishop|elder|deacon|chaplain|imam|cantor|apostle|minister))\b',p['name']) or ['',''])[1].title()
        k=keyof(n); o=got.get(k)
        if not t and not (o and p['kind']=='bio') and p['kind']!='bio': continue
        if p['kind']=='home' and not re.search(r'(?i)pastor|rector|rabbi|priest|minister|vicar|imam|director|president|founder|bishop|elder',t): continue
        d=duties(p['lines'],n,alln,p['kind']=='bio') if p['kind'] in('bio','people','other') else ''
        if o:
            o['role']=o['role'] or t; o['photo']=o['photo'] or p.get('photo',''); o['duties']=d if len(d)>len(o['duties']) else o['duties']
            if p['kind']=='people' and o['kind']=='bio' and t: o['role']=t
        else: got[k]={'name':re.sub(r'\s+',' ',SUF.sub('',re.sub(r'(?i)^(?:(?:mr|mrs|ms|miss|lead|senior|associate|assistant|executive|youth|worship|interim|founding|pastor|elder|deacon|minister|ps)\b\.?\s*)+','',p['name']))).strip(' ,'),'role':t,'photo':p.get('photo',''),'duties':d,'url':p['url'],'kind':p['kind']}
    got={k:x for k,x in got.items() if x['role']}
    if not any(re.search(r'(?i)pastor|rector|rabbi|priest|vicar|minister|imam',x['role']) for x in got.values()):
        c=collections.Counter(); w={}
        for s in v['said']:
            if NOTPAGE.search(re.sub(r'^https?://[^/]+','',s['url'])) or re.search(r'(?i)guest|former|sermon|speaker|founded by|in 19|message|\bwith pastor\b',s['text']): continue
            for m in SAIDP.finditer(s['text']):
                n=person(m[2])
                if n: c[keyof(n)]+=1; w.setdefault(keyof(n),(m[1].replace('Sr.','Senior').strip().title(),m[2],s['url']))
        for k,q in c.most_common(2):
            if k not in got and (q>=2 or re.search(r'(?i)staff|leader|pastor|about|contact',w[k][2])): got[k]={'name':re.sub(r'(?i)^(?:(?:rev|dr|fr)\.?\s+|reverend\s+|father\s+)+',lambda m:m[0],w[k][1]),'role':w[k][0],'photo':'','duties':'','url':w[k][2],'kind':'said'}
    return [x for x in got.values()]
if __name__=='__main__':
    R={u:read(u,v) for u,v in site.items()}
    names=collections.defaultdict(set)
    for u,ps in R.items():
        for p in ps: names[norm(bare(p['name']))].add(dom(u))
    R={u:[p for p in ps if len(names[norm(bare(p['name']))])<=3] for u,ps in R.items()}
    json.dump(R,open(D+'site-people.json','w')); A=[p for ps in R.values() for p in ps]
    print('sites read',len(site),'with pages',sum(bool(v['pages']) for v in site.values()),'with people',sum(map(bool,R.values())),'people',len(A),'photo',sum(bool(p['photo']) for p in A),'duties',sum(bool(p['duties']) for p in A),collections.Counter(p['kind'] for p in A))
