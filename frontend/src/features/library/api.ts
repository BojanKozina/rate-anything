import { supabase } from '@/lib/supabaseClient';
import { STATUS, shelfWrite } from './shelf';
import { CAST_ROLE, CREDIT_ROLES, errText, year } from './labels';
import { searchKey } from './search';
import type { MediaType } from './labels';
import type { Precision, ShelfPatch, Status } from './shelf';
import { isPrimary, needsStrip, primaryBooks } from './series';
import type { SeriesBook } from './series';

export { STATUS, canFinishOn, finishBounds, finishedLabel, noon, releaseState, shelfWrite, ymd } from './shelf';
export type { Finish, Precision, ShelfPatch, Status } from './shelf';
export { isPrimary, needsStrip, primaryBooks } from './series';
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
  themeScores?: Record<string, number>;
  svd?: number[];
  semanticHint?: string;
  /** Source keywords/moods; sent on save so the server-side theme scorer sees them. */
  keywords?: string[];
  developers: string[];
  publishers: string[];
  /** Billed order. `photo` is a TMDB path like "/abc.jpg", never a full URL. */
  cast?: { name: string; character: string | null; photo: string | null }[];
  /** Books only, and only the one series Hardcover features: a book can sit in
   *  several, and "#3 in" is a lie unless it names which. */
  seriesId?: number | null;
  seriesName?: string | null;
  seriesPosition?: number | null;
  seriesCount?: number | null;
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

/**
 * The same rows for anybody, without touching the cache.
 *
 * A profile page reads someone else's shelves, and RLS decides whether it gets
 * them. It must not land in `cache`, which belongs to the signed-in user: the
 * home renders straight out of it.
 */
export async function loadLibrary(userId: string): Promise<LibraryItem[]> {
  const { data: links, error } = await supabase
    .from('user_media')
    .select('media_id, status, rating, favourited, created_at, finished_at, finished_precision, rated_at, cover_asset_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  if (!links?.length) return [];

  const ids = links.map(l => l.media_id);
  // separate queries rather than a PostgREST embed, which needs the FK declared
  const [
    { data: media, error: mediaError },
    { data: covers, error: coversError },
    { data: credits, error: creditsError }
  ] = await Promise.all([
    supabase.from('media').select('id, name, media_type, release_date, external_id, series_name').in('id', ids),
    supabase
      .from('media_assets')
      .select('id, media_id, path, position')
      .eq('asset_type', 'cover')
      .in('media_id', ids)
      .order('position'),
    // Authors, directors, studios, developers, publishers — whoever made the thing.
    // Cast is excluded: a film has twenty actors and a game has none, and searching
    // one medium by its cast would make the box mean something different per tab.
    supabase.from('media_credits').select('media_id, people(name)').in('media_id', ids).neq('role', CAST_ROLE)
  ]);
  // Swallowing these turned a failed lookup into an empty library: the flatMap below
  // drops every row whose title is missing, so the home page said "No games yet".
  if (mediaError) throw mediaError;
  if (coversError) throw coversError;
  // Not fatal, unlike the two above: with no credits the box falls back to matching
  // titles, which is what it did before. A blank shelf would be worse.
  if (creditsError) console.error('[RateAnything] credits lookup failed', creditsError);

  const byId = new Map((media ?? []).map(m => [m.id, m]));
  // PostgREST gives a one-to-one embed as an object and a one-to-many as an array,
  // and the generated types call this one an array while the details page has always
  // read it as an object. Rather than bet on which is right, take both.
  type Person = { name?: string | null };
  const makers = new Map<number, string[]>();
  for (const c of (credits ?? []) as { media_id: number; people: Person | Person[] | null }[]) {
    for (const p of Array.isArray(c.people) ? c.people : [c.people]) {
      if (!p?.name) continue;
      const held = makers.get(c.media_id);
      if (held) held.push(p.name);
      else makers.set(c.media_id, [p.name]);
    }
  }
  // cover resolution: the one the user picked, else position 0
  const byAssetId = new Map((covers ?? []).map(c => [c.id, c.path]));
  const defaultCover = new Map<number, string>();
  for (const c of covers ?? []) if (!defaultCover.has(c.media_id)) defaultCover.set(c.media_id, c.path);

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
const SEARCH_FN: Record<MediaType, string> = { game: 'igdb-search', movie: 'tmdb-search', book: 'hardcover-search' };

export async function searchMedia(type: MediaType, query: string, force = false): Promise<SearchHit[]> {
  const fn = SEARCH_FN[type];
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
 * IGDB and Hardcover return everything in the search itself, so a game or a book hit
 * is already complete.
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

  const work = (async (): Promise<boolean> => {
    try {
      let hit: SearchHit | null = null;
      // a transport or Edge error leaves the entry unlocked so a revisit can retry
      let upstreamError = false;

      if (type === 'movie' && detail.externalSource === SOURCE.movie && detail.externalId) {
        const { data, error } = await supabase.functions.invoke(SEARCH_FN.movie, {
          body: { id: detail.externalId }
        });
        if (error) upstreamError = true;
        else if (data?.result) hit = data.result as SearchHit;
      } else if (type === 'game' && detail.externalSource === SOURCE.game && detail.externalId) {
        const { data, error } = await supabase.functions.invoke(SEARCH_FN.game, {
          body: { id: detail.externalId }
        });
        if (error) upstreamError = true;
        else if (data?.result) hit = data.result as SearchHit;
      } else if (type === 'book') {
        if (detail.externalSource === SOURCE.book && detail.externalId) {
          const got = await fetchBooks([detail.externalId]);
          hit = got[0] ?? null;
        } else if (detail.externalSource === 'bookgenome') {
          const clean = detail.name.replace(/\s*\([^)]*\)\s*$/, '').trim();
          if (clean.length >= 2) {
            const { data, error } = await supabase.functions.invoke(SEARCH_FN.book, {
              body: { query: clean }
            });
            if (error) upstreamError = true;
            else if (Array.isArray(data?.results) && data.results.length) {
              const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
              const target = norm(clean);
              const list = data.results as SearchHit[];
              const authorCredits = detail.credits.filter(c => c.role === CREDIT_ROLES.book[0]);
              const detailAuthors = (authorCredits.length ? authorCredits : detail.credits)
                .map(c => norm(c.name))
                .filter(Boolean);
              const titleMatch = (r: SearchHit) => norm(r.title.replace(/\s*\([^)]*\)\s*$/, '')) === target;
              const authorMatch = (r: SearchHit) =>
                detailAuthors.length > 0 &&
                (r.developers ?? []).some(a =>
                  detailAuthors.some(da => norm(a) === da || norm(a).includes(da) || da.includes(norm(a)))
                );
              // The imported year is often a reprint, so an earlier original is fine; a book
              // published after our row's year is a different, newer book with the same title.
              const detailYear = detail.releaseDate ? Number(detail.releaseDate.slice(0, 4)) : null;
              const sameTitle = list.filter(
                r => titleMatch(r) && !(detailYear && r.year && Number(r.year) > detailYear + 2)
              );
              // a known author that matches nothing means a same-titled stranger: take no book over the wrong one.
              // With no author, two same-titled books (Krakauer's Into the Wild vs Warriors) are a coin toss: take neither.
              hit = detailAuthors.length
                ? (sameTitle.find(authorMatch) ?? sameTitle.find(r => !r.developers?.length) ?? null)
                : sameTitle.length === 1
                  ? sameTitle[0]
                  : null;
            }
          }
        }
      }

      if (!hit) {
        if (!upstreamError) enrichedDetailOnce.add(detail.id);
        return false;
      }

      const covers = hit.covers?.length ? hit.covers : hit.cover ? [hit.cover] : [];
      await Promise.all([
        hasFillable(hit) ? fillMissingMediaInfo(detail.id, hit) : Promise.resolve(),
        covers.length
          ? (async () => {
              await supabase
                .from('media_assets')
                .delete()
                .eq('media_id', detail.id)
                .ilike('path', '%nophoto%')
                .then(
                  () => {},
                  () => {}
                );
              await supabase.from('media_assets').upsert(
                covers.map((path, i) => ({ media_id: detail.id, asset_type: 'cover', path, position: i })),
                { onConflict: 'media_id,asset_type,path', ignoreDuplicates: true }
              );
            })()
          : Promise.resolve(),
        saveSeries(hit.seriesId ?? null, hit.seriesCount ?? null).catch(() => {}),
        saveCatalogDetail(detail.id, type, hit).catch(() => {})
      ]);

      enrichedDetailOnce.add(detail.id);
      detailFailed.delete(detail.id);
      return true;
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

/** Scores go through the Edge Function; the old browser RPC and then plain theme rows
 *  are fallbacks so a search insert still lands before the server side is deployed. */
async function saveMl(mediaId: number, hit: SearchHit) {
  const edge = await supabase.functions
    ?.invoke('discover-pull', {
      body: { action: 'score_and_save_ml', mediaId, genres: hit.genres ?? [], rawThemes: hit.themes ?? [], keywords: hit.keywords ?? [] }
    })
    .catch((e: unknown) => ({ error: e }));
  if (edge && !edge.error) return;
  const { error } = await supabase.rpc('save_media_ml', {
    p_media_id: mediaId,
    p_themes: hit.themeScores ?? {},
    p_svd: hit.svd?.length ? hit.svd : null,
    p_embedding: null,
    p_semantic_hint: hit.semanticHint ?? null
  });
  if (!error) return;
  const themes = await upsertNamed('themes', (hit.themes ?? []).map(name => ({ name })), 'name');
  if (themes.length) {
    const { error: themeError } = await supabase.from('media_themes').upsert(
      themes.map(t => ({ media_id: mediaId, theme_id: t.id })),
      { onConflict: 'media_id,theme_id', ignoreDuplicates: true }
    );
    if (themeError) throw themeError;
  }
}

/** Fills blank catalog fields; the 5-arg call covers a database the series migration hasn't reached. */
async function fillMissingMediaInfo(mediaId: number, hit: SearchHit) {
  const base = {
    p_media_id: mediaId,
    p_summary: hit.summary ?? null,
    p_release_date: hit.releaseDate ?? null,
    p_external_rating: hit.rating ?? null,
    p_external_rating_count: hit.ratingCount ?? null
  };
  try {
    const { error } = await supabase.rpc('fill_missing_media_info', {
      ...base,
      p_series_id: hit.seriesId ?? null,
      p_series_name: hit.seriesName ?? null,
      p_series_position: hit.seriesPosition ?? null,
      p_series_count: hit.seriesCount ?? null
    });
    if (!error) return;
    await supabase.rpc('fill_missing_media_info', base);
  } catch {
    // best effort: a blank summary is not worth failing the page over
  }
}

const hasFillable = (hit: SearchHit) =>
  !!(hit.summary || hit.releaseDate || hit.rating != null || hit.ratingCount != null || hit.seriesId != null || hit.seriesName);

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
      .select('id, summary')
      .eq('external_source', source)
      .eq('external_id', hit.externalId)
      .maybeSingle();

  const { data: found, error: findError } = await find();
  if (findError) throw findError;
  if (found) {
    // Seeded catalog entries may arrive without a summary; backfill missing fields from search hits cleanly.
    if (!found.summary && hasFillable(hit)) await fillMissingMediaInfo(found.id as number, hit);
    return found.id as number;
  }

  const { data: made, error: insertError } = await supabase
    .from('media')
    .insert({
      media_type: type,
      name: hit.title,
      summary: hit.summary,
      release_date: hit.releaseDate,
      external_rating: hit.rating,
      external_rating_count: hit.ratingCount,
      source_rating: hit.rating,
      source_rating_count: hit.ratingCount,
      external_source: source,
      external_id: hit.externalId,
      series_id: hit.seriesId ?? null,
      series_name: hit.seriesName ?? null,
      series_position: hit.seriesPosition ?? null,
      series_count: hit.seriesCount ?? null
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
export async function saveCatalogItem(
  type: MediaType,
  source: string,
  hit: SearchHit,
  /** Whether to go on and catalog this book's whole series. False when we are already
   *  inside that walk: a sibling's featured series is not always the one we came from
   *  — an omnibus or a box set is its own series — and following each one would hop
   *  from series to series until the Hardcover budget ran out. The guard below only
   *  stops a series re-entering itself, which is a different loop. */
  spread = true
) {
  const mediaId = await catalogRow(type, source, hit);

  // covers are load-bearing, so unlike the rest they are allowed to throw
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
    // awaited: the details page this is about to open reads the strip straight away
    saveSeries(hit.seriesId ?? null, hit.seriesCount ?? null).catch(e =>
      console.error('[RateAnything] series strip failed for', hit.title, e)
    ),
    saveCatalogDetail(mediaId, type, hit).then(
      () => detailFailed.delete(mediaId),
      e => {
        // loud on purpose: a silent failure here looks like an empty details page
        console.error('[RateAnything] catalog detail failed for', hit.title, e);
        detailFailed.set(mediaId, errText(e, 'Some details could not be saved.'));
      }
    )
  ]);
  if (coverError) throw coverError;

  // Trigger Edge 384D embedding after categories/themes settle (fast no-op if already present or sparse).
  void supabase.functions
    ?.invoke('discover-pull', { body: { action: 'embed_one', mediaId } })
    ?.then(
      () => {},
      () => {}
    );

  // Deliberately not awaited, and deliberately after the strip. A series can run to
  // forty books and each one fans out into covers, credits and categories; the book
  // you asked for is written by now and should open rather than wait on its siblings.
  if (spread) catalogSeries(hit.seriesId ?? null);

  // A movie always arrives through enrichHit, so a missing `cast` field (not an empty
  // one) means that call failed and this is the shallow search row. catalogRow never
  // updates an existing row, so the thin version is what the page will show for good.
  if (type === 'movie' && !hit.cast) detailFailed.set(mediaId, 'Some details could not be loaded.');

  return mediaId;
}

/**
 * Opens a book from the series strip, which holds only a title, a cover and a number.
 * A sibling already in the catalog is just an id away; one nobody has added is fetched
 * and catalogued on the spot. One Hardcover request, on a click, and only the once —
 * never on a page view, which is what the strip itself was careful to avoid.
 */
export async function openSeriesBook(externalId: string): Promise<number> {
  const { data: found, error } = await supabase
    .from('media')
    .select('id')
    .eq('external_source', SOURCE.book)
    .eq('external_id', externalId)
    .maybeSingle();
  if (error) throw error;
  if (found) return found.id as number;

  const [full] = await fetchBooks([externalId]);
  if (!full) throw new Error('That book could not be loaded.');
  return await saveCatalogItem('book', SOURCE.book, full);
}

/** Named books, complete, in one request. */
async function fetchBooks(externalIds: string[]): Promise<SearchHit[]> {
  if (!externalIds.length) return [];
  const { data, error } = await supabase.functions.invoke(SEARCH_FN.book, { body: { ids: externalIds } });
  if (error) throw error;
  return (data?.results ?? []) as SearchHit[];
}

/**
 * Series whose books are being catalogued right now. Cataloguing a sibling runs
 * saveCatalogItem, which calls back in here for the same series — without this,
 * adding one book would start the whole series again from inside itself, once per
 * sibling, forever.
 */
const cataloguing = new Set<number>();

/**
 * The strip itself: two requests, and the details page reads it the moment it opens,
 * so the add waits for this much. Giving every book in the series its own catalog row
 * is the slow half and runs on its own afterwards — the page does not need it, and a
 * click on a cover fetches whatever is still missing.
 */
async function saveSeries(seriesId: number | null, expected: number | null) {
  if (!seriesId) return;

  const { count, error: countError } = await supabase
    .from('series_books')
    .select('series_id', { count: 'exact', head: true })
    .eq('series_id', seriesId);
  if (countError) throw countError;

  // Stored once and read by everyone after: a series gains a book about once a year,
  // so asking Hardcover on every page view would spend a 60-a-minute budget redrawing
  // a list nobody changed.
  if (needsStrip(count ?? 0, expected)) {
    const { data, error } = await supabase.functions.invoke(SEARCH_FN.book, { body: { seriesId } });
    if (error) throw error;
    const rows = primaryBooks((data?.series ?? []) as SeriesBook[]);
    if (!rows.length) return;

    const { error: writeError } = await supabase.from('series_books').upsert(
      rows.map(r => ({
        series_id: seriesId,
        external_id: r.externalId,
        title: r.title,
        cover: r.cover,
        position: r.position
      })),
      // ignoreDuplicates: a row that exists belongs to the shared catalog and must not
      // be rewritten from a browser, same rule as catalogRow
      { onConflict: 'series_id,external_id', ignoreDuplicates: true }
    );
    if (writeError) throw writeError;
  }
}

/** Kicks off the slow half once, and never from inside itself. */
function catalogSeries(seriesId: number | null) {
  if (!seriesId || cataloguing.has(seriesId)) return;
  cataloguing.add(seriesId);
  void catalogSiblings(seriesId)
    .catch(e => console.error('[RateAnything] series catalog failed for', seriesId, e))
    .finally(() => cataloguing.delete(seriesId));
}

/**
 * Gives every book of the series a real catalog row, so the strip opens instantly and
 * each one can be shelved and rated like anything else. One request covers the lot —
 * the books query takes a list — and only the ones still missing are asked for, so a
 * run that died halfway is finished by the next person to add from this series rather
 * than leaving seven books that can never fill in. catalogRow never updates, so a row
 * written thin would stay thin: it is all of the detail or none of it.
 */
async function catalogSiblings(seriesId: number) {
  const { data: strip, error: stripError } = await supabase
    .from('series_books')
    .select('external_id')
    .eq('series_id', seriesId);
  if (stripError) throw stripError;
  const wanted = (strip ?? []).map(r => r.external_id as string);
  if (!wanted.length) return;

  // Matched on external_id rather than series_id: a book catalogued before this column
  // existed carries no series, and catalogRow never backfills one, so asking by series
  // would call it missing and refetch it on every add from here until the end of time.
  const { data: had, error: hadError } = await supabase
    .from('media')
    .select('external_id')
    .eq('external_source', SOURCE.book)
    .in('external_id', wanted);
  if (hadError) throw hadError;

  const have = new Set((had ?? []).map(r => r.external_id as string));
  const missing = wanted.filter(id => !have.has(id));
  if (!missing.length) return;

  // One at a time on purpose: each of these fans out into covers, credits and
  // categories, and forty books at once is a burst of writes nobody is waiting on.
  for (const hit of await fetchBooks(missing)) {
    await saveCatalogItem('book', SOURCE.book, hit, false);
  }
}

/** The per-user half: puts an existing catalog row on the shelf. */
export async function shelveMedia(userId: string, mediaId: number, status: Status = STATUS.notStarted) {
  const stamped = shelfWrite({ status }, null, new Date().toISOString());
  const { error } = await supabase
    .from('user_media')
    .upsert({ user_id: userId, media_id: mediaId, ...stamped }, { onConflict: 'user_id,media_id' });
  if (error) throw error;
  refreshAfterNewRow(userId);
}

/** A row the cache never held: refetch, so the shelves show it without a reload. */
function refreshAfterNewRow(userId: string) {
  fetchedAt = 0;
  if (owner === userId) void fetchLibrary(userId).then(published, () => {});
}

/** Fans one search hit out across categories, themes, people and media_assets. */
async function saveCatalogDetail(mediaId: number, type: MediaType, hit: SearchHit) {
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

  const hasMlScores = !!(hit.themeScores && Object.keys(hit.themeScores).length);

  const [cats, themes, people] = await Promise.all([
    upsertNamed('categories', (hit.genres ?? []).map(name => ({ name, media_type: type })), 'media_type,name'),
    hasMlScores ? Promise.resolve([] as { id: number; name: string }[]) : upsertNamed('themes', (hit.themes ?? []).map(name => ({ name })), 'name'),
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
    hasMlScores || hit.svd?.length
      ? saveMl(mediaId, hit)
      : themes.length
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
    cast.length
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
  detailFailed.delete(mediaId);
  published();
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
  /** Empty unless this is a book in a series. The entry for this very book is in
   *  here too — the strip marks it rather than leaving a gap. */
  series: SeriesBook[];
  /** Only read to find this book inside `series`. */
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
  'external_id,series_name,series_position,series_count,series_id,' +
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
        .select('status,rating,favourited,cover_asset_id,finished_at,finished_precision')
        .eq('media_id', mediaId)
        .eq('user_id', userId)
        .maybeSingle()
    ]);
  // an RLS refusal must read as an error, not as "no rating, no shelf state"
  if (error ?? reviewErr ?? mineErr) throw error ?? reviewErr ?? mineErr;

  // both need something from the batch above, so they cannot join it
  const authors = [...new Set((reviews ?? []).map((r: Row) => r.user_id as string))];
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
    // Put back this row only. Restoring the whole list would also undo a different
    // write that succeeded while this one was in flight.
    if (touched && cached) {
      cache = cache.map(i => (i.mediaId === mediaId ? cached : i));
      published();
    }
    throw error;
  }
  if (!cached) refreshAfterNewRow(userId);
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
