# SQL that gives each pastor the one LinkedIn profile the search found for them; a profile found for two people goes to neither.
# Usage: python3 -I sql.py <all.jsonl> <out.sql>
import json, sys, collections
import re, unicodedata
STATES = 'alabama alaska arizona arkansas california connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming'.split()
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9 ]", ' ', unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower())).strip()
COMMON = set('the of and a in at on for church churches ministry ministries inc fellowship community christian chapel parish catholic baptist methodist united lutheran presbyterian episcopal assembly assemblies god first new life center house co colorado denver st saint our lady'.split())
rows = [json.loads(l) for l in open(sys.argv[1])]
# The same checks search.py now makes, for results taken before it made them.
for r in rows:
    if not r['pick']: continue
    x = next(f for f in r['found'] if f['url'] == r['pick']); text = ' ' + norm(x['title'] + ' ' + x['desc']) + ' '
    words = [w for w in norm(r['church']).split() if w not in COMMON and len(w) > 2]
    local = (r['city'] and f" {norm(r['city'])} " in text) or ' colorado ' in text
    elsewhere = any(f' {s} ' in text for s in STATES) or re.search(r' new (?:york|jersey|mexico|hampshire) | (?:north|south) (?:carolina|dakota) | west virginia | rhode island ', text)
    short = len(words) <= 1 and not (local or (f" {norm(r['church'])} " in text and re.search(r' (?:pastor|minister|reverend|priest) ', text)))
    if ' others named ' in text or elsewhere or (x['why'] == 'church' and short): r['pick'] = None
owners = collections.Counter(r['pick'] for r in rows if r['pick'])
q = lambda s: "'" + s.replace("'", "''") + "'"
sql = []
for r in rows:
    u = r['pick']
    if not u or owners[u] > 1: continue
    slug = u.split('/in/')[1].lower()
    sql.append(f"UPDATE directory_people SET details = json_set(details, '$.linkedin', {q(u)}), linkedin = {q(slug)}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = {q(r['person'])} AND json_extract(details, '$.linkedin') IS NULL;")
open(sys.argv[2], 'w').write('\n'.join(sql) + '\n')
print(len(rows), 'searched;', len(sql), 'to add;', sum(1 for c in owners.values() if c > 1), 'shared profiles skipped')
