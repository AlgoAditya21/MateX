//----------------- ACTIVITY RETENTION ------------

/** Returns the cutoff for the rolling seven-day activity window, measured in elapsed hours. */
export function activityCutoff() {
  return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
}
