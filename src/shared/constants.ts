import type { TimeControl } from '@/shared/types';

//----------------- MATCH CLOCK PRESETS ------------

/** Display names and initial clock values for the arena and game archive. */
export const clockPresets = {
  bullet: { label: 'Bullet · 1 min', initial: 60_000 },
  blitz: { label: '5 minutes', initial: 300_000 },
  rapid: { label: 'Rapid · 10 + 5', initial: 600_000 },
  '10min': { label: '10 minutes', initial: 600_000 },
  '15min': { label: '15 minutes', initial: 900_000 },
  '20min': { label: '20 minutes', initial: 1_200_000 },
} satisfies Record<TimeControl, { label: string; initial: number }>;

/** Offered for new games. Legacy controls remain in the registry for saved matches and older clients. */
export const matchTimers = ['blitz', '10min', '15min', '20min'] as const;

/** Initial selection for computer games, matchmaking, challenges, and invite creation. */
export const defaultMatchTimer = '10min';
