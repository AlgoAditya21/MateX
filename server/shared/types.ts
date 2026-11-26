import type { Color } from 'chess.js';

//----------------- GAME COACHING ------------

/** Chess-engine findings for up to three positions. Lines contain legal SAN from the given FEN, and scores favor the mover when positive. */
export type CoachingRequest = {
  side: Color | null;
  totalMoves: number;
  positions: Array<{
    ply: number;
    fen: string;
    playedLine: string[];
    bestLine: string[];
    playedScore: { kind: 'cp' | 'mate'; value: number };
    bestScore: { kind: 'cp' | 'mate'; value: number };
    grade: 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
  }>;
};

// ---------------------------

//----------------- GAME HISTORY ------------

/** A completed browser computer game tied to the authenticated player who started it. Moves use standard starting-position SAN. */
export type ComputerGameSubmission = { id: string; playerId: string; moves: string[]; timeControl: string; timedOut: boolean };
