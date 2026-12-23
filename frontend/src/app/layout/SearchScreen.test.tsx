// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const { rpc, invoke, shelf, remove } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), shelf: vi.fn(), remove: vi.fn() }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: { rpc, functions: { invoke }, auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }) } }
}));
vi.mock('@/features/library/api', async original => ({
  ...(await original<typeof import('@/features/library/api')>()),
  fetchLibrary: async () => [], setShelfState: shelf, removeFromLibrary: remove
}));
import SearchScreen from './SearchScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const item = { id: 7, type: 'movie', title: 'Dune', externalId: '1', releaseDate: '2021-10-22', status: null, cover: null, by: null };
const page = (items: object[]) => ({ data: { items, total: items.length, types: { movie: items.length }, statuses: {}, years: {}, themes: null }, error: null });
let root: Root;
let box: HTMLElement;
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const button = (name: string) => [...box.querySelectorAll('button')].find(b => b.textContent?.trim() === name);
const show = async (query: string, onClose = () => {}) => {
  await act(async () => root.render(<MemoryRouter><SearchScreen start={{ type: null, query }} onClose={onClose} /></MemoryRouter>));
  await wait(250);
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  [rpc, invoke, shelf, remove].forEach(f => f.mockReset());
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
});

test('Want saves at once and Undo takes it back', async () => {
  rpc.mockResolvedValue(page([item]));
  await show('dune');
  await act(async () => button('Want')!.click());
  expect(shelf).toHaveBeenCalledWith('u', 7, { status: 'not_started' });
  expect(box.textContent).toContain('Saved');
  await act(async () => button('Undo')!.click());
  expect(remove).toHaveBeenCalledWith('u', 7);
  expect(button('Want')).toBeTruthy();
});

test('a failed save says so and can be tried again', async () => {
  rpc.mockResolvedValue(page([item]));
  shelf.mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await show('dune');
  await act(async () => button('Want')!.click());
  expect(box.textContent).toContain('Didn’t save');
  await act(async () => button('Try again')!.click());
  expect(box.textContent).toContain('Saved');
});

test('deeper: one service failing or full leaves the others alone, and a full one asks again by itself', async () => {
  rpc.mockResolvedValue(page([]));
  const hit = { externalId: '9', title: 'Rare Game', year: '1999', cover: null, developers: [], releaseDate: null };
  invoke.mockImplementation(async (fn: string) =>
    fn === 'igdb-search' ? { data: { results: [hit] }, error: null }
      : fn === 'tmdb-search' ? { data: null, error: new Error('down') }
        : { data: null, error: Object.assign(new Error('full'), { context: new Response('', { status: 429, headers: { 'Retry-After': '3' } }) }) });
  await show('rare');
  await act(async () => button('Not here? Search deeper')!.click());
  await wait(600);
  expect(box.textContent).toContain('Rare Game');
  expect(box.textContent).toContain('Movie search isn’t answering');
  expect(box.textContent).toContain('Too many searches at once');
  const books = () => invoke.mock.calls.filter(c => c[0] === 'hardcover-search').length;
  const before = books();
  await wait(3100); // the countdown
  await wait(600); // then the usual pause before asking
  expect(books()).toBe(before + 1);
});

test('Esc closes the open filter first, then the search', async () => {
  rpc.mockResolvedValue(page([item]));
  const onClose = vi.fn();
  await show('dune', onClose);
  await act(async () => button('Sort')!.click());
  expect(box.querySelector('[role=menu]')).toBeTruthy();
  const esc = () => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await esc();
  expect(box.querySelector('[role=menu]')).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  await esc();
  expect(onClose).toHaveBeenCalled();
});

test('"Three things you love" saves five stars without a date, and takes it back', async () => {
  rpc.mockResolvedValue(page([item]));
  await act(async () => root.render(<MemoryRouter><SearchScreen start={{ type: null, query: 'dune', love: true }} onClose={() => {}} /></MemoryRouter>));
  await wait(250);
  expect(box.textContent).toContain('Three things you love');
  expect(button('Pick three')!.disabled).toBe(true);
  expect(button('Want')).toBeUndefined();
  await act(async () => button('I love it')!.click());
  expect(shelf).toHaveBeenCalledWith('', 7, { status: 'finished', finished: { at: null, precision: null }, rating: 5 });
});
