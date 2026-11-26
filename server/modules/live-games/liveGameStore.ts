import type { Pool } from 'pg';

type Game = { id: string; players: { w: { id: string }; b: { id: string } }; state: { version: number } };

/** Used by the main store to checkpoint active games and reserve their participants transactionally. */
export function createLiveGameStore(pool: Pool | null) {
  return {
    async loadLiveGames() {
      if (!pool) return [];
      const { rows } = await pool.query('SELECT id, state FROM live_games');
      return rows;
    },

    async createLiveGame(game: Game) {
      if (!pool) return;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('INSERT INTO live_games (id, state) VALUES ($1, $2)', [game.id, game.state]);
        const ids = [game.players.w.id, game.players.b.id].sort();
        await client.query('INSERT INTO live_game_players (game_id, player_id) VALUES ($1, $2), ($1, $3)', [game.id, ...ids]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },

    async saveLiveGame(id: string, expectedVersion: number, state: Game['state']) {
      if (!pool) return;
      const { rowCount } = await pool.query(
        `UPDATE live_games SET state = $3 WHERE id = $1 AND (state->>'version')::integer = $2`,
        [id, expectedVersion, state],
      );
      if (!rowCount) throw new Error('Live game changed in storage.');
    },
  };
}
