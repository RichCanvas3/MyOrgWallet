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
- **State charity registries** (`src/states/charities.ts`, `charity-search.ts`): CA and CT from their files; MD, MN, OH and SC live; KS, KY, MS, ND, NH and OR from files a person downloads. Their status is standing to ask for donations, not whether the organization exists.

## Keeping it current

The Worker does this by itself: Colorado and GLEIF at 09:00 UTC; at 10:00 UTC one register file that is due (Alaska, Iowa, and the out-of-state rows of New York, Oregon and Connecticut, each weekly), California's and Connecticut's charities (weekly) and the IRS files (when one changes). `/health` and `organization.syncStatus` say when each last ran.

**By hand, four times a year:** `npm run load -- florida`, after each release in early January, April, July and October. Florida's file is on an SFTP server that a Worker cannot reach. It is 1.8 GB and takes about two hours to download and load.

**When a person has downloaded a newer charity list:** `npm run load -- charity-file KS|KY|MS|ND|NH|OR <path>` (`--check` only reads it). These states' sites refuse automated requests, so nothing here fetches them. `scripts/charity-files.ts` has one reader for each state's file. KS, KY, MS, ND and NH print no EIN; OR does. ND is only the 300 or so nonprofits licensed for charitable gaming. MS prints no number either, so a charity's name and city stand in for one. A new state needs a reader there and an entry in `src/states/charities.ts`, deployed before its rows are loaded.

## Organizations added by a steward

`added_organizations` holds what workspace stewards add in the admin directory because none of the tables here held it, in any country or none (`src/added.ts`). It is reached only through the private `OrganizationDirectory` entry point. The public `/mcp` neither lists nor changes it.

## The admin directory's filters

The filters are concept schemes (legal form, standing, tax exemption, cause, asking for donations) in the MyOrgWallet ontology: `domains/myorgwallet/ontology/data.ttl` in the Skills repository. Each concept lists the exact values the registers print for it, and links to its term in the shared organizations ontology. After changing that file, run `npm run gen:concepts` to rewrite `src/concepts.ts`. A value no concept lists is shown as "Other".

`src/facets.ts` keeps a count of every pair of values in each state. The counts stand beside the choices, and they tell a filtered search which index ranges to read. They are refreshed at the end of the 10:00 run and after each load; `npm run load -- counts` refreshes them by hand.

## First loads

`npm run load -- alaska | iowa | outside | colorado | charities | irs` does a first, large load from this machine. D1 pauses for a few seconds during each batch.

## Change it

`npm test`, `npx tsc --noEmit`, then `npm run deploy`. Schema changes are the `migrations-*.sql` files, run once with `npx wrangler d1 execute sos-mcp --remote --file <file>`.

No street, email or home address from a state register or registry is stored or returned, except Colorado's principal address.
