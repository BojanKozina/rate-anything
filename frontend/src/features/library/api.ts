import { supabase } from '@/lib/supabaseClient';

export type MediaType = 'game' | 'movie' | 'book';

/** public.status enum. */
export type Status = 'not_started' | 'started' | 'in_progress' | 'finished';
export const STATUS = {
  notStarted: 'not_started',
  started: 'started',
  inProgress: 'in_progress',
  finished: 'finished'
} as const satisfies Record<string, Status>;

export type LibraryItem = {
  mediaId: number;
  title: string;
  type: MediaType;
  cover: string | null;
  year: string | null;
  status: Status;
  rating: number; // 0 = unrated; lives in Reviews, not User_Media
};

export type SearchHit = {
  externalId: string;
  title: string;
  year: string | null;
  cover: string | null;
  summary: string | null;
  releaseDate: string | null;
};

const year = (d: string | null) => (d ? String(d).slice(0, 4) : null);

/** Everything on the signed-in user's shelves, newest first. */
export async function fetchLibrary(userId: string): Promise<LibraryItem[]> {
  const { data: links, error } = await supabase
    .from('User_Media')
    .select('media_id, status, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  if (!links?.length) return [];

  const ids = links.map(l => l.media_id);
  // two queries rather than a PostgREST embed, which needs the FK to be declared
  const [{ data: media }, { data: reviews }] = await Promise.all([
    supabase.from('Media').select('id, name, media_type, cover_url, release_date').in('id', ids),
    supabase.from('Reviews').select('media_id, rating').eq('user_id', userId).in('media_id', ids)
  ]);

  const byId = new Map((media ?? []).map(m => [m.id, m]));
  const rating = new Map((reviews ?? []).map(r => [r.media_id, r.rating]));

  return links.flatMap(l => {
    const m = byId.get(l.media_id);
    if (!m) return [];
    return [{
      mediaId: m.id,
      title: m.name,
      type: m.media_type as MediaType,
      cover: m.cover_url,
      year: year(m.release_date),
      status: l.status as Status,
      rating: rating.get(m.id) ?? 0
    }];
  });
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
  const { data, error } = await supabase.functions.invoke('igdb-search', { body: { query } });
  if (error) throw error;
  const results = (data?.results ?? []) as SearchHit[];
  searchCache.set(key, results);
  return results;
}

/**
 * Adds a catalog item to the user's shelves. The Media row is shared between
 * users and deduped on (external_source, external_id), so it is upserted rather
 * than inserted — a second user adding the same game reuses the first row.
 */
export async function addToLibrary(
  userId: string,
  type: MediaType,
  source: string,
  hit: SearchHit,
  status: Status = STATUS.notStarted
) {
  const { data: media, error: mediaError } = await supabase
    .from('Media')
    .upsert(
      {
        media_type: type,
        name: hit.title,
        summary: hit.summary,
        release_date: hit.releaseDate,
        cover_url: hit.cover,
        external_source: source,
        external_id: hit.externalId
      },
      { onConflict: 'external_source,external_id' }
    )
    .select('id')
    .single();
  if (mediaError) throw mediaError;

  const { error: linkError } = await supabase
    .from('User_Media')
    .upsert({ user_id: userId, media_id: media.id, status }, { onConflict: 'user_id,media_id' });
  if (linkError) throw linkError;

  return media.id as number;
}

export async function removeFromLibrary(userId: string, mediaId: number) {
  const { error } = await supabase
    .from('User_Media')
    .delete()
    .eq('user_id', userId)
    .eq('media_id', mediaId);
  if (error) throw error;
}
