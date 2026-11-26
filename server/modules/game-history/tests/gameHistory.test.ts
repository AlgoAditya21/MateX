import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Chess } from 'chess.js';
import pg from 'pg';
import { command, nextGame, startTestApp } from '../../../../scripts/test-client.js';
import { createStore } from '../../../store.js';
import { ratingDelta } from '../gameHistoryStore.ts';

test('Elo rewards the winner and accounts for expectations', () => {
  assert.equal(ratingDelta(1200, 1200, 'w'), 16);
  assert.equal(ratingDelta(1200, 1200, 'b'), -16);
  assert.equal(ratingDelta(1200, 1200, null), 0);
  assert.ok(ratingDelta(1000, 1400, 'w') > 16);
});

test('finished invite appears only in the participants’ archives with playable PGN', async (t) => {
  const app = await startTestApp(process.env.TEST_DATABASE_URL);
  t.after(() => app.close());
  const [host, guest, visitor] = await Promise.all(['History Host', 'History Guest', 'History Visitor'].map(app.player));
  const read = async (cookie: string) => {
    const response = await fetch(`${app.url}/api/games`, { headers: { Cookie: cookie } });
    return response.json();
  };
  assert.equal((await fetch(`${app.url}/api/games`)).status, 401);
  const { code } = await command(host.socket, 'invite:create', { timeControl: '20min' });
  const opened = nextGame(host.socket);
  assert.equal((await command(guest.socket, 'invite:join', { code })).ok, true);
  const game = await opened;
  assert.equal(game.timeControl, '20min');
  assert.equal(game.clocks.b, 1_200_000);
  assert.deepEqual(await read(host.cookie), { games: [] });
  const white = game.players.w.id === host.id ? host : guest;
  const afterMove = nextGame(host.socket);
  assert.equal((await command(white.socket, 'game:move', { id: game.id, version: game.version, from: 'e2', to: 'e4' })).ok, true);
  await afterMove;
  const finished = nextGame(host.socket, (state) => state.result?.ratingDelta === 0);
  assert.equal((await command(white.socket, 'game:resign', { id: game.id })).ok, true);
  await finished;
  const { games } = await read(host.cookie);
  const guestArchive = await read(guest.cookie);
  assert.equal(games[0].myColor, game.players.w.id === host.id ? 'w' : 'b');
  assert.deepEqual(guestArchive, { games: [{ ...games[0], myColor: games[0].myColor === 'w' ? 'b' : 'w' }] });
  assert.deepEqual(await read(visitor.cookie), { games: [] });
  assert.equal(games.length, 1);
  assert.equal(games[0].winner, 'b');
  assert.equal(games[0].timeControl, '20min');
  const replay = new Chess();
  replay.loadPgn(games[0].pgn);
  assert.deepEqual(replay.history(), ['e4']);
  assert.equal(replay.getHeaders().Result, '0-1');
  assert.equal(replay.getHeaders().TimeControl, '1200+0');
});

test('completed computer games are validated, deduplicated, and private to their player', async (t) => {
  const app = await startTestApp(process.env.TEST_DATABASE_URL);
  t.after(() => app.close());
  const [player, visitor] = await Promise.all(['Computer Player', 'Computer Visitor'].map(app.player));
  const id = randomUUID();
  const game = { id, playerId: player.id, moves: ['f3', 'e5', 'g4', 'Qh4#'], timeControl: '10min', timedOut: false };
  const save = (cookie: string, body = game) => fetch(`${app.url}/api/games/computer`, {
    method: 'POST', headers: { Cookie: cookie, Origin: app.url, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const history = async (cookie: string) => (await fetch(`${app.url}/api/games`, { headers: { Cookie: cookie } })).json();
  assert.equal((await save(visitor.cookie)).status, 403);
  assert.equal((await save(player.cookie, { ...game, moves: ['Qh4#'] })).status, 400);
  assert.equal((await save(player.cookie, { ...game, moves: ['e4'] })).status, 400);
  const responses = await Promise.all([save(player.cookie), save(player.cookie)]);
  assert.deepEqual(await Promise.all(responses.map((response) => response.json())), [{ id }, { id }]);
  const { games } = await history(player.cookie);
  assert.equal(games.length, 1);
  assert.equal(games[0].mode, 'computer');
  assert.equal(games[0].rated, false);
  assert.equal(games[0].winner, 'b');
  assert.equal(games[0].reason, 'Checkmate');
  assert.equal(games[0].black, 'Computer');
  const replay = new Chess();
  replay.loadPgn(games[0].pgn);
  assert.deepEqual(replay.history(), game.moves);
  assert.deepEqual(await history(visitor.cookie), { games: [] });
});

test('PostgreSQL expires played games without changing lifetime ratings or reapplying an old result', {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const databaseUrl = new URL(process.env.TEST_DATABASE_URL!);
  const database = new pg.Pool({ connectionString: databaseUrl.toString() });
  t.after(() => database.end());
  // Other integration tests also start cleanup jobs, so give this test its own fixtures.
  const schema = `history_${randomUUID().replaceAll('-', '')}`;
  await database.query(`CREATE SCHEMA ${schema}`);
  databaseUrl.searchParams.set('options', `-c search_path=${schema}`);
  const store = await createStore(databaseUrl.toString());
  const oldId = randomUUID();
  const recentId = randomUUID();
  const oldComputerId = randomUUID();
  const recentComputerId = randomUUID();
  const storedIds = async () => (await database.query(
    `SELECT id FROM ${schema}.match_results WHERE id = ANY($1::uuid[]) ORDER BY played_at`, [[oldId, recentId]],
  )).rows.map(({ id }) => id);
  const week = 7 * 24 * 60 * 60 * 1000;
  const hour = 60 * 60 * 1000;
  const now = Date.now();
  let players;
  let expired;
  try {
    const { player: white, token: whiteToken } = await store.create('Database White');
    const { player: black, token: blackToken } = await store.create('Database Black');
    players = { w: white, b: black, whiteToken, blackToken };
    const template = { white: white.id, black: black.id, winner: 'w' as const, reason: 'Resignation', pgn: '1. e4 1-0' };
    expired = { ...template, id: oldId, finishedAt: now - week - hour, rated: true };
    const recent = { ...template, id: recentId, finishedAt: now - week + hour, rated: false };
    await store.createLiveGame({ id: oldId, players, state: { version: 1 } });
    assert.deepEqual(await Promise.all([store.finish(expired), store.finish(expired)]), [16, 16]);
    await store.createLiveGame({ id: recentId, players, state: { version: 1 } });
    await store.finish(recent);
    const computerGame = { playerId: white.id, moves: ['e4'], timeControl: '10min', timedOut: true };
    assert.equal(await store.saveComputerGame({ ...computerGame, id: oldComputerId }, white.name), true);
    assert.equal(await store.saveComputerGame({ ...computerGame, id: recentComputerId }, white.name), true);
    await database.query(`UPDATE ${schema}.computer_match_results SET played_at = $2 WHERE id = $1`, [oldComputerId, new Date(expired.finishedAt)]);
    assert.deepEqual(await storedIds(), [oldId, recentId]);
    const whiteHistory = await store.history(white.id);
    const blackHistory = await store.history(black.id);
    assert.deepEqual(whiteHistory.map((game) => game.id), [recentComputerId, recentId]);
    assert.deepEqual(blackHistory.map((game) => game.id), [recentId]);
    assert.equal(Number(blackHistory[0].playedAt), recent.finishedAt);
  } finally {
    await store.close();
  }

  // Startup schedules the sweep and shutdown waits for it to finish.
  const reopened = await createStore(databaseUrl.toString());
  await reopened.close();
  assert.deepEqual(await storedIds(), [recentId]);
  const computerIds = await database.query(`SELECT id FROM ${schema}.computer_match_results`);
  assert.deepEqual(computerIds.rows.map(({ id }) => id), [recentComputerId]);

  const afterCleanup = await createStore(databaseUrl.toString());
  try {
    assert.equal(await afterCleanup.finish(expired), 0);
    assert.deepEqual(await storedIds(), [recentId]);
    const winner = await afterCleanup.authenticate(players.whiteToken);
    const loser = await afterCleanup.authenticate(players.blackToken);
    assert.deepEqual([winner.rating, winner.wins, winner.games], [1216, 1, 1]);
    assert.deepEqual([loser.rating, loser.wins, loser.games], [1184, 0, 1]);
    assert.ok((await afterCleanup.leaderboard(true)).some((player) => player.id === players.w.id));
  } finally {
    await afterCleanup.close();
  }
});
