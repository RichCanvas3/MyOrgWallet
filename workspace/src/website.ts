// Website badges: the organization's website, proven either by the domain's DNS TXT record (the Domain badge's
// record, so a verified domain needs nothing more) or by a meta tag on the home page, for those who can edit the
// site but not its DNS. The badge names the site as the website describes itself.
import { Failure } from "./authority";
import { challenge, txtRecords } from "./domain";
import { hostOf, readSite } from "./onboarding";

export const websiteMethods = { dns: "DnsTxtRecord", meta: "HtmlMetaTag" } as const;

export function normalizeWebsite(input: unknown) {
  const host = typeof input === "string" && !input.includes("@") ? hostOf(input) : undefined;
  if (!host) throw new Failure(400, "Enter a website such as example.org.");
  return host;
}

export async function websiteChallenge(org: string, host: string) {
  const dns = await challenge(org, host);
  const code = dns.recordValue.split("=")[1];
  return {
    url: "https://" + host + "/",
    host,
    dns: { recordName: dns.recordName, recordType: dns.recordType, recordValue: dns.recordValue },
    meta: `<meta name="myorgwallet-verification" content="${code}">`,
    code,
  };
}

/** The home page over HTTPS (www. too), following redirects only within the site. */
async function homePage(host: string, fetcher: typeof fetch) {
  for (const start of ["https://" + host + "/", "https://www." + host + "/"]) {
    try {
      const res = await fetcher(start, {
        headers: { accept: "text/html", "user-agent": "MyOrgWallet-Verification/1.0 (+https://myorgwallet.faithnet.ai)" },
        signal: AbortSignal.timeout(8000),
      });
      const final = hostOf(res.url || start);
      if (!res.ok || final !== host || !(res.headers.get("content-type") ?? "").includes("html")) continue;
      return (await res.text()).slice(0, 400_000);
    } catch {
      // Try the next form of the address.
    }
  }
  return null;
}

export async function checkWebsite(org: string, host: string, fetcher: typeof fetch = fetch) {
  const c = await websiteChallenge(org, host);
  const html = await homePage(host, fetcher);
  if (html === null)
    return { ...c, verified: false as const, reason: `https://${host}/ did not load over HTTPS. Check that the site is online.` };
  const tag = [...html.matchAll(/<meta\b[^>]*>/gi)].some(
    (m) =>
      /name=["']myorgwallet-verification["']/i.test(m[0]) &&
      (m[0].includes(`content="${c.code}"`) || m[0].includes(`content='${c.code}'`)),
  );
  const dns = tag ? false : (await txtRecords(c.dns.recordName, fetcher)).includes(c.dns.recordValue);
  if (!tag && !dns)
    return { ...c, verified: false as const, reason: "Neither the DNS record nor the meta tag was found yet." };
  // How the site names itself, when it says (not the domain name).
  const site = readSite(host, html);
  const siteName = site.names.find((n) => n !== host.split(".").slice(-2)[0]);
  const claims: Record<string, string> = {
    url: c.url,
    domain: host,
    websiteType: "organization website",
    ...(siteName && { siteName: siteName.slice(0, 120) }),
    verificationMethod: tag ? websiteMethods.meta : websiteMethods.dns,
  };
  return {
    ...c,
    verified: true as const,
    type: "Website",
    claims,
    statement: `This organization controls its website ${c.url}${siteName ? ` ("${siteName.slice(0, 120)}")` : ""}.`,
    display: host + (siteName ? " · " + siteName.slice(0, 60) : ""),
  };
}

export async function verifyWebsite(subject: string, draft: { type?: string; statement?: string; claims?: Record<string, string> }) {
  if (draft.type !== "WebsiteCredential") return;
  const claims = draft.claims ?? {};
  if (!Object.values(websiteMethods).includes(claims.verificationMethod as never)) return;
  const expected = await checkWebsite(subject, normalizeWebsite(claims.domain));
  if (!expected.verified) throw new Failure(409, expected.reason);
  const differs = Object.keys({ ...expected.claims, ...claims }).filter((k) => expected.claims[k] !== claims[k]);
  if (differs.length || expected.statement !== draft.statement)
    throw new Failure(409, "The website changed (" + (differs.join(", ") || "statement") + "). Check it again.");
}
