import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `catalogRow` is the one write path with a race in it: two people adding the same
 * film at the same moment. The loser's insert is refused by the unique index, and the
 * row to use is the winner's. That branch cannot be reached by hand, so it is the one
 * thing here worth faking a database for.
 */
const { maybeSingle, single, invoke, rpc, awaited, tables } = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  single: vi.fn(),
  invoke: vi.fn(),
  rpc: vi.fn(),
  // what an awaited builder chain resolves to, and which tables were touched
  awaited: vi.fn(() => ({ data: [], error: null }) as unknown),
  tables: [] as string[]
}));

// Every builder call returns the same object, so any chain ends at one of the two
// terminals above; nothing on this path depends on which methods were called.
vi.mock('@/lib/supabaseClient', () => {
  const q: Record<string, unknown> = {
    maybeSingle,
    single,
    rpc,
    functions: { invoke },
    then: (res: (v: unknown) => void) => res(awaited())
  };
  q.from = (t: string) => (tables.push(t), q);
  for (const m of ['select', 'eq', 'ilike', 'in', 'insert', 'upsert', 'delete']) {
    q[m] = () => q;
  }
  return { supabase: q };
});

const { catalogRow, enrichThinCatalogDetail, onLibraryChange, removeFromLibrary } = await import('./api');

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

const thin = (id: number, over: Record<string, unknown> = {}) =>
  ({
    id,
    name: 'Fight Club',
    description: null,
    summary: null,
    releaseDate: null,
    externalSource: 'tmdb',
    externalId: '550',
    series: [],
    categories: [],
    themes: [],
    credits: [],
    cast: [],
    covers: [],
    screenshots: [],
    trailers: [],
    reviews: [],
    mine: null,
    ...over
  }) as unknown as Parameters<typeof enrichThinCatalogDetail>[1];

const fillCalls = () => rpc.mock.calls.filter(c => c[0] === 'fill_missing_media_info');

describe('enrichThinCatalogDetail retries and writes', () => {
  beforeEach(() => {
    invoke.mockReset();
    rpc.mockReset().mockResolvedValue({ error: null });
    awaited.mockReset().mockReturnValue({ data: [], error: null });
    tables.length = 0;
  });

  it('leaves the entry open after a transient Edge error so the next visit retries', async () => {
    invoke.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(enrichThinCatalogDetail('movie', thin(501))).resolves.toBe(false);
    await expect(enrichThinCatalogDetail('movie', thin(501))).resolves.toBe(false);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('picks the bookgenome match by author, not the first same-titled book', async () => {
    invoke.mockImplementation(async (fn: string) =>
      fn === 'discover-pull'
        ? { data: {}, error: null }
        : {
            data: {
              results: [
                { externalId: 'x', title: 'Dune', developers: ['Someone Else'], summary: 'wrong' },
                { externalId: 'y', title: 'Dune', developers: ['Frank Herbert'], summary: 'right' }
              ]
            },
            error: null
          }
    );
    const detail = thin(502, {
      name: 'Dune',
      externalSource: 'bookgenome',
      credits: [{ name: 'Frank Herbert', role: 'author' }]
    });
    await enrichThinCatalogDetail('book', detail);
    expect(fillCalls()[0]?.[1]).toMatchObject({ p_summary: 'right' });
  });

  it('takes no book when the known author matches none of the results', async () => {
    invoke.mockResolvedValue({
      data: { results: [{ externalId: 'x', title: 'Dune', developers: ['Someone Else'], summary: 'wrong' }] },
      error: null
    });
    const detail = thin(503, { name: 'Dune', externalSource: 'bookgenome', credits: [{ name: 'Frank Herbert', role: 'author' }] });
    await expect(enrichThinCatalogDetail('book', detail)).resolves.toBe(false);
    expect(fillCalls()).toHaveLength(0);
  });

  it('sends series fields and falls back to the 5-arg fill when the 9-arg call fails', async () => {
    invoke.mockResolvedValue({
      data: { result: { externalId: '550', title: 'Fight Club', summary: 'Plot.', seriesId: 3, seriesName: 'Saga', seriesPosition: 1, seriesCount: 2, covers: ['c.jpg'] } },
      error: null
    });
    rpc.mockImplementation(async (name: string, args: Record<string, unknown>) =>
      name === 'fill_missing_media_info' && 'p_series_id' in args ? { error: { code: 'PGRST202' } } : { error: null }
    );
    await enrichThinCatalogDetail('movie', thin(504));
    const calls = fillCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0][1]).toMatchObject({ p_media_id: 504, p_series_id: 3, p_series_name: 'Saga', p_series_position: 1, p_series_count: 2 });
    expect(calls[1][1]).not.toHaveProperty('p_series_id');
    expect(calls[1][1]).toMatchObject({ p_media_id: 504, p_summary: 'Plot.' });
  });

  const mlHit = { externalId: '550', title: 'Fight Club', summary: 'Plot.', covers: ['c.jpg'], themes: ['Heist'], themeScores: { Heist: 0.9 } };

  it('routes ML writes through discover-pull score_and_save_ml', async () => {
    invoke.mockImplementation(async (fn: string) =>
      fn === 'discover-pull' ? { data: { ok: true }, error: null } : { data: { result: mlHit }, error: null }
    );
    await enrichThinCatalogDetail('movie', thin(505));
    expect(invoke).toHaveBeenCalledWith('discover-pull', {
      body: expect.objectContaining({ action: 'score_and_save_ml', mediaId: 505 })
    });
    expect(rpc).not.toHaveBeenCalledWith('save_media_ml', expect.anything());
  });

  it('falls back to save_media_ml, then plain theme rows, when the Edge Function fails', async () => {
    invoke.mockImplementation(async (fn: string) =>
      fn === 'discover-pull' ? { data: null, error: { message: 'not deployed' } } : { data: { result: mlHit }, error: null }
    );
    rpc.mockImplementation(async (name: string) => (name === 'save_media_ml' ? { error: { code: '42501' } } : { error: null }));
    awaited.mockReturnValue({ data: [{ id: 11, name: 'Heist' }], error: null });
    await enrichThinCatalogDetail('movie', thin(506));
    expect(rpc).toHaveBeenCalledWith('save_media_ml', expect.objectContaining({ p_media_id: 506 }));
    expect(tables).toContain('media_themes');
  });
});

describe('removeFromLibrary', () => {
  beforeEach(() => {
    awaited.mockReset().mockReturnValue({ data: [], error: null });
    tables.length = 0;
  });

  it('keeps the shelf row and cache when the review delete fails', async () => {
    const changed = vi.fn();
    const off = onLibraryChange(changed);
    awaited.mockReturnValueOnce({ data: null, error: { code: '42501' } });
    await expect(removeFromLibrary('me', 5)).rejects.toMatchObject({ code: '42501' });
    expect(tables).toEqual(['reviews']);
    expect(changed).not.toHaveBeenCalled();
    off();
  });

  it('deletes the review, then the shelf row, then tells subscribers', async () => {
    const changed = vi.fn();
    const off = onLibraryChange(changed);
    await removeFromLibrary('me', 5);
    expect(tables).toEqual(['reviews', 'user_media']);
    expect(changed).toHaveBeenCalled();
    off();
  });

  it('leaves a complete title alone until the cover picker asks for more covers', async () => {
    const full = {
      id: 992,
      name: 'Heat',
      summary: 'Cops and robbers.',
      externalSource: 'tmdb',
      externalId: '949',
      credits: [{ name: 'Michael Mann', role: 'director' }],
      cast: [{ name: 'Al Pacino' }],
      covers: [{ id: 1, path: 'a' }],
      trailers: [{ id: 2, path: 'b' }],
      screenshots: []
    } as unknown as Parameters<typeof enrichThinCatalogDetail>[1];
    invoke.mockReset().mockResolvedValue({ data: { result: null }, error: null });
    await enrichThinCatalogDetail('movie', full);
    expect(invoke).not.toHaveBeenCalled();
    await enrichThinCatalogDetail('movie', full, true);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
