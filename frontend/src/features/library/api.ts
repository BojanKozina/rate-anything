import { supabase } from '@/lib/supabaseClient';
import { STATUS, shelfWrite } from './shelf';
import type { ShelfPatch, Status } from './shelf';

export type MediaType = 'game' | 'movie' | 'book';

/** [who made it, who released it], in the order the details page shows them. */
export const CREDIT_ROLES: Record<MediaType, [string, string]> = {
  game: ['developer', 'publisher'],
  movie: ['director', 'studio'],
  book: ['author', 'publisher']
};

export { STATUS, shelfWrite } from './shelf';
export type { ShelfPatch, Status } from './shelf';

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
  ratedAt: string | null; // null on rows rated before the column existed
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
  /** Billed order. `photo` is a TMDB path like "/abc.jpg", never a full URL. */
  cast?: { name: string; character: string | null; photo: string | null }[];
};

/** The one place the image host lives, so a size is a render-time choice and a bad
 *  host is one edit rather than a DELETE over every stored row. */
export const castPhoto = (path: string | null, size: 'w185' | 'w342' = 'w342') =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : null;

/** media_credits.role for an actor. Everything else in that table is crew. */
export const CAST_ROLE = 'cast';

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
/** Bumped by every write. A fetch that started before a write must not land after
 *  it: the reply would carry the row as it was and silently undo the change. */
let version = 0;
const published = () => {
  version++;
  watchers.forEach(fn => fn());
};
export const libraryOwner = () => owner;
export const clearLibraryCache = () => {
  cache = [];
  owner = '';
};

export async function fetchLibrary(userId: string): Promise<LibraryItem[]> {
  owner = userId;
  const startedAt = version;
  const { data: links, error } = await supabase
    .from('user_media')
    .select('media_id, status, rating, favourited, created_at, finished_at, rated_at, cover_asset_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  if (version !== startedAt) return cache; // a card wrote while this was in flight
  if (!links?.length) return (cache = []);

  const ids = links.map(l => l.media_id);
  // separate queries rather than a PostgREST embed, which needs the FK declared
  const [{ data: media, error: mediaError }, { data: covers, error: coversError }] = await Promise.all([
    supabase.from('media').select('id, name, media_type, release_date, external_id').in('id', ids),
    supabase
      .from('media_assets')
      .select('id, media_id, path, position')
      .eq('asset_type', 'cover')
      .in('media_id', ids)
      .order('position')
  ]);
  // Swallowing these turned a failed lookup into an empty library: the flatMap below
  // drops every row whose title is missing, so the home page said "No games yet".
  if (mediaError) throw mediaError;
  if (coversError) throw coversError;

  const byId = new Map((media ?? []).map(m => [m.id, m]));
  // cover resolution: the one the user picked, else position 0
  const byAssetId = new Map((covers ?? []).map(c => [c.id, c.path]));
  const defaultCover = new Map<number, string>();
  for (const c of covers ?? []) if (!defaultCover.has(c.media_id)) defaultCover.set(c.media_id, c.path);

  if (version !== startedAt) return cache;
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
      ratedAt: (l.rated_at as string | null) ?? null,
      rating: Number(l.rating ?? 0)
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
/** A session of typing can reach hundreds of queries, each holding up to 40 hits. */
const SEARCH_CACHE_MAX = 50;

/** Who each catalog row came from, stored on media.external_source. */
export const SOURCE: Record<MediaType, string> = { game: 'igdb', movie: 'tmdb', book: 'openlibrary' };

/** The Edge Function behind each type. Both providers block browser CORS and need a
 *  secret, so neither can be called from here directly. */
const SEARCH_FN: Partial<Record<MediaType, string>> = { game: 'igdb-search', movie: 'tmdb-search' };

/** Whether this type can be searched at all, so the add sheet can say so plainly. */
export const searchable = (type: MediaType) => type in SEARCH_FN;

export async function searchMedia(type: MediaType, query: string, force = false): Promise<SearchHit[]> {
  const fn = SEARCH_FN[type];
  if (!fn) return [];
  // the cache is shared across types, so the key has to carry the type too
  const key = `${type}:${cacheKey(query)}`;
  if (!force) {
    const hit = searchCache.get(key);
    if (hit) return hit;
  }
  // `force` only ever comes from the "Search deeper" button, which wants more rows
  // as well as a fresh fetch
  const { data, error } = await supabase.functions.invoke(fn, { body: { query, deep: force } });
  if (error) throw error;
  const results = (data?.results ?? []) as SearchHit[];
  // oldest first, so dropping the first key drops the least recently fetched query
  if (searchCache.size >= SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value as string);
  searchCache.set(key, results);
  return results;
}

/**
 * The full record for one search result, fetched only for the title actually being
 * added. TMDB serves cast, trailers and extra artwork from a per-film endpoint, so
 * asking for them at search time would mean one request per row on every keystroke.
 * IGDB returns everything in the search itself, so a game hit is already complete.
 */
export async function enrichHit(type: MediaType, hit: SearchHit): Promise<SearchHit> {
  if (type !== 'movie') return hit;
  const { data, error } = await supabase.functions.invoke('tmdb-search', {
    body: { id: hit.externalId }
  });
  if (error || !data?.result) {
    // loud on purpose: the shallow hit still adds, but with one poster, one backdrop
    // and no trailers or cast, which looks like a wiring bug rather than a failed call
    console.error('[RateAnything] tmdb detail failed for', hit.title, error);
    return hit;
  }
  return data.result as SearchHit;
}

/**
 * Adds a catalog item to the user's shelves. The media row is shared between
 * users and deduped on (external_source, external_id), so it is upserted rather
 * than inserted — a second user adding the same game reuses the first row.
 */
/**
 * Finds the catalog row for a search hit, inserting it only if nobody has added this
 * game before.
 *
 * Deliberately never an update. `media` is shared by every user and writable from the
 * browser, so an upsert let anyone rewrite the name, summary or score of a game other
 * people have shelved. The cost is that catalog text is frozen at whatever the first
 * person to add it saw; refreshing it is a server's job, not a client's.
 *
 * Exported for its test only: the race branch cannot be reached by hand.
 */
export async function catalogRow(type: MediaType, source: string, hit: SearchHit) {
  const find = () =>
    supabase
      .from('media')
      .select('id')
      .eq('external_source', source)
      .eq('external_id', hit.externalId)
      .maybeSingle();

  const { data: found, error: findError } = await find();
  if (findError) throw findError;
  if (found) return found.id as number;

  const { data: made, error: insertError } = await supabase
    .from('media')
    .insert({
      media_type: type,
      name: hit.title,
      summary: hit.summary,
      release_date: hit.releaseDate,
      external_rating: hit.rating,
      external_rating_count: hit.ratingCount,
      external_source: source,
      external_id: hit.externalId
    })
    .select('id')
    .single();
  if (!insertError) return made.id as number;

  // Someone else inserted the same game between the two calls, so the unique index
  // refused ours. Their row is the one to use.
  const { data: raced } = await find();
  if (raced) return raced.id as number;
  throw insertError;
}

/** Catalog detail is written in the background so that adding stays fast, which
 *  leaves a failure with nowhere to surface. The details page reads this and says so,
 *  because the alternative is an item that looks added but is quietly half empty. */
const detailFailed = new Map<number, string>();
export const detailError = (mediaId: number) => detailFailed.get(mediaId) ?? null;

/** Writes the shared catalog rows — media, covers, categories, credits, assets —
 *  without putting the item on anyone's shelf. Opening a search result does this so
 *  the details page has something to show before the user commits to adding it. */
export async function saveCatalogItem(type: MediaType, source: string, hit: SearchHit) {
  const mediaId = await catalogRow(type, source, hit);

  // Covers are load-bearing now that media.cover_url is gone, so they are allowed to
  // throw. Both only need mediaId, so they run together rather than one after the other.
  const covers = hit.covers ?? (hit.cover ? [hit.cover] : []);
  const [{ error: coverError }] = await Promise.all([
    covers.length
      ? supabase.from('media_assets').upsert(
          covers.map((path, i) => ({ media_id: mediaId, asset_type: 'cover', path, position: i })),
          // ignoreDuplicates: an asset row that exists belongs to the shared catalog and
          // must not be rewritten from a browser. See catalogRow above.
          { onConflict: 'media_id,asset_type,path', ignoreDuplicates: true }
        )
      : Promise.resolve({ error: null }),
    saveCatalogDetail(mediaId, type, hit).then(
      () => detailFailed.delete(mediaId),
      e => {
        // loud on purpose: this failing silently once already hid an un-redeployed
        // function for a whole session
        console.error('[RateAnything] catalog detail failed for', hit.title, e);
        detailFailed.set(mediaId, errText(e, 'Some details could not be saved.'));
      }
    )
  ]);
  if (coverError) throw coverError;

  // A movie always arrives through enrichHit, so a missing `cast` field (not an empty
  // one) means that call failed and this is the shallow search row. catalogRow never
  // updates an existing row, so the thin version is what the page will show for good.
  if (type === 'movie' && !hit.cast) detailFailed.set(mediaId, 'Some details could not be loaded.');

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

  // the two credit arrays mean "who made it" and "who put it out"; what those are
  // called depends on the medium, and the details page lists the roles by name
  const [made, released] = CREDIT_ROLES[type];
  const credits: { name: string; role: string }[] = [
    ...(hit.developers ?? []).map(name => ({ name, role: made })),
    ...(hit.publishers ?? []).map(name => ({ name, role: released }))
  ];

  const cast = hit.cast ?? [];
  // an actor billed twice keeps one row; their parts are joined so neither is lost
  const parts = new Map<string, string[]>();
  for (const c of cast) {
    if (c.character) parts.set(c.name, [...(parts.get(c.name) ?? []), c.character]);
  }
  // a person seen for the first time brings their photo with them; `people` is
  // insert-only under the catalogue lockdown, so one that exists keeps what it has
  const everyone = new Map<string, string | null>();
  for (const c of credits) if (!everyone.has(c.name)) everyone.set(c.name, null);
  for (const c of cast) if (!everyone.get(c.name)) everyone.set(c.name, c.photo);

  const [cats, themes, people] = await Promise.all([
    upsertNamed('categories', (hit.genres ?? []).map(name => ({ name, media_type: type })), 'media_type,name'),
    upsertNamed('themes', (hit.themes ?? []).map(name => ({ name })), 'name'),
    upsertNamed(
      'people',
      [...everyone].map(([name, photo]) => (photo ? { name, photo_path: photo } : { name })),
      'name'
    ),
    assets.length
      ? supabase
          .from('media_assets')
          .upsert(assets, { onConflict: 'media_id,asset_type,path', ignoreDuplicates: true })
      : null
  ]);

  const personId = new Map(people.map(p => [p.name, p.id]));
  await Promise.all([
    cats.length
      ? supabase.from('media_categories').upsert(
          cats.map(c => ({ media_id: mediaId, category_id: c.id })),
          { onConflict: 'media_id,category_id', ignoreDuplicates: true }
        )
      : null,
    themes.length
      ? supabase.from('media_themes').upsert(
          themes.map(t => ({ media_id: mediaId, theme_id: t.id })),
          { onConflict: 'media_id,theme_id', ignoreDuplicates: true }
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
          { onConflict: 'media_id,person_id,role', ignoreDuplicates: true }
        )
      : null,
    // position carries the billing order, which is the only order a cast list has
    parts.size || cast.length
      ? supabase.from('media_credits').upsert(
          cast
            .filter((c, i) => personId.has(c.name) && cast.findIndex(o => o.name === c.name) === i)
            .map((c, i) => ({
              media_id: mediaId,
              person_id: personId.get(c.name)!,
              role: CAST_ROLE,
              character_name: (parts.get(c.name) ?? []).join(' / ') || null,
              position: i
            })),
          { onConflict: 'media_id,person_id,role', ignoreDuplicates: true }
        )
      : null
  ]);
}

/**
 * Insert any of these names that are new, then read the ids of all of them; these
 * tables carry no external id to dedupe on.
 *
 * Two calls rather than one upsert because an upsert that merges is an UPDATE, and
 * the catalogue policies refuse those — see catalogRow. Nothing is lost by refusing:
 * the name is the only column, so an update could only rewrite it to itself.
 */
async function upsertNamed(
  table: 'categories' | 'themes' | 'people',
  rows: Record<string, string | undefined>[],
  onConflict: string
): Promise<{ id: number; name: string }[]> {
  if (!rows.length) return [];
  const { error } = await supabase.from(table).upsert(rows, { onConflict, ignoreDuplicates: true });
  if (error) throw error;

  const read = supabase
    .from(table)
    .select('id, name')
    .in('name', rows.map(r => r.name!));
  // every row in one call shares the media type, so one equality covers the batch
  const { data, error: readError } = rows[0].media_type
    ? await read.eq('media_type', rows[0].media_type)
    : await read;
  if (readError) throw readError;
  return (data ?? []) as { id: number; name: string }[];
}

/** Taking a game off the shelf takes the review with it: a review is what the owner
 *  thought of something they were tracking, and leaving it behind would keep their
 *  verdict public on a game they no longer list. Reviews live in their own table with
 *  no cascade from this one, so both deletes are explicit. The shelf row goes first —
 *  if the second call fails the review is still there to see, rather than silently gone. */
export async function removeFromLibrary(userId: string, mediaId: number) {
  const { error } = await supabase
    .from('user_media')
    .delete()
    .eq('user_id', userId)
    .eq('media_id', mediaId);
  if (error) throw error;
  cache = cache.filter(i => i.mediaId !== mediaId);
  detailFailed.delete(mediaId);
  published();
  await deleteReview(userId, mediaId);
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
/** One page of reviews. The filters and sort on the page work over what is loaded,
 *  so the page is large: it is a ceiling against one game with thousands of reviews,
 *  not a scroll unit. */
export const REVIEW_PAGE = 200;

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
  /** Actors in billing order, kept out of `credits` so the crew block stays short. */
  cast: { name: string; character: string | null; photo: string | null }[];
  covers: Asset[];
  screenshots: Asset[];
  trailers: Asset[];
  reviews: Review[];
  /** True when the game has more reviews than were fetched, so the page can offer them. */
  moreReviews: boolean;
  mine: { status: Status; rating: number; favourited: boolean; coverAssetId: number | null } | null;
};

const DETAIL_SELECT =
  'id,name,description,summary,release_date,external_rating,external_rating_count,external_source,' +
  'media_categories(categories(name)),media_themes(accuracy,themes(name)),' +
  'media_credits(role,position,character_name,people(name,photo_path)),' +
  'media_assets(id,asset_type,path,position,name)';

export async function fetchGameDetail(mediaId: number, userId: string, reviewLimit = REVIEW_PAGE): Promise<GameDetail> {
  const [{ data: m, error }, { data: reviews, error: reviewErr }, { data: mine, error: mineErr }] =
    await Promise.all([
      supabase.from('media').select(DETAIL_SELECT).eq('id', mediaId).single(),
      supabase
        .from('reviews')
        .select('id,user_id,rating,title,body,created_at,contains_spoiler,status,edited')
        .eq('media_id', mediaId)
        .order('created_at', { ascending: false })
        // one row past the limit, which is how the page knows there are older ones
        .range(0, reviewLimit),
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
      .filter((c: Row) => c.role !== CAST_ROLE)
      .sort((a: Row, b: Row) => (a.position ?? 0) - (b.position ?? 0))
      .map((c: Row) => ({ role: c.role as string, name: c.people?.name as string }))
      .filter((c: Row) => c.name),
    cast: ((m as Row).media_credits ?? [])
      .filter((c: Row) => c.role === CAST_ROLE && c.people?.name)
      .sort((a: Row, b: Row) => (a.position ?? 0) - (b.position ?? 0))
      .map((c: Row) => ({
        name: c.people.name as string,
        character: (c.character_name as string) ?? null,
        photo: (c.people.photo_path as string) ?? null
      })),
    covers: assets.filter(a => a.asset_type === 'cover'),
    screenshots: assets.filter(a => a.asset_type === 'screenshot'),
    trailers: assets.filter(a => a.asset_type === 'trailer'),
    moreReviews: (reviews ?? []).length > reviewLimit,
    reviews: (reviews ?? []).slice(0, reviewLimit).map((r: Row) => ({
      id: r.id,
      user_id: r.user_id,
      rating: Number(r.rating ?? 0),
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
          rating: Number((mine as Row).rating ?? 0),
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
  patch: ShelfPatch
) {
  const cached = cache.find(i => i.mediaId === mediaId);
  // The details page can be opened by URL before the shelves have loaded, so with no
  // cached row the finish date has to come from the row itself.
  const was = cached
    ? { status: cached.status, finishedAt: cached.finishedAt }
    : patch.status === STATUS.finished
      ? await shelfRow(userId, mediaId)
      : null;

  const stamped = shelfWrite(patch, was, new Date().toISOString());

  // The cache moves first and every card reads from it, so one game shown in three
  // rows can never disagree with itself.
  const wrote = stamped as { finished_at?: string | null; rated_at?: string | null; rating?: number | null };
  const touched = !!(patch.status || wrote.rating !== undefined || patch.favourited !== undefined);
  if (touched && cached) {
    cache = cache.map(i =>
      i.mediaId === mediaId
        ? {
            ...i,
            ...(patch.status ? { status: patch.status, finishedAt: wrote.finished_at ?? null } : {}),
            ...(wrote.rating === undefined ? {} : { rating: wrote.rating ?? 0, ratedAt: wrote.rated_at ?? null }),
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
    // Put back this row only. Restoring the whole list would also undo a different
    // write that succeeded while this one was in flight.
    if (touched && cached) {
      cache = cache.map(i => (i.mediaId === mediaId ? cached : i));
      published();
    }
    throw error;
  }
}

async function shelfRow(userId: string, mediaId: number) {
  const { data } = await supabase
    .from('user_media')
    .select('status, finished_at')
    .eq('user_id', userId)
    .eq('media_id', mediaId)
    .maybeSingle();
  return data
    ? { status: data.status as Status, finishedAt: (data.finished_at as string | null) ?? null }
    : null;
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
