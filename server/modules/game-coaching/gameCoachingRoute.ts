import { Chess } from 'chess.js';
import type { Express } from 'express';
import type { CoachingRequest } from '../../shared/index.ts';
import type { createGroqCoach } from './groqCoach.ts';

type Position = CoachingRequest['positions'][number];

function parseScore(score: unknown): Position['bestScore'] {
  if (score && typeof score === 'object' && 'kind' in score && 'value' in score &&
    (score.kind === 'cp' || score.kind === 'mate') && typeof score.value === 'number' &&
    Number.isInteger(score.value) && Math.abs(score.value) <= 100_000) {
    return { kind: score.kind, value: score.value };
  }
  throw new Error('Invalid score');
}

function parseLine(fen: string, line: unknown) {
  if (!Array.isArray(line) || !line.length || line.length > 3) throw new Error('Invalid line');
  const board = new Chess(fen);
  return line.map((move) => {
    if (typeof move !== 'string' || move.length > 9) throw new Error('Invalid move');
    return board.move(move, { strict: true }).san;
  });
}

function parseRequest(body: unknown): CoachingRequest {
  if (!body || typeof body !== 'object' || !('side' in body) || !('totalMoves' in body) || !('positions' in body)) {
    throw new Error('Missing analysis');
  }
  const { side, totalMoves, positions } = body;
  if ((side !== null && side !== 'w' && side !== 'b') || typeof totalMoves !== 'number' || !Number.isInteger(totalMoves) ||
    totalMoves < 1 || totalMoves > 20_000 || !Array.isArray(positions) || !positions.length || positions.length > 3) {
    throw new Error('Invalid analysis');
  }
  const plies = new Set<number>();
  return { side, totalMoves, positions: positions.map((position) => {
    const { ply, fen, grade, playedLine, bestLine, playedScore, bestScore } = position ?? {};
    // A FEN contains board data only. Reconstruct it and canonicalize both continuations before sending them upstream.
    if (!Number.isInteger(ply) || ply < 1 || ply > totalMoves || plies.has(ply) || typeof fen !== 'string' ||
      fen.length > 110 || !/^[prnbqkPRNBQK1-8/]+ [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d+ \d+$/.test(fen) ||
      !['best', 'good', 'inaccuracy', 'mistake', 'blunder'].includes(grade)) throw new Error('Invalid position');
    plies.add(ply);
    const board = new Chess(fen);
    if (side && board.turn() !== side) throw new Error('Invalid side');
    return { ply, fen: board.fen(), grade, playedLine: parseLine(fen, playedLine), bestLine: parseLine(fen, bestLine),
      playedScore: parseScore(playedScore), bestScore: parseScore(bestScore) };
  }) };
}

/** Used by the HTTP app to request coaching for a finished game's selected Stockfish positions. */
export function registerGameCoachingRoute(app: Express, coach: ReturnType<typeof createGroqCoach>) {
  app.post('/api/analysis/coach', async (request, response) => {
    let input: CoachingRequest;
    try {
      input = parseRequest(request.body);
    } catch {
      return response.status(400).json({ error: 'Provide legal chess positions and engine evaluations for coaching.' });
    }
    const controller = new AbortController();
    response.once('close', () => controller.abort());
    const result = await coach(input, request.ip ?? '', controller.signal);
    if (!response.destroyed) {
      if ('error' in result) return response.status(result.status).json({ error: result.error });
      response.json(result);
    }
  });
}
