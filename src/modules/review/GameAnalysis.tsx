import React, { useState } from 'react';
import type { Color } from 'chess.js';
import { Sparkles } from 'lucide-react';
import licenseUrl from 'stockfish/Copying.txt?url&no-inline';
import { useGroqCoaching } from '@/modules/review/hooks/useGroqCoaching';
import type { EngineScore, GameAnalysisState, MoveAnalysis } from '@/shared/types';

const GRADE_LABELS = { best: 'Best', good: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder' };

function formatScore({ kind, value }: EngineScore) {
  if (kind === 'mate') return value > 0 ? `Mate in ${value}` : `Mated in ${Math.abs(value)}`;
  return `${value > 0 ? '+' : ''}${(value / 100).toFixed(2)}`;
}

function moveLabel({ turn, color, played }: MoveAnalysis) {
  return `${turn}${color === 'w' ? '.' : '…'} ${played}`;
}

type GameAnalysisProps = {
  analysis: GameAnalysisState;
  totalMoves: number;
  color?: Color;
  current?: MoveAnalysis;
  showingBest: boolean;
  onStart: () => void;
  onCancel: () => void;
  onSelectPly: (ply: number) => void;
  onToggleBest: () => void;
};

/** Used by the Review replay to show Stockfish progress, move comparisons, and mistakes. */
export function GameAnalysis({ analysis, totalMoves, color, current, showingBest, onStart, onCancel, onSelectPly, onToggleBest }: GameAnalysisProps) {
  // Let players focus on their own mistakes or expand the list to both sides.
  const [showBoth, setShowBoth] = useState(false);
  const moves = analysis.status === 'complete' ? analysis.moves : undefined;
  const scopedMoves = moves?.filter((move) => showBoth || !color || move.color === color) ?? [];
  const flagged = scopedMoves.filter(({ grade }) => grade !== 'best' && grade !== 'good');
  const { coaching, retry } = useGroqCoaching(moves, color);

  return <section className="panel study-panel game-analysis" aria-labelledby="analysis-title">
    <div className="panel-title">
      <span className="panel-icon"><Sparkles size={17} aria-hidden="true" /></span><h2 id="analysis-title">Game analysis</h2>
    </div>
    {analysis.status === 'idle' || analysis.status === 'error' ? <>
      {analysis.status === 'error' && <p className="error" role="alert">{analysis.message}</p>}
      <button className="primary-button" type="button" onClick={onStart}>
        <Sparkles size={16} aria-hidden="true" />{analysis.status === 'error' ? 'Retry analysis' : 'AI Analyze'}
      </button>
    </> : analysis.status === 'running' ? <>
      <p role="status">{analysis.completed ? `Analyzed ${analysis.completed} of ${totalMoves} moves…` : 'Starting Stockfish…'}</p>
      <progress value={analysis.completed} max={totalMoves} aria-label="Game analysis progress" />
      <button className="text-button" type="button" onClick={onCancel}>Cancel analysis</button>
    </> : <>
      <p role="status">Analyzed {totalMoves} {totalMoves === 1 ? 'move' : 'moves'}.</p>
      {current ? <div className="analysis-position">
        <div className="analysis-position-heading">
          <h3>{moveLabel(current)} <small>{color === current.color ? 'Your move' : current.color === 'w' ? 'White' : 'Black'}</small></h3>
          <span className="analysis-grade" data-grade={current.grade}>{GRADE_LABELS[current.grade]}</span>
        </div>
        <dl className="analysis-scores" aria-label="Evaluations from the moving side’s perspective">
          <div><dt>Played</dt><dd><strong>{current.played}</strong><span>{formatScore(current.playedScore)}</span></dd></div>
          <div><dt>Best move</dt><dd><strong>{current.best.san}</strong><span>{formatScore(current.bestScore)}</span></dd></div>
        </dl>
        <p className="analysis-perspective">Positive scores favor {current.color === 'w' ? 'White' : 'Black'} in this position.</p>
        {current.bestLine.length > 1 && <p className="analysis-line">Suggested line <strong>{current.bestLine.join(' ')}</strong></p>}
        {current.played !== current.best.san && <button className="text-button" type="button" onClick={onToggleBest}>
          {showingBest ? 'Return to played move' : 'Show best move on board'}
        </button>}
      </div> : <p>Select a move in the notation to see its evaluation.</p>}
      <div className="analysis-list-heading"><h3>Moves to review</h3>
        {color && <div className="ranking-controls" role="group" aria-label="Filter moves to review">
          <button type="button" className={showBoth ? '' : 'active'} aria-pressed={!showBoth} onClick={() => setShowBoth(false)}>My moves</button>
          <button type="button" className={showBoth ? 'active' : ''} aria-pressed={showBoth} onClick={() => setShowBoth(true)}>Both sides</button>
        </div>}
      </div>
      {flagged.length ? <ul className="analysis-moves">
        {flagged.map((move) => <li key={move.ply}><button type="button" aria-current={current?.ply === move.ply ? 'step' : undefined}
          onClick={() => onSelectPly(move.ply)}>
          <span><strong>{moveLabel(move)}</strong><small>Best {move.best.san}</small></span>
          <span className="analysis-grade" data-grade={move.grade}>{GRADE_LABELS[move.grade]}</span>
        </button></li>)}
      </ul> : <p>{scopedMoves.length ? 'Stockfish found no significant mistakes in these moves.' : 'There are no moves for this side.'}</p>}
      {coaching.status !== 'idle' && <section className="groq-coaching" aria-labelledby="coaching-title">
        <h3 id="coaching-title">Groq coaching</h3>
        {coaching.status === 'loading' && <p role="status">Writing notes for key moves…</p>}
        {coaching.status === 'error' && <>
          <p role="status">{coaching.message}</p>
          <button className="text-button" type="button" onClick={retry}>Retry coaching</button>
        </>}
        {coaching.status === 'ready' && <>
          <p>{coaching.report.summary}</p>
          <ul>{coaching.report.notes.map(({ ply, text }) => {
            const move = moves?.[ply - 1];
            return move && <li key={ply}>
              <button className="text-button" type="button" onClick={() => onSelectPly(ply)}>{moveLabel(move)}</button>
              <p>{text}</p>
            </li>;
          })}</ul>
        </>}
      </section>}
    </>}
    <div className="analysis-credit">Stockfish <a href="https://github.com/nmrugg/stockfish.js/tree/v19.0.1" target="_blank" rel="noreferrer">Source</a>
      <a href={licenseUrl} target="_blank" rel="noreferrer">License</a></div>
  </section>;
}
