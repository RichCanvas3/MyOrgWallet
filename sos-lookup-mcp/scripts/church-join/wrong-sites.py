"""A "First … Church" listed with the website of the First Church in another town: take that website, and what was read from it, off.
Also, when a third file lists them, websites whose own pages show an address in another state and nothing of Colorado.
Run last, on the joined file, in place:  python3 -I wrong-sites.py joined.json gazetteer.txt [elsewhere.json: {url: {co, other}}]"""
import json, re, sys
path, gaz = sys.argv[1:3]
national = re.compile(r"(?:^|\.)(?:cogop|upci|christianscience|cofchrist|nac-usa|churchofgodes|ecumenical-catholics|dutchsheets|foursquare|ag|nazarene|lds|jw|cmalliance|victoryoutreach|usmb|christgospel|couplesforchristusa|xxxchurch|holycatholicanglican)\.(?:org|com)$")
flat = lambda s: re.sub(r"[^a-z]", "", (s or "").lower().replace("ñ", "n"))
towns = set()
for line in open(gaz, encoding="utf8").read().split("\n")[1:]:
    m = [x.strip() for x in line.split("\t")]
    if len(m) > 8: towns.add(flat(re.sub(r" (city|town|CDP|city and county|municipality).*$", "", m[3])))
towns = {t for t in towns if len(t) >= 6 and t not in ("center", "garfield", "cathedral", "fountain", "granite", "redlands", "heritage")}
# A Denver suburb's church often has "denver" in its address.
metro = {"arvada","aurora","broomfield","centennial","englewood","lakewood","littleton","northglenn","thornton","westminster","wheatridge","commercecity","lonetree","highlandsranch","greenwoodvillage","sheridan","federalheights","parker","brighton"}
dom = lambda u: re.sub(r"^(https?://)?(www\.)?", "", (u or "").lower()).split("/")[0]
d = json.load(open(path)); gone = set(); out = 0; keep = []
away = set()
if len(sys.argv) > 3:
    for u, r in json.load(open(sys.argv[3])).items():
        if not r["co"] and r["other"] and not national.search(dom(u)) and len({o[0].split()[0] for o in r["other"]}) == 1: away.add(dom(u))
for c in d["candidates"]:
    site = dom(c.get("website"))
    if site in away:
        print(c["preferredName"], "|", c.get("city"), "|", site, "| another state"); ids = set(c["sourceRecordIds"])
        for k in ("website", "about"): c.pop(k, None)
        c["socials"] = []; c["leadership"] = [l for l in c.get("leadership") or [] if dom(l.get("url")) != site]
        for r in d["sources"]:
            if r["id"] in ids and dom(r.get("rawWebsite") or r.get("sourceUrl")) == site:
                if r["dataset"] == "own-site": c["sourceRecordIds"].remove(r["id"])
                else: r.pop("rawWebsite", None)
        keep.append(c); continue
    f = flat(site.rsplit(".", 1)[0]); own = flat(c.get("city"))
    if not (site and own and re.match(r"(?i)first\b", c["preferredName"]) and own not in f and any(t in f and t not in own and not (t == "denver" and own in metro) and t not in flat(c["preferredName"]) for t in towns)): keep.append(c); continue
    print(c["preferredName"], "|", c["city"], "|", site); ids = set(c["sourceRecordIds"])
    if c["crowdChurchId"].startswith("join:"): out += 1; gone.add(c["crowdChurchId"]); continue
    for k in ("website", "about", "socials"): c.pop(k, None) if k != "socials" else c.update(socials=[])
    for r in d["sources"]:
        if r["id"] in ids and dom(r.get("rawWebsite") or r.get("sourceUrl")) == site:
            if r["dataset"] == "own-site": c["sourceRecordIds"].remove(r["id"])
            else: r.pop("rawWebsite", None)
    keep.append(c)
d["candidates"] = keep
for o in d["organizations"]: o["campusCandidateIds"] = [i for i in o["campusCandidateIds"] if i not in gone]
for p in d.get("people") or []:
    if isinstance(p, dict) and "at" in p: p["at"] = [a for a in p["at"] if a not in gone]
json.dump(d, open(path, "w")); print("left out", out)
