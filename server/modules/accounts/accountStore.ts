import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

type Player = { id: string; name: string; rating: number; wins: number; games: number; username?: string | null };
type Credentials = { email: string; passwordHash: string } | { googleSubject: string };
const COLUMNS = 'id, name, rating, wins, games, username';
const PLAYER_COLUMNS = COLUMNS.split(', ').map((column) => `p.${column}`).join(', ');

/** Used by the main store for account credentials, guest upgrades, and revocable sessions. */
export function createAccountStore(pool: Pool | null, players: Map<string, Player>, guests: Map<string, string>) {
  const passwords = new Map<string, { id: string; hash: string }>();
  const google = new Map<string, string>();
  const sessions = new Map<string, { playerId: string; expiry: number }>();

  return {
    async expireSignInActivity(cutoff: Date, batchSize: number) {
      if (!pool) return;
      await pool.query(
        `WITH expired_events AS (
           SELECT id FROM account_sign_ins WHERE signed_in_at <= $1
           ORDER BY signed_in_at, id LIMIT $2 FOR UPDATE SKIP LOCKED
         ), expired_timestamps AS (
           SELECT player_id FROM account_credentials WHERE last_signed_in_at <= $1
           ORDER BY last_signed_in_at, player_id LIMIT $2 FOR UPDATE SKIP LOCKED
         ), expired_sessions AS (
           SELECT id FROM account_sessions WHERE expires_at <= now()
           ORDER BY expires_at, id LIMIT $2 FOR UPDATE SKIP LOCKED
         ), deleted_events AS (
           DELETE FROM account_sign_ins AS event USING expired_events WHERE event.id = expired_events.id
         ), deleted_sessions AS (
           DELETE FROM account_sessions AS session USING expired_sessions WHERE session.id = expired_sessions.id
         )
         UPDATE account_credentials AS account SET last_signed_in_at = NULL
         FROM expired_timestamps WHERE account.player_id = expired_timestamps.player_id`,
        [cutoff, batchSize],
      );
    },
    async credentialsForEmail(email: string) {
      if (!pool) return passwords.get(email) ?? null;
      const { rows } = await pool.query('SELECT player_id AS id, password_hash AS hash FROM account_credentials WHERE email = $1', [email]);
      return rows[0] ?? null;
    },
    async playerByGoogle(subject: string) {
      if (!pool) return google.get(subject);
      const { rows } = await pool.query('SELECT player_id FROM account_credentials WHERE google_subject = $1', [subject]);
      return rows[0]?.player_id;
    },
    async playerByUsername(username: string) {
      if (!pool) return [...players.values()].find((player) => player.username === username) ?? null;
      return (await pool.query(`SELECT ${COLUMNS} FROM players WHERE username = $1`, [username])).rows[0] ?? null;
    },
    async playersByIds(ids: string[]) {
      if (!ids.length) return [];
      if (pool) return (await pool.query(`SELECT ${COLUMNS} FROM players WHERE id = ANY($1::uuid[])`, [ids])).rows;
      return ids.flatMap((id) => players.get(id) ?? []);
    },
    async createAccount(username: string, credentials: Credentials, guestHash?: string) {
      if (!pool) {
        const taken = 'email' in credentials ? passwords.has(credentials.email) : google.has(credentials.googleSubject);
        if (taken || [...players.values()].some((player) => player.username === username)) return null;
        const guestId = guestHash ? guests.get(guestHash) : undefined;
        const guest = guestId ? players.get(guestId) : undefined;
        const player = guest && !guest.username ? guest : {
          id: randomUUID(), name: username, rating: 1200, wins: 0, games: 0,
        };
        player.username = username;
        if ('email' in credentials) passwords.set(credentials.email, { id: player.id, hash: credentials.passwordHash });
        else google.set(credentials.googleSubject, player.id);
        if (guestHash && player === guest) guests.delete(guestHash);
        players.set(player.id, player);
        return player;
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let player;
        if (guestHash) {
          player = (await client.query(
            `UPDATE players SET username = $1 WHERE token_hash = $2 AND username IS NULL RETURNING ${COLUMNS}`,
            [username, guestHash],
          )).rows[0];
        }
        if (!player) {
          player = (await client.query(
            `INSERT INTO players (id, token_hash, name, username) VALUES ($1, $2, $3, $3) RETURNING ${COLUMNS}`,
            [randomUUID(), randomBytes(32).toString('hex'), username],
          )).rows[0];
        }
        const values = 'email' in credentials ? [credentials.email, credentials.passwordHash, null] : [null, null, credentials.googleSubject];
        await client.query(
          'INSERT INTO account_credentials (player_id, email, password_hash, google_subject) VALUES ($1, $2, $3, $4)',
          [player.id, ...values],
        );
        await client.query('COMMIT');
        return player;
      } catch (error) {
        await client.query('ROLLBACK');
        if (error && typeof error === 'object' && 'code' in error && error.code === '23505') return null;
        throw error;
      } finally {
        client.release();
      }
    },
    async createAccountSession(id: string, playerId: string, expiry: number) {
      if (pool) {
        await pool.query(
          `WITH session AS (
             INSERT INTO account_sessions (id, player_id, expires_at) VALUES ($1, $2, $3) RETURNING player_id
           ), sign_in AS (
             INSERT INTO account_sign_ins (player_id) SELECT player_id FROM session RETURNING player_id, signed_in_at
           )
           UPDATE account_credentials AS account
           SET last_signed_in_at = GREATEST(account.last_signed_in_at, sign_in.signed_in_at)
           FROM sign_in WHERE account.player_id = sign_in.player_id`,
          [id, playerId, new Date(expiry)],
        );
        return;
      }
      const now = Date.now();
      for (const [key, value] of sessions) {
        if (value.expiry <= now) sessions.delete(key);
      }
      sessions.set(id, { playerId, expiry });
    },
    async accountSession(id: string, playerId: string) {
      if (pool) {
        const { rows } = await pool.query(
          `SELECT ${PLAYER_COLUMNS} FROM account_sessions s JOIN players p ON p.id = s.player_id
           WHERE s.id = $1 AND p.id = $2 AND s.expires_at > now()`, [id, playerId],
        );
        return rows[0] ?? null;
      }
      const session = sessions.get(id);
      return session?.playerId === playerId && session.expiry > Date.now() ? players.get(playerId) ?? null : null;
    },
    async revokeAccountSession(id: string) {
      if (pool) await pool.query('DELETE FROM account_sessions WHERE id = $1', [id]);
      else sessions.delete(id);
    },
  };
}
