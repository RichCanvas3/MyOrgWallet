# Sites that print an address in another state and nothing of Colorado: the wrong church's website is on the record.
import json,re,os,html,urllib.request,concurrent.futures as cf,collections
import os; S=os.environ['CHURCH_DATA'].rstrip('/')+'/'; D=S+'ppl/'; site={}
for i in(1,2): site.update(json.load(open(D+f'o{i}.json')))
E=json.load(open(D+'elsewhere.json')) if os.path.exists(D+'elsewhere.json') else {}
ST='AL AK AZ AR CA CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split()
NM='Alabama Alaska Arizona Arkansas California Connecticut Delaware Florida Georgia Hawaii Idaho Illinois Indiana Iowa Kansas Kentucky Louisiana Maine Maryland Massachusetts Michigan Minnesota Mississippi Missouri Montana Nebraska Nevada Hampshire Jersey Mexico York Carolina Dakota Ohio Oklahoma Oregon Pennsylvania Island Tennessee Texas Utah Vermont Virginia Washington Wisconsin Wyoming'.split()
def one(u):
    v=site[u]; co=0; o=collections.Counter(); ps=[p for p in v['pages'] if not re.search('sgcaptcha',p)]
    for p in list(dict.fromkeys(ps[:1]+[p for p in ps if re.search(r'(?i)contact|visit|about|location|welcome|new',p)][:4])):
        try: h=urllib.request.urlopen(urllib.request.Request(p,headers={'User-Agent':'org-directory/1'}),timeout=20).read(3000000).decode('utf8','replace')
        except Exception: continue
        co+=len(re.findall(r'\bColorado\b|\bCO\b,?\s*8[01]\d{3}|\b8[01]\d{3}\b|\((?:303|719|970|720|983)\)|\b(?:303|719|970|720|983)[-. ]\d{3}',h)); tx=html.unescape(re.sub(r'<[^>]+>',' ',re.sub(r'<(script|style)[\s\S]*?</\1>',' ',h)))
        for m in re.findall(r'\b('+'|'.join(ST+NM)+r')\b\.?,?\s+(\d{5})(?:-\d{4})?\b',tx):
            if m[1][:2] not in('80','81'): o[m[0]+' '+m[1]]+=1
    return u,{'co':co,'other':o.most_common(3)}
todo=[u for u,v in site.items() if v['pages'] and u not in E]
with cf.ThreadPoolExecutor(20) as X:
    for u,r in X.map(one,todo): E[u]=r
json.dump(E,open(D+'elsewhere.json','w')); bad=[(u,r['other']) for u,r in E.items() if not r['co'] and r['other']]; print(len(E),'no Colorado at all',sum(not r['co'] for r in E.values()),'and elsewhere',len(bad)); print(bad[:60])
