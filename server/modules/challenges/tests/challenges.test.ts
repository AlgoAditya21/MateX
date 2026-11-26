import assert from 'node:assert/strict';
import test from 'node:test';
import { command, nextEvent, nextGame, startTestApp } from '../../../../scripts/test-client.js';
import { createChallengeLobby } from '../index.ts';

test('presence lists one entry per player and removes them only after the last tab disconnects', async (t) => {
  const app = await startTestApp();
  t.after(() => app.close());
  const [alice, bob] = await Promise.all(['Alice', 'Bob'].map(app.player));
  const anotherTab = await app.connect(bob.cookie);
  const initial = nextEvent(alice.socket, 'presence:online');
  assert.equal((await command(alice.socket, 'presence:watch')).ok, true);
  assert.deepEqual((await initial).map(({ id }) => id).sort(), [alice.id, bob.id].sort());
  bob.socket.disconnect();
  const refreshed = nextEvent(alice.socket, 'presence:online');
  assert.equal((await command(alice.socket, 'presence:watch')).ok, true);
  assert.equal((await refreshed).filter(({ id }) => id === bob.id).length, 1);
  const left = nextEvent(alice.socket, 'presence:change', ({ removed }) => removed.includes(bob.id));
  anotherTab.disconnect();
  await left;
});

test('only the recipient can accept, and competing accepts create one casual match', async (t) => {
  const app = await startTestApp();
  t.after(() => app.close());
  const [alice, bob, cara] = await Promise.all(['Alice', 'Bob', 'Cara'].map(app.player));
  const request = async (sender) => {
    const delivery = nextEvent(bob.socket, 'challenge:inbox', (inbox) => inbox.incoming.some((item) => item.from.id === sender.id));
    const reply = await command(sender.socket, 'challenge:send', { targetId: bob.id, timeControl: 'rapid' });
    assert.ok(reply.id);
    assert.ok((await delivery).incoming.some(({ id }) => id === reply.id));
    return reply.id;
  };
  const first = await request(alice);
  const second = await request(cara);
  assert.match((await command(alice.socket, 'challenge:respond', { id: first, response: 'accept' })).error, /cannot respond/i);
  assert.match((await command(alice.socket, 'challenge:respond', { id: second, response: 'decline' })).error, /cannot respond/i);
  const view = nextEvent(cara.socket, 'presence:online');
  await command(cara.socket, 'presence:watch');
  await view;
  const busy = nextEvent(cara.socket, 'presence:change', ({ upsert }) =>
    upsert.some((player) => player.id === bob.id && player.playing));
  const aliceGame = nextGame(alice.socket);
  const bobGame = nextGame(bob.socket);
  const closed = nextEvent(cara.socket, 'challenge:inbox', ({ outgoing }) => !outgoing);
  const responses = await Promise.all([first, second].map((id) => command(bob.socket, 'challenge:respond', { id, response: 'accept' })));
  assert.equal(responses[0].ok, true);
  assert.match(responses[1].error, /no longer available/i);
  const [game, copy] = await Promise.all([aliceGame, bobGame, closed, busy]);
  assert.equal(copy.id, game.id);
  assert.equal(game.rated, false);
  assert.equal(game.timeControl, 'rapid');
  assert.deepEqual(Object.values(game.players).map(({ id }) => id).sort(), [alice.id, bob.id].sort());
  const saved = nextGame(alice.socket, (event) => event.result?.ratingDelta === 0);
  const free = nextEvent(cara.socket, 'presence:change', ({ upsert }) =>
    upsert.some((player) => player.id === bob.id && !player.playing));
  await command(alice.socket, 'game:resign', { id: game.id });
  await Promise.all([saved, free]);
});

test('decline, cancel, and a last-tab disconnect clear each affected inbox', async (t) => {
  const app = await startTestApp();
  t.after(() => app.close());
  const [alice, bob, cara, dan] = await Promise.all(['Alice', 'Bob', 'Cara', 'Dan'].map(app.player));
  const challenge = async (from, to) =>
    (await command(from.socket, 'challenge:send', { targetId: to.id, timeControl: 'blitz' })).id;
  const declinedId = await challenge(alice, bob);
  assert.ok(declinedId);
  const declined = nextEvent(alice.socket, 'challenge:inbox', ({ notice }) => notice === 'Challenge declined.');
  assert.equal((await command(bob.socket, 'challenge:respond', { id: declinedId, response: 'decline' })).ok, true);
  assert.equal((await declined).outgoing, null);
  const cancelledId = await challenge(bob, alice);
  assert.ok(cancelledId);
  const cancelled = nextEvent(alice.socket, 'challenge:inbox', ({ notice }) => notice === 'Challenge cancelled.');
  assert.equal((await command(bob.socket, 'challenge:respond', { id: cancelledId, response: 'cancel' })).ok, true);
  assert.deepEqual((await cancelled).incoming, []);
  const disconnectedId = await challenge(cara, dan);
  assert.ok(disconnectedId);
  const disconnected = nextEvent(cara.socket, 'challenge:inbox', ({ notice }) => notice?.includes('disconnected'));
  dan.socket.disconnect();
  assert.equal((await disconnected).outgoing, null);
  assert.match((await command(alice.socket, 'challenge:send', { targetId: dan.id })).error, /no longer available/i);
});

test('expired requests cannot start a game, and a fresh request can be sent after expiry', () => {
  const inboxes = new Map();
  const games: unknown[] = [];
  const lobby = createChallengeLobby({
    sendInbox: (id, state) => inboxes.set(id, state),
    sendPresence: () => {},
    startGame: (...args) => games.push(args),
  });
  const connect = (id: string) => lobby.connect({ id, name: id, rating: 1200, wins: 0, games: 0 }, false);
  connect('sender');
  connect('recipient');
  assert.match(lobby.send('sender', 'sender', 'blitz', 1).error!, /another online player/);
  assert.match(lobby.send('sender', 'recipient', 'invalid', 1).error!, /supported time control/);
  const first = lobby.send('sender', 'recipient', 'rapid', 1);
  assert.ok(first.id);
  assert.match(lobby.respond('recipient', first.id, 'accept', 90_001)?.error!, /expired/);
  assert.deepEqual(games, []);
  assert.equal(inboxes.get('sender').outgoing, null);
  const second = lobby.send('sender', 'recipient', 'rapid', 90_002);
  assert.ok(second.id);
  lobby.sweep(180_002);
  assert.equal(inboxes.get('sender').notice, 'Challenge expired.');
  assert.deepEqual(inboxes.get('recipient').incoming, []);
});
