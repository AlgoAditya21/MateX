/// <reference lib="webworker" />

import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { EngineRequest, MoveInput } from '@/shared/types';

const worker = self as unknown as DedicatedWorkerGlobalScope;

const values = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

function evaluate(chess: Chess) {
  let score = 0;
  for (const [rank, row] of chess.board().entries()) {
    for (const [file, piece] of row.entries()) {
      if (!piece) continue;
      const centrality = 7 - Math.abs(rank - 3.5) - Math.abs(file - 3.5);
      const advance = piece.color === 'w' ? 6 - rank : rank - 1;
      const bonus = piece.type === 'p' ? advance * 8 + centrality * 3 : piece.type === 'k' ? 0 : centrality * 6;
      score += (values[piece.type] + bonus) * (piece.color === chess.turn() ? 1 : -1);
    }
  }
  return score;
}

function orderedMoves(chess: Chess) {
  const priority = (move: Move) => (move.captured ? 10 * values[move.captured] - values[move.piece] : 0)
    + (move.promotion ? values[move.promotion] : 0);
  return chess.moves({ verbose: true }).sort((a, b) => priority(b) - priority(a));
}

worker.onmessage = ({ data: { moves, difficulty } }: MessageEvent<EngineRequest>) => {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  const legal = orderedMoves(chess);
  const depthLimit = difficulty === 'Casual' ? 1 : difficulty === 'Expert' ? 4 : 3;
  const deadline = performance.now() + (difficulty === 'Expert' ? 750 : 300);
  const timedOut = Symbol('search expired');
  let nodes = 0;

  function search(depth: number, alpha: number, beta: number, ply: number): number {
    if (++nodes % 16 === 0 && performance.now() >= deadline) throw timedOut;
    if (chess.isCheckmate()) return -100_000 + ply;
    if (chess.isDraw()) return 0;
    if (!depth) return evaluate(chess);
    for (const move of orderedMoves(chess)) {
      chess.move(move);
      const score = -search(depth - 1, -beta, -alpha, ply + 1);
      chess.undo();
      if (score >= beta) return score;
      alpha = Math.max(alpha, score);
    }
    return alpha;
  }

  let best = legal[0];
  try {
    for (let depth = 1; depth <= depthLimit; depth++) {
      let bestScore = -Infinity;
      let candidate = best;
      const ordered = [best, ...legal.filter((move) => move !== best)];
      for (const move of ordered) {
        if (!move) continue;
        chess.move(move);
        const noise = difficulty === 'Casual' ? Math.random() * 100 : 0;
        const score = -search(depth - 1, -Infinity, noise ? Infinity : -bestScore, 1) + noise;
        chess.undo();
        if (score > bestScore) {
          bestScore = score;
          candidate = move;
        }
      }
      best = candidate;
    }
  } catch (error) {
    if (error !== timedOut) throw error;
  }
  const response: MoveInput | undefined = best && { from: best.from, to: best.to, promotion: best.promotion };
  worker.postMessage(response);
};
