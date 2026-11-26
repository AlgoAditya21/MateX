import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Download, History, SkipBack, SkipForward, Target } from 'lucide-react';
import { Chess } from 'chess.js';
import type { Color } from 'chess.js';
import { Board, MoveNotation } from '@/modules/board';
import { GameAnalysis } from '@/modules/review/GameAnalysis';
import { useGameAnalysis } from '@/modules/review/hooks/useGameAnalysis';
import '@/modules/review/Review.css';
import { arenaApi } from '@/shared/api';
import { clockPresets } from '@/shared/constants';
import type { ArchivedGame, PracticeSource, ReviewSource } from '@/shared/types';
import { errorMessage } from '@/shared/utils';

const PGN_LIMIT = 100_000;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const ignoreMove = () => {};

type ReviewProps = {
  playerId?: string; completedGameId: string | undefined;
  initialGame: ReviewSource | null; onPractice: (source: PracticeSource) => void;
};

/** Used by the arena to review PGNs and by navigation to open the session's match archive. */
export function Review({ playerId, completedGameId, initialGame, onPractice }: ReviewProps) {
  // Keep the current PGN independent of the import field so editing it leaves the replay intact.
  const [selection, setSelection] = useState({ pgn: initialGame?.pgn ?? '', color: initialGame?.color, analyze: initialGame?.analyze ?? false });
  // Allow pasted notation to be edited before validation and import.
  const [input, setInput] = useState('');
  // Surface invalid PGN next to the import field.
  const [error, setError] = useState('');

  function importGame(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const text = input.trim();
      if (!text) throw new Error('Paste a game in PGN format.');
      const game = new Chess();
      game.loadPgn(text);
      if (!game.history().length && !game.getHeaders().FEN) throw new Error('The PGN contains no moves or starting position.');
      setSelection({ pgn: text, color: undefined, analyze: false });
      setError('');
    } catch {
      setError('Paste a valid PGN with legal moves or a starting position.');
    }
  }

  return <main className="page study-page" id="main-content" tabIndex={-1}>
    <div className="page-heading"><div><h1>Game review</h1><p>Replay a past match or import a game in PGN format.</p></div></div>
    <div className="study-grid review-grid">
      <Replay key={`${selection.analyze}:${selection.color ?? ''}:${selection.pgn}`} {...selection} />
      <aside className="study-tools" aria-label="Review tools">
        {selection.color && <button className="primary-button" onClick={() => {
          if (selection.color) onPractice({ pgn: selection.pgn, color: selection.color });
        }}><Target size={16} /> Create practice puzzles</button>}
        <Archive key={playerId || 'guest'} playerId={playerId} completedGameId={completedGameId}
          onSelect={(game) => { setSelection({ pgn: game.pgn, color: game.myColor, analyze: false }); setError(''); }} />
        <form className="panel study-panel" onSubmit={importGame} aria-labelledby="import-title">
          <h2 id="import-title">Import PGN</h2>
          <label className="visually-hidden" htmlFor="pgn-input">Paste one chess game</label>
          <textarea id="pgn-input" className="pgn-input" value={input} maxLength={PGN_LIMIT}
            onChange={(event) => setInput(event.target.value)} placeholder="1. e4 e5 2. Nf3 Nc6" rows={4} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary-button" type="submit">Load game</button>
        </form>
      </aside>
    </div>
  </main>;
}

function Replay({ pgn, color, analyze }: {
  pgn: string; color?: Color; analyze: boolean;
}) {
  // Follow the first flagged move when the report arrives, unless the user picked a position.
  const [selectedPly, setSelectedPly] = useState<number | null>(null);
  // Preserve the viewing orientation as the user steps through positions.
  const [orientation, setOrientation] = useState(color ?? 'w');
  // Temporarily show the suggested alternative on the replay board.
  const [showBest, setShowBest] = useState(false);
  const { moves, headers, initialFen } = useMemo(() => {
    const game = new Chess();
    if (pgn) game.loadPgn(pgn);
    const moves = game.history({ verbose: true });
    return { moves, headers: game.getHeaders(), initialFen: moves[0]?.before ?? game.fen() };
  }, [pgn]);
  const { analysis, start, cancel } = useGameAnalysis(pgn, analyze && moves.length > 0);
  const report = analysis.status === 'complete' ? analysis.moves : undefined;
  const playerMoves = report?.filter((move) => !color || move.color === color);
  const firstFlagged = playerMoves?.find(({ grade }) => grade !== 'best' && grade !== 'good');
  const ply = selectedPly ?? firstFlagged?.ply ?? playerMoves?.[0]?.ply ?? report?.[0]?.ply ?? 0;
  const current = report?.[ply - 1];
  const played = moves[ply - 1];
  const alternative = showBest ? current?.best : undefined;
  const lastMove = alternative ?? played;
  const fen = lastMove?.after ?? initialFen;
  const chess = useMemo(() => new Chess(fen), [fen]);
  const activeMove = played
    ? `${played.before.split(' ')[5]}${played.color === 'b' ? '…' : '.'} ${alternative ? `${alternative.san} (suggested)` : played.san}`
    : 'Starting position';

  const selectPly = useCallback((next: number) => {
    setSelectedPly(next);
    setShowBest(false);
  }, []);

  function download() {
    const url = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'matex-game.pgn';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <><section className="study-board" aria-label="Replay board">
    <div className="board-toolbar"><span>{pgn ? `${headers.White || 'White'} – ${headers.Black || 'Black'}` : 'Choose a game to replay'}</span>
      <div className="board-actions">
        <button onClick={() => setOrientation((previous) => previous === 'w' ? 'b' : 'w')}><ArrowDownUp size={15} /> Flip board</button>
        {pgn && <button onClick={download}><Download size={15} /> PGN</button>}
      </div>
    </div>
    <Board chess={chess} lastMove={lastMove} color={orientation} playColor={orientation} canMove={false} onMove={ignoreMove} />
    <div className="panel replay-controls">
      <div className="board-actions" role="group" aria-label="Replay controls">
        <button aria-label="First position" disabled={ply === 0} onClick={() => selectPly(0)}><SkipBack size={16} /></button>
        <button aria-label="Previous move" disabled={ply === 0} onClick={() => selectPly(ply - 1)}><ChevronLeft size={19} /></button>
        <span className="replay-move" aria-live="polite">{activeMove}</span>
        <button aria-label="Next move" disabled={ply === moves.length} onClick={() => selectPly(ply + 1)}><ChevronRight size={19} /></button>
        <button aria-label="Final position" disabled={ply === moves.length} onClick={() => selectPly(moves.length)}><SkipForward size={16} /></button>
      </div>
      <label className="visually-hidden" htmlFor="replay-ply">Position in game</label>
      <input id="replay-ply" type="range" min={0} max={Math.max(1, moves.length)} value={ply}
        aria-valuetext={activeMove} disabled={!moves.length} onChange={(event) => selectPly(Number(event.target.value))} />
    </div>
  </section>
    {moves.length > 0 && <GameAnalysis analysis={analysis} totalMoves={moves.length} color={color} current={current}
      showingBest={showBest} onStart={() => void start()} onCancel={cancel} onSelectPly={selectPly}
      onToggleBest={() => setShowBest((previous) => !previous)} />}
    <MoveNotation moves={moves} firstTurn={Number(initialFen.split(' ')[5])} firstColor={moves[0]?.color}
      selectedPly={ply} onSelectPly={selectPly} />
  </>;
}

function Archive({ playerId, completedGameId, onSelect }: {
  playerId?: string; completedGameId?: string; onSelect: (game: ArchivedGame) => void;
}) {
  // Hold the latest archive response so it remains visible during a result refresh.
  const [archive, setArchive] = useState<ArchivedGame[] | null>(null);
  // Report failed requests within the archive panel.
  const [error, setError] = useState('');
  useEffect(() => {
    if (!playerId) return;
    const controller = new AbortController();
    setError('');
    arenaApi.games(controller.signal).then(({ games }) => setArchive(games)).catch((error: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(error));
    });
    return () => controller.abort();
  }, [playerId, completedGameId]);

  return <section className="panel study-panel" aria-labelledby="archive-title">
    <div className="panel-title"><span className="panel-icon"><History size={18} /></span><h2 id="archive-title">Match archive · Last 7 days</h2></div>
    {!playerId ? <p>Sign in or create a guest profile to save your matches.</p> :
      error ? <p className="error" role="alert">{error}</p> :
        archive === null ? <p role="status">Loading matches…</p> :
          archive.length ? <ul className="archive-list">{archive.map((game) => {
            const result = game.winner === 'w' ? '1–0' : game.winner === 'b' ? '0–1' : '½–½';
            return <li key={`${game.mode}:${game.id}`}><button type="button" onClick={() => onSelect(game)}>
              <strong>{game.white} vs {game.black}</strong><span>{result} · {game.reason}</span>
              <small>{clockPresets[game.timeControl].label} · {game.mode === 'computer' ? 'Computer' : game.rated ? 'Rated' : 'Casual'} · {dateFormat.format(new Date(game.playedAt))}</small>
            </button></li>;
          })}</ul> : <p>Your completed matches will appear here.</p>}
  </section>;
}
