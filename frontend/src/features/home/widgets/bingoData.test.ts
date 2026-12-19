// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabaseClient', () => ({ supabase: { from } }));

const { cachedRemote, bingoKey, clearWidgetCache, fetchBingoPick, saveBingoCard } = await import('./data');

/** A chainable query whose terminal calls resolve to `result`. */
const chain = (result: unknown, seen: { select?: string } = {}) => {
  const q: Record<string, unknown> = {};
  for (const k of ['eq', 'gte', 'order', 'insert']) q[k] = () => q;
  q.select = (cols: string) => ((seen.select ??= cols), q);
  q.limit = async () => result;
  q.maybeSingle = async () => result;
  return q;
};

beforeEach(() => {
  clearWidgetCache();
  from.mockReset();
  localStorage.clear();
});

it('fetchBingoPick reads media.name and skips excluded ids', async () => {
  const seen: { select?: string } = {};
  from
    .mockReturnValueOnce(chain({ data: { id: 7 }, error: null }))
    .mockReturnValueOnce(
      chain(
        {
          data: [
            { media_id: 1, accuracy: 0.99, media: { id: 1, name: 'Owned', media_type: 'game', external_rating: 90 } },
            { media_id: 2, accuracy: 0.8, media: [{ id: 2, name: 'Dune', media_type: 'book', external_rating: 80 }] }
          ],
          error: null
        },
        seen
      )
    );
  expect(await fetchBingoPick('Space Opera', new Set([1]))).toEqual({ mediaId: 2, title: 'Dune', type: 'book' });
  expect(seen.select).toContain('media!inner(id, name,');
  expect(seen.select).not.toContain('title');
});

const THEMES = Array.from({ length: 16 }, (_, i) => `t${i}`);
const SERVER = Array.from({ length: 16 }, (_, i) => `s${i}`);

it('saveBingoCard keeps the server card on a 23505 conflict', async () => {
  from
    .mockReturnValueOnce(chain({ data: null, error: { code: '23505' } }))
    .mockReturnValueOnce(chain({ data: { themes: SERVER }, error: null }));
  expect(await saveBingoCard('me', '2026-12', THEMES)).toEqual(SERVER);
  expect(JSON.parse(localStorage.getItem('ra:bingo:me:2026-12')!)).toEqual(SERVER);
  expect(cachedRemote(bingoKey('me', '2026-12'))).toEqual(SERVER);
});

it('saveBingoCard keeps the local card on other errors', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  from.mockReturnValueOnce(chain({ data: null, error: { code: '42501' } }));
  expect(await saveBingoCard('me', '2026-12', THEMES)).toEqual(THEMES);
  expect(JSON.parse(localStorage.getItem('ra:bingo:me:2026-12')!)).toEqual(THEMES);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});
