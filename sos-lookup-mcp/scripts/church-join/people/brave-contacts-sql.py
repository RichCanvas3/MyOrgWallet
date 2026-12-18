# SQL that adds the email and social profiles contacts.py found, with the page each was found on, to people who have none yet.
# Usage: python3 -I csql.py <c-all.jsonl> <out.sql>
import json, sys, collections
import re, unicodedata
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9 ]", ' ', unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower())).strip()
PRE = re.compile(r"^(?:(?:the|very|most|rt|rev|revd|reverend|dr|fr|father|pastor|pastora|pr|bishop|deacon|dcn|msgr|mr|mrs|ms|elder|minister|apostle|sr|br)\.?\s+)+", re.I)
SUF = re.compile(r",?\s+(?:ph\.?d|m\.?div|d\.?min|th\.?[md]|jr|sr|ii|iii|iv)\b\.?.*$", re.I)
parts = lambda n: [w for w in norm(SUF.sub('', PRE.sub('', (n or '').strip()))).split() if len(w) > 1]
def clean(kind, url):
    path = re.sub(r'^https?://[^/]+', '', url if 'profile.php' in url else url.split('?')[0]).rstrip('/')
    return {'facebook': 'https://www.facebook.com', 'instagram': 'https://www.instagram.com', 'x': 'https://x.com'}[kind] + path
rows = [json.loads(l) for l in open(sys.argv[1])]
# The rules contacts.py now applies, for results taken before it applied them.
for r in rows:
    w = parts(r['name']); first, last = w[0], w[-1]
    mine = lambda e: (lambda loc: (len(first) > 2 and first in loc) or loc.startswith(first[0] + last) or loc in (last + first[0], first + last[0]))(re.sub(r'[^a-z]', '', e.split('@')[0]))
    ok = {e: u for e, u in r['emails'].items() if mine(e)}
    r['pick'].pop('email', None)
    if len(ok) == 1: r['pick']['email'] = next(iter(ok.items()))
    for k in ('facebook', 'instagram', 'x'):
        if k in r['pick']:
            urls = {clean(k, u) for u in r['social'][k].values()}
            if len(urls) == 1: r['pick'][k] = (next(iter(urls)), next(iter(r['social'][k].values())))
            else: r['pick'].pop(k)
owners = collections.Counter(v[0] for r in rows for v in r['pick'].values())
q = lambda s: "'" + s.replace("'", "''") + "'"
sql, n = [], collections.Counter()
for r in rows:
    for k, (value, page) in r['pick'].items():
        if owners[value] > 1: continue
        col = ", email = " + q(value) if k == 'email' else ''
        sql.append(f"UPDATE directory_people SET details = json_set(details, '$.{k}', {q(value)}, '$.from.{k}', {q(page)}){col}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = {q(r['person'])} AND json_extract(details, '$.{k}') IS NULL;")
        n[k] += 1
open(sys.argv[2], 'w').write('\n'.join(sql) + '\n'); print(dict(n))
