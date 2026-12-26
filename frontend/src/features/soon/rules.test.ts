import { expect, it } from 'vitest';
import type { LibraryItem } from '@/features/library/api';
import type { Part, SeriesParts } from '@/features/library/loose';
import { bestKnown, countdown, groupsOf, knownOf, lineOf, yoursOf } from './rules';
import type { Known } from './rules';

const TODAY = '2026-12-25';
const item = (title: string, releaseDate: string | null, more: Partial<LibraryItem> = {}) =>
  ({ mediaId: title.length, externalId: title, title, type: 'game', cover: null, status: 'not_started', releaseDate, ...more }) as LibraryItem;
const known = (externalId: string, date: string, precision: Known['precision'] = 'day', rank = 1): Known =>
  ({ externalId, date, precision, rank, type: 'game', title: externalId, cover: null });
/** d finished, . open, x not out */
const series = (marks: string, date: string | null = null): SeriesParts => ({
  id: 1, type: 'game', name: 'Metro',
  parts: [...marks].map((m, i): Part => ({
    externalId: `p${i + 1}`, title: `Part ${i + 1}`, cover: null, position: i + 1, mediaId: null, out: m !== 'x',
    releaseDate: m === 'x' ? date : '2010-01-01', status: m === 'd' ? 'finished' : null, rating: 0
  }))
});

it('takes what is on the shelf and still to come, and nothing that is out, done or never dated', () => {
  const mine = yoursOf([
    item('later', '2027-03-01'), item('sooner', '2027-01-15'), item('today', TODAY), item('old', '2020-01-01'),
    item('undated', null), item('early', '2027-02-01', { status: 'finished' })
  ], [], [], TODAY);
  expect(mine.map(s => s.title)).toEqual(['today', 'sooner', 'later']);
});

it('offers the next part only when everything before it is played', () => {
  expect(yoursOf([], [series('ddx', '2027-02-04')], [], TODAY)[0]).toMatchObject({ title: 'Part 3', why: 'Next in Metro', date: '2027-02-04' });
  expect(yoursOf([], [series('d.x', '2027-02-04')], [], TODAY)).toEqual([]);
  expect(yoursOf([], [series('..x', '2027-02-04')], [], TODAY)).toEqual([]);
  expect(yoursOf([], [series('dx')], [], TODAY)[0].date).toBeNull();
});

it('trusts the list about how much of a date is known, and guesses a year from its edge', () => {
  const [a, b] = yoursOf([item('a', '2027-06-30'), item('b', '2027-12-31')], [], [known('a', '2027-06-30', 'quarter')], TODAY);
  expect([a.precision, b.precision]).toEqual(['quarter', 'year']);
});

it('groups by month, then the rest of a year, then no date', () => {
  const list = knownOf([
    known('year', '2027-12-31', 'year'), known('q', '2027-03-31', 'quarter'), known('month', '2027-01-31', 'month'),
    known('day', '2027-01-15'), known('now', TODAY), known('gone', '2026-12-01'), known('mine', '2027-01-02')
  ], new Set(['game:mine']), TODAY);
  expect(groupsOf([...list, ...yoursOf([], [series('dx')], [], TODAY)], TODAY).map(g => [g.name, g.year, g.items.map(i => i.title)])).toEqual([
    ['Today', '', ['now']], ['January', '2027', ['day', 'month']], ['Later in 2027', '', ['q', 'year']], ['No date yet', '', ['Part 2']]
  ]);
  const says = (name: string) => countdown(list.find(s => s.title === name)!, TODAY);
  expect(says('now')).toEqual({ big: 'Out', small: 'today', now: true });
  expect(says('day')).toEqual({ big: '21', small: 'days' });
  expect(says('q').small).toBe('January to March');
  expect(says('month').small).toBe('Day not set');
  expect(lineOf(list.find(s => s.title === 'day')!)).toBe('Game, 15 January');
});

it('keeps the order of dates when it shows only the best known', () => {
  const list = knownOf([known('a', '2027-01-01', 'day', 3), known('b', '2027-01-02', 'day', 1), known('c', '2027-01-03', 'day', 2)], new Set(), TODAY);
  expect(bestKnown(list, 2).map(s => s.title)).toEqual(['b', 'c']);
});
