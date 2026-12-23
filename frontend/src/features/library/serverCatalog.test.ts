import { describe, expect, it } from 'vitest';
import { catalogItem, pickBook } from '../../../../supabase/functions/_shared/catalog';
import type { Hit } from '../../../../supabase/functions/_shared/catalog';

const book = (id: string, title: string, year: string | null, ...developers: string[]) => ({ id, title, year, developers });

describe('pickBook', () => {
  const dune = { name: 'Dune (Dune Chronicles, #1)', year: 1990, authors: ['Frank Herbert'] };

  it('picks by author, not the first book with the same title', () => {
    expect(pickBook(dune, [book('x', 'Dune', '1965', 'Someone Else'), book('y', 'Dune', '1965', 'Frank Herbert')])?.id).toBe('y');
  });
  it('takes no book over a stranger with the same title', () => {
    expect(pickBook(dune, [book('x', 'Dune', '1965', 'Someone Else')])).toBeNull();
  });
  it('skips a newer book, and a coin toss when we know no author', () => {
    expect(pickBook(dune, [book('x', 'Dune', '2015', 'Frank Herbert')])).toBeNull();
    expect(pickBook({ ...dune, authors: [] }, [book('x', 'Dune', '1965', 'A'), book('y', 'Dune', '1965', 'B')])).toBeNull();
  });
});

describe('catalogItem', () => {
  it('names the makers by medium and keeps one row for an actor with two parts', () => {
    const item = catalogItem('movie', {
      externalId: '1', title: 'T', covers: ['a', 'b'], screenshots: [], videos: [{ url: 'v', name: 'Trailer' }], genres: [],
      developers: ['D'], publishers: ['S'],
      cast: [{ name: 'A', character: 'x', photo: null }, { name: 'A', character: 'y', photo: '/f' }]
    } as unknown as Hit);
    expect(item.external_source).toBe('tmdb');
    expect(item.assets.map(a => [a.kind, a.position])).toEqual([['cover', 0], ['cover', 1], ['trailer', 0]]);
    expect(item.credits).toEqual([
      { name: 'D', role: 'director', character_name: null, photo: null, position: 0 },
      { name: 'S', role: 'studio', character_name: null, photo: null, position: 1 },
      { name: 'A', role: 'cast', character_name: 'x / y', photo: '/f', position: 0 }
    ]);
  });
});
