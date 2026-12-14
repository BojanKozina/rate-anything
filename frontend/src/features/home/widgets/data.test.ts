/**
 * The freshness window, which is the whole reason arriving at the home is cheap.
 *
 * What matters is that the window is keyed per question and that signing out
 * really does forget.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const rpc = vi.fn(async () => ({ data: [], error: null }));
vi.mock('@/lib/supabaseClient', () => ({ supabase: { rpc: (..._args: unknown[]) => rpc() } }));

const { cachedRemote, clearWidgetCache, fetchHotTakes, fetchTwins, takesKey } = await import('./data');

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

it('forgets everything when the session ends', async () => {
  await fetchHotTakes('game');
  clearWidgetCache();
  expect(cachedRemote(takesKey('game'))).toBeNull();
  await fetchHotTakes('game');
  expect(rpc).toHaveBeenCalledTimes(2);
});
