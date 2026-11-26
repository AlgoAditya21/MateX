import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import { analyzePractice, matchesSolution } from '../practiceAnalysis.ts';

test('a completed game produces a practice position from the player’s own missed checkmate', () => {
  const chess = new Chess();
  for (const san of ['f3', 'e5', 'g4', 'a6', 'h3', 'Qh4#']) chess.move(san);
  assert.ok(chess.isCheckmate());
  const puzzles = analyzePractice({ pgn: chess.pgn(), color: 'b' });
  assert.equal(puzzles.length, 1);
  const [puzzle] = puzzles;
  assert.equal(puzzle?.kind, 'mate');
  assert.equal(puzzle?.played, 'a6');
  assert.equal(puzzle?.ply, 4);
  assert.equal(puzzle?.solutions[0]?.san, 'Qh4#');
  assert.equal(matchesSolution(puzzle!, { from: 'd8', to: 'h4' }), true);
  assert.equal(matchesSolution(puzzle!, { from: 'a7', to: 'a6' }), false);
  assert.deepEqual(analyzePractice({ pgn: chess.pgn(), color: 'w' }), []);
});

test('a hanging piece produces a material puzzle, but a defended capture does not', () => {
  function withMiss(fen: string) {
    const chess = new Chess(fen);
    chess.move('Kh2');
    return analyzePractice({ pgn: chess.pgn(), color: 'w' });
  }
  const [puzzle] = withMiss('6k1/8/8/3q4/8/8/8/3R3K w - - 0 1');
  assert.equal(puzzle?.kind, 'material');
  assert.equal(puzzle?.solutions[0]?.san, 'Rxd5');
  assert.deepEqual(withMiss('6k1/8/4p3/3b4/8/8/8/3R3K w - - 0 1'), []);
});
