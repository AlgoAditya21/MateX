import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultTimeControl, findTimeControl } from '../index.ts';
import { command, nextGame, startTestApp } from '../../../../scripts/test-client.js';

test('new games default to ten minutes and all offered clocks use zero increment', () => {
  assert.equal(findTimeControl(undefined), defaultTimeControl);
  assert.equal(defaultTimeControl.id, '10min');
  for (const [id, minutes] of [['blitz', 5], ['10min', 10], ['15min', 15], ['20min', 20]] as const) {
    assert.deepEqual(findTimeControl(id), { id, initial: minutes * 60_000, increment: 0 });
  }
  assert.equal(findTimeControl('bullet')?.initial, 60_000);
  assert.equal(findTimeControl('constructor'), null);
  assert.equal(findTimeControl(null), null);
});

test('the default queue matches only other ten-minute entries', async (t) => {
  const app = await startTestApp();
  t.after(() => app.close());
  const [first, second, third] = await Promise.all(['Default', 'Fifteen', 'Ten'].map(app.player));
  assert.equal((await command(first.socket, 'queue:join')).waiting, true);
  assert.equal((await command(second.socket, 'queue:join', { timeControl: '15min' })).waiting, true);
  const matched = nextGame(first.socket);
  assert.equal((await command(third.socket, 'queue:join', { timeControl: '10min' })).matched, true);
  const game = await matched;
  assert.equal(game.timeControl, '10min');
  assert.equal(game.clocks.b, 600_000);
});

test('matchmaking pairs equal presets and adds the Rapid increment on a legal move', async (t) => {
  const app = await startTestApp();
  t.after(() => app.close());
  const [first, second, third] = await Promise.all(['First', 'Second', 'Third'].map(app.player));
  assert.equal((await command(first.socket, 'queue:join', { timeControl: 'bullet' })).waiting, true);
  assert.equal((await command(second.socket, 'queue:join', { timeControl: 'rapid' })).waiting, true);
  const matched = nextGame(second.socket);
  assert.equal((await command(third.socket, 'queue:join', { timeControl: 'rapid' })).matched, true);
  const game = await matched;
  assert.equal(game.timeControl, 'rapid');
  assert.equal(game.clocks.b, 600_000);
  const white = game.players.w.id === second.id ? second : third;
  const updated = nextGame(second.socket);
  assert.equal((await command(white.socket, 'game:move', { id: game.id, version: game.version, from: 'e2', to: 'e4' })).ok, true);
  assert.ok((await updated).clocks.w > 604_000);
});
