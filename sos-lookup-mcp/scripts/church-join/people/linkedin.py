# Which person each LinkedIn link on a church's pages belongs to (linkedin-links.mts reads them). A link is given to somebody named at
# that church only when the link says their name (its words, or its address) or their full name is the last one written before it,
# and to nobody when two people could have it. Writes SQL that adds it to people who have no LinkedIn profile yet.
# Usage: python3 -I linkedin.py <links.json> <places.json> <people.json> <out.sql>
import json, re, sys, unicodedata, collections

links, places, people = (json.load(open(p)) for p in sys.argv[1:4])
out = sys.argv[4]
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r"[^a-z' -]", ' ', unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().lower())).strip()
PRE = re.compile(r"^(?:(?:the|very|most|rt|rev|revd|reverend|dr|fr|father|pastor|pastora|pr|bishop|deacon|dcn|msgr|mr|mrs|ms|elder|minister|apostle|prophet|sr|br|rabbi)\.?\s+)+", re.I)
SUF = re.compile(r",?\s+(?:ph\.?d|m\.?div|d\.?min|th\.?[md]|jr|sr|ii|iii|iv)\b\.?.*$", re.I)
parts = lambda n: [w for w in norm(SUF.sub('', PRE.sub('', n.strip()))).replace("'", '').split() if len(w) > 1 or w.isalpha()]
host = lambda u: re.sub(r'^[a-z]+://', '', (u or '').lower()).removeprefix('www.').split('/')[0]

by_host = collections.defaultdict(set)
for p in places:
    if p['website']: by_host[host(p['website'])].add(p['id'])
family = collections.defaultdict(set)
for p in places:
    if p['top']: family[p['top']].add(p['id']); family[p['id']].add(p['top'])
at = collections.defaultdict(list)
for a in people: at[a['profile']].append(a)

def says(text, w):
    t = ' ' + norm(text).replace("'", '') + ' '
    return len(w) >= 2 and (' ' + ' '.join(w) + ' ' in t or ' ' + w[0] + ' ' + w[-1] + ' ' in t)
def slug_is(url, w):
    s = re.sub(r'[^a-z]', '', url.split('/in/')[1].lower())
    return len(w) >= 2 and len(w[-1]) > 2 and ((w[0] in s and w[-1] in s) or s.startswith(w[0][0] + w[-1]))

given = collections.defaultdict(set); where = {}; ties = 0
for site, got in links.items():
    profiles = set(by_host.get(host(site), ()))
    for p in list(profiles): profiles |= family[p]
    for q in list(profiles): profiles |= family[q]
    cands = {a['person']: a for p in profiles for a in at[p]}
    for l in got['links']:
        url = re.sub(r'(/in/[^/]+).*$', r'\1', l['url'].split('?')[0]).replace('http://', 'https://')
        url = re.sub(r'^https://([a-z]{2,3}\.)?linkedin', 'https://www.linkedin', url)
        hits = {pid for pid, a in cands.items() if says(l['text'], parts(a['name'])) or slug_is(url, parts(a['name']))}
        if not hits:
            # The last full name written before the link, if it is one of theirs.
            before = ' ' + norm(l['before']).replace("'", '') + ' '
            last = max(((before.rfind(' ' + ' '.join(parts(a['name'])) + ' '), pid) for pid, a in cands.items() if len(parts(a['name'])) >= 2), default=(-1, None))
            if last[0] >= 0 and len(before) - last[0] < 220: hits = {last[1]}
        if len(hits) > 1: ties += 1; continue
        for pid in hits: given[pid].add(url); where[pid] = l['page']

sql, n, pastors = [], 0, 0
mine = collections.defaultdict(list)
for a in people: mine[a['person']].append(a)
for pid, urls in given.items():
    if len(urls) != 1: continue
    url = next(iter(urls)); slug = url.split('/in/')[1].lower()
    rows = mine[pid]
    if any(r['li'] for r in rows): continue
    n += 1; pastors += any(re.search('pastor', r['role'] or '', re.I) for r in rows)
    q = lambda s: "'" + s.replace("'", "''") + "'"
    sql.append(f"UPDATE directory_people SET details = json_set(details, '$.linkedin', {q(url)}), linkedin = {q(slug)}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = {q(pid)} AND json_extract(details, '$.linkedin') IS NULL;")
open(out, 'w').write('\n'.join(sql))
print(json.dumps({'sites': len(links), 'links': sum(len(v['links']) for v in links.values()), 'people': n, 'pastors': pastors, 'twoPossible': ties}))
