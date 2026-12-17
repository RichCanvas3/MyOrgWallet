# Finding every Colorado faith organization

These scripts make the file that `npm run load -- churches <file>` loads. They read working data from the folder in `CHURCH_DATA`, which is not in this repository.

1. `split.ts` separates churches the older demo directory had taken for one (a street, a denomination, a language or a website says they differ).
2. `join.ts` puts beside each church what OpenStreetMap, Overture Maps, the IRS list, the Colorado business register and the Southern Baptist list say, and adds those not held yet.
3. `sites.mjs` reads one page of each website, following robots.txt. Run `join.ts` again after it.
4. `leaders.mts` reads who leads each one from its own staff page. `attach.py` puts those people on the record.

What is kept, and what is not:

- Nothing enters without a real source, and each record names its sources. One unsure map listing is not enough. A name only Google lists is not enough.
- A record only the IRS lists says so. It carries a town and no street, because a small organization's address is often a home.
- People: a name, the title printed beside it and the page. No photo, email or telephone number is taken in bulk.
- Languages are the organization's own words on its own pages. Race is never guessed. Census figures describe the town.
- OpenStreetMap data needs the credit "© OpenStreetMap contributors", which the page shows as the source name.

Last step, before `npm run load -- churches`: `python3 -I wrong-sites.py <joined file> <Census gazetteer>` takes off websites that belong to a First Church in another town.
