import { describe, expect, it } from 'vitest';
import { STATUS } from '@/features/library/shelf';
import type { Logged } from '@/features/home/widgets/stats';
import { checkName, cleanName, feed, profileStats, shelves, splitLine, swatchOf } from './data';
import type { OwnReview } from './data';

const item = (p: Partial<Logged> & { mediaId: number }): Logged => ({
  title: `Item ${p.mediaId}`, type: 'game', cover: null, status: STATUS.notStarted,
  rating: 0, favourited: false, addedAt: '2026-12-01T10:00:00Z', finishedAt: null, ratedAt: null,
  ...p
});

const review = (p: Partial<OwnReview> & { mediaId: number }): OwnReview => ({
  rating: 4, body: 'Good', createdAt: '2026-12-05T10:00:00Z',
  title: `Item ${p.mediaId}`, type: 'game', cover: null, ...p
});

describe('cleanName', () => {
  it('lowercases, turns spaces into underscores and drops the rest', () => {
    expect(cleanName('Sam Rivera!')).toBe('sam_rivera');
    expect(cleanName('a'.repeat(30))).toHaveLength(20);
  });
});

describe('checkName', () => {
  it('says nothing about an unchanged name, and allows the save', () => {
    expect(checkName('sam', 'sam')).toMatchObject({ msg: '', ok: true });
  });

  it('refuses the shapes the server refuses', () => {
    expect(checkName('ab', 'sam').msg).toBe('At least 3 characters');
    expect(checkName('_sam', 'sam').msg).toMatch(/start or end/);
    expect(checkName('sam.', 'sam').msg).toMatch(/start or end/);
    expect(checkName('Sam!', 'sam').msg).toMatch(/lowercase/);
    for (const n of ['ab', '_sam', 'sam.', 'Sam!']) expect(checkName(n, 'sam').ok).toBe(false);
  });

  it('does not ask the server about a name it already knows is wrong', () => {
    expect(checkName('ab', 'sam').askServer).toBe(false);
  });

  it('waits for the lookup before letting a free-looking name save', () => {
    expect(checkName('noor', 'sam', null)).toMatchObject({ ok: false, askServer: true });
    expect(checkName('noor', 'sam', true)).toMatchObject({ msg: '@noor is already taken', ok: false });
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

describe('profileStats', () => {
  const items = [
    item({ mediaId: 1, status: STATUS.finished, rating: 5, ratedAt: '2026-12-01T10:00:00Z' }),
    item({ mediaId: 2, status: STATUS.finished, rating: 4, ratedAt: '2026-12-01T10:00:00Z' }),
    item({ mediaId: 3, status: STATUS.notStarted })
  ];

  // the streak counts yesterday: heatmap gives today's grace day, and so does this
  it('counts rated, finished, backlog, reviews and the streak', () => {
    const s = profileStats(items, 7, new Date('2026-12-02T10:00:00Z'));
    expect(s.map(x => `${x.n} ${x.label}`)).toEqual([
      '2 rated', '2 finished', '4.5 average ★', '7 reviews', '1 in backlog', '1 day streak'
    ]);
  });

  it('leaves out a streak nobody is on, and counts one review as one', () => {
    const cold = profileStats(items, 1, new Date('2027-06-02T10:00:00Z'));
    expect(cold.map(x => x.label)).not.toContain('day streak');
    expect(cold.map(x => x.label)).toContain('review');
  });

  it('shows a dash for an average nobody has earned', () => {
    expect(profileStats([item({ mediaId: 1 })], 0)[2].n).toBe('–');
  });
});

describe('shelves', () => {
  it('splits each shelf by media and totals the whole library', () => {
    const list = shelves([
      item({ mediaId: 1, status: STATUS.finished, type: 'game' }),
      item({ mediaId: 2, status: STATUS.finished, type: 'movie' }),
      item({ mediaId: 3, status: STATUS.notStarted })
    ]);
    expect(list.reduce((a, s) => a + s.n, 0)).toBe(3);
    const done = list.find(s => s.status === STATUS.finished)!;
    expect(done.parts.map(p => p.n)).toEqual([1, 1, 0]);
    expect(splitLine(done)).toBe('1 game · 1 movie');
  });

  it('carries the whole shelf, not just the four on the card', () => {
    const many = [1, 2, 3, 4, 5].map(mediaId => item({ mediaId, status: STATUS.finished }));
    const done = shelves(many).find(s => s.status === STATUS.finished)!;
    expect(done.n).toBe(5);
    expect(done.items).toHaveLength(5);
  });

  it('has one card per shelf the app offers, however empty', () => {
    const list = shelves([]);
    expect(list).toHaveLength(5);
    expect(list.every(s => !s.n && !s.items.length)).toBe(true);
  });
});

describe('feed', () => {
  it('merges shelf events and reviews, newest first', () => {
    const events = feed(
      [item({ mediaId: 1, type: 'movie', addedAt: '2026-12-01T10:00:00Z', finishedAt: '2026-12-03T10:00:00Z' })],
      [review({ mediaId: 1, createdAt: '2026-12-04T10:00:00Z' })]
    );
    expect(events.map(e => e.verb)).toEqual(['reviewed', 'watched', 'added']);
  });

  it('does not report a rating and a review of the same thing on the same day twice', () => {
    const shelf = [item({ mediaId: 1, rating: 4, ratedAt: '2026-12-05T11:00:00Z' })];
    expect(feed(shelf, [review({ mediaId: 1, createdAt: '2026-12-05T10:00:00Z' })]).map(e => e.verb))
      .toEqual(['reviewed', 'added']);
    // a re-rate on another day is its own event
    expect(feed(shelf, [review({ mediaId: 1, createdAt: '2026-12-06T10:00:00Z' })]).map(e => e.verb))
      .toEqual(['reviewed', 'rated', 'added']);
  });

  it('keys every event uniquely, so one row can carry four of them', () => {
    const events = feed(
      [item({ mediaId: 1, addedAt: '2026-12-01T10:00:00Z', finishedAt: '2026-12-02T10:00:00Z', rating: 3, ratedAt: '2026-12-03T10:00:00Z' })],
      [review({ mediaId: 1, createdAt: '2026-12-04T10:00:00Z' })]
    );
    expect(new Set(events.map(e => e.key)).size).toBe(4);
  });
});
