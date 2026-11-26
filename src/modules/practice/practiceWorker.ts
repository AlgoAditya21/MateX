/// <reference lib="webworker" />
import { analyzePractice } from '@/modules/practice/practiceAnalysis';
import type { PracticeSource } from '@/shared/types';

const worker = self as unknown as DedicatedWorkerGlobalScope;
worker.onmessage = ({ data }: MessageEvent<PracticeSource>) => {
  try {
    worker.postMessage({ puzzles: analyzePractice(data) });
  } catch {
    worker.postMessage({ error: 'This game could not be analyzed.' });
  }
};
