import type { Dossier, OrganizationSite, Registries, Seed } from './organization-research';
import { organizationImageUrl, organizationSiteUrl } from './organization-sites';

// These are the only official pages the adapter reads. A returned link never
// becomes a fetch target. Keep the evidence validator on the same list.
export const casaStaff = 'https://www.casajeffcogilpin.com/our-staff/';
export const officialPages = [
  { format: 'members', name: 'Counter Trafficking Group', ein: '352704282', corporate: '20211113940', charity: '20243009514',
    url: 'https://tctg.org/members', programs: 'https://tctg.org/' },
  { format: 'office', name: 'Justice Defense Fund', ein: '851451255', corporate: '20201518921', charity: '20243023239',
    url: 'https://justicedefensefund.org/contact/' },
  { format: 'illuminate', name: 'Illuminate Colorado', ein: '571185029', corporate: '20031242136', charity: '20083006583',
    url: 'https://illuminatecolorado.org/meet-our-team/' },
  { format: 'voices', name: 'Voices for Children', ein: '840984449', corporate: '19871613112', charity: '20023003132',
    url: 'https://vfcboulder.org/our-team' },
] as const;

export function domain(value: string) {
  try {
    if (value.length > 200 || /[\s@\\]/.test(value)) return '';
    const url = new URL(value.includes('://') ? value : 'https://' + value);
    const host = url.hostname.replace(/^www\./, '');
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password ||
        !/^[a-z0-9][a-z0-9-]{1,61}\.(?:org|com|net|edu|gov|us|foundation|ngo|community)$/.test(host) ||
        /^(?:facebook|linkedin|instagram|x|youtube|twitter|tiktok|gmail|outlook|yahoo|wordpress|wixsite)\./.test(host)) return '';
    return host;
  } catch { return ''; }
}

/** Return only the website stated on one unambiguous public filing. */
export function filedSite(registry: Registries): OrganizationSite | undefined {
  const source = registry.sources.find(s => s.id === 'co-charity');
  if (!registry.resolved || !source || !['ok','partial'].includes(source.outcome) ||
      !source.url.startsWith('https://data.colorado.gov/resource/37wu-kn3g.json?')) return;
  const sites = registry.findings.filter(f => f.label === 'Website');
  if (sites.length !== 1 || !sites[0].refs.includes(source.id)) return;
  const value = sites[0].value;
  if (typeof value !== 'string' || !domain(value)) return;
  const url = organizationSiteUrl('Website', 'https://' + value.replace(/^https?:\/\//i, ''));
  if (url && new URL(url).pathname === '/') return {platform:'Website', url, refs:[source.id]};
}

// A footer can promote its founder, partners or sponsors. A valid social
// destination alone is not evidence that the account represents this entity.
export function matchesOrganization(page: string, url: string) {
  const alias = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const slug = alias(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '');
  const host = domain(page);
  const approved = officialPages.find(p => p.url === page);
  if (approved && /^https:\/\/www\.linkedin\.com\/company\//.test(url) &&
      [alias(approved.name), 'the' + alias(approved.name)].includes(slug)) return true;
  if (slug === alias(host.split('.')[0])) return true;
  if (page === casaStaff) return slug === 'casaofjeffersonandgilpincounties';
  if (host === 'illuminatecolorado.org') return url === 'https://www.facebook.com/illuminatecolo' ||
    url === 'https://www.youtube.com/channel/UCqYxs8aaQDQpJ3GbB8AEUVg';
  return false;
}

export function validResearchSites(seed: Seed, dossier: Dossier): boolean {
  const {sites, identifiers: ids} = dossier;
  if (sites === undefined) return true;
  if (!Array.isArray(sites) || sites.length > 7) return false;
  if (!sites.length) return true;
  if (!dossier.resolved || sites.some(s => !s || typeof s.url !== 'string' || s.platform === 'Other' ||
      Object.keys(s).some(k => !['platform','url','image','refs'].includes(k)) ||
      organizationSiteUrl(s.platform, s.url) !== s.url || !Array.isArray(s.refs) || s.refs.length !== 1)) return false;
  const home = sites.find(s => s.platform === 'Website');
  if (!home || new Set(sites.map(s => s.platform)).size !== sites.length ||
      sites.some(s => s.refs[0] !== home.refs[0] || (s !== home && s.image !== undefined)) ||
      seed.website && domain(seed.website) !== domain(home.url)) return false;
  const source = dossier.sources.find(s => s.id === home.refs[0]);
  if (!source || !['ok','partial'].includes(source.outcome)) return false;
  const filing = filedSite(dossier);
  if (source.id === 'co-charity') return sites.length === 1 && home.image === undefined && filing?.url === home.url;

  const ein = ids.ein?.replace('-', '');
  const page = officialPages.find(p => p.url === source.url && p.ein === ein && p.charity === ids.charity &&
    (!ids.corporate || p.corporate === ids.corporate));
  const casa = source.url === casaStaff && ein === '841530736' && (!ids.corporate || ids.corporate === '20001022715') &&
    (!ids.charity || ids.charity === '20033002596');
  if (source.method !== 'Official website' || source.id !== (page?.format === 'office' ? 'official-office' : 'official-staff') ||
      (!casa && (!page || !filing)) || (filing && domain(filing.url) !== domain(home.url)) ||
      home.url !== new URL(source.url).origin + '/') return false;
  if (home.image !== undefined && (!organizationImageUrl(home.image) || !home.image.startsWith(home.url))) return false;
  return sites.every(s => s === home || matchesOrganization(source.url, s.url));
}
