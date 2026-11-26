import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { command, connectTestApp, nextGame } from '../../../../scripts/test-client.js';

async function launch(databaseUrl: string) {
  const processHandle = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: '0', HOST: '127.0.0.1', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = processHandle.stdout;
  output.setEncoding('utf8');
  const errors: string[] = [];
  processHandle.stderr.setEncoding('utf8').on('data', (text: string) => errors.push(text));
  const port = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      processHandle.kill('SIGKILL');
      reject(new Error(`Recovery server did not start. ${errors.join('')}`));
    }, 8_000);
    processHandle.once('exit', () => {
      clearTimeout(timeout);
      reject(new Error(`Recovery server stopped. ${errors.join('')}`));
    });
    output.on('data', (text: string) => {
      const match = /listening on port (\d+)/.exec(text);
      if (!match?.[1]) return;
      clearTimeout(timeout);
      resolve(match[1]);
    });
  });
  return {
    app: connectTestApp(`http://127.0.0.1:${port}`),
    async stop(signal: NodeJS.Signals) {
      if (processHandle.exitCode !== null || processHandle.signalCode !== null) return;
      const exited = once(processHandle, 'exit');
      processHandle.kill(signal);
      await exited;
    },
  };
}

test('a SIGKILL preserves both players, the applied move and the running deadline', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 20_000,
}, async (t) => {
  const databaseUrl = process.env.TEST_DATABASE_URL!;
  const original = await launch(databaseUrl);
  t.after(() => original.stop('SIGKILL'));
  const [first, second] = await Promise.all(['Recovery A', 'Recovery B'].map(original.app.player));
  const initial = nextGame(first.socket);
  await command(first.socket, 'queue:join', { timeControl: 'rapid' });
  assert.equal((await command(second.socket, 'queue:join', { timeControl: 'rapid' })).matched, true);
  const game = await initial;
  const [white, black] = game.players.w.id === first.id ? [first, second] : [second, first];
  const checkpoint = nextGame(white.socket, (state) => state.version === 1);
  assert.equal((await command(white.socket, 'game:move', { id: game.id, version: 0, from: 'e2', to: 'e4' })).ok, true);
  const saved = await checkpoint;
  await original.stop('SIGKILL');
  await original.app.close();
  await delay(300);
  const updated = await launch(databaseUrl);
  t.after(() => updated.stop('SIGTERM'));
  let whiteState, blackState;
  const [whiteSocket, blackSocket] = await Promise.all([
    updated.app.connect(white.cookie, (socket) => { whiteState = nextGame(socket); }),
    updated.app.connect(black.cookie, (socket) => { blackState = nextGame(socket); }),
  ]);
  const [resumedWhite, resumedBlack] = await Promise.all([whiteState, blackState]);
  for (const resumed of [resumedWhite, resumedBlack]) {
    assert.equal(resumed.id, saved.id);
    assert.equal(resumed.version, 1);
    assert.equal(resumed.fen, saved.fen);
    assert.deepEqual(resumed.moves.map(({ san }) => san), ['e4']);
    assert.ok(resumed.clocks.b < saved.clocks.b - 250);
    assert.equal(resumed.clocks.w, saved.clocks.w);
  }
  const next = nextGame(whiteSocket, (state) => state.version === 2);
  assert.equal((await command(blackSocket, 'game:move', { id: game.id, version: 1, from: 'e7', to: 'e5' })).ok, true);
  assert.deepEqual((await next).moves.map(({ san }) => san), ['e4', 'e5']);
  const result = nextGame(blackSocket, (state) => state.result?.ratingDelta !== null && state.result);
  await command(whiteSocket, 'game:resign', { id: game.id });
  await result;
  const stats = await (await fetch(`${updated.app.url}/api/metrics`)).text();
  assert.match(stats, /knightshift_active_connections 2/);
  assert.match(stats, /knightshift_move_seconds_count 1/);
  await updated.app.close();
});
