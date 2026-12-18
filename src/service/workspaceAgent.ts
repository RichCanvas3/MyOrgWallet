// THE WALLET'S ONE WAY OUT: A2A `SendMessage` to the MyOrgWallet workspace agent, with the person's Home ID token as
// the Bearer. A skill request is one data part `{ skill, ...input }`; a question is one text part. The agent answers
// with one agent message, or a JSON-RPC error. There is no other backend: the Worker serving this page serves assets.
import { currentSession } from "./homeSession";

export const agentUrl = (
  import.meta.env?.VITE_MYORGWALLET_A2A_URL || "https://myorgwallet-a2a.faithnet.ai"
).replace(/\/$/, "");

export class AgentError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Part = { text?: string; data?: Record<string, unknown> };
type AgentMessage = {
  role?: string;
  parts?: Part[];
  metadata?: Record<string, unknown>;
};

async function send(
  part: Part,
  metadata: Record<string, unknown> | undefined,
  signal?: AbortSignal,
): Promise<AgentMessage> {
  const session = currentSession();
  if (!session) throw new AgentError("Connect to FaithNet first.", 401);
  const id = crypto.randomUUID();
  let res: Response;
  try {
    res = await fetch(agentUrl + "/a2a", {
      method: "POST",
      signal,
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        "a2a-version": "1.0",
        authorization: "Bearer " + session.idToken,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method: "SendMessage",
        params: {
          message: {
            role: "ROLE_USER",
            messageId: id,
            parts: [part],
            ...(metadata && { metadata }),
          },
        },
      }),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new AgentError("Could not reach the MyOrgWallet workspace.", 0);
  }
  const body = (await res.json().catch(() => null)) as {
    id?: unknown;
    result?: { message?: AgentMessage };
    error?: { message?: string } | string;
  } | null;
  if (!res.ok || body?.error) {
    const error = body?.error;
    throw new AgentError(
      (typeof error === "string" ? error : error?.message) ||
        "The MyOrgWallet workspace is unavailable.",
      res.status >= 400 ? res.status : 502,
    );
  }
  const message = body?.result?.message;
  if (body?.id !== id || message?.role !== "ROLE_AGENT")
    throw new AgentError("The workspace returned an invalid reply.", 502);
  return message;
}

/** Calls a skill and returns its data part, checked to name the skill and the signed-in person. */
export async function callSkill<T extends Record<string, unknown>>(
  skill: string,
  input: Record<string, unknown> = {},
  organization?: string,
  signal?: AbortSignal,
): Promise<T> {
  const person = currentSession()?.address.toLowerCase();
  const message = await send(
    { data: { skill, ...input } },
    organization ? { organization } : undefined,
    signal,
  );
  const data = message.parts?.[0]?.data;
  if (!data || data.skill !== skill || data.person !== person)
    throw new AgentError("The workspace returned an invalid reply.", 502);
  return data as T;
}

/** Asks the workspace a question, optionally consulting the selected organization. */
export async function askWorkspace(question: string, organization?: string) {
  const message = await send(
    { text: question },
    organization ? { organization } : undefined,
  );
  const text = message.parts?.[0]?.text;
  const source = message.metadata?.sourceOrganization;
  if (typeof text !== "string" || (source && source !== organization))
    throw new AgentError("The workspace returned an invalid reply.", 502);
  return {
    answer: text,
    sourceName: source ? String(message.metadata?.sourceName || source) : null,
  };
}
