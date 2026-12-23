import type { MediaType } from '@/features/library/api';

export type CategoryKey = 'games' | 'movies' | 'books';
export const CATS: CategoryKey[] = ['games', 'movies', 'books'];
export const typeOf = (c: CategoryKey) => c.slice(0, -1) as MediaType;

export const CATEGORIES: Record<
  CategoryKey,
  {
    name: string;
    singular: string;
    accent: string;
    text: string;
    tagline: string;
    /** The medium's verb, as the empty shelf uses it: doing, to do, done. */
    verb: [string, string, string];
  }
> = {
  games: {
    name: 'Games', singular: 'game', accent: 'var(--color-games)', text: 'var(--color-games-tint)',
    tagline: 'Your library, from wanted to finished.',
    verb: ['playing', 'play', 'Played']
  },
  movies: {
    name: 'Movies', singular: 'movie', accent: 'var(--color-movies)', text: 'var(--color-movies-tint)',
    tagline: 'Every film and show you have sat through.',
    verb: ['watching', 'watch', 'Seen']
  },
  books: {
    name: 'Books', singular: 'book', accent: 'var(--color-books)', text: 'var(--color-books-tint)',
    tagline: 'Everything you have read, rated and shelved.',
    verb: ['reading', 'read', 'Read']
  }
};

/** Discover opens once this many titles are rated 4 or more. */
export const DISCOVER_AT = 3;

export const greeting = (d = new Date()) => {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
