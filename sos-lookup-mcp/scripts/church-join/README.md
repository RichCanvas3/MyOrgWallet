# Finding every Colorado faith organization

These scripts make the file that `npm run load -- churches <file>` loads. They read working data from the folder in `CHURCH_DATA`, which is not in this repository.

1. `split.ts` separates churches the older demo directory had taken for one (a street, a denomination, a language or a website says they differ).
2. `join.ts` puts beside each church what OpenStreetMap, Overture Maps, the IRS list, the Colorado business register and the Southern Baptist list say, and adds those not held yet.
3. `sites.mjs` reads one page of each website, following robots.txt. Run `join.ts` again after it.
4. `leaders.mts` reads who leads each one from its own staff page. `attach.py` puts those people on the record.

What is kept, and what is not:

- Nothing enters without a real source, and each record names its sources. One unsure map listing is not enough. A name only Google lists is not enough.
- A record only the IRS lists says so. It carries a town and no street, because a small organization's address is often a home.
- People: a name, the title printed beside it, what that page says they do, and the page. A photo only from the page that names them, and only when it shows exactly one face. No email or telephone number is taken in bulk.
- Languages are the organization's own words on its own pages. Race is never guessed. Census figures describe the town.
- OpenStreetMap data needs the credit "© OpenStreetMap contributors", which the page shows as the source name.

Last step, before `npm run load -- churches`: `python3 -I wrong-sites.py <joined file> <Census gazetteer> [ppl/elsewhere.json]` takes off websites that belong to a First Church in another town, and, given the third file, websites whose own pages show an address in one other state and nothing of Colorado (a parent body's own site stays).

## Finding the people (`people/`)

Every person keeps each place that names them (`found`), with the title used there, and the page. The load merges spellings of one name at one organization (Rev. Mark T. Feldmeir and MARK FELDMEIR).

1. `read.mts <sites.json> <out.json> <chrome>` reads each church's own site: up to 9 staff, about and contact pages and 20 personal pages, following robots.txt. A page behind a bot check is left alone. It resumes where it stopped; set `PLAYWRIGHT_FROM` to a package.json that has playwright.
2. `irs990.py` takes officers, directors and key staff from the organization's own e-filed Form 990 (the IRS bulk files): name, title, hours a week and whether they sit on the board.
3. `arch.sh` and `lists.py` read the clergy and congregation lists the Archdiocese of Denver, the PCA, the UCC Rocky Mountain Conference, the OCA and the Mountain States Mennonite Conference publish, and match them by street, website, telephone or name and town.
4. `agents1.py` matches the Colorado register. A registered agent is kept only where nobody else is named, as "Registered agent", with a note that they may not serve there.
5. `people.py` turns pages into people, `where.py` and `elsewhere.py` check a site is the Colorado one, `assemble.py` puts it together, `faces.py` counts faces in each photo (OpenCV YuNet, `ppl/yunet.onnx`; it counts faces, it does not recognise anyone), then `assemble.py` again. Photos that are not of exactly one face are dropped.

Not read: sites whose robots.txt turns readers away, sites behind a bot check, and denominations that turn readers away (Assemblies of God, Greek Orthodox, Christian Reformed, the Diocese of Colorado Springs).
