import { createHash, randomBytes } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { createIdentity } from './identity.ts';
import type { createAccountStore } from './accountStore.ts';
import type { createGoogleOAuth } from './google.ts';
import { checkPassword, hashPassword } from './password.ts';

const FLOW = 'knightshift_oauth';
const ONBOARDING = 'knightshift_account_setup';
const SHORT_SECONDS = 600;
type Store = ReturnType<typeof createAccountStore>;
type Identity = ReturnType<typeof createIdentity>;
type Google = ReturnType<typeof createGoogleOAuth>;
type RevokeSockets = (room: string, guestsOnly?: boolean) => void;

function normalizeEmail(value: unknown) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function normalizeUsername(value: unknown) {
  const username = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[a-z][a-z0-9_]{2,19}$/.test(username) ? username : null;
}

/** Used by the HTTP app to register, sign in, and sign out players with password or Google authentication. */
export function registerAccountRoutes(app: Express, store: Store, identity: Identity, google: Google,
  guestHash: (request: Request) => string | undefined, revokeSockets: RevokeSockets) {
  const attempts = new Map<string, number>();
  let windowEnds = 0;
  app.use('/api/auth', (request, response, next) => {
    if (request.method !== 'POST') return next();
    const now = Date.now();
    if (now >= windowEnds) {
      attempts.clear();
      windowEnds = now + 60_000;
    }
    const ip = request.ip ?? '';
    const count = (attempts.get(ip) ?? 0) + 1;
    attempts.set(ip, count);
    if (count > 30 && request.path !== '/logout') return response.status(429).json({ error: 'Too many attempts. Try again in a minute.' });
    next();
  });

  async function signIn(request: Request, response: Response, playerId: string) {
    const previous = await identity.session(request);
    const session = await identity.create(playerId);
    if (previous) {
      await identity.revoke(previous.id);
      revokeSockets(`auth:${previous.id}`);
    }
    response.cookie(identity.cookieName, session.token, { ...identity.cookieOptions, maxAge: session.maxAge });
    response.clearCookie('knightshift', identity.cookieOptions);
    response.clearCookie(ONBOARDING, identity.cookieOptions);
  }

  function setup(request: Request) {
    return identity.verify(identity.readCookie(request, ONBOARDING), 'google-setup');
  }

  app.post('/api/auth/register', async (request, response) => {
    const username = normalizeUsername(request.body?.username);
    const email = normalizeEmail(request.body?.email);
    const password = request.body?.password;
    if (!username) return response.status(400).json({ error: 'Choose a username with 3–20 letters, digits or underscores, starting with a letter.' });
    if (!email) return response.status(400).json({ error: 'Enter a valid email address.' });
    if (typeof password !== 'string' || password.length < 4 || password.length > 128) {
      return response.status(400).json({ error: 'Choose a password with 4–128 characters.' });
    }
    const player = await store.createAccount(username, { email, passwordHash: await hashPassword(password) }, guestHash(request));
    if (!player) return response.status(409).json({ error: 'That email or username is already in use.' });
    revokeSockets(player.id, true);
    await signIn(request, response, player.id);
    response.status(201).json({ player });
  });

  app.post('/api/auth/login', async (request, response) => {
    const email = normalizeEmail(request.body?.email);
    const password = request.body?.password;
    if (!email || typeof password !== 'string' || !password.length || password.length > 128) {
      return response.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const credentials = await store.credentialsForEmail(email);
    if (!await checkPassword(password, credentials?.hash) || !credentials) {
      return response.status(401).json({ error: 'Email or password is incorrect.' });
    }
    const [player] = await store.playersByIds([credentials.id]);
    if (!player) return response.status(401).json({ error: 'Email or password is incorrect.' });
    await signIn(request, response, player.id);
    response.json({ player });
  });

  app.post('/api/auth/logout', async (request, response) => {
    const session = await identity.session(request);
    if (session) {
      await identity.revoke(session.id);
      revokeSockets(`auth:${session.id}`);
    }
    response.clearCookie(identity.cookieName, identity.cookieOptions);
    response.clearCookie(ONBOARDING, identity.cookieOptions);
    response.json({ ok: true });
  });

  app.get('/api/auth/google', async (_request, response) => {
    if (!google) return response.status(503).json({ error: 'Google sign-in is unavailable.' });
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const nonce = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    response.cookie(FLOW, await identity.issue('google-flow', { state, verifier, nonce }, SHORT_SECONDS), {
      ...identity.cookieOptions, maxAge: SHORT_SECONDS * 1000,
    });
    response.redirect(google.authorizationUrl(state, nonce, challenge));
  });

  app.get('/api/auth/google/callback', async (request, response) => {
    if (!google) return response.status(503).json({ error: 'Google sign-in is unavailable.' });
    response.set('Referrer-Policy', 'no-referrer');
    const redirect = (result: string) => response.redirect(`${google.origin}/?auth=${result}`);
    const flow = await identity.verify(identity.readCookie(request, FLOW), 'google-flow');
    response.clearCookie(FLOW, identity.cookieOptions);
    const { state, code } = request.query;
    if (typeof state !== 'string' || typeof code !== 'string' || !code || code.length > 2048 ||
      flow?.state !== state || typeof flow.verifier !== 'string' || typeof flow.nonce !== 'string') return redirect('failed');
    let subject;
    try {
      subject = await google.exchange(code, flow.verifier, flow.nonce);
    } catch {
      return redirect('failed');
    }
    const existing = await store.playerByGoogle(subject);
    if (existing) {
      await signIn(request, response, existing);
      return redirect('signed-in');
    }
    response.cookie(ONBOARDING, await identity.issue('google-setup', { sub: subject }, SHORT_SECONDS), {
      ...identity.cookieOptions, maxAge: SHORT_SECONDS * 1000,
    });
    redirect('setup');
  });

  app.post('/api/auth/google/finish', async (request, response) => {
    const proof = google && await setup(request);
    if (!proof?.sub) return response.status(401).json({ error: 'Sign in with Google again to finish creating your account.' });
    const username = normalizeUsername(request.body?.username);
    if (!username) return response.status(400).json({ error: 'Choose a username with 3–20 letters, digits or underscores, starting with a letter.' });
    const player = await store.createAccount(username, { googleSubject: proof.sub }, guestHash(request));
    if (!player) return response.status(409).json({ error: 'That username is already in use or this account was already created.' });
    revokeSockets(player.id, true);
    await signIn(request, response, player.id);
    response.status(201).json({ player });
  });

  return { googleEnabled: Boolean(google), needsUsername: async (request: Request) => Boolean(google && (await setup(request))?.sub) };
}
