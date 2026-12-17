"""A "First … Church" listed with the website of the First Church in another town: take that website, and what was read from it, off.
Run last, on the joined file, in place:  python3 -I wrong-sites.py joined.json gazetteer.txt"""
import json, re, sys
path, gaz = sys.argv[1:3]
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
for c in d["candidates"]:
    site = dom(c.get("website")); f = flat(site.rsplit(".", 1)[0]); own = flat(c.get("city"))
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
