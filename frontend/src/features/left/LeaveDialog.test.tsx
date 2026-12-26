// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { leaveTitle, shelf } = vi.hoisted(() => ({
  leaveTitle: vi.fn(async () => 1),
  shelf: ['Hades', 'Arrival'].map((title, i) => ({ mediaId: i + 1, title, search: title.toLowerCase(), type: 'game', cover: null, rating: 5, addedAt: '2026-01-01' }))
}));
vi.mock('@/lib/supabaseClient', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) } } }));
vi.mock('@/features/library/api', async real => ({ ...(await real<object>()), fetchLibrary: async () => shelf, cachedLibrary: () => shelf, libraryOwner: () => 'me' }));
vi.mock('./data', async real => ({
  ...(await real<object>()),
  leaveIdeas: async () => ({ seen: true, skip: [], likes: [], ideas: [1, 2] }),
  leaveFriends: async () => ['ash', 'jun'].map(n => ({ id: n, username: n, photo: null, colour: null, logged: true, why: null })),
  leaveTitle
}));
import LeaveSomething from './LeaveDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
const open = async (ask: object) => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<MemoryRouter><LeaveSomething ask={ask as never} onDone={() => {}} /></MemoryRouter>));
  await act(async () => {});
};
const chosen = () => document.querySelectorAll('[aria-checked=true]').length;
const send = () => [...document.querySelectorAll('button')].find(b => b.textContent!.startsWith('Leave it'))!;

beforeEach(() => leaveTitle.mockClear());
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

it('chooses no title by itself, also after a search', async () => {
  await open({ friend: { id: 'ash', username: 'ash', photo: null, colour: null } });
  expect(document.querySelectorAll('[role=radio]')).toHaveLength(2);
  expect(chosen()).toBe(0);
  expect(send().disabled).toBe(true);

  const search = document.querySelector<HTMLInputElement>('[aria-label="Search your shelf"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'arr');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const hits = document.querySelectorAll<HTMLElement>('[role=radio]');
  expect([...hits].map(h => h.title)).toEqual(['Arrival']);
  expect(chosen()).toBe(0);

  await act(async () => hits[0].click());
  await act(async () => send().click());
  expect(leaveTitle).toHaveBeenCalledWith('ash', 2, '');
});

it('asks which friend when it starts from a title', async () => {
  await open({ media: { id: 1, title: 'Hades', type: 'game', cover: null } });
  expect(document.querySelectorAll('[role=radio]')).toHaveLength(2);
  expect(chosen()).toBe(0);
  expect(send().disabled).toBe(true);
});

it('closed while sending, it still says it arrived and offers Undo', async () => {
  await open({ friend: { id: 'ash', username: 'ash', photo: null, colour: null } });
  let arrive = (_: number) => {};
  leaveTitle.mockImplementationOnce(() => new Promise<number>(r => { arrive = r; }));
  await act(async () => document.querySelector<HTMLElement>('[role=radio]')!.click());
  await act(async () => send().click());
  await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === 'Close')!.click());
  expect(document.querySelector('[role=dialog]')).toBeNull();
  await act(async () => arrive(7));
  expect(document.body.textContent).toContain('for ash');
  expect(document.body.textContent).toContain('Undo');
});
