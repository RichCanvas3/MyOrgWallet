# Brave web search per pastor without LinkedIn. Keeps only linkedin.com/in results whose title says the pastor's name and whose
# title or snippet names their church, or their town together with a church word. Never opens LinkedIn itself.
# Usage: python3 -I search.py <aff-all.json> <places.json> <key file> <out.jsonl> <limit>
STATES = 'alabama alaska arizona arkansas california connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming'.split()
import json, re, sys, time, unicodedata, urllib.request, urllib.parse, collections, os
aff, places = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
key = open(sys.argv[3]).read().strip(); out = sys.argv[4]; limit = int(sys.argv[5])
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r"[^a-z ]", ' ', unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower())).strip()
PRE = re.compile(r"^(?:(?:the|very|most|rt|rev|revd|reverend|dr|fr|father|pastor|pastora|pr|bishop|deacon|dcn|msgr|mr|mrs|ms|elder|minister|apostle|sr|br)\.?\s+)+", re.I)
SUF = re.compile(r",?\s+(?:ph\.?d|m\.?div|d\.?min|th\.?[md]|jr|sr|ii|iii|iv)\b\.?.*$", re.I)
parts = lambda n: [w for w in norm(SUF.sub('', PRE.sub('', (n or '').strip()))).split() if len(w) > 1]
COMMON = set('the of and a in at on for church churches ministry ministries inc fellowship community christian chapel parish catholic baptist methodist united lutheran presbyterian episcopal assembly assemblies god first new life center house co colorado denver st saint our lady'.split())
place = {p['id']: p for p in places}
done = set()
if os.path.exists(out):
    for l in open(out): done.add(json.loads(l)['person'])
seen, todo = set(), []
li_people = {a['person'] for a in aff if a['li']}
for a in aff:
    if a['person'] in li_people or a['person'] in seen or a['person'] in done: continue
    if not re.search('pastor', a['role'] or '', re.I) or len(parts(a['name'])) < 2: continue
    p = place.get(a['profile'])
    if not p: continue
    seen.add(a['person']); todo.append((a, p))
print('to search', len(todo), file=sys.stderr)
f = open(out, 'a'); hits = 0; n = 0
for a, p in todo[:limit]:
    w = parts(a['name']); church = p['name']
    q = f'"{w[0]} {w[-1]}" "{church}" site:linkedin.com/in'
    req = urllib.request.Request('https://api.search.brave.com/res/v1/web/search?' + urllib.parse.urlencode({'q': q, 'count': 10}),
        headers={'X-Subscription-Token': key, 'Accept': 'application/json', 'User-Agent': 'org-directory/1'})
    for tries in range(4):
        try:
            r = urllib.request.urlopen(req, timeout=30); body = json.load(r); hdr = dict(r.headers); break
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(2 + tries * 2); continue
            print('http', e.code, e.read()[:300], file=sys.stderr); sys.exit(1)
    else: print('rate limited out', file=sys.stderr); break
    n += 1
    words = [x for x in norm(church).split() if x not in COMMON and len(x) > 2]
    town = norm(p['city'] or '')
    found = []
    for res in body.get('web', {}).get('results', []):
        url = res.get('url', '')
        m = re.match(r'https?://(?:[a-z]{2,3}\.)?linkedin\.com/in/([^/?#]+)', url)
        if not m: continue
        title, desc = norm(res.get('title')), norm(res.get('description', '') + ' ' + ' '.join(res.get('extra_snippets', []) or []))
        if not (f' {w[0]} ' in f' {title} ' and f' {w[-1]} ' in f' {title} '): continue
        text = title + ' ' + desc
        if 'others named' in text: continue  # the snippet lists other people of that name, not this profile's owner
        why = None
        local = (town and f' {town} ' in f' {text} ') or ' colorado ' in f' {text} '
        if any(f' {s} ' in f' {text} ' for s in STATES) or re.search(r' new (?:york|jersey|mexico|hampshire) | (?:north|south) (?:carolina|dakota) | west virginia | rhode island ', f' {text} '): continue  # another state's church of that name
        short = not (local or (f' {norm(church)} ' in f' {text} ' and re.search(r' (?:pastor|minister|reverend|priest) ', f' {text} ')))
        if words and all(f' {x} ' in f' {text} ' for x in words) and (len(words) > 1 or not short): why = 'church'
        elif not words and norm(church) in text: why = 'church'
        elif town and f' {town} ' in f' {text} ' and re.search(r'\b(pastor|church|ministr|minister|reverend|parish|priest)', text): why = 'town'
        found.append({'url': 'https://www.linkedin.com/in/' + m.group(1), 'why': why, 'title': res.get('title'), 'desc': res.get('description', '')[:300]})
    good = {x['url'] for x in found if x['why']}
    if len(good) == 1: hits += 1
    f.write(json.dumps({'person': a['person'], 'name': a['name'], 'role': a['role'], 'profile': p['id'], 'church': church, 'city': p['city'], 'q': q, 'found': found, 'pick': next(iter(good)) if len(good) == 1 else None}) + '\n'); f.flush()
    time.sleep(0.15)
print('searched', n, 'matched', hits, 'ratelimit', {k: v for k, v in hdr.items() if 'ate' in k.lower()}, file=sys.stderr)
