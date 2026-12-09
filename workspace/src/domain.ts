// Domain & website badges: an organization proves it controls a domain by publishing a DNS TXT record that carries a code
// derived from its own address and the domain. The code needs no storage (anyone can compute it, but only someone
// who controls the domain's DNS can publish it), and it only ever proves control for that one organization. When the
// domain's website loads over HTTPS, the badge also records its address and the name the site gives itself.
import { Failure } from "./authority";
import { hostOf, readSite } from "./onboarding";

export const domainMethod = "DnsTxtRecord";
const prefix = "myorgwallet-verification=";

export function normalizeDomain(input: unknown) {
  const host = typeof input === "string" ? hostOf(input) : undefined;
  if (!host || input!.toString().includes("@")) throw new Failure(400, "Enter a domain such as example.org.");
  return host;
}

export async function challenge(org: string, domain: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("myorgwallet-domain:" + org.toLowerCase() + ":" + domain),
  );
  const code = [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { domain, recordName: "_myorgwallet." + domain, recordType: "TXT", recordValue: prefix + code };
}

/** The TXT strings published at a name, read over DNS-over-HTTPS, uncached. */
export async function txtRecords(name: string, fetcher: typeof fetch = fetch) {
  const url = new URL("https://cloudflare-dns.com/dns-query");
  url.searchParams.set("name", name);
  url.searchParams.set("type", "TXT");
  url.searchParams.set("cd", "false");
  const res = await fetcher(url, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Failure(503, "DNS could not be checked. Try again.");
  const body = (await res.json()) as { Status: number; Answer?: { type: number; data: string }[] };
  if (body.Status !== 0 && body.Status !== 3) throw new Failure(503, "DNS could not be checked. Try again.");
  // A TXT record's data arrives as quoted strings, possibly split: "abc" "def".
  return (body.Answer ?? [])
    .filter((a) => a.type === 16)
    .map((a) => [...a.data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join("") || a.data);
}

/** The registration date and registrar from RDAP, where the domain's registry publishes them. */
export async function registration(domain: string, fetcher: typeof fetch = fetch) {
  try {
    const res = await fetcher("https://rdap.org/domain/" + domain, {
      headers: { accept: "application/rdap+json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return {};
    const body = (await res.json()) as { events?: { eventAction: string; eventDate: string }[]; entities?: any[] };
    const created = body.events?.find((e) => e.eventAction === "registration")?.eventDate?.slice(0, 10);
    const registrar = body.entities
      ?.find((e) => e.roles?.includes("registrar"))
      ?.vcardArray?.[1]?.find((v: unknown[]) => v[0] === "fn")?.[3];
    return {
      ...(created && /^\d{4}-\d\d-\d\d$/.test(created) && { creationDate: created }),
      ...(typeof registrar === "string" && registrar.trim() && { registrar: registrar.trim().slice(0, 120) }),
    };
  } catch {
    return {};
  }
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

/** The website on the domain, when it loads: its address and the name it gives itself (not the bare domain). */
async function website(domain: string, fetcher: typeof fetch) {
  const html = await homePage(domain, fetcher);
  if (html === null) return {};
  const siteName = readSite(domain, html).names.find((n) => n !== domain.split(".").slice(-2)[0]);
  return { url: "https://" + domain + "/", ...(siteName && { siteName: siteName.slice(0, 120) }) };
}

/** Whether the organization's record is published; when it is, the badge's claims and statement. */
export async function checkDomain(org: string, domain: string, fetcher: typeof fetch = fetch) {
  const c = await challenge(org, domain);
  const found = await txtRecords(c.recordName, fetcher);
  if (!found.includes(c.recordValue)) return { ...c, verified: false as const, found };
  const claims: Record<string, string> = {
    domain,
    recordName: c.recordName,
    ...(await registration(domain, fetcher)),
    ...(await website(domain, fetcher)),
    verificationMethod: domainMethod,
  };
  return {
    ...c,
    verified: true as const,
    type: "DomainRegistration",
    claims,
    statement:
      `This organization controls ${domain}: the DNS TXT record ${c.recordName} carries its MyOrgWallet verification code.` +
      (claims.url ? ` Its website ${claims.url}${claims.siteName ? ` ("${claims.siteName}")` : ""} loads over HTTPS.` : ""),
    display: [domain, claims.siteName, claims.creationDate && "registered " + claims.creationDate].filter(Boolean).join(" · "),
  };
}

/** Before signing: the record must still be published for this organization, and the claims must match. */
export async function verifyDomainRegistration(subject: string, draft: { type?: string; statement?: string; claims?: Record<string, string> }) {
  if (draft.type !== "DomainRegistrationCredential") return;
  const claims = draft.claims ?? {};
  if (claims.verificationMethod !== domainMethod) return;
  const domain = normalizeDomain(claims.domain);
  const expected = await checkDomain(subject, domain);
  if (!expected.verified) throw new Failure(409, `The TXT record at ${expected.recordName} no longer carries this organization's code.`);
  const differs = Object.keys({ ...expected.claims, ...claims }).filter((k) => expected.claims[k] !== claims[k]);
  if (differs.length || expected.statement !== draft.statement)
    throw new Failure(409, "The domain's public records changed (" + (differs.join(", ") || "statement") + "). Check the domain again.");
}
