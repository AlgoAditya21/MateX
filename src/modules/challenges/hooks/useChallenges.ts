import { useEffect, useState } from 'react';
import type { ArenaCommand, ArenaSocket, ChallengeInbox, ChallengeResponse, OnlinePlayer, PresenceChange, TimeControl } from '@/shared/types';
import { errorMessage } from '@/shared/utils';

const EMPTY_INBOX: ChallengeInbox = { incoming: [], outgoing: null };

/** Used by the arena to receive challenges on every page and subscribe to presence while the directory is open. */
export function useChallenges(client: ArenaSocket | null, directoryOpen: boolean, command: ArenaCommand) {
  // Keep private requests up to date even while the player is outside the online lobby.
  const [inbox, setInbox] = useState(EMPTY_INBOX);
  // Store the initial online list and apply updates by player ID.
  const [players, setPlayers] = useState<Map<string, OnlinePlayer> | null>(null);
  // Disable request controls until the server acknowledges the current action.
  const [pending, setPending] = useState(false);
  // Surface transport and validation failures next to the request controls.
  const [error, setError] = useState('');

  useEffect(() => {
    if (!client) {
      setInbox(EMPTY_INBOX);
      return;
    }
    let active = true;
    client.on('challenge:inbox', setInbox);
    void command((socket) => socket.emitWithAck('challenge:sync', {})).catch((error: unknown) => {
      if (active) setError(errorMessage(error));
    });
    return () => {
      active = false;
      client.off('challenge:inbox', setInbox);
    };
  }, [client, command]);

  useEffect(() => {
    setPlayers(null);
    if (!client || !directoryOpen) return;
    let active = true;
    setError('');
    function snapshot(online: OnlinePlayer[]) {
      setPlayers(new Map(online.map((player) => [player.id, player])));
    }
    function apply({ upsert, removed }: PresenceChange) {
      setPlayers((previous) => {
        if (!previous) return previous;
        const next = new Map(previous);
        for (const id of removed) next.delete(id);
        for (const player of upsert) next.set(player.id, player);
        return next;
      });
    }
    client.on('presence:online', snapshot);
    client.on('presence:change', apply);
    void command((socket) => socket.emitWithAck('presence:watch', {})).catch((error: unknown) => {
      if (active) setError(errorMessage(error));
    });
    return () => {
      active = false;
      client.off('presence:online', snapshot);
      client.off('presence:change', apply);
      if (client.connected) client.emit('presence:unwatch');
    };
  }, [client, directoryOpen, command]);

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return {
    inbox, players, pending, error,
    send: (targetId: string, timeControl: TimeControl) =>
      run(() => command((socket) => socket.emitWithAck('challenge:send', { targetId, timeControl }))),
    respond: (id: string, response: ChallengeResponse) =>
      run(() => command((socket) => socket.emitWithAck('challenge:respond', { id, response }))),
    dismissNotice: () => {
      setError('');
      setInbox((previous) => ({ ...previous, notice: undefined }));
    },
  };
}
