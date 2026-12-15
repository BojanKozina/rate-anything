/**
 * The Dev Console's calls. Every dev_* function checks the dev role in the database,
 * so a non-dev calling these gets an error, never data.
 */
import { supabase } from '@/lib/supabaseClient';
import type { BannerTone } from '@/lib/appStatus';
import type { MediaType } from '@/features/library/api';

export type Settings = {
  maintenance: boolean; maintenance_msg: string; min_version: string;
  banner_on: boolean; banner_tone: BannerTone; banner_text: string;
};
export type Stats = { users: number; users_week: number; shelf_items: number; shelves: number; reviews: number; reviews_week: number };
export type UserRow = {
  id: string; username: string; avatar: string | null; color: string | null; joined: string;
  email: string; shelf_items: number; suspended: boolean; dev: boolean;
};
export type UserDetail = {
  id: string; username: string; bio: string | null; avatar: string | null; color: string | null;
  visibility: string; email: string; joined: string; last_active: string | null; devices: number; dev: boolean;
  suspended: { at: string; reason: string } | null;
  ratings: number; shelf_items: number; friends: number;
  favourites: { title: string; type: MediaType }[];
  shelves: { name: string; private: boolean; items: number }[];
  reviews: { id: number; title: string; type: MediaType; rating: number; headline?: string | null; body: string | null; at: string }[];
  reports: { reason: string; status: string; at: string }[];
};
export type Review = {
  id: number; user_id: string; username: string; color: string | null; avatar: string | null; visibility: string;
  /** `title` is the game, film or book; `headline` is the review's own title. Either text can be empty. */
  title: string; type: MediaType; year: number | null; rating: number; headline?: string | null; body: string | null;
  spoiler: boolean; at: string; reports: number;
  /** Suspended once and reposted: a second suspension keeps it down for good. */
  reposted?: boolean;
  /** One entry per report, by its reason key. Missing when the review came from an account panel. */
  report_reasons?: string[];
};

/** What a dev can give as the reason. The key is also what reports are counted under. */
export const REASONS = [
  ['spoiler', 'Spoilers without a warning'],
  ['harass', 'Harassment or hate'],
  ['spam', 'Spam'],
  ['illegal', 'Illegal content'],
  ['copyright', 'Copyright'],
  ['impersonation', 'Pretending to be someone else'],
  ['guidelines', 'Breaking the community guidelines']
] as const;
export type ReasonKey = (typeof REASONS)[number][0];
export const REASON_LABEL = Object.fromEntries(REASONS) as Record<ReasonKey, string>;

/** Reports use their own reasons; profile and other reports count as the general one. */
export function reportCounts(reasons: readonly string[]): Partial<Record<ReasonKey, number>> {
  const out: Partial<Record<ReasonKey, number>> = {};
  for (const r of reasons) {
    const k: ReasonKey = r === 'spoiler' || r === 'harass' || r === 'spam' ? r : 'guidelines';
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** The most reported reason, or the general one when there are no reports. */
export function topReason(counts: Partial<Record<ReasonKey, number>>): ReasonKey {
  let best: ReasonKey = 'guidelines', n = 0;
  for (const [k] of REASONS) if ((counts[k] ?? 0) > n) { best = k; n = counts[k]!; }
  return best;
}

export const VERSION_RE = /^\d+\.\d+\.\d+$/;

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export const fetchSettings = () => call<Settings>('dev_settings');
export const saveSettings = (s: Settings) => call<void>('dev_save_settings', {
  p_maintenance: s.maintenance, p_message: s.maintenance_msg, p_min_version: s.min_version,
  p_banner_on: s.banner_on, p_banner_tone: s.banner_tone, p_banner_text: s.banner_text
});
export const fetchStats = () => call<Stats>('dev_stats');
export const findUsers = (q: string) => call<UserRow[]>('dev_find_users', { q });
export const fetchUser = (uid: string) => call<UserDetail | null>('dev_user', { uid });
export const fetchReviews = () => call<Review[]>('dev_reviews', { lim: 40 });
export const resetProfile = (uid: string) => call<void>('dev_reset_profile', { uid });
export const suspend = (uid: string, why: string, note: string) => call<void>('dev_suspend', { uid, why, note });
export const unsuspend = (uid: string) => call<void>('dev_unsuspend', { uid });
export const removeReview = (rid: number, why: string, note: string) => call<void>('dev_remove_review', { rid, why, note });
/** Gone for good: no notice to the author, no undo. The log keeps a copy. */
export const deleteReview = (rid: number) => call<void>('dev_delete_review', { rid });
export const restoreReview = (rid: number) => call<void>('dev_restore_review', { rid });

export const PROVIDERS = [
  { name: 'IGDB', type: 'game', fn: 'igdb-search', host: 'api.igdb.com' },
  { name: 'TMDB', type: 'movie', fn: 'tmdb-search', host: 'api.themoviedb.org' },
  { name: 'Hardcover', type: 'book', fn: 'hardcover-search', host: 'api.hardcover.app' }
] as const;

export type Ping = { ok: boolean; ms: number; text: string };
// the design said 1000 ms, but a full IGDB or Hardcover search takes about 1.6 s when healthy
export const PING_TIMEOUT = 5000;

/**
 * One real search through our Edge Function, so it times the whole path a user's
 * search takes: our server, then the provider. A cold function can be slow on the
 * first ping after a quiet spell.
 */
export async function ping(fn: string): Promise<Ping> {
  const t0 = performance.now();
  const timeout = new Promise<'timeout'>(r => setTimeout(() => r('timeout'), PING_TIMEOUT));
  const res = await Promise.race([supabase.functions.invoke(fn, { body: { query: 'the' } }), timeout]);
  const ms = Math.round(performance.now() - t0);
  if (res === 'timeout') return { ok: false, ms, text: `Timed out after ${PING_TIMEOUT} ms` };
  if (res.error) {
    const status = (res.error as { context?: { status?: number } }).context?.status;
    return { ok: false, ms, text: status ? `${status} · ${ms} ms` : 'Unreachable' };
  }
  return { ok: true, ms, text: `200 OK · ${ms} ms` };
}

/** "Just now", "12 min ago", "3 h ago", "2 d ago", then the date. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** 4.5 → "★★★★½". */
export const stars = (r: number) => '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '');
