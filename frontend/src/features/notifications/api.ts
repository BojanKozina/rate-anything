/**
 * The three reads behind the page, and the small writes behind the buttons.
 *
 * Nothing here fetches a notifications table, because there isn't one: friend_news
 * and friend_highlights ask the questions, your own shelf answers the streak, and
 * notification_seen remembers only what you have read or dismissed.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { FRESH_MS, cachedLibrary, fetchLibrary, libraryOwner } from '@/features/library/api';
import { ALL_ON, badgeCount, keyOf, removedBecause, removedNext, requestMeta, stars, streakNotes, yourSide } from './data';
import type { Note, Person, Prefs } from './data';
import type { LibraryItem } from '@/features/library/api';
import type { MediaType } from '@/features/library/labels';

export type Feed = { me: string; notes: Note[]; prefs: Prefs };

type NewsRow = {
  kind: string;
  who: string;
  username: string;
  profile_image_url: string | null;
  avatar_color: string | null;
  happened: string;
  mutual: number | null;
  taste: number | null;
};

type HighlightRow = {
  who: string;
  username: string;
  profile_image_url: string | null;
  avatar_color: string | null;
  media_id: number;
  title: string;
  kind: MediaType;
  cover: string | null;
  theirs: number | null;
  picked: boolean;
  happened: string;
};

type SeenRow = { key: string; read_at: string | null; dismissed_at: string | null };
type RemovedRow = { review_id: number; at: string; reason: string; note: string | null; media_id: number; title: string; kind: MediaType; can_repost?: boolean };

const who = (r: { who: string; username: string; profile_image_url: string | null; avatar_color: string | null }): Person => ({
  id: r.who,
  username: r.username,
  avatar: r.profile_image_url,
  colour: r.avatar_color
});

/**
 * The whole feed, cached on the same one-minute window the rest of the app uses, so
 * the dock badge on every screen costs one read rather than one per arrival.
 */
let kept: { who: string; at: number; value: Feed } | null = null;
export const cachedFeed = () => kept?.value ?? null;
export const clearFeedCache = () => {
  kept = null;
  // the dock's badge lives outside this page; tell it to ask again
  window.dispatchEvent(new Event(FEED_CHANGED));
};
const FEED_CHANGED = 'ra-feed-changed';
/** A fresh feed arrived (from the panel or anywhere): the badge counts exactly that. */
const FEED_LOADED = 'ra-feed-loaded';

export async function fetchFeed(force = false): Promise<Feed> {
  const me = (await supabase.auth.getSession()).data.session?.user.id ?? '';
  if (!force && kept?.who === me && Date.now() - kept.at < FRESH_MS) return kept.value;
  // every dock badge asks at once; share one round of five queries between them
  if (!force && feedInFlight?.who === me) return feedInFlight.feed;
  const feed = askFeed(me);
  feedInFlight = { who: me, feed };
  try {
    return await feed;
  } finally {
    if (feedInFlight?.feed === feed) feedInFlight = null;
  }
}
let feedInFlight: { who: string; feed: Promise<Feed> } | null = null;

async function askFeed(me: string): Promise<Feed> {
  const [news, highlights, seen, profile, items, removed] = await Promise.all([
    supabase.rpc('friend_news'),
    supabase.rpc('friend_highlights'),
    supabase.from('notification_seen').select('key, read_at, dismissed_at').eq('user_id', me),
    supabase.rpc('my_settings').maybeSingle<{ notification_prefs: Partial<Prefs> | null }>(),
    libraryOwner() === me && cachedLibrary().length ? cachedLibrary() : fetchLibrary(me),
    supabase.rpc('my_removed_reviews')
  ]);
  if (news.error) throw news.error;
  if (highlights.error) throw highlights.error;
  if (seen.error) throw seen.error;

  const state = new Map((seen.data ?? []).map((r: SeenRow) => [r.key, r]));
  const mine = new Map(items.map((i: LibraryItem) => [i.mediaId, i]));
  const prefs: Prefs = { ...ALL_ON, ...((profile.data?.notification_prefs as Partial<Prefs>) ?? {}) };
  const now = new Date();

  const notes: Note[] = [];
  const add = (n: Note) => {
    const s = state.get(n.key);
    // dismissed is final: those never come back
    if (s?.dismissed_at || prefs.paused) return;
    notes.push({ ...n, read: !!s?.read_at });
  };

  for (const r of (news.data ?? []) as NewsRow[]) {
    if (r.kind === 'request') {
      if (!prefs.requests) continue;
      add({
        key: keyOf.request(r.who),
        kind: 'request',
        tab: 'requests',
        at: r.happened,
        who: who(r),
        media: null,
        lead: r.username,
        rest: ' wants to be friends.',
        meta: requestMeta(r.mutual ?? 0, r.taste, r.happened, now),
        read: false
      });
    } else {
      if (!prefs.requests) continue;
      add({
        key: keyOf.accepted(r.who),
        kind: 'accepted',
        tab: 'requests',
        at: r.happened,
        who: who(r),
        media: null,
        lead: r.username,
        rest: ' accepted your friend request.',
        pill: 'View profile',
        read: false
      });
    }
  }

  if (prefs.ratings) {
    for (const r of (highlights.data ?? []) as HighlightRow[]) {
      const yours = yourSide(mine.get(r.media_id), r.theirs === null ? null : Number(r.theirs));
      add({
        key: r.picked ? keyOf.picked(r.who, r.media_id) : keyOf.rated(r.who, r.media_id),
        kind: r.picked ? 'picked' : 'rated',
        tab: 'activity',
        at: r.happened,
        who: who(r),
        media: { id: r.media_id, title: r.title, type: r.kind, cover: r.cover },
        lead: r.username,
        rest: r.picked
          ? ` added ${r.title} to their Top 4.${yours}`
          : ` rated ${r.title} ★ ${stars(Number(r.theirs ?? 0))}.${yours}`,
        read: false
      });
    }
  }

  if (prefs.streak) for (const n of streakNotes(items, now)) add(n);

  // a removed review is always told, paused or not: only dismissing hides it.
  // An error just means the database is older than this feature.
  for (const r of (removed.error ? [] : removed.data ?? []) as RemovedRow[]) {
    const key = keyOf.removed(r.review_id, r.at);
    const s = state.get(key);
    if (s?.dismissed_at) continue;
    notes.push({
      key,
      kind: 'removed',
      tab: 'activity',
      at: r.at,
      who: null,
      media: { id: r.media_id, title: r.title, type: r.kind, cover: null },
      lead: `Your review of ${r.title} was suspended`,
      rest: ` because ${removedBecause(r.reason)}.`,
      removed: { note: r.note, next: removedNext(r.reason, r.can_repost !== false), canRepost: r.can_repost !== false },
      read: !!s?.read_at
    });
  }

  notes.sort((a, b) => b.at.localeCompare(a.at));
  const value: Feed = { me, notes, prefs };
  kept = { who: me, at: Date.now(), value };
  window.dispatchEvent(new CustomEvent<Feed>(FEED_LOADED, { detail: value }));
  return value;
}

// -------------------------------------------------------------------- the writes

/** Read and dismissed are the same upsert; only the column differs. */
async function mark(me: string, keys: readonly string[], patch: { read_at?: string | null; dismissed_at?: string | null }) {
  if (!keys.length) return;
  const { error } = await supabase
    .from('notification_seen')
    .upsert(keys.map(key => ({ user_id: me, key, ...patch })), { onConflict: 'user_id,key' });
  if (error) throw error;
}

export const markRead = (me: string, keys: readonly string[]) =>
  mark(me, keys, { read_at: new Date().toISOString() });
export const dismiss = (me: string, key: string) =>
  mark(me, [key], { dismissed_at: new Date().toISOString() });
export const restore = (me: string, key: string) => mark(me, [key], { dismissed_at: null });
export const dismissAll = (me: string, keys: readonly string[]) =>
  mark(me, keys, { dismissed_at: new Date().toISOString() });
export const restoreAll = (me: string, keys: readonly string[]) => mark(me, keys, { dismissed_at: null });

export async function savePrefs(me: string, prefs: Prefs) {
  const { error } = await supabase.from('profiles').update({ notification_prefs: prefs }).eq('id', me);
  if (error) throw error;
  if (kept) kept = { ...kept, value: { ...kept.value, prefs } };
}

/**
 * What the dock's bell shows, on whatever screen the dock is on.
 *
 * One read per minute at most, shared with the page itself through the same cache,
 * so carrying the badge around the app costs nothing after the first look.
 */
export function useBadge(): number {
  const [n, setN] = useState(() => badgeCount(cachedFeed()?.notes ?? []));
  useEffect(() => {
    let alive = true;
    const ask = () =>
      fetchFeed()
        .then(f => alive && setN(badgeCount(f.notes)))
        .catch(() => {}); // a badge that cannot load is a missing number, not an error
    // the panel force-loads its own copy; without this the bell kept counting an older one
    const loaded = (e: Event) => alive && setN(badgeCount((e as CustomEvent<Feed>).detail.notes));
    void ask();
    window.addEventListener(FEED_CHANGED, ask);
    window.addEventListener(FEED_LOADED, loaded);
    return () => {
      alive = false;
      window.removeEventListener(FEED_CHANGED, ask);
      window.removeEventListener(FEED_LOADED, loaded);
    };
  }, []);
  return n;
}
