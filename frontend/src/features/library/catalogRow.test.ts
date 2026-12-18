import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `catalogRow` is the one write path with a race in it: two people adding the same
 * film at the same moment. The loser's insert is refused by the unique index, and the
 * row to use is the winner's. That branch cannot be reached by hand, so it is the one
 * thing here worth faking a database for.
 */
const { maybeSingle, single, invoke, rpc } = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  single: vi.fn(),
  invoke: vi.fn(),
  rpc: vi.fn()
}));

// Every builder call returns the same object, so any chain ends at one of the two
// terminals above; nothing on this path depends on which methods were called.
vi.mock('@/lib/supabaseClient', () => {
  const q: Record<string, unknown> = {
    maybeSingle,
    single,
    rpc,
    functions: { invoke },
    then: (res: (v: unknown) => void) => res({ data: [], error: null })
  };
  for (const m of ['from', 'select', 'eq', 'ilike', 'in', 'insert', 'upsert', 'delete']) {
    q[m] = () => q;
  }
  return { supabase: q };
});

const { catalogRow, enrichThinCatalogDetail } = await import('./api');

// only these two fields are read before the insert
const hit = { externalId: '42', title: 'Dune' } as unknown as Parameters<typeof catalogRow>[2];
const none = { data: null, error: null };

describe('catalogRow', () => {
  beforeEach(() => {
    maybeSingle.mockReset();
    single.mockReset();
  });

  it('reuses the row somebody else already added', async () => {
    maybeSingle.mockResolvedValueOnce({ data: { id: 7 }, error: null });
    await expect(catalogRow('movie', 'tmdb', hit)).resolves.toBe(7);
    expect(single).not.toHaveBeenCalled();
  });

  it('inserts when nobody has added it yet', async () => {
    maybeSingle.mockResolvedValueOnce(none);
    single.mockResolvedValueOnce({ data: { id: 8 }, error: null });
    await expect(catalogRow('movie', 'tmdb', hit)).resolves.toBe(8);
  });

  it('takes the winner of a race instead of failing the add', async () => {
    maybeSingle.mockResolvedValueOnce(none).mockResolvedValueOnce({ data: { id: 9 }, error: null });
    single.mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'duplicate key' } });
    await expect(catalogRow('movie', 'tmdb', hit)).resolves.toBe(9);
  });

  it('throws when the insert failed for some other reason', async () => {
    // no row turns up on the retry either, so there is nothing to fall back to
    maybeSingle.mockResolvedValueOnce(none).mockResolvedValueOnce(none);
    single.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'denied' } });
    await expect(catalogRow('movie', 'tmdb', hit)).rejects.toMatchObject({ code: '42501' });
  });

  it('throws when the first lookup itself fails', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: { code: '08006', message: 'no connection' } });
    await expect(catalogRow('movie', 'tmdb', hit)).rejects.toMatchObject({ code: '08006' });
  });
});

describe('enrichThinCatalogDetail', () => {
  it('shares the in-flight enrichment across concurrent mounts instead of returning false early', async () => {
    invoke.mockReset().mockResolvedValue({
      data: {
        result: {
          externalId: '550',
          title: 'Fight Club',
          summary: 'A full plot summary.',
          covers: ['https://image.tmdb.org/t/p/w780/p.jpg'],
          screenshots: [],
          videos: [],
          genres: [],
          themes: [],
          developers: ['David Fincher'],
          publishers: ['Fox'],
          cast: [{ name: 'Edward Norton', character: 'Narrator', photo: null }]
        }
      },
      error: null
    });
    rpc.mockReset().mockResolvedValue({ error: null });

    const thinDetail = {
      id: 991,
      name: 'Fight Club',
      description: null,
      summary: null,
      releaseDate: null,
      externalRating: 84,
      externalRatingCount: 1000,
      externalSource: 'tmdb',
      externalId: '550',
      seriesName: null,
      seriesPosition: null,
      seriesCount: null,
      series: [],
      categories: [],
      themes: [],
      credits: [],
      cast: [],
      covers: [],
      screenshots: [],
      trailers: [],
      reviews: [],
      moreReviews: false,
      mine: null
    } as unknown as Parameters<typeof enrichThinCatalogDetail>[1];

    const [first, second] = await Promise.all([
      enrichThinCatalogDetail('movie', thinDetail),
      enrichThinCatalogDetail('movie', thinDetail)
    ]);

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
