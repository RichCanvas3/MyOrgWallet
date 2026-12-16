# SOS Lookup MCP

Organization identity from public records, at https://sos-lookup-mcp.faithnet.ai/mcp. Read-only.

## The 50 state business registers

`src/states/registers.ts` lists every state: who keeps the register, its GLEIF authority code, its search page and how it is read.

| How | States |
| --- | --- |
| Read from the state, live | CO, CT, ID, KY, NJ, NY, OR, PA, TX, VA |
| Read from a file the state publishes, kept in D1 | AK, IA, FL (13 million entries, active and closed). Colorado's copy is used by `organization.search` |
| By hand | The other 37. The search is behind a CAPTCHA or bot check, or its terms or robots.txt refuse automation |

A by-hand state is never worked around. The answer comes from the state's charity registry, GLEIF or OpenCorporates (`via` says which), or is `access_required` with the page where a person can look and the reason. Setting the `OPENCORPORATES_API_TOKEN` secret turns on OpenCorporates.

Limits: IA, NY, OR and TX list active organizations only. Officer names are kept for Florida nonprofits, not for its businesses. VA is a late-2024 extract and gives no standing. NJ gives no standing and cannot be searched by number alone.

## Formed in one state, registered in another

Out-of-state registrants name the state they were formed in. `entities.home` holds it (set by `homeOf` as rows are written), so a lookup in Delaware also returns `registeredElsewhere`: that name, formed in Delaware, as Colorado, Florida, Alaska, New York, Oregon or Connecticut has it. The number and status are the other state's, and it never counts as Delaware's own answer. For New York, Oregon and Connecticut only these out-of-state rows are copied; the state itself is still read live.

## Lists that cover every state

- **IRS tax-exempt organizations**, all 50 states, D.C., the territories and abroad, monthly (`src/irs.ts`).
- **State nonprofits** (`state_nonprofits`, `src/states/nonprofits.ts`): every nonprofit a state's own register prints, for AK, CO, CT, FL, IA, NY, OR, PA, TX and VA. Closed ones are there too where the state publishes them: AK, CO, CT, FL, NY (from its list of every filing), TX and VA. IA and OR publish active ones only, and PA prints no status.
- **Ended exemptions** (`revocations`): organizations the IRS took off its list for filing nothing for three years. Some closed and some did not, so they are never called dissolved. Download and unzip https://apps.irs.gov/pub/epostcard/data-download-revocation.zip, then `npm run load -- revoked <txt>`.
- **Places of worship and religious schools** (`faith_places`, `scripts/places.ts`): Overture Maps and the federal survey of private schools.
- **Websites** (`websites`): from the IRS's 990-N list, charity registries, Overture Maps and what stewards' visits found. Searching by website puts its organizations first and hides nothing.
- **State charity registries** (`src/states/charities.ts`, `charity-search.ts`): CA, CO and CT from their files; MN and SC live; KS, KY, LA, MA, MD, MS, ND, NH, OH, OR, WA and WV from files. Their status is standing to ask for donations, not whether the organization exists.

## Kind, cause and faith

Each nonprofit is sorted by kind (religious, public benefit, mutual benefit), cause and faith tradition (`src/classify.ts`). What the state prints comes first, then the IRS listing with its EIN, then the IRS listing with its name in that state, then its name alone. `nature_from` and `cause_from` say which, and the page says "read from the name". `src/classify-terms.ts` is learned from the names of organizations the IRS has coded; `npx tsx scripts/learn-terms.ts` rewrites it. On names held back from it, it names a kind for 96% (right for 90% of those) and a cause for 53% (right for 81%).

## Keeping it current

The Worker does this by itself: Colorado and GLEIF at 09:00 UTC; at 10:00 UTC one register file that is due (Alaska, Iowa, and the out-of-state rows of New York, Oregon and Connecticut, each weekly), one state's nonprofit list that is due (weekly; Florida and Virginia only by hand), California's, Colorado's and Connecticut's charities (weekly) and the IRS files (when one changes). `/health` and `organization.syncStatus` say when each last ran.

**By hand, four times a year:** `npm run load -- florida`, after each release in early January, April, July and October. Florida's file is on an SFTP server that a Worker cannot reach. It is 1.8 GB and takes about two hours to download and load.

**When a person has downloaded a newer charity list:** `npm run load -- charity-file KS|KY|LA|MA|MD|MS|ND|NH|OH|OR|WA|WV <path>` (`--check` only reads it). The sites of KS, KY, MS, NH and OR refuse automated requests, so nothing here fetches them. Maryland and West Virginia have a search and no file: `npx tsx scripts/crawl-charities.ts MD|WV <out>` reads them slowly. Louisiana's is its registry page saved as HTML. `scripts/charity-files.ts` has one reader for each state's file. KS, KY, MS, ND and NH print no EIN; OR does. ND is only the 300 or so nonprofits licensed for charitable gaming. MS prints no number either, so a charity's name and city stand in for one. A new state needs a reader there and an entry in `src/states/charities.ts`, deployed before its rows are loaded.

**Now and then:** `npm run load -- nonprofits FL VA`, `faith <places.csv> <pss.csv>` (make the first with `scripts/overture-places.sql`), `websites postcards <990-N file>`, `filings` (monthly, when the IRS adds an archive) and `audits`.

## What opening an organization's details collects

`researchStart` (`src/research.ts`) gives the workspace agent the listing, its newest Form 990 and the contact in its newest federal audit. `filings` says where each organization's newest return sits in the IRS's monthly archives, so one return is read by itself. The agent (`workspace/src/gather.ts`) adds what the organization's own website says, and `saveResearch` keeps the result in `research` for 90 days, or for a day when a source did not answer. Nothing is collected for an organization nobody has opened. These tables are reached only through the private `OrganizationDirectory` entry point.

## Organizations added by a steward

`added_organizations` holds what workspace stewards add in the admin directory because none of the tables here held it, in any country or none (`src/added.ts`). It is reached only through the private `OrganizationDirectory` entry point. The public `/mcp` neither lists nor changes it.

## The admin directory's filters

The filters are concept schemes (legal form, standing, tax exemption, cause, asking for donations) in the MyOrgWallet ontology: `domains/myorgwallet/ontology/data.ttl` in the Skills repository. Each concept lists the exact values the registers print for it, and links to its term in the shared organizations ontology. After changing that file, run `npm run gen:concepts` to rewrite `src/concepts.ts`. A value no concept lists is shown as "Other".

`src/facets.ts` keeps a count of every pair of values in each state. The counts stand beside the choices, and they tell a filtered search which index ranges to read. They are refreshed at the end of the 10:00 run and after each load; `npm run load -- counts` refreshes them by hand.

## First loads

`npm run load -- alaska | iowa | outside | colorado | charities | irs` does a first, large load from this machine. D1 pauses for a few seconds during each batch.

## Databases

D1 holds at most 10 GB a database, so the directory is in several. `src/shards.ts` says which has what, and the type checker refuses code that passes a single database where a state decides.

| Database | Binding | Holds |
|---|---|---|
| `sos-lists` | `LISTS` | Every list but the business registers, with the websites, filings, sync positions, filter counts and added organizations. They stay together because queries join them. |
| `sos-mcp` | `DB` | Business registrations (`entities`) of every state without a database of its own. |

To give a state its own database, before its register outgrows the shared one:

1. `npx wrangler d1 create sos-business-tx --location wnam`, then run `schema-business.sql` on it.
2. Bind it in `wrangler.toml` as `BUSINESS_TX`, and add `TX: "BUSINESS_TX"` to `own` in `src/shards.ts`.
3. Load the state's register, deploy, then delete its rows from `sos-mcp`.

## Change it

`npm test`, `npx tsc --noEmit`, then `npm run deploy`. Schema changes are the files in `migrations/`, run once with `npx wrangler d1 execute <database> --remote --file <file>`. `schema-lists.sql` and `schema-business.sql` are the whole schema of each database.

No street, email or home address from a state register or registry is stored or returned, except Colorado's principal address. `audits` and `research` hold work contacts that an organization published in a federal filing or on its website.
