import { expect, it } from 'vitest';
import { scoreMediaML } from '../../../../supabase/functions/_shared/ml';

const themes = (summary: string, genre: string) => scoreMediaML({ title: 'T', summary, genres: [genre] }).themes;

it('only calls something an adventure when its words do', () => {
  expect(themes('A visionary new master class in cooking that distills decades of professional experience into just four simple elements.', 'Cooking')).not.toContain('Action & Adventure');
  expect(themes('Young Jim Hawkins sails with pirates on a dangerous adventure to find buried treasure, battling mutiny on the high seas.', 'Classics')).toContain('Action & Adventure');
});
