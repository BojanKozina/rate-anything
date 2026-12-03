import { supabase } from '@/lib/supabaseClient';

export type MediaType = 'game' | 'movie' | 'book';

/** user_media.status is the `progress` enum — note: NOT the similarly named `status`
 *  enum, which has an extra 'started' value this column rejects. */
export type Status = 'not_started' | 'shelved' | 'in_progress' | 'finished' | 'gave_up';
export const STATUS = {
  notStarted: 'not_started',
  shelved: 'shelved',
  inProgress: 'in_progress',
  finished: 'finished',
  gaveUp: 'gave_up'
} as const satisfies Record<string, Status>;

const v = (name: string) => `var(--color-${name})`;
/** The chip is the one place a status colour is filled. A 70% tint toward white is
 *  the lightest common rule under which dark ink clears 4.5:1 on all five — measured
 *  6.48 (Not started) to 13.63 (Playing). The raw token fails: #6f6868 reads 3.02. */
const fill = (name: string) => ({
  background: `color-mix(in oklab, ${v(name)} 70%, white)`,
  color: 'var(--color-ink-inverse)'
});

/** Labels and colours for every status, shared by the shelf cards and the details
 *  page so the two can never disagree again. `dot` is the solid swatch, `pill` the
 *  filled badge. */
export const STATUS_META: Record<Status, {
  label: string;
  dot: string;
  help: string;
  pill: { background: string; color: string };
}> = {
  not_started: { label: 'Not started', dot: v('status-not-started'), help: 'On the shelf, not opened yet', pill: fill('status-not-started') },
  shelved:     { label: 'Shelved',     dot: v('status-shelved'),     help: 'Paused, and you mean to come back', pill: fill('status-shelved') },
  in_progress: { label: 'Playing',     dot: v('status-playing'),     help: 'Going through it right now', pill: fill('status-playing') },
  finished:    { label: 'Finished',    dot: v('status-finished'),    help: 'Reached the end', pill: fill('status-finished') },
  gave_up:     { label: 'Gave up',     dot: v('status-gave-up'),     help: 'Stopped, and not going back', pill: fill('status-gave-up') }
};

/** The statuses a user can choose, in order: a shelf life from untouched to
 *  abandoned. `not_started` is pickable so a start can be taken back. */
export const STATUS_ORDER: Status[] = [STATUS.notStarted, STATUS.inProgress, STATUS.finished, STATUS.shelved, STATUS.gaveUp];

/** Only these two read differently per media type; the rest are shared. */
const TYPED_LABEL: Partial<Record<Status, Record<MediaType, string>>> = {
  in_progress: { game: 'Playing', movie: 'Watching', book: 'Reading' },
  finished: { game: 'Finished', movie: 'Watched', book: 'Read' }
};
export const statusLabel = (s: Status, type: MediaType) =>
  TYPED_LABEL[s]?.[type] ?? STATUS_META[s].label;

export type LibraryItem = {
  mediaId: number;
  externalId: string | null; // lets the add sheet recognise what is already shelved
  title: string;
  type: MediaType;
  cover: string | null;
  year: string | null;
  status: Status;
  favourited: boolean;
  rating: number; // 0 = unrated. The shelf row owns it; a review is optional on top.
  addedAt: string; // user_media.created_at
  finishedAt: string | null; // null on rows finished before the column existed
};

export type SearchHit = {
  externalId: string;
  title: string;
  year: string | null;
  cover: string | null;
  summary: string | null;
  releaseDate: string | null;
  rating: number | null;      // IGDB's own 0-100 score
  ratingCount: number | null;
  covers: string[];        // [0] is the primary; the rest are selectable alternates
  screenshots: string[];
  videos: (string | { url: string; name: string | null })[];
  genres: string[];
  themes: string[];
  developers: string[];
  publishers: string[];
};

const year = (d: string | null) => (d ? String(d).slice(0, 4) : null);

/** Everything on the signed-in user's shelves, newest first. */
/** Supabase rejects with a plain {message, code, hint} object, not an Error, so
 *  `e instanceof Error` silently loses the only useful part. */
export const errText = (e: unknown, fallback: string): string => {
  const m = e && typeof e === 'object' ? (e as { message?: unknown }).message : null;
  return typeof m === 'string' && m ? m : fallback;
};

/** Last fetch, so a remount paints shelves immediately instead of the empty state.
 *  Writes keep it honest, which is why it lives here and not in HomePage. */
let cache: LibraryItem[] = [];
/** Whose shelves the cache holds, so a card deep inside a shelf can write its own
 *  row without four levels of prop drilling. */
let owner = '';
export const cachedLibrary = () => cache;
/** A card writes its own row, but the page holding the shelves has its own copy of
 *  the list and would otherwise keep a finished game sitting under "Playing". */
const watchers = new Set<() => void>();
export const onLibraryChange = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
const published = () => watchers.forEach(fn => fn());
export const libraryOwner = () => owner;
export const clearLibraryCache = () => {
  cache = [];
  owner = '';
};

export async function fetchLibrary(userId: string): Promise<LibraryItem[]> {
  owner = userId;
  const { data: links, error } = await supabase
    .from('user_media')
    .select('media_id, status, rating, favourited, created_at, finished_at, cover_asset_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  if (!links?.length) return (cache = []);

  const ids = links.map(l => l.media_id);
  // separate queries rather than a PostgREST embed, which needs the FK declared
  const [{ data: media }, { data: covers }] = await Promise.all([
    supabase.from('media').select('id, name, media_type, release_date, external_id').in('id', ids),
    supabase
      .from('media_assets')
      .select('id, media_id, path, position')
      .eq('asset_type', 'cover')
      .in('media_id', ids)
      .order('position')
  ]);

  const byId = new Map((media ?? []).map(m => [m.id, m]));
  // cover resolution: the one the user picked, else position 0
  const byAssetId = new Map((covers ?? []).map(c => [c.id, c.path]));
  const defaultCover = new Map<number, string>();
  for (const c of covers ?? []) if (!defaultCover.has(c.media_id)) defaultCover.set(c.media_id, c.path);

  return (cache = links.flatMap(l => {
    const m = byId.get(l.media_id);
    if (!m) return [];
    return [{
      mediaId: m.id,
      externalId: m.external_id ?? null,
      title: m.name,
      type: m.media_type as MediaType,
      cover: (l.cover_asset_id ? byAssetId.get(l.cover_asset_id) : null) ?? defaultCover.get(m.id) ?? null,
      year: year(m.release_date),
      status: l.status as Status,
      favourited: !!l.favourited,
      addedAt: l.created_at as string,
      finishedAt: (l.finished_at as string | null) ?? null,
      rating: (l.rating as number | null) ?? 0
    }];
  }));
}

/**
 * Keyed on the query, not the catalog: the same search always yields the same
 * results, so reusing them can never hide a title the way a catalog-backed cache
 * would. Session-lived — a reload starts clean.
 */
const searchCache = new Map<string, SearchHit[]>();
const cacheKey = (q: string) => q.trim().toLowerCase();

export const isSearchCached = (query: string) => searchCache.has(cacheKey(query));

/** IGDB blocks browser CORS and needs a secret, so the search runs in an Edge Function. */
export async function searchGames(query: string, force = false): Promise<SearchHit[]> {
  const key = cacheKey(query);
  if (!force) {
    const hit = searchCache.get(key);
    if (hit) return hit;
  }
  // `force` only ever comes from the "Search deeper" button, which wants more rows
  // as well as a fresh fetch
  const { data, error } = await supabase.functions.invoke('igdb-search', {
    body: { query, deep: force }
  });
  if (error) throw error;
  const results = (data?.results ?? []) as SearchHit[];
  searchCache.set(key, results);
  return results;
}

/**
 * Adds a catalog item to the user's shelves. The media row is shared between
 * users and deduped on (external_source, external_id), so it is upserted rather
 * than inserted — a second user adding the same game reuses the first row.
 */
/** Writes the shared catalog rows — media, covers, categories, credits, assets —
 *  without putting the item on anyone's shelf. Opening a search result does this so
 *  the details page has something to show before the user commits to adding it. */
export async function saveCatalogItem(type: MediaType, source: string, hit: SearchHit) {
  const { data: media, error: mediaError } = await supabase
    .from('media')
    .upsert(
      {
        media_type: type,
        name: hit.title,
        summary: hit.summary,
        release_date: hit.releaseDate,
        external_rating: hit.rating,
        external_rating_count: hit.ratingCount,
        external_source: source,
        external_id: hit.externalId
      },
      { onConflict: 'external_source,external_id' }
    )
    .select('id')
    .single();
  if (mediaError) throw mediaError;
  const mediaId = media.id as number;

  // Covers are load-bearing now that media.cover_url is gone, so they are allowed to
  // throw. Both only need mediaId, so they run together rather than one after the other.
  const covers = hit.covers ?? (hit.cover ? [hit.cover] : []);
  const [{ error: coverError }] = await Promise.all([
    covers.length
      ? supabase.from('media_assets').upsert(
          covers.map((path, i) => ({ media_id: mediaId, asset_type: 'cover', path, position: i })),
          { onConflict: 'media_id,asset_type,path' }
        )
      : Promise.resolve({ error: null }),
    saveCatalogDetail(mediaId, type, hit).catch(e =>
      // loud on purpose: this failing silently once already hid an un-redeployed
      // function for a whole session
      console.error('[RateAnything] catalog detail failed for', hit.title, e)
    )
  ]);
  if (coverError) throw coverError;

  return mediaId;
}

/** The per-user half: puts an existing catalog row on the shelf. */
export async function shelveMedia(userId: string, mediaId: number, status: Status = STATUS.notStarted) {
  const { error } = await supabase
    .from('user_media')
    .upsert({ user_id: userId, media_id: mediaId, status }, { onConflict: 'user_id,media_id' });
  if (error) throw error;
}

/** Fans one search hit out across categories, themes, people and media_assets. */
async function saveCatalogDetail(mediaId: number, type: MediaType, hit: SearchHit) {
  // an older deployed function returns none of these fields, so default every one
  const assets = [
    ...(hit.screenshots ?? []).map((path, i) => ({ media_id: mediaId, asset_type: 'screenshot', path, position: i })),
    ...(hit.videos ?? []).map((v, i) => ({
      media_id: mediaId,
      asset_type: 'trailer',
      path: typeof v === 'string' ? v : v.url,
      name: typeof v === 'string' ? null : (v.name ?? null),
      position: i
    }))
  ];

  const credits: { name: string; role: string }[] = [
    ...(hit.developers ?? []).map(name => ({ name, role: 'developer' })),
    ...(hit.publishers ?? []).map(name => ({ name, role: 'publisher' }))
  ];

  const [cats, themes, people] = await Promise.all([
    upsertNamed('categories', (hit.genres ?? []).map(name => ({ name, media_type: type })), 'media_type,name'),
    upsertNamed('themes', (hit.themes ?? []).map(name => ({ name })), 'name'),
    upsertNamed('people', [...new Set(credits.map(c => c.name))].map(name => ({ name })), 'name'),
    assets.length
      ? supabase.from('media_assets').upsert(assets, { onConflict: 'media_id,asset_type,path' })
      : null
  ]);

  const personId = new Map(people.map(p => [p.name, p.id]));
  await Promise.all([
    cats.length
      ? supabase.from('media_categories').upsert(
          cats.map(c => ({ media_id: mediaId, category_id: c.id })),
          { onConflict: 'media_id,category_id' }
        )
      : null,
    themes.length
      ? supabase.from('media_themes').upsert(
          themes.map(t => ({ media_id: mediaId, theme_id: t.id })),
          { onConflict: 'media_id,theme_id' }
        )
      : null,
    credits.length
      ? supabase.from('media_credits').upsert(
          credits
            .filter(c => personId.has(c.name))
            .map((c, i) => ({
              media_id: mediaId,
              person_id: personId.get(c.name)!,
              role: c.role,
              position: i
            })),
          { onConflict: 'media_id,person_id,role' }
        )
      : null
  ]);
}

/** Upsert-by-name and read the ids back; these tables carry no external id to dedupe on. */
async function upsertNamed(
  table: 'categories' | 'themes' | 'people',
  rows: Record<string, string>[],
  onConflict: string
): Promise<{ id: number; name: string }[]> {
  if (!rows.length) return [];
  const { data, error } = await supabase
    .from(table)
    .upsert(rows, { onConflict, ignoreDuplicates: false })
    .select('id, name');
  if (error) throw error;
  return (data ?? []) as { id: number; name: string }[];
}

export async function removeFromLibrary(userId: string, mediaId: number) {
  const { error } = await supabase
    .from('user_media')
    .delete()
    .eq('user_id', userId)
    .eq('media_id', mediaId);
  if (error) throw error;
}

// ---------------------------------------------------------------- details page

export type Asset = { id: number; asset_type: string; path: string; position: number; name: string | null };
export type Review = {
  id: number;
  user_id: string;
  rating: number;
  title: string | null;
  body: string | null;
  created_at: string;
  spoiler: boolean;
  edited: boolean;
  /** The status the author had when they posted, frozen at that moment — not their
   *  shelf state today, which they are free to change without rewriting history. */
  progress: Status | null;
  username: string;
  avatar: string | null;
};
export type GameDetail = {
  id: number;
  name: string;
  description: string | null;
  summary: string | null;
  releaseDate: string | null;
  externalRating: number | null;
  externalRatingCount: number | null;
  externalSource: string | null;
  categories: string[];
  themes: { name: string; accuracy: number }[];
  credits: { role: string; name: string }[];
  covers: Asset[];
  screenshots: Asset[];
  trailers: Asset[];
  reviews: Review[];
  mine: { status: Status; rating: number; favourited: boolean; coverAssetId: number | null } | null;
};

const DETAIL_SELECT =
  'id,name,description,summary,release_date,external_rating,external_rating_count,external_source,' +
  'media_categories(categories(name)),media_themes(accuracy,themes(name)),' +
  'media_credits(role,position,people(name)),media_assets(id,asset_type,path,position,name)';

export async function fetchGameDetail(mediaId: number, userId: string): Promise<GameDetail> {
  const [{ data: m, error }, { data: reviews, error: reviewErr }, { data: mine, error: mineErr }] =
    await Promise.all([
      supabase.from('media').select(DETAIL_SELECT).eq('id', mediaId).single(),
      supabase
        .from('reviews')
        .select('id,user_id,rating,title,body,created_at,contains_spoiler,status,edited')
        .eq('media_id', mediaId)
        .order('created_at', { ascending: false }),
      supabase
        .from('user_media')
        .select('status,rating,favourited,cover_asset_id')
        .eq('media_id', mediaId)
        .eq('user_id', userId)
        .maybeSingle()
    ]);
  // these two used to be dropped on the floor, so an RLS refusal read as "no rating,
  // no shelf state" instead of an error
  if (error ?? reviewErr ?? mineErr) throw error ?? reviewErr ?? mineErr;

  // Handles come from the profile_names view, never from profiles: the table stays
  // private behind can_see_profile, the view exposes only the handle and avatar.
  const authors = [...new Set((reviews ?? []).map((r: Row) => r.user_id as string))];
  const names = new Map<string, { username: string; avatar: string | null }>();
  if (authors.length) {
    const { data: who, error: whoErr } = await supabase
      .from('profile_names')
      .select('id,username,profile_image_url')
      .in('id', authors);
    // cosmetic, so a failure degrades the card rather than killing the page
    if (whoErr) console.error('profile_names lookup failed', whoErr);
    for (const p of (who ?? []) as Row[]) {
      names.set(p.id, { username: p.username, avatar: p.profile_image_url ?? null });
    }
  }

  type Row = Record<string, any>;
  const assets: Asset[] = ((m as Row).media_assets ?? []).sort(
    (a: Asset, b: Asset) => a.position - b.position
  );

  return {
    id: (m as Row).id,
    name: (m as Row).name,
    description: (m as Row).description,
    summary: (m as Row).summary,
    releaseDate: (m as Row).release_date,
    externalRating: (m as Row).external_rating,
    externalRatingCount: (m as Row).external_rating_count,
    externalSource: (m as Row).external_source,
    categories: ((m as Row).media_categories ?? []).map((c: Row) => c.categories?.name).filter(Boolean),
    themes: ((m as Row).media_themes ?? [])
      .map((t: Row) => ({ name: t.themes?.name as string, accuracy: t.accuracy as number }))
      .filter((t: Row) => t.name)
      .sort((a: Row, b: Row) => b.accuracy - a.accuracy),
    credits: ((m as Row).media_credits ?? [])
      .sort((a: Row, b: Row) => (a.position ?? 0) - (b.position ?? 0))
      .map((c: Row) => ({ role: c.role as string, name: c.people?.name as string }))
      .filter((c: Row) => c.name),
    covers: assets.filter(a => a.asset_type === 'cover'),
    screenshots: assets.filter(a => a.asset_type === 'screenshot'),
    trailers: assets.filter(a => a.asset_type === 'trailer'),
    reviews: (reviews ?? []).map((r: Row) => ({
      id: r.id,
      user_id: r.user_id,
      rating: r.rating,
      title: r.title,
      body: r.body,
      created_at: r.created_at,
      spoiler: !!r.contains_spoiler,
      edited: !!r.edited,
      progress: (r.status as Status | null) ?? null,
      username: names.get(r.user_id)?.username ?? 'Someone',
      avatar: names.get(r.user_id)?.avatar ?? null
    })),
    mine: mine
      ? {
          status: (mine as Row).status as Status,
          rating: ((mine as Row).rating as number | null) ?? 0,
          favourited: !!(mine as Row).favourited,
          coverAssetId: (mine as Row).cover_asset_id ?? null
        }
      : null
  };
}

/** Upsert because the row may not exist: viewing a game does not shelve it. */
export async function setShelfState(
  userId: string,
  mediaId: number,
  patch: { status?: Status; rating?: number | null; favourited?: boolean; cover_asset_id?: number | null }
) {
  // Finishing stamps the date and un-finishing clears it, so "Recently finished"
  // orders by when it was finished rather than when it was added. Going back to
  // not started drops the score with it: you cannot have rated what you never began.
  const stamped =
    patch.status === undefined
      ? patch
      : {
          ...patch,
          finished_at: patch.status === STATUS.finished ? new Date().toISOString() : null,
          ...(patch.status === STATUS.notStarted ? { rating: null } : {})
        };

  // The cache moves first and every card reads from it, so one game shown in three
  // rows can never disagree with itself. A refusal puts the old list straight back.
  const wrote = stamped as { finished_at?: string | null; rating?: number | null };
  const before = cache;
  if (patch.status || wrote.rating !== undefined || patch.favourited !== undefined) {
    cache = cache.map(i =>
      i.mediaId === mediaId
        ? {
            ...i,
            ...(patch.status ? { status: patch.status, finishedAt: wrote.finished_at ?? null } : {}),
            ...(wrote.rating === undefined ? {} : { rating: wrote.rating ?? 0 }),
            ...(patch.favourited === undefined ? {} : { favourited: patch.favourited })
          }
        : i
    );
    published();
  }

  const { error } = await supabase
    .from('user_media')
    .upsert({ user_id: userId, media_id: mediaId, ...stamped }, { onConflict: 'user_id,media_id' });
  if (error) {
    cache = before;
    published();
    throw error;
  }
}

/** The caller knows the path; the cache only stores the resolved URL. */
export function cacheCover(mediaId: number, cover: string | null) {
  cache = cache.map(i => (i.mediaId === mediaId ? { ...i, cover } : i));
  published();
}

/** The written review. The score itself lives on the shelf row and is copied in
 *  here as well, so a review keeps the rating it was written at. */
export async function saveReview(
  userId: string,
  mediaId: number,
  review: {
    rating: number;
    title?: string | null;
    body?: string | null;
    contains_spoiler?: boolean;
    /** Snapshot of the author's shelf status, frozen at post time. */
    status?: Status | null;
    edited?: boolean;
  }
) {
  const { error } = await supabase
    .from('reviews')
    .upsert({ user_id: userId, media_id: mediaId, ...review }, { onConflict: 'user_id,media_id' });
  if (error) throw error;
}

export async function deleteReview(userId: string, mediaId: number) {
  const { error } = await supabase.from('reviews').delete().eq('user_id', userId).eq('media_id', mediaId);
  if (error) throw error;
}
