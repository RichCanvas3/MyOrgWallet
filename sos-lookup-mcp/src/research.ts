// What the workspace agent starts from when a steward opens an organization's details: the listing here, its newest Form 990
// read from the IRS's own archive, and the contact in its newest federal audit. The agent adds what the organization's own
// website says and saves the result here. Nothing is collected for an organization nobody has opened.
import { entryOf, profile } from "./directory";
import type { Context } from "./organization";
import { RefError } from "./organization";
import { entryKey, type Audit, type Research, type ResearchStart, type Return990 } from "./records";
import { matchKey } from "./store";
import { domainOf, website, websitesOf } from "./websites";
import { crc32, inflate64 } from "./inflate64";
import { readPublicSource, returnFigures } from "./public-source";

export const ARCHIVES = "https://apps.irs.gov/pub/epostcard/990/xml/";
const DAY = 86400_000;
type Filing = { object_id: string; archive: string; start: number; size: number; form: string; period: string };

/** One filing out of an archive of tens of thousands: a ranged read of its entry, unpacked. */
export async function readFiling(f: Filing, fetcher: typeof fetch = fetch): Promise<string> {
  // The entry's own header repeats its name and can carry a few more bytes than the table of contents says.
  const res = await fetcher(ARCHIVES + f.archive + ".zip", { headers: { "user-agent": "org-directory/1", range: `bytes=${f.start}-${f.start + f.size + 600}` }, signal: AbortSignal.timeout(15_000) });
  if (res.status !== 206) throw Error("The IRS archive returned " + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer()), view = new DataView(bytes.buffer);
  if (view.getUint32(0, true) !== 0x04034b50 || !new TextDecoder("latin1").decode(bytes.subarray(30, 30 + view.getUint16(26, true))).includes(f.object_id)) throw Error("The IRS archive has changed");
  const from = 30 + view.getUint16(26, true) + view.getUint16(28, true), packed = bytes.subarray(from, from + f.size);
  const how = view.getUint16(8, true), sum = view.getUint32(14, true);
  const whole = how === 0 ? packed : how === 9 ? inflate64(packed) : new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  // A zero sum here means it was written after the file instead.
  if (sum && crc32(whole) !== sum) throw Error("The filing did not unpack correctly");
  return new TextDecoder().decode(whole);
}

const fresh = (r: Research | null) => !!r && r.version === 1 && Date.now() - Date.parse(r.collected) < (r.partial ? DAY : 90 * DAY);
export async function researchStart(ctx: Context, key: string, again: boolean): Promise<ResearchStart> {
  if (typeof key !== "string" || !key || key.length > 300) throw new RefError("Choose an organization.");
  const entry = await entryOf(ctx.db, key), ref = entry ? entry.ref : /^(RA\d+|ein|lei|US-CO-SOS-CHARITIES):/.test(key) ? key : null, failed: string[] = [];
  if (!entry && !ref) throw new RefError("This organization is not in the directory. Add it first.");
  let ein = entry?.ein?.replace(/\D/g, "") || null;
  // A collected record is kept under the EIN when the listing itself gives one, so every listing of it shows the same.
  const owner = ein ? "ein:" + ein : entry ? entryKey(entry) ?? key : key;
  const row = await ctx.db.prepare("SELECT data FROM research WHERE owner = ?").bind(owner).first<{ data: string }>(), saved = row ? JSON.parse(row.data) as Research : null;
  const place = /^(.*), ([A-Z]{2})$/.exec(entry?.address ?? "");
  const start: ResearchStart = {
    owner, name: entry?.name ?? saved?.name ?? "", ein, einLinked: false, city: place?.[1] ?? entry?.place?.city ?? null, state: place?.[2] ?? entry?.record?.state ?? null,
    website: entry?.website ?? null, websiteSource: entry?.website ? entry.websiteSource ?? entry.source : null, register: null, saved, current: !again && fresh(saved), filing: null, audit: null, listed: null, failed,
  };
  if (start.current) return start;
  if (ref) {
    const found = await profile(ctx, ref, entry?.name ?? "").catch(() => { failed.push("The register"); return null; }), org = found?.organization;
    if (org) {
      start.name ||= org.legalName; start.website ??= org.website; if (org.website && !start.websiteSource) start.websiteSource = "register";
      const id = org.identifiers.find((i) => i.scheme === "ein"), value = id?.value.replace(/\D/g, "");
      if (!ein && value && /^\d{9}$/.test(value)) { ein = start.ein = value; start.einLinked = org.evidence.find((e) => e.id === id!.evidence)?.confidence === "probable"; }
      const reg = org.registrations[0];
      start.register = { title: reg?.authorityName ?? entry?.source ?? "Register", url: reg?.url ?? null, date: entry?.record?.updated?.slice(0, 10) ?? null, formed: org.formed, people: (found!.people?.people ?? []).map((p) => ({ name: p.name, role: p.role })) };
    }
  }
  if (!start.name) throw new RefError("This organization could not be read. Try again.");
  if (!ein && start.state) {
    // One exempt organization in the state with this name, and in this town when the listing gives one.
    const { results } = await ctx.db.prepare("SELECT ein, city FROM nonprofits WHERE state = ? AND match_key = ? LIMIT 20").bind(start.state, matchKey(start.name)).all<{ ein: string; city: string | null }>();
    const here = start.city ? results.filter((n) => n.city?.toUpperCase() === start.city!.toUpperCase()) : results;
    if (here.length === 1) { ein = start.ein = here[0]!.ein; start.einLinked = true; }
  }
  if (ein && !start.website) {
    const site = (await websitesOf(ctx.db, ["ein:" + ein])).get("ein:" + ein);
    if (site) { start.website = site.url; start.websiteSource = site.source; }
  }
  if (ein) {
    const [filing, audit, listed] = await Promise.all([
      newestReturn(ctx, ein).catch(() => { failed.push("The Form 990"); return null; }),
      ctx.db.prepare("SELECT report_id, year, accepted, contact, contact_title, email, phone, signer, signer_title FROM audits WHERE ein = ?").bind(ein).first<Audit>(),
      listedFigures(ctx, ein).catch(() => null),
    ]);
    Object.assign(start, { filing, audit, listed });
  }
  return start;
}

async function newestReturn(ctx: Context, ein: string): Promise<Return990 | null> {
  const f = await ctx.db.prepare("SELECT * FROM filings WHERE ein = ?").bind(ein).first<Filing>();
  if (f) try {
    // The archive itself is hundreds of megabytes, so a person is sent to the IRS's search instead.
    return returnFigures(await readFiling(f), ein, "https://projects.propublica.org/nonprofits/organizations/" + Number(ein));
  } catch (e) { console.warn("IRS archive", e instanceof Error ? e.message : ""); }
  const older = await readPublicSource({ pay: true }, { source: "irs-form-990", ein }) as { outcome: string; record: Return990 | null; url: string };
  if (older.outcome === "not_found_in_source") return null;
  if (!older.record) throw Error(older.outcome);
  return { ...older.record, url: older.url };
}
async function listedFigures(ctx: Context, ein: string): Promise<ResearchStart["listed"]> {
  const r = await readPublicSource({}, { source: "propublica-nonprofit-explorer", ein }) as { record: { organization: Record<string, unknown> } | null };
  const o = r.record?.organization, period = String(o?.tax_period ?? ""), n = (v: unknown) => typeof v === "number" ? v : null;
  return o && /^\d{4}-\d\d/.test(period) ? { year: period.slice(0, 7), revenue: n(o.revenue_amount), assets: n(o.asset_amount) } : null;
}

export async function saveResearch(db: D1Database, r: Research) {
  const data = JSON.stringify(r);
  if (data.length > 200_000) throw Error("The collected record is too long.");
  const site = r.website && domainOf(r.website.value) && /^(ein|charity|overture|nces):/.test(r.owner) ? website(r.owner, r.website.value, r.sources.find((s) => s.id === r.website!.from[0])?.title ?? "Website") : null;
  await db.batch([
    db.prepare("INSERT OR REPLACE INTO research (owner, name, data, collected) VALUES (?, ?, ?, ?)").bind(r.owner, r.name, data, r.collected),
    // A website found this way also makes the organization findable by it.
    ...(site ? [db.prepare("INSERT OR IGNORE INTO websites (owner, domain, url, source) VALUES (?, ?, ?, ?)").bind(site.owner, site.domain, site.url, site.source)] : []),
  ]);
  return { saved: r.owner };
}
