import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { analyzeGame } from '../utils/analyzeGame.ts';
import type { EngineScore, EngineVariation } from '@/shared/types';

function variation(move: string, kind: EngineScore['kind'], value: number, replies: string[] = []): EngineVariation {
  return { move, score: { kind, value }, line: [move, ...replies] };
}

test('compares each move with a legal recommendation from the same position', async () => {
  const start = `fen ${new Chess().fen()}`;
  const positions = [start, `${start} moves f2f3`, `${start} moves f2f3 e7e5`, `${start} moves f2f3 e7e5 g2g4`];
  const responses: EngineVariation[] = [
    variation('e2e4', 'cp', 30), variation('f2f3', 'cp', -50), variation('e7e5', 'cp', 50),
    variation('b1c3', 'cp', -50, ['g8f6']), variation('g2g4', 'mate', -1, ['d8h4']), variation('d8h4', 'mate', 1),
  ];
  const searches: Array<[string, string | undefined]> = [];
  const progress: number[] = [];
  const report = await analyzeGame('1. f3 e5 2. g4 Qh4# 0-1', async (position, onlyMove) => {
    searches.push([position, onlyMove]);
    const response = responses.shift();
    assert.ok(response);
    return response;
  }, (completed) => progress.push(completed));

  assert.deepEqual(searches, [
    [positions[0], undefined], [positions[0], 'f2f3'], [positions[1], undefined],
    [positions[2], undefined], [positions[2], 'g2g4'], [positions[3], undefined],
  ]);
  assert.deepEqual(progress, [1, 2, 3, 4]);
  assert.deepEqual(report.map(({ played, color, grade }) => [played, color, grade]), [
    ['f3', 'w', 'inaccuracy'], ['e5', 'b', 'best'], ['g4', 'w', 'blunder'], ['Qh4#', 'b', 'best'],
  ]);
  assert.deepEqual(report[2]?.bestLine, ['Nc3', 'Nf6']);
  assert.deepEqual(report[2]?.playedLine, ['g4', 'Qh4#']);
  assert.equal(new Chess(report[2]?.best.after).get('c3')?.type, 'n');
});

test('uses the PGN starting position and keeps promotion choices distinct', async () => {
  const fen = '7k/P7/8/8/8/8/8/7K w - - 0 42';
  const pgn = `[SetUp "1"]\n[FEN "${fen}"]\n\n42. a8=R+ *`;
  const [move] = await analyzeGame(pgn, async (position, onlyMove) => {
    assert.equal(position, `fen ${fen}`);
    if (onlyMove) assert.equal(onlyMove, 'a7a8r');
    return onlyMove ? variation(onlyMove, 'cp', 600) : variation('a7a8q', 'cp', 800);
  }, () => {});

  assert.equal(move?.turn, 42);
  assert.equal(move?.played, 'a8=R+');
  assert.equal(move?.best.san, 'a8=Q+');
  assert.equal(move?.best.promotion, 'q');
  assert.equal(move?.grade, 'good');
});
