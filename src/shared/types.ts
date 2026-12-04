import type { Color, PieceSymbol, Square } from 'chess.js';
import type { Socket } from 'socket.io-client';

//----------------- HOME NAVIGATION ------------

/** A landing-page section and its matching destination in the MateX navbar. */
export type LandingSection = 'play' | 'training' | 'review' | 'leaderboard';

// ---------------------------

//----------------- BOARD AND COMPUTER ENGINE ------------

/** A legal move in coordinate notation, shared by the board, worker, and online arena. */
export type MoveInput = { from: Square; to: Square; promotion?: PieceSymbol };

/** An applied move with server- or engine-generated algebraic notation for the history. */
export type GameMove = MoveInput & { san: string };

/** Supported difficulty levels for the practice controls and computer engine. */
export type Difficulty = 'Casual' | 'Club' | 'Expert';

/** A position history sent to the computer worker so it can reconstruct the board. */
export type EngineRequest = { moves: MoveInput[]; difficulty: Difficulty };

/** A finished game and the side to inspect for missed tactics. */
export type PracticeSource = { pgn: string; color: Color };

/** Opens a finished match in Review and records whether to start Stockfish on entry. */
export type ReviewSource = PracticeSource & { analyze: boolean };

/** A missed forcing tactic from a game, with all accepted first moves at that position. */
export type PersonalPuzzle = {
  fen: string;
  ply: number;
  played: string;
  kind: 'mate' | 'material';
  solutions: GameMove[];
};

// ---------------------------

//----------------- GAME ANALYSIS ------------

/** A Stockfish score from the perspective of the player making the move. */
export type EngineScore = { kind: 'cp' | 'mate'; value: number };

/** The engine's best root move, exact score, and principal variation in UCI notation. */
export type EngineVariation = { move: string; score: EngineScore; line: string[] };

/** Compares the played move with the engine's highest-rated continuation at the same position. */
export type MoveAnalysis = {
  ply: number;
  turn: number;
  color: Color;
  before: string;
  played: string;
  playedScore: EngineScore;
  playedLine: string[];
  best: GameMove & { after: string };
  bestScore: EngineScore;
  bestLine: string[];
  grade: 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
};

/** Progress and results for a single game review in the browser. */
export type GameAnalysisState =
  | { status: 'idle' }
  | { status: 'running'; completed: number }
  | { status: 'complete'; moves: MoveAnalysis[] }
  | { status: 'error'; message: string };

/** Selected engine findings sent to the server for plain-language coaching. */
export type CoachingRequest = {
  side: Color | null;
  totalMoves: number;
  positions: Array<Pick<MoveAnalysis, 'ply' | 'grade' | 'playedScore' | 'bestScore' | 'playedLine' | 'bestLine'> & { fen: string }>;
};

/** Groq's summary and notes referring to specific plies in the match. */
export type CoachingReport = { summary: string; notes: Array<{ ply: number; text: string }> };

// ---------------------------

//----------------- ONLINE ARENA ------------

/** Public player data returned by the session API, leaderboard, and match snapshots. */
export type Player = { id: string; name: string; rating: number; wins: number; games: number; username?: string | null };

/** Identifies the clock preset used for matchmaking, invites, and saved games. */
export type TimeControl = 'bullet' | 'blitz' | 'rapid' | '10min' | '15min' | '20min';

/** Server-authoritative game state, including clocks at the time of the snapshot. */
export type GameSnapshot = {
  id: string;
  fen: string;
  version: number;
  rated: boolean;
  timeControl: TimeControl;
  players: Record<Color, Player>;
  clocks: Record<Color, number>;
  moves: GameMove[];
  result: { winner: Color | null; reason: string; ratingDelta: number | null } | null;
};

/** A completed online match, including notation for the replay board. */
export type ArchivedGame = {
  id: string;
  white: string;
  black: string;
  winner: Color | null;
  reason: string;
  rated: boolean;
  pgn: string;
  timeControl: TimeControl;
  playedAt: string;
  myColor: Color;
  mode: 'online' | 'computer';
};

/** Supplies one completed computer game for the authenticated player's private archive. */
export type ComputerGameSubmission = { id: string; playerId: string; moves: string[]; timeControl: TimeControl; timedOut: boolean };

/** Controls which accounts can send a player a direct challenge. */
export type ChallengePolicy = 'anyone' | 'friends' | 'nobody';

/** Identifies a player when managing a friendship, block, or report. */
export type SocialPlayer = Pick<Player, 'id' | 'name' | 'username'>;

/** A player's private friendships, requests, blocks, and incoming challenge policy. */
export type SocialState = {
  connections: { player: SocialPlayer; status: 'friend' | 'incoming' | 'outgoing' }[];
  blocked: SocialPlayer[];
  policy: ChallengePolicy;
};

/** Allowed categories for a private player report. */
export type ReportReason = 'harassment' | 'spam' | 'fair-play' | 'other';

/** A request to update the signed-in player's friends or challenge controls. */
export type SocialAction =
  | { action: 'policy'; policy: ChallengePolicy }
  | { action: 'request'; username: string }
  | { action: 'accept' | 'remove' | 'block' | 'unblock'; target: string };

/** A connected guest and whether they already have an online game. */
export type OnlinePlayer = Pick<Player, 'id' | 'name' | 'username'> & { playing: boolean };

/** Changes sent to directory viewers after the initial online-player list. */
export type PresenceChange = { upsert: OnlinePlayer[]; removed: string[] };

/** A pending casual challenge, visible only to its sender and recipient. */
export type Challenge = {
  id: string;
  from: Pick<Player, 'id' | 'name'>;
  to: Pick<Player, 'id' | 'name'>;
  timeControl: TimeControl;
};

/** The private challenge list for a player, optionally containing the latest status message. */
export type ChallengeInbox = { incoming: Challenge[]; outgoing: Challenge | null; notice?: string };

/** Recipient actions are accept and decline. Only the sender can cancel. */
export type ChallengeResponse = 'accept' | 'decline' | 'cancel';

/** Arena acknowledgement carrying the command result or a message for the user. */
export type ArenaReply<T extends object = { ok: true }> = T | { error: string };

type Ack<T extends object = { ok: true }> = (reply: ArenaReply<T>) => void;
type EmptyPayload = Record<string, never>;

/** Socket.IO contract shared by the chess arena and the challenges interface. */
export type ArenaSocket = Socket<{
  game: (game: GameSnapshot) => void;
  'presence:online': (players: OnlinePlayer[]) => void;
  'presence:change': (delta: PresenceChange) => void;
  'challenge:inbox': (inbox: ChallengeInbox) => void;
}, {
  'queue:join': (payload: { timeControl: TimeControl }, ack: Ack<{ waiting: true } | { matched: true }>) => void;
  'invite:create': (payload: { timeControl: TimeControl }, ack: Ack<{ code: string }>) => void;
  'invite:join': (payload: { code: string }, ack: Ack) => void;
  'lobby:leave': (payload: EmptyPayload, ack: Ack) => void;
  'game:move': (payload: MoveInput & { id: string; version: number }, ack: Ack) => void;
  'game:resign': (payload: { id: string }, ack: Ack) => void;
  'presence:watch': (payload: EmptyPayload, ack: Ack) => void;
  'presence:unwatch': () => void;
  'challenge:sync': (payload: EmptyPayload, ack: Ack) => void;
  'challenge:send': (payload: { targetId: string; timeControl: TimeControl }, ack: Ack<{ id: string }>) => void;
  'challenge:respond': (payload: { id: string; response: ChallengeResponse }, ack: Ack) => void;
}>;

/** Executes a socket command and converts failed acknowledgements into errors. */
export type ArenaCommand = <T extends object>(send: (client: ArenaSocket) => Promise<ArenaReply<T>>) => Promise<T>;
