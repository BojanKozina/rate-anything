/**
 * The three things the widgets need that the shelf cache does not already hold: the
 * saved arrangement, the themes behind "Your taste", and what the people you follow
 * have been doing.
 *
 * Each returns plain data and leaves failure to the caller — a widget that cannot load
 * says so in its own tile rather than taking the page down with it.
 */
import { FRESH_MS, allRows, libraryOwner } from '@/features/library/api';
import { supabase } from '@/lib/supabaseClient';
import { forgetNews } from '@/features/addons/share';
import { mutedIds } from '@/features/profile/safety';
import { validate } from './layout';
import type { Widget } from './layout';
import type { Logged } from './stats';

// ------------------------------------------------------------------- what we kept

/**
 * The last answer each of these gave, so a remounted grid paints at once and the
 * fetch underneath only moves what moved. Signing out drops it.
 */
const recent = new Map<string, { at: number; value: unknown }>();

/** The answer if it is still current. A miss means the caller has to go and ask. */
const fresh = <T>(key: string): T | null => {
  const hit = recent.get(key);
  return hit && Date.now() - hit.at < FRESH_MS ? (hit.value as T) : null;
};
/** Whatever was last learned, at any age — enough to paint while a fetch runs. */
const remembered = <T>(key: string): T | null => (recent.get(key)?.value as T | undefined) ?? null;
const remember = <T>(key: string, value: T): T => {
  recent.set(key, { at: Date.now(), value });
  return value;
};

const layoutKey = (userId: string) => `layout:${userId}`;
const friendsKey = (userId: string) => `friends:${userId}`;
/** Keyed by the exact shelf it was asked about: a different shelf is a different answer. */
const themesKey = (mediaIds: readonly number[]) => `themes:${mediaIds}`;
export const takesKey = (media: string) => `takes:${media}`;
export const twinsKey = (media: string) => `twins:${media}`;
export const picksKey = (seedId: number, media: string) => `picks:${seedId}:${media}`;
export const skippedKey = (userId: string) => `skipped:${userId}`;
export const bingoKey = (userId: string, month: string) => `bingo:${userId}:${month}`;

export const cachedLayout = (userId: string) => remembered<Widget[]>(layoutKey(userId));
export const cachedFriends = (userId: string) => remembered<FriendEvent[]>(friendsKey(userId));
export const cachedThemes = (mediaIds: readonly number[]) =>
  remembered<Map<number, string[]>>(themesKey(mediaIds));
/**
 * The last twins and picks, kept between starts: the first question on a sleeping database
 * takes seconds, and these answers hardly move. Signing out drops them.
 */
const KEPT = 'ra:kept';
const stored = (): Record<string, unknown> => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null');
    return kept?.who && kept.who === libraryOwner() ? kept.by : {};
  } catch {
    return {};
  }
};
const store = (by: Record<string, unknown>) => {
  try { localStorage.setItem(KEPT, JSON.stringify({ who: libraryOwner(), by })); } catch {}
};
/** `who` asked: an answer that comes in after someone else signed in is not kept for them. */
const keep = <T>(who: string, key: string, value: T): T => {
  if (who !== libraryOwner()) return value;
  if (who) store({ ...stored(), [key]: value });
  return remember(key, value);
};
const drop = (kind: 'twins' | 'picks') => {
  const mine = (key: string) => key.startsWith(`${kind}:`);
  for (const key of [...recent.keys()]) if (mine(key)) recent.delete(key);
  const was = stored();
  if (Object.keys(was).some(mine)) store(Object.fromEntries(Object.entries(was).filter(([key]) => !mine(key))));
};
/** Someone may have been unfriended or blocked. */
export const forgetTwins = () => drop('twins');

/** For the tiles that fetch through useRemote, which seeds itself by key. */
export const cachedRemote = <T>(key: string): T | null =>
  remembered<T>(key) ?? (stored()[key] as T | undefined) ?? null;

export const clearWidgetCache = () => {
  recent.clear();
  try { localStorage.removeItem(KEPT); } catch {}
};

/**
 * Drops the answers that depend on the user's own ratings and shelf: Hot takes and
 * the picks. Taste twin is only marked old, so it stays up while it is asked again.
 * Called after every write from the home, or a title rated or shelved a moment ago
 * comes back from the cache as if nothing happened.
 */
export const forgetFriends = (userId: string) => {
  forgetNews();
  recent.delete(friendsKey(userId));
};

export const forgetCommunity = () => {
  for (const key of [...recent.keys()]) {
    if (key.startsWith('takes:')) recent.delete(key);
    else if (key.startsWith('twins:')) recent.get(key)!.at = 0;
  }
  drop('picks');
};

// ------------------------------------------------------------------ the layout

/** The saved arrangement, or the default when there is none or it no longer fits. */
export async function loadLayout(userId: string): Promise<Widget[]> {
  return fresh<Widget[]>(layoutKey(userId)) ?? (await askLayout(userId));
}

async function askLayout(userId: string): Promise<Widget[]> {
  // home_layout is not readable from the table: my_settings() returns only the caller's
  const { data, error } = await supabase.rpc('my_settings').maybeSingle<{ home_layout: unknown }>();
  if (error) throw error;
  return remember(layoutKey(userId), validate(data?.home_layout));
}

/** Overwrites the whole arrangement. The layout is one value; there is no merging it. */
export async function saveLayout(userId: string, layout: Widget[]) {
  // .select().single(), not a bare update: an UPDATE that matches no row is not an
  // error in Postgres, so a missing profile row saved nothing, reported success, and
  // the arrangement came back as it was on the next load.
  const { error } = await supabase
    .from('profiles')
    .update({ home_layout: layout })
    .eq('id', userId)
    .select('id')
    .single();
  if (error) throw error;
  // or the next visit would paint the arrangement this one just replaced
  remember(layoutKey(userId), layout);
}

/** What each title is about, for the ones on the go. */
export async function fetchBlurbs(mediaIds: readonly number[]): Promise<Record<number, string>> {
  const key = `blurbs:${mediaIds.join()}`;
  const held = fresh<Record<number, string>>(key);
  if (held) return held;
  const { data, error } = await supabase.from('media').select('id, description').in('id', mediaIds);
  if (error) throw error;
  return remember(key, Object.fromEntries((data ?? []).map(r => [r.id, String(r.description ?? '').replace(/<[^>]+>/g, ' ').trim()])));
}

// ------------------------------------------------------------------- the themes

/** Theme names per media id, for the shelf ids handed in. */
export async function fetchThemes(mediaIds: readonly number[]): Promise<Map<number, string[]>> {
  const held = fresh<Map<number, string[]>>(themesKey(mediaIds));
  if (held) return held;
  const out = new Map<number, string[]>();
  const keep = () => remember(themesKey(mediaIds), out);
  if (!mediaIds.length) return keep();

  // in groups and pages, as the library itself is read: a big shelf has thousands of rows
  const groups = Array.from({ length: Math.ceil(mediaIds.length / 200) }, (_, i) => mediaIds.slice(i * 200, (i + 1) * 200));
  const data = (await Promise.all(groups.map(ids => allRows((from, to) =>
    supabase.from('media_themes').select('media_id, themes(name)').in('media_id', ids).order('media_id').order('theme_id').range(from, to)
  )))).flat();

  // Same both-shapes guard as the credits embed in fetchLibrary: PostgREST returns a
  // one-to-one join as an object, and the generated types call this one an array.
  type Named = { name?: string | null };
  for (const row of data as { media_id: number; themes: Named | Named[] | null }[]) {
    for (const t of Array.isArray(row.themes) ? row.themes : [row.themes]) {
      if (!t?.name) continue;
      const held = out.get(row.media_id);
      if (held) held.push(t.name);
      else out.set(row.media_id, [t.name]);
    }
  }
  return keep();
}

// ------------------------------------------------------------------ the friends

export type FriendEvent = {
  key: string;
  /** Their id, for mute, block and report. */
  userId: string;
  /** Someone you muted: kept so the widget can say how much it is hiding. */
  muted: boolean;
  user: string;
  avatar: string | null;
  verb: 'finished' | 'rated' | 'started' | 'shelved' | 'gave up' | 'wants to play' | 'wants to watch' | 'wants to read';
  at: string;
  mediaId: number;
  title: string;
  type: Logged['type'];
  cover: string | null;
  rating: number;
};

/** shortcut: one page of recent rows across everyone you follow, not per person, so a
 *  very busy friend can crowd out a quiet one. Paginate per followee if that bites. */
const FEED_MAX = 60;

/**
 * What your friends have logged lately, newest first.
 *
 * RLS already decides what is visible — a friend's rows are readable, a stranger's
 * are not — so this asks for everything and lets the database refuse. An empty
 * result is the honest answer for someone with no friends yet.
 */
export async function fetchFriendFeed(userId: string): Promise<FriendEvent[]> {
  const held = fresh<FriendEvent[]>(friendsKey(userId));
  if (held) return held;
  const { data: follows, error: followError } = await supabase
    .from('follows')
    .select('follower_id, followee_id, created_at, accepted_at')
    // accepted only: a request still waiting is not a friend, and the read policies
    // would refuse their rows anyway — this just stops asking about them
    .eq('accepted', true)
    // either side: one accepted row is a friendship, whoever asked
    .or(`follower_id.eq.${userId},followee_id.eq.${userId}`);
  if (followError) throw followError;

  const sinceByFriend = new Map<string, number>();
  for (const f of follows ?? []) {
    const id = (f.follower_id === userId ? f.followee_id : f.follower_id) as string;
    const ms = Date.parse(((f as { accepted_at?: string | null; created_at: string }).accepted_at ?? f.created_at) as string);
    if (Number.isFinite(ms)) {
      const prev = sinceByFriend.get(id);
      sinceByFriend.set(id, prev == null ? ms : Math.min(prev, ms));
    } else if (!sinceByFriend.has(id)) {
      sinceByFriend.set(id, 0);
    }
  }
  const ids = [...sinceByFriend.keys()];
  const keep = (events: FriendEvent[]) => remember(friendsKey(userId), events);
  if (!ids.length) return keep([]);

  // before the rows are asked for, so friends who keep it to themselves don't use up the limit
  const [muted, whoRes] = await Promise.all([
    mutedIds(),
    supabase.from('profiles').select('id, username, profile_image_url').in('id', ids).eq('share_activity', true)
  ]);
  if (whoRes.error) throw whoRes.error;
  const people = whoRes.data ?? [];
  if (!people.length) return keep([]);

  const { data: rows, error } = await supabase
    .from('user_media')
    .select('user_id, media_id, status, rating, finished_at, rated_at, created_at, cover_asset_id')
    .in('user_id', people.map(p => p.id as string))
    // last_event_at, not created_at: a book shelved last year and finished this
    // morning is news today. The column is generated; see user_media.sql.
    .order('last_event_at', { ascending: false })
    .limit(FEED_MAX);
  if (error) throw error;
  if (!rows?.length) return keep([]);

  const mediaIds = [...new Set(rows.map(r => r.media_id as number))];
  const [whatRes, coverRes] = await Promise.all([
    supabase.from('media').select('id, name, media_type').in('id', mediaIds),
    supabase
      .from('media_assets')
      .select('id, media_id, path')
      .eq('asset_type', 'cover')
      .in('media_id', mediaIds)
      .order('position')
  ]);
  // A failed lookup leaves its map empty, and an empty map skips every row below —
  // so without this a broken query renders as "nothing here", which is the one thing
  // this file promises not to do.
  const failed = whatRes.error ?? coverRes.error;
  if (failed) throw failed;
  const { data: media } = whatRes;
  const { data: covers } = coverRes;

  const byUser = new Map(people.map(p => [p.id as string, p]));
  const byMediaId = new Map((media ?? []).map(m => [m.id as number, m]));
  const byAssetId = new Map((covers ?? []).map(c => [c.id as number, c.path as string]));
  const firstCover = new Map<number, string>();
  for (const c of covers ?? []) if (!firstCover.has(c.media_id)) firstCover.set(c.media_id, c.path as string);

  const events: FriendEvent[] = [];
  for (const r of rows) {
    const who = byUser.get(r.user_id as string);
    const what = byMediaId.get(r.media_id as number);
    if (!who || !what) continue; // a profile or title we are not allowed to see

    // The newest thing that happened to this row is what the feed reports. Shelving is
    // the fallback because created_at is the one stamp every row has.
    const mediaType = what.media_type as Logged['type'];
    const [at, verb] = latest(
      [r.finished_at as string | null, 'finished'],
      [r.rated_at as string | null, 'rated'],
      [r.created_at as string, statusVerb(r.status, mediaType)]
    );
    const since = sinceByFriend.get(r.user_id as string) ?? 0;
    const atMs = Date.parse(at);
    // Only show activity from after the friendship started (and within the last 30 days).
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    if (Number.isFinite(atMs) && (atMs < since || atMs < cutoff)) continue;

    events.push({
      key: `${r.user_id}-${r.media_id}`,
      userId: r.user_id as string,
      muted: muted.has(r.user_id as string),
      user: (who.username as string) ?? 'Someone',
      avatar: (who.profile_image_url as string | null) ?? null,
      verb,
      at,
      mediaId: r.media_id as number,
      title: what.name as string,
      type: what.media_type as Logged['type'],
      cover:
        (r.cover_asset_id ? byAssetId.get(r.cover_asset_id as number) : null) ??
        firstCover.get(r.media_id as number) ??
        null,
      rating: Number(r.rating ?? 0)
    });
  }

  // no sort: `at` is the newest of the same three stamps that last_event_at is
  // generated from, and the query already came back ordered by it
  return keep(events);
}

function statusVerb(status: unknown, type: Logged['type']): FriendEvent['verb'] {
  if (status === 'in_progress') return 'started';
  if (status === 'not_started') {
    return type === 'game' ? 'wants to play' : type === 'movie' ? 'wants to watch' : 'wants to read';
  }
  if (status === 'gave_up') return 'gave up';
  return 'shelved';
}

type Stamped = [string | null, FriendEvent['verb']];

function latest(...options: Stamped[]): [string, FriendEvent['verb']] {
  let best: [string, FriendEvent['verb']] | null = null;
  for (const [at, verb] of options) {
    if (at && (!best || at > best[0])) best = [at, verb];
  }
  return best ?? [new Date(0).toISOString(), 'shelved'];
}

// ------------------------------------------------------- what other people think

/**
 * The three widgets that are about everyone else.
 *
 * All three go through a database function rather than a query. `user_media` is read
 * behind `can_see_profile`, so a signed-in client only ever sees its own rows plus
 * public and followed profiles — and a community average, a friend's shelf and a title
 * the user has never met are all on the far side of that. The functions run as their
 * owner, take the caller from `auth.uid()`, and return only the shaped answer.
 *
 * Cached for FRESH_MS like the rest; forgetCommunity drops them after any write from
 * the home, so a title just rated or shelved is not offered back.
 */

export type HotTake = {
  mediaId: number;
  title: string;
  type: Logged['type'];
  cover: string | null;
  yours: number;
  theirs: number;
  raters: number;
  /** True when the user scored it below the average: the line reads "Harsher than…". */
  harsher: boolean;
  /** The share of other raters on the other side of you, 0-100. */
  beat: number;
};

export async function fetchHotTakes(media: string): Promise<HotTake[]> {
  const held = fresh<HotTake[]>(takesKey(media));
  if (held) return held;
  const { data, error } = await supabase.rpc('hot_takes', { media });
  if (error) throw error;
  return remember(takesKey(media), (data ?? []).map((r: Record<string, unknown>) => ({
    mediaId: Number(r.media_id),
    title: String(r.title),
    type: r.kind as Logged['type'],
    cover: (r.cover as string) ?? null,
    yours: Number(r.yours),
    theirs: Number(r.theirs),
    raters: Number(r.raters),
    harsher: Boolean(r.harsher),
    beat: Number(r.beat ?? 0)
  })));
}

export type Pick = {
  mediaId: number;
  title: string;
  type: Logged['type'];
  cover: string | null;
  /** 0-100, on the same scale as Discover. */
  match: number;
  reason: string;
  year?: string;
  themes?: string[];
};

export async function fetchPicks(seedId: number, media: string): Promise<Pick[]> {
  const held = fresh<Pick[]>(picksKey(seedId, media));
  if (held) return held;
  const who = libraryOwner();
  const { data, error } = await supabase.rpc('recommendations_for', {
    seed_id: seedId,
    media,
    want: 12
  });
  if (error) throw error;

  const base: Pick[] = (data ?? []).map((r: Record<string, unknown>) => ({
    mediaId: Number(r.media_id),
    title: String(r.title),
    type: r.kind as Logged['type'],
    cover: (r.cover as string) ?? null,
    match: Number(r.match ?? 0),
    reason: String(r.reason ?? '')
  }));

  if (!base.length) return keep(who, picksKey(seedId, media), base);

  // Best-effort enrichment for Height 3 featured year & theme chips without altering RPC schema.
  const ids = base.map(p => p.mediaId);
  const [metaRes, themeRes] = await Promise.all([
    supabase.from('media').select('id, release_date').in('id', ids),
    supabase
      .from('media_themes')
      .select('media_id, accuracy, themes(name)')
      .in('media_id', ids)
      .gte('accuracy', 0.4)
      .order('accuracy', { ascending: false })
  ]);

  const yearMap = new Map<number, string>();
  for (const row of metaRes.data ?? []) {
    const raw = (row as { id: number; release_date?: string | null }).release_date;
    const yr = raw ? String(raw).slice(0, 4) : '';
    if (/^\d{4}$/.test(yr)) yearMap.set(Number((row as { id: number }).id), yr);
  }

  const themeMap = new Map<number, string[]>();
  for (const row of themeRes.data ?? []) {
    const typed = row as { media_id: number; themes?: { name?: string | null } | null };
    const name = typed.themes?.name?.trim();
    if (!name) continue;
    const list = themeMap.get(typed.media_id) ?? [];
    if (list.length < 3 && !list.includes(name)) {
      list.push(name);
      themeMap.set(typed.media_id, list);
    }
  }

  return keep(
    who,
    picksKey(seedId, media),
    base.map(p => ({
      ...p,
      year: yearMap.get(p.mediaId),
      themes: themeMap.get(p.mediaId)
    }))
  );
}

/** Best-effort lazy cover upgrade via discover-pull (e.g. starter MovieLens & Book Genome titles). */
export async function hydratePicksCovers(
  mediaIds: number[]
): Promise<Record<number, { cover: string | null }>> {
  const unique = [...new Set(mediaIds)].slice(0, 12);
  if (!unique.length) return {};
  try {
    const { data, error } = await supabase.functions.invoke('discover-pull', {
      body: { action: 'hydrate', mediaIds: unique }
    });
    if (error || !data?.hydrated) return {};
    return data.hydrated as Record<number, { cover: string | null }>;
  } catch {
    return {};
  }
}

export type Twin = {
  id: string;
  username: string;
  avatar: string | null;
  shared: number;
  agree: number;
  /** 0-100: the share of shared titles the two of them scored within a star of. */
  match: number;
  /** The thing they loved that the user has not shelved. Null when there is none. */
  pick: { mediaId: number; title: string; type: Logged['type']; cover: string | null; rating: number } | null;
  /** Titles you both rated 4 or more, best first. They are all on the user's own shelf. */
  both: number[];
};

export async function fetchTwins(media: string): Promise<Twin[]> {
  const held = fresh<Twin[]>(twinsKey(media));
  if (held) return held;
  const who = libraryOwner();
  const { data, error } = await supabase.rpc('taste_twins', { media });
  if (error) throw error;
  return keep(who, twinsKey(media), (data ?? []).map((r: Record<string, unknown>) => ({
    id: String(r.friend_id),
    username: String(r.username),
    avatar: (r.profile_image_url as string) ?? null,
    shared: Number(r.shared),
    agree: Number(r.agree),
    match: Number(r.match ?? 0),
    // the lateral join leaves these null when the friend has nothing new to offer
    pick: r.pick_media_id
      ? {
          mediaId: Number(r.pick_media_id),
          title: String(r.pick_title),
          type: r.pick_kind as Logged['type'],
          cover: (r.pick_cover as string) ?? null,
          rating: Number(r.pick_rating)
        }
      : null,
    both: ((r.both_loved as number[] | null) ?? []).map(Number)
  })));
}

// --------------------------------------------------------------- quick rate

/**
 * Take a title out of the rate queue without rating it.
 *
 * Stamped on the row rather than held in the session: a skip means "stop offering me
 * this", which has to survive a reload. `null` is the undo.
 */
export async function skipRating(userId: string, mediaId: number, at: string | null) {
  const { error } = await supabase
    .from('user_media')
    .update({ rating_skipped_at: at })
    .eq('user_id', userId)
    .eq('media_id', mediaId);
  if (error) throw error;
  // or a skip made a moment ago is forgotten the next time the home mounts
  const held = remembered<ReadonlySet<number>>(skippedKey(userId));
  if (held) {
    const next = new Set(held);
    if (at) next.add(mediaId);
    else next.delete(mediaId);
    remember<ReadonlySet<number>>(skippedKey(userId), next);
  }
}

/**
 * The titles the user has waved past Quick rate.
 *
 * A query of its own rather than a column on the library read, so a failure here
 * costs one tile its memory instead of taking every shelf down with it.
 */
export async function fetchSkipped(userId: string): Promise<ReadonlySet<number>> {
  const held = fresh<ReadonlySet<number>>(skippedKey(userId));
  if (held) return held;
  const { data, error } = await supabase
    .from('user_media')
    .select('media_id')
    .eq('user_id', userId)
    .not('rating_skipped_at', 'is', null);
  if (error) throw error;
  return remember<ReadonlySet<number>>(skippedKey(userId), new Set((data ?? []).map(r => Number(r.media_id))));
}

// --------------------------------------------------------------- taste bingo

export type BingoPick = {
  mediaId: number;
  title: string;
  type: Logged['type'];
};

export async function fetchBingoCard(userId: string, month: string): Promise<string[] | null> {
  const key = bingoKey(userId, month);
  const held = fresh<string[]>(key);
  if (held) return held;
  const localKey = `ra:bingo:${userId}:${month}`;
  try {
    const { data, error } = await supabase
      .from('bingo_cards')
      .select('themes')
      .eq('user_id', userId)
      .eq('month', month)
      .maybeSingle<{ themes: string[] }>();
    if (!error && Array.isArray(data?.themes) && data.themes.length === 16) {
      return remember(key, data.themes.map(String));
    }
  } catch {
    // Fall back to local persistence if migration has not run yet.
  }
  try {
    const raw = localStorage.getItem(localKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length === 16) return remember(key, parsed.map(String));
    }
  } catch {
    // Ignore localStorage failures.
  }
  return null;
}

export async function saveBingoCard(userId: string, month: string, themes: string[]): Promise<string[]> {
  const key = bingoKey(userId, month);
  const localKey = `ra:bingo:${userId}:${month}`;
  try {
    localStorage.setItem(localKey, JSON.stringify(themes));
  } catch {
    // Ignore localStorage failures.
  }
  try {
    const { error } = await supabase
      .from('bingo_cards')
      .insert({ user_id: userId, month, themes })
      .select('themes')
      .maybeSingle();
    if (error?.code === '23505') {
      // another device drew this month's card first: the server row wins
      const { data } = await supabase
        .from('bingo_cards')
        .select('themes')
        .eq('user_id', userId)
        .eq('month', month)
        .maybeSingle<{ themes: string[] }>();
      if (Array.isArray(data?.themes) && data.themes.length === 16) {
        const won = data.themes.map(String);
        try {
          localStorage.setItem(localKey, JSON.stringify(won));
        } catch {
          // Ignore localStorage failures.
        }
        return remember(key, won);
      }
    } else if (error) {
      console.warn('bingo card not saved to server', error);
    }
  } catch {
    // Local fallback already stored.
  }
  return remember(key, themes);
}

export async function fetchCanonicalThemes(): Promise<string[]> {
  const held = fresh<string[]>('bingo:canonical-themes');
  if (held) return held;
  const { data, error } = await supabase
    .from('themes')
    .select('name')
    .eq('canonical', true)
    .order('name');
  if (error) throw error;
  return remember('bingo:canonical-themes', (data ?? []).map(r => String(r.name)));
}

export async function fetchBingoPick(
  themeName: string,
  excludeIds: ReadonlySet<number>
): Promise<BingoPick | null> {
  const { data: tRow, error: tErr } = await supabase
    .from('themes')
    .select('id')
    .eq('name', themeName)
    .maybeSingle<{ id: number }>();
  if (tErr || !tRow?.id) return null;

  const { data, error } = await supabase
    .from('media_themes')
    .select('media_id, accuracy, media!inner(id, name, media_type, external_rating)')
    .eq('theme_id', tRow.id)
    .gte('accuracy', 0.45)
    .order('accuracy', { ascending: false })
    .limit(40);
  if (error) throw error;

  type Row = {
    media_id: number;
    accuracy: number;
    media:
      | { id: number; name: string; media_type: Logged['type']; external_rating: number | null }
      | { id: number; name: string; media_type: Logged['type']; external_rating: number | null }[];
  };
  let best: { score: number; pick: BingoPick } | null = null;
  for (const r of (data ?? []) as Row[]) {
    const m = Array.isArray(r.media) ? r.media[0] : r.media;
    if (!m || excludeIds.has(m.id)) continue;
    const score = (Number(r.accuracy) || 0) * 100 + (m.external_rating ?? 60) * 0.45;
    if (!best || score > best.score) {
      best = { score, pick: { mediaId: m.id, title: m.name, type: m.media_type } };
    }
  }
  return best?.pick ?? null;
}
