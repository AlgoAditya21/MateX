import type { CoachingRequest } from '../../shared/index.ts';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const COACH_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'notes'],
  properties: {
    summary: { type: 'string' },
    notes: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['ply', 'text'],
      properties: { ply: { type: 'integer' }, text: { type: 'string' } },
    } },
  },
};

type Coaching = { summary: string; notes: Array<{ ply: number; text: string }> };
type CoachingResult = { coaching: Coaching | null } | { status: 429 | 502; error: string };

function parseCoaching(text: string, positions: CoachingRequest['positions']): Coaching {
  const result = JSON.parse(text);
  if (!result || typeof result.summary !== 'string' || !result.summary.trim() || !Array.isArray(result.notes)) {
    throw new Error('Invalid coaching response');
  }
  const notes = positions.map(({ ply }) => {
    const note = result.notes.find((entry: unknown) => entry && typeof entry === 'object' && 'ply' in entry && entry.ply === ply);
    if (typeof note?.text !== 'string' || !note.text.trim()) throw new Error('Missing coaching note');
    return { ply, text: note.text.trim().slice(0, 550) };
  });
  return { summary: result.summary.trim().slice(0, 550), notes };
}

/** Used by the coaching route to summarize Stockfish findings with the server's Groq credential. */
export function createGroqCoach(apiKey: string | undefined, fetchProvider = fetch) {
  const token = apiKey?.trim();
  let windowEndsAt = 0;
  let requestCount = 0;
  const requestsByIp = new Map<string, number>();

  return async function coach(input: CoachingRequest, clientIp: string, signal: AbortSignal): Promise<CoachingResult> {
    if (!token) return { coaching: null };
    const now = Date.now();
    if (now >= windowEndsAt) {
      windowEndsAt = now + 60_000;
      requestCount = 0;
      requestsByIp.clear();
    }
    const clientCount = requestsByIp.get(clientIp) ?? 0;
    if (clientCount >= 6 || requestCount >= 24) return { status: 429, error: 'Coaching request limit reached. Try again in a minute.' };
    requestsByIp.set(clientIp, clientCount + 1);
    requestCount++;

    try {
      const response = await fetchProvider(GROQ_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        body: JSON.stringify({
          model: 'openai/gpt-oss-20b',
          reasoning_effort: 'low',
          max_completion_tokens: 1_500,
          temperature: 0.2,
          response_format: { type: 'json_schema', json_schema: { name: 'game_coaching', strict: true, schema: COACH_SCHEMA } },
          messages: [
            { role: 'system', content: [
              'Coach a chess player using the supplied Stockfish findings. Give a short practice takeaway and one plain-text note per supplied ply, using the exact ply numbers.',
              'For each note compare the first move of playedLine with the first move of bestLine. Moves alternate between the player and opponent. If you cite a reply, name who can play it.',
              'A positive score favors the mover. A negative mate score means the opponent can force mate. Explain why the choice matters using only the supplied position and lines. If both first moves match, explain why it was a good decision.',
              'The app already displays grades and scores. Do not name grades, repeat numerical evaluations, invent moves, or generalize beyond these positions.',
              'Use at most two short sentences per note and one in the summary. Return just the requested JSON.',
            ].join(' ') },
            { role: 'user', content: JSON.stringify(input) },
          ],
        }),
      });
      if (response.status === 401 || response.status === 403) return { status: 502, error: 'Groq rejected the configured API key or model access.' };
      if (response.status === 429) return { status: 429, error: 'Groq’s request limit was reached. Try again shortly.' };
      if (!response.ok) throw new Error('Groq request failed');
      const body = await response.json();
      const text = body?.choices?.[0]?.message?.content;
      if (typeof text !== 'string') throw new Error('Missing coaching response');
      return { coaching: parseCoaching(text, input.positions) };
    } catch {
      return { status: 502, error: 'Groq coaching is temporarily unavailable. Try again shortly.' };
    }
  };
}
