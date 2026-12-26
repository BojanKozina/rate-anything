import { expect, it } from 'vitest';
import type { News } from '@/features/addons/share';
import type { LibraryItem } from '@/features/library/api';
import { addonNotes, keyOf, names, outNotes } from './data';

it('names two people and counts the rest', () => {
  expect([['a'], ['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd']].map(names)).toEqual(['a', 'a and b', 'a, b and 1 other', 'a, b and 2 others']);
});

it('tells only what a friend loved, and only when you have it too', () => {
  const news = (item: string, rating: number) => ({ who: { id: 'f', username: 'zoka', photo: null, colour: null }, addon: 'cars', addonName: 'Cars', item, title: item, picture: null, rating, at: '' }) as unknown as News;
  const notes = addonNotes([news('golf', 5), news('polo', 4), news('f40', 5), news('own:1', 5)], (_, i) => i !== 'f40');
  expect(notes.map(n => n.lead + n.rest)).toEqual(['zoka rated golf ★ 5 in Cars.']);
  expect(keyOf.addon('x'.repeat(36), 'a'.repeat(70), 'b'.repeat(100)).length).toBeLessThanOrEqual(120);
});

it('says a title is out for a week, if it was on the shelf before', () => {
  const now = new Date(2027, 0, 20, 12);
  const item = (title: string, releaseDate: string, addedAt = '2026-12-01T12:00:00Z', status = 'not_started') => ({ mediaId: 1, title, releaseDate, addedAt, status, type: 'game', cover: null }) as LibraryItem;
  const notes = outNotes([
    item('Today', '2027-01-20'), item('Lately', '2027-01-15'), item('Long ago', '2027-01-10'), item('Tomorrow', '2027-01-21'),
    item('Added after', '2027-01-18', '2027-01-19T12:00:00Z'), item('Done', '2027-01-20', undefined, 'finished')
  ], now);
  expect(notes.map(n => n.lead + n.rest)).toEqual(['Today is out today.', 'Lately is out now.']);
  // late in the evening its midnight is nearly a day ago, which would read as yesterday
  expect(notes[0].meta).toBe('today');
});
