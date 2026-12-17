import { createRemoteJWKSet, jwtVerify } from 'jose';

export class AuthError extends Error {}
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
export async function verifyRequest(
  request: Request,
  env: { readonly HOME_URL: string; readonly SESSION_AUDS: string },
) {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') || '')?.[1];
  if (!token) throw new AuthError('Connect at Home first.');
  const home = new URL(env.HOME_URL);
  const local = ['localhost', '127.0.0.1'].includes(home.hostname);
  if (!local && home.origin !== 'https://www.faithnet.me') throw new AuthError('Unknown Home issuer.');
  let keys = keySets.get(home.origin);
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/jwks', home));
    keySets.set(home.origin, keys);
  }
  try {
    const audience = env.SESSION_AUDS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const { payload, protectedHeader } = await jwtVerify(token, keys, {
      audience,
      requiredClaims: ['iss', 'sub', 'exp'],
    });
    if (protectedHeader.typ !== 'JWT' && !(local && protectedHeader.typ === undefined)) throw Error();
    if (
      local
        ? payload.iss !== home.origin
        : !/^https:\/\/(?:[a-z0-9-]+\.)?faithnet\.me$/.test(String(payload.iss))
    )
      throw Error();
    const address = /^(?:eip155:34348:)?(0x[0-9a-f]{40})$/i.exec(String(payload.sub))?.[1].toLowerCase();
    if (!address || /^0x0{40}$/i.test(address)) throw Error();
    const label = [payload.name, payload.agent_name, payload.email].find(
      (claim): claim is string => typeof claim === 'string' && claim.trim().length > 0,
    );
    return {
      sub: String(payload.sub),
      address,
      token,
      expiresAt: payload.exp!,
      account: { address, label: label?.trim() ?? null },
      /** The account names Home signed: who may come in while the site is coming soon. */
      names: [payload.name, payload.agent_name].filter((n): n is string => typeof n === 'string').map((n) => n.trim().toLowerCase()),
    };
  } catch {
    throw new AuthError('The Home sign-in could not be verified.');
  }
}
