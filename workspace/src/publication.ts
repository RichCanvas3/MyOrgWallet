import { Failure, home, type Kv } from "./authority";

export const publishSkill = "myorgwallet.attestation.publish";
const edge = "https://edge.faithnet.io";
const bytes32 = /^0x[0-9a-f]{64}$/;
export const validTicket = (ticket: unknown): ticket is string =>
  typeof ticket === "string" && /^[a-f0-9]{64}$/.test(ticket);
export async function requestPublication(
  store: Kv,
  who: { address: string; token: string },
  hash: unknown,
  type: unknown,
  organization?: string
) {
  if (
    typeof hash !== "string" ||
    !bytes32.test(hash) ||
    typeof type !== "string" ||
    !/^[A-Z][A-Za-z0-9]{0,48}Credential$/.test(type)
  )
    throw new Failure(400, "Select a saved credential to publish.");
  const holder = organization ?? who.address;
  const response = await fetch(
    home + "/connect/reverse-name?address=" + holder,
    { redirect: "manual", signal: AbortSignal.timeout(8000) }
  );
  if (!response.ok)
    throw new Failure(503, "FaithNet could not resolve the holder agent.");
  const resolved = (await response.json()) as {
    address?: string;
    name?: string;
  };
  if (
    resolved.address?.toLowerCase() !== holder ||
    !/^[a-z0-9-]{1,120}\.(me|org)$/.test(resolved.name ?? "") ||
    !resolved.name?.endsWith(organization ? ".org" : ".me")
  )
    throw new Failure(
      409,
      "FaithNet could not find a primary agent name for this account."
    );
  const handle = resolved.name!;
  const ticket = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
  const intent = {
    person: who.address,
    ...(organization && { organization }),
    hash,
    type,
    handle,
    expires: Math.floor(Date.now() / 1000) + 1200,
  };
  await store.put("publication/" + ticket, JSON.stringify(intent), {
    expirationTtl: 1200,
  });
  const id = crypto.randomUUID();
  // Relay only the MyOrgWallet relying-app identity. Signing and sponsorship require the holder at Home.
  const routed = await fetch(edge + "/api/a2a/" + encodeURIComponent(handle), {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: {
      "content-type": "application/json",
      "a2a-version": "1.0",
      authorization: "Bearer " + who.token,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "SendMessage",
      params: {
        message: {
          messageId: id,
          role: "ROLE_USER",
          parts: [{ data: { skill: publishSkill, step: "propose", ticket } }],
        },
      },
    }),
  });
  const r = (await routed.json()) as {
    id?: string;
    result?: {
      message?: {
        role: string;
        parts?: {
          data?: {
            skill?: string;
            status?: string;
            person?: string;
            holder?: string;
            hash?: string;
            ticket?: string;
          };
        }[];
      };
    };
  };
  const msg = r.result?.message,
    data = msg?.parts?.[0]?.data;
  if (
    !routed.ok ||
    r.id !== id ||
    msg?.role !== "ROLE_AGENT" ||
    data?.skill !== publishSkill ||
    data.status !== "approval-required" ||
    data.person !== who.address ||
    (organization && data.holder !== holder) ||
    data.hash !== hash ||
    data.ticket !== ticket
  )
    throw new Failure(
      503,
      "The holder’s A2A endpoint has not accepted the publication intent. The credential remains in your vault."
    );
  return {
    person: who.address,
    ...(organization && { organization }),
    hash,
    ticket,
    handle,
  };
}
