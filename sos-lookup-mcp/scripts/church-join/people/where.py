# Does each site say it is in Colorado? Its own pages, read as text, must print its town, a Colorado ZIP code or address, or the telephone number on file.
import json,re,os,html,urllib.request,ssl,concurrent.futures as cf,collections
import os; S=os.environ['CHURCH_DATA'].rstrip('/')+'/'; D=S+'ppl/'
R=json.load(open(D+'site-people.json')); site={}
for i in(1,2): site.update(json.load(open(D+f'o{i}.json')))
W=json.load(open(D+'where.json')) if os.path.exists(D+'where.json') else {}
def get(u):
    try:
        r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'org-directory/1'}),timeout=20); return r.read(3000000).decode('utf8','replace')
    except Exception: return ''
def one(u):
    v=site[u]; ps=v['pages']; pick=ps[:1]+[p for p in ps if re.search(r'(?i)contact|visit|about|location|welcome|staff',p)][:4]
    co=set(); tx=' '.join(l for p in v['people'] for l in p['lines']+[p['section'],p['title']])+' '.join(s['text'] for s in v['said'])
    for p in [None]+list(dict.fromkeys(pick)):
        if p: tx=html.unescape(re.sub(r'<[^>]+>',' ',re.sub(r'<style[\s\S]*?</style>',' ',get(p))))
        co|={m for m in re.findall(r'\b(?:CO|Colorado|Colo\.?),?\s+(8[01]\d{3})\b',tx)}
        co|={'phone '+m for m in re.findall(r'\b(303|719|970|720|983)\)?[-. ]{1,2}\d{3}[-. ]\d{4}',tx)}
        if re.search(r'\bColorado\b',tx): co.add('Colorado')
        if any(c.isdigit() for c in co): break
    return u,sorted(co)[:8]
todo=[u for u,p in R.items() if p and u not in W]
with cf.ThreadPoolExecutor(20) as X:
    for u,c in X.map(one,todo): W[u]=c
json.dump(W,open(D+'where.json','w')); print(len(W),'no sign of Colorado',sum(not c for c in W.values()),[u for u,c in W.items() if not c][:40])
