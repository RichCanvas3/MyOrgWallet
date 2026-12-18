# The latest e-filed Form 990, 990-EZ or 990-PF of each organization: who it lists as officers, directors, trustees and key employees.
import zipfile_deflate64
import csv,io,json,sys,zipfile,urllib.request,concurrent.futures as cf,xml.etree.ElementTree as ET,collections,re
import os; S=os.environ['CHURCH_DATA'].rstrip('/')+'/'
b=json.load(open(S+'church/built4.json')); E={p['fields']['ein']:p['id'] for p in b['profiles'] if p['fields'].get('ein')}
best={}
for y in (2024,2025,2026):
    for r in csv.DictReader(open(S+f'ppl/irs/index_{y}.csv',encoding='utf8',errors='replace')):
        e=r['EIN'].zfill(9)
        if e in E and r['RETURN_TYPE'] in('990','990EZ','990PF'):
            k=(r['TAX_PERIOD'],r['OBJECT_ID'])
            if e not in best or k>best[e][0]: best[e]=(k,r['XML_BATCH_ID'],r['RETURN_TYPE'],y)
print('eins',len(E),'with a filing',len(best)); by=collections.defaultdict(list)
for e,(k,z,t,y) in best.items(): by[(y,z[:-3]+z[-3:].upper())].append((e,k[1],k[0],t))
class R(io.RawIOBase):
    def __init__(s,u):
        s.u=u; s.p=0; q=urllib.request.Request(u,method='HEAD',headers={'User-Agent':'org-directory/1'}); s.n=int(urllib.request.urlopen(q,timeout=60).headers['Content-Length'])
    def seekable(s): return True
    def readable(s): return True
    def tell(s): return s.p
    def seek(s,o,w=0): s.p=o if w==0 else s.p+o if w==1 else s.n+o; return s.p
    def readinto(s,b):
        if s.p>=s.n or not len(b): return 0
        e=min(s.n,s.p+len(b))-1
        for t in range(4):
            try:
                d=urllib.request.urlopen(urllib.request.Request(s.u,headers={'User-Agent':'org-directory/1','Range':f'bytes={s.p}-{e}'}),timeout=90).read(); break
            except Exception:
                if t==3: raise
        b[:len(d)]=d; s.p+=len(d); return len(d)
L=lambda t:t.rsplit('}',1)[-1]
def txt(n,*ks):
    for c in n.iter():
        if L(c.tag) in ks and (c.text or '').strip(): return c.text.strip()
    return ''
def one(k):
    y,z=k; out={}; miss=0; u=f'https://apps.irs.gov/pub/epostcard/990/xml/{y}/{z}.zip'
    try: Z=zipfile.ZipFile(io.BufferedReader(R(u),1<<20))
    except Exception as x: return k,out,str(x)[:80]
    names={n.rsplit('/',1)[-1]:(Z,n) for n in Z.namelist()}
    if any(o+'_public.xml' not in names for _,o,_,_ in by[k]):
        for x in 'ABCD':
            if z[:-1]+x==z: continue
            try: Z2=zipfile.ZipFile(io.BufferedReader(R(u[:-5]+x+'.zip'),1<<20))
            except Exception: continue
            for n in Z2.namelist(): names.setdefault(n.rsplit('/',1)[-1],(Z2,n))
    for e,o,per,t in by[k]:
        n=names.get(o+'_public.xml')
        if not n: miss+=1; continue
        try: X=ET.fromstring(n[0].read(n[1]))
        except Exception as x: miss+=1; err=str(x); continue
        ps=[]
        for g in X.iter():
            if L(g.tag) in('Form990PartVIISectionAGrp','OfficerDirectorTrusteeEmplGrp','OfficerDirTrstKeyEmplGrp','OfficerDirTrstKeyEmplInfoGrp'):
                if L(g.tag)=='OfficerDirTrstKeyEmplInfoGrp': continue
                n2=txt(g,'PersonNm'); 
                if n2: ps.append({'name':n2,'role':txt(g,'TitleTxt'),'hours':txt(g,'AverageHoursPerWeekRt','AverageHrsPerWkDevotedToPosRt'),'former':bool(txt(g,'FormerOfcrDirectorTrusteeInd'))})
        out[e]={'id':E[e],'period':per,'form':t,'object':o,'people':ps}
    return k,out,f'missing {miss}' if miss else ''
res={}
with cf.ThreadPoolExecutor(6) as X:
    for k,o,m in X.map(one,list(by)):
        res.update(o); print(k,len(by[k]),len(o),m,flush=True); json.dump(res,open(S+'ppl/irs990.json','w'))
print('done',len(res),sum(len(v['people']) for v in res.values()),sum(bool(v['people']) for v in res.values()))
