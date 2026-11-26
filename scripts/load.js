import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { command, connectTestApp, nextEvent, nextGame, startTestApp } from './test-client.js';

const connections = Number(process.argv[2] || 100);
const rounds = Number(process.env.LOAD_ROUNDS || 1);
const thinkTime = Number(process.env.LOAD_MOVE_DELAY_MS || 0);
const flow = process.env.LOAD_FLOW || 'ranked';
if (!Number.isInteger(connections) || connections < 2 || connections % 2) {
  throw new Error('Pass an even connection count of at least 2.');
}
if (!Number.isInteger(rounds) || rounds < 1 || !Number.isInteger(thinkTime) || thinkTime < 0 || thinkTime > 30_000) {
  throw new Error('Use a positive LOAD_ROUNDS count and a LOAD_MOVE_DELAY_MS value from 0 to 30000.');
}
if (!['ranked', 'challenge'].includes(flow)) throw new Error('Use LOAD_FLOW=ranked or LOAD_FLOW=challenge.');

const target = process.env.LOAD_TARGET_URL;
const arena = target ? connectTestApp(target) : await startTestApp(process.env.TEST_DATABASE_URL);
const latencies = [];
const sendLatencies = [];
const acceptLatencies = [];
const runningSince = performance.now();
const plies = [
  ['a2', 'a3'], ['a7', 'a6'], ['b2', 'b3'], ['b7', 'b6'], ['c2', 'c3'], ['c7', 'c6'],
  ['a3', 'a4'], ['a6', 'a5'], ['f2', 'f3'], ['e7', 'e5'], ['g2', 'g4'], ['d8', 'h4'],
];
let reconnects = 0;
let leaderboardReads = 0;
let directories = 0;

async function watchPresence(socket, expectedCount) {
  const snapshot = nextEvent(socket, 'presence:online');
  assert.equal((await command(socket, 'presence:watch')).ok, true);
  const online = await snapshot;
  if (expectedCount !== undefined) assert.equal(online.length, expectedCount);
  assert.equal(new Set(online.map(({ id }) => id)).size, online.length);
  directories++;
  return online;
}

async function requestChallenges(clients) {
  const matches = [];
  for (let index = 0; index < clients.length; index += 2) {
    const sender = clients[index];
    const recipient = clients[index + 1];
    matches.push((async () => {
      const delivered = nextEvent(recipient.socket, 'challenge:inbox',
        (inbox) => inbox.incoming.some((request) => request.from.id === sender.id));
      const sentAt = performance.now();
      const reply = await command(sender.socket, 'challenge:send', { targetId: recipient.id, timeControl: 'rapid' });
      assert.ok(reply.id, reply.error);
      const inbox = await delivered;
      sendLatencies.push(performance.now() - sentAt);
      assert.ok(inbox.incoming.some((request) => request.id === reply.id && request.timeControl === 'rapid'));
      const acceptedAt = performance.now();
      const [accepted] = await Promise.all([
        command(recipient.socket, 'challenge:respond', { id: reply.id, response: 'accept' }),
        nextGame(sender.socket, (game) => game.version === 0),
        nextGame(recipient.socket, (game) => game.version === 0),
      ]);
      acceptLatencies.push(performance.now() - acceptedAt);
      assert.equal(accepted.ok, true, accepted.error);
    })());
  }
  await Promise.all(matches);
}

async function checkLeaderboard() {
  const response = await fetch(`${arena.url}/api/leaderboard?by=wins`);
  assert.equal(response.status, 200);
  leaderboardReads++;
  return (await response.json()).players;
}

try {
  const clients = [];
  // Ramp up sessions to keep the loopback accept queue from capping the WebSocket workload.
  while (clients.length < connections) {
    const start = clients.length;
    const count = Math.min(20, connections - start);
    clients.push(...await Promise.all(Array.from({ length: count }, (_, index) => arena.player(`Load Player ${start + index + 1}`))));
  }
  const clientsById = new Map(clients.map((client) => [client.id, client]));
  if (flow === 'challenge') {
    const rosters = await Promise.all(clients.map(({ socket }) => watchPresence(socket, connections)));
    assert.ok(rosters.every((roster) => roster.every((player) => !player.playing)));
  }
  for (let round = 0; round < rounds; round++) {
    // The other player can still be receiving the previous game's final snapshot.
    const opened = clients.map(({ socket }) => nextGame(socket, (game) => game.version === 0 && !game.result));
    if (flow === 'challenge') await requestChallenges(clients);
    else await Promise.all(clients.map(({ socket }) => command(socket, 'queue:join', { timeControl: 'rapid' })));
    const games = new Map((await Promise.all(opened)).map((game) => [game.id, game]));
    assert.equal(games.size, connections / 2);

    await Promise.all([...games.values()].map(async (initial, gameIndex) => {
      let game = initial;
      const white = clientsById.get(game.players.w.id);
      const black = clientsById.get(game.players.b.id);
      assert.equal(game.rated, flow === 'ranked');
      for (const [index, [from, to]] of plies.entries()) {
        if (thinkTime) await delay(thinkTime);
        if (index === 3 && gameIndex % 10 === 0) {
          black.socket.disconnect();
          let resumed;
          black.socket = await arena.connect(black.cookie, (socket) => { resumed = nextGame(socket); });
          const resynced = await resumed;
          assert.equal(resynced.version, game.version);
          assert.equal(resynced.fen, game.fen);
          if (flow === 'challenge') await watchPresence(black.socket);
          reconnects++;
        }
        const mover = index % 2 ? black : white;
        const last = index === plies.length - 1;
        const state = nextGame(white.socket, (event) => event.id === game.id &&
          (last ? event.result && event.result.ratingDelta !== null : event.version > game.version));
        const read = gameIndex === 0 ? checkLeaderboard() : null;
        const start = performance.now();
        const reply = await command(mover.socket, 'game:move', { id: game.id, version: game.version, from, to });
        latencies.push(performance.now() - start);
        assert.equal(reply.ok, true, reply.error);
        [game] = await Promise.all([state, read]);
      }
      assert.equal(game.result.reason, 'Checkmate');
      assert.equal(game.result.winner, 'b');
      if (flow === 'challenge') assert.equal(game.result.ratingDelta, 0);
      else if (round === 0) assert.equal(game.result.ratingDelta, -16);
    }));
    console.log(`Round ${round + 1}/${rounds}: ${games.size} completed ${flow} games`);
    const recovery = flow === 'challenge' ? 3000 : 1000;
    if (round + 1 < rounds && thinkTime < recovery) await delay(recovery);
  }

  const players = await checkLeaderboard();
  if (flow === 'ranked') assert.ok(players[0].wins > 0);
  const saved = await fetch(`${arena.url}/api/games`, { headers: { Cookie: clients[0].cookie } });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).games.length, Math.min(rounds, 50));
  function p95(samples) {
    samples.sort((a, b) => a - b);
    return samples[Math.ceil(samples.length * 0.95) - 1].toFixed(1);
  }
  console.log(`${connections} WebSocket clients · ${rounds * connections / 2} completed ${flow} games · ${latencies.length} accepted moves`);
  console.log(`${reconnects} successful reconnects · ${leaderboardReads} leaderboard reads during play and after completion`);
  if (flow === 'challenge') {
    console.log(`${directories} directory snapshots · p95 challenge delivery: ${p95(sendLatencies)} ms · p95 acceptance to both boards and acknowledgement: ${p95(acceptLatencies)} ms`);
  }
  console.log(`p95 move acknowledgement: ${p95(latencies)} ms · total ${Math.round(performance.now() - runningSince)} ms · target: ${target ? arena.url : 'loopback'}`);
} finally {
  await arena.close();
}
