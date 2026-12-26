/**
 * What the network last told us, app-wide: offline, rate-limited, or down for
 * maintenance. The Supabase client's fetch reports here, so every call in the app
 * feeds it without each page checking status codes itself.
 */
import { useSyncExternalStore } from 'react';

export type Net = {
  offline: boolean;
  /** Something answered since the app opened, so there is a page to go on showing. */
  reached: boolean;
  /** Seconds to wait, from Retry-After, when the server said 429. */
  limited: number | null;
  /** Set while the server says 503; `until` from Retry-After when it gave one. */
  down: { until: Date | null } | null;
};

let net: Net = { offline: typeof navigator !== 'undefined' && !navigator.onLine, reached: false, limited: null, down: null };
const subs = new Set<() => void>();
const set = (patch: Partial<Net>) => {
  const next = { ...net, ...patch };
  if (next.offline === net.offline && next.reached === net.reached && next.limited === net.limited && next.down === net.down) return;
  net = next;
  subs.forEach(f => f());
};

export const markOnline = () => set({ offline: false, reached: true });
export const markOffline = () => set({ offline: true });
export const clearLimited = () => set({ limited: null });

/** Retry-After is either seconds or an HTTP date. */
export function retryAfter(v: string | null, now = Date.now()): number | null {
  if (!v) return null;
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(0, Math.round(n));
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.max(0, Math.round((t - now) / 1000));
}

let asking = 0;
/** How many questions to the database or auth are still waiting for an answer. */
export const inFlight = () => asking;

/** Wraps fetch for the Supabase client. Only the database and auth can put the whole
 *  app into maintenance; a search function having a bad minute must not. */
export function watchedFetch(base: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const core = /\/(rest|auth)\/v1\//.test(url);
    if (core) asking++;
    try {
      const r = await base(input, init);
      markOnline();
      const wait = retryAfter(r.headers.get('Retry-After'));
      if (r.status === 429 && core) set({ limited: wait ?? 30 });
      else if (r.status === 503 && core) set({ down: { until: wait == null ? null : new Date(Date.now() + wait * 1000) } });
      return r;
    } catch (e) {
      // a cancelled request says nothing about the connection, nor does a search function that crashed
      if ((core || navigator.onLine === false) && !(e instanceof DOMException && e.name === 'AbortError')) markOffline();
      throw e;
    } finally {
      if (core) asking--;
    }
  };
}

if (typeof window !== 'undefined') {
  addEventListener('online', markOnline);
  addEventListener('offline', markOffline);
}

export const netNow = () => net;
export const useNet = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), netNow);

/** 2, 4, 8, 16, then every 30 seconds, each ±20%. */
export const backoff = (attempt: number, r = Math.random()) => Math.round(Math.min(2 ** attempt, 30) * (0.8 + r * 0.4));
