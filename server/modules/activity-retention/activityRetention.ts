import { activityCutoff } from '../../shared/index.ts';

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 500;
type ExpireActivity = (cutoff: Date, batchSize: number) => Promise<void>;

/** Used by the main store to expire game and sign-in records at startup and every five minutes. */
export function startActivityCleanup(...jobs: ExpireActivity[]) {
  let pending: Promise<void> | undefined;
  function run() {
    if (pending) return;
    const cutoff = activityCutoff();
    pending = Promise.allSettled(jobs.map((expire) => expire(cutoff, CLEANUP_BATCH_SIZE)))
      .then((results) => {
        for (const result of results) {
          if (result.status === 'rejected') console.error('Could not remove expired activity', result.reason);
        }
      }).finally(() => { pending = undefined; });
  }
  run();
  const timer = setInterval(run, CLEANUP_INTERVAL_MS);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await pending;
  };
}
