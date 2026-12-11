/**
 * The three things the widgets need that the shelf cache does not already hold: the
 * saved arrangement, the themes behind "Your taste", and what the people you follow
 * have been doing.
 *
 * Each returns plain data and leaves failure to the caller — a widget that cannot load
 * says so in its own tile rather than taking the page down with it.
 */
import { supabase } from '@/lib/supabaseClient';
import { validate } from './layout';
import type { Widget } from './layout';
import type { Logged } from './stats';

// ------------------------------------------------------------------- what we kept

/**
 * The last answer each of these gave.
 *
 * Coming home from a details page remounts the whole grid, and a grid that has to ask
 * the database before it can draw anything is a blank page every time you press back.
 * It paints from here and the fetch underneath only moves what actually moved. Module
 * scope and stamped with whose it is, the same shape the shelf cache in api.ts uses;
 * signing out drops it.
 */
let keptLayout: { who: string; value: Widget[] } | null = null;
let keptThemes: { of: string; value: Map<number, string[]> } | null = null;
let keptFriends: { who: string; value: FriendEvent[] } | null = null;

export const cachedLayout = (userId: string) => (keptLayout?.who === userId ? keptLayout.value : null);
export const cachedFriends = (userId: string) => (keptFriends?.who === userId ? keptFriends.value : null);
/** Keyed by the exact shelf it was asked about: a different shelf is a different answer. */
export const cachedThemes = (mediaIds: readonly number[]) =>
  keptThemes?.of === String(mediaIds) ? keptThemes.value : null;

export const clearWidgetCache = () => {
  keptLayout = null;
  keptThemes = null;
  keptFriends = null;
};

// ------------------------------------------------------------------ the layout

/** The saved arrangement, or the default when there is none or it no longer fits. */
export async function loadLayout(userId: string): Promise<Widget[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('home_layout')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  const layout = validate(data?.home_layout);
  keptLayout = { who: userId, value: layout };
  return layout;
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
  keptLayout = { who: userId, value: layout };
}

// ------------------------------------------------------------------- the themes

/** Theme names per media id, for the shelf ids handed in. */
export async function fetchThemes(mediaIds: readonly number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  const keep = () => {
    keptThemes = { of: String(mediaIds), value: out };
    return out;
  };
  if (!mediaIds.length) return keep();

  const { data, error } = await supabase
    .from('media_themes')
    .select('media_id, themes(name)')
    .in('media_id', mediaIds);
  if (error) throw error;

  // Same both-shapes guard as the credits embed in fetchLibrary: PostgREST returns a
  // one-to-one join as an object, and the generated types call this one an array.
  type Named = { name?: string | null };
  for (const row of (data ?? []) as { media_id: number; themes: Named | Named[] | null }[]) {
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
  user: string;
  avatar: string | null;
  verb: 'finished' | 'rated' | 'started' | 'shelved';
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
 * What the people you follow have logged lately, newest first.
 *
 * RLS already decides what is visible — a followed user's rows are readable, a
 * stranger's are not — so this asks for everything and lets the database refuse. An
 * empty result is the honest answer for someone who follows nobody.
 */
export async function fetchFriendFeed(userId: string): Promise<FriendEvent[]> {
  const { data: follows, error: followError } = await supabase
    .from('follows')
    .select('followee_id')
    .eq('follower_id', userId)
    // accepted only: a request still waiting is not a friend, and the read policies
    // would refuse their rows anyway — this just stops asking about them
    .eq('accepted', true);
  if (followError) throw followError;

  const ids = (follows ?? []).map(f => f.followee_id as string);
  const keep = (events: FriendEvent[]) => {
    keptFriends = { who: userId, value: events };
    return events;
  };
  if (!ids.length) return keep([]);

  const { data: rows, error } = await supabase
    .from('user_media')
    .select('user_id, media_id, status, rating, finished_at, rated_at, created_at, cover_asset_id')
    .in('user_id', ids)
    // last_event_at, not created_at: the feed shows the newest thing that happened to
    // a row, so cutting on when the row was first shelved threw away exactly the
    // activity it claims to show — a book shelved last year and finished this morning
    // never reached the page. The column is generated; see user_media.sql.
    .order('last_event_at', { ascending: false })
    .limit(FEED_MAX);
  if (error) throw error;
  if (!rows?.length) return keep([]);

  const mediaIds = [...new Set(rows.map(r => r.media_id as number))];
  const [whoRes, whatRes, coverRes] = await Promise.all([
    supabase.from('profiles').select('id, username, profile_image_url').in('id', ids),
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
  const failed = whoRes.error ?? whatRes.error ?? coverRes.error;
  if (failed) throw failed;
  const { data: people } = whoRes;
  const { data: media } = whatRes;
  const { data: covers } = coverRes;

  const byUser = new Map((people ?? []).map(p => [p.id as string, p]));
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
    const [at, verb] = latest(
      [r.finished_at as string | null, 'finished'],
      [r.rated_at as string | null, 'rated'],
      [r.created_at as string, r.status === 'in_progress' ? 'started' : 'shelved']
    );

    events.push({
      key: `${r.user_id}-${r.media_id}`,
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

type Stamped = [string | null, FriendEvent['verb']];

function latest(...options: Stamped[]): [string, FriendEvent['verb']] {
  let best: [string, FriendEvent['verb']] | null = null;
  for (const [at, verb] of options) {
    if (at && (!best || at > best[0])) best = [at, verb];
  }
  return best ?? [new Date(0).toISOString(), 'shelved'];
}
