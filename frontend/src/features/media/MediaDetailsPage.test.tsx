// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const { detail, shelf } = vi.hoisted(() => ({ detail: vi.fn(), shelf: vi.fn() }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) } }
}));
vi.mock('@/features/profile/safety', async original => ({
  ...(await original<typeof import('@/features/profile/safety')>()),
  mutedIds: async () => new Set()
}));
vi.mock('@/features/library/api', async original => ({
  ...(await original<typeof import('@/features/library/api')>()),
  fetchGameDetail: detail, setShelfState: shelf, enrichThinCatalogDetail: async () => false
}));
import MediaDetailsPage from './MediaDetailsPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));

const review = (id: number, rating: number, spoiler = false) => ({
  id, user_id: `u${id}`, username: `user${id}`, avatar: null, rating, title: null, body: `Words ${id}`,
  created_at: `2026-01-0${id}T12:00:00Z`, spoiler, edited: false, progress: 'finished'
});
const game = (over: object = {}) => ({
  id: 7, name: 'Portal 2', description: null, summary: 'A test. Then cake.', releaseDate: '2011-04-18',
  externalRating: null, externalRatingCount: null, externalSource: 'igdb', externalId: '1', series: [],
  seriesName: null, seriesPosition: null, seriesCount: null, categories: [], themes: [], credits: [], cast: [],
  covers: [], screenshots: [], trailers: [], moreReviews: false, reviews: [], mine: null, ...over
});
let root: Root;
let box: HTMLElement;
const button = (name: string) =>
  [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name)!;
const click = (name: string) => act(async () => button(name).click());
const show = async (over?: object) => {
  detail.mockResolvedValue(game(over));
  await act(async () => root.render(
    <MemoryRouter initialEntries={['/games/7']}>
      <Routes><Route path="/games/:id" element={<MediaDetailsPage type="game" />} /></Routes>
    </MemoryRouter>
  ));
  await vi.waitFor(() => act(async () => { if (!box.querySelector('h1')) throw new Error('loading'); }));
};

beforeEach(() => {
  shelf.mockReset().mockResolvedValue(undefined);
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

test('rating something not started asks when it was finished and saves both together', async () => {
  await show();
  await click('Rate 4 of 5');
  expect(shelf).not.toHaveBeenCalled();
  await act(async () => [...document.querySelectorAll<HTMLElement>('[role=tab]')][2].click());
  await click('Mark finished');
  expect(shelf).toHaveBeenCalledTimes(1);
  expect(shelf.mock.calls[0][2]).toMatchObject({ status: 'finished', rating: 4, finished: { at: null, precision: null } });
  expect(document.querySelector('[role=dialog]')).toBeNull();
});

test('rating something you are playing saves straight away', async () => {
  await show({ mine: { status: 'in_progress', rating: null, favourited: false, coverAssetId: null, finishedAt: null, finishedPrecision: null } });
  await click('Rate 4 of 5');
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(shelf.mock.calls[0][2]).toMatchObject({ rating: 4 });
});

test('the rating bars filter the reviews and spoilers can be hidden', async () => {
  await show({ reviews: [review(1, 5, true), review(2, 3), review(3, 3)] });
  expect(box.querySelectorAll('article')).toHaveLength(3);
  expect(box.textContent).not.toContain('Words 1');
  await click('2 rated 3. Show them');
  expect(box.querySelectorAll('article')).toHaveLength(2);
  await click('2 rated 3. Show them');
  await act(async () => box.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
  expect(box.querySelectorAll('article')).toHaveLength(2);
});
