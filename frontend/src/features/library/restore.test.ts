import { beforeEach, expect, it, vi } from 'vitest';

/** A tiny shelf that behaves like the real tables, so an Undo can be compared with what was there. */
const db = vi.hoisted(() => ({
  user_media: [] as Record<string, unknown>[],
  reviews: [] as Record<string, unknown>[],
  shelves: [] as Record<string, unknown>[],
  calls: [] as unknown[][],
  /** A change of this column is refused. */
  refuse: ''
}));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    rpc: async (fn: string, args: object) => (fn === 'save_shelf' && db.calls.push([fn, args]), { data: { parts: [], away: [], due: [] }, error: null }),
    functions: { invoke: async () => ({ data: {}, error: null }) },
    from: (table: string) => {
      const rows = () => (db as unknown as Record<string, Record<string, unknown>[]>)[table] ?? [];
      const media = [{ id: 1, name: 'Hades', media_type: 'game', release_date: null, external_id: '9', series_name: null }];
      const where: [string, unknown][] = [];
      let gone = false;
      const hit = (r: Record<string, unknown>) => where.every(([k, v]) => r[k] === v);
      const read = () => (table === 'media' ? media : rows().filter(hit));
      const q: Record<string, unknown> = {
        maybeSingle: async () => ({ data: read()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => {
          if (gone) (db as unknown as Record<string, unknown>)[table] = rows().filter(r => !hit(r));
          res({ data: gone ? null : read(), error: null });
        },
        eq: (k: string, v: unknown) => (where.push([k, v]), q),
        delete: () => ((gone = true), q)
      };
      for (const m of ['select', 'neq', 'in', 'order', 'range']) q[m] = () => q;
      // the app reads back whether a row was there to change
      q.update = (row: Record<string, unknown>) => {
        const u: Record<string, unknown> = {
          eq: (k: string, v: unknown) => (where.push([k, v]), u),
          select: () => u,
          then: (res: (v: unknown) => void) => {
            if (db.refuse && db.refuse in row) return res({ data: null, error: new Error('no') });
            const found = rows().filter(hit);
            found.forEach(r => Object.assign(r, row));
            res({ data: found, error: null });
          }
        };
        return u;
      };
      const put = async (row: Record<string, unknown>, opts?: unknown) => {
        db.calls.push([table, row, opts]);
        const same = rows().find(r => r.user_id === row.user_id && r.media_id === row.media_id);
        if (same) Object.assign(same, row);
        else rows().push({ ...row });
        return { error: null };
      };
      q.upsert = put;
      q.insert = put;
      return q;
    }
  }
}));

const { clearLibraryCache, fetchLibrary, setShelfState, takeOffShelf } = await import('./api');
const { canUnlove, love, unlove } = await import('./love');
const { loadSeries, putAway } = await import('./useLooseEnds');

const old = (over = {}) => ({
  user_id: 'me', media_id: 1, status: 'gave_up', favourited: true, created_at: '2025-01-01', cover_asset_id: 4,
  finished_at: null, finished_precision: null, rating: 2, rated_at: '2025-02-02', rating_skipped_at: null, ...over
});
const load = async (row?: object, review?: object) => {
  db.user_media = row ? [{ ...row }] : [];
  db.reviews = review ? [{ ...review }] : [];
  clearLibraryCache();
  await fetchLibrary('me');
};
beforeEach(() => void (db.calls.length = 0));

it('taking back "I love it" returns the old stars with their old date', async () => {
  await load(old());
  await love(1);
  expect(db.user_media[0]).toMatchObject({ status: 'finished', rating: 5 });
  await love(1); // a second press must not become the thing to go back to
  await unlove(1);
  expect(db.user_media[0]).toEqual(old());
});

it('taking back "I love it" never deletes what was written since', async () => {
  await load();
  await love(1);
  await fetchLibrary('me');
  await vi.waitFor(async () => expect((await fetchLibrary('me')).length).toBe(1));
  db.reviews = [{ id: 7, user_id: 'me', media_id: 1, body: 'Mine' }];
  await unlove(1);
  expect(db.reviews).toHaveLength(1);
  expect(db.user_media).toHaveLength(1);
  expect(canUnlove(1)).toBe(false);
});

it('a new title loved by mistake goes away again', async () => {
  await load();
  await love(1);
  await vi.waitFor(async () => expect((await fetchLibrary('me')).length).toBe(1));
  await unlove(1);
  expect(db.user_media).toHaveLength(0);
});

it('Undo after taking a title off brings back all of it, review included', async () => {
  const row = old({ status: 'not_started', rating: null, rated_at: null });
  const review = { id: 7, user_id: 'me', media_id: 1, body: 'Mine' };
  await load({ ...row, last_event_at: 'made by the database' }, review);
  const undo = await takeOffShelf('me', 1);
  expect(db.user_media).toHaveLength(0);
  await undo();
  expect(db.user_media).toEqual([row]);
  expect(db.reviews).toEqual([review]);
});

it('and puts it back on your own shelves, in its old place', async () => {
  await load(old());
  const shelf = (ids: number[]) => [{
    id: 3, user_id: 'me', name: 'Cosy', description: null, private: true, shelf_items: ids.map((media_id, position) => ({ media_id, position }))
  }];
  db.shelves = shelf([8, 1, 9]);
  const undo = await takeOffShelf('me', 1);
  // the database drops it, and meanwhile the shelf got another title
  db.shelves = shelf([8, 9, 4]);
  await undo();
  expect(db.calls.at(-1)).toEqual(['save_shelf', { shelf: 3, name: 'Cosy', description: '', is_private: true, items: [8, 1, 9, 4] }]);
  db.shelves = [];
});

it('puts a series away without needing the right to change rows', async () => {
  await load(old());
  await setShelfState('me', 1, { status: 'finished' as never });
  await loadSeries('me');
  await putAway(5, true);
  expect(db.calls.at(-1)).toEqual(['series_put_away', { user_id: 'me', series_id: 5 }, { onConflict: 'user_id,series_id', ignoreDuplicates: true }]);
});

it('a stars change that fails leaves a heart that was saved meanwhile', async () => {
  await load(old({ status: 'finished', favourited: false }));
  db.refuse = 'rating';
  const stars = setShelfState('me', 1, { rating: 5 });
  await setShelfState('me', 1, { favourited: true });
  await expect(stars).rejects.toThrow();
  db.refuse = '';
  expect((await fetchLibrary('me'))[0]).toMatchObject({ rating: 2, favourited: true });
});
