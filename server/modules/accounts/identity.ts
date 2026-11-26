import { randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { IncomingMessage } from 'node:http';

const ISSUER = 'knightshift';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
const COOKIE = 'knightshift_session';

export type SessionStore = {
  createAccountSession: (id: string, playerId: string, expiry: number) => Promise<void>;
  accountSession: (id: string, playerId: string) => Promise<{ id: string } | null>;
  revokeAccountSession: (id: string) => Promise<void>;
};

/** Used by account routes and the arena to sign and verify purpose-bound, revocable sessions. */
export function createIdentity(store: SessionStore, configuredSecret: string | undefined, secure: boolean) {
  if ((secure || configuredSecret) && Buffer.byteLength(configuredSecret ?? '') < 32) {
    throw new Error('Set JWT_SECRET to at least 32 bytes.');
  }
  const secret = configuredSecret ? Buffer.from(configuredSecret) : randomBytes(32);
  const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, path: '/', secure };

  function issue(audience: string, claims: Record<string, string>, lifetime: number) {
    return new SignJWT(claims).setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(ISSUER).setAudience(audience).setIssuedAt().setExpirationTime(lifetime + Math.floor(Date.now() / 1000)).sign(secret);
  }

  async function verify(token: string | undefined, audience: string) {
    if (!token || token.length > 3500) return null;
    try {
      const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience, typ: 'JWT', algorithms: ['HS256'] });
      return payload;
    } catch {
      return null;
    }
  }

  function readCookie(request: IncomingMessage, name: string) {
    const prefix = `${name}=`;
    return request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
  }

  async function session(request: IncomingMessage) {
    const claims = await verify(readCookie(request, COOKIE), 'account');
    if (!claims?.sid || typeof claims.sid !== 'string' || !UUID.test(claims.sid) ||
      !claims.sub || !UUID.test(claims.sub) || !claims.exp) return null;
    const player = await store.accountSession(claims.sid, claims.sub);
    return player ? { player, id: claims.sid, expiresAt: claims.exp * 1000 } : null;
  }

  return {
    session, cookieOptions, cookieName: COOKIE, readCookie, issue, verify,
    async create(playerId: string) {
      const id = randomUUID();
      const maxAge = SESSION_SECONDS * 1000;
      const token = await issue('account', { sub: playerId, sid: id }, SESSION_SECONDS);
      await store.createAccountSession(id, playerId, Date.now() + maxAge);
      return { token, maxAge };
    },
    revoke: store.revokeAccountSession,
  };
}
