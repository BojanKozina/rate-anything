import { describe, expect, it } from 'vitest';
import { STATUS } from '@/features/library/shelf';
import type { Logged } from '@/features/home/widgets/stats';
import { bestOf, checkName, cleanName, diary, diaryYears, sideStats, swatchOf } from './data';
import type { LibraryItem } from '@/features/library/api';

const item = (p: Partial<Logged> & { mediaId: number }): Logged => ({
  title: `Item ${p.mediaId}`, type: 'game', cover: null, status: STATUS.notStarted,
  rating: 0, favourited: false, addedAt: '2026-12-01T10:00:00Z', finishedAt: null, ratedAt: null,
  ...p
});

describe('cleanName', () => {
  it('lowercases, turns spaces into underscores and drops the rest', () => {
    expect(cleanName('Sam Rivera!')).toBe('sam_rivera');
    expect(cleanName('a'.repeat(30))).toHaveLength(20);
  });
});

describe('checkName', () => {
  it('says nothing about an unchanged name, and allows the save', () => {
    expect(checkName('sam', 'sam')).toMatchObject({ msg: 'rateanything.app/@sam', ok: true });
  });

  it('refuses the shapes the server refuses', () => {
    expect(checkName('ab', 'sam').msg).toBe('At least 3 characters.');
    expect(checkName('_sam', 'sam').msg).toMatch(/start or end/);
    expect(checkName('sam.', 'sam').msg).toMatch(/start or end/);
    expect(checkName('Sam!', 'sam').msg).toMatch(/Lowercase/);
    for (const n of ['ab', '_sam', 'sam.', 'Sam!']) expect(checkName(n, 'sam').ok).toBe(false);
  });

  it('does not ask the server about a name it already knows is wrong', () => {
    expect(checkName('ab', 'sam').askServer).toBe(false);
  });

  it('waits for the lookup before letting a free-looking name save', () => {
    expect(checkName('noor', 'sam', null)).toMatchObject({ ok: false, askServer: true });
    expect(checkName('noor', 'sam', true)).toMatchObject({ msg: '@noor is taken.', ok: false });
    expect(checkName('noor', 'sam', false)).toMatchObject({ ok: true, tone: 'good' });
  });
});

describe('swatchOf', () => {
  it('uses the stored colour when there is one', () => {
    expect(swatchOf('sam', 'mint')[0]).toBe('mint');
  });

  it('gives the same handle the same colour when there is not', () => {
    expect(swatchOf('sam', null)).toBe(swatchOf('sam', null));
    expect(swatchOf('sam', 'nonsense')[0]).toBe(swatchOf('sam', null)[0]);
  });
});

describe('diary', () => {
  const it0 = (id: number, at: string, rating = 0, type: 'game' | 'movie' = 'game') =>
    ({ mediaId: id, title: `t${id}`, type, cover: null, status: STATUS.finished, rating, finishedAt: at, addedAt: at, ratedAt: null }) as unknown as LibraryItem;
  const items = [it0(1, '2026-03-02T12:00:00Z', 4), it0(2, '2026-03-20T12:00:00Z', 5, 'movie'), it0(3, '2026-11-01T12:00:00Z', 5), it0(4, '2025-05-01T12:00:00Z', 5)];

  it('groups a year by month, newest first, and filters by type', () => {
    const d = diary(items, 2026, 'all');
    expect(d.total).toBe(3);
    expect(d.months.map(m => m.month)).toEqual([10, 2]);
    expect(d.months[1].items.map(i => i.mediaId)).toEqual([2, 1]);
    expect(diary(items, 2026, 'movie').total).toBe(1);
  });
  it('shows the reviewed 5★ things, or every 5★ thing when none is reviewed', () => {
    const rev = [{ mediaId: 2, rating: 5, body: 'Loved it. More words.', createdAt: '', title: '', type: 'movie' as const, cover: null }];
    expect(bestOf(items, rev, 2026)).toMatchObject([{ item: { mediaId: 2 }, quote: 'Loved it.' }]);
    expect(bestOf(items, [], 2026).map(b => b.item.mediaId)).toEqual([3, 2]); // newest finished first
    expect(bestOf([items[0]], [], 2026).map(b => b.item.mediaId)).toEqual([1]); // no 5★: the top one
    expect(bestOf(items, [], 2024)).toEqual([]);
  });
  it('lists years with something finished', () => {
    expect(diaryYears(items, new Date('2026-12-14'))).toEqual([2026, 2025]);
  });
});

describe('sideStats', () => {
  it('counts ratings, finishes and the list, and says whose list', () => {
    const rows = sideStats([item({ mediaId: 1, rating: 4, status: STATUS.finished }), item({ mediaId: 2 })], false);
    expect(rows).toEqual([['Ratings', '1'], ['Average', '★ 4.0'], ['Finished', '1'], ['On their list', '1']]);
    expect(sideStats([], true)[1]).toEqual(['Average', '–']);
  });
});
