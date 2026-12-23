// SOS Lookup MCP: organization identity. Business registers of all 50 states (states/registers.ts says how each is read;
// Colorado, Alaska, Iowa and Florida nonprofits are synced into D1), state charity
// registries (states/charities.ts), the IRS exempt organizations files of all 50 states and GLEIF's registration authority directory are synced once a day; Colorado charity, trade
// name and filing datasets, GLEIF LEIs and the optional OpenCorporates, SAM.gov and SEC sources are read live.
// Tools are read-only at /mcp; syncing runs only on the schedule.
import { duplicatesOf, mergeProfiles } from "./merge";
import { open } from "./shards";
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
import { people } from "./people";
import { claim, claimable, claims, decideClaim } from "./claims";
import { structure } from "./community";
import type { ClaimFind } from "./profile/claims";
import type { PeopleQuery, ProfileQuery, ProfileStore, Steward } from "./profile/directory";
import * as profiles from "./profiles";
import { Refusal } from "./profile/fields";

export interface Env {
  /** Every list but the business registers (src/shards.ts). */
  LISTS: D1Database;
  /** Business registrations. */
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
  db: open(env),
  sources: sources(env),
  query: socrata(env.SOCRATA_APP_TOKEN),
  openCorporatesToken: env.OPENCORPORATES_API_TOKEN,
  samKey: env.SAM_API_KEY,
  secUserAgent: env.SEC_USER_AGENT,
  socrataToken: env.SOCRATA_APP_TOKEN,
});

// Named RPC entry point for the MyOrgWallet workspace. Never mounted on public /mcp.
export class OrganizationDirectory extends WorkerEntrypoint<Env> implements ProfileStore {
  async browse(query: DirectoryQuery) {
    return browse(open(this.env), query).catch(directoryError);
  }
  async filters(query: DirectoryQuery) {
    return filterOptions(open(this.env), query).catch(directoryError);
  }
  async profile(ref: string, name: string) {
    return profile(context(this.env), ref, name).catch(directoryError);
  }
  /** What is known about one listing, and what was collected before. `again` reads the filings even when that is recent. */
  async researchStart(key: string, again = false) {
    return researchStart(context(this.env), key, again).catch(directoryError);
  }
  async saveResearch(research: Research) {
    return saveResearch(open(this.env), research);
  }
  /** Marks the entries the directory already has. */
  async flag(entries: DirectoryEntry[]) {
    return flagHeld(open(this.env), entries);
  }
  async add(organization: NewOrganization, by: string) {
    return addOrganization(open(this.env), organization, by).catch(directoryError);
  }
  async remove(id: string) {
    return removeOrganization(open(this.env), id);
  }
  // The profiles and people MyOrgWallet keeps. The workspace has checked that `by` is a steward.
  async profiles(query: ProfileQuery) { return kept(profiles.profilesPage(this.env.LISTS, query)); }
  async people(query: PeopleQuery) { return kept(people(this.env.LISTS, query)); }
  async openListing(key: string, by: Steward) { return kept(profiles.openListing(open(this.env), key, by)); }
  async readProfile(id: string) { return kept(profiles.readProfile(this.env.LISTS, id)); }
  async personIds(id: string) { return kept(profiles.personIds(this.env.LISTS, id)); }
  async structure(id: string) { return kept(structure(this.env.LISTS, id)); }
  async claimable(query: ClaimFind) { return kept(claimable(this.env.LISTS, query)); }
  async claim(args: Parameters<typeof claim>[1], by: Steward) { return kept(claim(this.env.LISTS, args, by)); }
  async claims(account?: string) { return kept(claims(this.env.LISTS, account)); }
  async decideClaim(args: Parameters<typeof decideClaim>[1], by: Steward) { return kept(decideClaim(this.env.LISTS, args, by)); }
  async recordProfile(args: Record<string, unknown>, by: Steward) { return kept(profiles.recordProfile(this.env.LISTS, args, by)); }
  async markProfile(args: Record<string, unknown>, by: Steward) { return kept(profiles.markProfile(this.env.LISTS, args, by)); }
  async mergeProfiles(args: Record<string, unknown>, by: Steward) { return kept(mergeProfiles(this.env.LISTS, args, by)); }
  async duplicates(id: string) { return kept(duplicatesOf(this.env.LISTS, id)); }
  async researchSeed(args: Record<string, unknown>) { return kept(profiles.profileResearchSeed(this.env.LISTS, args)); }
  async keepResearch(args: Record<string, unknown>, result: unknown, by: Steward) { return kept(profiles.keepResearch(this.env.LISTS, args, result, by)); }
  async readDiscussion(by: Steward, id: string, person?: string) { return kept(profiles.readDiscussion(this.env.LISTS, by, id, person)); }
  async keepDiscussion(by: Steward, id: string, requestId: string, entries: unknown, person?: string) { return kept(profiles.keepDiscussion(this.env.LISTS, by, id, requestId, entries, person)); }
  async readImage(id: string, about: string) { return kept(profiles.readImage(this.env.LISTS, id, about)); }
  async keepImage(by: Steward, id: string, about: string, image: unknown) { return kept(profiles.keepImage(this.env.LISTS, by, id, about, image)); }
  async readPhotos(refs: unknown) { return kept(profiles.readPhotos(this.env.LISTS, refs)); }
  async photographed(id: string) { return kept(profiles.photographed(this.env.LISTS, id)); }
}
/** What another system's own directory may copy, over a service binding the operator set up: each organization's public details and
 *  directory ID, and of each person there the directory ID, name, title and the photo the organization's own page shows of them
 *  (the owner's decision, 2026-12-23). No email, phone, LinkedIn, note or street leaves here. */
export class DirectoryFeed extends WorkerEntrypoint<Env> {
  async profile(ref: string) { return kept(profiles.published(this.env.LISTS, ref)); }
  async page(query: ProfileQuery) { return kept(profiles.publishedPage(this.env.LISTS, query)); }
  async people(ref: string) { return kept(profiles.publishedPeople(this.env.LISTS, ref)); }
}
/** A refusal crosses the binding as data: an error thrown there loses its status. As text, so the binding has one simple type. */
async function kept(work: Promise<unknown>): Promise<string> {
  try { return JSON.stringify({ value: await work }); }
  catch (e) { if (e instanceof Refusal) return JSON.stringify({ error: e.message, status: e.status }); throw e; }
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
          const sync = await readSync(open(env), s);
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
          await logged("Register file", open(env), file.state, async () => { const r = await syncFile(open(env), file); due = !("skipped" in r); return r; });
          if (due) break;
        }
        for (const list of stateLists) {
          let due = true;
          await logged("State nonprofits", open(env), "NONPROFITS:" + list.state, async () => { const r = await syncStateList(open(env), list); due = !("skipped" in r); return r; });
          if (due) break;
        }
        for (const registry of registries) await logged("Charity registry", open(env), "CHARITY:" + registry.state, () => syncRegistry(open(env), registry));
        await logged("IRS sync", open(env), "IRS:CO", () => syncAllNonprofits(open(env), until));
        // Last, so the counts beside the admin directory's filters include whatever this run and the 09:00 run changed.
        await logged("Filter counts", open(env), "FACETS", () => countFacets(open(env)));
      })());
      return;
    }
    const deadline = Date.now() + 8 * 60_000;
    ctx.waitUntil(
      (async () => {
        // The small weekly list first; then the Secretary of State pages for the rest of the run.
        await logged("GLEIF authorities", open(env), "GLEIF:RA", () => importAuthorities(open(env)));
        for (const source of sources(env))
          await logged("SOS sync", open(env), source.state, () => syncSource(open(env), source, { maxPages: 20, deadline }));
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
