import React, { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { ArrowRight, Lightbulb, RotateCcw } from 'lucide-react';
import { Board } from '@/modules/board';
import { matchesSolution } from '@/modules/practice/practiceAnalysis';
import type { MoveInput, PersonalPuzzle, PracticeSource } from '@/shared/types';

type Analysis = { puzzles?: PersonalPuzzle[]; error?: string };

/** Used by Training to analyze a completed game and replay its missed tactics on the chessboard. */
export function PersonalPractice({ source }: { source: PracticeSource }) {
  // Keep the game analysis off the UI thread and render its result when ready.
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  // Retain the selected puzzle when moving through the generated set.
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const worker = new Worker(new URL('./practiceWorker.ts', import.meta.url), { type: 'module' });
    const timeout = window.setTimeout(() => {
      worker.terminate();
      setAnalysis({ error: 'Analysis took too long. Try another game.' });
    }, 20_000);
    function finish(result: Analysis) {
      clearTimeout(timeout);
      worker.terminate();
      setAnalysis(result);
    }
    worker.onmessage = ({ data }: MessageEvent<Analysis>) => finish(data);
    worker.onerror = () => finish({ error: 'This game could not be analyzed.' });
    worker.postMessage(source);
    return () => { clearTimeout(timeout); worker.terminate(); };
  }, [source]);

  if (!analysis) return <section className="panel study-panel" role="status">Checking your completed game for missed tactics…</section>;
  if (analysis.error) return <section className="panel study-panel error" role="alert">{analysis.error}</section>;
  const puzzles = analysis.puzzles ?? [];
  const puzzle = puzzles[index];
  if (!puzzle) return <section className="panel study-panel"><h2>No missed tactics found</h2>
    <p>Personal practice checks for missed mates in one and immediate material wins. Try another game from Review.</p></section>;
  return <PuzzlePosition key={index} puzzle={puzzle} color={source.color} index={index} total={puzzles.length} onSelect={setIndex} />;
}

function PuzzlePosition({ puzzle, color, index, total, onSelect }: {
  puzzle: PersonalPuzzle; color: PracticeSource['color']; index: number; total: number; onSelect: (index: number) => void;
}) {
  // Replace the position with the successful move once the player solves the puzzle.
  const [solved, setSolved] = useState<MoveInput | null>(null);
  // Announce incorrect moves and hints while the position remains playable.
  const [feedback, setFeedback] = useState('');
  const board = useMemo(() => {
    const position = new Chess(puzzle.fen);
    if (solved) position.move(solved);
    return position;
  }, [puzzle.fen, solved]);
  const moveNumber = puzzle.fen.split(' ')[5] ?? String(Math.ceil(puzzle.ply / 2));

  function move(input: MoveInput) {
    if (matchesSolution(puzzle, input)) {
      setSolved(input);
      setFeedback(`Solved. In the game you played ${puzzle.played}.`);
    } else setFeedback('Try another legal move.');
  }

  return <div className="study-grid">
    <section className="study-board" aria-label="Personal puzzle board">
      <div className="board-toolbar"><span>Move {moveNumber} · {color === 'w' ? 'White' : 'Black'} to play</span></div>
      <Board chess={board} color={color} playColor={color} lastMove={solved} canMove={!solved} onMove={move} />
    </section>
    <section className="panel study-panel">
      <label className="settings-label" htmlFor="personal-puzzle">Puzzle</label>
      <div className="select-wrap study-select"><select id="personal-puzzle" value={index} onChange={(event) => onSelect(Number(event.target.value))}>
        {Array.from({ length: total }, (_, option) => <option key={option} value={option}>Puzzle {option + 1} of {total}</option>)}
      </select></div>
      <h2>{puzzle.kind === 'mate' ? 'Find mate in one' : 'Win material'}</h2>
      <p>{puzzle.kind === 'mate' ? 'Checkmate the opponent with one move.' :
        'Find a move that wins material even after your opponent’s strongest immediate reply.'}</p>
      <div className="study-feedback" role="status">{feedback}</div>
      {!solved && <button className="secondary-button" onClick={() => {
        const hint = puzzle.solutions[0];
        if (hint) setFeedback(`Try the piece on ${hint.from}.`);
      }}><Lightbulb size={16} /> Show hint</button>}
      {solved && index + 1 < total && <button className="primary-button" onClick={() => onSelect(index + 1)}>Next puzzle <ArrowRight size={16} /></button>}
      {(solved || feedback) && <button className="secondary-button" onClick={() => { setSolved(null); setFeedback(''); }}>
        <RotateCcw size={15} /> Reset puzzle
      </button>}
    </section>
  </div>;
}
