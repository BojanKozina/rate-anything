/** Asking IGDB, TMDB and Hardcover: none of them may keep a function waiting for good, and
 *  "too many requests" has to reach the app as that, so it waits instead of asking again. */
const PATIENCE = 12_000;

/** fetch that gives up. */
export const timed = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(PATIENCE) });

export class Busy extends Error {
  readonly seconds: number;
  constructor(seconds: number) {
    super('Too many requests just now. Try again in a minute.');
    this.seconds = seconds;
  }
}

/** `timed`, for a caller with nothing to show without the answer. */
export async function ask(url: string, init?: RequestInit) {
  const res = await timed(url, init);
  if (res.status === 429) throw new Busy(Math.min(Math.max(Math.ceil(Number(res.headers.get('Retry-After'))) || 20, 1), 120));
  return res;
}

/** What the app gets when it went wrong. */
export function refusal(err: unknown, cors: Record<string, string>) {
  const wait: Record<string, string> = err instanceof Busy ? { 'Retry-After': String(err.seconds) } : {};
  const late = err instanceof Error && err.name === 'TimeoutError';
  return new Response(JSON.stringify({ error: late ? 'It took too long to answer.' : String(err instanceof Error ? err.message : err) }), {
    status: err instanceof Busy ? 429 : late ? 504 : 500,
    headers: { ...cors, ...wait, 'Content-Type': 'application/json' }
  });
}
