import { expect, it, vi } from 'vitest';

vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
import type { ConstellationPick } from './api';
import { replaceInRing, ring } from './hub';

const pick = (pickId: number, pickType: string, match: number) => ({ pickId, pickType, match }) as ConstellationPick;
// 12 games closer than every movie and book
const pool = [
  ...Array.from({ length: 12 }, (_, i) => pick(i + 1, 'game', 99 - i)),
  ...Array.from({ length: 4 }, (_, i) => pick(i + 21, 'movie', 80 - i)),
  ...Array.from({ length: 4 }, (_, i) => pick(i + 31, 'book', 70 - i))
];
const ids = (l: ConstellationPick[]) => l.map(p => p.pickId);

it('fills All with what it had, two of each type, then the closest, best first', () => {
  expect(ids(ring(pool, 'all', [24]))).toEqual([1, 2, 3, 4, 21, 22, 24, 31, 32]);
});

it('fills one type with the closest nine of it, or as many as there are', () => {
  expect(ids(ring(pool, 'game', [24]))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(ids(ring(pool, 'book', []))).toEqual([31, 32, 33, 34]);
});

it('puts the next closest in the empty place without moving the rest', () => {
  const list = ring(pool, 'all', []);
  expect(ids(list)).toEqual([1, 2, 3, 4, 5, 21, 22, 31, 32]);
  expect(ids(replaceInRing(list, pool, 'all', 2))).toEqual([1, 6, 3, 4, 5, 21, 22, 31, 32]);
  expect(ids(replaceInRing(ring(pool, 'book', []), pool, 'book', 33))).toEqual([31, 32, 34]);
});
