import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeGame } from '@/modules/review/utils/analyzeGame';
import { createStockfish } from '@/modules/review/utils/stockfish';
import type { GameAnalysisState } from '@/shared/types';
import { errorMessage } from '@/shared/utils';

/** Runs Stockfish on demand and releases the worker when leaving or changing games. */
export function useGameAnalysis(pgn: string, autoAnalyze: boolean) {
  // Keep each run's progress and result together so the UI cannot mix moves from different runs.
  const [analysis, setAnalysis] = useState<GameAnalysisState>({ status: 'idle' });
  const activeRun = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    activeRun.current?.abort();
    activeRun.current = null;
  }, []);

  const start = useCallback(async () => {
    if (activeRun.current) return;
    const controller = new AbortController();
    activeRun.current = controller;
    setAnalysis({ status: 'running', completed: 0 });
    let engine: ReturnType<typeof createStockfish> | undefined;
    try {
      engine = createStockfish(controller.signal);
      await engine.ready();
      const moves = await analyzeGame(pgn, engine.search, (completed) => {
        if (!controller.signal.aborted) setAnalysis({ status: 'running', completed });
      });
      if (!controller.signal.aborted) setAnalysis({ status: 'complete', moves });
    } catch (error) {
      if (!controller.signal.aborted) setAnalysis({ status: 'error', message: errorMessage(error) });
    } finally {
      engine?.close();
      if (activeRun.current === controller) activeRun.current = null;
    }
  }, [pgn]);

  useEffect(() => {
    if (autoAnalyze) void start();
    return stop;
  }, [autoAnalyze, start, stop]);

  function cancel() {
    stop();
    setAnalysis({ status: 'idle' });
  }

  return { analysis, start, cancel };
}
