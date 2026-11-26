import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { startTestApp } from '../../../../scripts/test-client.js';

const position = {
  ply: 1, fen: new Chess().fen(), playedLine: ['f3', 'e5'], bestLine: ['e4', 'c5'],
  playedScore: { kind: 'cp', value: -58 }, bestScore: { kind: 'cp', value: 31 }, grade: 'inaccuracy',
};
const findings = { side: 'w', totalMoves: 4, positions: [position] };

function request(url: string, body = findings, origin = url) {
  return fetch(`${url}/api/analysis/coach`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body),
  });
}

test('sends validated engine facts to Groq and returns coaching for the requested move', async (t) => {
  let upstreamCalls = 0;
  const app = await startTestApp('', { groqKey: 'test-credential', groqFetch: async (url: string, options: RequestInit) => {
    upstreamCalls++;
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-credential');
    const payload = JSON.parse(String(options.body));
    assert.equal(payload.model, 'openai/gpt-oss-20b');
    assert.deepEqual(JSON.parse(payload.messages[1].content), findings);
    return Response.json({ choices: [{ message: { content: JSON.stringify({
      summary: 'Develop toward the center.', notes: [{ ply: 1, text: 'e4 immediately contests the center.' }],
    }) } }] });
  } });
  t.after(() => app.close());

  const bad = await request(app.url, { ...findings, positions: [{ ...position, bestLine: ['Qxd8'] }] });
  assert.equal(bad.status, 400);
  const crossOrigin = await request(app.url, findings, 'https://example.com');
  assert.equal(crossOrigin.status, 403);
  const response = await request(app.url, { ...findings, positions: [{ ...position, player: 'Private player name' }] } as typeof findings);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    coaching: { summary: 'Develop toward the center.', notes: [{ ply: 1, text: 'e4 immediately contests the center.' }] },
  });
  assert.equal(upstreamCalls, 1);
});

test('keeps Stockfish review available without a Groq credential', async (t) => {
  const app = await startTestApp('', { groqKey: '', groqFetch: () => assert.fail('Groq should not be called') });
  t.after(() => app.close());
  const response = await request(app.url);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { coaching: null });
});

test('reports rejected credentials without exposing provider details and limits further requests', async (t) => {
  let upstreamCalls = 0;
  const app = await startTestApp('', { groqKey: 'test-credential', groqFetch: () => {
    upstreamCalls++;
    return Promise.resolve(new Response('Provider details', { status: 401 }));
  } });
  t.after(() => app.close());

  const rejected = await request(app.url);
  assert.equal(rejected.status, 502);
  assert.deepEqual(await rejected.json(), { error: 'Groq rejected the configured API key or model access.' });
  for (let attempt = 0; attempt < 5; attempt++) await request(app.url);
  const limited = await request(app.url);
  assert.equal(limited.status, 429);
  assert.equal(upstreamCalls, 6);
});
