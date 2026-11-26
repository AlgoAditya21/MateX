const timeControls = {
  bullet: { id: 'bullet', initial: 60_000, increment: 0 },
  blitz: { id: 'blitz', initial: 300_000, increment: 0 },
  rapid: { id: 'rapid', initial: 600_000, increment: 5000 },
  '10min': { id: '10min', initial: 600_000, increment: 0 },
  '15min': { id: '15min', initial: 900_000, increment: 0 },
  '20min': { id: '20min', initial: 1_200_000, increment: 0 },
} as const;

/** Used by the arena when a new game request omits its clock. */
export const defaultTimeControl = timeControls['10min'];

/** Used by the arena to validate controls from the queue and invite commands. */
export function findTimeControl(value: unknown) {
  if (value === undefined) return defaultTimeControl;
  if (typeof value !== 'string' || !Object.hasOwn(timeControls, value)) return null;
  return timeControls[value as keyof typeof timeControls];
}
