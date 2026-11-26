import workerUrl from 'stockfish/bin/stockfish-19-lite-single.js?url&no-inline';
import wasmUrl from 'stockfish/bin/stockfish-19-lite-single.wasm?url&no-inline';
import type { EngineVariation } from '@/shared/types';

const RESPONSE_TIMEOUT_MS = 20_000;

/** Starts a single-threaded Stockfish worker and sends sequential UCI commands. */
export function createStockfish(signal: AbortSignal) {
  // Stockfish reads the WASM URL from the fragment, which lets Vite hash the files independently.
  const wasm = new URL(wasmUrl, document.baseURI).href;
  const worker = new Worker(`${workerUrl}#${encodeURIComponent(wasm)}`);

  function exchange<T>(command: string, receive: (line: string) => T | undefined): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      function cleanup() {
        window.clearTimeout(timeout);
        signal.removeEventListener('abort', aborted);
        worker.removeEventListener('error', failed);
        worker.removeEventListener('message', read);
      }

      function fail(error: unknown) {
        cleanup();
        reject(error);
      }

      function aborted() { fail(signal.reason); }
      function failed() { fail(new Error('Stockfish could not run in this browser.')); }
      function read({ data }: MessageEvent<string>) {
        if (typeof data !== 'string') return;
        for (const line of data.split('\n')) {
          try {
            if (line.startsWith('info string CRITICAL ERROR')) throw new Error('Stockfish could not analyze this position.');
            const result = receive(line.trim());
            if (result === undefined) continue;
            cleanup();
            resolve(result);
            return;
          } catch (error) {
            fail(error);
            return;
          }
        }
      }

      const timeout = window.setTimeout(() => fail(new Error('Stockfish took too long to respond. Try again.')), RESPONSE_TIMEOUT_MS);
      signal.addEventListener('abort', aborted, { once: true });
      worker.addEventListener('error', failed);
      worker.addEventListener('message', read);
      worker.postMessage(command);
    });
  }

  async function search(position: string, onlyMove?: string): Promise<EngineVariation> {
    const variations = new Map<string, EngineVariation>();
    signal.throwIfAborted();
    worker.postMessage(`position ${position}`);
    const bestMove = await exchange(`go depth 14 nodes 25000${onlyMove ? ` searchmoves ${onlyMove}` : ''}`, (line) => {
      // Bound scores are provisional and cannot reliably grade a move.
      const score = line.match(/^info depth \d+ .*?\bscore (cp|mate) (-?\d+) .*?\bpv (.+)$/);
      if (score && !/\b(?:lowerbound|upperbound)\b/.test(line)) {
        const [, kind, value, pv] = score;
        const moves = pv?.split(' ') ?? [];
        const move = moves[0];
        if (move) variations.set(move, { move, score: { kind: kind === 'mate' ? 'mate' : 'cp', value: Number(value) }, line: moves });
      }
      if (line.startsWith('bestmove ')) return line.split(' ')[1] ?? '';
    });
    const result = variations.get(bestMove);
    if (result) return result;
    // The node budget can expire after Stockfish changes its best move but before it gives an exact score.
    if (!onlyMove && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(bestMove)) return search(position, bestMove);
    throw new Error('Stockfish did not return a score for this position.');
  }

  return {
    async ready() {
      await exchange('uci', (line) => line === 'uciok' || undefined);
      worker.postMessage('ucinewgame');
      await exchange('isready', (line) => line === 'readyok' || undefined);
    },
    search,
    close() { worker.terminate(); },
  };
}
