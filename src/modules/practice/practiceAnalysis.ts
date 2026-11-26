import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { MoveInput, PersonalPuzzle, PracticeSource } from '@/shared/types';

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100_000;
const THRESHOLD = 200;
const MAX_PUZZLES = 8;

function gain(move: Move) {
  return (move.captured ? VALUES[move.captured] : 0) + (move.promotion ? VALUES[move.promotion] - VALUES.p : 0);
}

function forcedGain(move: Move) {
  if (move.san.endsWith('#')) return MATE;
  const board = new Chess(move.after);
  if (board.isDraw()) return 0;
  // Score the immediate exchange against the opponent's strongest legal reply.
  const reply = Math.max(0, ...board.moves({ verbose: true }).map((response) => response.san.endsWith('#') ? MATE : gain(response)));
  return gain(move) - reply;
}

/** Builds a small set of missed mate-in-one or material-winning tactics for the player who owned the moves. */
export function analyzePractice({ pgn, color }: PracticeSource): PersonalPuzzle[] {
  const game = new Chess();
  game.loadPgn(pgn);
  const puzzles: PersonalPuzzle[] = [];
  const seen = new Set<string>();
  for (const [index, played] of game.history({ verbose: true }).entries()) {
    if (played.color !== color || played.san.endsWith('#')) continue;
    // Ignore clocks when deduplicating equivalent positions in repeated moves.
    const positionKey = played.before.split(' ').slice(0, 4).join(' ');
    if (seen.has(positionKey)) continue;
    const legal = new Chess(played.before).moves({ verbose: true });
    let best = legal.filter((move) => move.san.endsWith('#'));
    let kind: PersonalPuzzle['kind'] = 'mate';
    if (!best.length) {
      kind = 'material';
      const captures = legal.filter((move) => gain(move) >= THRESHOLD);
      if (!captures.length) continue;
      let bestScore = Math.max(THRESHOLD - 1, forcedGain(played) + THRESHOLD - 1);
      for (const move of captures) {
        const score = forcedGain(move);
        if (score < bestScore || (score === bestScore && !best.length)) continue;
        if (score > bestScore) {
          bestScore = score;
          best = [move];
        } else best.push(move);
      }
    }
    if (!best.length) continue;
    seen.add(positionKey);
    puzzles.push({
      fen: played.before, ply: index + 1, played: played.san, kind,
      solutions: best.map(({ from, to, promotion, san }) => ({ from, to, promotion, san })),
    });
    if (puzzles.length >= MAX_PUZZLES) break;
  }
  return puzzles;
}

/** Matches a board move to the accepted puzzle solution, including the correct promotion. */
export function matchesSolution(puzzle: PersonalPuzzle, move: MoveInput) {
  return puzzle.solutions.some(({ from, to, promotion }) => (move.from === from && move.to === to && move.promotion === promotion));
}
