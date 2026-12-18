# SQL that adds the email and social profiles contacts.py found, with the page each was found on, to people who have none yet.
# Usage: python3 -I csql.py <c-all.jsonl> <out.sql>
import json, sys, collections
rows = [json.loads(l) for l in open(sys.argv[1])]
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
