import { describe, expect, it } from 'vitest';
import { starFill } from './stars';

const row = (n: number) => [1, 2, 3, 4, 5].map(i => starFill(n, i));

describe('starFill', () => {
  it('fills whole stars up to the rating', () => {
    expect(row(3)).toEqual([1, 1, 1, 0, 0]);
  });

  it('leaves a half star half filled', () => {
    expect(row(3.5)).toEqual([1, 1, 1, 0.5, 0]);
  });

  it('handles both ends', () => {
    expect(row(0)).toEqual([0, 0, 0, 0, 0]);
    expect(row(0.5)).toEqual([0.5, 0, 0, 0, 0]);
    expect(row(5)).toEqual([1, 1, 1, 1, 1]);
  });

  it('never spills past a star in either direction', () => {
    expect(row(7)).toEqual([1, 1, 1, 1, 1]);
    expect(row(-2)).toEqual([0, 0, 0, 0, 0]);
  });
});
