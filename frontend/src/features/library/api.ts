import { supabase } from '@/lib/supabaseClient';
import { STATUS, shelfWrite } from './shelf';
import { CAST_ROLE, year } from './labels';
import { searchKey } from './search';
import type { MediaType } from './labels';
import type { Precision, ShelfPatch, Status } from './shelf';
import { isPrimary } from './series';
import type { SeriesBook } from './series';

export { STATUS, canFinishOn, finishBounds, finishedLabel, noon, releaseState, shelfWrite, ymd } from './shelf';
export type { Finish, Precision, ShelfPatch, Status } from './shelf';
export type { SeriesBook } from './series';
export {
  CAST_ROLE,
  CREDIT_ROLES,
  STATUS_META,
  STATUS_ORDER,
  castPhoto,
  errText,
  statusLabel,
  year
} from './labels';
export type { MediaType } from './labels';
export { matches, searchKey } from './search';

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
  finishedPrecision: Precision | null; // null means a full day, which is every old row
  releaseDate: string | null; // the floor under the finish-date picker
  /** Title, makers and series, lower-cased and joined — what the shelf search box
   *  matches against. Built at fetch so a keystroke is one `includes` per row. */
  search: string;
  ratedAt: string | null; // null on rows rated before the column existed
};

/** One search result, as the add sheet lists it. Saving takes only the id: the server
 *  fetches the title from its source again, so nobody can save made-up details. */
export type SearchHit = {
  externalId: string;
  title: string;
  year: string | null;
  cover: string | null;
  releaseDate: string | null;
  rating: number | null;      // 0-100
  ratingCount: number | null;
  developers: string[];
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
  fetchedAt = 0;
};

/**
 * How long a cached answer is treated as current, here and in the widgets.
 *
 * Every write moves the cache itself, so inside the window the cache is as right
 * as a refetch would be — all a refetch adds is a change made on another device.
 * Long enough that walking to a details page and back costs nothing, short enough
 * that the other device turns up without a reload.
 */
export const FRESH_MS = 60_000;
let fetchedAt = 0;

/** Every row of a query. Supabase returns at most 1,000 at once and doesn't say it stopped,
 *  so a big library would lose covers and then whole titles. The query needs a fixed order. */
export async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return rows;
  }
}

/**
 * The same rows for anybody, without touching the cache.
 *
 * A profile page reads someone else's shelves, and RLS decides whether it gets
 * them. It must not land in `cache`, which belongs to the signed-in user: the
 * home renders straight out of it.
 */
export async function loadLibrary(userId: string): Promise<LibraryItem[]> {
  const links = await allRows((from, to) =>
    supabase
      .from('user_media')
      .select('media_id, status, rating, favourited, created_at, finished_at, finished_precision, rated_at, cover_asset_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .order('media_id')
      .range(from, to)
  );
  if (!links.length) return [];

  // two hundred at a time: the ids travel in the address, which has a length limit
  const groups = Array.from({ length: Math.ceil(links.length / 200) }, (_, i) =>
    links.slice(i * 200, (i + 1) * 200).map(l => l.media_id)
  );
  // separate queries rather than a PostgREST embed, which needs the FK declared
  const [media, covers, credits] = await Promise.all([
    Promise.all(groups.map(ids => allRows((from, to) =>
      supabase.from('media').select('id, name, media_type, release_date, external_id, series_name').in('id', ids).order('id').range(from, to)
    ))),
    Promise.all(groups.map(ids => allRows((from, to) =>
      supabase
        .from('media_assets')
        .select('id, media_id, path, position')
        .eq('asset_type', 'cover')
        .in('media_id', ids)
        .order('position')
        .order('id')
        .range(from, to)
    ))),
    // Authors, directors, studios, developers, publishers — whoever made the thing.
    // Cast is excluded: a film has twenty actors and a game has none, and searching
    // one medium by its cast would make the box mean something different per tab.
    Promise.all(groups.map(ids => allRows((from, to) =>
      supabase.from('media_credits').select('media_id, people(name)').in('media_id', ids).neq('role', CAST_ROLE)
        .order('media_id').order('person_id').order('role').range(from, to)
    ))).catch(e => {
      // Not fatal, unlike the two above: with no credits the box falls back to matching
      // titles, which is what it did before. A blank shelf would be worse.
      console.error('[RateAnything] credits lookup failed', e);
      return [];
    })
  ]).then(([m, c, k]) => [m.flat(), c.flat(), k.flat()] as const);

  const byId = new Map(media.map(m => [m.id, m]));
  // PostgREST gives a one-to-one embed as an object and a one-to-many as an array,
  // and the generated types call this one an array while the details page has always
  // read it as an object. Rather than bet on which is right, take both.
  type Person = { name?: string | null };
  const makers = new Map<number, string[]>();
  for (const c of credits as { media_id: number; people: Person | Person[] | null }[]) {
    for (const p of Array.isArray(c.people) ? c.people : [c.people]) {
      if (!p?.name) continue;
      const held = makers.get(c.media_id);
      if (held) held.push(p.name);
      else makers.set(c.media_id, [p.name]);
    }
  }
  // cover resolution: the one the user picked, else position 0
  const byAssetId = new Map(covers.map(c => [c.id, c.path]));
  const defaultCover = new Map<number, string>();
  for (const c of covers) if (!defaultCover.has(c.media_id)) defaultCover.set(c.media_id, c.path);

  return links.flatMap(l => {
    const m = byId.get(l.media_id);
    if (!m) return [];
    return [{
      mediaId: m.id,
      externalId: m.external_id ?? null,
      title: m.name,
      type: m.media_type as MediaType,
      cover: (l.cover_asset_id ? byAssetId.get(l.cover_asset_id) : null) ?? defaultCover.get(m.id) ?? null,
      year: year(m.release_date),
      releaseDate: (m.release_date as string | null) ?? null,
      status: l.status as Status,
      favourited: !!l.favourited,
      addedAt: l.created_at as string,
      finishedAt: (l.finished_at as string | null) ?? null,
      finishedPrecision: (l.finished_precision as Precision | null) ?? null,
      ratedAt: (l.rated_at as string | null) ?? null,
      rating: Number(l.rating ?? 0),
      search: searchKey(m.name, (m as { series_name?: string | null }).series_name, ...(makers.get(m.id) ?? []))
    }];
  });
}

/** Everything on the signed-in user's shelves, newest first, and cached as theirs. */
export async function fetchLibrary(userId: string): Promise<LibraryItem[]> {
  // the same array, not a copy, so every widget memo keyed on it stays put
  if (owner === userId && cache.length && Date.now() - fetchedAt < FRESH_MS) return cache;
  // The home page and the dock's badge both ask on first paint (twice each under
  // StrictMode): one request in flight answers all of them.
  if (inFlight?.who === userId) return inFlight.rows;
  owner = userId;
  const startedAt = version;
  const rows = loadLibrary(userId).then(r => {
    // signed out, or someone else in, while this was on its way
    if (owner !== userId) return r;
    // A card wrote while this was in flight: the reply carries the row as it was and
    // would undo the change. With nothing cached yet there is no change to protect.
    if (version !== startedAt && cache.length) return cache;
    fetchedAt = Date.now();
    return (cache = r);
  });
  inFlight = { who: userId, rows };
  try {
    return await rows;
  } finally {
    if (inFlight?.rows === rows) inFlight = null;
  }
}
let inFlight: { who: string; rows: Promise<LibraryItem[]> } | null = null;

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
export const SOURCE: Record<MediaType, string> = { game: 'igdb', movie: 'tmdb', book: 'hardcover' };

/** The Edge Function behind each type. Every provider needs a secret the browser must
 *  never hold, so none of them can be called from here directly. */
export const SEARCH_FN: Record<MediaType, string> = { game: 'igdb-search', movie: 'tmdb-search', book: 'hardcover-search' };

/** Asks the type's own source, for what our database doesn't have. */
export async function searchMedia(type: MediaType, query: string): Promise<SearchHit[]> {
  const fn = SEARCH_FN[type];
  // the cache is shared across types, so the key has to carry the type too
  const key = `${type}:${cacheKey(query)}`;
  const hit = searchCache.get(key);
  if (hit) return hit;
  const { data, error } = await supabase.functions.invoke(fn, { body: { query, deep: true } });
  if (error) throw error;
  const results = (data?.results ?? []) as SearchHit[];
  // oldest first, so dropping the first key drops the least recently fetched query
  if (searchCache.size >= SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value as string);
  searchCache.set(key, results);
  return results;
}

const enrichedDetailOnce = new Set<number>();
const enrichingInflight = new Map<number, Promise<boolean>>();

/**
 * Fetches complete credits, trailers, screenshots, covers, and summary from the
 * upstream Edge Function when a user opens a thinly seeded catalog entry.
 */
export async function enrichThinCatalogDetail(
  type: MediaType,
  detail: GameDetail,
  /** The cover picker is open: the seeded catalog holds one cover, the source has more. */
  wantCovers = false
): Promise<boolean> {
  const existing = enrichingInflight.get(detail.id);
  if (existing) return existing;

  const needsDetail =
    (wantCovers && detail.covers.length < 2) ||
    detail.credits.length === 0 ||
    (!detail.summary && !detail.description) ||
    detail.covers.length === 0 ||
    (type === 'movie' && detail.cast.length === 0) ||
    (type !== 'book' && detail.trailers.length === 0 && detail.screenshots.length === 0);

  if (!needsDetail || enrichedDetailOnce.has(detail.id)) return false;

  // an imported book has no Hardcover id of its own: the server finds it by title and author
  const body =
    detail.externalSource === 'bookgenome'
      ? { fill: detail.id, save: true }
      : detail.externalSource === SOURCE[type] && detail.externalId
        ? { id: detail.externalId, save: true }
        : null;
  if (!body) return false;

  const work = (async (): Promise<boolean> => {
    try {
      const { data, error } = await supabase.functions.invoke(SEARCH_FN[type], { body });
      // a failed call leaves the title open, so the next visit tries again
      if (error) return false;
      enrichedDetailOnce.add(detail.id);
      return !!data?.mediaId;
    } catch {
      return false;
    }
  })();

  enrichingInflight.set(detail.id, work);
  try {
    return await work;
  } finally {
    enrichingInflight.delete(detail.id);
  }
}

/** The id of a title from a source, saved to the shared catalogue first if it is new.
 *  The server does the saving, all in one step: see supabase/functions/_shared/save.ts. */
export async function saveCatalogItem(type: MediaType, externalId: string): Promise<number> {
  const { data: found, error: findError } = await supabase
    .from('media')
    .select('id')
    .eq('external_source', SOURCE[type])
    .eq('external_id', externalId)
    .maybeSingle();
  if (findError) throw findError;
  if (found) return found.id as number;

  const { data, error } = await supabase.functions.invoke(SEARCH_FN[type], { body: { id: externalId, save: true } });
  if (error) throw error;
  if (!data?.mediaId) throw new Error('That title could not be loaded.');

  // Neither is waited for: the title is saved and should open now. The first gives it the
  // vector Discover compares, the second saves the other books of its series.
  const later = (fn: string, body: object) => void supabase.functions.invoke(fn, { body }).catch(() => {});
  later('discover-pull', { action: 'embed_one', mediaId: data.mediaId });
  if (data.seriesId) later(SEARCH_FN.book, { seriesId: data.seriesId, save: true });
  return data.mediaId as number;
}

/** The per-user half: puts an existing catalog row on the shelf. */
export async function shelveMedia(userId: string, mediaId: number, status: Status = STATUS.notStarted) {
  const stamped = shelfWrite({ status }, null, new Date().toISOString());
  const { error } = await supabase
    .from('user_media')
    .upsert({ user_id: userId, media_id: mediaId, ...stamped }, { onConflict: 'user_id,media_id' });
  if (error) throw error;
  void refreshAfterNewRow(userId);
}

/** A row the cache never held: refetch, so the shelves show it without a reload. */
async function refreshAfterNewRow(userId: string) {
  // a read already on its way may be from before this row, so it is let finish and asked again
  await inFlight?.rows.catch(() => {});
  fetchedAt = 0;
  if (owner === userId) await fetchLibrary(userId).then(published, () => {});
}

/** Taking a game off the shelf takes the review with it: a review is what the owner
 *  thought of something they were tracking, and leaving it behind would keep their
 *  verdict public on a game they no longer list. Reviews live in their own table with
 *  no cascade from this one, so both deletes are explicit. The review goes first: if
 *  either call fails the shelf and cache stay as they were, so nothing is half-removed
 *  where the user can't see it. */
export async function removeFromLibrary(userId: string, mediaId: number) {
  await deleteReview(userId, mediaId);
  const { error } = await supabase
    .from('user_media')
    .delete()
    .eq('user_id', userId)
    .eq('media_id', mediaId);
  if (error) throw error;
  cache = cache.filter(i => i.mediaId !== mediaId);
  published();
}

/** Puts back what a title was before a change: its stars and their date too, which a new status can clear. */
export const restoreShelf = (userId: string, was: LibraryItem) =>
  setShelfState(userId, was.mediaId, {
    status: was.status,
    finished: { at: was.finishedAt, precision: was.finishedPrecision },
    rating: was.rating || null,
    ratedAt: was.ratedAt
  });

/** The person's own shelves with what stands on them, in order. */
async function ownShelves(userId: string) {
  const { data, error } = await supabase
    .from('shelves').select('id, name, description, private, shelf_items(media_id, position)').eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map(s => ({
    ...s, items: [...(s.shelf_items ?? [])].sort((a, b) => a.position - b.position).map(i => i.media_id as number)
  }));
}

/** Removes a title that may have been there for months, and hands back an Undo that returns all of it. */
export async function takeOffShelf(userId: string, mediaId: number): Promise<() => Promise<void>> {
  const [[row, review], shelves] = await Promise.all([
    Promise.all((['user_media', 'reviews'] as const).map(t =>
      supabase.from(t).select('*').eq('user_id', userId).eq('media_id', mediaId).maybeSingle())),
    ownShelves(userId)
  ]);
  if (row.error || review.error) throw row.error ?? review.error;
  // the database takes it off the person's own shelves along with the library
  const stood = new Map(shelves.filter(s => s.items.includes(mediaId)).map(s => [s.id, s.items.indexOf(mediaId)]));
  await removeFromLibrary(userId, mediaId);
  return async () => {
    if (row.data) {
      // the database works this one out itself and refuses to be told
      const { last_event_at: _, ...mine } = row.data;
      const { error } = await supabase.from('user_media').upsert(mine, { onConflict: 'user_id,media_id' });
      if (error) throw error;
    }
    if (review.data) {
      // one that was taken down was never deleted, so it may still be there
      const { error } = await supabase.from('reviews').upsert(review.data, { onConflict: 'user_id,media_id', ignoreDuplicates: true });
      if (error) throw error;
    }
    // read again: a shelf is written back whole, and it may have changed since
    if (stood.size)
      for (const s of await ownShelves(userId)) {
        const at = stood.get(s.id);
        if (at === undefined || s.items.includes(mediaId)) continue;
        const { error } = await supabase.rpc('save_shelf', {
          shelf: s.id, name: s.name, description: s.description ?? '', is_private: s.private, items: s.items.toSpliced(at, 0, mediaId)
        });
        if (error) throw error;
      }
    await refreshAfterNewRow(userId);
  };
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
  seriesName: string | null;
  seriesPosition: number | null;
  seriesCount: number | null;
  /** Empty unless this is part of a series. The entry for this very title is in
   *  here too — the strip marks it rather than leaving a gap. */
  series: SeriesBook[];
  /** Whether anybody asked the source which series a game or movie is in. */
  seriesChecked: boolean;
  /** Only read to find this title inside `series`. */
  externalId: string | null;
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
  mine: {
    status: Status;
    rating: number;
    favourited: boolean;
    coverAssetId: number | null;
    finishedAt: string | null;
    finishedPrecision: Precision | null;
  } | null;
};

const DETAIL_SELECT =
  'id,name,description,summary,release_date,source_rating,source_rating_count,external_source,' +
  'external_id,series_name,series_position,series_count,series_id,series_checked_at,' +
  'media_categories(categories(name)),media_themes(accuracy,themes(name)),' +
  'media_credits(role,position,character_name,people(name,photo_path)),' +
  'media_assets(id,asset_type,path,position,name)';

export async function fetchGameDetail(mediaId: number, userId: string, reviewLimit = REVIEW_PAGE): Promise<GameDetail> {
  const reviewCols = 'id,user_id,rating,title,body,created_at,contains_spoiler,status,edited';
  const [{ data: m, error }, { data: newest, error: reviewErr }, { data: own, error: ownErr }, { data: mine, error: mineErr }] =
    await Promise.all([
      supabase.from('media').select(DETAIL_SELECT).eq('id', mediaId).single(),
      supabase
        .from('reviews')
        .select(reviewCols)
        .eq('media_id', mediaId)
        .order('created_at', { ascending: false })
        // one row past the limit, which is how the page knows there are older ones
        .range(0, reviewLimit),
      // asked for by itself: past the limit the page would offer to write it again, over the old one
      supabase.from('reviews').select(reviewCols).eq('media_id', mediaId).eq('user_id', userId).maybeSingle(),
      supabase
        .from('user_media')
        .select('status,rating,favourited,cover_asset_id,finished_at,finished_precision')
        .eq('media_id', mediaId)
        .eq('user_id', userId)
        .maybeSingle()
    ]);
  // an RLS refusal must read as an error, not as "no rating, no shelf state"
  if (error ?? reviewErr ?? ownErr ?? mineErr) throw error ?? reviewErr ?? ownErr ?? mineErr;
  const reviews = newest.slice(0, reviewLimit);
  if (own && !reviews.some(r => r.id === own.id)) reviews.push(own);

  // both need something from the batch above, so they cannot join it
  const authors = [...new Set(reviews.map((r: Row) => r.user_id as string))];
  const [{ data: sib, error: sibErr }, { data: who, error: whoErr }] = await Promise.all([
    (m as Row).series_id
      ? supabase
          .from('series_books')
          .select('external_id,title,cover,position')
          .eq('series_id', (m as Row).series_id)
          .order('position')
      : Promise.resolve({ data: null, error: null }),
    // Handles come from the profile_names view, never from profiles: the table stays
    // private behind can_see_profile, the view exposes only the handle and avatar.
    authors.length
      ? supabase.from('profile_names').select('id,username,profile_image_url').in('id', authors)
      : Promise.resolve({ data: null, error: null })
  ]);

  // cosmetic, same as the handles: no strip beats no page
  if (sibErr) console.error('series lookup failed', sibErr);
  const series: SeriesBook[] = ((sib ?? []) as Row[])
    .map(r => ({
      externalId: r.external_id as string,
      title: r.title as string,
      cover: (r.cover as string) ?? null,
      position: r.position === null ? null : Number(r.position)
    }))
    // strips written before the whole-number rule still hold 4.1 and 5.2
    .filter(b => isPrimary(b.position));

  const names = new Map<string, { username: string; avatar: string | null }>();
  // cosmetic, so a failure degrades the card rather than killing the page
  if (whoErr) console.error('profile_names lookup failed', whoErr);
  for (const p of (who ?? []) as Row[]) {
    names.set(p.id, { username: p.username, avatar: p.profile_image_url ?? null });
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
    // not external_rating: for the imported catalog that holds estimates the ranking uses
    externalRating: (m as Row).source_rating ?? null,
    externalRatingCount: (m as Row).source_rating_count ?? null,
    externalSource: (m as Row).external_source,
    externalId: (m as Row).external_id ?? null,
    series,
    seriesChecked: !!(m as Row).series_checked_at,
    seriesName: (m as Row).series_name ?? null,
    seriesPosition: (m as Row).series_position ?? null,
    seriesCount: (m as Row).series_count ?? null,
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
    moreReviews: newest.length > reviewLimit,
    reviews: reviews.map((r: Row) => ({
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
          coverAssetId: (mine as Row).cover_asset_id ?? null,
          finishedAt: (mine as Row).finished_at ?? null,
          finishedPrecision: ((mine as Row).finished_precision as Precision) ?? null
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
  const wrote = stamped as {
    finished_at?: string | null;
    finished_precision?: Precision | null;
    rated_at?: string | null;
    rating?: number | null;
  };
  const touched = !!(patch.status || wrote.rating !== undefined || patch.favourited !== undefined);
  if (touched && cached) {
    cache = cache.map(i =>
      i.mediaId === mediaId
        ? {
            ...i,
            ...(patch.status
              ? {
                  status: patch.status,
                  finishedAt: wrote.finished_at ?? null,
                  // left out of the write means the date did not move, so neither did this
                  ...(wrote.finished_precision === undefined
                    ? {}
                    : { finishedPrecision: wrote.finished_precision })
                }
              : {}),
            ...(wrote.rating === undefined ? {} : { rating: wrote.rating ?? 0, ratedAt: wrote.rated_at ?? null }),
            ...(patch.favourited === undefined ? {} : { favourited: patch.favourited })
          }
        : i
    );
    published();
  }

  const { error } = await writeRow(userId, mediaId, patch, stamped);
  if (error) {
    // Put back only what this write changed: another one, on this title or a different
    // one, may have been saved while this was in flight.
    if (touched && cached) {
      const { status, finishedAt, finishedPrecision, rating, ratedAt, favourited } = cached;
      const old = {
        ...(patch.status ? { status, finishedAt, finishedPrecision } : {}),
        ...(wrote.rating === undefined ? {} : { rating, ratedAt }),
        ...(patch.favourited === undefined ? {} : { favourited })
      };
      cache = cache.map(i => (i.mediaId === mediaId ? { ...i, ...old } : i));
      published();
    }
    throw error;
  }
  if (!cached) void refreshAfterNewRow(userId);
}

/**
 * Postgres checks an upsert's INSERT half against the table's rules before it finds
 * the conflict, and that half has the default status, not_started. So a rating sent
 * without a status was refused ("rated needs start") even for a row that is finished.
 * Without a status, update the row that exists; insert only when there is none.
 */
async function writeRow(userId: string, mediaId: number, patch: ShelfPatch, stamped: object) {
  if (!patch.status) {
    const { data, error } = await supabase
      .from('user_media')
      .update(stamped)
      .eq('user_id', userId)
      .eq('media_id', mediaId)
      .select('media_id');
    if (error || data?.length) return { error };
  }
  return supabase
    .from('user_media')
    .upsert({ user_id: userId, media_id: mediaId, ...stamped }, { onConflict: 'user_id,media_id' });
}

async function shelfRow(userId: string, mediaId: number) {
  const { data, error } = await supabase
    .from('user_media')
    .select('status, finished_at')
    .eq('user_id', userId)
    .eq('media_id', mediaId)
    .maybeSingle();
  if (error) throw error; // not knowing the old finish date must not replace it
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

/** False when nothing was deleted: the database keeps a review a moderator took down. */
export async function deleteReview(userId: string, mediaId: number) {
  const { data, error } = await supabase.from('reviews').delete().eq('user_id', userId).eq('media_id', mediaId).select('id');
  if (error) throw error;
  return !!data?.length;
}
