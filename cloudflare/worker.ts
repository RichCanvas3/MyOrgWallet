/** Shell over the built assets, and nothing else: MyOrgWallet has no backend. The page signs in at FaithNet Home and
 *  talks to the MyOrgWallet workspace agent (myorgwallet-a2a, A2A `SendMessage` with the person's Home ID token)
 *  directly from the browser. HTML is never edge-cached, so a deploy takes effect on the next load. */
export interface Env {
  readonly ASSETS: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
}

const canonicalHost = "myorgwallet.com";
const redirectedHosts = new Set(["www.myorgwallet.com", "myorgwallet.faithnet.ai"]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const insecure = url.hostname === canonicalHost && url.protocol === "http:"; // sign-in needs a secure origin
    if (redirectedHosts.has(url.hostname) || insecure) {
      url.protocol = "https:";
      url.hostname = canonicalHost;
      return new Response(null, { status: 302, headers: { location: url.href, "cache-control": "no-store" } });
    }
    if (url.pathname === "/health")
      return Response.json(
        { ok: true, server: "myorgwallet", backend: "none: the page calls the MyOrgWallet workspace agent" },
        { headers: { "cache-control": "no-store" } },
      );
    const response = await env.ASSETS.fetch(request);
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("text/html")) return response;
    const headers = new Headers(response.headers);
    headers.set("cache-control", "no-store, must-revalidate");
    headers.delete("etag");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
