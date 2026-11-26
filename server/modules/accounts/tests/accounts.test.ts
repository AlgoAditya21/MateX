import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { SignJWT } from 'jose';
import pg from 'pg';
import { command, nextEvent, startTestApp } from '../../../../scripts/test-client.js';

const secret = 'disposable-test-secret-at-least-32-bytes';
const password = 'opening rook on the eighth rank';

function cookie(response: Response, name: string) {
  const found = response.headers.getSetCookie().find((value) => value.startsWith(name + '='));
  assert.ok(found, `Missing ${name} cookie`);
  assert.match(found, /HttpOnly/);
  assert.match(found, /SameSite=Lax/);
  return found.split(';')[0]!;
}

function request(url: string, path: string, body?: object, cookieValue?: string, origin = url) {
  return fetch(`${url}/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookieValue ? { Cookie: cookieValue } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
}

test('password accounts upgrade guests, protect sessions, and revoke authenticated sockets on logout', async () => {
  const database = process.env.TEST_DATABASE_URL;
  let app = await startTestApp(database, { jwtSecret: secret });
  const pool = database ? new pg.Pool({ connectionString: database }) : null;
  const accountRecord = async (id: string) => (await pool?.query(
    'SELECT email, created_at, last_signed_in_at FROM account_credentials WHERE player_id = $1', [id],
  ))?.rows[0];
  try {
    const guest = await app.player('Keep Guest History');
    const suffix = randomUUID().slice(0, 6);
    const username = `alice_${suffix}`;
    const email = `${username}@example.test`;
    const shortPassword = 'Mate';
    const body = { username: username.toUpperCase(), email: email.toUpperCase(), password: shortPassword };
    assert.equal((await request(app.url, 'auth/register', body, guest.cookie, 'https://untrusted.test')).status, 403);
    assert.equal((await request(app.url, 'auth/register', { ...body, password: 'Mat' }, guest.cookie)).status, 400);
    const revokedGuest = new Promise((resolve) => guest.socket.once('disconnect', resolve));
    const registered = await request(app.url, 'auth/register', body, guest.cookie);
    assert.equal(registered.status, 201);
    const session = cookie(registered, 'knightshift_session');
    const player = (await registered.json()).player;
    assert.equal(player.id, guest.id);
    assert.equal(player.username, username);
    assert.equal(Object.hasOwn(player, 'email'), false);
    assert.equal(Object.hasOwn(player, 'last_signed_in_at'), false);
    const registeredRecord = await accountRecord(player.id);
    if (pool) {
      assert.equal(registeredRecord.email, email);
      assert.ok(registeredRecord.created_at instanceof Date);
      assert.ok(registeredRecord.last_signed_in_at >= registeredRecord.created_at);
    }
    await revokedGuest;
    assert.equal((await (await request(app.url, 'session', undefined, guest.cookie)).json()).player, null);
    assert.equal((await request(app.url, 'auth/register', body)).status, 409);
    assert.equal((await request(app.url, 'auth/login', { email, password: 'wrong' })).status, 401);
    assert.deepEqual(await accountRecord(player.id), registeredRecord);
    assert.equal((await request(app.url, 'social', undefined, session + 'tampered')).status, 401);

    if (database) {
      await app.close();
      app = await startTestApp(database, { jwtSecret: secret });
      assert.deepEqual((await (await request(app.url, 'session', undefined, session)).json()).player, player);
    }
    const payload = JSON.parse(Buffer.from(session.split('.')[1]!, 'base64url').toString());
    const expired = await new SignJWT({ sub: player.id, sid: payload.sid })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).setIssuer('knightshift').setAudience('account')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 30).sign(Buffer.from(secret));
    assert.equal((await request(app.url, 'social', undefined, `knightshift_session=${expired}`)).status, 401);
    const signed = await request(app.url, 'auth/login', { email, password: shortPassword });
    assert.equal(signed.status, 200);
    if (pool) {
      const loginRecord = await accountRecord(player.id);
      assert.deepEqual(loginRecord.created_at, registeredRecord.created_at);
      assert.ok(loginRecord.last_signed_in_at > registeredRecord.last_signed_in_at);
    }
    const loginSession = cookie(signed, 'knightshift_session');
    const socket = await app.connect(loginSession);
    const disconnected = new Promise((resolve) => socket.once('disconnect', resolve));
    assert.equal((await request(app.url, 'auth/logout', {}, loginSession)).status, 200);
    await disconnected;
    assert.equal((await request(app.url, 'social', undefined, loginSession)).status, 401);
    await assert.rejects(app.connect(loginSession), /Start a player session/);
  } finally {
    await app.close();
    await pool?.end();
  }
});

test('PostgreSQL removes expired sign-in activity while accounts can still sign in', {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  const pool = new pg.Pool({ connectionString: url.toString() });
  const schema = `signin_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set('options', `-c search_path=${schema}`);
  let app = await startTestApp(url.toString(), { jwtSecret: secret });
  try {
    async function register(username: string) {
      const email = `${username}@example.test`;
      const response = await request(app.url, 'auth/register', { username, email, password });
      assert.equal(response.status, 201);
      return { email, player: (await response.json()).player };
    }
    const dormant = await register('dormant');
    const recent = await register('recent');
    assert.equal((await request(app.url, 'auth/login', { email: recent.email, password })).status, 200);
    const getEvents = async (playerId: string) => (await pool.query(
      `SELECT signed_in_at FROM ${schema}.account_sign_ins WHERE player_id = $1 ORDER BY id`, [playerId],
    )).rows;
    assert.equal((await getEvents(recent.player.id)).length, 2);
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await pool.query(`UPDATE ${schema}.account_sign_ins SET signed_in_at = $2 WHERE player_id = $1`, [dormant.player.id, old]);
    await pool.query(`UPDATE ${schema}.account_credentials SET last_signed_in_at = $2 WHERE player_id = $1`, [dormant.player.id, old]);
    await pool.query(`UPDATE ${schema}.account_sessions SET expires_at = $2 WHERE player_id = $1`, [dormant.player.id, old]);

    await app.close();
    const cleanup = await startTestApp(url.toString(), { jwtSecret: secret });
    await cleanup.close();
    assert.deepEqual(await getEvents(dormant.player.id), []);
    assert.equal((await getEvents(recent.player.id)).length, 2);
    const { rows } = await pool.query(`SELECT email, last_signed_in_at FROM ${schema}.account_credentials WHERE player_id = $1`, [dormant.player.id]);
    assert.deepEqual(rows, [{ email: dormant.email, last_signed_in_at: null }]);
    assert.equal((await pool.query(`SELECT id FROM ${schema}.account_sessions WHERE player_id = $1`, [dormant.player.id])).rowCount, 0);

    app = await startTestApp(url.toString(), { jwtSecret: secret });
    const signed = await request(app.url, 'auth/login', { email: dormant.email, password });
    assert.equal(signed.status, 200);
    assert.equal((await signed.json()).player.id, dormant.player.id);
    assert.equal((await getEvents(dormant.player.id)).length, 1);
  } finally {
    await app.close();
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    await pool.end();
  }
});

test('registered friends and blocks control challenge requests', async (t) => {
  const app = await startTestApp(process.env.TEST_DATABASE_URL, { jwtSecret: secret });
  t.after(() => app.close());
  const suffix = randomUUID().slice(0, 6);
  async function register(username: string) {
    const response = await request(app.url, 'auth/register', { username, email: `${username}@example.test`, password });
    assert.equal(response.status, 201);
    const identity = cookie(response, 'knightshift_session');
    return { player: (await response.json()).player, identity, socket: await app.connect(identity) };
  }
  const alice = await register(`alice_${suffix}`);
  const bob = await register(`bob_${suffix}`);
  const social = (identity: string, body?: object) => request(app.url, 'social', body, identity);
  await social(bob.identity, { action: 'policy', policy: 'friends' });
  assert.match((await command(alice.socket, 'challenge:send', { targetId: bob.player.id })).error, /not accepting/);
  await social(alice.identity, { action: 'request', username: bob.player.username });
  const friends = await (await social(bob.identity)).json();
  assert.equal(friends.connections[0].status, 'incoming');
  await social(bob.identity, { action: 'accept', target: alice.player.id });
  const sent = await command(alice.socket, 'challenge:send', { targetId: bob.player.id });
  assert.ok(sent.id);
  const closed = nextEvent(alice.socket, 'challenge:inbox', ({ outgoing, notice }) => !outgoing && notice?.includes('preferences'));
  await social(bob.identity, { action: 'block', target: alice.player.id });
  await closed;
  assert.match((await command(bob.socket, 'challenge:respond', { id: sent.id, response: 'accept' })).error, /no longer/);
  await command(alice.socket, 'queue:join', { timeControl: 'rapid' });
  assert.equal((await command(bob.socket, 'queue:join', { timeControl: 'rapid' })).waiting, true);
  const report = await social(bob.identity, { action: 'report', target: alice.player.id, reason: 'spam', details: 'Repeated invites' });
  assert.ok((await report.json()).reportId);
  const view = await (await social(bob.identity)).json();
  assert.deepEqual(view.connections, []);
  assert.equal(view.blocked[0].id, alice.player.id);
  assert.equal(Object.hasOwn(view, 'reports'), false);
});

test('Google OAuth requires browser state, PKCE, and nonce, then issues the same account JWT', async (t) => {
  let nonce = '';
  let challenge = '';
  let verifiedEmail = true;
  let validNonce = true;
  const subject = randomUUID();
  const onGoogle = { origin: 'http://localhost:5173', clientId: 'test-client', clientSecret: 'test-secret' };
  const app = await startTestApp(process.env.TEST_DATABASE_URL, { jwtSecret: secret, google: onGoogle,
    googleClient: {
      generateAuthUrl(options) {
        challenge = options.code_challenge;
        assert.equal(options.code_challenge_method, 'S256');
        return `https://accounts.google.com/o/oauth2/v2/auth?state=${options.state}`;
      },
      async getToken({ code, codeVerifier, redirect_uri }) {
        assert.equal(code, 'mock-code');
        assert.equal(createHash('sha256').update(codeVerifier).digest('base64url'), challenge);
        assert.equal(redirect_uri, onGoogle.origin + '/api/auth/google/callback');
        return { tokens: { id_token: 'mock-token' } };
      },
      async verifyIdToken({ idToken, audience }) {
        assert.equal(idToken, 'mock-token');
        assert.equal(audience, onGoogle.clientId);
        return { getPayload: () => ({ sub: subject, nonce: validNonce ? nonce : 'wrong-nonce', email_verified: verifiedEmail }) };
      },
    },
  });
  t.after(() => app.close());
  async function oauth() {
    const started = await request(app.url, 'auth/google');
    const destination = new URL(started.headers.get('location')!);
    nonce = destination.searchParams.get('nonce')!;
    assert.ok(nonce);
    const state = destination.searchParams.get('state');
    assert.ok(state);
    const flow = cookie(started, 'knightshift_oauth');
    const malformed = await request(app.url, 'auth/google/callback?code=mock-code&state=wrong', undefined, flow);
    assert.match(malformed.headers.get('location')!, /auth=failed$/);
    return request(app.url, `auth/google/callback?state=${state}&code=mock-code`, undefined, flow);
  }
  verifiedEmail = false;
  assert.match((await oauth()).headers.get('location')!, /auth=failed$/);
  verifiedEmail = true;
  validNonce = false;
  assert.match((await oauth()).headers.get('location')!, /auth=failed$/);
  validNonce = true;
  const started = await oauth();
  assert.match(started.headers.get('location')!, /auth=setup$/);
  const setup = cookie(started, 'knightshift_account_setup');
  assert.equal((await (await request(app.url, 'session', undefined, setup)).json()).needsUsername, true);
  assert.equal((await request(app.url, 'social', undefined, setup.replace('knightshift_account_setup', 'knightshift_session'))).status, 401);
  const form = { username: `google_${subject.slice(0, 6)}` };
  const completed = await request(app.url, 'auth/google/finish', form, setup);
  assert.equal(completed.status, 201);
  const first = (await completed.json()).player;
  assert.equal((await request(app.url, 'auth/google/finish', form, setup)).status, 409);
  const returning = await oauth();
  assert.match(returning.headers.get('location')!, /auth=signed-in$/);
  const session = cookie(returning, 'knightshift_session');
  assert.equal((await (await request(app.url, 'session', undefined, session)).json()).player.id, first.id);
});
