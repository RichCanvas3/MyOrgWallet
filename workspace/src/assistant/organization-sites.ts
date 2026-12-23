import { organizationImageUrl, organizationSiteUrl, sitePlatforms,
  type OrganizationSite, type Source } from '../../../sos-lookup-mcp/src/profile/organization-research.js';
import { matchesOrganization } from '../../../sos-lookup-mcp/src/profile/research-sites.js';

const attr = (tag: string, key: string) =>
  new RegExp('\\s' + key + '\\s*=\\s*(["\'])([^"\']{1,420})\\1', 'i').exec(tag)?.[2];

// No download here. Only the exact public assets approved for the thumbnail
// proxy are eligible, in order of logo, share image, then favicon.
function imageFrom(html: string, page: URL) {
  const images: string[] = [];
  for (const [tag, type] of html.matchAll(/<(img|meta|link)\b[^<>]{1,2048}>/gi)) {
    let weight: number;
    let src: string | undefined;
    if (type.toLowerCase() === 'img' && /\blogo\b/i.test(tag)) {
      weight = 0;
      src = attr(tag, 'src');
    } else if (type.toLowerCase() === 'meta' && (attr(tag, 'property') || attr(tag, 'name')) === 'og:image') {
      weight = 1;
      src = attr(tag, 'content');
    } else if (type.toLowerCase() === 'link' && /^(?:shortcut icon|icon|apple-touch-icon)$/i.test(attr(tag, 'rel') ?? '')) {
      weight = 2;
      src = attr(tag, 'href');
    } else continue;
    if (!src) continue;
    try {
      const url = new URL(src, page);
      if (url.search === '?v=1') url.search = '';
      if (url.origin === page.origin && organizationImageUrl(url.href)) images[weight] ??= url.href;
    } catch { /* Malformed media never suppresses other findings. */ }
  }
  return images.find(Boolean);
}

// Called only after a verified staff/office page was read, with hidden HTML
// removed. Never derive organizational profiles from people or search results.
export function publishedSites(source: Source, html: string): OrganizationSite[] | undefined {
  if (!['ok', 'partial'].includes(source.outcome)) return;
  const page = new URL(source.url);
  const refs = [source.id], image = imageFrom(html, page);
  const sites: OrganizationSite[] = [{platform:'Website', url:page.origin + '/', refs, ...(image ? {image} : {})}];
  const links = new Set<string>();
  for (const [, footer] of html.matchAll(/<footer\b[^>]*>([\s\S]*?)<\/footer>/gi)) {
    for (const [tag] of footer.matchAll(/<a\b[^<>]{1,2048}>/gi)) {
      const href = attr(tag, 'href');
      if (href?.startsWith('https://') && links.size < 120) links.add(href.replace(/\?(?:hl=en|view_as=subscriber)$/, '')
        .replace(/^(https:\/\/(?:www\.)?linkedin\.com\/company\/[a-z0-9-]+\/)about\/?\?viewAsMember=true$/i, '$1'));
    }
  }
  for (const platform of sitePlatforms) {
    if (platform === 'Website' || platform === 'Other') continue;
    const matches = new Set<string>();
    for (const link of links) {
      const url = organizationSiteUrl(platform, link);
      if (url && matchesOrganization(page.href, url)) matches.add(url);
    }
    if (matches.size === 1) sites.push({platform, url:[...matches][0], refs});
  }
  return sites;
}
