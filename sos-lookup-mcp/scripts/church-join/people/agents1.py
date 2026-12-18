import json,re,collections
import os; S=os.environ['CHURCH_DATA'].rstrip('/')+'/'
b=json.load(open(S+'church/built4.json'))['profiles']; R=json.load(open(S+'val/co-register.json'))
def k(n,c=''):
    n=re.sub(r"['’.]",'',(n or '').upper()); n=re.sub(r',? (DISSOLVED|DELINQUENT|COLORADO AUTHORITY|WITHDRAWN|MERGED|CONVERTED)\b.*$','',n); n=re.sub(r'[^A-Z0-9]+',' ',n)
    n=re.sub(r'\b(INC|INCORPORATED|LLC|LTD|CORP|CORPORATION|NONPROFIT|A COLORADO|THE|OF|IN|AT|AND|A)\b',' ',n); n=re.sub(r'\bSAINT\b','ST',n); n=re.sub(r'\b1ST\b','FIRST',n)
    c=re.sub(r'[^A-Z]+',' ',(c or '').upper()).strip()
    if c: n=re.sub(r' '+re.escape(c)+r'( CO| COLORADO)?\s*$','',' '+n+' ')
    return re.sub(r'\s+',' ',n).strip()
live=[r for r in R if re.search('good standing|delinquent|exists',r['status'] or '',re.I)]
import itertools
by=collections.defaultdict(list); bye=collections.defaultdict(list); full=collections.defaultdict(list)
for r in live:
    by[(k(r['name'],r['city']),(r['city'] or '').upper())].append(r); full[k(r['name'])].append(r)
    if r.get('ein'): bye[r['ein']].append(r)
out={}; how=collections.Counter(); plain=re.compile(r'^(FIRST|GRACE|FAITH|CALVARY|TRINITY|CHURCH|CHRIST|NEW LIFE|COMMUNITY|HOPE)\b')
for p in b:
    f=p['fields']; c=(f.get('city') or '').upper().replace('Ñ','N'); n=f['name']; h=None
    for r,w in((bye.get(f.get('ein') or '-',[]),'EIN'),(by.get((k(n,c),c),[]) if c else [],'name and town'),(full.get(k(n),[]),'the only one of that name')):
        g=[x for x in r if 'ood' in x['status']] or r
        if len(g)==1 and (w!='the only one of that name' or len(k(n).split())>=3 and (not g[0]['city'] or not c or g[0]['city'].upper()==c)): h=(g[0],w); break
    if h: out[p['id']]={'number':h[0]['number'],'name':h[0]['name'],'status':h[0]['status'],'how':h[1]}; how[h[1]]+=1
print(len(out),how); json.dump(out,open(S+'ppl/register.json','w'))
n=sorted({v['number'] for v in out.values()}); print(len(n))
for i in range(0,len(n),400): open(S+f'ppl/q/{i//400:03d}.sql','w').write("SELECT entity_id AS i, agent AS a, status AS s FROM entities WHERE state='CO' AND entity_id IN (%s)"%','.join("'%s'"%x for x in n[i:i+400]))
