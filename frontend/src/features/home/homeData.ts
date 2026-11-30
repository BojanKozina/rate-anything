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
    resume: string;
    continueLabel: string;
    shelves: [string, string];
    emptyTitle: string;
    emptyBody: string;
  }
> = {
  games: {
    name: 'Games', singular: 'game', accent: '#5B9BFF', text: '#9CC3FF',
    tagline: 'Your library, from backlog to finished.',
    resume: 'Resume', continueLabel: 'Continue playing',
    shelves: ['Recently rated', 'Backlog'],
    emptyTitle: 'No games yet',
    emptyBody: 'Add the games you’ve finished, the ones you’re playing, and the backlog you swear you’ll get to.'
  },
  movies: {
    name: 'Movies', singular: 'movie', accent: '#FF8A3D', text: '#FFB27A',
    tagline: 'Every film and show you have sat through.',
    resume: 'Keep watching', continueLabel: 'Keep watching',
    shelves: ['Recently rated', 'Watchlist'],
    emptyTitle: 'No movies yet',
    emptyBody: 'Add films and shows you’ve watched, and the ones on your list.'
  },
  books: {
    name: 'Books', singular: 'book', accent: '#B57BFF', text: '#D2AEFF',
    tagline: 'Everything you have read, rated and shelved.',
    resume: 'Keep reading', continueLabel: 'Currently reading',
    shelves: ['Recently rated', 'Up next'],
    emptyTitle: 'No books yet',
    emptyBody: 'Add the books you’ve read, the one on your nightstand, and the pile next to it.'
  }
};

/** Discover unlocks once the shelves have this many items. */
export const DISCOVER_AT = 3;

export const greeting = (d = new Date()) => {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
