// SOS Lookup MCP: organization identity. Business registers of all 50 states (states/registers.ts says how each is read;
// Colorado, Alaska, Iowa and Florida nonprofits are synced into D1), state charity
// registries (states/charities.ts), the IRS exempt organizations files of all 50 states and GLEIF's registration authority directory are synced once a day; Colorado charity, trade
// name and filing datasets, GLEIF LEIs and the optional OpenCorporates, SAM.gov and SEC sources are read live.
// Tools are read-only at /mcp; syncing runs only on the schedule.
import { WorkerEntrypoint } from "cloudflare:workers";
import { addOrganization, flagHeld, removeOrganization } from "./added";
import { importAuthorities } from "./authorities";
import { researchStart, saveResearch } from "./research";
import { browse, filterOptions, profile } from "./directory";
import { countFacets } from "./facets";
import type { DirectoryEntry, DirectoryQuery, NewOrganization, Research } from "./records";
import { colorado } from "./colorado";
import { socrata } from "./colorado-live";
import { syncAllNonprofits } from "./irs";
import { mcpResponse } from "./mcp";
import { RefError, type Context } from "./organization";
import { readSync } from "./store";
import { files, syncFile } from "./states/files";
import { stateLists, syncStateList } from "./states/nonprofits";
import { registries, syncRegistry } from "./states/charities";
import { syncSource } from "./sync";

export interface Env {
  DB: D1Database;
  /** Optional Socrata app token: higher open-data rate limits. */
  SOCRATA_APP_TOKEN?: string;
  /** Optional live sources: each is skipped (and reported "not configured") without its credential. */
  OPENCORPORATES_API_TOKEN?: string;
  SAM_API_KEY?: string;
  /** The SEC requires "<operator> <contact email>" as the User-Agent. */
  SEC_USER_AGENT?: string;
}

const sources = (env: Env) => [colorado(env.SOCRATA_APP_TOKEN)];
const context = (env: Env): Context => ({
  db: env.DB,
  sources: sources(env),
  query: socrata(env.SOCRATA_APP_TOKEN),
  openCorporatesToken: env.OPENCORPORATES_API_TOKEN,
  samKey: env.SAM_API_KEY,
  secUserAgent: env.SEC_USER_AGENT,
  socrataToken: env.SOCRATA_APP_TOKEN,
});

// Named RPC entry point for the MyOrgWallet workspace. Never mounted on public /mcp.
export class OrganizationDirectory extends WorkerEntrypoint<Env> {
  async browse(query: DirectoryQuery) {
    return browse(this.env.DB, query).catch(directoryError);
  }
  async filters(query: DirectoryQuery) {
    return filterOptions(this.env.DB, query).catch(directoryError);
  }
  async profile(ref: string, name: string) {
    return profile(context(this.env), ref, name).catch(directoryError);
  }
  /** What is known about one listing, and what was collected before. `again` reads the filings even when that is recent. */
  async researchStart(key: string, again = false) {
    return researchStart(context(this.env), key, again).catch(directoryError);
  }
  async saveResearch(research: Research) {
    return saveResearch(this.env.DB, research);
  }
  /** Marks the entries the directory already has. */
  async flag(entries: DirectoryEntry[]) {
    return flagHeld(this.env.DB, entries);
  }
  async add(organization: NewOrganization, by: string) {
    return addOrganization(this.env.DB, organization, by).catch(directoryError);
  }
  async remove(id: string) {
    return removeOrganization(this.env.DB, id);
  }
}
function directoryError(error: unknown) {
  if (error instanceof RefError) return { error: error.message };
  throw error;
}

async function logged(name: string, db: D1Database, key: string, run: () => Promise<unknown>) {
  try {
    console.log(name, JSON.stringify(await run()));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn(name + " failed", message);
    await db.prepare("UPDATE sync_state SET last_error = ? WHERE state = ?").bind(message.slice(0, 500), key).run().catch(() => {});
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return mcpResponse(request, context(env));
    if (pathname === "/health") {
      const states = await Promise.all(
        ["CO", "AK", "FL", "IA", "CHARITY:CA", "IRS:CO", "GLEIF:RA"].map(async (s) => {
          const sync = await readSync(env.DB, s);
          return { source: s, phase: sync?.phase ?? "not started", lastRun: sync?.last_run ?? null };
        }),
      );
      return Response.json({ ok: true, server: "sos-lookup-mcp", title: "SOS Lookup MCP", mcp: "/mcp", states }, { headers: { "cache-control": "no-store" } });
    }
    return new Response("Not found", { status: 404 });
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    // The published files: Alaska's and Iowa's registers and the charity registries once a week each, then the IRS file of
    // every state that has a new one.
    if (event.cron !== "0 9 * * *") {
      const until = Date.now() + 11 * 60_000;
      ctx.waitUntil((async () => {
        // One register file a day, the first that is due. Together they would pass the time one run is allowed.
        for (const file of files) {
          let due = true;
          await logged("Register file", env.DB, file.state, async () => { const r = await syncFile(env.DB, file); due = !("skipped" in r); return r; });
          if (due) break;
        }
        for (const list of stateLists) {
          let due = true;
          await logged("State nonprofits", env.DB, "NONPROFITS:" + list.state, async () => { const r = await syncStateList(env.DB, list); due = !("skipped" in r); return r; });
          if (due) break;
        }
        for (const registry of registries) await logged("Charity registry", env.DB, "CHARITY:" + registry.state, () => syncRegistry(env.DB, registry));
        await logged("IRS sync", env.DB, "IRS:CO", () => syncAllNonprofits(env.DB, until));
        // Last, so the counts beside the admin directory's filters include whatever this run and the 09:00 run changed.
        await logged("Filter counts", env.DB, "FACETS", () => countFacets(env.DB));
      })());
      return;
    }
    const deadline = Date.now() + 8 * 60_000;
    ctx.waitUntil(
      (async () => {
        // The small weekly list first; then the Secretary of State pages for the rest of the run.
        await logged("GLEIF authorities", env.DB, "GLEIF:RA", () => importAuthorities(env.DB));
        for (const source of sources(env))
          await logged("SOS sync", env.DB, source.state, () => syncSource(env.DB, source, { maxPages: 20, deadline }));
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
