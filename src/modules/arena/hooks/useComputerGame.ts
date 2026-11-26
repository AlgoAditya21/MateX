import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { Color } from 'chess.js';
import { arenaApi } from '@/shared/api';
import { clockPresets } from '@/shared/constants';
import type { EngineRequest, GameSnapshot, MoveInput, Difficulty, TimeControl } from '@/shared/types';
import { errorMessage } from '@/shared/utils';

type ComputerRound = {
  id: string;
  playerId?: string;
  moves: MoveInput[];
  timing: { control: TimeControl; clocks: Record<Color, number>; deadline: number } | null;
  flagged: Color | null;
};

function newRound(): ComputerRound {
  return { id: crypto.randomUUID(), moves: [], timing: null, flagged: null };
}

/** Used by the play screen to run the computer opponent and enforce both local clocks. */
export function useComputerGame(selected: TimeControl, difficulty: Difficulty, playerId?: string) {
  // Store the clock state and moves together so resets and late worker replies cannot change an old round.
  const [round, setRound] = useState(newRound);
  // Sample the clock for display while retaining the deadline as the source of truth.
  const [sampledAt, setSampledAt] = useState(0);
  // Refresh the archive after the server acknowledges a newly saved game.
  const [archivedId, setArchivedId] = useState<string>();
  // Allow a failed save to be retried while the responsible game is still open.
  const [archiveSave, setArchiveSave] = useState<{ id: string; error?: string } | null>(null);
  const board = useMemo(() => {
    const chess = new Chess();
    for (const move of round.moves) chess.move(move);
    return chess;
  }, [round.moves]);
  const boardOver = useMemo(() => board.isGameOver(), [board]);
  const finished = boardOver || round.flagged !== null;
  const turn = board.turn();
  const nextTurn = turn === 'w' ? 'b' : 'w';
  const thinking = !finished && turn === 'b';

  const play = useCallback((move: MoveInput) => {
    if (finished) return;
    const now = performance.now();
    setRound((current) => {
      if (current !== round) return current;
      const control = current.timing?.control ?? selected;
      const initial = clockPresets[control].initial;
      const clocks = { ...(current.timing?.clocks ?? { w: initial, b: initial }) };
      clocks[turn] = current.timing ? Math.max(0, current.timing.deadline - now) : initial;
      if (clocks[turn] === 0) return { ...current, flagged: turn };
      return {
        ...current,
        playerId: current.moves.length ? current.playerId : playerId,
        moves: [...current.moves, move],
        timing: { control, clocks, deadline: now + clocks[nextTurn] },
      };
    });
  }, [finished, round, selected, turn, nextTurn, playerId]);

  useEffect(() => {
    if (!thinking) return;
    const engine = new Worker(new URL('../../../engine.ts', import.meta.url), { type: 'module' });
    let timer: number | undefined;
    function respond(move: MoveInput | undefined) {
      if (move) timer = window.setTimeout(() => play(move), 180);
    }
    engine.onmessage = ({ data }: MessageEvent<MoveInput | undefined>) => respond(data);
    engine.onerror = () => respond(board.moves({ verbose: true })[0]);
    engine.postMessage({ moves: round.moves, difficulty } satisfies EngineRequest);
    return () => { engine.terminate(); clearTimeout(timer); };
  }, [board, round.moves, thinking, difficulty, play]);

  useEffect(() => {
    const deadline = round.timing?.deadline;
    if (finished || deadline === undefined) return;
    function update() {
      const now = performance.now();
      setSampledAt(now);
      if (deadline !== undefined && now >= deadline) {
        setRound((current) => current === round ? { ...current, flagged: turn } : current);
      }
    }
    update();
    const timer = window.setInterval(update, 200);
    return () => window.clearInterval(timer);
  }, [round, finished, turn]);

  const result = useMemo<GameSnapshot['result']>(() => {
    if (round.flagged) {
      const opponent = round.flagged === 'w' ? 'b' : 'w';
      const hasOtherPiece = board.board().flat().some((piece) => piece?.color === opponent && piece.type !== 'k');
      return { winner: hasOtherPiece ? opponent : null, reason: 'Time expired', ratingDelta: null };
    }
    if (!boardOver) return null;
    return { winner: board.isCheckmate() ? nextTurn : null, reason: board.isCheckmate() ? 'Checkmate' : 'Draw', ratingDelta: null };
  }, [board, boardOver, nextTurn, round.flagged]);

  const saveFinishedGame = useCallback(async () => {
    if (!result || !playerId || playerId !== round.playerId || !round.timing) return;
    setArchiveSave({ id: round.id });
    try {
      const { id } = await arenaApi.saveComputerGame({
        id: round.id, playerId, moves: board.history(), timeControl: round.timing.control, timedOut: round.flagged !== null,
      });
      setArchivedId(id);
    } catch (error) {
      setArchiveSave((current) => current?.id === round.id ? { id: round.id, error: errorMessage(error) } : current);
    }
  }, [board, result, round, playerId]);

  useEffect(() => { void saveFinishedGame(); }, [saveFinishedGame]);

  function time(color: Color) {
    if (round.flagged === color) return 0;
    if (!round.timing) return clockPresets[selected].initial;
    const remaining = round.timing.clocks[color];
    if (finished || color !== turn) return remaining;
    return Math.min(remaining, Math.max(0, round.timing.deadline - sampledAt));
  }

  return {
    board, result, thinking, time, play, round: round.id, activeControl: round.timing?.control,
    archivedId, archiveError: archiveSave?.id === round.id && round.playerId === playerId ? archiveSave.error : undefined,
    retryArchive: saveFinishedGame, reset: () => setRound(newRound()),
  };
}
