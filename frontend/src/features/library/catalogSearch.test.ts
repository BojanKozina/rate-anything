// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('@/lib/supabaseClient', () => ({ supabase: {} }));
import { keepRecent, narrow, readRecent, statusCount, yearKey } from './catalogSearch';
import type { SearchHit } from './api';

beforeEach(() => localStorage.clear());

test('recent keeps five, newest first, without repeats or pasted paragraphs', () => {
  for (const q of ['one', 'two', 'three', 'four', 'five', 'six', 'THREE']) keepRecent('u', q);
  expect(readRecent('u')).toEqual(['THREE', 'six', 'five', 'four', 'two']);
  keepRecent('u', 'x'.repeat(61));
  keepRecent('u', ' a ');
  expect(readRecent('u')).toHaveLength(5);
  expect(readRecent('someone else')).toEqual([]);
});

test('years fall in the same groups the database uses', () => {
  expect(['2024', '2019', '2000', '1999', '1899', null].map(yearKey)).toEqual(['2020', '2010', '2000', '1900', 'old', 'none']);
});

test('sorting puts titles without a year last both ways', () => {
  const hits = [{ title: 'b', year: null }, { title: 'a', year: '1990' }, { title: 'c', year: '2020' }] as SearchHit[];
  expect(narrow(hits, '', 'new').map(h => h.title)).toEqual(['c', 'a', 'b']);
  expect(narrow(hits, '', 'old').map(h => h.title)).toEqual(['a', 'c', 'b']);
  expect(narrow(hits, '1900', 'best').map(h => h.title)).toEqual(['a']);
});

test('"in your library" counts every status except not added', () => {
  const s = { none: 10, finished: 2, shelved: 1 };
  expect([statusCount(s, ''), statusCount(s, 'any'), statusCount(s, 'none'), statusCount(s, 'gave_up')]).toEqual([13, 3, 10, 0]);
});
