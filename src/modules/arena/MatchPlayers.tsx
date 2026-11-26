import React from 'react';
import { Bot, Clock3, UserRound } from 'lucide-react';
import type { Color } from 'chess.js';
import '@/modules/arena/Arena.css';

type MatchPlayer = {
  name: string;
  caption: string;
  computer?: boolean;
  active: boolean;
  time: number;
  color: Color;
};

type MatchPlayersProps = {
  players: readonly [MatchPlayer, MatchPlayer];
  status: string;
  detail?: string;
  busy: boolean;
  error: string;
};

function clockText(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function PlayerCard({ name, caption, computer, active, time, color }: MatchPlayer) {
  const Icon = computer ? Bot : UserRound;
  return <div className={`player-row${active ? ' player-active' : ''}`}>
    <div className="avatar" aria-hidden="true"><Icon size={20} strokeWidth={1.75} /></div>
    <div className="player-label"><strong title={name}>{name}</strong><span>
      <i className={`player-color player-color-${color}`} aria-hidden="true" />
      {color === 'w' ? 'White' : 'Black'} · {caption}
    </span></div>
    <div className={`clock${time < 20_000 ? ' clock-low' : ''}`}>
      <Clock3 size={15} aria-hidden="true" />
      {clockText(time)}
    </div>
  </div>;
}

/** Used by the play screen to show the live match status and both players' clocks in board order. */
export function MatchPlayers({ players, status, detail, busy, error }: MatchPlayersProps) {
  return <section className="match-rail" aria-label="Players and clocks">
    <div className="match-heading">
      <div className="status-strip" role="status">
        <span className={`status-dot${busy ? ' status-busy' : ''}`} aria-hidden="true" />
        <div><strong>{status}</strong>{detail && <small>{detail}</small>}</div>
      </div>
    </div>
    {players.map((player) => <PlayerCard key={player.color} {...player} />)}
    {error && <div className="error" role="alert">{error}</div>}
  </section>;
}
