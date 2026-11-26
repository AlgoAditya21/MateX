import { randomInt, randomUUID } from 'node:crypto';
import { Chess } from 'chess.js';
import { defaultTimeControl, findTimeControl } from './modules/time-control/index.ts';
import { createChallengeLobby } from './modules/challenges/index.ts';

export const CLOCK_MS = defaultTimeControl.initial;
const ROOM_TTL = 15 * 60_000;
const PRESENCE_ROOM = 'presence:watchers';
const opposite = (color) => color === 'w' ? 'b' : 'w';

export function boardResult(chess) {
  if (chess.isCheckmate()) return { winner: opposite(chess.turn()), reason: 'Checkmate' };
  if (chess.isStalemate()) return { winner: null, reason: 'Stalemate' };
  if (chess.isInsufficientMaterial()) return { winner: null, reason: 'Insufficient material' };
  if (chess.isThreefoldRepetition()) return { winner: null, reason: 'Threefold repetition' };
  if (chess.isDrawByFiftyMoves()) return { winner: null, reason: 'Fifty-move rule' };
  return null;
}

export async function attachArena(io, store, metrics, social) {
  const queue = new Map();
  const invites = new Map();
  const latest = new Map();
  const games = new Map();
  const operations = new Set();
  const challenges = createChallengeLobby({
    sendInbox: (id, inbox) => io.to(id).emit('challenge:inbox', inbox),
    sendPresence: (delta) => io.to(PRESENCE_ROOM).emit('presence:change', delta),
    startGame: (first, second, control) => start(first, second, false, control),
    canChallenge: (from, to) => social.canChallenge(from, to),
  });
  social.onChanged(challenges.prune);

  function track(operation) {
    operations.add(operation);
    void operation.then(() => operations.delete(operation), () => operations.delete(operation));
    return operation;
  }

  function snapshot(game) {
    const { state, id } = game;
    const { result, players, rated, version, turn, deadline, timeControl, fen, moves } = state;
    const clocks = { ...state.clocks };
    if (deadline !== null) clocks[turn] = Math.max(0, deadline - Date.now());
    return {
      id, players, rated, version, clocks, result, fen, timeControl, moves,
    };
  }

  function broadcast(game) {
    const state = snapshot(game);
    for (const player of Object.values(game.players)) io.to(player.id).emit('game', state);
  }

  function persist(game) {
    const { players, result, rated, timeControl, finishedAt } = game.state;
    if (game.saving || !result || result.ratingDelta !== null) return;
    game.saving = true;
    const { id, chess } = game;
    const { winner, reason } = result;
    const control = findTimeControl(timeControl);
    chess.setHeader('Result', winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '1/2-1/2');
    chess.setHeader('White', players.w.name);
    chess.setHeader('Black', players.b.name);
    chess.setHeader('TimeControl', `${control.initial / 1000}+${control.increment / 1000}`);
    void track(store.finish({ id, white: players.w.id, black: players.b.id, winner, reason, rated, pgn: chess.pgn(), timeControl, finishedAt })
      .then((delta) => {
        game.state = { ...game.state, result: { ...result, ratingDelta: delta }, version: game.state.version + 1 };
        for (const player of Object.values(players)) challenges.setPlaying(player.id, false);
        broadcast(game);
      })
      .catch((error) => {
        metrics.arenaError();
        console.error('Could not save match result', error);
      })
      .finally(() => {
        game.saving = false;
        game.nextSave = Date.now() + 5000;
      }));
  }

  async function commit(game, next) {
    game.writing = true;
    try {
      await store.saveLiveGame(game.id, game.state.version, next);
      game.state = next;
      broadcast(game);
    } finally {
      game.writing = false;
    }
    if (next.result) persist(game);
  }

  function ending(state, result, finishedAt = Date.now()) {
    return { ...state, deadline: null, result: { ...result, ratingDelta: null }, finishedAt };
  }

  function timedOut(game, now) {
    const { deadline, turn, clocks } = game.state;
    if (deadline === null || now < deadline) return null;
    const other = opposite(turn);
    const opponentHasOnlyKing = !game.chess.board().flat().some((piece) => piece?.color === other && piece.type !== 'k');
    return ending({
      ...game.state, version: game.state.version + 1, clocks: { ...clocks, [turn]: 0 },
    }, { winner: opponentHasOnlyKing ? null : other, reason: 'Time expired' }, deadline);
  }

  function current(player) {
    return games.get(latest.get(player.id));
  }

  function busy(player) {
    const game = current(player);
    return game && (!game.state.result || game.state.result.ratingDelta === null);
  }

  function clearLobby(id) {
    queue.delete(id);
    for (const [code, invite] of invites) {
      if (invite.player.id === id) invites.delete(code);
    }
  }

  async function start(first, second, rated, timeControl) {
    const [w, b] = randomInt(2) ? [first, second] : [second, first];
    const chess = new Chess();
    // Reserve both players before the first await so competing invitations cannot allocate two games.
    const game = {
      id: randomUUID(), players: { w, b }, chess, starting: true,
      state: {
        players: { w, b }, rated, moves: [], version: 0, result: null, fen: chess.fen(), turn: 'w',
        timeControl: timeControl.id, clocks: { w: timeControl.initial, b: timeControl.initial },
        deadline: Date.now() + timeControl.initial,
      },
    };
    games.set(game.id, game);
    const previous = [w, b].map((player) => [player.id, latest.get(player.id)]);
    for (const player of [w, b]) {
      latest.set(player.id, game.id);
      challenges.setPlaying(player.id, true);
    }
    try {
      await store.createLiveGame(game);
    } catch (error) {
      games.delete(game.id);
      for (const [id, prior] of previous) {
        if (prior) latest.set(id, prior);
        else latest.delete(id);
        challenges.setPlaying(id, false);
      }
      throw error;
    }
    game.starting = false;
    for (const player of [w, b]) clearLobby(player.id);
    broadcast(game);
  }

  for (const { id, state } of await store.loadLiveGames()) {
    const chess = new Chess();
    for (const move of state.moves) chess.move(move);
    if (chess.fen() !== state.fen) throw new Error(`Could not restore saved game ${id}`);
    const game = { id, players: state.players, chess, state, nextSave: 0 };
    games.set(id, game);
    for (const player of Object.values(game.players)) latest.set(player.id, id);
  }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [id, game] of games) {
      if (game.writing || game.starting) continue;
      const { result, finishedAt } = game.state;
      if (!result) {
        const expired = timedOut(game, now);
        if (expired) void track(commit(game, expired)).catch((error) => {
          metrics.arenaError();
          console.error('Could not checkpoint an expired clock', error);
        });
      } else if (result.ratingDelta === null) {
        if (now >= game.nextSave) persist(game);
      } else if (now - finishedAt > ROOM_TTL) {
        games.delete(id);
        for (const player of Object.values(game.players)) {
          if (latest.get(player.id) === id) latest.delete(player.id);
        }
      }
    }

    const lobbyNow = performance.now();
    for (const [code, invite] of invites) {
      if (lobbyNow >= invite.expiresAt) invites.delete(code);
    }
    challenges.sweep(lobbyNow);
  }, 500);
  timer.unref();

  io.on('connection', (socket) => {
    const { player } = socket.data;
    metrics.socketChanged(1);
    socket.join(player.id);
    challenges.connect(player, Boolean(busy(player)));
    const game = current(player);
    if (game && !game.starting) socket.emit('game', snapshot(game));

    let commandCount = 0;
    let windowStarted = performance.now();
    function register(event, handler) {
      socket.on(event, (payload, reply) => {
        if (typeof reply !== 'function') return;
        const now = performance.now();
        if (now - windowStarted >= 1000) {
          windowStarted = now;
          commandCount = 0;
        }
        if (++commandCount > 12) return reply({ error: 'Too many requests. Try again in a moment.' });
        void track((async () => {
          try {
            const result = await handler(payload);
            if (event === 'game:move' && !result?.error) metrics.move(performance.now() - now);
            reply(result || { ok: true });
          } catch (error) {
            metrics.arenaError();
            console.error('Arena command failed', error);
            reply({ error: 'The server could not complete that action.' });
          }
        })());
      });
    }

    register('presence:watch', () => {
      socket.join(PRESENCE_ROOM);
      socket.emit('presence:online', challenges.roster());
    });
    socket.on('presence:unwatch', () => { socket.leave(PRESENCE_ROOM); });
    register('challenge:sync', () => { challenges.notify(player.id); });
    register('challenge:send', (payload) => challenges.send(player.id, payload?.targetId, payload?.timeControl));
    register('challenge:respond', (payload) => challenges.respond(player.id, payload?.id, payload?.response));

    register('queue:join', async (payload) => {
      const timeControl = findTimeControl(payload?.timeControl);
      if (!timeControl) return { error: 'Choose a supported time control.' };
      if (busy(player)) return { error: 'You already have a game in progress.' };
      clearLobby(player.id);
      for (const entry of queue.values()) {
        if (entry.timeControl !== timeControl || busy(entry.player) || social.isBlocked(entry.player.id, player.id)) continue;
        await start(entry.player, player, true, timeControl);
        return { matched: true };
      }
      queue.set(player.id, { player, timeControl });
      return { waiting: true };
    });

    register('lobby:leave', () => clearLobby(player.id));

    register('invite:create', (payload) => {
      const timeControl = findTimeControl(payload?.timeControl);
      if (!timeControl) return { error: 'Choose a supported time control.' };
      if (busy(player)) return { error: 'You already have a game in progress.' };
      clearLobby(player.id);
      const code = randomUUID();
      invites.set(code, { player, timeControl, expiresAt: performance.now() + ROOM_TTL });
      return { code };
    });

    register('invite:join', async (payload) => {
      if (busy(player)) return { error: 'You already have a game in progress.' };
      const invite = invites.get(payload?.code);
      if (!invite || invite.expiresAt <= performance.now()) return { error: 'This invite has expired or was already used.' };
      if (invite.player.id === player.id) return { error: 'Send this invite to another player.' };
      if (busy(invite.player)) return { error: 'This player is already in a game.' };
      if (social.isBlocked(invite.player.id, player.id) || !social.canChallenge(player.id, invite.player.id)) {
        return { error: 'Challenge preferences prevent this match.' };
      }
      await start(invite.player, player, false, invite.timeControl);
    });

    async function gameAction(payload, action) {
      const active = current(player);
      if (!active || payload?.id !== active.id) return { error: 'Game not found.' };
      if (active.starting || active.writing) return { error: 'A game update is being saved. Try again.' };
      if (active.state.result) return { error: 'This game has ended.' };
      const now = Date.now();
      const expired = timedOut(active, now);
      if (expired) {
        await commit(active, expired);
        return { error: 'This game has ended.' };
      }
      return action(active, active.players.w.id === player.id ? 'w' : 'b', now);
    }

    register('game:move', (payload) => gameAction(payload, async (active, color, now) => {
      const state = active.state;
      if (state.version !== payload.version) return { error: 'The board has changed. Try again.' };
      if (state.turn !== color) return { error: 'It is not your turn.' };
      const { from, to, promotion } = payload;
      if (typeof from !== 'string' || typeof to !== 'string' || !/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to) ||
          (promotion !== undefined && !['q', 'r', 'b', 'n'].includes(promotion))) return { error: 'Invalid move.' };

      let move;
      try { move = active.chess.move({ from, to, promotion }); } catch {
        return { error: 'Illegal move.' };
      }
      const result = boardResult(active.chess);
      const control = findTimeControl(state.timeControl);
      const turn = active.chess.turn();
      const clocks = { ...state.clocks, [color]: state.deadline - now + (result ? 0 : control.increment) };
      const next = {
        ...state, turn, clocks, version: state.version + 1, fen: active.chess.fen(), deadline: now + clocks[turn],
        moves: [...state.moves, { from, to, san: move.san, promotion: move.promotion }],
      };
      try {
        await commit(active, result ? ending(next, result) : next);
      } catch (error) {
        active.chess.undo();
        throw error;
      }
    }));

    register('game:resign', (payload) => gameAction(payload, (active, color, now) => {
      const state = active.state;
      return commit(active, ending({
        ...state, version: state.version + 1, clocks: { ...state.clocks, [state.turn]: state.deadline - now },
      }, { winner: opposite(color), reason: 'Resignation' }));
    }));

    socket.on('disconnect', () => {
      metrics.socketChanged(-1);
      if (io.sockets.adapter.rooms.has(player.id)) return;
      queue.delete(player.id);
      challenges.disconnect(player.id);
    });
  });

  return async () => {
    clearInterval(timer);
    while (operations.size) await Promise.allSettled(operations);
  };
}
