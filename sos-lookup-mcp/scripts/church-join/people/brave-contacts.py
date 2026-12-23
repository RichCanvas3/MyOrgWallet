# Brave web search per pastor for their own email and social profiles. Reads only Brave's titles and snippets.
# An email is kept when a snippet shows it within reach of their name, it is plainly theirs (their name is in it) and it is at their
# church's own domain or a personal mailbox; never an office box, never one hidden by the site. A Facebook, Instagram or X profile is kept
# when its title says their name and the result names their church or town. Two different candidates for one thing: neither is kept.
# Usage: python3 -I contacts.py <pastors.json> <places.json> <key file> <out.jsonl> <limit>
import json, re, sys, time, unicodedata, urllib.request, urllib.parse, os
rows, places = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
key = open(sys.argv[3]).read().strip(); out = sys.argv[4]; limit = int(sys.argv[5])
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9 ]", ' ', unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower())).strip()
PRE = re.compile(r"^(?:(?:the|very|most|rt|rev|revd|reverend|dr|fr|father|pastor|pastora|pr|bishop|deacon|dcn|msgr|mr|mrs|ms|elder|minister|apostle|sr|br)\.?\s+)+", re.I)
SUF = re.compile(r",?\s+(?:ph\.?d|m\.?div|d\.?min|th\.?[md]|jr|sr|ii|iii|iv)\b\.?.*$", re.I)
parts = lambda n: [w for w in norm(SUF.sub('', PRE.sub('', (n or '').strip()))).split() if len(w) > 1]
host = lambda u: re.sub(r'^[a-z]+://', '', (u or '').lower()).removeprefix('www.').split('/')[0].split(':')[0]
COMMON = set('the of and a in at on for church churches ministry ministries inc fellowship community christian chapel parish catholic baptist methodist united lutheran presbyterian episcopal assembly assemblies god first new life center house co colorado denver st saint our lady'.split())
MAILBOXES = {'gmail.com','yahoo.com','hotmail.com','outlook.com','aol.com','icloud.com','me.com','msn.com','comcast.net','live.com','protonmail.com','proton.me','mac.com','q.com','att.net'}
GENERIC = re.compile(r'^(info|office|admin|contact|church|hello|pastor|pastors|secretary|welcome|prayer|events|media|youth|kids|worship|staff|team|mail|email|webmaster|support|finance|giving|bookkeeper|accounting|connect|care|communications|parishoffice|frontdesk|reception|music|ministry|ministries|news|outreach|missions|sales|noreply|no-reply)\d*@')
EMAIL = re.compile(r'[a-z0-9._%+\'-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}', re.I)
SOCIAL = [('facebook', re.compile(r'^https?://(?:[a-z-]+\.)?facebook\.com/(?!groups/|events/|pages/|watch|photo|story|share|reel|media|hashtag|login|public/|people/[^/]+/\d+/?$)(?:people/[^/]+/\d+|profile\.php\?id=\d+|[a-z0-9.]{5,})/?$', re.I)),
          ('instagram', re.compile(r'^https?://(?:www\.)?instagram\.com/(?!p/|reel/|explore/|stories/)([a-z0-9._]{2,30})/?$', re.I)),
          ('x', re.compile(r'^https?://(?:www\.|mobile\.)?(?:twitter|x)\.com/(?!search|hashtag|i/|intent)([a-z0-9_]{1,15})/?$', re.I))]
place = {p['id']: p for p in places}
def clean(kind, url):
    path = re.sub(r'^https?://[^/]+', '', url if 'profile.php' in url else url.split('?')[0]).rstrip('/')
    return {'facebook': 'https://www.facebook.com', 'instagram': 'https://www.instagram.com', 'x': 'https://x.com'}[kind] + path
done = {json.loads(l)['person'] for l in open(out)} if os.path.exists(out) else set()
people = {}
for r in rows:
    if r['person'] in done or len(parts(r['name'])) < 2 or r['profile'] not in place: continue
    people.setdefault(r['person'], {'person': r['person'], 'name': r['name'], 'email': r['email'], 'at': []})['at'].append((r['profile'], r['role']))
todo = list(people.values()); print('to search', len(todo), file=sys.stderr)
f = open(out, 'a'); n = 0; got = {'email': 0, 'facebook': 0, 'instagram': 0, 'x': 0}
def search(q):
    req = urllib.request.Request('https://api.search.brave.com/res/v1/web/search?' + urllib.parse.urlencode({'q': q, 'count': 20, 'extra_snippets': 'true'}),
        headers={'X-Subscription-Token': key, 'Accept': 'application/json', 'User-Agent': 'org-directory/1'})
    for tries in range(5):
        try: return json.load(urllib.request.urlopen(req, timeout=30))
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(2 + tries * 2); continue
            raise SystemExit(f'http {e.code} {e.read()[:300]}')
        except Exception: time.sleep(2 + tries * 2)
    raise SystemExit('gave up')
for p in todo[:limit]:
    w = parts(p['name']); first, last = w[0], w[-1]
    prof = place[p['at'][0][0]]; church = prof['name']; site = host(prof['website'])
    words = [x for x in norm(church).split() if x not in COMMON and len(x) > 2]
    towns = {norm(place[a]['city']) for a, _ in p['at'] if place[a]['city']}
    hosts = {host(place[a]['website']) for a, _ in p['at'] if place[a]['website']}
    body = search(f'"{first} {last}" "{church}"' + ('' if p['email'] else ' email')); n += 1
    emails, social = {}, {}
    for res in body.get('web', {}).get('results', []):
        url = res.get('url', ''); title = res.get('title', '')
        snips = [title, res.get('description', '')] + (res.get('extra_snippets') or [])
        text = norm(' '.join(snips)); names = f' {first} ' in f' {text} ' and f' {last} ' in f' {text} '
        about = (words and all(f' {x} ' in f' {text} ' for x in words)) or (not words and norm(church) in text) or any(f' {t} ' in f' {text} ' for t in towns)
        if not p['email'] and names and about:
            for s in snips:
                raw = re.sub(r'<[^>]+>', '', s)
                for m in EMAIL.finditer(raw):
                    e = m.group(0).lower().strip('.')
                    if GENERIC.match(e) or 'email protected' in raw.lower(): continue
                    local, dom = e.split('@'); loc = re.sub(r'[^a-z]', '', local)
                    # Their first name, or first initial with the last name: a last name alone may be a spouse's.
                    mine = (len(first) > 2 and first in loc) or loc.startswith(first[0] + last) or loc in (last + first[0], first + last[0])
                    near = norm(raw[max(0, m.start() - 160): m.end() + 160]); close = f' {last} ' in f' {near} '
                    if mine and close and (dom in hosts or dom.split('.', dom.count('.') - 1)[-1] in hosts or dom in MAILBOXES): emails[e] = url
        for kind, rx in SOCIAL:
            if rx.match(url.split('#')[0].rstrip('/') + ('/' if kind != 'facebook' else '')) or rx.match(url.split('#')[0]):
                t = norm(re.split(r'\s[|•\-–]\s|\(@', title)[0])
                if f' {first} ' in f' {t} ' and f' {last} ' in f' {t} ' and about:
                    social.setdefault(kind, {})[clean(kind, url)] = url
    pick = {}
    if len(emails) == 1: pick['email'] = next(iter(emails.items()))
    for kind, urls in social.items():
        if len(urls) == 1: pick[kind] = (next(iter(urls)), next(iter(urls)))
    for k in pick: got[k] += 1
    f.write(json.dumps({**p, 'church': church, 'emails': emails, 'social': social, 'pick': pick}) + '\n'); f.flush()
    time.sleep(0.15)
print('searched', n, got, file=sys.stderr)
