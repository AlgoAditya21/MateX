import { randomUUID } from 'node:crypto';
import { findTimeControl } from '../time-control/index.ts';

const CHALLENGE_TTL_MS = 90_000;
const SEND_INTERVAL_MS = 3_000;
const INBOX_LIMIT = 5;

type Player = { id: string; name: string; rating: number; wins: number; games: number; username?: string | null };
type PlayerLabel = Pick<Player, 'id' | 'name'>;
type OnlinePlayer = PlayerLabel & { playing: boolean; username?: string | null };
type TimeControl = NonNullable<ReturnType<typeof findTimeControl>>;
type Challenge = {
  id: string; from: PlayerLabel; to: PlayerLabel; timeControl: TimeControl['id'];
};
type PendingChallenge = { challenge: Challenge; control: TimeControl; expiresAt: number };
type Inbox = { incoming: Challenge[]; outgoing: Challenge | null; notice?: string };
type Options = {
  sendInbox: (id: string, inbox: Inbox) => void;
  sendPresence: (delta: { upsert: OnlinePlayer[]; removed: string[] }) => void;
  startGame: (first: Player, second: Player, control: TimeControl) => void | Promise<void>;
  canChallenge?: (from: string, to: string) => boolean;
};

/** Used by the arena to track connected players and start a casual game after a challenge is accepted. */
export function createChallengeLobby({ sendInbox, sendPresence, startGame, canChallenge = () => true }: Options) {
  const connected = new Map<string, { player: Player; playing: boolean }>();
  const presenceChanges = new Set<string>();
  const pending = new Map<string, PendingChallenge>();
  const cooldown = new Map<string, number>();

  function availability(id: string) {
    const entry = connected.get(id);
    return entry && { id, name: entry.player.name, username: entry.player.username, playing: entry.playing };
  }

  function notify(id: string, notice?: string) {
    if (!connected.has(id)) return;
    const incoming: Challenge[] = [];
    let outgoing: Challenge | null = null;
    for (const { challenge } of pending.values()) {
      if (challenge.from.id === id) outgoing = challenge;
      if (challenge.to.id === id) incoming.push(challenge);
    }
    sendInbox(id, { incoming, outgoing, notice });
  }

  function remove(challenge: Challenge, notice: string, recipientNotice = notice) {
    pending.delete(challenge.id);
    notify(challenge.from.id, notice);
    notify(challenge.to.id, recipientNotice);
  }

  function clearRequests(id: string, notice: string) {
    for (const { challenge } of pending.values()) {
      if (challenge.from.id === id || challenge.to.id === id) remove(challenge, notice);
    }
  }

  return {
    connect(player: Player, playing: boolean) {
      const previous = connected.get(player.id);
      connected.set(player.id, { player, playing });
      if (!previous || previous.playing !== playing || previous.player.name !== player.name || previous.player.username !== player.username) {
        presenceChanges.add(player.id);
      }
    },

    disconnect(id: string) {
      connected.delete(id);
      presenceChanges.add(id);
      clearRequests(id, 'Challenge closed because a player disconnected.');
    },

    setPlaying(id: string, playing: boolean) {
      const entry = connected.get(id);
      if (!entry || entry.playing === playing) return;
      entry.playing = playing;
      presenceChanges.add(id);
      if (playing) clearRequests(id, 'Challenge closed because a player started a game.');
    },

    roster() {
      return Array.from(connected.keys(), (id) => availability(id)!);
    },

    notify,

    send(id: string, targetId: unknown, timeControl: unknown, now = performance.now()) {
      const control = findTimeControl(timeControl);
      if (!control) return { error: 'Choose a supported time control.' };
      if (typeof targetId !== 'string' || targetId === id) return { error: 'Choose another online player.' };
      const from = availability(id);
      const to = availability(targetId);
      if (!from || from.playing) return { error: 'Finish your current game first.' };
      if (!to || to.playing) return { error: 'That player is no longer available.' };
      if (!canChallenge(id, targetId)) return { error: 'This player is not accepting your challenges.' };
      if ((cooldown.get(id) ?? 0) > now) return { error: 'Wait a moment before sending another challenge.' };
      let incoming = 0;
      for (const { challenge } of pending.values()) {
        if (challenge.from.id === id) return { error: 'You already have a pending challenge.' };
        if (challenge.to.id === id && challenge.from.id === targetId) return { error: 'This player already challenged you.' };
        if (challenge.to.id === targetId) incoming++;
      }
      if (incoming >= INBOX_LIMIT) return { error: 'This player has too many pending challenges.' };

      const challenge: Challenge = {
        id: randomUUID(), from: { id, name: from.name }, to: { id: targetId, name: to.name }, timeControl: control.id,
      };
      pending.set(challenge.id, { challenge, control, expiresAt: now + CHALLENGE_TTL_MS });
      cooldown.set(id, now + SEND_INTERVAL_MS);
      notify(id, 'Challenge sent.');
      notify(targetId);
      return { id: challenge.id };
    },

    respond(id: string, challengeId: unknown, response: unknown, now = performance.now()) {
      const entry = typeof challengeId === 'string' ? pending.get(challengeId) : undefined;
      if (!entry) return { error: 'This challenge is no longer available.' };
      const { challenge, control, expiresAt } = entry;
      const sender = challenge.from.id;
      const recipient = challenge.to.id;
      if (response === 'cancel' && id === sender) {
        remove(challenge, 'Challenge cancelled.');
        return;
      }
      if ((response !== 'accept' && response !== 'decline') || id !== recipient) {
        return { error: 'You cannot respond to this challenge.' };
      }
      if (now >= expiresAt) {
        remove(challenge, 'Challenge expired.');
        return { error: 'This challenge has expired.' };
      }
      if (response === 'decline') {
        remove(challenge, 'Challenge declined.', 'You declined the challenge.');
        return;
      }
      const from = connected.get(sender);
      const to = connected.get(recipient);
      if (!from || !to || from.playing || to.playing || !canChallenge(sender, recipient)) {
        remove(challenge, 'Challenge closed because a player is unavailable.');
        return { error: 'Both players must be available to start a game.' };
      }
      // Game creation reserves both players synchronously before its first database write.
      pending.delete(challenge.id);
      return Promise.resolve(startGame(from.player, to.player, control)).then(() => {
        notify(sender, 'Challenge accepted.');
        notify(recipient);
      }, (error) => {
        notify(sender, 'The match could not be started.');
        notify(recipient);
        throw error;
      });
    },

    prune() {
      for (const { challenge } of pending.values()) {
        if (!canChallenge(challenge.from.id, challenge.to.id)) remove(challenge, 'Challenge closed because a player changed their preferences.');
      }
    },

    sweep(now: number) {
      for (const { challenge, expiresAt } of pending.values()) {
        if (now >= expiresAt) remove(challenge, 'Challenge expired.');
      }
      for (const [id, deadline] of cooldown) {
        if (now >= deadline) cooldown.delete(id);
      }
      if (!presenceChanges.size) return;
      const upsert: OnlinePlayer[] = [];
      const removed: string[] = [];
      for (const id of presenceChanges) {
        const player = availability(id);
        if (player) upsert.push(player);
        else removed.push(id);
      }
      presenceChanges.clear();
      sendPresence({ upsert, removed });
    },
  };
}
