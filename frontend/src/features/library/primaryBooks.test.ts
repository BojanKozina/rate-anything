import { describe, expect, it } from 'vitest';
import { needsStrip, primaryBooks } from '../../../../supabase/functions/_shared/catalog';
import type { SeriesRow } from '../../../../supabase/functions/_shared/catalog';
import { isPrimary } from './series';

/**
 * Red Rising Saga asked Hardcover for its books and got thirty-seven rows back, seven
 * of them numbered #1: the Hungarian, Hebrew, Polish, Greek and Latvian editions each
 * have their own book record under the same position. The strip drew all of them.
 * Nothing in the page says which row is a translation, so the rule is tested here.
 */
const book = (position: number | null, externalId: string, users = 0, title = externalId): SeriesRow => ({
  externalId,
  title,
  cover: null,
  position,
  users
});

describe('primaryBooks', () => {
  it('keeps one book per position, the one most people have', () => {
    const picked = primaryBooks([
      book(1, 'hu', 12, 'Vörös Lázadás'),
      book(1, 'en', 90_000, 'Red Rising'),
      book(1, 'el', 3, 'Κόκκινη ανατολή'),
      book(2, 'gs', 70_000, 'Golden Son')
    ]);
    expect(picked.map(b => b.externalId)).toEqual(['en', 'gs']);
  });

  it('puts the series back in reading order', () => {
    // the query asks for position order, but the pick runs through a map and a series
    // read back out of order is worse than no strip at all
    const picked = primaryBooks([book(3, 'c'), book(1, 'a'), book(2, 'b')]);
    expect(picked.map(b => b.externalId)).toEqual(['a', 'b', 'c']);
  });

  it('drops the fractional positions, which are split editions and novellas', () => {
    // Red Rising Saga drew ten covers for six books: Iron Gold at 4 and 4.1, Dark Age
    // at 5, 5.1 and 5.2 — the French editions, split across volumes
    const picked = primaryBooks([
      book(4, 'iron-gold-en', 50_000),
      book(4.1, 'iron-gold-fr', 400),
      book(5, 'dark-age-en', 40_000),
      book(5.1, 'dark-age-fr-1', 300),
      book(5.2, 'dark-age-fr-2', 250)
    ]);
    expect(picked.map(b => b.externalId)).toEqual(['iron-gold-en', 'dark-age-en']);
  });

  it('drops a novella at 1.5 too, because nothing tells it from a split edition', () => {
    expect(primaryBooks([book(1, 'a'), book(1.5, 'novella'), book(2, 'b')]).map(b => b.position)).toEqual([1, 2]);
  });

  it('drops companion works, which have no position', () => {
    expect(primaryBooks([book(null, 'artbook'), book(1, 'a')]).map(b => b.externalId)).toEqual(['a']);
  });

  it('keeps a book nobody has rather than dropping the position', () => {
    // a count of zero is still the only edition at that number
    expect(primaryBooks([book(1, 'only', 0)]).map(b => b.externalId)).toEqual(['only']);
  });

  it('survives a reply with no usable rows', () => {
    expect(primaryBooks([])).toEqual([]);
    expect(primaryBooks([book(null, 'x')])).toEqual([]);
  });
});

describe('needsStrip', () => {
  it('fetches when there is nothing stored', () => {
    expect(needsStrip(0, 9)).toBe(true);
    expect(needsStrip(0, null)).toBe(true);
  });

  it('leaves a complete strip alone', () => {
    expect(needsStrip(9, 9)).toBe(false);
  });

  it('refetches a series that has gained a book', () => {
    // the only path by which a new release ever reaches a stored strip
    expect(needsStrip(9, 10)).toBe(true);
  });

  it('does not refetch forever when the count outruns the rows', () => {
    // primaryBooks drops translations that primary_books_count still counts, so more
    // stored than claimed is the normal resting state, not a reason to ask again
    expect(needsStrip(9, 7)).toBe(false);
  });

  it('trusts what is stored when the catalog never said how long the series is', () => {
    expect(needsStrip(4, null)).toBe(false);
  });
});

describe('isPrimary', () => {
  it('accepts whole numbers, including the zeroth prequel', () => {
    // Hardcover numbers a prequel 0 often enough that treating 0 as "no position"
    // would drop it from the strip
    expect(isPrimary(0)).toBe(true);
    expect(isPrimary(1)).toBe(true);
    expect(isPrimary(37)).toBe(true);
  });

  it('rejects fractions, which are split editions and novellas', () => {
    expect(isPrimary(1.5)).toBe(false);
    expect(isPrimary(4.1)).toBe(false);
    expect(isPrimary(5.2)).toBe(false);
  });

  it('rejects a missing position, which is how a companion work arrives', () => {
    expect(isPrimary(null)).toBe(false);
  });

  it('rejects the values a numeric column can still hand back', () => {
    // position is `numeric`, and Number() on a malformed value gives NaN rather
    // than throwing — NaN is not an integer, so it falls out here
    expect(isPrimary(NaN)).toBe(false);
    expect(isPrimary(Infinity)).toBe(false);
  });
});
