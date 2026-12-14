/**
 * Everything the profile page reads and writes.
 *
 * Privacy is the database's job, not this file's: `can_see_profile` already gates
 * user_media, reviews and profile_favourites, so a locked profile returns nothing
 * even if the page asked. What is here is the lookup that still has to work for a
 * stranger — a username, an avatar and a bio — and it is a SECURITY DEFINER
 * function rather than a table read for exactly that reason.
 */
import { supabase } from '@/lib/supabaseClient';
import { cachedLibrary, fetchLibrary, libraryOwner, loadLibrary } from '@/features/library/api';
import type { LibraryItem, MediaType } from '@/features/library/api';
import type { OwnReview } from './data';

/** What anyone may see, friend or not. */
export type Header = {
  id: string;
  username: string;
  bio: string;
  photo: string | null;
  colour: string | null;
  isPublic: boolean;
};

/** Where the friendship stands, from the signed-in user's side. */
export type Tie = 'none' | 'sent' | 'received' | 'friends';

export type Fav = { kind: MediaType; slot: number; mediaId: number; title: string; cover: string | null };

export type Profile = {
  header: Header;
  /** The signed-in user, so an action does not have to ask auth again. */
  me: string;
  mine: boolean;
  tie: Tie;
  /** Private, and we are not friends: the page shows the header and nothing else. */
  locked: boolean;
  items: LibraryItem[];
  reviews: OwnReview[];
  favourites: Fav[];
};

/** Thrown for a handle nobody has, so the page can say so rather than spin. */
export class NoSuchUser extends Error {}

/**
 * The last profile fetched, so coming back to one paints before the network
 * answers — the same bargain the layout, the themes and the friends feed strike.
 * Cleared on sign-out, which is not a nicety: the next person to sign in on this
 * machine must not be handed the last one's profile.
 */
let kept: { key: string; value: Profile } | null = null;
export const cachedProfile = (username: string | null) =>
  kept && kept.key === (username ?? '') ? kept.value : null;
export const clearProfileCache = () => {
  kept = null;
};
const keep = (username: string | null, value: Profile) => {
  kept = { key: username ?? '', value };
  // reachable under both names, so /profile and /@me share one cached answer
  if (username === null) kept = { key: value.header.username, value };
  return value;
};

// getSession reads the token out of storage; getUser asks the server. This runs
// before everything else on the page, so it must not be a round trip of its own.
const meId = async () => (await supabase.auth.getSession()).data.session?.user.id ?? '';

async function header(username: string | null, me: string): Promise<Header> {
  if (!username) {
    // own profile, reached through /profile: the row is readable because it is ours
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, profile_bio, profile_image_url, avatar_color, public')
      .eq('id', me)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new NoSuchUser('Not signed in');
    return {
      id: data.id, username: data.username, bio: data.profile_bio ?? '',
      photo: data.profile_image_url ?? null,
      colour: (data as { avatar_color?: string | null }).avatar_color ?? null,
      isPublic: !!data.public
    };
  }
  const { data, error } = await supabase.rpc('profile_header', { name: username });
  if (error) throw error;
  const row = (data as Record<string, unknown>[] | null)?.[0];
  if (!row) throw new NoSuchUser(username);
  return {
    id: row.id as string,
    username: row.username as string,
    bio: (row.profile_bio as string | null) ?? '',
    photo: (row.profile_image_url as string | null) ?? null,
    colour: (row.avatar_color as string | null) ?? null,
    isPublic: !!row.is_public
  };
}

/**
 * One accepted row either way round is a friendship; an unaccepted one is a
 * request, and which side asked decides whether the button offers to cancel or
 * to accept. The read policy on follows only returns rows the caller is part of.
 */
export async function tieTo(me: string, them: string): Promise<Tie> {
  if (!me || me === them) return 'none';
  const { data, error } = await supabase
    .from('follows')
    .select('follower_id, followee_id, accepted')
    .or(`and(follower_id.eq.${me},followee_id.eq.${them}),and(follower_id.eq.${them},followee_id.eq.${me})`);
  if (error) throw error;
  const rows = data ?? [];
  if (rows.some(r => r.accepted)) return 'friends';
  if (rows.some(r => r.follower_id === me)) return 'sent';
  if (rows.length) return 'received';
  return 'none';
}

/** Titles and covers for media the profile's own shelves do not cover. */
async function resolve(ids: number[], known: Map<number, LibraryItem>) {
  const missing = ids.filter(id => !known.has(id));
  const out = new Map<number, { title: string; type: MediaType; cover: string | null }>();
  for (const id of ids) {
    const k = known.get(id);
    if (k) out.set(id, { title: k.title, type: k.type, cover: k.cover });
  }
  if (!missing.length) return out;

  // A favourite whose shelf row was deleted still has a media row. Dropping it
  // silently would make the Top 4 quietly lose a slot.
  const [{ data: media }, { data: covers }] = await Promise.all([
    supabase.from('media').select('id, name, media_type').in('id', missing),
    supabase.from('media_assets').select('media_id, path').eq('asset_type', 'cover').in('media_id', missing).order('position')
  ]);
  const cover = new Map<number, string>();
  for (const c of covers ?? []) if (!cover.has(c.media_id)) cover.set(c.media_id, c.path);
  for (const m of media ?? []) {
    out.set(m.id, { title: m.name, type: m.media_type as MediaType, cover: cover.get(m.id) ?? null });
  }
  return out;
}

/** The three reads that are only allowed once privacy has been settled. */
async function contents(id: string, mine: boolean) {
  const [items, revRows, favRows] = await Promise.all([
    // My own shelves are usually already in hand — the home renders out of that
    // same cache, and every write keeps it honest — so coming here from the home
    // costs no library round trip at all. Anyone else's must never touch it.
    mine
      ? libraryOwner() === id && cachedLibrary().length
        ? cachedLibrary()
        : fetchLibrary(id)
      : loadLibrary(id),
    supabase.from('reviews').select('media_id, rating, body, created_at').eq('user_id', id)
      .order('created_at', { ascending: false }),
    supabase.from('profile_favourites').select('kind, slot, media_id').eq('user_id', id).order('slot')
  ]);
  if (revRows.error) throw revRows.error;
  if (favRows.error) throw favRows.error;

  const known = new Map(items.map(i => [i.mediaId, i]));
  const named = await resolve(
    [...new Set([...(revRows.data ?? []).map(r => r.media_id), ...(favRows.data ?? []).map(f => f.media_id)])],
    known
  );
  const unknown = { title: 'Unknown', type: 'game' as MediaType, cover: null };

  return {
    items,
    reviews: (revRows.data ?? []).map(r => ({
      mediaId: r.media_id,
      rating: Number(r.rating ?? 0),
      body: r.body ?? null,
      createdAt: r.created_at as string,
      ...(named.get(r.media_id) ?? unknown)
    })),
    favourites: (favRows.data ?? []).map(f => {
      const what = named.get(f.media_id) ?? unknown;
      return { kind: f.kind as MediaType, slot: f.slot as number, mediaId: f.media_id, title: what.title, cover: what.cover };
    })
  };
}

/**
 * Everything the page needs, in as few waits as the privacy rules allow.
 *
 * Reaching /profile is the common case — it is what the dock's button does — and
 * there the id is already known from the session, so the header and the contents
 * go out together and the page costs one wait instead of three.
 */
export async function fetchProfile(username: string | null): Promise<Profile> {
  const me = await meId();

  if (!username && me) {
    const [head, body] = await Promise.all([header(null, me), contents(me, true)]);
    return keep(null, { header: head, me, mine: true, tie: 'none', locked: false, ...body });
  }

  const head = await header(username, me);
  const mine = head.id === me;

  // A private profile has to settle the friendship before it may ask for anything
  // else: a locked one must not spend four round trips on rows the database will
  // refuse anyway. A public one asks for everything at once.
  if (!mine && !head.isPublic) {
    const tie = await tieTo(me, head.id);
    if (tie !== 'friends') {
      return keep(username, { header: head, me, mine, tie, locked: true, items: [], reviews: [], favourites: [] });
    }
    return keep(username, { header: head, me, mine, tie, locked: false, ...(await contents(head.id, mine)) });
  }

  const [tie, body] = await Promise.all([
    mine ? Promise.resolve<Tie>('none') : tieTo(me, head.id),
    contents(head.id, mine)
  ]);
  return keep(username, { header: head, me, mine, tie, locked: false, ...body });
}

// ------------------------------------------------------------------- friendship

/** The trigger on follows decides `accepted`: a new row is always a request. */
export async function askFriend(me: string, them: string) {
  const { error } = await supabase.from('follows').insert({ follower_id: me, followee_id: them });
  if (error) throw error;
}

export async function acceptFriend(me: string, them: string) {
  // they asked, so they are the follower: only the followee may write accepted
  const { error } = await supabase
    .from('follows').update({ accepted: true })
    .eq('follower_id', them).eq('followee_id', me);
  if (error) throw error;
}

/** Cancelling a request and removing a friend are the same delete, either way round. */
export async function dropFriend(me: string, them: string) {
  const { error } = await supabase
    .from('follows').delete()
    .or(`and(follower_id.eq.${me},followee_id.eq.${them}),and(follower_id.eq.${them},followee_id.eq.${me})`);
  if (error) throw error;
}

// ----------------------------------------------------------------------- saving

/** False means taken or reserved. A failed lookup is not an answer: see the caller. */
export async function nameFree(name: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('username_available', { name });
  if (error) throw error;
  return data === true;
}

export type ProfilePatch = {
  username?: string;
  profile_bio?: string;
  /** One of the six swatch keys, or null to go back to the derived colour. */
  avatar_color?: string | null;
  /** Only ever null from here: there is no upload yet, only Remove photo. */
  profile_image_url?: string | null;
  public?: boolean;
};

export async function saveProfile(me: string, patch: ProfilePatch) {
  if (!Object.keys(patch).length) return;
  const { error } = await supabase.from('profiles').update(patch).eq('id', me);
  if (error) throw error;
}

/**
 * The Top 4, rewritten. Deleted and re-inserted rather than diffed: four slots
 * across three columns is twelve rows at most, and a diff of a reordered list is
 * more code than the write it saves.
 */
export async function saveFavourites(favs: { kind: MediaType; slot: number; mediaId: number }[]) {
  // one call, one transaction: a failed insert cannot leave the Top 4 empty
  const { error } = await supabase.rpc('save_favourites', { favs });
  if (error) throw error;
}
