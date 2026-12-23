import { describe, expect, it } from 'vitest';
import { STATUS } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import {
  activeSince,
  ago,
  dayEvents,
  dayTally,
  backlog,
  byMedia,
  finishedYears,
  heatmap,
  inProgress,
  onThisDay,
  ratingStats,
  spinPool,
  tasteLine,
  topThemes,
  yearStats
} from './stats';
import type { Logged } from './stats';

/** Local noon on a given calendar day — the only way to write a date in a test and
 *  have it still mean that day once `new Date(iso)` reads it back in local time. */
const at = (day: string) => new Date(`${day}T12:00:00`).toISOString();

let nextId = 1;
const item = (p: Partial<Logged> = {}): Logged => ({
  mediaId: nextId++,
  title: 'Thing',
  type: 'game',
  cover: null,
  status: STATUS.finished as Status,
  rating: 0,
  favourited: false,
  addedAt: at('2026-01-01'),
  finishedAt: null,
  ratedAt: null,
  ...p
});

const NOW = new Date('2026-12-08T12:00:00');

describe('byMedia', () => {
  const items = [item({ type: 'game' }), item({ type: 'movie' }), item({ type: 'book' })];

  it('keeps everything on All media', () => {
    expect(byMedia(items, 'all')).toHaveLength(3);
  });

  it('keeps only the chosen type', () => {
    expect(byMedia(items, 'book').map(i => i.type)).toEqual(['book']);
  });

  it('returns a new array, so a widget cannot sort the shelf in place', () => {
    expect(byMedia(items, 'all')).not.toBe(items);
  });
});

describe('heatmap undated', () => {
  it('keeps a month- or year-only finish off the day squares and counts it apart', () => {
    const map = heatmap(
      [
        item({ addedAt: at('2025-06-01'), finishedAt: at('2026-01-01'), finishedPrecision: 'year' }),
        item({ addedAt: at('2025-06-01'), finishedAt: at('2026-03-01'), finishedPrecision: 'month' })
      ],
      NOW,
      2026
    );
    expect(map.undated).toBe(2);
    expect(map.cells.find(c => c.day === '2026-01-01')!.n).toBe(0);
    expect(map.cells.find(c => c.day === '2026-03-01')!.n).toBe(0);
  });
});

describe('yearStats', () => {
  it('keeps a year-only finish in the total but out of every month', () => {
    const stats = yearStats(
      [
        item({ finishedAt: at('2026-01-01'), finishedPrecision: 'year' }),
        item({ finishedAt: at('2026-03-04') })
      ],
      NOW
    );
    expect(stats.total).toBe(2);
    expect(stats.undated).toBe(1);
    expect(stats.months[0]).toBe(0); // January is not where it was finished
    expect(stats.months[2]).toBe(1);
  });

  it('counts only what was finished in the current year', () => {
    const stats = yearStats(
      [
        item({ finishedAt: at('2026-03-04') }),
        item({ finishedAt: at('2026-11-30') }),
        item({ finishedAt: at('2025-12-31') }), // last year
        item({ finishedAt: null }) // still going
      ],
      NOW
    );
    expect(stats.total).toBe(2);
  });

  it('buckets by month, with January at index 0', () => {
    const stats = yearStats(
      [item({ finishedAt: at('2026-01-15') }), item({ finishedAt: at('2026-12-01') })],
      NOW
    );
    expect(stats.months[0]).toBe(1);
    expect(stats.months[11]).toBe(1);
    expect(stats.months).toHaveLength(12);
  });

  it('always returns twelve months, so the chart never reflows', () => {
    expect(yearStats([], NOW).months).toEqual(Array(12).fill(0));
    expect(yearStats([], NOW).monthTypes).toHaveLength(12);
  });

  it('splits each month by type as well, for the hovered bar', () => {
    const stats = yearStats(
      [
        item({ type: 'game', finishedAt: at('2026-02-02') }),
        item({ type: 'book', finishedAt: at('2026-02-03') }),
        item({ type: 'book', finishedAt: at('2026-04-04') })
      ],
      NOW
    );
    expect(stats.monthTypes[1]).toEqual([
      { type: 'game', count: 1 },
      { type: 'movie', count: 0 },
      { type: 'book', count: 1 }
    ]);
    expect(stats.monthTypes[3]).toEqual([
      { type: 'game', count: 0 },
      { type: 'movie', count: 0 },
      { type: 'book', count: 1 }
    ]);
    // and a month nothing landed in is three zeroes, not a gap
    expect(stats.monthTypes[0].every(k => k.count === 0)).toBe(true);
  });

  it('splits the count by type, in a fixed order', () => {
    const stats = yearStats(
      [
        item({ type: 'game', finishedAt: at('2026-02-02') }),
        item({ type: 'book', finishedAt: at('2026-02-03') }),
        item({ type: 'book', finishedAt: at('2026-04-04') })
      ],
      NOW
    );
    expect(stats.perType).toEqual([
      { type: 'game', count: 1 },
      { type: 'movie', count: 0 },
      { type: 'book', count: 2 }
    ]);
  });

  it('agrees with itself: the months and the types both sum to the total', () => {
    const stats = yearStats(
      [item({ finishedAt: at('2026-05-05') }), item({ type: 'movie', finishedAt: at('2026-05-06') })],
      NOW
    );
    expect(stats.months.reduce((a, b) => a + b, 0)).toBe(stats.total);
    expect(stats.perType.reduce((a, b) => a + b.count, 0)).toBe(stats.total);
  });

  it('reads a finish in local time, not UTC', () => {
    // a late-evening finish west of Greenwich is already tomorrow in UTC, and on
    // 31 December that would file the whole thing under the wrong year
    const stats = yearStats([item({ finishedAt: at('2026-12-31') })], NOW);
    expect(stats.months[11]).toBe(1);
  });
});

describe('ratingStats', () => {
  it('averages the rated only', () => {
    // an unrated shelf row is not a zero-star review
    const stats = ratingStats([item({ rating: 5 }), item({ rating: 3 }), item({ rating: 0 })]);
    expect(stats.avg).toBe(4);
    expect(stats.rated).toBe(2);
  });

  it('is zero and empty with nothing rated, rather than NaN', () => {
    const stats = ratingStats([item({ rating: 0 })]);
    expect(stats.avg).toBe(0);
    expect(stats.rated).toBe(0);
    expect(stats.halves.every(n => n === 0)).toBe(true);
  });

  it('gives every half star its own bar', () => {
    const { halves } = ratingStats([item({ rating: 4.5 }), item({ rating: 0.5 }), item({ rating: 5 })]);
    expect(halves).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 1, 1]);
  });

  it('counts every rated item exactly once across the spread', () => {
    const ratings = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
    const stats = ratingStats(ratings.map(rating => item({ rating })));
    expect(stats.halves.reduce((a, n) => a + n, 0)).toBe(ratings.length);
  });
});

describe('heatmap', () => {
  // 2026 is not a leap year and starts on a Thursday, so the map is 365 days behind
  // three blank Monday-first cells: 368 squares over 53 columns.
  it('covers one whole calendar year, Jan 1 to Dec 31', () => {
    const map = heatmap([], NOW);
    expect(map.cells).toHaveLength(365);
    expect(map.cells[0].day).toBe('2026-01-01');
    expect(map.cells[364].day).toBe('2026-12-31');
  });

  it('pads the first column so the weeks start on a Monday', () => {
    // Thursday 1 January leaves Monday, Tuesday and Wednesday empty
    expect(heatmap([], NOW).lead).toBe(3);
    // 2027 starts on a Friday, so it needs one more
    expect(heatmap([], NOW, 2027).lead).toBe(4);
  });

  it('asks for the columns the padded year actually needs', () => {
    expect(heatmap([], NOW).cols).toBe(53);
    // the 54-column worst case needs both: a leap year (366 days) that starts on a
    // Sunday (6 blank cells), which is 372 squares. 2012 was the last one.
    expect(heatmap([], new Date('2012-06-01T12:00:00'), 2012).cols).toBe(54);
  });

  it('keeps a leap day', () => {
    const map = heatmap([], new Date('2028-06-01T12:00:00'), 2028);
    expect(map.cells).toHaveLength(366);
    expect(map.cells.some(c => c.day === '2028-02-29')).toBe(true);
  });

  it('marks the days that have not happened yet', () => {
    const map = heatmap([], NOW);
    // today is not future; the 23 days after it are
    expect(map.cells.find(c => c.day === '2026-12-08')!.future).toBe(false);
    expect(map.cells.find(c => c.day === '2026-12-09')!.future).toBe(true);
    expect(map.cells.filter(c => c.future)).toHaveLength(23);
  });

  it('has no future days in a year that is over', () => {
    expect(heatmap([], NOW, 2025).cells.some(c => c.future)).toBe(false);
  });

  it('counts every way of logging a thing, on the day each happened', () => {
    // one item can score three times on three days: the map is about activity
    const map = heatmap(
      [item({ addedAt: at('2026-12-01'), ratedAt: at('2026-12-02'), finishedAt: at('2026-12-02') })],
      NOW
    );
    const on = (d: string) => map.cells.find(c => c.day === d)!.n;
    expect(on('2026-12-01')).toBe(1);
    expect(on('2026-12-02')).toBe(2);
  });

  it('reports the busiest day, which is what the shading scales against', () => {
    const map = heatmap(
      [
        item({ addedAt: at('2026-12-03'), ratedAt: at('2026-12-03'), finishedAt: at('2026-12-03') }),
        item({ addedAt: at('2026-12-04') })
      ],
      NOW
    );
    expect(map.max).toBe(3);
  });

  it('has a max of zero on an empty shelf, and no division by it', () => {
    const map = heatmap([], NOW);
    expect(map.max).toBe(0);
    expect(map.streak).toBe(0);
  });

  it('leaves out anything logged in another year', () => {
    const map = heatmap([item({ addedAt: at('2025-12-31') })], NOW);
    expect(map.cells.every(c => c.n === 0)).toBe(true);
  });

  it('shows a past year its own activity, and no streak', () => {
    const items = [item({ addedAt: at('2025-03-04') }), item({ addedAt: at('2025-03-05') })];
    const map = heatmap(items, NOW, 2025);
    expect(map.active).toBe(2);
    // a run "ending today" means nothing in a year that is over
    expect(map.streak).toBe(0);
  });

  it('counts a day once in `active`, however much happened on it', () => {
    const map = heatmap(
      [item({ addedAt: at('2025-03-04'), ratedAt: at('2025-03-04') })],
      NOW,
      2025
    );
    expect(map.active).toBe(1);
    expect(map.max).toBe(2);
  });

  it('counts a run of days ending today', () => {
    const map = heatmap(
      [
        item({ addedAt: at('2026-12-08') }),
        item({ addedAt: at('2026-12-07') }),
        item({ addedAt: at('2026-12-06') })
      ],
      NOW
    );
    expect(map.streak).toBe(3);
  });

  it('does not break a streak just because today is still young', () => {
    // the day is not over; a run that ended yesterday is still running
    const map = heatmap([item({ addedAt: at('2026-12-07') }), item({ addedAt: at('2026-12-06') })], NOW);
    expect(map.streak).toBe(2);
  });

  it('is zero once a whole day has been missed', () => {
    const map = heatmap([item({ addedAt: at('2026-12-06') })], NOW);
    expect(map.streak).toBe(0);
  });

  it('runs the cells oldest first, one day apart', () => {
    const { cells } = heatmap([], NOW);
    const first = new Date(`${cells[0].day}T12:00:00`);
    const last = new Date(`${cells[cells.length - 1].day}T12:00:00`);
    expect(Math.round((last.getTime() - first.getTime()) / 86_400_000)).toBe(364);
  });
});

describe('activeSince', () => {
  it('is this year when there is nothing logged', () => {
    expect(activeSince([], NOW)).toBe(2026);
  });

  it('reaches back to the earliest of the three stamps', () => {
    const items = [
      item({ addedAt: at('2024-05-01') }),
      item({ addedAt: at('2026-01-01'), finishedAt: at('2022-07-09') })
    ];
    // the oldest stamp wins even when it is not the oldest row
    expect(activeSince(items, NOW)).toBe(2022);
  });

  it('never starts after this year, so the stepper always has one year', () => {
    expect(activeSince([item({ addedAt: at('2030-01-01') })], NOW)).toBe(2026);
  });
});

describe('onThisDay', () => {
  it('finds the same date in an earlier year', () => {
    const memories = onThisDay([item({ title: 'Dishonored', finishedAt: at('2024-12-08') })], NOW);
    expect(memories).toHaveLength(1);
    expect(memories[0]).toMatchObject({ verb: 'Finished', years: 2 });
  });

  it('ignores today itself and anything later this year', () => {
    // "on this day" means a memory, not a thing finished an hour ago
    expect(onThisDay([item({ finishedAt: at('2026-12-08') })], NOW)).toEqual([]);
    expect(onThisDay([item({ finishedAt: at('2026-03-08') })], NOW)).toEqual([]);
  });

  it('ignores the same day number in another month', () => {
    expect(onThisDay([item({ finishedAt: at('2024-11-08') })], NOW)).toEqual([]);
  });

  it('falls back to a rating when nothing was finished that day', () => {
    const memories = onThisDay([item({ ratedAt: at('2023-12-08') })], NOW);
    expect(memories[0]).toMatchObject({ verb: 'Rated', years: 3 });
  });

  it('falls back to the day it went on the list', () => {
    expect(onThisDay([item({ addedAt: at('2025-12-08') })], NOW)[0]).toMatchObject({ verb: 'Added', years: 1 });
  });

  it('counts an item once when it was finished and rated the same day', () => {
    const memories = onThisDay(
      [item({ finishedAt: at('2022-12-08'), ratedAt: at('2022-12-08') })],
      NOW
    );
    expect(memories).toHaveLength(1);
    expect(memories[0].verb).toBe('Finished'); // the bigger of the two events
  });

  it('puts the most recent year first', () => {
    const memories = onThisDay(
      [item({ finishedAt: at('2019-12-08') }), item({ finishedAt: at('2025-12-08') })],
      NOW
    );
    expect(memories.map(m => m.years)).toEqual([1, 7]);
  });

  it('finds nothing on 29 February in a common year, rather than drifting to the 28th', () => {
    const leapDay = onThisDay([item({ finishedAt: at('2024-02-29') })], new Date('2026-02-28T12:00:00'));
    expect(leapDay).toEqual([]);
  });
});

describe('backlog', () => {
  it('picks up shelved and never-started rows over a year old', () => {
    const old = at('2024-01-01');
    const list = backlog(
      [
        item({ status: STATUS.shelved as Status, addedAt: old }),
        item({ status: STATUS.notStarted as Status, addedAt: old })
      ],
      NOW
    );
    expect(list).toHaveLength(2);
  });

  it('leaves anything started, finished or given up alone', () => {
    const old = at('2024-01-01');
    const list = backlog(
      [
        item({ status: STATUS.inProgress as Status, addedAt: old }),
        item({ status: STATUS.finished as Status, addedAt: old }),
        item({ status: STATUS.gaveUp as Status, addedAt: old })
      ],
      NOW
    );
    expect(list).toEqual([]);
  });

  it('leaves a recent shelving alone — it has not gone stale yet', () => {
    expect(backlog([item({ status: STATUS.shelved as Status, addedAt: at('2026-11-01') })], NOW)).toEqual([]);
  });

  it('defaults to half a year', () => {
    const shelved = (day: string) => [item({ status: STATUS.shelved as Status, addedAt: at(day) })];
    expect(backlog(shelved('2026-05-01'), NOW)).toHaveLength(1); // 221 days
    expect(backlog(shelved('2026-08-01'), NOW)).toHaveLength(0); // 129 days
  });

  it('counts each window from today', () => {
    const shelved = (day: string) => [item({ status: STATUS.shelved as Status, addedAt: at(day) })];
    // 2026-12-08 is NOW: 10 days, 40 days, 200 days and 400 days back
    expect(backlog(shelved('2026-11-28'), NOW, 'week')).toHaveLength(1);
    expect(backlog(shelved('2026-12-05'), NOW, 'week')).toHaveLength(0);
    expect(backlog(shelved('2026-10-29'), NOW, 'month')).toHaveLength(1);
    expect(backlog(shelved('2026-11-28'), NOW, 'month')).toHaveLength(0);
    expect(backlog(shelved('2025-11-03'), NOW, 'year')).toHaveLength(1);
    expect(backlog(shelved('2026-05-01'), NOW, 'year')).toHaveLength(0);
  });

  it('only ever widens as the window grows', () => {
    // a shorter window can never hold more than a longer one, or the counter in the
    // header would jump around as the user steps through the options
    const items = [30, 100, 200, 400].map(back =>
      item({ status: STATUS.shelved as Status, addedAt: new Date(NOW.getTime() - back * 86_400_000).toISOString() })
    );
    const sizes = (['week', 'month', 'half', 'year'] as const).map(a => backlog(items, NOW, a).length);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(sizes).toEqual([4, 3, 2, 1]);
  });

  it('offers the oldest first', () => {
    const list = backlog(
      [
        item({ title: 'newer', status: STATUS.shelved as Status, addedAt: at('2023-01-01') }),
        item({ title: 'older', status: STATUS.shelved as Status, addedAt: at('2020-01-01') })
      ],
      NOW
    );
    expect(list.map(i => i.title)).toEqual(['older', 'newer']);
  });
});

describe('finishedYears', () => {
  it('lists the years something was finished, newest first', () => {
    const years = finishedYears(
      [item({ finishedAt: at('2019-05-05') }), item({ finishedAt: at('2024-01-01') })],
      NOW
    );
    expect(years).toEqual([2026, 2024, 2019]);
  });

  it('always offers this year, even with nothing finished in it', () => {
    // the widget opens on "this year so far"; a picker that could not show it is absurd
    expect(finishedYears([], NOW)).toEqual([2026]);
    expect(finishedYears([item({ finishedAt: at('2020-02-02') })], NOW)).toEqual([2026, 2020]);
  });

  it('lists a year once however many things were finished in it', () => {
    const years = finishedYears(
      [item({ finishedAt: at('2024-01-01') }), item({ finishedAt: at('2024-09-09') })],
      NOW
    );
    expect(years).toEqual([2026, 2024]);
  });

  it('ignores things that were never finished', () => {
    expect(finishedYears([item({ finishedAt: null, ratedAt: at('2015-01-01') })], NOW)).toEqual([2026]);
  });
});

describe('yearStats for a chosen year', () => {
  it('counts that year rather than this one', () => {
    const items = [item({ finishedAt: at('2024-03-04') }), item({ finishedAt: at('2026-03-04') })];
    expect(yearStats(items, NOW, 2024).total).toBe(1);
    expect(yearStats(items, NOW, 2024).months[2]).toBe(1);
    expect(yearStats(items, NOW).total).toBe(1);
  });

  it('is empty, not broken, for a year with nothing in it', () => {
    const stats = yearStats([item({ finishedAt: at('2026-03-04') })], NOW, 1999);
    expect(stats.total).toBe(0);
    expect(stats.months).toEqual(Array(12).fill(0));
  });
});

describe('spinPool and inProgress', () => {
  it('spins over everything that could be started', () => {
    const pool = spinPool([
      item({ status: STATUS.shelved as Status }),
      item({ status: STATUS.notStarted as Status }),
      item({ status: STATUS.finished as Status })
    ]);
    expect(pool).toHaveLength(2);
  });

  it('carries only what is in progress, newest shelf row first', () => {
    const list = inProgress([
      item({ title: 'old', status: STATUS.inProgress as Status, addedAt: at('2026-01-01') }),
      item({ title: 'new', status: STATUS.inProgress as Status, addedAt: at('2026-10-01') }),
      item({ title: 'done', status: STATUS.finished as Status })
    ]);
    expect(list.map(i => i.title)).toEqual(['new', 'old']);
  });
});

describe('topThemes', () => {
  const themes = new Map([
    [1, ['Stealth', 'Sci-fi']],
    [2, ['Stealth']],
    [3, ['Cosy']]
  ]);

  it('ranks a theme by what the user thought of the things carrying it', () => {
    const list = topThemes(
      [
        { ...item({ rating: 5 }), mediaId: 1 },
        { ...item({ rating: 5 }), mediaId: 2 },
        { ...item({ rating: 1 }), mediaId: 3 }
      ],
      themes
    );
    expect(list[0]).toMatchObject({ name: 'Stealth', score: 10 });
    expect(list.map(t => t.name)).toEqual(['Stealth', 'Sci-fi', 'Cosy']);
  });

  it('counts an unrated item at the midpoint — shelving is a weak signal, not a bad one', () => {
    const list = topThemes([{ ...item({ rating: 0 }), mediaId: 3 }], themes);
    expect(list[0]).toMatchObject({ name: 'Cosy', score: 2.5 });
  });

  it('reports each theme as a share of the top one, so the bars fill the width', () => {
    const list = topThemes(
      [{ ...item({ rating: 4 }), mediaId: 1 }, { ...item({ rating: 4 }), mediaId: 2 }],
      themes
    );
    expect(list[0].share).toBe(1);
    expect(list[1].share).toBe(0.5);
  });

  it('splits each theme by the media it came from', () => {
    const [stealth] = topThemes(
      [{ ...item({ rating: 5 }), mediaId: 1 }, { ...item({ rating: 3, type: 'book' }), mediaId: 2 }],
      themes
    );
    expect(stealth.types).toEqual({ game: 5, movie: 0, book: 3 });
  });

  it('keeps to the limit asked for', () => {
    const many = new Map([[1, ['a', 'b', 'c', 'd', 'e', 'f']]]);
    expect(topThemes([{ ...item({ rating: 3 }), mediaId: 1 }], many)).toHaveLength(4);
    expect(topThemes([{ ...item({ rating: 3 }), mediaId: 1 }], many, 2)).toHaveLength(2);
  });

  it('is empty when nothing on the shelf has a theme yet', () => {
    expect(topThemes([item()], new Map())).toEqual([]);
  });

  it('breaks a tie by name, so the bars do not reshuffle on every render', () => {
    const tied = new Map([[1, ['Beta']], [2, ['Alpha']]]);
    const list = topThemes(
      [{ ...item({ rating: 3 }), mediaId: 1 }, { ...item({ rating: 3 }), mediaId: 2 }],
      tied
    );
    expect(list.map(t => t.name)).toEqual(['Alpha', 'Beta']);
  });
});

describe('ago', () => {
  const t = (iso: string) => ago(iso, NOW);

  it('stays short enough to sit beside a title', () => {
    expect(t(at('2026-12-08'))).toBe('now'); // NOW is noon on that day
    expect(t('2026-12-08T11:40:00')).toBe('20m');
    expect(t('2026-12-08T09:00:00')).toBe('3h');
    expect(t('2026-12-05T12:00:00')).toBe('3d');
    expect(t('2026-11-10T12:00:00')).toBe('4w');
    expect(t('2024-12-08T12:00:00')).toBe('2y');
  });

  it('rounds down at every boundary, so nothing ages early', () => {
    expect(t('2026-12-08T11:00:01')).toBe('59m');
    expect(t('2026-12-07T12:00:01')).toBe('23h');
    expect(t('2026-12-01T12:00:01')).toBe('6d');
  });
});

describe('tasteLine', () => {
  it('names the top two', () => {
    expect(tasteLine([{ name: 'Stealth' }, { name: 'Sci-fi' }]))
      .toBe('You love stealth and sci-fi.');
  });

  it('reads as a sentence with only one theme', () => {
    expect(tasteLine([{ name: 'Cosy' }])).toBe('You keep coming back to cosy.');
  });

  it('says something useful with none, rather than a blank headline', () => {
    expect(tasteLine([])).toMatch(/taste/i);
  });
});

describe('dayEvents', () => {
  it('splits one row into every thing that happened on the day', () => {
    // the same title twice: it was finished and then rated, which is two events
    const got = dayEvents(
      [item({ title: 'Tunic', addedAt: at('2026-11-01'), finishedAt: at('2026-12-03'), ratedAt: at('2026-12-03') })],
      '2026-12-03'
    );
    expect(got.map(e => e.verb)).toEqual(['Finished', 'Rated']);
  });

  it('calls watching a film watching', () => {
    const got = dayEvents([item({ type: 'movie', finishedAt: at('2026-12-03') })], '2026-12-03');
    expect(got[0].verb).toBe('Watched');
  });

  it('carries the score on the rating, and nothing else', () => {
    const got = dayEvents(
      [item({ rating: 4.5, addedAt: at('2026-12-03'), ratedAt: at('2026-12-03') })],
      '2026-12-03'
    );
    expect(got.find(e => e.verb === 'Rated')!.rating).toBe(4.5);
    expect(got.find(e => e.verb === 'Added')!.rating).toBeNull();
  });

  it('leaves out every other day', () => {
    expect(dayEvents([item({ addedAt: at('2026-12-02') })], '2026-12-03')).toEqual([]);
  });

  it('runs earliest first, so the covers read left to right as the day went', () => {
    const got = dayEvents(
      [
        item({ mediaId: 1, title: 'Late', addedAt: '2026-12-03T21:04:00.000Z' }),
        item({ mediaId: 2, title: 'Early', addedAt: '2026-12-03T08:10:00.000Z' })
      ],
      '2026-12-03'
    );
    expect(got.map(e => e.item.title)).toEqual(['Early', 'Late']);
  });

  it('counts the same days the heatmap does', () => {
    // the panel and the square it grew from must never disagree about a day
    const items = [
      item({ mediaId: 1, addedAt: at('2026-12-03'), ratedAt: at('2026-12-03') }),
      item({ mediaId: 2, finishedAt: at('2026-12-03') })
    ];
    const square = heatmap(items, NOW).cells.find(c => c.day === '2026-12-03')!;
    expect(dayEvents(items, '2026-12-03')).toHaveLength(square.n);
  });
});

describe('dayTally', () => {
  const ev = (type: 'game' | 'movie' | 'book') =>
    dayEvents([item({ type, addedAt: at('2026-12-03') })], '2026-12-03')[0];

  it('counts per type, games then movies then books', () => {
    expect(dayTally([ev('book'), ev('game'), ev('movie'), ev('game')])).toBe(
      '2 games, 1 movie, 1 book'
    );
  });

  it('uses the singular for one', () => {
    expect(dayTally([ev('game')])).toBe('1 game');
  });

  it('leaves out the types that did not happen', () => {
    expect(dayTally([ev('book')])).toBe('1 book');
  });

  it('says nothing rather than an empty string', () => {
    expect(dayTally([])).toBe('nothing');
  });
});
