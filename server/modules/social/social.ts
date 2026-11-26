import { randomUUID } from 'node:crypto';
import type { Express, Request } from 'express';
import type { Pool } from 'pg';

type Policy = 'anyone' | 'friends' | 'nobody';
type Friend = { sender: string; recipient: string; accepted: boolean };
type Block = { owner: string; target: string };
type Player = { id: string; username?: string | null; name: string };
type Directory = {
  playerByUsername: (name: string) => Promise<Player | null>;
  playersByIds: (ids: string[]) => Promise<Player[]>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REPORT_REASONS = new Set(['harassment', 'spam', 'fair-play', 'other']);
const pair = (a: string, b: string) => [a, b].sort().join(':');
const blockKey = (a: string, b: string) => `${a}:${b}`;

/** Used by the arena and player routes to enforce durable friendships, blocks and challenge preferences. */
export async function createSocialStore(pool: Pool | null) {
  const friends = new Map<string, Friend>();
  const blocks = new Map<string, Block>();
  const preferences = new Map<string, Policy>();
  const reports = new Map<string, string>();
  let changed = () => {};
  let previous = Promise.resolve();
  if (pool) {
    const [friendRows, blockRows, preferenceRows] = await Promise.all([
      pool.query('SELECT pair_key, sender, recipient, accepted FROM friendships'),
      pool.query('SELECT owner, target FROM player_blocks'),
      pool.query('SELECT player_id, policy FROM challenge_preferences'),
    ]);
    for (const { pair_key, sender, recipient, accepted } of friendRows.rows) friends.set(pair_key, { sender, recipient, accepted });
    for (const { owner, target } of blockRows.rows) blocks.set(blockKey(owner, target), { owner, target });
    for (const { player_id, policy } of preferenceRows.rows) preferences.set(player_id, policy);
  }

  function serialize<T>(operation: () => Promise<T>) {
    const next = previous.then(operation);
    previous = next.then(() => {}, () => {});
    return next;
  }

  function isBlocked(a: string, b: string) {
    return blocks.has(blockKey(a, b)) || blocks.has(blockKey(b, a));
  }

  return {
    onChanged(listener: () => void) { changed = listener; },
    isBlocked,
    canChallenge(from: string, to: string) {
      if (isBlocked(from, to)) return false;
      const preference = preferences.get(to) ?? 'anyone';
      return preference === 'anyone' || (preference === 'friends' && friends.get(pair(from, to))?.accepted === true);
    },
    async view(id: string, directory: Directory) {
      const relationships = [...friends.values()].filter((friend) => friend.sender === id || friend.recipient === id);
      const blocked = [...blocks.values()].filter((entry) => entry.owner === id).map((entry) => entry.target);
      const otherIds = relationships.map((friend) => friend.sender === id ? friend.recipient : friend.sender);
      const people = new Map((await directory.playersByIds([...new Set([...blocked, ...otherIds])])).map((player) => [player.id, player]));
      const entries = relationships.flatMap((friend, index) => {
        const player = people.get(otherIds[index]!);
        if (!player) return [];
        const status = friend.accepted ? 'friend' : (friend.sender === id ? 'outgoing' : 'incoming');
        return [{ player, status }];
      });
      return { connections: entries, blocked: blocked.flatMap((id) => people.get(id) ?? []), policy: preferences.get(id) ?? 'anyone' };
    },
    friend(sender: string, target: string, action: 'request' | 'accept' | 'remove') {
      return serialize(async () => {
        if (sender === target || isBlocked(sender, target)) return 'This friend connection is unavailable.';
        const key = pair(sender, target);
        const current = friends.get(key);
        if (action === 'remove') {
          await pool?.query('DELETE FROM friendships WHERE pair_key = $1', [key]);
          friends.delete(key);
        } else if (action === 'accept') {
          if (!current || current.recipient !== sender || current.accepted) return 'This friend request is no longer available.';
          await pool?.query('UPDATE friendships SET accepted = true WHERE pair_key = $1', [key]);
          current.accepted = true;
        } else {
          if (current) return 'A friend connection already exists. Check incoming or sent requests.';
          await pool?.query('INSERT INTO friendships(pair_key, sender, recipient) VALUES ($1, $2, $3)', [key, sender, target]);
          friends.set(key, { sender, recipient: target, accepted: false });
        }
        changed();
        return null;
      });
    },
    block(owner: string, target: string, enabled: boolean) {
      return serialize(async () => {
        const key = blockKey(owner, target);
        if (!enabled) {
          await pool?.query('DELETE FROM player_blocks WHERE owner = $1 AND target = $2', [owner, target]);
          blocks.delete(key);
        } else {
          const relation = pair(owner, target);
          await pool?.query(
            `WITH saved AS (INSERT INTO player_blocks(owner, target) VALUES ($1, $2) ON CONFLICT DO NOTHING)
             DELETE FROM friendships WHERE pair_key = $3`,
            [owner, target, relation],
          );
          blocks.set(key, { owner, target });
          friends.delete(relation);
        }
        changed();
      });
    },
    policy(id: string, policy: Policy) {
      return serialize(async () => {
        await pool?.query(
          `INSERT INTO challenge_preferences(player_id, policy) VALUES ($1, $2)
           ON CONFLICT (player_id) DO UPDATE SET policy = excluded.policy`, [id, policy],
        );
        preferences.set(id, policy);
        changed();
      });
    },
    async report(reporter: string, target: string, reason: string, details: string) {
      const id = randomUUID();
      if (pool) {
        const { rows } = await pool.query(
          `INSERT INTO player_reports (id, reporter, target, reason, details) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (reporter, target, reason) DO UPDATE SET reason = excluded.reason RETURNING id`,
          [id, reporter, target, reason, details],
        );
        return rows[0].id;
      }
      const key = `${reporter}:${target}:${reason}`;
      if (!reports.has(key)) reports.set(key, id);
      return reports.get(key);
    },
  };
}

type SocialStore = Awaited<ReturnType<typeof createSocialStore>>;

/** Used by the HTTP app to expose a signed-in player's social controls and private report intake. */
export function registerSocialRoutes(app: Express, social: SocialStore, directory: Directory,
  account: (request: Request) => Promise<Player | null>) {
  app.get('/api/social', async (request, response) => {
    const player = await account(request);
    if (!player?.username) return response.status(401).json({ error: 'Sign in and choose a username to manage friends.' });
    response.json(await social.view(player.id, directory));
  });

  app.post('/api/social', async (request, response) => {
    const player = await account(request);
    if (!player?.username) return response.status(401).json({ error: 'Sign in and choose a username to manage friends.' });
    const { action, target, username, policy, reason, details } = request.body ?? {};
    if (action === 'policy' && (policy === 'anyone' || policy === 'friends' || policy === 'nobody')) {
      await social.policy(player.id, policy);
    } else if (action === 'request' && typeof username === 'string') {
      const friend = await directory.playerByUsername(username.trim().toLowerCase());
      if (!friend) return response.status(404).json({ error: 'No player has that username.' });
      const error = await social.friend(player.id, friend.id, action);
      if (error) return response.status(409).json({ error });
    } else {
      if (typeof target !== 'string' || !UUID.test(target) || target === player.id) {
        return response.status(400).json({ error: 'Choose another player.' });
      }
      const [other] = await directory.playersByIds([target]);
      if (!other) return response.status(404).json({ error: 'Player unavailable.' });
      if (action === 'accept' || action === 'remove') {
        const error = await social.friend(player.id, target, action);
        if (error) return response.status(409).json({ error });
      } else if (action === 'block' || action === 'unblock') {
        await social.block(player.id, target, action === 'block');
      } else if (action === 'report' && typeof reason === 'string' && REPORT_REASONS.has(reason) &&
        typeof details === 'string' && details.trim().length <= 300) {
        return response.json({ reportId: await social.report(player.id, target, reason, details.trim()) });
      } else {
        return response.status(400).json({ error: 'Choose a valid action and report category.' });
      }
    }
    response.json(await social.view(player.id, directory));
  });
}
