# SQL that puts each photo photos.py kept on the pastor's affiliation with their church, and records the page it was found on.
# Usage: python3 -I psql.py <ph-all.jsonl> <out.sql> [people to leave out, comma separated]
import json, sys
skip = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else set()
q = lambda s: "'" + s.replace("'", "''") + "'"
sql = []
for l in open(sys.argv[1]):
    r = json.loads(l); p = r['pick']
    if not p or r['name'] in skip: continue
    sql.append(f"UPDATE directory_affiliations SET photo = {q(p['img'])}, found = json_insert(coalesce(found, '[]'), '$[#]', json_object('source', 'Photo on the church website, found by web search December 2026', 'url', {q(p['page'])})) WHERE profile = {q(p['profile'])} AND person = {q(r['person'])} AND photo IS NULL;")
open(sys.argv[2], 'w').write('\n'.join(sql) + '\n'); print(len(sql), 'photos')
