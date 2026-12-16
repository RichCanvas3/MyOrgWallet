// Websites, kept apart from the records because one organization is often in several lists. A website is held under the
// organization's EIN where there is one, and otherwise under the charity registration or place that printed it.
import { insertMany } from "./states/nonprofits";

/** Pages on these are someone's page on a service, so the address says nothing about who it is. */
const shared = /(^|\.)(facebook|fb|instagram|twitter|x|linkedin|youtube|linktr|google|sites\.google|wixsite|wordpress|blogspot|weebly|godaddysites|square|tripod|angelfire|meetup|gofundme|paypal|yelp|tiktok|yahoo|gmail|hotmail|aol|outlook|chamberofcommerce)\.(com|ee|me|site|net|org)$/;
/** "https://www.Grace-Church.org/about" is grace-church.org. Null when it is not an organization's own address. */
export function domainOf(website?: string | null): string | null {
  const host = /^(?:https?:\/*)?(?:www\d?\.)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,})(?:[/:?#].*)?$/i.exec(website?.trim().replace(/\s+/g, "") ?? "")?.[1]?.toLowerCase();
  return host && host.length <= 100 && !host.includes("..") && !shared.test(host) ? host : null;
}
export interface Website { owner: string; domain: string; url: string; source: string }
/** The address to open. What was printed is kept only where it has a page as well as a domain. */
export function website(owner: string, printed: string | null | undefined, source: string): Website | null {
  const domain = domainOf(printed), path = printed?.trim().replace(/^https?:\/*/i, "").replace(/^[^/]*/, "") ?? "";
  return domain ? { owner, domain, source, url: (/^http:/i.test(printed!.trim()) ? "http://" : "https://") + domain + (/^\/[\w./~%-]{1,150}$/.test(path) ? path : "") } : null;
}
export const storeWebsites = (db: D1Database, rows: Website[]) => insertMany(db, "websites", "owner, domain, url, source", rows.map((w) => [w.owner, w.domain, w.url, w.source]));

/** What a person typed, as the start of a domain: "www.gracechurch.org/visit", "gracechurch.org" or "gracechurch". */
export const wantedDomain = (typed: string) => domainOf(typed) ?? (typed.toLowerCase().replace(/^https?:\/*/, "").replace(/^www\./, "").split(/[/?#]/)[0]!.replace(/[^a-z0-9.-]/g, "").slice(0, 100));
/** Each owner's website. The one a state or the IRS printed comes before the map's. */
export async function websitesOf(db: D1Database, owners: string[]): Promise<Map<string, Website>> {
  const { results } = await db.prepare("SELECT w.* FROM json_each(?) j CROSS JOIN websites w ON w.owner = j.value ORDER BY w.source = 'Overture Maps' DESC").bind(JSON.stringify([...new Set(owners)])).all<Website>();
  return new Map(results.map((w) => [w.owner, w]));
}
/** Owners whose website is this one, then those whose website starts the same way. */
export async function ownersAt(db: D1Database, typed: string, limit = 60): Promise<Website[]> {
  const domain = wantedDomain(typed);
  if (domain.length < 3) return [];
  const { results } = await db.prepare("SELECT * FROM websites WHERE domain >= ?1 AND domain < ?1 || '~' ORDER BY domain = ?1 DESC, length(domain), domain, owner LIMIT ?2").bind(domain, limit).all<Website>();
  return results;
}
