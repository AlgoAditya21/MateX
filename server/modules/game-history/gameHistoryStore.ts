import { Chess } from 'chess.js';
import type { Pool } from 'pg';
import { activityCutoff } from '../../shared/index.ts';
import type { ComputerGameSubmission } from '../../shared/index.ts';
import { findTimeControl } from '../time-control/index.ts';

type Player = { name: string; rating: number; wins: number; games: number };
type Match = {
  id: string;
  white: string;
  black: string;
  winner: 'w' | 'b' | null;
  reason: string;
  rated: boolean;
  pgn: string;
  timeControl?: string;
  finishedAt?: number;
};
type ComputerMatch = {
  id: string; playerId: string; winner: Match['winner']; reason: string; pgn: string; timeControl: string; playedAt: Date;
};

function buildComputerMatch(game: ComputerGameSubmission, whiteName: string): ComputerMatch | null {
  const control = findTimeControl(game.timeControl);
  if (!control || !game.moves.length) return null;
  const chess = new Chess();
  try {
    for (const move of game.moves) {
      if (chess.isGameOver()) return null;
      chess.move(move, { strict: true });
    }
  } catch {
    return null;
  }
  const mate = chess.isCheckmate();
  const draw = !mate && chess.isDraw();
  if (!mate && !draw && !game.timedOut) return null;
  const opponent = chess.turn() === 'w' ? 'b' : 'w';
  const hasMatingMaterial = chess.board().some((row) => row.some((piece) => piece?.color === opponent && piece.type !== 'k'));
  const winner = mate || (!draw && hasMatingMaterial) ? opponent : null;
  const reason = mate ? 'Checkmate' : draw ? 'Draw' : 'Time expired';
  chess.setHeader('White', whiteName);
  chess.setHeader('Black', 'Computer');
  chess.setHeader('Result', winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '1/2-1/2');
  chess.setHeader('TimeControl', `${control.initial / 1000}+0`);
  return { id: game.id, playerId: game.playerId, winner, reason, pgn: chess.pgn(), timeControl: control.id, playedAt: new Date() };
}

/** Used by the game history store and arena tests to calculate one zero-sum Elo adjustment. */
export function ratingDelta(white: number, black: number, winner: Match['winner']) {
  const expected = 1 / (1 + 10 ** ((black - white) / 400));
  const score = winner === 'w' ? 1 : winner === 'b' ? 0 : 0.5;
  const change = 32 * (score - expected);
  return Math.sign(change) * Math.round(Math.abs(change)) || 0;
}

/** Used by the main store to finalize online games, read player archives, and expire old results. */
export function createGameHistoryStore(pool: Pool | null, players: Map<string, Player>) {
  const results = new Map<string, Omit<Match, 'finishedAt'> & { timeControl: string; delta: number; playedAt: Date }>();
  const computerResults = new Map<string, ComputerMatch>();

  return {
    async expireGames(cutoff: Date, batchSize: number) {
      if (pool) {
        await pool.query(
          `WITH expired_online AS (
             SELECT id FROM match_results WHERE played_at <= $1
             ORDER BY played_at, id LIMIT $2 FOR UPDATE SKIP LOCKED
           ), expired_computer AS (
             SELECT player_id, id FROM computer_match_results WHERE played_at <= $1
             ORDER BY played_at, player_id, id LIMIT $2 FOR UPDATE SKIP LOCKED
           ), deleted_online AS (
             DELETE FROM match_results AS m USING expired_online WHERE m.id = expired_online.id
           )
           DELETE FROM computer_match_results AS m USING expired_computer AS expired
           WHERE m.player_id = expired.player_id AND m.id = expired.id`,
          [cutoff, batchSize],
        );
        return;
      }
      for (const [id, result] of results) if (result.playedAt <= cutoff) results.delete(id);
      for (const [id, result] of computerResults) if (result.playedAt <= cutoff) computerResults.delete(id);
    },

    async saveComputerGame(game: ComputerGameSubmission, playerName: string) {
      const record = buildComputerMatch(game, playerName);
      if (!record) return false;
      const { id, playerId, winner, reason, pgn, timeControl } = record;
      if (pool) {
        await pool.query(
          `INSERT INTO computer_match_results (id, player_id, winner, reason, pgn, time_control)
           VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (player_id, id) DO NOTHING`,
          [id, playerId, winner, reason, pgn, timeControl],
        );
      } else {
        const key = `${playerId}:${id}`;
        if (!computerResults.has(key)) computerResults.set(key, record);
      }
      return true;
    },

    async history(playerId: string) {
      const threshold = activityCutoff();
      if (!pool) {
        const online = [...results.values()]
          .filter((game) => game.playedAt > threshold && (game.white === playerId || game.black === playerId))
          .map(({ id, white, black, winner, reason, rated, pgn, timeControl, playedAt }) => ({
            id, white: players.get(white)!.name, black: players.get(black)!.name,
            winner, reason, rated, pgn, timeControl, playedAt, myColor: white === playerId ? 'w' : 'b', mode: 'online',
          }));
        const computer = [...computerResults.values()]
          .filter((game) => game.playedAt > threshold && game.playerId === playerId)
          .map(({ id, winner, reason, pgn, timeControl, playedAt }) => ({
            id, white: players.get(playerId)!.name, black: 'Computer', winner, reason, rated: false,
            pgn, timeControl, playedAt, myColor: 'w', mode: 'computer',
          }));
        return [...online, ...computer].sort((a, b) => Number(b.playedAt) - Number(a.playedAt) || b.id.localeCompare(a.id)).slice(0, 50);
      }
      const { rows } = await pool.query(
        `SELECT m.id, w.name AS white, b.name AS black, m.winner, m.reason, m.rated, m.pgn,
                m.time_control AS "timeControl", m.played_at AS "playedAt",
                CASE WHEN m.white_id = $1 THEN 'w' ELSE 'b' END AS "myColor", 'online' AS mode
         FROM match_results m JOIN players w ON w.id = m.white_id JOIN players b ON b.id = m.black_id
         WHERE (m.white_id = $1 OR m.black_id = $1) AND m.played_at > $2
         UNION ALL
         SELECT m.id, p.name AS white, 'Computer' AS black, m.winner, m.reason, false AS rated, m.pgn,
                m.time_control AS "timeControl", m.played_at AS "playedAt", 'w' AS "myColor", 'computer' AS mode
         FROM computer_match_results m JOIN players p ON p.id = m.player_id
         WHERE m.player_id = $1 AND m.played_at > $2
         ORDER BY "playedAt" DESC, id DESC LIMIT 50`,
        [playerId, threshold],
      );
      return rows;
    },

    async finish({ id, white, black, winner, reason, rated, pgn, timeControl = 'blitz', finishedAt = Date.now() }: Match) {
      const playedAt = new Date(finishedAt);
      if (!pool) {
        const previous = results.get(id);
        if (previous) return previous.delta;
        if (playedAt <= activityCutoff()) return 0;
        const w = players.get(white)!;
        const b = players.get(black)!;
        const delta = rated ? ratingDelta(w.rating, b.rating, winner) : 0;
        if (rated) {
          w.rating += delta;
          b.rating -= delta;
          w.games++;
          b.games++;
          if (winner === 'w') w.wins++;
          if (winner === 'b') b.wins++;
        }
        results.set(id, { id, white, black, winner, reason, rated, pgn, timeControl, delta, playedAt });
        return delta;
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // The checkpoint authorizes one finalization even after the archive row expires.
        const checkpoint = await client.query('SELECT id FROM live_games WHERE id = $1 FOR UPDATE', [id]);
        if (!checkpoint.rowCount) {
          const previous = await client.query('SELECT rating_delta FROM match_results WHERE id = $1', [id]);
          await client.query('COMMIT');
          return previous.rows[0]?.rating_delta ?? 0;
        }
        const { rows } = await client.query<{ id: string; rating: number }>(
          'SELECT id, rating FROM players WHERE id IN ($1, $2) ORDER BY id FOR UPDATE',
          [white, black],
        );
        const ratings = new Map(rows.map(({ id, rating }) => [id, rating]));
        const delta = rated ? ratingDelta(ratings.get(white)!, ratings.get(black)!, winner) : 0;
        const inserted = await client.query(
          `INSERT INTO match_results (id, white_id, black_id, winner, reason, rated, pgn, rating_delta, time_control, played_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (id) DO NOTHING`,
          [id, white, black, winner, reason, rated, pgn, delta, timeControl, playedAt],
        );
        let savedDelta = delta;
        if (!inserted.rowCount) {
          const previous = await client.query('SELECT rating_delta FROM match_results WHERE id = $1', [id]);
          savedDelta = previous.rows[0]?.rating_delta ?? 0;
        } else if (rated) {
          const winnerId = winner === 'w' ? white : winner === 'b' ? black : null;
          await client.query(
            `UPDATE players SET games = games + 1, wins = wins + CASE WHEN id = $3 THEN 1 ELSE 0 END,
             rating = rating + CASE WHEN id = $1 THEN $4::integer ELSE -($4::integer) END WHERE id IN ($1, $2)`,
            [white, black, winnerId, delta],
          );
        }
        await client.query('DELETE FROM live_games WHERE id = $1', [id]);
        await client.query('COMMIT');
        return savedDelta;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
