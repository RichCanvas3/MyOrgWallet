// Shared by the private workspace, vault and source adapters. A valid URL is
// only a destination. Its attribution to the organization requires evidence.
export const sitePlatforms = ['Website', 'LinkedIn', 'Facebook', 'Instagram', 'YouTube', 'X', 'TikTok', 'Other'] as const;
export type SitePlatform = typeof sitePlatforms[number];

const socialDomains = ['linkedin.com','facebook.com','instagram.com','youtube.com','twitter.com','x.com','tiktok.com'];
const reserved = /^(?:about|account|accounts|admin|auth|business|channels|company|connect|contact|dialog|directory|direct|events|explore|feed|friends|groups|help|home|i|in|intent|jobs|login|logout|marketplace|messages|pages|people|photo|photos|plugins|posts|privacy|profile|redirect|reel|reels|results|search|settings|share|sharer|signup|stories|terms|videos|watch)(?:\.php)?$/i;
const profile = /^\/([a-z0-9][a-z0-9._-]{1,95})\/?$/i;

/** Sites that list other organizations. A page there is about an organization and is never its own website. */
const directories = /(?:^|\.)(?:propublica\.org|guidestar\.org|candid\.org|charitynavigator\.org|causeiq\.com|idealist\.org|greatnonprofits\.org|coloradogives\.org|volunteermatch\.org|taxexemptworld\.com|nonprofitlight\.com|nonprofitfacts\.com|opencorporates\.com|bizapedia\.com|wikipedia\.org|eventbrite\.com|gofundme\.com|every\.org|benevity\.org|charities\.org|yelp\.com|mapquest\.com|crunchbase\.com|zoominfo\.com|dnb\.com)$/i;
export const isDirectorySite = (value: unknown) => { try { return directories.test(new URL(String(value)).hostname); } catch { return false; } };

/** Canonical HTTPS address, with no credentials, tracking parameters, redirects or person-search URLs. */
export function organizationSiteUrl(platform: unknown, value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 400 || !/^https:\/\/[A-Za-z0-9.-]+(?:\/[A-Za-z0-9_@./~-]*)?$/.test(value) ||
      /[\s\u0000-\u001f]|\/\.{1,2}(?:\/|$)/.test(value)) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  const host = url.hostname.replace(/^www\./, ''), path = url.pathname;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host) ||
      /(?:^|\.)(?:local|internal|invalid|localhost|onion|arpa|lan)$|(?:^|\.)xn--/.test(host) ||
      path.includes('//') || /\.{2}/.test(path)) return null;
  if (platform === 'Website' || platform === 'Other') {
    if (socialDomains.some(site => host === site || host.endsWith('.' + site)) ||
        /(?:^|\.)(?:google\.com|bing\.com|duckduckgo\.com|bit\.ly|t\.co|tinyurl\.com|fb\.com|lnkd\.in|youtu\.be)$/.test(host) ||
        /^\/(?:search|redirect|share|login|logout|go|out|url)(?:\/|$)/i.test(path)) return null;
    return url.href;
  }
  const handle = profile.exec(path)?.[1];
  if (handle && reserved.test(handle)) return null;
  switch (platform) {
    case 'LinkedIn': return host === 'linkedin.com' && /^\/(?:company|school)\/[a-z0-9][a-z0-9-]{1,96}\/?$/i.test(path)
      ? 'https://www.linkedin.com' + path : null;
    case 'Facebook': return host === 'facebook.com' && handle && !/^\d+$/.test(handle) ? 'https://www.facebook.com' + path : null;
    case 'Instagram': return host === 'instagram.com' && handle && /^[a-z0-9_.]{2,30}$/i.test(handle) ? 'https://www.instagram.com' + path : null;
    case 'YouTube': return host === 'youtube.com' && /^\/(?:@[a-z0-9_.-]{2,60}|channel\/UC[a-z0-9_-]{22}|(?:c|user)\/[a-z0-9_.-]{2,64})\/?$/i.test(path)
      ? 'https://www.youtube.com' + path : null;
    case 'X': return ['twitter.com','x.com'].includes(host) && handle && /^[a-z0-9_]{2,15}$/i.test(handle) ? 'https://x.com' + path : null;
    case 'TikTok': return host === 'tiktok.com' && /^\/@[a-z0-9_.]{2,24}\/?$/i.test(path) ? 'https://www.tiktok.com' + path : null;
    default: return null;
  }
}

// Only these exact public, static assets may be fetched by the same-site
// thumbnail proxy. A URL supplied by a lead or a search result grants no access.
const approvedImages = new Set([
  'https://www.casajeffcogilpin.com/wp-content/uploads/2023/01/casa-logo-2.webp',
  'https://www.casajeffcogilpin.com/wp-content/uploads/2026/06/cropped-Untitled-design-39-192x192.webp',
  'https://justicedefensefund.org/img/default-share-image.jpg',
  'https://justicedefensefund.org/img/favicon.png',
  'https://illuminatecolorado.org/wp-content/uploads/2026/03/10_year_illuminate-scaled.png',
  'https://illuminatecolorado.org/wp-content/uploads/2020/10/cropped-Website-Icon-192x192.png',
]);
export function organizationImageUrl(value: unknown): string | null {
  return typeof value === 'string' && approvedImages.has(value) ? value : null;
}
