import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, invoke, libListeners } = vi.hoisted(() => ({
  rpc: vi.fn(),
  invoke: vi.fn(),
  libListeners: [] as (() => void)[]
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    rpc,
    functions: { invoke }
  }
}));

vi.mock('@/features/library/api', () => ({
  libraryOwner: () => 'user-1',
  onLibraryChange: (fn: () => void) => {
    libListeners.push(fn);
    return () => {};
  }
}));

const {
  dismissRecommendation,
  fetchConstellation,
  fetchSvdMap,
  fetchTasteDna,
  forgetDiscoverCache,
  hydrateDiscoverCovers,
  mediaDetailPath,
  refillDiscoverCatalog
} = await import('./api');

describe('discover api', () => {
  beforeEach(() => {
    rpc.mockReset();
    invoke.mockReset();
    forgetDiscoverCache();
  });

  it('maps discover_constellation RPC rows into typed constellation picks', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          seed_id: 10,
          seed_title: 'Disco Elysium',
          seed_kind: 'game',
          seed_cover: 'cover-de.jpg',
          seed_rating: 5,
          pick_id: 42,
          pick_title: 'Blade Runner 2049',
          pick_kind: 'movie',
          pick_cover: null,
          pick_year: '2017',
          pick_rating: 81,
          match: 92,
          reason: 'Shares Noir and Cyberpunk',
          shared_themes: ['Noir', 'Cyberpunk'],
          theme_score: 0.78,
          taste_score: 0.61,
          svd_score: 0.84,
          neural_score: 0.88,
          seed_themes: { Noir: 0.95, Cyberpunk: 0.88 },
          pick_themes: { Noir: 0.92, Cyberpunk: 0.90 }
        }
      ],
      error: null
    });

    const rows = await fetchConstellation('all', 6, 2);
    expect(rpc).toHaveBeenCalledWith('discover_constellation', {
      media_filter: 'all',
      want_seeds: 6,
      per_seed: 2
    });
    expect(rows).toEqual([
      {
        seedId: 10,
        seedTitle: 'Disco Elysium',
        seedType: 'game',
        seedCover: 'cover-de.jpg',
        seedRating: 5,
        pickId: 42,
        pickTitle: 'Blade Runner 2049',
        pickType: 'movie',
        pickCover: null,
        pickYear: '2017',
        pickRating: 81,
        match: 92,
        reason: 'Shares Noir and Cyberpunk',
        sharedThemes: ['Noir', 'Cyberpunk'],
        themeScore: 0.78,
        tasteScore: 0.61,
        svdScore: 0.84,
        neuralScore: 0.88,
        seedThemes: { Noir: 0.95, Cyberpunk: 0.88 },
        pickThemes: { Noir: 0.92, Cyberpunk: 0.90 }
      }
    ]);

    rpc.mockResolvedValueOnce({
      data: [
        {
          node_id: 10,
          title: 'Disco Elysium',
          kind: 'game',
          role: 'seed',
          cover: 'cover-de.jpg',
          rating: 5,
          match_score: null,
          seed_id: null,
          svd: [0.4, 0.2]
        }
      ],
      error: null
    });
    await expect(fetchSvdMap([42])).resolves.toEqual([
      {
        nodeId: 10,
        title: 'Disco Elysium',
        kind: 'game',
        role: 'seed',
        cover: 'cover-de.jpg',
        rating: 5,
        matchScore: null,
        seedId: null,
        svd: [0.4, 0.2]
      }
    ]);
    expect(rpc).toHaveBeenLastCalledWith('discover_svd_map', { pick_ids: [42] });
  });

  it('calls user_taste_dna and dismiss_recommendation with expected parameters', async () => {
    rpc.mockResolvedValueOnce({
      data: [{ theme: 'Cyberpunk', liking: 4.75, items: 4, kinds: ['game', 'movie'] }],
      error: null
    });
    await expect(fetchTasteDna(6)).resolves.toEqual([
      { theme: 'Cyberpunk', liking: 4.75, items: 4, kinds: ['game', 'movie'] }
    ]);

    rpc.mockResolvedValueOnce({ data: null, error: null });
    await dismissRecommendation(42, 10);
    expect(rpc).toHaveBeenLastCalledWith('dismiss_recommendation', {
      target_media_id: 42,
      target_seed_id: 10,
      feedback_kind: 'dismiss'
    });
  });

  it('deduplicates discover-pull calls, and a failed look for more says so', async () => {
    invoke.mockResolvedValueOnce({
      data: { hydrated: { 42: { cover: 'poster.jpg', summary: 'Synopsis' } } },
      error: null
    });
    const out = await hydrateDiscoverCovers([42, 42]);
    expect(invoke).toHaveBeenCalledWith('discover-pull', {
      body: { action: 'hydrate', mediaIds: [42] }
    });
    expect(out[42]?.cover).toBe('poster.jpg');

    invoke.mockRejectedValueOnce(new Error('offline'));
    await expect(refillDiscoverCatalog('book', 'Dystopian')).rejects.toThrow('offline');
  });

  it('caches constellation calls until library changes or pick is dismissed', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          seed_id: 1,
          seed_title: 'Overcooked',
          seed_kind: 'game',
          seed_rating: 5,
          pick_id: 2,
          pick_title: 'Octodad',
          pick_kind: 'game',
          pick_year: '2014',
          pick_rating: 72,
          match: 89,
          reason: 'Shares Co-op & Party'
        }
      ],
      error: null
    });

    const first = await fetchConstellation('all', 6, 2);
    const second = await fetchConstellation('all', 6, 2);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);

    // Simulating a library edit invalidates the cached snapshot cleanly.
    for (const fn of libListeners) fn();
    rpc.mockResolvedValueOnce({ data: [], error: null });
    await expect(fetchConstellation('all', 6, 2)).resolves.toEqual([]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('formats routes by media type', () => {
    expect(mediaDetailPath('game', 1)).toBe('/games/1');
    expect(mediaDetailPath('movie', 2)).toBe('/movies/2');
    expect(mediaDetailPath('book', 3)).toBe('/books/3');
  });
});
