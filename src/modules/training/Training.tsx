import React, { useMemo, useState } from 'react';
import { ArrowDownUp, ArrowRight, BookOpen, Lightbulb, Puzzle, RotateCcw, Target } from 'lucide-react';
import { Chess } from 'chess.js';
import { Board } from '@/modules/board';
import { PersonalPractice } from '@/modules/practice';
import { exercises } from '@/modules/training/exercises';
import type { MoveInput, PracticeSource } from '@/shared/types';

type Mode = keyof typeof exercises | 'personal';
const MODES = ['tactics', 'openings', 'personal'] as const;

/** Used by the main navigation to teach tactics and openings on a playable board. */
export function Training({ practice }: { practice: PracticeSource | null }) {
  // Keep the selected exercise family and index while working through the course.
  const [selection, setSelection] = useState<{ mode: Mode; index: number }>({ mode: practice ? 'personal' : 'tactics', index: 0 });
  // Remount a completed exercise to clear board selection and feedback on replay.
  const [attempt, setAttempt] = useState(0);
  const list = selection.mode === 'personal' ? null : exercises[selection.mode];
  const exercise = list?.[selection.index];

  return <main className="page study-page" id="main-content" tabIndex={-1}>
    <div className="page-heading">
      <div><h1>Training</h1><p>Solve a tactic or play through an opening.</p></div>
    </div>
    <div className="mode-switch study-tabs study-tabs-three" role="group" aria-label="Training mode">
      {MODES.map((mode) => <button key={mode} aria-pressed={selection.mode === mode}
        className={selection.mode === mode ? 'active' : ''} onClick={() => setSelection({ mode, index: 0 })}>
        {mode === 'tactics' ? <><Puzzle size={16} /> Tactics</> : mode === 'openings' ?
          <><BookOpen size={16} /> Openings</> : <><Target size={16} /> Personal</>}
      </button>)}
    </div>
    {list && exercise ? <ExerciseBoard key={`${selection.mode}-${selection.index}-${attempt}`} exercise={exercise} titles={list.map(({ title }) => title)}
      index={selection.index} onSelect={(index) => setSelection({ ...selection, index })}
      onReset={() => setAttempt((previous) => previous + 1)} /> :
      practice ? <PersonalPractice source={practice} /> : <section className="panel study-panel">
        <h2>Practice from your games</h2><p>Choose a finished match in Review and select “Create practice puzzles.”</p>
      </section>}
  </main>;
}

type Exercise = (typeof exercises)[keyof typeof exercises][number];

function ExerciseBoard({ exercise, index, titles, onSelect, onReset }: {
  exercise: Exercise; index: number; titles: string[]; onSelect: (index: number) => void; onReset: () => void;
}) {
  const initialPly = exercise.openingMoves ?? 0;
  // Count validated plies to reconstruct the current training position and choose the next hint.
  const [ply, setPly] = useState(initialPly);
  // Let the player inspect the position from either side.
  const [flipped, setFlipped] = useState(false);
  // Keep the latest feedback visible until the player's next attempt or hint.
  const [feedback, setFeedback] = useState('');
  const chess = useMemo(() => {
    const board = new Chess(exercise.fen);
    for (const san of exercise.line.slice(0, ply)) board.move(san);
    return board;
  }, [exercise, ply]);
  const done = ply === exercise.line.length;
  const color = done ? (chess.turn() === 'w' ? 'b' : 'w') : chess.turn();
  const hint = exercise.clues[(ply - initialPly) / 2];

  function move(input: MoveInput) {
    const position = new Chess(chess.fen());
    if (position.move(input).san !== exercise.line[ply]) {
      setFeedback('Try another move.');
      return;
    }
    setFeedback('Correct move.');
    setPly(Math.min(ply + 2, exercise.line.length));
  }

  return <div className="study-grid">
    <section aria-label="Training board" className="study-board">
      <div className="board-toolbar"><span>{done ? 'Final position' : color === 'w' ? 'White to play' : 'Black to play'}</span>
        <div className="board-actions"><button onClick={() => setFlipped((previous) => !previous)}><ArrowDownUp size={15} /> Flip board</button></div>
      </div>
      <Board chess={chess} lastMove={chess.history({ verbose: true }).at(-1)}
        color={flipped ? color === 'w' ? 'b' : 'w' : color} playColor={color} canMove={!done} onMove={move} />
    </section>
    <section className="panel study-panel" aria-labelledby="exercise-title">
      <label className="settings-label" htmlFor="exercise-picker">Exercise</label>
      <div className="select-wrap study-select">
        <select id="exercise-picker" value={index} onChange={(event) => onSelect(Number(event.target.value))}>
          {titles.map((title, option) => <option key={title} value={option}>{title}</option>)}
        </select>
      </div>
      <h2 id="exercise-title">{exercise.title}</h2>
      <p>{exercise.task}</p>
      <div className="study-feedback" role="status">{done ? <><strong>Exercise complete</strong><p>{exercise.takeaway}</p></> : feedback}</div>
      {!done && <button className="secondary-button" onClick={() => setFeedback(hint ?? '')}><Lightbulb size={16} /> Show hint</button>}
      {done && index + 1 < titles.length && <button className="primary-button" onClick={() => onSelect(index + 1)}>Next exercise <ArrowRight size={16} /></button>}
      <button className="secondary-button" onClick={onReset}><RotateCcw size={15} /> Reset exercise</button>
    </section>
  </div>;
}
