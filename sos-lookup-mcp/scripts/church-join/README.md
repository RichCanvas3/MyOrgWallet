# Finding every Colorado faith organization

These scripts make the file that `npm run load -- churches <file>` loads. They read working data from the folder in `CHURCH_DATA`, which is not in this repository.

1. `split.ts` separates churches the older demo directory had taken for one (a street, a denomination, a language or a website says they differ).
2. `join.ts` puts beside each church what OpenStreetMap, Overture Maps, the IRS list, the Colorado business register and the Southern Baptist list say, and adds those not held yet.
3. `sites.mjs` reads one page of each website, following robots.txt. Run `join.ts` again after it.
4. `leaders.mts` reads who leads each one from its own staff page. `attach.py` puts those people on the record.

What is kept, and what is not:

- Nothing enters without a real source, and each record names its sources. One unsure map listing is not enough. A name only Google lists is not enough.
- A record only the IRS lists says so. It carries a town and no street, because a small organization's address is often a home.
- People: a name, the title printed beside it, what that page says they do, and the page. A photo only from the page that names them, and only when it shows exactly one face. Each pastor's email, phone and LinkedIn profile come from the Front Range church list (`npm run load -- church-contacts <list>`, src/church-contacts.ts); stewards see them, and other systems get only the person's name and directory ID.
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

## Duplicates

A duplicate is merged, never deleted: it stays in the directory as "Merged", with the ID of the profile it went into (`merged_into`), and lists leave it out unless asked for "Merged". `src/merge.ts` says what a merge brings over: details the primary lacks, other names, a second address or website (in the steward's notes), sources, the people named there and every place that names them, relations, other registrations and claims. Nothing the primary says is overwritten, and two tax IDs are never merged.

- A steward merges from an organization's page: **Find duplicates**, tick the records that are this organization, choose the name to keep, **Merge**.
- `npm run load -- duplicates CO <plan.json>` writes the groups the rules would merge, with the one each keeps, for reading. Edit it, then run it again with `--apply`. The rules take only one place: the same name with the same website or street door, or a record known only by its name joining the one other of that name in town. Two addresses for one name (a move, or two campuses) are left for a steward.
- Every later `npm run load -- churches` folds a merged record's row into its primary, so merges last.

## Pastors' LinkedIn, email and social profiles by web search

`people/brave-linkedin.py` and `people/brave-contacts.py` ask the Brave Search API, one query per pastor, and read only its result titles
and snippets; LinkedIn and Facebook pages are never opened. The key is read from a file passed on the command line and is never kept in
the repository. A LinkedIn profile is kept when its title says the pastor's name and the result names their church (and, for a one-word
church name, their town or Colorado); a result that names another state, or lists "others named", is passed over. An email is kept only
when a snippet shows it near their name, it carries their name, and it is at their church's domain or a personal mailbox; office boxes and
addresses a site hides are never taken. Two candidates for the same thing: neither is kept. `*-sql.py` writes the updates, and the page each
email or social profile was found on goes in the person's `from`.

`people/brave-photos.py` finds a photo for a pastor who has none: Brave image search limited to their church's own site, then that page is
read once (robots.txt honoured for org-directory/1 and ClaudeBot) to confirm it names them and carries the picture, and OpenCV YuNet
confirms exactly one face. Obituaries, product images and sermon thumbnails are left out by hand after review. An email must carry the
person's first name or first initial: a last name alone may be a spouse's. A church name with one telling word ("Trinity Presbyterian")
needs the pastor's town or Colorado in the LinkedIn result.

`people/email-links.mts` reads the same staff pages for the email addresses they print (mailto links and written-out addresses; hidden
ones stay hidden), and `people/emails.py` gives each to the one person named at that church whom it plainly belongs to: their first name,
or first initial and last name, at the church's own domain or a personal mailbox. Office boxes go to nobody. Each email keeps its page.

The fuller church list is the second tab (Sheet2) of the user's `ChurchListMergedDraft1.xlsx`, saved as tab-separated text from the header
row; rows marked `active` 0 are left out. Its facebook, twitter and instagram columns are kept when they are a person's own profile. An office
box from a list (info@, office@) is kept as the church office's address, never as the person's own email.
