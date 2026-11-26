import assert from 'node:assert/strict';
import test from 'node:test';
import { command, nextGame, startTestApp } from '../scripts/test-client.js';

test('rated game validates moves, resyncs a reconnect and records checkmate once', async (t) => {
  const arena = await startTestApp();
  t.after(() => arena.close());
  const [alex, sam, outsider] = await Promise.all(['Alex', 'Sam', 'Outsider'].map(arena.player));
  const start = nextGame(alex.socket);
  assert.equal((await command(alex.socket, 'queue:join')).waiting, true);
  assert.equal((await command(sam.socket, 'queue:join')).matched, true);
  let game = await start;
  const [white, black] = game.players.w.id === alex.id ? [alex, sam] : [sam, alex];
  const move = (player, from, to, version = game.version) => command(player.socket, 'game:move', { id: game.id, from, to, version });
  assert.match((await move(outsider, 'e2', 'e4')).error, /not found/i);
  assert.match((await move(black, 'e7', 'e5')).error, /turn/i);
  assert.match((await move(white, 'e2', 'e6')).error, /illegal/i);

  async function play(player, from, to, final = false) {
    const next = nextGame(white.socket, (state) => !final || (state.result && state.result.ratingDelta !== null));
    assert.equal((await move(player, from, to)).ok, true);
    game = await next;
  }
  await play(white, 'f2', 'f3');
  assert.match((await move(black, 'e7', 'e5', game.version - 1)).error, /changed/i);
  let resumed;
  const resynced = await arena.connect(black.cookie, (socket) => { resumed = nextGame(socket); });
  assert.equal((await resumed).fen, game.fen);
  black.socket.disconnect();
  black.socket = resynced;
  await play(black, 'e7', 'e5');
  await play(white, 'g2', 'g4');
  await play(black, 'd8', 'h4', true);
  assert.deepEqual(game.result, { winner: 'b', reason: 'Checkmate', ratingDelta: -16 });
  assert.match((await command(black.socket, 'game:resign', { id: game.id })).error, /ended/);
  const { players } = await (await fetch(`${arena.url}/api/leaderboard?by=wins`)).json();
  assert.deepEqual(players.map(({ id, rating, wins, games }) => ({ id, rating, wins, games })), [
    { id: black.id, rating: 1216, wins: 1, games: 1 },
    { id: white.id, rating: 1184, wins: 0, games: 1 },
  ]);
});

test('friend invite is single-use and casual games leave rankings alone', async (t) => {
  const arena = await startTestApp();
  t.after(() => arena.close());
  const [host, guest] = await Promise.all(['Host', 'Guest'].map(arena.player));
  const { code } = await command(host.socket, 'invite:create');
  assert.match((await command(host.socket, 'invite:join', { code })).error, /another player/i);
  const start = nextGame(host.socket);
  assert.equal((await command(guest.socket, 'invite:join', { code })).ok, true);
  const game = await start;
  assert.equal(game.rated, false);
  const finished = nextGame(host.socket, (state) => state.result?.ratingDelta === 0);
  await command(guest.socket, 'game:resign', { id: game.id });
  await finished;
  assert.match((await command(guest.socket, 'invite:join', { code })).error, /already used/i);
  assert.deepEqual(await (await fetch(`${arena.url}/api/leaderboard`)).json(), { players: [] });
});

