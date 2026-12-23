import { supabase } from '@/lib/supabaseClient';
import { libraryOwner, onLibraryChange } from '@/features/library/api';
import type { MediaType } from '@/features/library/labels';
import type { TasteTvCandidate, TasteTvDim, TasteTvPool, TasteTvSeedMeta } from './tasteTv';

export type DiscoverFilter = 'all' | MediaType;

export type ConstellationPick = {
  seedId: number;
  seedTitle: string;
  seedType: MediaType;
  seedCover: string | null;
  seedRating: number;
  pickId: number;
  /** Only on the next part of a series, which may not be saved yet. */
  part?: { mediaId: number | null; externalId: string };
  pickTitle: string;
  pickType: MediaType;
  pickCover: string | null;
  pickYear: string;
  pickRating: number | null;
  match: number;
  reason: string;
  sharedThemes: string[];
  themeScore: number;
  tasteScore: number;
  svdScore: number;
  neuralScore: number;
  seedThemes: Record<string, number>;
  pickThemes: Record<string, number>;
};

export type SvdMapNode = {
  nodeId: number;
  title: string;
  kind: MediaType;
  role: 'seed' | 'logged' | 'pick';
  cover: string | null;
  rating: number | null;
  matchScore: number | null;
  seedId: number | null;
  svd: number[];
};

export type TasteDnaItem = {
  theme: string;
  liking: number;
  items: number;
  kinds: MediaType[];
};

export const MEDIA_ROUTE: Record<MediaType, string> = {
  game: 'games',
  movie: 'movies',
  book: 'books'
};

export const mediaDetailPath = (type: MediaType, id: number) => `/${MEDIA_ROUTE[type]}/${id}`;

export const MEDIUM_HEX: Record<MediaType, string> = {
  game: '#5b9bff',
  movie: '#ff8a3d',
  book: '#b57bff'
};

export const MEDIUM_NAME: Record<MediaType, string> = {
  game: 'Game',
  movie: 'Movie',
  book: 'Book'
};

function parseThemeMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n)) out[k] = n;
  }
  return out;
}

const FRESH_MS = 10 * 60_000;

type CacheEntry<T> = { at: number; data: T };

const constellationCache = new Map<string, CacheEntry<ConstellationPick[]>>();
const constellationInflight = new Map<string, Promise<ConstellationPick[]>>();
const tvPoolCache = new Map<string, CacheEntry<TasteTvPool>>();
const tvPoolInflight = new Map<string, Promise<TasteTvPool>>();
const svdCache = new Map<string, CacheEntry<SvdMapNode[]>>();
const svdInflight = new Map<string, Promise<SvdMapNode[]>>();
/** The titles round one title, for the map seen from it (hub.ts). */
export const aroundCache = new Map<string, ConstellationPick[]>();
let dnaCache: { key: string; at: number; data: TasteDnaItem[] } | null = null;
let dnaInflight: { key: string; promise: Promise<TasteDnaItem[]> } | null = null;

function ownerKey(): string {
  return libraryOwner?.() || 'anon';
}

function isFresh(at: number): boolean {
  return Date.now() - at < FRESH_MS;
}

export function forgetDiscoverCache() {
  constellationCache.clear();
  tvPoolCache.clear();
  svdCache.clear();
  aroundCache.clear();
  dnaCache = null;
}

onLibraryChange?.(() => {
  forgetDiscoverCache();
});

export async function fetchConstellation(
  filter: DiscoverFilter,
  wantSeeds = 6,
  perSeed = 2,
  /** Ask the server even when an answer is held, as after "Not interested". */
  again = false
): Promise<ConstellationPick[]> {
  const key = `${ownerKey()}:${filter}:${wantSeeds}:${perSeed}`;
  const hit = constellationCache.get(key);
  if (!again && hit && isFresh(hit.at)) return hit.data;

  const pending = constellationInflight.get(key);
  if (pending) return pending;

  const req = (async () => {
    const { data, error } = await supabase.rpc('discover_constellation', {
      media_filter: filter,
      want_seeds: wantSeeds,
      per_seed: perSeed
    });
    if (error) throw error;
    const rows: ConstellationPick[] = (data ?? []).map((r: Record<string, unknown>) => ({
      seedId: Number(r.seed_id),
      seedTitle: String(r.seed_title ?? ''),
      seedType: r.seed_kind as MediaType,
      seedCover: (r.seed_cover as string) ?? null,
      seedRating: Number(r.seed_rating ?? 0),
      pickId: Number(r.pick_id),
      pickTitle: String(r.pick_title ?? ''),
      pickType: r.pick_kind as MediaType,
      pickCover: (r.pick_cover as string) ?? null,
      pickYear: String(r.pick_year ?? ''),
      pickRating: r.pick_rating == null ? null : Number(r.pick_rating),
      match: Number(r.match ?? 0),
      reason: String(r.reason ?? ''),
      sharedThemes: Array.isArray(r.shared_themes) ? r.shared_themes.map(String) : [],
      themeScore: Number(r.theme_score ?? 0),
      tasteScore: Number(r.taste_score ?? 0),
      svdScore: Number(r.svd_score ?? 0),
      neuralScore: Number(r.neural_score ?? 0),
      seedThemes: parseThemeMap(r.seed_themes),
      pickThemes: parseThemeMap(r.pick_themes)
    }));
    constellationCache.set(key, { at: Date.now(), data: rows });
    return rows;
  })();

  constellationInflight.set(key, req);
  try {
    return await req;
  } finally {
    constellationInflight.delete(key);
  }
}

export async function fetchSvdMap(pickIds: number[]): Promise<SvdMapNode[]> {
  const uniqueIds = [...new Set(pickIds)];
  if (!uniqueIds.length) return [];
  const sortedKey = `${ownerKey()}:${[...uniqueIds].sort((a, b) => a - b).join(',')}`;
  const hit = svdCache.get(sortedKey);
  if (hit && isFresh(hit.at)) return hit.data;

  const pending = svdInflight.get(sortedKey);
  if (pending) return pending;

  const req = (async () => {
    const { data, error } = await supabase.rpc('discover_svd_map', {
      pick_ids: uniqueIds
    });
    if (error) throw error;
    const rows: SvdMapNode[] = (data ?? []).map((r: Record<string, unknown>) => ({
      nodeId: Number(r.node_id),
      title: String(r.title ?? ''),
      kind: r.kind as MediaType,
      role: (r.role as SvdMapNode['role']) ?? 'logged',
      cover: (r.cover as string) ?? null,
      rating: r.rating == null ? null : Number(r.rating),
      matchScore: null,
      seedId: null,
      svd: Array.isArray(r.svd) ? r.svd.map(Number) : []
    }));
    svdCache.set(sortedKey, { at: Date.now(), data: rows });
    return rows;
  })();

  svdInflight.set(sortedKey, req);
  try {
    return await req;
  } finally {
    svdInflight.delete(sortedKey);
  }
}

export async function fetchTasteDna(limit = 6): Promise<TasteDnaItem[]> {
  const key = `${ownerKey()}:${limit}`;
  if (dnaCache && dnaCache.key === key && isFresh(dnaCache.at)) return dnaCache.data;
  if (dnaInflight && dnaInflight.key === key) return dnaInflight.promise;

  const promise = (async () => {
    const { data, error } = await supabase.rpc('user_taste_dna', { limit_n: limit });
    if (error) throw error;
    const rows: TasteDnaItem[] = (data ?? []).map((r: Record<string, unknown>) => ({
      theme: String(r.theme ?? ''),
      liking: Number(r.liking ?? 0),
      items: Number(r.items ?? 0),
      kinds: Array.isArray(r.kinds) ? (r.kinds as MediaType[]) : []
    }));
    dnaCache = { key, at: Date.now(), data: rows };
    return rows;
  })();

  dnaInflight = { key, promise };
  try {
    return await promise;
  } finally {
    if (dnaInflight?.promise === promise) dnaInflight = null;
  }
}

export async function dismissRecommendation(pickId: number, seedId: number | null) {
  const { error } = await supabase.rpc('dismiss_recommendation', {
    target_media_id: pickId,
    target_seed_id: seedId,
    feedback_kind: 'dismiss'
  });
  if (error) throw error;
  for (const [k, entry] of constellationCache) {
    constellationCache.set(k, {
      ...entry,
      data: entry.data.filter(r => r.pickId !== pickId)
    });
  }
  for (const [k, pool] of aroundCache) aroundCache.set(k, pool.filter(r => r.pickId !== pickId));
  svdCache.clear();
}

/** Undo for "Not interested": the title may be suggested again. */
export async function allowRecommendation(pickId: number) {
  const { data } = await supabase.auth.getSession();
  const { error } = await supabase
    .from('recommendation_feedback')
    .delete()
    .eq('user_id', data.session?.user.id ?? '')
    .eq('media_id', pickId);
  if (error) throw error;
  forgetDiscoverCache();
}

export async function hydrateDiscoverCovers(
  mediaIds: number[]
): Promise<Record<number, { cover: string | null; summary: string | null }>> {
  const unique = [...new Set(mediaIds)].slice(0, 12);
  if (!unique.length) return {};
  try {
    const { data, error } = await supabase.functions.invoke('discover-pull', {
      body: { action: 'hydrate', mediaIds: unique }
    });
    if (error || !data?.hydrated) return {};
    const hydrated = data.hydrated as Record<number, { cover: string | null; summary: string | null }>;
    if (Object.keys(hydrated).length) {
      for (const [k, entry] of constellationCache) {
        constellationCache.set(k, {
          ...entry,
          data: entry.data.map(r => ({
            ...r,
            pickCover: r.pickCover ?? hydrated[r.pickId]?.cover ?? null,
            seedCover: r.seedCover ?? hydrated[r.seedId]?.cover ?? null
          }))
        });
      }
      for (const [k, entry] of tvPoolCache) {
        tvPoolCache.set(k, {
          ...entry,
          data: {
            seed: {
              ...entry.data.seed,
              cover: entry.data.seed.cover ?? hydrated[entry.data.seed.id]?.cover ?? null
            },
            candidates: entry.data.candidates.map(c => ({
              ...c,
              cover: c.cover ?? hydrated[c.id]?.cover ?? null
            }))
          }
        });
      }
    }
    return hydrated;
  } catch {
    return {};
  }
}

export async function refillDiscoverCatalog(kind: MediaType, theme: string): Promise<number> {
  try {
    const { data, error } = await supabase.functions.invoke('discover-pull', {
      body: { action: 'refill', kind, theme }
    });
    if (error) return 0;
    const pulled = Number(data?.pulled ?? 0);
    if (pulled > 0) forgetDiscoverCache();
    return pulled;
  } catch {
    return 0;
  }
}

export async function fetchTasteTvPool(seedId: number, wantPerMedium = 24): Promise<TasteTvPool> {
  const key = `${ownerKey()}:${seedId}:${wantPerMedium}`;
  const hit = tvPoolCache.get(key);
  if (hit && isFresh(hit.at)) return hit.data;

  const pending = tvPoolInflight.get(key);
  if (pending) return pending;

  const req = (async () => {
    const { data, error } = await supabase.rpc('taste_tv_pool', {
      p_seed_id: seedId,
      p_want_per_medium: wantPerMedium
    });
    if (error) throw error;
    const raw = (data ?? {}) as Record<string, unknown>;
    const rawSeed = (raw.seed ?? {}) as Record<string, unknown>;
    const dims: TasteTvDim[] = Array.isArray(rawSeed.dims)
      ? rawSeed.dims.map((d: Record<string, unknown>) => ({
          id: Number(d.id),
          name: String(d.name ?? ''),
          start: Number(d.start ?? 0)
        }))
      : [];
    const candidates: TasteTvCandidate[] = Array.isArray(raw.candidates)
      ? raw.candidates.map((c: Record<string, unknown>) => ({
          id: Number(c.id),
          title: String(c.title ?? ''),
          kind: c.kind as MediaType,
          year: String(c.year ?? ''),
          rating: c.rating == null ? null : Number(c.rating),
          baseScore: Number(c.baseScore ?? 0),
          cover: (c.cover as string) ?? null,
          vec: Array.isArray(c.vec) ? c.vec.map(Number) : dims.map(() => 0)
        }))
      : [];
    const pool: TasteTvPool = {
      seed: {
        id: Number(rawSeed.id ?? seedId),
        title: String(rawSeed.title ?? ''),
        kind: (rawSeed.kind as MediaType) ?? 'game',
        year: String(rawSeed.year ?? ''),
        cover: (rawSeed.cover as string) ?? null,
        dims
      },
      candidates
    };
    tvPoolCache.set(key, { at: Date.now(), data: pool });
    return pool;
  })();

  tvPoolInflight.set(key, req);
  try {
    return await req;
  } finally {
    tvPoolInflight.delete(key);
  }
}

export async function searchTasteTvSeeds(query: string, limit = 8): Promise<TasteTvSeedMeta[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const { data, error } = await supabase.rpc('search_taste_tv_seeds', {
    p_query: clean,
    p_limit: limit
  });
  if (error) throw error;
  return (data ?? []).map((r: Record<string, unknown>) => ({
    id: Number(r.id),
    title: String(r.title ?? ''),
    kind: r.kind as MediaType,
    year: String(r.year ?? ''),
    cover: (r.cover as string) ?? null
  }));
}
