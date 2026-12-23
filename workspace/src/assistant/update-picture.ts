// UPDATE ORGANIZATION, PICTURES. A picture of the organization's website as a visitor sees it, taken by a browser and kept in the
// workspace's vault, so opening a lead never loads a stranger's page in the vetter's own browser. A person's photo is copied only from
// a page of the organization that shows it beside their name, or added by a vetter. No face is ever compared with another.
import { ownLinks } from './organization-brief.js';
import { personKey } from '../../../sos-lookup-mcp/src/profile/person-record.js';
import { isDirectorySite, organizationSiteUrl } from '../../../sos-lookup-mcp/src/profile/organization-sites.js';
import { type LeadImage, validImage } from '../../../sos-lookup-mcp/src/profile/lead-image.js';
import type { BrowserRun } from './env.js';
import { managed, roster, type LeadRow } from './update-agenda.js';
import { spellings } from './update-who.js';
import { type PhotoSeen, usable } from './site-people.js';
import { siteHost } from './update-sites.js';

export type Picture = Pick<LeadImage, 'type' | 'data'>;
export interface PictureDeps {
  read(id: string): Promise<LeadRow | null>;
  kept(about: string): Promise<LeadImage | null>;
  keep(about: string, image: (Picture & { source?: string; people?: number }) | null): Promise<unknown>;
  /** Null when no browser is available here. */
  shoot: ((url: string) => Promise<Picture | null>) | null;
  /** The photo the organization's own pages show beside this name. */
  portrait?(site: string, names: string[]): Promise<(Picture & { source: string; people?: number }) | null>;
  /** Remembers that a photo was looked for, so it is not looked for on every visit. */
  tried?: { get(key: string): Promise<boolean>; set(key: string): Promise<void> };
  claim(key: string): Promise<(() => Promise<void>) | null>;
  now(): number;
}
export interface PictureAsk { lead: string; person?: string; /** A vetter's own picture, or null to take it away. */ image?: Picture | null; again?: boolean }
export interface PictureReply { picture: { src: string; source: string; at: string; people?: number } | null; note?: string; busy?: boolean }
const DAY = 86_400_000;
const shown = (i: LeadImage | null): PictureReply['picture'] => i && { src: `data:${i.type};base64,${i.data}`, source: i.source, at: i.at, ...(i.people != null && { people: i.people }) };

export async function runPicture(ask: PictureAsk, deps: PictureDeps): Promise<PictureReply> {
  const about = ask.person ?? 'site';
  // The record is read first, so a person who may not see it gets no further.
  const lead = await deps.read(ask.lead);
  if (!lead) return { picture: null };
  const memo = ask.lead + '/' + about;
  if (ask.image !== undefined) { await deps.keep(about, ask.image); await deps.tried?.set(memo); return { picture: shown(await deps.kept(about)) }; }
  const held = await deps.kept(about), url = lead.website && organizationSiteUrl('Website', lead.website.replace(/^http:/, 'https:').replace(/^(https:\/\/[^/]+)$/, '$1/'));
  if (ask.person) {
    const person = roster(lead).find(c => personKey(c) === ask.person && c.name);
    if (held || !person || !url || isDirectorySite(url) || managed(lead) || !deps.portrait || !ask.again && await deps.tried?.get(memo)) return { picture: shown(held) };
    await deps.tried?.set(memo);
    const found = await deps.portrait(url, spellings(person.name)).catch(() => null);
    if (found) await deps.keep(about, found);
    return { picture: shown(found && { ...found, at: new Date(deps.now()).toISOString() }) };
  }
  if (!url || isDirectorySite(url)) return { picture: null };
  const same = held && siteHost(held.source) === siteHost(url);
  if (same && !ask.again && deps.now() - Date.parse(held.at) < 90 * DAY || managed(lead)) return { picture: same ? shown(held) : null };
  const last = same ? shown(held) : null;
  if (!deps.shoot) return { picture: last };
  const release = await deps.claim(ask.lead + '/picture');
  if (!release) return { picture: last, busy: true };
  try {
    const image = await deps.shoot(url).catch(() => null);
    if (!image) return { picture: last, note: 'I could not take a picture of this website.' };
    await deps.keep('site', { ...image, source: url });
    return { picture: shown({ ...image, source: url, at: new Date(deps.now()).toISOString() }) };
  } finally { await release(); }
}

async function picture(r: Response): Promise<Picture | null> {
  const type = r.headers.get('content-type')?.split(';')[0]?.trim() as Picture['type'];
  if (!r.ok) { void r.body?.cancel(); console.warn('[picture] the browser answered', r.status); return null; }
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.length > 300_000) return null;
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const image = { type, data: btoa(raw) };
  return validImage(image) ? image : null;
}
/** One flat colour packs into very few bytes: the page did not draw, or is only a frame. */
const BLANK = 5_000;
/** The top of a home page at a desktop's width, at half size. Some bare addresses draw nothing where the www address does. */
export const siteShot = (browser: BrowserRun) => async (url: string): Promise<Picture | null> => {
  const at = new URL(url), www = at.hostname.startsWith('www.') ? null : at.href.replace('://', '://www.');
  for (const u of [at.href, ...(www ? [www] : [])]) { const image = await homePage(browser, u); if (image && image.data.length > BLANK) return image; }
  return null;
};
const homePage = async (browser: BrowserRun, url: string) => picture(await browser.quickAction('screenshot', {
  url, viewport: { width: 1280, height: 800, deviceScaleFactor: .5 }, screenshotOptions: { type: 'jpeg', quality: 70 }, gotoOptions: { waitUntil: 'networkidle2', timeout: 20_000 } }));
/** One image a page shows, drawn alone at a small size. Only its address is used, so nothing else on that page runs. */
export const imageShot = (browser: BrowserRun) => async (url: string): Promise<Picture | null> => !/^https:\/\/[^\s<>"'&]{4,1200}$/.test(url) ? null : picture(await browser.quickAction('screenshot', {
  html: `<!doctype html><meta name="referrer" content="no-referrer"><style>body{margin:0}img{display:block;width:320px;max-height:420px;object-fit:cover;object-position:top}</style><img src="${url}">`,
  selector: 'img', viewport: { width: 320, height: 420 }, screenshotOptions: { type: 'jpeg', quality: 80 }, gotoOptions: { waitUntil: 'networkidle0', timeout: 15_000 } }));

/** A photo a website shows beside someone who is on the record. */
export interface Portrait { about: string; url: string; people: number; page: string }
/** Copies them five at a time, and answers whose could not be copied. */
export async function copyPortraits(photos: Portrait[], shoot: (url: string) => Promise<Picture | null>, keep: (about: string, image: Picture & { source: string; people: number }) => Promise<unknown>): Promise<string[]> {
  const left = [...photos], missed: string[] = [];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let p = left.shift(); p; p = left.shift()) try {
      const image = await shoot(p.url);
      if (image) await keep(p.about, { ...image, source: p.page, people: p.people }); else missed.push(p.about);
    } catch (e) { missed.push(p.about); console.warn('[picture] a photo was not copied', String(e).slice(0, 100)); }
  }));
  return missed;
}

const said = (s: string) => ' ' + s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&[a-z#0-9]+;/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
/** The image a page ties to a name: one whose description is the name, or one with that name as the first words after it. */
export function portraitOf(html: string, base: string, names: string[]): string | undefined {
  const body = html.replace(/<(script|style|svg|noscript)\b[^>]*>[^]*?<\/\1>/gi, ' '), wanted = names.map(n => said(n));
  const images = [...body.matchAll(/<img\b[^>]{1,4000}>/gi)].map(m => ({ tag: m[0], end: m.index + m[0].length }));
  const address = (tag: string) => {
    const raw = (/\sdata-(?:lazy-)?src=["']([^"']{4,1200})["']/i.exec(tag) ?? /\ssrc=["']([^"']{4,1200})["']/i.exec(tag))?.[1]?.replace(/&amp;/g, '&'), url = raw && !/^data:/i.test(raw) ? URL.parse(raw, base) : null;
    return url?.protocol === 'https:' && !/\.svg$|logo|icon|placeholder|blank/i.test(url.pathname) ? url.href : undefined;
  };
  for (const i of images) { const alt = said(/\salt=["']([^"']{3,160})["']/i.exec(i.tag)?.[1] ?? ''); if (wanted.some(n => alt.includes(n)) && !/\b(?:and|with)\b/.test(alt) && address(i.tag)) return address(i.tag); }
  for (const [n, i] of images.entries()) {
    const after = said(body.slice(i.end, Math.min(images[n + 1]?.end ?? Infinity, i.end + 6000)).replace(/<[^>]*>/g, ' '));
    if (wanted.some(w => after.startsWith(w)) && address(i.tag)) return address(i.tag);
  }
}

/** Reads the home page and the people pages it links to, until one shows a photo beside the name. */
export async function findPortrait(site: string, names: string[], open: (url: string) => Promise<{ outcome: string; body: string; url?: string }>, shoot: (url: string) => Promise<Picture | null>,
  /** Looks at the photo. Only a photo of one or two adults is copied; one nobody could look at is not. */ see: (picture: Picture) => Promise<PhotoSeen | null>): Promise<(Picture & { source: string; people: number }) | null> {
  const at = new URL(site), www = at.hostname.startsWith('www.') ? null : site.replace('://', '://www.');
  let base = site, home = await open(site);
  if (www && (home.outcome !== 'ok' || home.body.length < 4000)) { const other = await open(www); if (other.outcome === 'ok') { home = other; base = www; } }
  if (home.outcome !== 'ok') return null;
  const from = home.url ?? base, links = ownLinks(home.body, from).filter(u => /about|team|staff|board|leader|people|who-we-are/i.test(u));
  for (const [i, page] of [from, ...links].entries()) {
    const body = i ? await open(page).then(r => r.outcome === 'ok' ? r.body : '').catch(() => '') : home.body, image = body && portraitOf(body, page, names), picture = image ? await shoot(image) : null;
    const look = picture && await see(picture);
    if (picture && usable(look)) return { ...picture, source: page, people: look.people };
  }
  return null;
}
