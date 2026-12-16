# SOS Lookup MCP

Organization identity from public records, at https://sos-lookup-mcp.faithnet.ai/mcp. Read-only.

## The 50 state business registers

`src/states/registers.ts` lists every state: who keeps the register, its GLEIF authority code, its search page and how it is read.

| How | States |
| --- | --- |
| Read from the state, live | CO, CT, ID, KY, NJ, NY, OR, PA, TX, VA |
| Read from a file the state publishes, kept in D1 | AK, IA, FL (active nonprofits only). Colorado's copy is used by `organization.search` |
| By hand | The other 37. The search is behind a CAPTCHA or bot check, or its terms or robots.txt refuse automation |

A by-hand state is never worked around. The answer comes from the state's charity registry, GLEIF or OpenCorporates (`via` says which), or is `access_required` with the page where a person can look and the reason. Setting the `OPENCORPORATES_API_TOKEN` secret turns on OpenCorporates.

Limits: IA, FL, NY, OR and TX list active organizations only. VA is a late-2024 extract and gives no standing. NJ gives no standing and cannot be searched by number alone.

## Lists that cover every state

- **IRS tax-exempt organizations**, all 50 states, monthly (`src/irs.ts`).
- **State charity registries** (`src/states/charities.ts`, `charity-search.ts`): CA from its files; MD, MN, OH and SC live. Their status is standing to ask for donations, not whether the organization exists.

## Keeping it current

The Worker does this by itself: Colorado and GLEIF at 09:00 UTC; Alaska, Iowa, California's charities (weekly) and the IRS files (when one changes) at 10:00 UTC. `/health` and `organization.syncStatus` say when each last ran.

**By hand, four times a year:** `npm run load -- florida`, after each release in early January, April, July and October. Florida's file is on an SFTP server that a Worker cannot reach.

`npm run load -- alaska | iowa | colorado | charities | irs` does a first, large load from this machine. D1 pauses for a few seconds during each batch.

## Change it

`npm test`, `npx tsc --noEmit`, then `npm run deploy`. Schema changes are the `migrations-*.sql` files, run once with `npx wrangler d1 execute sos-mcp --remote --file <file>`.

No street, email or home address from a state register or registry is stored or returned, except Colorado's principal address.
