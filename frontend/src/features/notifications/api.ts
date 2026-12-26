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
import { installed, itemsOf } from '@/features/addons/store';
import { fetchNews } from '@/features/addons/share';
import { mutedIds } from '@/features/profile/safety';
import { ALL_ON, addonNotes, badgeCount, keyOf, names, outNotes, removedBecause, removedNext, requestMeta, stars, streakNotes, yourSide } from './data';
import type { Note, Person, Prefs } from './data';
import type { LibraryItem } from '@/features/library/api';
import type { MediaType } from '@/features/library/labels';

export type Feed = { me: string; notes: Note[]; prefs: Prefs };

type NotifRow = {
  id: number;
  kind: 'request' | 'accepted' | 'rated' | 'picked' | 'left' | 'liked';
  actor_id: string | null;
  media_id: number | null;
  rating: number | null;
  read_at: string | null;
  dismissed_at: string | null;
  created_at: string;
};

type ActorRow = {
  id: string;
  username: string;
  profile_image_url: string | null;
  avatar_color: string | null;
};

type MediaRow = { id: number; name: string; media_type: MediaType };
type CoverRow = { media_id: number; path: string };

type SeenRow = { key: string; read_at: string | null; dismissed_at: string | null };
type RemovedRow = { review_id: number; at: string; reason: string; note: string | null; media_id: number; title: string; kind: MediaType; can_repost?: boolean };

const who = (id: string, r?: ActorRow): Person => ({
  id,
  username: r?.username ?? 'Someone',
  avatar: r?.profile_image_url ?? null,
  colour: r?.avatar_color ?? null
});

/** Maps client note keys to the rows of `public.notifications` that markRead/dismiss/restore write to; likes of one review share a key. */
const notifIdByKey = new Map<string, number[]>();
let notifIdOwner = '';

/**
 * The whole feed, cached on the same one-minute window the rest of the app uses, so
 * the dock badge on every screen costs one read rather than one per arrival.
 */
let kept: { who: string; at: number; value: Feed } | null = null;
export const cachedFeed = () => kept?.value ?? null;
export const clearFeedCache = () => {
  kept = null;
  feedInFlight = null;
  // the dock's badge lives outside this page; tell it to ask again
  window.dispatchEvent(new Event(FEED_CHANGED));
};
export const FEED_CHANGED = 'ra-feed-changed';
/** A fresh feed arrived (from the panel or anywhere): the badge counts exactly that. */
const FEED_LOADED = 'ra-feed-loaded';

export async function fetchFeed(force = false): Promise<Feed> {
  const me = (await supabase.auth.getSession()).data.session?.user.id ?? '';
  if (!me) return { me: '', notes: [], prefs: ALL_ON };
  if (!force && kept?.who === me && Date.now() - kept.at < FRESH_MS) return kept.value;
  // every dock badge asks at once; share one round of five queries between them
  if (feedInFlight?.who === me) return feedInFlight.feed;
  const feed = askFeed(me);
  feedInFlight = { who: me, feed };
  try {
    const value = await feed;
    // forgotten while it was on its way (signed out, or something changed): shown, not kept
    if (feedInFlight?.feed === feed) kept = { who: me, at: Date.now(), value };
    return value;
  } finally {
    if (feedInFlight?.feed === feed) feedInFlight = null;
  }
}
let feedInFlight: { who: string; feed: Promise<Feed> } | null = null;

async function askFeed(me: string): Promise<Feed> {
  if (notifIdOwner !== me) {
    notifIdByKey.clear();
    notifIdOwner = me;
  }
  const [notifRes, seen, profile, items, removed, muted] = await Promise.all([
    supabase
      .from('notifications')
      .select('id, kind, actor_id, media_id, rating, read_at, dismissed_at, created_at')
      .eq('user_id', me)
      .is('dismissed_at', null)
      .order('created_at', { ascending: false })
      .limit(80),
    supabase.from('notification_seen').select('key, read_at, dismissed_at').eq('user_id', me),
    supabase.rpc('my_settings').maybeSingle<{ notification_prefs: Partial<Prefs> | null }>(),
    libraryOwner() === me && cachedLibrary().length ? cachedLibrary() : fetchLibrary(me),
    supabase.rpc('my_removed_reviews'),
    mutedIds()
  ]);
  if (notifRes.error) throw notifRes.error;
  if (seen.error) throw seen.error;

  // muting also hides what they did before it; a friend request still needs its answer
  const rows = ((notifRes.data ?? []) as NotifRow[]).filter(r => r.kind === 'request' || !muted.has(r.actor_id ?? ''));
  const actorIds = [...new Set(rows.map(r => r.actor_id).filter((x): x is string => Boolean(x)))];
  const mediaIds = [...new Set(rows.map(r => r.media_id).filter((x): x is number => x !== null))];

  const [actorsRes, mediaRes, coversRes] = await Promise.all([
    actorIds.length
      ? supabase.from('profiles').select('id, username, profile_image_url, avatar_color').in('id', actorIds)
      : Promise.resolve({ data: [] as ActorRow[], error: null }),
    mediaIds.length
      ? supabase.from('media').select('id, name, media_type').in('id', mediaIds)
      : Promise.resolve({ data: [] as MediaRow[], error: null }),
    mediaIds.length
      ? supabase.from('media_assets').select('media_id, path').in('media_id', mediaIds).eq('asset_type', 'cover')
      : Promise.resolve({ data: [] as CoverRow[], error: null })
  ]);
  if (actorsRes.error) throw actorsRes.error;
  if (mediaRes.error) throw mediaRes.error;
  if (coversRes.error) throw coversRes.error;

  const actors = new Map(((actorsRes.data ?? []) as ActorRow[]).map(a => [a.id, a]));
  const mediaMap = new Map(((mediaRes.data ?? []) as MediaRow[]).map(m => [m.id, m]));
  const coverMap = new Map<number, string>();
  for (const c of (coversRes.data ?? []) as CoverRow[]) {
    if (!coverMap.has(c.media_id)) coverMap.set(c.media_id, c.path);
  }

  const state = new Map((seen.data ?? []).map((r: SeenRow) => [r.key, r]));
  const mine = new Map(items.map((i: LibraryItem) => [i.mediaId, i]));
  const prefs: Prefs = { ...ALL_ON, ...((profile.data?.notification_prefs as Partial<Prefs>) ?? {}) };
  const now = new Date();

  const notes: Note[] = [];
  const addSeen = (n: Note) => {
    const s = state.get(n.key);
    // dismissed is final: those never come back
    if (s?.dismissed_at || prefs.paused) return;
    notes.push({ ...n, read: !!s?.read_at });
  };

  for (const r of rows) {
    if (prefs.paused || r.dismissed_at || !r.actor_id) continue;
    const actor = actors.get(r.actor_id);
    const person = who(r.actor_id, actor);

    if (r.kind === 'request') {
      if (!prefs.requests) continue;
      const key = keyOf.request(r.actor_id);
      notifIdByKey.set(key, [r.id]);
      notes.push({
        key,
        kind: 'request',
        tab: 'requests',
        at: r.created_at,
        who: person,
        media: null,
        lead: person.username,
        rest: ' wants to be friends.',
        meta: requestMeta(0, null, r.created_at, now),
        read: !!r.read_at
      });
    } else if (r.kind === 'accepted') {
      if (!prefs.requests) continue;
      const key = keyOf.accepted(r.actor_id);
      notifIdByKey.set(key, [r.id]);
      notes.push({
        key,
        kind: 'accepted',
        tab: 'requests',
        at: r.created_at,
        who: person,
        media: null,
        lead: person.username,
        rest: ' accepted your friend request.',
        pill: 'View profile',
        read: !!r.read_at
      });
    } else if ((r.kind === 'rated' || r.kind === 'picked') && r.media_id !== null) {
      if (!prefs.ratings) continue;
      const m = mediaMap.get(r.media_id);
      if (!m) continue;
      const key = r.kind === 'picked' ? keyOf.picked(r.actor_id, r.media_id) : keyOf.rated(r.actor_id, r.media_id);
      notifIdByKey.set(key, [r.id]);
      const yours = yourSide(mine.get(r.media_id), r.rating === null ? null : Number(r.rating));
      notes.push({
        key,
        kind: r.kind,
        tab: 'activity',
        at: r.created_at,
        who: person,
        media: { id: m.id, title: m.name, type: m.media_type, cover: coverMap.get(m.id) ?? null },
        lead: person.username,
        rest: r.kind === 'picked'
          ? ` added ${m.name} to their Top 4.${yours}`
          : ` rated ${m.name} ★ ${stars(Number(r.rating ?? 0))}.${yours}`,
        read: !!r.read_at
      });
    } else if (r.kind === 'left' && r.media_id !== null) {
      const m = mediaMap.get(r.media_id);
      if (!prefs.left || !m) continue;
      const key = keyOf.left(r.actor_id, r.media_id);
      notifIdByKey.set(key, [r.id]);
      notes.push({
        key,
        kind: 'left',
        tab: 'activity',
        at: r.created_at,
        who: person,
        media: { id: m.id, title: m.name, type: m.media_type, cover: coverMap.get(m.id) ?? null },
        lead: person.username,
        rest: ` left ${m.name} for you.`,
        read: !!r.read_at
      });
    }
  }

  // everyone who liked one review is one notice
  const likes = new Map<number, NotifRow[]>();
  for (const r of rows) if (r.kind === 'liked' && r.media_id !== null && r.actor_id) likes.set(r.media_id, [...(likes.get(r.media_id) ?? []), r]);
  for (const [media, by] of prefs.likes && !prefs.paused ? likes : []) {
    const m = mediaMap.get(media);
    if (!m) continue;
    const key = keyOf.liked(media, Math.max(...by.map(r => r.id)));
    notifIdByKey.set(key, by.map(r => r.id));
    const people = by.map(r => who(r.actor_id!, actors.get(r.actor_id!)));
    notes.push({
      key, kind: 'liked', tab: 'activity', at: by[0].created_at, who: people[0], who2: people[1],
      media: { id: m.id, title: m.name, type: m.media_type, cover: coverMap.get(m.id) ?? null },
      lead: names(people.map(p => p.username)), rest: ` liked your review of ${m.name}.`, read: by.every(r => !!r.read_at)
    });
  }
  if (prefs.addons && !prefs.paused) for (const n of await addonNews()) addSeen(n);
  if (prefs.coming) for (const n of outNotes(items, now)) addSeen(n);
  if (prefs.streak) for (const n of streakNotes(items, now)) addSeen(n);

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
  window.dispatchEvent(new CustomEvent<Feed>(FEED_LOADED, { detail: value }));
  return value;
}

/** Your add-on shelves are on this computer, so only here can it be told which titles you share. */
async function addonNews(): Promise<Note[]> {
  try {
    const news = await fetchNews();
    if (!news.length) return [];
    const mine = new Set<string>();
    for (const row of await installed()) {
      if (row.on && row.off === null && news.some(n => n.addon === row.addon.id)) for (const i of await itemsOf(row)) mine.add(`${row.addon.id}/${i.id}`);
    }
    return addonNotes(news, (addon, item) => mine.has(`${addon}/${item}`));
  } catch (e) {
    // the rest of the notices matter more
    console.warn('[RateAnything] add-on news', e);
    return [];
  }
}

// -------------------------------------------------------------------- the writes

/** Read and dismissed are the same upsert; only the column differs. */
async function mark(me: string, keys: readonly string[], patch: { read_at?: string | null; dismissed_at?: string | null }) {
  if (!keys.length) return;
  const tableIds = keys.flatMap(k => notifIdByKey.get(k) ?? []);
  const seenKeys = keys.filter(k => !notifIdByKey.has(k));

  const ops: PromiseLike<unknown>[] = [];
  if (tableIds.length) {
    ops.push(
      supabase
        .from('notifications')
        .update(patch)
        .eq('user_id', me)
        .in('id', tableIds)
        .then(({ error }) => { if (error) throw error; })
    );
  }
  if (seenKeys.length) {
    ops.push(
      supabase
        .from('notification_seen')
        .upsert(seenKeys.map(key => ({ user_id: me, key, ...patch })), { onConflict: 'user_id,key' })
        .then(({ error }) => { if (error) throw error; })
    );
  }
  await Promise.all(ops);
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
  clearFeedCache(); // what counts has changed, so the bell asks again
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
    const ask = (force = false) =>
      fetchFeed(force)
        .then(f => alive && setN(badgeCount(f.notes)))
        .catch(() => {}); // a badge that cannot load is a missing number, not an error
    // the panel force-loads its own copy; without this the bell kept counting an older one
    const loaded = (e: Event) => alive && setN(badgeCount((e as CustomEvent<Feed>).detail.notes));
    const onChanged = () => void ask(true);
    void ask();
    const { data: authSub } = supabase.auth.onAuthStateChange(() => void ask(true));
    window.addEventListener(FEED_CHANGED, onChanged);
    window.addEventListener(FEED_LOADED, loaded);
    return () => {
      alive = false;
      authSub.subscription.unsubscribe();
      window.removeEventListener(FEED_CHANGED, onChanged);
      window.removeEventListener(FEED_LOADED, loaded);
    };
  }, []);
  return n;
}
