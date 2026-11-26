import React from 'react';
import type { CSSProperties } from 'react';
import { ArrowRight, Handshake, RotateCcw, Sparkles, Trophy, X } from 'lucide-react';
import { Dialog } from '@/shared/ui/Dialog';
import '@/modules/arena/MatchResultDialog.css';

const CONFETTI_COLORS = ['#ffc879', '#f4e1a9', '#73cbff', '#a6ebe2', '#fb9cac'];
const CONFETTI = Array.from({ length: 32 }, (_, index) => {
  const angle = Math.PI * 2 * index / 32;
  const distance = 75 + (index * 37 % 100);
  return {
    '--burst-x': `${Math.cos(angle) * distance}px`,
    '--burst-y': `${Math.sin(angle) * distance}px`,
    '--fall-y': `${Math.sin(angle) * distance + 85}px`,
    '--spin': `${(index % 2 ? 1 : -1) * (140 + index * 21)}deg`,
    '--confetti': CONFETTI_COLORS[index % CONFETTI_COLORS.length],
    animationDelay: `${index % 5 * 24}ms`,
  } as CSSProperties;
});

type MatchResultDialogProps = {
  winnerName: string | null;
  won: boolean;
  celebrate: boolean;
  reason: string;
  clockLabel: string;
  canAnalyze: boolean;
  canStart: boolean;
  canRematch: boolean;
  rematchLabel: string;
  status?: string;
  error?: string;
  onAnalyze: () => void;
  onNewGame: () => void;
  onRematch: () => void;
  onDismiss: () => void;
};

/** Used by the play screen to announce the result and offer analysis, a new game, or a rematch. */
export function MatchResultDialog({ winnerName, won, celebrate, reason, clockLabel, canAnalyze, canStart,
  canRematch, rematchLabel, status, error, onAnalyze, onNewGame, onRematch, onDismiss }: MatchResultDialogProps) {
  return <Dialog className="match-result-dialog" label="Match result" onDismiss={onDismiss}>
    <button className="modal-close" type="button" aria-label="Close match result" data-dialog-focus onClick={onDismiss}>
      <X size={18} aria-hidden="true" />
    </button>
    <div className="match-result-heading" data-won={won || undefined}>
      {celebrate && <div className="match-confetti" aria-hidden="true">{CONFETTI.map((style, index) => <i key={index} style={style} />)}</div>}
      <span className="match-result-icon" aria-hidden="true">{winnerName ? <Trophy size={29} /> : <Handshake size={29} />}</span>
      {winnerName && <span className="match-result-outcome">{won ? 'You win' : 'You lost'}</span>}
      <h2>{winnerName ? `${winnerName} won` : 'Game drawn'}</h2>
      <p>{reason} <span aria-hidden="true">·</span> {clockLabel}</p>
    </div>
    <div className="match-result-actions">
      <button className="primary-button match-result-analyze" type="button" onClick={onAnalyze} disabled={!canAnalyze}>
        <Sparkles size={20} aria-hidden="true" /> AI Analyze
      </button>
      <button className="text-button" type="button" onClick={onNewGame} disabled={!canStart}>
        <ArrowRight size={16} aria-hidden="true" /> New game
      </button>
      <button className="text-button" type="button" onClick={onRematch} disabled={!canRematch}>
        <RotateCcw size={16} aria-hidden="true" /> {rematchLabel}
      </button>
    </div>
    {error ? <p className="error match-result-message" role="alert">{error}</p> : status && <p className="match-result-message" role="status">{status}</p>}
  </Dialog>;
}
