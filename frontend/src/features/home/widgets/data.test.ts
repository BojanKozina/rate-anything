/**
 * The freshness window, which is the whole reason arriving at the home is cheap.
 *
 * What matters is that the window is keyed per question and that signing out
 * really does forget.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const rpc = vi.fn(async () => ({ data: [], error: null }));
/** One theme per title, handed out a thousand rows at a time as the real one does. */
const asked: number[] = [];
const from = () => {
  let ids: number[] = [];
  const q = {
    select: () => q,
    order: () => q,
    in: (_: string, v: number[]) => (asked.push((ids = v).length), q),
    range: async (a: number, b: number) => ({ data: ids.flatMap(id => Array.from({ length: 6 }, (_, n) => ({ media_id: id, themes: { name: `t${n}` } }))).slice(a, Math.min(b, a + 999) + 1), error: null })
  };
  return q;
};
vi.mock('@/lib/supabaseClient', () => ({ supabase: { rpc: (..._args: unknown[]) => rpc(), from: () => from() } }));

let who = 'me';
vi.mock('@/features/library/api', async real => ({ ...(await real<object>()), libraryOwner: () => who }));
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k)
});

const { cachedRemote, clearWidgetCache, fetchHotTakes, fetchThemes, fetchPicks, fetchTwins, forgetCommunity, forgetTwins, picksKey, takesKey, twinsKey } = await import('./data');

beforeEach(() => {
  clearWidgetCache();
  rpc.mockClear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it('asks once, then answers from what it already knows', async () => {
  const first = await fetchHotTakes('game');
  const second = await fetchHotTakes('game');
  expect(rpc).toHaveBeenCalledTimes(1);
  // the same array, not a copy: the tiles memo on it and must not rebuild
  expect(second).toBe(first);
});

it('reads every theme of a big shelf, past the thousand rows one answer holds', async () => {
  const got = await fetchThemes(Array.from({ length: 450 }, (_, i) => i + 1));
  expect(got.size).toBe(450);
  expect([...got.values()].every(t => t.length === 6)).toBe(true);
  expect(Math.max(...asked)).toBeLessThanOrEqual(200);
});

it('keeps each question apart', async () => {
  await fetchHotTakes('game');
  await fetchHotTakes('movie');
  await fetchTwins('game');
  expect(rpc).toHaveBeenCalledTimes(3);
});

it('asks again once the answer is old enough to have moved elsewhere', async () => {
  await fetchHotTakes('game');
  vi.advanceTimersByTime(61_000);
  await fetchHotTakes('game');
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('still paints a stale answer while fetching a new one', async () => {
  const first = await fetchHotTakes('game');
  vi.advanceTimersByTime(61_000);
  // the tile seeds from here, so the old answer has to outlive the window
  expect(cachedRemote(takesKey('game'))).toBe(first);
});

it('keeps the last twin up through a rating and a restart, but never for someone else', async () => {
  await fetchTwins('game');
  forgetCommunity();
  expect(cachedRemote(twinsKey('game'))).toEqual([]); // still there to paint
  await fetchTwins('game');
  expect(rpc).toHaveBeenCalledTimes(2); // but asked again

  vi.resetModules(); // a new start: only what was stored is left
  const again = await import('./data');
  expect(again.cachedRemote(twinsKey('game'))).toEqual([]);
  who = 'other';
  expect(again.cachedRemote(twinsKey('game'))).toBeNull();
  who = 'me';
  forgetTwins();
  expect(cachedRemote(twinsKey('game'))).toBeNull();
});

it('keeps picks between starts, until something is rated or shelved', async () => {
  await fetchPicks(1, 'all');
  vi.resetModules();
  const again = await import('./data');
  expect(again.cachedRemote(picksKey(1, 'all'))).toEqual([]);
  again.forgetCommunity();
  expect(again.cachedRemote(picksKey(1, 'all'))).toBeNull();
});

it('forgets everything when the session ends', async () => {
  await fetchHotTakes('game');
  clearWidgetCache();
  expect(cachedRemote(takesKey('game'))).toBeNull();
  await fetchHotTakes('game');
  expect(rpc).toHaveBeenCalledTimes(2);
});
