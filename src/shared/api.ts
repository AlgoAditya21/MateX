import type { ArchivedGame, CoachingReport, CoachingRequest, ComputerGameSubmission, Player, ReportReason, SocialAction, SocialState } from '@/shared/types';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, options);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error : 'The arena is unavailable.';
    throw new Error(message);
  }
  return body as T;
}

function post<T>(path: string, body: object, signal?: AbortSignal) {
  return request<T>(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
}

/** HTTP endpoints for guest and registered sessions, standings, and social controls. */
export const arenaApi = {
  session: () => request<{ player: Player | null; needsUsername: boolean; googleEnabled: boolean }>('session'),
  createPlayer: (name: string) => post<{ player: Player }>('session', { name }),
  leaderboard: (by: 'rating' | 'wins') => request<{ players: Player[] }>(`leaderboard?by=${by}`),
  games: (signal: AbortSignal) => request<{ games: ArchivedGame[] }>('games', { signal }),
  saveComputerGame: (game: ComputerGameSubmission) => {
    const body = JSON.stringify(game);
    return request<{ id: string }>('games/computer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: body.length < 60_000,
    });
  },
  coachGame: (findings: CoachingRequest, signal: AbortSignal) => post<{ coaching: CoachingReport | null }>('analysis/coach', findings, signal),
  login: (email: string, password: string) => post<{ player: Player }>('auth/login', { email, password }),
  register: (username: string, email: string, password: string) => post<{ player: Player }>('auth/register', { username, email, password }),
  claimProfile: (username: string) => post<{ player: Player }>('auth/google/finish', { username }),
  logout: () => post<{ ok: true }>('auth/logout', {}),
  googleUrl: '/api/auth/google',
  social: (signal: AbortSignal) => request<SocialState>('social', { signal }),
  updateSocial: (action: SocialAction) => post<SocialState>('social', action),
  report: (target: string, reason: ReportReason, details: string) =>
    post<{ reportId: string }>('social', { action: 'report', target, reason, details }),
};
