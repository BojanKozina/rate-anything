import { expect, it } from 'vitest';
import { KEEP, precisionOf, upcomingBooks, upcomingGames, upcomingMovies } from '../../../../supabase/functions/_shared/upcoming';

const TODAY = '2026-12-25';
const at = (d: string) => Date.parse(d) / 1000;

it('says how much of a date is known', () => {
  expect(['Mar 26, 2027', 'Mar 2027', 'Q1 2027', '2027', 'TBD', undefined].map(precisionOf)).toEqual(['day', 'month', 'quarter', 'year', 'year', 'day']);
});

it('takes the words of the date it shows, not of another platform', () => {
  const [g] = upcomingGames([{
    id: 7, name: 'A Game', first_release_date: at('2027-03-31'), cover: { image_id: 'co1' },
    release_dates: [{ date: at('2027-12-31'), human: '2027' }, { date: at('2027-03-31'), human: 'Q1 2027' }]
  }], TODAY);
  expect(g).toEqual({ external_id: '7', title: 'A Game', cover: 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.webp', release_date: '2027-03-31', precision: 'quarter', rank: 1 });
});

it('leaves out what is out, undated or a second edition, and numbers the rest in order', () => {
  const list = upcomingBooks([
    { id: 1, title: 'Out', release_date: '2026-12-25' }, { id: 2, title: 'Undated', release_date: null }, { id: 6, title: 'Untitled', release_date: '2027-05-01' },
    { id: 3, title: 'First', release_date: '2027-05-04' }, { id: 4, title: 'FIRST', release_date: '2027-06-01' },
    { id: 5, title: 'Only a year', release_date: '2028-01-01' }
  ], TODAY);
  expect(list.map(b => [b.external_id, b.precision, b.rank])).toEqual([['3', 'day', 1], ['5', 'year', 2]]);
});

it('keeps the best known ones', () => {
  const many = Array.from({ length: KEEP + 20 }, (_, i) => ({ id: i, title: `Film ${i}`, release_date: '2027-02-02', poster_path: '/a.jpg' }));
  expect(upcomingMovies(many, TODAY)).toHaveLength(KEEP);
});
