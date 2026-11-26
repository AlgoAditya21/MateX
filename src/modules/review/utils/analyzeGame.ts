import { Chess } from 'chess.js';
import type { EngineVariation, EngineScore, MoveAnalysis } from '@/shared/types';

type SearchPosition = (position: string, onlyMove?: string) => Promise<EngineVariation>;

function describeLine(fen: string, variation: EngineVariation) {
  const board = new Chess(fen);
  const first = board.move(variation.move);
  const moves = [first.san];
  for (const reply of variation.line.slice(1, 5)) moves.push(board.move(reply).san);
  return { first, moves };
}

function gradeMove(best: EngineScore, played: EngineScore, isBest: boolean): MoveAnalysis['grade'] {
  if (isBest) return 'best';
  if (best.kind === 'mate' && best.value > 0) {
    if (played.kind === 'mate' && played.value > 0) return 'good';
    return played.kind === 'cp' && played.value >= 300 ? 'mistake' : 'blunder';
  }
  if (played.kind === 'mate' && played.value < 0) return best.kind === 'mate' || best.value <= -600 ? 'good' : 'blunder';
  if (best.kind === 'mate' || played.kind === 'mate') return 'good';

  // Cap large advantages so an already decisive position is graded on the outcome it preserves.
  const cap = (value: number) => Math.max(-600, Math.min(600, value));
  const loss = cap(best.value) - cap(played.value);
  if (loss >= 200) return 'blunder';
  if (loss >= 100) return 'mistake';
  return loss >= 50 ? 'inaccuracy' : 'good';
}

/** Analyzes every half-move in the PGN, preserving the position history for repetition. */
export async function analyzeGame(pgn: string, search: SearchPosition, onProgress: (completed: number) => void) {
  const game = new Chess();
  game.loadPgn(pgn);
  const moves = game.history({ verbose: true });
  const initialFen = moves[0]?.before ?? game.fen();
  const moveHistory: string[] = [];
  const report: MoveAnalysis[] = [];

  for (const [index, played] of moves.entries()) {
    const position = `fen ${initialFen}${moveHistory.length ? ` moves ${moveHistory.join(' ')}` : ''}`;
    const best = await search(position);
    const isBest = best.move === played.lan;
    // Search from the same root to compare scores with the same side to move and depth limit.
    const actual = isBest ? best : await search(position, played.lan);

    const { first: alternative, moves: bestLine } = describeLine(played.before, best);
    const playedLine = isBest ? bestLine : describeLine(played.before, actual).moves;

    report.push({
      ply: index + 1,
      turn: Number(played.before.split(' ')[5]),
      color: played.color,
      before: played.before,
      played: played.san,
      playedScore: actual.score,
      playedLine,
      best: { from: alternative.from, to: alternative.to, promotion: alternative.promotion, san: alternative.san, after: alternative.after },
      bestScore: best.score,
      bestLine,
      grade: gradeMove(best.score, actual.score, isBest),
    });
    moveHistory.push(played.lan);
    onProgress(index + 1);
  }

  return report;
}
