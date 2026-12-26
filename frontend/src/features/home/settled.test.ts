// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchedFetch } from '@/lib/netStatus';
import { grow, whenSettled } from './settled';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('waits for the answer, and for the question that answer leads to', async () => {
  const answers: (() => void)[] = [];
  const ask = watchedFetch(() => new Promise(r => { answers.push(() => r(new Response('{}'))); }));
  const done = vi.fn();
  const first = ask('https://x/rest/v1/a');
  whenSettled(done);
  await vi.advanceTimersByTimeAsync(1000);
  answers[0]();
  await first;
  await vi.advanceTimersByTimeAsync(100);
  const second = ask('https://x/rest/v1/b');
  await vi.advanceTimersByTimeAsync(1000);
  expect(done).not.toHaveBeenCalled();
  answers[1]();
  await second;
  await vi.advanceTimersByTimeAsync(400);
  expect(done).toHaveBeenCalledTimes(1);
});

it('a failed question or a slow search function does not hold it up', async () => {
  const done = vi.fn();
  await watchedFetch(async () => { throw new TypeError('no network'); })('https://x/rest/v1/a').catch(() => {});
  void watchedFetch(() => new Promise(() => {}))('https://x/functions/v1/discover-pull');
  whenSettled(done);
  await vi.advanceTimersByTimeAsync(400);
  expect(done).toHaveBeenCalledTimes(1);
});

it('grows the loader evenly, never arrives before the page has, and then does', () => {
  let box = { at: 0, speed: 0 };
  const at: number[] = [];
  for (let i = 0; i < 480; i++) at.push((box = grow(box, 1 / 60, false)).at);
  // between half a second and two, every half second adds about the same
  const steps = [30, 60, 90].map(i => at[i + 30] - at[i]);
  expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(0.02);
  expect(at.at(-1)).toBeLessThan(1);
  for (let i = 0; i < 90; i++) box = grow(box, 1 / 60, true);
  expect(box.at).toBe(1);
});
