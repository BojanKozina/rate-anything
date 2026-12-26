import { describe, expect, it } from 'vitest';
import { STATUS, canFinishOn, finishBounds, finishedLabel, noon, releaseState, shelfWrite, ymd } from './shelf';

/**
 * These four rules were each asked for by hand and none of them is visible in the UI
 * when it breaks: a lost finish date looks like a game you never finished, and a
 * rating that survives "not started" looks like a score you forgot you gave.
 */
describe('shelfWrite', () => {
  const NOW = '2026-12-03T12:00:00.000Z';
  const LAST_YEAR = '2025-04-02T09:30:00.000Z';

  it('leaves a patch alone when the status is not changing', () => {
    expect(shelfWrite({ rating: 4 }, { status: STATUS.inProgress, finishedAt: null }, NOW)).toEqual({
      rating: 4,
      rated_at: NOW
    });
    expect(shelfWrite({ favourited: true }, null, NOW)).toEqual({ favourited: true });
  });

  it('stamps the rating date whenever the stars change', () => {
    expect(shelfWrite({ rating: 0.5 }, null, NOW)).toEqual({ rating: 0.5, rated_at: NOW });
    // clearing the stars clears the stamp, or the row keeps a date it no longer earns
    expect(shelfWrite({ rating: null }, null, NOW)).toEqual({ rating: null, rated_at: null });
  });

  it('leaves the rating date alone when only the status moves', () => {
    expect(shelfWrite({ status: STATUS.shelved }, null, NOW)).toEqual({
      status: STATUS.shelved,
      finished_at: null,
      finished_precision: null
    });
  });

  it('stamps the finish date on the way into finished', () => {
    expect(shelfWrite({ status: STATUS.finished }, { status: STATUS.inProgress, finishedAt: null }, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW,
      finished_precision: 'day'
    });
  });

  it('keeps the original date when finished is re-picked', () => {
    expect(
      shelfWrite({ status: STATUS.finished }, { status: STATUS.finished, finishedAt: LAST_YEAR }, NOW)
      // no precision key: the date did not move, so whatever it was given with stands
    ).toEqual({ status: STATUS.finished, finished_at: LAST_YEAR });
  });

  it('stamps a finished row that never had a date', () => {
    expect(shelfWrite({ status: STATUS.finished }, { status: STATUS.finished, finishedAt: null }, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW,
      finished_precision: 'day'
    });
  });

  it('clears the date on the way out of finished', () => {
    expect(
      shelfWrite({ status: STATUS.inProgress }, { status: STATUS.finished, finishedAt: LAST_YEAR }, NOW)
    ).toEqual({ status: STATUS.inProgress, finished_at: null, finished_precision: null });
  });

  it('drops the rating when the game goes back to not started', () => {
    expect(
      shelfWrite({ status: STATUS.notStarted }, { status: STATUS.finished, finishedAt: LAST_YEAR }, NOW)
    ).toEqual({
      status: STATUS.notStarted,
      finished_at: null,
      finished_precision: null,
      rating: null,
      rated_at: null
    });
  });

  it('ignores a stale date on a row that is not finished', () => {
    // un-finishing clears the date, so this should not happen — but if a row ever
    // carries one, finishing again must not resurrect it as the new finish date
    expect(shelfWrite({ status: STATUS.finished }, { status: STATUS.shelved, finishedAt: LAST_YEAR }, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW,
      finished_precision: 'day'
    });
  });

  it('works with no shelf row at all', () => {
    expect(shelfWrite({ status: STATUS.finished }, null, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW,
      finished_precision: 'day'
    });
  });

  it('takes the date the panel gave over the clock', () => {
    expect(
      shelfWrite(
        { status: STATUS.finished, finished: { at: LAST_YEAR, precision: 'day' } },
        { status: STATUS.inProgress, finishedAt: null },
        NOW
      )
    ).toEqual({ status: STATUS.finished, finished_at: LAST_YEAR, finished_precision: 'day' });
  });

  it('overwrites a date that was already there when the panel answers again', () => {
    // without this, correcting a wrong finish date would silently do nothing
    expect(
      shelfWrite(
        { status: STATUS.finished, finished: { at: NOW, precision: 'month' } },
        { status: STATUS.finished, finishedAt: LAST_YEAR },
        NOW
      )
    ).toEqual({ status: STATUS.finished, finished_at: NOW, finished_precision: 'month' });
  });

  it('lets a finished row have no date at all', () => {
    // "I don't know" — finished is still true, the date is simply not known, so the
    // stamp must not quietly fill itself in from the clock
    expect(
      shelfWrite(
        { status: STATUS.finished, finished: { at: null, precision: null } },
        { status: STATUS.finished, finishedAt: LAST_YEAR },
        NOW
      )
    ).toEqual({ status: STATUS.finished, finished_at: null, finished_precision: null });
  });

  it('never sends the panel answer to the database as a column', () => {
    // `finished` is the shape the UI speaks; the row has finished_at and
    // finished_precision, and a stray key would be rejected by PostgREST
    const wrote = shelfWrite(
      { status: STATUS.finished, finished: { at: LAST_YEAR, precision: 'year' } },
      null,
      NOW
    );
    expect(wrote).not.toHaveProperty('finished');
  });
});

/**
 * What decides whether the Add button works at all. Getting this wrong in either
 * direction is invisible until someone complains: too strict and a released book
 * cannot be shelved, too loose and next year's game collects ratings today.
 */
describe('releaseState', () => {
  const NOW = new Date('2026-12-07T12:00:00.000Z');

  it('lets through anything already out', () => {
    expect(releaseState('2020-03-03', NOW)).toEqual({ released: true, label: '' });
  });

  it('holds back a date still ahead', () => {
    expect(releaseState('2027-05-01', NOW)).toEqual({ released: false, label: 'Upcoming' });
  });

  it('lets through a title whose date nobody recorded', () => {
    // one search result in fifteen arrives with no date, and nearly all of them are
    // old rather than upcoming — a 1982 documentary, a foreign edition of a 1968 novel
    expect(releaseState(null, NOW)).toEqual({ released: true, label: '' });
  });

  it('counts the release day itself as out', () => {
    // a date with no time is midnight, so the whole of release day reads as past
    expect(releaseState('2026-12-07', NOW).released).toBe(true);
  });

  it('goes by the calendar here, not by UTC', () => {
    const midnight = new Date(2026, 11, 7, 0, 30);
    expect(releaseState('2026-12-07', midnight).released).toBe(true);
    expect(releaseState('2026-12-08', new Date(2026, 11, 7, 23, 30)).released).toBe(false);
  });

  it('holds back tomorrow', () => {
    expect(releaseState('2026-12-08', NOW).released).toBe(false);
  });
});

/**
 * The finish-date picker speaks in calendar days and the row stores an instant. These
 * two are the whole of that conversion, and getting it wrong is the bug that made a
 * date picked as 3 March read back as 2 March for anyone west of Greenwich.
 */
describe('a write that is not about the finish', () => {
  it('leaves the finish columns out entirely, which means keep what is there', () => {
    // Rating a finished game must not touch its date. The optimistic update read the
    // missing key as null and wiped the date off the button until the next reload.
    const out = shelfWrite({ rating: 4 }, null, '2026-12-07T12:00:00.000Z');
    expect('finished_at' in out).toBe(false);
    expect('finished_precision' in out).toBe(false);
  });

  it('says the same for a favourite', () => {
    const out = shelfWrite({ favourited: true }, null, '2026-12-07T12:00:00.000Z');
    expect('finished_at' in out).toBe(false);
    expect('finished_precision' in out).toBe(false);
  });
});

describe('noon and ymd', () => {
  it('round-trips a day without losing it to the time zone', () => {
    // midnight would land on the day before in any negative offset; noon cannot
    expect(ymd(new Date(noon('2026-03-03')))).toBe('2026-03-03');
    expect(ymd(new Date(noon('2026-01-01')))).toBe('2026-01-01');
    expect(ymd(new Date(noon('2026-12-31')))).toBe('2026-12-31');
  });

  it('saves Yesterday as yesterday, across a month boundary', () => {
    // the quick pick walks back a day from now; 1 December must become 30 November
    const from = new Date(2026, 11, 1, 9, 30);
    from.setDate(from.getDate() - 1);
    expect(ymd(from)).toBe('2026-11-30');
    expect(ymd(new Date(noon(ymd(from))))).toBe('2026-11-30');
  });

  it('stores a Yesterday pick rather than stamping the clock', () => {
    const picked = noon('2026-12-06');
    expect(
      shelfWrite(
        { status: STATUS.finished, finished: { at: picked, precision: 'day' } },
        null,
        '2026-12-07T12:00:00.000Z'
      )
    ).toEqual({ status: STATUS.finished, finished_at: picked, finished_precision: 'day' });
  });
});

describe('finishedLabel', () => {
  it('says only as much as the precision earns', () => {
    const at = noon('2026-03-03');
    expect(finishedLabel(at, 'year')).toBe('2026');
    expect(finishedLabel(at, 'month')).toBe('Mar 2026');
    // The day order is the reader's, not ours: "Mar 3, 2026" in the US and
    // "3 Mar 2026" here. Asserting one of them would fail on the other machine.
    const day = finishedLabel(at, 'day');
    expect(day).toContain('Mar');
    expect(day).toContain('3');
    expect(day).toContain('2026');
    expect(day).not.toBe(finishedLabel(at, 'month'));
  });

  it('is empty with no date, so the button reads just "Finished"', () => {
    expect(finishedLabel(null, null)).toBe('');
  });
});

/**
 * What the finish-date picker will and will not offer. Both ends matter: a date after
 * today is a typo, and one before the thing came out is a typo that also sorts to the
 * top of "Recently finished" and stays there.
 */
describe('finishBounds and canFinishOn', () => {
  const NOW = new Date(2026, 11, 7, 9, 30); // local, like the picker's own clock

  it('takes the day off a release date without parsing it', () => {
    // new Date('2017-12-20') is midnight UTC and reads back as the 19th west of
    // Greenwich, which would quietly let you finish a game the day before release
    expect(finishBounds('2017-12-20', NOW)).toEqual({ min: '2017-12-20', max: '2026-12-07' });
    expect(finishBounds('2017-12-20T00:00:00Z', NOW).min).toBe('2017-12-20');
  });

  it('has no floor when nobody recorded a release date', () => {
    expect(finishBounds(null, NOW)).toEqual({ min: null, max: '2026-12-07' });
  });

  it('allows the release day and today, and nothing outside them', () => {
    const b = finishBounds('2017-12-20', NOW);
    expect(canFinishOn('2017-12-20', b)).toBe(true); // finished it on release day
    expect(canFinishOn('2026-12-07', b)).toBe(true); // finished it this morning
    expect(canFinishOn('2017-12-19', b)).toBe(false); // the day before it existed
    expect(canFinishOn('2026-12-08', b)).toBe(false); // tomorrow
  });

  it('keeps no floor permissive rather than blocking everything', () => {
    const b = finishBounds(null, NOW);
    expect(canFinishOn('1970-01-01', b)).toBe(true);
    expect(canFinishOn('2026-12-08', b)).toBe(false);
  });

  it('compares whole years correctly, not as numbers in text', () => {
    // '999-01-01' vs '1000-01-01' would break a naive string compare; four-digit
    // years are what the grids build, so this is the shape that has to hold
    const b = finishBounds('2017-12-20', NOW);
    expect(canFinishOn('2018-01-01', b)).toBe(true);
    expect(canFinishOn('2016-12-31', b)).toBe(false);
  });
});

describe('shelfWrite: the corners', () => {
  const NOW = '2026-12-08T10:00:00.000Z';

  it('clears the rating date when the stars are taken off', () => {
    // rated_at drives "Recently rated"; leaving it behind would keep an unrated row
    // sitting in that shelf forever
    expect(shelfWrite({ rating: null }, null, NOW)).toEqual({ rating: null, rated_at: null });
  });

  it('stamps the rating date for half stars too', () => {
    expect(shelfWrite({ rating: 0.5 }, null, NOW)).toEqual({ rating: 0.5, rated_at: NOW });
  });

  it('treats a zero rating as unrated, not as a score', () => {
    // 0 is how the UI says "no stars". Stored as 0 it was a real score to every
    // query asking `rating is not null`: Hot takes and Taste twin counted it.
    expect(shelfWrite({ rating: 0 }, null, NOW)).toEqual({ rating: null, rated_at: null });
  });

  it('puts a rating back with the date it was first given', () => {
    // Undo restoring last March's ★4 must not make it today's rating
    const march = '2026-03-04T12:00:00.000Z';
    expect(shelfWrite({ rating: 4, ratedAt: march }, null, NOW)).toEqual({ rating: 4, rated_at: march });
  });

  it('never sends the restore date to the database as a column', () => {
    expect(shelfWrite({ rating: 4, ratedAt: NOW }, null, NOW)).not.toHaveProperty('ratedAt');
  });

  it('clears the finish date leaving finished for any other status', () => {
    const was = { status: STATUS.finished, finishedAt: '2020-03-03T12:00:00.000Z' };
    for (const to of [STATUS.inProgress, STATUS.shelved, STATUS.gaveUp, STATUS.notStarted]) {
      const out = shelfWrite({ status: to }, was, NOW);
      expect(out.finished_at).toBeNull();
      expect(out.finished_precision).toBeNull();
    }
  });

  it('keeps the precision when a finished row is re-picked', () => {
    // the date is kept, so the precision it was given with has to be kept as well —
    // writing 'day' over a year-only finish would turn "2020" into "Jan 1, 2020"
    const out = shelfWrite(
      { status: STATUS.finished },
      { status: STATUS.finished, finishedAt: '2020-01-01T12:00:00.000Z' },
      NOW
    );
    expect(out.finished_at).toBe('2020-01-01T12:00:00.000Z');
    expect('finished_precision' in out).toBe(false);
  });

  it('gives a brand new finish day precision, since the clock knows the day', () => {
    const out = shelfWrite({ status: STATUS.finished }, null, NOW);
    expect(out).toEqual({ status: STATUS.finished, finished_at: NOW, finished_precision: 'day' });
  });

  it('keeps a rating when the status moves anywhere but back to the start', () => {
    for (const to of [STATUS.inProgress, STATUS.finished, STATUS.shelved, STATUS.gaveUp]) {
      expect('rating' in shelfWrite({ status: to }, null, NOW)).toBe(false);
    }
    expect(shelfWrite({ status: STATUS.notStarted }, null, NOW).rating).toBeNull();
  });

  it('carries the favourite through untouched alongside a status', () => {
    const out = shelfWrite({ status: STATUS.inProgress, favourited: true }, null, NOW);
    expect(out.favourited).toBe(true);
  });
});
