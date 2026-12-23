import { describe, expect, it } from 'vitest';
import { looseEnd, looseEnds } from './loose';
import type { Part, SeriesParts } from './loose';

/** d finished, q gave up, w want, . open, x not out */
const series = (marks: string, more: Partial<SeriesParts> = {}): SeriesParts => ({
  id: 1, type: 'book', name: 'S', ...more,
  parts: [...marks].map((m, i): Part => ({
    externalId: String(i + 1), title: `Part ${i + 1}`, cover: null, position: i + 1, mediaId: i + 1, releaseDate: null, out: m !== 'x',
    status: m === 'd' ? 'finished' : m === 'q' ? 'gave_up' : m === 'w' ? 'not_started' : null, rating: m === 'd' ? 4 : 0
  }))
});
const next = (marks: string) => looseEnd(series(marks))?.next.position ?? null;

describe('looseEnd', () => {
  it('picks the part after the last one finished, before any skipped one', () => {
    expect(next('d...')).toBe(2);
    expect(next('.d..')).toBe(3);
    expect(next('d.d.')).toBe(4);
  });
  it('goes back to a skipped part when nothing after it is open', () => {
    expect(next('.d')).toBe(1);
    expect(next('d.dx')).toBe(2);
  });
  it('passes over what was given up or is not out, and keeps what is on the list', () => {
    expect(next('dq.')).toBe(3);
    expect(next('dw.')).toBe(2);
    expect(next('dx')).toBeNull();
  });
  it('is no loose end when nothing is finished, or everything is', () => {
    expect(next('w..')).toBeNull();
    expect(next('dd')).toBeNull();
  });
  it('says how far you are', () => {
    const says = (m: string) => looseEnd(series(m))!.progress;
    expect(says('d.x')).toBe('1 of 2 read');
    expect(says('d.d')).toBe('You skipped number 2');
    expect(says('.d')).toBe('You skipped the first one');
    expect(says('....d')).toBe('You started at number 5');
  });
});

it('puts the series you rated highest first', () => {
  const low = series('d.', { name: 'Low' });
  const high = series('d.', { name: 'High' });
  high.parts[0].rating = 5;
  expect(looseEnds([low, high]).map(s => s.name)).toEqual(['High', 'Low']);
});
