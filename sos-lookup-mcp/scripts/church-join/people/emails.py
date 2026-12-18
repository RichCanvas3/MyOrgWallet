# Which person each email address on a church's pages belongs to (email-links.mts reads them). An address is given to somebody named at
# that church only when it is plainly theirs: it carries their first name, or their first initial and last name, and nobody else named
# there fits it as well; or it is an office-style address whose link text says their full name. Office boxes (info@, office@) and
# addresses at other organizations' domains go to nobody. Writes SQL for people who have no email yet, with the page as its source.
# Usage: python3 -I emails.py <links.json> <places.json> <people.json> <out.sql>
import json, re, sys, unicodedata, collections
links, places, people = (json.load(open(p)) for p in sys.argv[1:4]); out = sys.argv[4]
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r"[^a-z' -]", ' ', unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower())).strip()
PRE = re.compile(r"^(?:(?:the|very|most|rt|rev|revd|reverend|dr|fr|father|pastor|pastora|pr|bishop|deacon|dcn|msgr|mr|mrs|ms|elder|minister|apostle|sr|br)\.?\s+)+", re.I)
SUF = re.compile(r",?\s+(?:ph\.?d|m\.?div|d\.?min|th\.?[md]|jr|sr|ii|iii|iv)\b\.?.*$", re.I)
parts = lambda n: [w for w in norm(SUF.sub('', PRE.sub('', (n or '').strip()))).replace("'", '').split() if len(w) > 1]
host = lambda u: re.sub(r'^[a-z]+://', '', (u or '').lower()).removeprefix('www.').split('/')[0]
MAILBOXES = {'gmail.com','yahoo.com','hotmail.com','outlook.com','aol.com','icloud.com','me.com','msn.com','comcast.net','live.com','protonmail.com','proton.me','mac.com','q.com','att.net','earthlink.net','sbcglobal.net'}
GENERIC = re.compile(r'^(info|office|admin|contact|church|hello|pastor|pastors|secretary|welcome|prayer|events|media|youth|kids|worship|staff|team|mail|email|webmaster|support|finance|giving|bookkeeper|accounting|connect|care|communications|parishoffice|frontdesk|reception|music|ministry|ministries|news|outreach|missions|sales|noreply|no-reply|example|name|yourname|you|user|privacy|jobs|careers|hr|elders|deacons|board|weddings|baptism|childrens|students|women|men|seniors|groups|volunteer|serve|facilities|operations|registrar|school|preschool|library|bulletin|newsletter)\d*@')
by_host = collections.defaultdict(set); family = collections.defaultdict(set)
for p in places:
    if p['website']: by_host[host(p['website'])].add(p['id'])
    if p['top']: family[p['top']].add(p['id']); family[p['id']].add(p['top'])
at = collections.defaultdict(list)
for a in people: at[a['profile']].append(a)
def fits(local, w):
    l = re.sub(r'[^a-z]', '', local); first, last = w[0], w[-1]
    if len(w) < 2: return 0
    if l in (first + last, first + '.' + last, last + first) or (first in l and last in l): return 3
    if l.startswith(first[0] + last) or l in (last + first[0], first + last[0]): return 2
    if len(first) > 2 and l in (first, 'pastor' + first, 'fr' + first, 'father' + first, 'rev' + first, 'deacon' + first): return 1
    return 0
given = collections.defaultdict(dict); skipped = collections.Counter()
for site, got in links.items():
    hosts = {host(site)}; profiles = set(by_host.get(host(site), ()))
    for p in list(profiles): profiles |= family[p]
    for q in list(profiles): profiles |= family[q]
    cands = {a['person']: a for p in profiles for a in at[p]}
    for l in got['links']:
        e = l['url']; local, dom = e.split('@')
        if GENERIC.match(e): skipped['office box'] += 1; continue
        if not (dom in hosts or any(dom.endswith('.' + h) or h.endswith('.' + dom) for h in hosts) or dom in MAILBOXES): skipped['other domain'] += 1; continue
        score = {pid: fits(local, parts(a['name'])) for pid, a in cands.items()}
        best = max(score.values(), default=0)
        tops = [pid for pid, s in score.items() if s == best and s > 0]
        if len(tops) > 1:
            # Two people fit (two Toms): the one whose name is written closest before it.
            before = ' ' + norm(l['before']).replace("'", '') + ' '
            near = sorted(((before.rfind(' ' + parts(cands[pid]['name'])[-1] + ' '), pid) for pid in tops), reverse=True)
            tops = [near[0][1]] if near[0][0] >= 0 and near[0][0] > near[1][0] and len(before) - near[0][0] < 200 else []
        if best == 1 and tops:
            # A first name alone must sit right beside their full name on the page.
            w = parts(cands[tops[0]]['name']); before = ' ' + norm(l['before'] + ' ' + l['after'][:80]).replace("'", '') + ' '
            if f' {w[0]} {w[-1]} ' not in before and f' {w[0]} ' not in before[-160:]: tops = []
        if len(tops) != 1: skipped['nobody clearly'] += 1; continue
        given[tops[0]][e] = l['page']
mine = collections.defaultdict(list)
for a in people: mine[a['person']].append(a)
owners = collections.Counter(e for d in given.values() for e in d)
q = lambda s: "'" + s.replace("'", "''") + "'"
sql = []; n = collections.Counter()
for pid, d in given.items():
    d = {e: u for e, u in d.items() if owners[e] == 1}
    if len(d) != 1 or any(r['email'] for r in mine[pid]): continue
    (e, page), = d.items()
    sql.append(f"UPDATE directory_people SET details = json_set(details, '$.email', {q(e)}, '$.from.email', {q(page)}), email = {q(e)}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = {q(pid)} AND json_extract(details, '$.email') IS NULL;")
    n['people'] += 1; n['pastors'] += any(re.search('pastor', r['role'] or '', re.I) for r in mine[pid])
open(out, 'w').write('\n'.join(sql) + '\n'); print(dict(n), dict(skipped))
