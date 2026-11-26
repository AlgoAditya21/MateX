import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { startActivityCleanup } from './modules/activity-retention/index.ts';
import { createLiveGameStore } from './modules/live-games/index.ts';
import { createAccountStore } from './modules/accounts/index.ts';
import { createSocialStore } from './modules/social/index.ts';
import { createGameHistoryStore } from './modules/game-history/index.ts';

export function publicPlayer({ id, name, rating, wins, games }) {
  return { id, name, rating, wins, games };
}

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function createStore(databaseUrl) {
  const settings = databaseUrl
    ? { connectionString: databaseUrl }
    : databaseUrl === undefined && process.env.PGHOST ? {
      host: process.env.PGHOST,
      port: Number(process.env.PGPORT || '5432'),
      database: process.env.PGDATABASE,
      user: process.env.PGUSER,
      password: process.env.PGPASSWORD,
      ssl: process.env.PGSSLROOTCERT ? {
        ca: await readFile(process.env.PGSSLROOTCERT, 'utf8'),
        rejectUnauthorized: true,
      } : undefined,
    } : null;
  const pool = settings ? new pg.Pool({ ...settings, max: 10, connectionTimeoutMillis: 5000 }) : null;

  if (pool) {
    pool.on('error', (error) => console.error('Idle database connection failed', error));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [714_588_022]);
      await client.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const players = new Map();
  const sessions = new Map();
  const social = await createSocialStore(pool);
  const { expireGames, ...gameHistory } = createGameHistoryStore(pool, players);
  const { expireSignInActivity, ...accounts } = createAccountStore(pool, players, sessions);
  const stopActivityCleanup = startActivityCleanup(expireGames, expireSignInActivity);

  return {
    social,
    ...gameHistory,
    ...createLiveGameStore(pool),
    ...accounts,
    async ready() { await pool?.query('SELECT 1'); },
    async create(name) {
      const id = randomUUID();
      const token = randomBytes(32).toString('hex');
      const tokenHash = hashToken(token);
      const player = { id, name: name || `Guest ${id.slice(0, 6).toUpperCase()}`, rating: 1200, wins: 0, games: 0 };
      if (pool) {
        await pool.query('INSERT INTO players (id, token_hash, name) VALUES ($1, $2, $3)', [id, tokenHash, player.name]);
      } else {
        players.set(id, player);
        sessions.set(tokenHash, id);
      }
      return { player: publicPlayer(player), token };
    },

    async authenticate(token) {
      if (!/^[0-9a-f]{64}$/.test(token || '')) return null;
      const tokenHash = hashToken(token);
      if (!pool) {
        const player = players.get(sessions.get(tokenHash));
        return player && !player.username ? publicPlayer(player) : null;
      }
      const { rows } = await pool.query('SELECT id, name, rating, wins, games FROM players WHERE token_hash = $1 AND username IS NULL', [tokenHash]);
      return rows[0] || null;
    },

    async leaderboard(byWins) {
      if (!pool) {
        return [...players.values()]
          .filter((player) => player.games)
          .sort((a, b) => (byWins ? b.wins - a.wins || b.rating - a.rating : b.rating - a.rating || b.wins - a.wins) || a.id.localeCompare(b.id))
          .slice(0, 50).map(publicPlayer);
      }
      const order = byWins ? 'wins DESC, rating DESC' : 'rating DESC, wins DESC';
      const { rows } = await pool.query(`SELECT id, name, rating, wins, games FROM players WHERE games > 0 ORDER BY ${order}, id LIMIT 50`);
      return rows;
    },

    async close() {
      await stopActivityCleanup();
      await pool?.end();
    },
  };
}
