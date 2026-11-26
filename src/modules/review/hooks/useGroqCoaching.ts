import { useEffect, useState } from 'react';
import type { Color } from 'chess.js';
import { arenaApi } from '@/shared/api';
import type { CoachingReport, MoveAnalysis } from '@/shared/types';
import { errorMessage } from '@/shared/utils';

const GRADE_PRIORITY = { blunder: 3, mistake: 2, inaccuracy: 1, good: 0, best: 0 };

type CoachingState = { status: 'idle' | 'loading' } | { status: 'ready'; report: CoachingReport } | { status: 'error'; message: string };

/** Requests advice for a few key positions once Stockfish has finished the complete report. */
export function useGroqCoaching(moves: MoveAnalysis[] | undefined, color?: Color) {
  // Keep Groq availability independent of the finished Stockfish report.
  const [coaching, setCoaching] = useState<CoachingState>({ status: 'idle' });
  // A retry starts a fresh request for the same completed analysis.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!moves?.length) return;
    const scoped = moves.filter((move) => !color || move.color === color);
    const flagged = scoped.filter(({ grade }) => GRADE_PRIORITY[grade] > 0);
    const positions = (flagged.length ? flagged : scoped)
      .sort((a, b) => GRADE_PRIORITY[b.grade] - GRADE_PRIORITY[a.grade])
      .slice(0, 3)
      .sort((a, b) => a.ply - b.ply)
      .map(({ ply, before, playedLine, bestLine, playedScore, bestScore, grade }) => ({
        ply, fen: before, playedLine: playedLine.slice(0, 3), bestLine: bestLine.slice(0, 3), playedScore, bestScore, grade,
      }));
    if (!positions.length) return;
    const controller = new AbortController();
    setCoaching({ status: 'loading' });
    arenaApi.coachGame({ side: color ?? null, totalMoves: moves.length, positions }, controller.signal).then(({ coaching }) => {
      if (!controller.signal.aborted) setCoaching(coaching ? { status: 'ready', report: coaching } : { status: 'idle' });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setCoaching({ status: 'error', message: errorMessage(error) });
    });
    return () => controller.abort();
  }, [moves, color, attempt]);

  return { coaching, retry: () => setAttempt((previous) => previous + 1) };
}
