import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { attachArena } from './arena.js';
import { createStore, hashToken } from './store.js';
import { registerGameHistoryRoutes } from './modules/game-history/index.ts';
import { createGroqCoach, registerGameCoachingRoute } from './modules/game-coaching/index.ts';
import { createGoogleOAuth, createIdentity, registerAccountRoutes } from './modules/accounts/index.ts';
import { registerSocialRoutes } from './modules/social/index.ts';
import { createMetrics } from './modules/metrics/index.ts';

export async function createApp({
  databaseUrl = process.env.DATABASE_URL || undefined,
  secure = process.env.NODE_ENV === 'production',
  metricsToken = process.env.METRICS_TOKEN,
  jwtSecret = process.env.JWT_SECRET,
  google = {
    origin: process.env.APP_ORIGIN,
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  },
  googleClient,
  groqKey = process.env.GROQ_API_KEY,
  groqFetch,
} = {}) {
  const provider = createGoogleOAuth(google, googleClient);
  const store = await createStore(databaseUrl);
  const identity = createIdentity(store, jwtSecret, secure);
  const app = express();
  const server = createServer(app);
  const sameOrigin = (request) => {
    const origin = request.headers.origin;
    if (request.headers['sec-fetch-site'] === 'cross-site') return false;
    if (!origin) return true;
    const protocol = secure ? 'https' : 'http';
    return origin === `${protocol}://${request.headers.host}`;
  };
  const io = new Server(server, {
    transports: ['websocket'],
    maxHttpBufferSize: 8192,
    allowRequest: (request, callback) => callback(null, sameOrigin(request)),
  });

  function sessionToken(request) {
    return request.headers.cookie?.match(/(?:^|;\s*)knightshift=([0-9a-f]{64})(?:;|$)/)?.[1];
  }

  async function authenticate(request) {
    const session = await identity.session(request);
    return session?.player ?? await store.authenticate(sessionToken(request));
  }

  app.disable('x-powered-by');
  if (secure && process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  const metrics = createMetrics(app, metricsToken, secure);
  app.use('/api', (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (request.method === 'POST' && !sameOrigin(request)) return response.status(403).json({ error: 'Origin declined.' });
    next();
  });
  registerGameHistoryRoutes(app, store, authenticate);
  app.use('/api', express.json({ limit: '1kb' }));
  app.get('/api/health', async (_request, response) => {
    try {
      await store.ready();
      response.json({ ok: true });
    } catch {
      response.status(503).json({ ok: false });
    }
  });

  const auth = registerAccountRoutes(app, store, identity, provider, (request) => {
    const token = sessionToken(request);
    return token ? hashToken(token) : undefined;
  }, (room, guestsOnly) => {
    for (const socketId of io.sockets.adapter.rooms.get(room) ?? []) {
      const socket = io.sockets.sockets.get(socketId);
      if (socket && (!guestsOnly || !socket.data.identity)) socket.disconnect(true);
    }
  });
  app.get('/api/session', async (request, response) => {
    const player = await authenticate(request);
    response.json({ player, googleEnabled: auth.googleEnabled, needsUsername: !player?.username && await auth.needsUsername(request) });
  });

  app.post('/api/session', async (request, response) => {
    const existing = await authenticate(request);
    if (existing) return response.json({ player: existing });
    const name = request.body?.name ?? '';
    if (typeof name !== 'string' || (name.trim() && !/^[\p{L}\p{N} _-]{2,20}$/u.test(name.trim()))) {
      return response.status(400).json({ error: 'Use 2–20 letters, numbers, spaces, dashes or underscores.' });
    }
    const { token, player } = await store.create(name.trim());
    response.cookie('knightshift', token, { sameSite: 'lax', httpOnly: true, secure, maxAge: 365 * 86400_000 });
    response.status(201).json({ player });
  });

  app.get('/api/leaderboard', async (request, response) => {
    response.json({ players: await store.leaderboard(request.query.by === 'wins') });
  });
  registerGameCoachingRoute(app, createGroqCoach(groqKey, groqFetch));
  registerSocialRoutes(app, store.social, store, authenticate);

  app.use('/api', (_request, response) => response.status(404).json({ error: 'Endpoint not found.' }));
  app.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url))));
  app.use((error, _request, response, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    response.status(status).json({ error: status >= 500 ? 'The server is temporarily unavailable.' :
      status === 429 ? 'Too many attempts. Try again shortly.' : 'Invalid request.' });
  });

  io.use(async (socket, next) => {
    try {
      const session = await identity.session(socket.request);
      const player = session?.player ?? await store.authenticate(sessionToken(socket.request));
      if (!player) return next(new Error('Start a player session first.'));
      socket.data.player = player;
      socket.data.identity = session;
      next();
    } catch {
      next(new Error('The server is temporarily unavailable.'));
    }
  });

  io.on('connection', (socket) => {
    const session = socket.data.identity;
    if (!session) return;
    socket.join(`auth:${session.id}`);
    const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, session.expiresAt - Date.now()));
    expiry.unref();
    socket.once('disconnect', () => clearTimeout(expiry));
  });
  const stopArena = await attachArena(io, store, metrics, store.social);
  return {
    server,
    async close() {
      const drained = stopArena();
      await io.close();
      await drained;
      metrics.stop();
      await store.close();
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL && !process.env.PGHOST) {
    throw new Error('Configure DATABASE_URL or PGHOST to start Knightshift in production.');
  }
  const app = await createApp();
  const port = Number(process.env.PORT || 3001);
  app.server.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Knightshift API listening on port ${app.server.address().port}`));
  process.once('SIGTERM', () => void app.close());
  process.once('SIGINT', () => void app.close());
}
