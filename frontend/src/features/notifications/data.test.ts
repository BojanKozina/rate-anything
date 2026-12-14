/**
 * The rules that turn rows into sentences. No network here: these are the parts
 * that decide what you are told, so they are worth pinning on their own.
 */
import { describe, expect, it } from 'vitest';
import { STATUS } from '@/features/library/shelf';
import type { LibraryItem } from '@/features/library/api';
import type { Logged } from '@/features/home/widgets/stats';
import { badgeCount, bucketOf, keyOf, requestMeta, stars, streakNotes, when, yourSide } from './data';
import type { Note } from './data';

const NOW = new Date('2026-12-12T20:00:00');

/** A day's logging, as the shelf records it. */
const logged = (iso: string): Logged =>
  ({ mediaId: 1, title: 'A', type: 'game', cover: null, status: STATUS.finished, rating: 0,
     addedAt: iso, ratedAt: null, finishedAt: null }) as unknown as Logged;

const days = (...offsets: number[]) =>
  offsets.map(back => {
    const d = new Date(NOW);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - back);
    return logged(d.toISOString());
  });

describe('the streak', () => {
  it('nudges in the evening when a run of three or more is still open', () => {
    const [note] = streakNotes(days(1, 2, 3), NOW);
    expect(note.kind).toBe('streak');
    expect(note.lead).toBe('3-day streak.');
    expect(note.key).toBe(keyOf.streak('2026-12-12'));
  });

  it('holds its tongue until the evening', () => {
    const morning = new Date('2026-12-12T09:00:00');
    expect(streakNotes(days(1, 2, 3), morning)).toEqual([]);
  });

  it('says nothing at all once today has been logged', () => {
    expect(streakNotes(days(0, 1, 2, 3), NOW)).toEqual([]);
  });

  it('will not nag about a run of two', () => {
    expect(streakNotes(days(1, 2), NOW)).toEqual([]);
  });

  it('reports a run that has already lapsed, and how long it was', () => {
    const [note] = streakNotes(days(2, 3, 4, 5), NOW);
    expect(note.kind).toBe('streakEnded');
    expect(note.lead).toBe('Your streak ended at 4 days.');
    // keyed by the last day logged, so it is told once and not once per visit
    expect(note.key).toBe(keyOf.streakEnded('2026-12-10'));
  });

  it('does not hold a funeral for a run of two', () => {
    expect(streakNotes(days(2, 3), NOW)).toEqual([]);
  });

  it('says nothing to someone with an empty shelf', () => {
    expect(streakNotes([], NOW)).toEqual([]);
  });
});

describe('what your own shelf adds', () => {
  const item = (over: Partial<LibraryItem>) => ({ status: STATUS.finished, rating: 0, ...over }) as LibraryItem;

  it('leads with your rating when you have one', () => {
    expect(yourSide(item({ rating: 5 }), 5)).toBe(' You gave it ★ 5 too.');
    // a different score is not agreement
    expect(yourSide(item({ rating: 1 }), 5)).toBe(' You gave it ★ 1.');
    expect(yourSide(item({ rating: 4 }))).toBe(' You gave it ★ 4.');
  });

  it('keeps a half star and drops a whole one', () => {
    expect(stars(4.5)).toBe('4.5');
    expect(stars(5)).toBe('5');
  });

  it('names the shelf when there is no rating', () => {
    expect(yourSide(item({ status: STATUS.notStarted }))).toBe(" It's on your backlog.");
    expect(yourSide(item({ status: STATUS.gaveUp }))).toBe(' You gave up on it.');
  });

  it('says nothing about a title you do not have', () => {
    expect(yourSide(undefined)).toBe('');
  });
});

describe('the request line', () => {
  it('drops whatever is unknown rather than printing a nought', () => {
    expect(requestMeta(0, null, NOW.toISOString(), NOW)).toBe('just now');
    expect(requestMeta(1, null, NOW.toISOString(), NOW)).toBe('1 mutual friend · just now');
    expect(requestMeta(3, 87, NOW.toISOString(), NOW)).toBe('3 mutual friends · 87% taste match · just now');
  });
});

describe('placing things in time', () => {
  const at = (back: number, hour = 12) => {
    const d = new Date(NOW);
    d.setHours(hour, 0, 0, 0);
    d.setDate(d.getDate() - back);
    return d.toISOString();
  };

  it('splits today, yesterday, the last week and the rest', () => {
    expect(bucketOf(at(0), NOW)).toBe('Today');
    expect(bucketOf(at(1), NOW)).toBe('Yesterday');
    expect(bucketOf(at(4), NOW)).toBe('This week');
    expect(bucketOf(at(30), NOW)).toBe('Earlier');
  });

  it('counts a long day in hours, not as yesterday', () => {
    expect(when(at(0, 2), NOW)).toBe('18 h ago');
  });
});

describe('the badge', () => {
  const note = (over: Partial<Note>) => ({ kind: 'rated', read: true, ...over }) as Note;

  it('counts unread notices and every request still waiting', () => {
    expect(
      badgeCount([
        note({ kind: 'request', read: true }), // answered or not, a request still counts
        note({ read: false }),
        note({ read: true })
      ])
    ).toBe(2);
  });
});
