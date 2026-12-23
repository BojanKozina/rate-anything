import { describe, expect, it } from 'vitest';
import { backoff, markOffline, netNow, retryAfter, watchedFetch } from './netStatus';

describe('retryAfter', () => {
  it('reads seconds and HTTP dates, and ignores junk', () => {
    expect(retryAfter('12')).toBe(12);
    expect(retryAfter(new Date(1_000_000 + 30_000).toUTCString(), 1_000_000)).toBe(30);
    expect(retryAfter('soon')).toBeNull();
    expect(retryAfter(null)).toBeNull();
  });
});

describe('backoff', () => {
  it('doubles to 30 and stays there, within ±20%', () => {
    expect([1, 2, 3, 4, 5, 9].map(a => backoff(a, 0.5))).toEqual([2, 4, 8, 16, 30, 30]);
    expect(backoff(5, 0)).toBe(24);
    expect(backoff(5, 1)).toBe(36);
  });
});

describe('reached', () => {
  it('stays true once anything answered, through going offline', async () => {
    const seen: boolean[] = [];
    await expect(watchedFetch(async () => { throw new TypeError('no network'); })('https://x/rest/v1/a')).rejects.toThrow();
    seen.push(netNow().reached);
    await watchedFetch(async () => new Response('{}'))('https://x/rest/v1/a');
    seen.push(netNow().reached);
    markOffline();
    seen.push(netNow().reached);
    expect(seen).toEqual([false, true, true]);
    expect(netNow().offline).toBe(true);
  });
});
