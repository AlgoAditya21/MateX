import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';

type Config = { origin?: string; clientId?: string; clientSecret?: string };
type Client = Pick<OAuth2Client, 'generateAuthUrl' | 'getToken' | 'verifyIdToken'>;

/** Used by account routes to exchange a Google authorization code and verify its identity token. */
export function createGoogleOAuth({ origin, clientId, clientSecret }: Config, testClient?: Client) {
  if (!clientId && !clientSecret) return null;
  if (!origin || !clientId || !clientSecret) throw new Error('Set APP_ORIGIN, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together.');
  const site = new URL(origin);
  if (site.origin !== origin || !(site.protocol === 'https:' ||
    (site.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(site.hostname)))) {
    throw new Error('APP_ORIGIN must be the exact HTTPS site origin or an HTTP loopback origin.');
  }
  const redirectUri = `${origin}/api/auth/google/callback`;
  const client = testClient ?? new OAuth2Client(clientId, clientSecret, redirectUri);
  return {
    origin,
    authorizationUrl(state: string, nonce: string, challenge: string) {
      const url = new URL(client.generateAuthUrl({
        scope: ['openid', 'email'], state, code_challenge: challenge, code_challenge_method: CodeChallengeMethod.S256,
      }));
      url.searchParams.set('nonce', nonce);
      return url.href;
    },
    async exchange(code: string, codeVerifier: string, nonce: string) {
      const { tokens } = await client.getToken({ code, codeVerifier, redirect_uri: redirectUri });
      if (!tokens.id_token) throw new Error('Google did not return an ID token.');
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
      const claims = ticket.getPayload() as { sub?: string; nonce?: string; email_verified?: boolean } | undefined;
      if (!claims?.sub || claims.sub.length > 255 || claims.nonce !== nonce || claims.email_verified !== true) {
        throw new Error('Google account verification failed.');
      }
      return claims.sub;
    },
  };
}
