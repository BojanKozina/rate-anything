import { describe, expect, it } from 'vitest';
import { STATUS, shelfWrite } from './shelf';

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
      finished_at: null
    });
  });

  it('stamps the finish date on the way into finished', () => {
    expect(shelfWrite({ status: STATUS.finished }, { status: STATUS.inProgress, finishedAt: null }, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW
    });
  });

  it('keeps the original date when finished is re-picked', () => {
    expect(
      shelfWrite({ status: STATUS.finished }, { status: STATUS.finished, finishedAt: LAST_YEAR }, NOW)
    ).toEqual({ status: STATUS.finished, finished_at: LAST_YEAR });
  });

  it('stamps a finished row that never had a date', () => {
    expect(shelfWrite({ status: STATUS.finished }, { status: STATUS.finished, finishedAt: null }, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW
    });
  });

  it('clears the date on the way out of finished', () => {
    expect(
      shelfWrite({ status: STATUS.inProgress }, { status: STATUS.finished, finishedAt: LAST_YEAR }, NOW)
    ).toEqual({ status: STATUS.inProgress, finished_at: null });
  });

  it('drops the rating when the game goes back to not started', () => {
    expect(
      shelfWrite({ status: STATUS.notStarted }, { status: STATUS.finished, finishedAt: LAST_YEAR }, NOW)
    ).toEqual({ status: STATUS.notStarted, finished_at: null, rating: null, rated_at: null });
  });

  it('ignores a stale date on a row that is not finished', () => {
    // un-finishing clears the date, so this should not happen — but if a row ever
    // carries one, finishing again must not resurrect it as the new finish date
    expect(shelfWrite({ status: STATUS.finished }, { status: STATUS.shelved, finishedAt: LAST_YEAR }, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW
    });
  });

  it('works with no shelf row at all', () => {
    expect(shelfWrite({ status: STATUS.finished }, null, NOW)).toEqual({
      status: STATUS.finished,
      finished_at: NOW
    });
  });
});
