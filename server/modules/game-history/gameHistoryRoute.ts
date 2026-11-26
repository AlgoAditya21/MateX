import express from 'express';
import type { Express, Request } from 'express';
import type { createGameHistoryStore } from './gameHistoryStore.ts';

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
type GameHistoryStore = Pick<ReturnType<typeof createGameHistoryStore>, 'history' | 'saveComputerGame'>;

/** Used by the HTTP app to read a player's archive and accept completed browser computer games. */
export function registerGameHistoryRoutes(
  app: Express,
  store: GameHistoryStore,
  authenticate: (request: Request) => Promise<{ id: string; name: string } | null>,
) {
  app.get('/api/games', async (request, response) => {
    const player = await authenticate(request);
    if (!player) return response.status(401).json({ error: 'Start a player session to see your match archive.' });
    response.json({ games: await store.history(player.id) });
  });

  app.post('/api/games/computer', express.json({ limit: '100kb' }), async (request, response) => {
    const player = await authenticate(request);
    if (!player) return response.status(401).json({ error: 'Start a player session to save computer games.' });
    const { id, playerId, moves, timeControl, timedOut } = request.body ?? {};
    if (playerId !== player.id) return response.status(403).json({ error: 'This game belongs to another player session.' });
    if (typeof id !== 'string' || !UUID.test(id) || typeof timeControl !== 'string' || typeof timedOut !== 'boolean' ||
      !Array.isArray(moves) || !moves.length || moves.length > 20_000 ||
      moves.some((move) => typeof move !== 'string' || !move.length || move.length > 9)) {
      return response.status(400).json({ error: 'Provide the moves and clock for a completed computer game.' });
    }
    const saved = await store.saveComputerGame({ id, playerId, moves, timeControl, timedOut }, player.name);
    if (!saved) return response.status(400).json({ error: 'Provide a legal, completed computer game.' });
    response.json({ id });
  });
}
