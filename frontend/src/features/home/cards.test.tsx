// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

const setShelfState = vi.hoisted(() => vi.fn());
vi.mock('@/features/library/api', async orig => ({
  ...(await orig<typeof import('@/features/library/api')>()), setShelfState, libraryOwner: () => 'me'
}));
vi.mock('@/features/library/catalogSearch', async orig => ({
  ...(await orig<typeof import('@/features/library/catalogSearch')>()),
  searchCatalog: async () => ({ items: [{ id: 7, type: 'book', title: 'Dune', cover: null, releaseDate: '1965-08-01' }] })
}));

import { EmptyShelf } from './cards';

it('an empty shelf offers titles, puts one on the backlog, and says when that failed', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  await act(async () => createRoot(host).render(<MemoryRouter><EmptyShelf category="books" onAdd={() => {}} /></MemoryRouter>));
  expect(host.textContent).toContain('No books on your shelf yet');
  expect(host.textContent).toContain('A few to start your list');

  setShelfState.mockRejectedValueOnce(new Error('nope'));
  const add = host.querySelector<HTMLButtonElement>('[aria-label="Add Dune"]')!;
  await act(async () => add.click());
  expect(setShelfState).toHaveBeenCalledWith('me', 7, { status: 'not_started' });
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  expect(add.disabled).toBe(false);
});
