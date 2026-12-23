/** Pages on these are someone's page on a service, so the address says nothing about who it is. */
const shared = /(^|\.)(facebook|fb|instagram|twitter|x|linkedin|youtube|linktr|google|sites\.google|wixsite|wordpress|blogspot|weebly|godaddysites|square|tripod|angelfire|meetup|gofundme|paypal|yelp|tiktok|yahoo|gmail|hotmail|aol|outlook|chamberofcommerce)\.(com|ee|me|site|net|org)$/;
/** "https://www.Grace-Church.org/about" is grace-church.org. Null when it is not an organization's own address. */
export function domainOf(website?: string | null): string | null {
  const host = /^(?:https?:\/*)?(?:www\d?\.)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,})(?:[/:?#].*)?$/i.exec(website?.trim().replace(/\s+/g, "") ?? "")?.[1]?.toLowerCase();
  return host && host.length <= 100 && !host.includes("..") && !shared.test(host) ? host : null;
}
