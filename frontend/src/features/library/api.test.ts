import { beforeEach, describe, expect, it, vi } from 'vitest';

const { maybeSingle, invoke, awaited, tables } = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  invoke: vi.fn(),
  // what an awaited builder chain resolves to, given its table and range, and which tables were touched
  awaited: vi.fn((_table: string, _range: number[]) => ({ data: [], error: null }) as unknown),
  tables: [] as string[]
}));

// Any chain of builder calls ends at one of the terminals above; nothing here depends on the filters.
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    functions: { invoke },
    from: (table: string) => {
      tables.push(table);
      let range: number[] = [];
      const q: Record<string, unknown> = { maybeSingle, then: (res: (v: unknown) => void) => res(awaited(table, range)) };
      q.single = async () => ({ data: { id: 7 }, error: null });
      for (const m of ['select', 'eq', 'neq', 'in', 'order', 'delete']) q[m] = () => q;
      q.range = (...r: number[]) => ((range = r), q);
      return q;
    }
  }
}));

const { enrichThinCatalogDetail, fetchGameDetail, loadLibrary, onLibraryChange, removeFromLibrary, saveCatalogItem } = await import('./api');

type Detail = Parameters<typeof enrichThinCatalogDetail>[1];
const thin = (id: number, over: Record<string, unknown> = {}) =>
  ({
    id, name: 'Fight Club', summary: null, description: null, externalSource: 'tmdb', externalId: '550',
    credits: [], cast: [], covers: [], screenshots: [], trailers: [], ...over
  }) as unknown as Detail;

beforeEach(() => {
  maybeSingle.mockReset().mockResolvedValue({ data: null, error: null });
  invoke.mockReset().mockResolvedValue({ data: { mediaId: 8 }, error: null });
  awaited.mockReset().mockReturnValue({ data: [], error: null });
  tables.length = 0;
});

it('finds your own review when many newer ones came after it', async () => {
  const review = (id: number) => ({ id, user_id: `u${id}`, rating: 3 });
  awaited.mockImplementation(table => ({ data: table === 'reviews' ? [review(5), review(4), review(3)] : [], error: null }));
  maybeSingle.mockResolvedValueOnce({ data: review(1), error: null });
  const d = await fetchGameDetail(7, 'u1', 2);
  expect(d.reviews.map(r => r.id)).toEqual([5, 4, 1]);
  expect(d.moreReviews).toBe(true);
});

describe('saveCatalogItem', () => {
  it('opens a title we already have without asking the source', async () => {
    maybeSingle.mockResolvedValueOnce({ data: { id: 7 }, error: null });
    await expect(saveCatalogItem('movie', '42')).resolves.toBe(7);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('sends the server only the id, and writes nothing itself', async () => {
    await expect(saveCatalogItem('movie', '42')).resolves.toBe(8);
    expect(invoke).toHaveBeenNthCalledWith(1, 'tmdb-search', { body: { id: '42', save: true } });
    expect(tables).toEqual(['media']);
  });

  it('asks for the rest of a series after a book', async () => {
    invoke.mockResolvedValue({ data: { mediaId: 8, seriesId: 77 }, error: null });
    await saveCatalogItem('book', '42');
    expect(invoke).toHaveBeenCalledWith('hardcover-search', { body: { seriesId: 77, save: true } });
  });

  it('throws when the source or the lookup fails, or the title does not exist', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    await expect(saveCatalogItem('game', '1')).rejects.toMatchObject({ message: 'down' });
    invoke.mockResolvedValueOnce({ data: { mediaId: null }, error: null });
    await expect(saveCatalogItem('game', '1')).rejects.toThrow('could not be loaded');
    maybeSingle.mockResolvedValueOnce({ data: null, error: { code: '08006' } });
    await expect(saveCatalogItem('game', '1')).rejects.toMatchObject({ code: '08006' });
  });
});

describe('enrichThinCatalogDetail', () => {
  it('shares one request between two mounts', async () => {
    const both = await Promise.all([enrichThinCatalogDetail('movie', thin(991)), enrichThinCatalogDetail('movie', thin(991))]);
    expect(both).toEqual([true, true]);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it('tries again after a failed call, but not after the source had nothing', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: 'boom' } }).mockResolvedValue({ data: { mediaId: null }, error: null });
    for (let i = 0; i < 3; i++) await expect(enrichThinCatalogDetail('movie', thin(501))).resolves.toBe(false);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('lets the server find an imported book by our id', async () => {
    await enrichThinCatalogDetail('book', thin(502, { externalSource: 'bookgenome' }));
    expect(invoke).toHaveBeenCalledWith('hardcover-search', { body: { fill: 502, save: true } });
  });

  it('leaves a complete title alone until the cover picker asks for more covers', async () => {
    const full = thin(992, {
      summary: 'Cops and robbers.', credits: [{ name: 'Michael Mann', role: 'director' }], cast: [{ name: 'Al Pacino' }],
      covers: [{ id: 1, path: 'a' }], trailers: [{ id: 2, path: 'b' }]
    });
    await enrichThinCatalogDetail('movie', full);
    expect(invoke).not.toHaveBeenCalled();
    await enrichThinCatalogDetail('movie', full, true);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});

describe('loadLibrary', () => {
  it('reads past the 1,000 rows Supabase returns at once', async () => {
    const all: Record<string, { [k: string]: unknown }[]> = {
      user_media: Array.from({ length: 2300 }, (_, i) => ({ media_id: i, status: 'finished' })),
      media: [{ id: 2299, name: 'Last', media_type: 'game', release_date: null }]
    };
    awaited.mockImplementation((table, [from, to]) => ({ data: (all[table] ?? []).slice(from, to + 1), error: null }));
    expect((await loadLibrary('me')).some(i => i.title === 'Last')).toBe(true);
    expect(tables.filter(t => t === 'user_media')).toHaveLength(3);
    expect(tables.filter(t => t === 'media')).toHaveLength(12); // 2,300 ids, 200 to a request
  });

  it('fails loudly when titles do not load, but survives missing credits', async () => {
    const row = { user_media: [{ media_id: 1, status: 'finished' }], media: [{ id: 1, name: 'A', media_type: 'game', release_date: null }] };
    const failing = (bad: string) => (table: string) =>
      table === bad ? { data: null, error: { code: 'x' } } : { data: row[table as 'media'] ?? [], error: null };
    awaited.mockImplementation(failing('media_assets'));
    await expect(loadLibrary('me')).rejects.toMatchObject({ code: 'x' });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    awaited.mockImplementation(failing('media_credits'));
    await expect(loadLibrary('me')).resolves.toHaveLength(1);
    quiet.mockRestore();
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
});
