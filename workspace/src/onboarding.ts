// Guided onboarding: each verified badge supplies what the next one needs. A work email gives the organization's
// domain; the domain's website gives its name and state; the name finds its Secretary of State registration; the
// registration becomes the organization's State registration badge. The skill is stateless: the wallet sends the
// badges it holds and any answer, and gets back the next step to show.
import { Failure } from "./authority";
import { organizationTool, type Fetcher } from "./sos";

export type HeldBadge = { type: string; platform?: string; display?: string };
export type Step = {
  step:
    | "email"
    | "website"
    | "organization"
    | "choose-registration"
    | "registration"
    | "domain"
    | "org-website"
    | "org-email"
    | "personal"
    | "done";
  say: string;
  facts: Record<string, string>;
  actions: Action[];
  candidates?: Candidate[];
};
export type Action =
  | { kind: "badge"; badge: "email" | "linkedin" | "google"; label: string }
  | { kind: "ask"; field: "website" | "name"; label: string }
  | { kind: "registration"; ref: string; label: string }
  | { kind: "lookup"; name: string; label: string }
  | { kind: "choose-organization"; label: string }
  | { kind: "domain"; domain?: string; label: string }
  | { kind: "org-website"; url?: string; label: string }
  | { kind: "org-email"; email?: string; label: string };
type Candidate = {
  ref: string;
  name: string;
  status: string | null;
  entityType: string | null;
  formed: string | null;
  address: string | null;
  ein: string | null;
  source: string;
};
type Input = {
  badges?: unknown;
  organization?: unknown;
  website?: unknown;
  name?: unknown;
};

// Personal mail services: an address there says nothing about an organization.
const personalMail = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net",
  "mail.com", "fastmail.com", "hey.com", "yandex.com", "zoho.com", "zohomail.com", "comcast.net", "att.net",
  "verizon.net", "sbcglobal.net", "cox.net", "charter.net", "earthlink.net", "q.com", "duck.com",
]);

const clean = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

function badgesOf(v: unknown): HeldBadge[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 100).flatMap((b) => {
    const type = clean(b?.type, 60);
    return type ? [{ type, platform: clean(b?.platform, 40), display: clean(b?.display) }] : [];
  });
}

/** The registrable host of a website or email domain, or undefined when it is not a public hostname. */
export function hostOf(input: string) {
  let text = input.trim().toLowerCase();
  if (text.includes("@")) text = text.split("@").pop()!;
  try {
    const url = new URL(/^https?:\/\//.test(text) ? text : "https://" + text);
    const host = url.hostname.replace(/^www\./, "");
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host)) return undefined;
    return host;
  } catch {
    return undefined;
  }
}

export const emailOf = (b: HeldBadge) => (b.display && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.display) ? b.display : undefined);
export const workDomain = (email: string) => {
  const host = hostOf(email);
  return host && !personalMail.has(host) ? host : undefined;
};

export type SiteFacts = { host: string; names: string[]; region?: string; sameAs: string[] };

/** What the organization's own website says about it: schema.org Organization data, its site name and title. */
export function readSite(host: string, html: string): SiteFacts {
  const names: string[] = [];
  const sameAs: string[] = [];
  let region: string | undefined;
  const orgTypes = /^(?:Organization|Corporation|NGO|NonprofitOrganization|LocalBusiness|Church|EducationalOrganization|GovernmentOrganization|ProfessionalService|[A-Za-z]*Business|[A-Za-z]*Store)$/;
  const visit = (node: any, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 4) return;
    if (Array.isArray(node)) return node.slice(0, 50).forEach((n) => visit(n, depth + 1));
    const types = ([] as unknown[]).concat(node["@type"] ?? []);
    if (types.some((t) => typeof t === "string" && orgTypes.test(t))) {
      for (const k of ["legalName", "name", "alternateName"]) {
        const v = clean(node[k]);
        if (v) names.push(v);
      }
      const addr = ([] as any[]).concat(node.address ?? [])[0];
      region ??= clean(addr?.addressRegion, 40);
      for (const s of ([] as unknown[]).concat(node.sameAs ?? [])) if (typeof s === "string") sameAs.push(s);
    }
    for (const k of ["@graph", "publisher", "author", "parentOrganization", "mainEntity"]) visit(node[k], depth + 1);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(m[1]));
    } catch {
      // A malformed block is skipped.
    }
  }
  const meta = (prop: string) =>
    new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, "i").exec(html)?.[1] ??
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, "i").exec(html)?.[1];
  const decode = (s: string) =>
    s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").trim();
  const site = meta("og:site_name");
  if (site) names.push(decode(site));
  const title = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(html)?.[1];
  // "Home | Acme Widgets" or "Acme Widgets – Denver's best": the part that is not a page name.
  if (title)
    for (const part of decode(title).split(/\s+[|–—·:-]\s+/))
      if (part && !/^(?:home|welcome|homepage|official site|index)$/i.test(part)) names.push(part);
  // The domain itself, last: "richcanvas.io" reads as "richcanvas".
  names.push(host.split(".").slice(-2)[0]);
  const seen = new Set<string>();
  return {
    host,
    names: names
      .map((n) => n.replace(/\s+/g, " ").trim())
      .filter((n) => n.length >= 2 && n.length <= 120 && !seen.has(n.toUpperCase()) && seen.add(n.toUpperCase()))
      .slice(0, 6),
    region,
    sameAs: sameAs.slice(0, 10),
  };
}

export async function fetchSite(host: string, fetcher: typeof fetch = fetch): Promise<SiteFacts | null> {
  for (const url of ["https://" + host + "/", "https://www." + host + "/"]) {
    try {
      const res = await fetcher(url, {
        headers: { accept: "text/html", "user-agent": "MyOrgWallet-Onboarding/1.0 (+https://myorgwallet.faithnet.ai)" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) continue;
      // The head and the first part of the body hold what is needed.
      const reader = res.body!.getReader();
      let html = "";
      const decoder = new TextDecoder();
      while (html.length < 400_000) {
        const { done, value } = await reader.read();
        if (done) break;
        html += decoder.decode(value, { stream: true });
      }
      await reader.cancel().catch(() => {});
      return readSite(host, html);
    } catch {
      // Try the next form of the address.
    }
  }
  return null;
}

const key = (name: string) =>
  name
    .toUpperCase()
    .normalize("NFKD")
    .replace(/[^\w\s]|_/g, " ")
    .replace(/\b(?:THE|INC|INCORPORATED|LLC|L L C|CORP|CORPORATION|CO|COMPANY|LTD|PBC|NFP)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Registry candidates for the names a website gives, best first: exact names, then good standing. */
export async function candidatesFor(sos: Fetcher, names: string[]) {
  const found = new Map<string, Candidate & { score: number }>();
  for (const [i, name] of names.slice(0, 4).entries()) {
    const { candidates } = (await organizationTool(sos, "organization.search", { name, limit: 8 })) as { candidates: Candidate[] };
    for (const c of candidates) {
      if (!c.ref.startsWith("RA")) continue; // Secretary of State registrations: the badge is issued from those.
      const exact = key(c.name.replace(/,\s*(?:Dissolved|Delinquent|Withdrawn|Merged|Converted)\b.*$/i, "")) === key(name);
      const score = (exact ? 100 : 0) + (c.status === "Good Standing" ? 20 : 0) - i * 5;
      if ((found.get(c.ref)?.score ?? -1) < score) found.set(c.ref, { ...c, score });
    }
    if ([...found.values()].some((c) => c.score >= 100)) break;
  }
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 5).map(({ score, ...c }) => c);
}

const states: Record<string, string> = { CO: "Colorado", COLORADO: "Colorado" };

export async function nextStep(sos: Fetcher, input: Input, fetcher: typeof fetch = fetch): Promise<Step> {
  const badges = badgesOf(input.badges);
  const org = input.organization && typeof input.organization === "object" ? (input.organization as Record<string, unknown>) : undefined;
  const orgName = clean(org?.name, 120);
  const steward = org?.relationship === "steward";
  const orgBadges = badgesOf(org?.badges);
  const has = (list: HeldBadge[], type: string, platform?: string) =>
    list.some((b) => b.type === type && (!platform || b.platform === platform));
  const email = badges.filter((b) => b.type === "EmailCredential").map(emailOf).find(Boolean);
  const google = badges.filter((b) => b.platform === "Google").map(emailOf).find(Boolean);
  const facts: Record<string, string> = {};
  if (email) facts.email = email;

  // 1. A verified email: the person, and often their organization's domain.
  if (!email && !google)
    return {
      step: "email",
      say: "Let's start with your email badge. Use your work address: its domain lets me find your organization's website and public registration.",
      facts,
      actions: [{ kind: "badge", badge: "email", label: "Add email badge" }],
    };

  // 2. The organization's State registration badge, once it is chosen; then the remaining personal badges.
  const registered = has(orgBadges, "StateRegistrationCredential");
  const personalNext = (): Action[] => [
    ...(!has(badges, "SocialAccountCredential", "LinkedIn") ? [{ kind: "badge", badge: "linkedin", label: "Add LinkedIn badge" } as Action] : []),
    ...(!has(badges, "SocialAccountCredential", "Google") ? [{ kind: "badge", badge: "google", label: "Add Google badge" } as Action] : []),
  ];
  const domainBadge = orgBadges.find((b) => b.type === "DomainRegistrationCredential");
  if (registered && !domainBadge && steward) {
    const known = clean(input.website) ? hostOf(String(input.website)) : [email, google].map((e) => e && workDomain(e)).find(Boolean);
    if (known) facts.domain = known;
    return {
      step: "domain",
      say: known
        ? `Next, prove ${orgName ?? "your organization"} controls ${known}. You'll add one DNS TXT record; it ties the website and your work email to the State registration.`
        : `Next, prove ${orgName ?? "your organization"} controls its web domain with one DNS TXT record.`,
      facts,
      actions: [{ kind: "domain", ...(known && { domain: known }), label: "Add domain badge" }],
    };
  }
  // With the domain proven: its website, then a contact address at it.
  const verifiedDomain = domainBadge?.display?.split(" · ")[0];
  const websiteBadge = orgBadges.some((b) => b.type === "WebsiteCredential");
  const orgEmail = orgBadges.some((b) => b.type === "EmailCredential");
  if (registered && domainBadge && steward && !websiteBadge)
    return {
      step: "org-website",
      say: `Next, add ${orgName ?? "your organization"}'s website${verifiedDomain ? ` (${verifiedDomain}): the Domain badge's DNS record already proves it` : ""}.`,
      facts: { ...facts, ...(verifiedDomain && { domain: verifiedDomain }) },
      actions: [{ kind: "org-website", ...(verifiedDomain && { url: verifiedDomain }), label: "Add website badge" }],
    };
  if (registered && domainBadge && steward && !orgEmail)
    return {
      step: "org-email",
      say: `Next, verify a contact address for ${orgName ?? "your organization"}${verifiedDomain ? ` at ${verifiedDomain}, such as info@${verifiedDomain}` : ""}. A code goes to that address.`,
      facts: { ...facts, ...(verifiedDomain && { domain: verifiedDomain }) },
      actions: [{ kind: "org-email", ...(verifiedDomain && { email: "info@" + verifiedDomain }), label: "Add organization email badge" }],
    };
  if (registered) {
    const actions = personalNext();
    return {
      step: actions.length ? "personal" : "done",
      say: actions.length
        ? `${orgName ?? "Your organization"} has its State registration badge. Next, add your ${actions.map((a) => a.label.replace(/^Add | badge$/g, "")).join(" and ")} badge so others can see who stewards it.`
        : `You're set: your badges and ${orgName ?? "your organization"}'s organization badges are in place.`,
      facts,
      actions,
    };
  }

  // 3. The organization's website: an answer, else the work email's domain.
  const answered = clean(input.website);
  const host = answered ? hostOf(answered) : [email, google].map((e) => e && workDomain(e)).find(Boolean);
  if (answered && !host)
    return {
      step: "website",
      say: "That doesn't look like a website address. What is your organization's website (for example, example.org)?",
      facts,
      actions: [{ kind: "ask", field: "website", label: "Enter website" }],
    };
  const typedName = clean(input.name, 120);
  if (!host && !typedName)
    return {
      step: "website",
      say: `${email ?? google} is a personal address, so it doesn't tell me your organization. What is your organization's website?`,
      facts,
      actions: [
        { kind: "ask", field: "website", label: "Enter website" },
        { kind: "ask", field: "name", label: "Enter organization name instead" },
      ],
    };

  // 4. What the website says the organization is called, and where.
  let names: string[] = [];
  if (typedName) names.push(typedName);
  if (host) {
    facts.domain = host;
    const site = await fetchSite(host, fetcher);
    if (site) {
      names.push(...site.names);
      if (site.region) facts.region = site.region;
      if (site.names[0]) facts.siteName = site.names[0];
    } else names.push(host.split(".").slice(-2)[0]);
  }
  if (orgName) names.unshift(orgName);
  names = [...new Set(names)];
  const region = facts.region?.toUpperCase();
  if (region && !states[region] && region.length <= 2)
    return {
      step: "organization",
      say: `${host} lists ${region} as its state. Public registry lookups cover Colorado today, so I can't find its registration yet.`,
      facts,
      actions: [{ kind: "ask", field: "name", label: "Search Colorado by name" }],
    };

  // 5. The registration, from the Secretary of State.
  const candidates = await candidatesFor(sos, names);
  const source = host ? (answered ? host : `your email domain, ${host}`) : `"${typedName}"`;
  if (!candidates.length)
    return {
      step: "organization",
      say: `I read ${source}${facts.siteName ? ` ("${facts.siteName}")` : ""} but found no Colorado registration under that name. What is the organization's legal name?`,
      facts,
      actions: [{ kind: "ask", field: "name", label: "Enter legal name" }],
    };
  const needOrg = !org || !steward;
  return {
    step: "choose-registration",
    say:
      `From ${source}${facts.siteName ? ` ("${facts.siteName}")` : ""} I found ${candidates.length === 1 ? "this registration" : "these registrations"} with the Colorado Secretary of State. ` +
      (needOrg
        ? "Choose the organization you steward in the top bar, then pick the one that is yours to add it as a State registration badge."
        : `Pick the one that is ${orgName ?? "your organization"} to add it as a State registration badge.`),
    facts,
    candidates,
    actions: [
      ...(needOrg ? [{ kind: "choose-organization", label: "Choose organization" } as Action] : []),
      ...candidates.slice(0, 3).map((c): Action => ({ kind: "registration", ref: c.ref, label: c.name })),
      { kind: "lookup", name: names[0], label: "Search registries" },
    ],
  };
}

export function onboardingInput(input: Record<string, unknown>) {
  if (input.website !== undefined && typeof input.website !== "string") throw new Failure(400, "Give the website as text.");
  if (input.name !== undefined && typeof input.name !== "string") throw new Failure(400, "Give the name as text.");
  return input as Input;
}
