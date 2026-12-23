# A photo for each pastor who has none, through Brave image search. A picture is kept only when: the page it is on belongs to the
# pastor's own church website, that page (read once, honouring robots.txt) names them and carries that picture, the picture shows exactly
# one face (OpenCV YuNet counts faces; nobody is recognised), and it is the only such picture found. Nothing from LinkedIn or social sites.
# Usage: python <pastors.json> <places.json> <key file> <yunet.onnx> <out.jsonl> <limit>
import json, re, sys, time, unicodedata, urllib.request, urllib.parse, urllib.robotparser, os, html
import cv2, numpy as np
rows, places = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
key = open(sys.argv[3]).read().strip(); model = sys.argv[4]; out = sys.argv[5]; limit = int(sys.argv[6])
UA = 'org-directory/1'
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9 ]", ' ', unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower())).strip()
PRE = re.compile(r"^(?:(?:the|very|most|rt|rev|revd|reverend|dr|fr|father|pastor|pastora|pr|bishop|deacon|dcn|msgr|mr|mrs|ms|elder|minister|apostle|sr|br)\.?\s+)+", re.I)
SUF = re.compile(r",?\s+(?:ph\.?d|m\.?div|d\.?min|th\.?[md]|jr|sr|ii|iii|iv)\b\.?.*$", re.I)
parts = lambda n: [w for w in norm(SUF.sub('', PRE.sub('', (n or '').strip()))).split() if len(w) > 1]
host = lambda u: re.sub(r'^[a-z]+://', '', (u or '').lower()).removeprefix('www.').split('/')[0].split(':')[0]
place = {p['id']: p for p in places}
done = {json.loads(l)['person'] for l in open(out)} if os.path.exists(out) else set()
people = {}
for r in rows:
    if r['person'] in done or len(parts(r['name'])) < 2 or r['profile'] not in place: continue
    people.setdefault(r['person'], {'person': r['person'], 'name': r['name'], 'at': []})['at'].append(r['profile'])
todo = [p for p in people.values() if any(place[a]['website'] for a in p['at'])]
print('to search', len(todo), file=sys.stderr)
robots = {}
def allowed(url):
    h = urllib.parse.urlsplit(url); base = f'{h.scheme}://{h.netloc}'
    if base not in robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            body = urllib.request.urlopen(urllib.request.Request(base + '/robots.txt', headers={'User-Agent': UA}), timeout=15).read(500_000).decode('utf-8', 'replace')
            rp.parse(body.splitlines())
        except urllib.error.HTTPError as e:
            rp.parse([] if e.code in (404, 410) else ['User-agent: *', 'Disallow: /'])
        except Exception: rp.parse(['User-agent: *', 'Disallow: /'])
        robots[base] = rp
    return all(robots[base].can_fetch(a, url) for a in (UA, 'ClaudeBot'))
def get(url, n=3_000_000):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=25).read(n)
det = cv2.FaceDetectorYN.create(model, '', (320, 320), 0.75, 0.3, 50)
def faces(url):
    try: m = cv2.imdecode(np.frombuffer(get(url, 20_000_000), np.uint8), cv2.IMREAD_COLOR)
    except Exception: return -3
    if m is None: return -1
    h, w = m.shape[:2]; s = min(1, 900 / max(h, w))
    if s < 1: m = cv2.resize(m, (max(1, int(w * s)), max(1, int(h * s)))); h, w = m.shape[:2]
    if min(h, w) < 50: return -2
    det.setInputSize((w, h)); _, f = det.detect(m); return 0 if f is None else len(f)
def search(q):
    req = urllib.request.Request('https://api.search.brave.com/res/v1/images/search?' + urllib.parse.urlencode({'q': q, 'count': 20}),
        headers={'X-Subscription-Token': key, 'Accept': 'application/json', 'User-Agent': UA})
    for tries in range(5):
        try: return json.load(urllib.request.urlopen(req, timeout=30))
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(2 + tries * 2); continue
            raise SystemExit(f'http {e.code} {e.read()[:300]}')
        except Exception: time.sleep(2 + tries * 2)
    raise SystemExit('gave up')
f = open(out, 'a'); n = kept = 0
for p in todo[:limit]:
    w = parts(p['name']); first, last = w[0], w[-1]
    hosts = {host(place[a]['website']): a for a in p['at'] if place[a]['website']}
    church = place[next(iter(hosts.values()))]['name']
    body = {'results': [r for h in list(hosts)[:2] for r in search(f'"{first} {last}" site:{h}').get('results', [])]}; n += 1
    cands = {}
    for res in body.get('results', []):
        page, img = res.get('url', ''), (res.get('properties') or {}).get('url', '')
        ph = host(page); at = next((a for h, a in hosts.items() if ph == h or ph.endswith('.' + h)), None)
        if not at or not img.startswith('http'): continue
        t = ' ' + norm(res.get('title', '')) + ' '
        if f' {first} ' in t and f' {last} ' in t: cands.setdefault(img, (page, at))
    checked = []
    for img, (page, at) in list(cands.items())[:4]:
        if not (allowed(page) and allowed(img)): checked.append({'img': img, 'page': page, 'why': 'robots'}); continue
        try: text = get(page).decode('utf-8', 'replace')
        except Exception: checked.append({'img': img, 'page': page, 'why': 'page'}); continue
        words = ' ' + norm(html.unescape(re.sub(r'<[^>]+>', ' ', text))) + ' '
        file = urllib.parse.unquote(urllib.parse.urlsplit(img).path.rsplit('/', 1)[-1])
        named = f' {first} ' in words and f' {last} ' in words
        carried = file and (file in urllib.parse.unquote(html.unescape(text)))
        k = faces(img) if named and carried else None
        checked.append({'img': img, 'page': page, 'profile': at, 'named': named, 'carried': bool(carried), 'faces': k})
        time.sleep(0.3)
    good = [c for c in checked if c.get('faces') == 1]
    pick = good[0] if len({c['img'] for c in good}) == 1 else None
    kept += bool(pick)
    f.write(json.dumps({**p, 'checked': checked, 'pick': pick}) + '\n'); f.flush()
    time.sleep(0.15)
print('searched', n, 'kept', kept, file=sys.stderr)
