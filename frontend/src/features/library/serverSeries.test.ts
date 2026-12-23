import { describe, expect, it } from 'vitest';
import { gameSeries, movieSeries } from '../../../../supabase/functions/_shared/series';
import type { SeriesGame } from '../../../../supabase/functions/_shared/series';

const NOW = Date.parse('2026-12-23');
const at = (d: string) => Date.parse(d) / 1000;
const game = (id: number, name: string, date: string | null, votes: number, more: Partial<SeriesGame> = {}): SeriesGame => ({
  id, name, first_release_date: date ? at(date) : undefined, total_rating_count: votes, collections: [1], ...more
});
const list = [{ id: 1, name: 'Dishonored' }];
const games = [
  game(3, 'Death of the Outsider', '2017-09-15', 237, { game_type: 4, parent_game: 2 }),
  game(1, 'Dishonored', '2012-10-09', 1948),
  game(5, 'Dishonored: Definitive Edition', '2015-08-25', 126, { game_type: 9, parent_game: 1 }),
  game(2, 'Dishonored 2', '2016-11-11', 829),
  game(6, 'Dishonored Mobile', '2014-01-01', 30),
  game(7, 'Dishonored 3', null, 0, { hypes: 2 })
];

describe('gameSeries', () => {
  it('lists the main games by date, without spin-offs nobody rated or rumours', () => {
    const s = gameSeries(2, list, games, NOW)!;
    expect(s.parts.map(p => p.externalId)).toEqual(['1', '2', '3']);
    expect(s.position).toBe(2);
    expect(s.id).toBeGreaterThan(1_000_000_000);
  });
  it('counts a remaster as the game it remasters', () => {
    expect(gameSeries(5, list, games, NOW)!.position).toBe(1);
  });
  it('folds a remaster whose parent is missing into the game of the same name, never two main games', () => {
    const war = [
      game(1, 'God of War', '2005-03-22', 900), game(2, 'God of War', '2018-04-20', 2000),
      game(3, 'God of War II', '2007-03-13', 800), game(4, 'God of War II', '2009-11-17', 300, { game_type: 9, parent_game: 99 })
    ];
    expect(gameSeries(1, list, war, NOW)!.parts.map(p => p.externalId)).toEqual(['1', '3', '2']);
  });
  it('keeps an announced part people wait for, last and without a date', () => {
    const s = gameSeries(1, list, [...games, game(8, 'Dishonored 4', null, 0, { hypes: 90 })], NOW)!;
    expect(s.parts.at(-1)).toMatchObject({ externalId: '8', releaseDate: null, position: 4 });
  });
  it('is no series with one part', () => {
    expect(gameSeries(1, list, [games[1]], NOW)).toBeNull();
  });
});

describe('movieSeries', () => {
  it('orders a TMDB collection by release and drops the word Collection', () => {
    const s = movieSeries(20, {
      id: 7, name: 'Dune Collection',
      parts: [{ id: 30, title: 'Three', release_date: '' }, { id: 20, title: 'Two', release_date: '2024-02-27' }, { id: 10, title: 'One', release_date: '2021-09-15' }]
    })!;
    expect([s.name, s.position, s.parts.map(p => p.title)]).toEqual(['Dune', 2, ['One', 'Two', 'Three']]);
  });
});
