// THE SESSION: the person's FaithNet Home ID token, held by this page and nowhere else (no cookie, no backend).
// connect-client verifies it when sign-in finishes (signature against Home's /jwks; iss, aud, nonce, exp), and the
// MyOrgWallet workspace agent verifies it again on every A2A call. Kept in sessionStorage: this tab only, with its expiry.
import type { Address } from "viem";

export type HomeSession = {
  idToken: string;
  issuer: string;
  address: Address;
  name?: string;
  /** Milliseconds since the epoch. */
  expires: number;
  /** The organization the person chose in this tab. */
  preferredOrg?: string;
};
const KEY = "mow.home-session";
let memory: HomeSession | null = null;

export function saveSession(session: HomeSession) {
  memory = session;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // Private browsing: memory only.
  }
}
export function clearSession() {
  memory = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing stored.
  }
}
export function currentSession(): HomeSession | null {
  if (!memory) {
    try {
      const raw = sessionStorage.getItem(KEY);
      memory = raw ? (JSON.parse(raw) as HomeSession) : null;
    } catch {
      memory = null;
    }
  }
  // Treat a token within 30 seconds of expiry as expired, so a call never starts with it.
  if (memory && memory.expires <= Date.now() + 30000) {
    clearSession();
    return null;
  }
  return memory;
}
