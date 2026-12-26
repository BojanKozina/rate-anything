// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as unknown[][], lib: [] as Record<string, unknown>[], release: '2017-02-24' as string | null }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) },
    from: (t: string) => {
      const q: Record<string, unknown> = { maybeSingle: async () => ({ data: t === 'media' ? { release_date: h.release } : null, error: null }) };
      q.select = q.eq = () => q;
      return q;
    }
  }
}));
vi.mock('./api', async () => {
  const labels = await import('./labels');
  const shelf = await import('./shelf');
  const note = (name: string) => async (...a: unknown[]) => void h.calls.push([name, ...a]);
  return {
    ...labels, ...shelf, cachedLibrary: () => h.lib, libraryOwner: () => 'me', fetchLibrary: async () => h.lib, onLibraryChange: () => () => {},
    setShelfState: note('set'), restoreShelf: note('restore'), removeFromLibrary: note('drop'),
    takeOffShelf: async (...a: unknown[]) => (h.calls.push(['off', ...a]), note('back')), saveCatalogItem: async () => 77
  };
});
vi.mock('./useLooseEnds', () => ({ partSaved: () => {} }));
vi.mock('./FinishDialog', () => ({
  FinishPopup: ({ onPick }: { onPick: (f: object) => void }) => <button id="finish" onClick={() => onPick({ at: null, precision: null })}>finish</button>
}));
vi.mock('@/features/left/data', () => ({ openLeave: () => {}, useFriends: () => [{}] }));

const { default: TitleMenu } = await import('./TitleMenu');
const { NO_MENU, place, titled } = await import('./menuTag');

const hades = { mediaId: 1, externalId: '9', type: 'game' as const, title: 'Hades', cover: null, releaseDate: '2020-09-17' };
let root: Root;
let under = 0;
const Where = () => <i id="where">{useLocation().pathname}</i>;
beforeEach(async () => {
  h.calls.length = 0;
  h.lib = [{ ...hades, status: 'in_progress', rating: 0, favourited: false }];
  h.release = '2017-02-24';
  under = 0;
  document.body.innerHTML = '<div id="app"></div>';
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.getElementById('app')!);
  await act(async () => root.render(
    <MemoryRouter initialEntries={['/home']}>
      <button id="hades" {...titled(hades)} onClick={() => under++}><span data-cv /></button>
      <button id="new" {...titled({ externalId: '5', type: 'movie', title: 'Logan' })}>Logan</button>
      <p id="none">Two titles</p>
      <div {...NO_MENU}><b id="held" {...titled(hades)}>Hades</b></div>
      <div {...titled(hades)}><input id="text" /></div>
      <TitleMenu /><Where />
    </MemoryRouter>
  ));
});
afterEach(() => act(async () => root.unmount()));

const el = (id: string) => document.getElementById(id)!;
const menu = () => document.querySelector('[role=menu]');
const right = (id: string, button = 2) =>
  act(async () => void el(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button, clientX: 5, clientY: 50 })));
const row = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('[role^=menuitem]')].find(b => b.textContent === text);
const press = (b: HTMLElement | undefined) => act(async () => b!.click());
const key = (k: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
const undo = () => press([...document.querySelectorAll('button')].find(b => b.textContent === 'Undo'));

it('opens on a title and nowhere else', async () => {
  for (const id of ['none', 'held', 'text']) {
    await right(id);
    expect(menu()).toBeNull();
  }
  await right('hades');
  expect(menu()!.textContent).toContain('HadesGame, 2020');
  expect(row('Playing')!.getAttribute('aria-checked')).toBe('true');
  expect(row('Remove from shelves')).toBeTruthy();
});

it('a click outside closes it and presses nothing', async () => {
  await right('hades');
  await act(async () => void (menu()!.parentElement as HTMLElement).click());
  expect(menu()).toBeNull();
  expect(under).toBe(0);
});

it('Esc closes it, is not heard behind it, and focus goes back', async () => {
  const heard = vi.fn();
  document.addEventListener('keydown', heard, true);
  el('hades').focus();
  await right('hades', 0);
  await key('Escape');
  document.removeEventListener('keydown', heard, true);
  expect(menu()).toBeNull();
  expect(heard).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(el('hades'));
});

it('the keys go through it, and left and right set the stars', async () => {
  await right('hades', 0);
  await key('End');
  expect(document.activeElement!.textContent).toBe('Remove from shelves');
  await key('ArrowDown');
  expect(document.activeElement!.getAttribute('role')).toBe('slider');
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight']) await key(k);
  expect(document.activeElement!.getAttribute('aria-valuenow')).toBe('1.5');
  await key('Enter');
  // stars on something under way are kept whatever the finish question gets
  expect(h.calls).toEqual([['set', 'me', 1, { rating: 1.5 }]]);
  await press(el('finish'));
  expect(h.calls[1]).toEqual(['set', 'me', 1, { status: 'finished', finished: { at: null, precision: null }, rating: 1.5 }]);
  await undo();
  expect(h.calls[2]).toEqual(['restore', 'me', h.lib[0]]);
});

it('a status is saved at once and can be undone; the one it has does nothing', async () => {
  await right('hades');
  await press(row('Playing'));
  expect(h.calls).toEqual([]);
  await right('hades');
  await press(row('Shelved'));
  await undo();
  expect(h.calls).toEqual([['set', 'me', 1, { status: 'shelved' }], ['restore', 'me', h.lib[0]]]);
});

it('Finished saves nothing until it is answered', async () => {
  await right('hades');
  await press(row('Finished'));
  expect(h.calls).toEqual([]);
  await press(el('finish'));
  expect(h.calls).toHaveLength(1);
});

it('a title nobody saved is saved first, and Undo takes it off again', async () => {
  await right('new');
  expect(row('Remove from shelves')).toBeUndefined();
  await press(row('Want to watch'));
  await undo();
  expect(h.calls).toEqual([['set', 'me', 77, { status: 'not_started' }], ['drop', 'me', 77]]);
});

it('stars wait for the finish answer when it was never begun', async () => {
  h.lib = [];
  await right('hades', 0);
  await key('Home');
  await key('ArrowRight');
  await key('Enter');
  expect(h.calls).toEqual([]);
  await press(el('finish'));
  expect(h.calls).toEqual([['set', 'me', 1, { status: 'finished', finished: { at: null, precision: null }, rating: 0.5 }]]);
});

it('before it is out a title can only be waited for', async () => {
  h.lib = [];
  h.release = '2999-01-01';
  await right('new');
  await press(row('Watched'));
  expect(h.calls).toEqual([]);
  expect(document.body.textContent).toContain('This isn’t out yet.');
  await right('new');
  await press(row('Want to watch'));
  expect(h.calls).toHaveLength(1);
});

it('Open details goes there and closes it', async () => {
  await right('hades');
  await press(row('Open details'));
  expect(el('where').textContent).toBe('/games/1');
  expect(menu()).toBeNull();
});

it('taking it off the shelves can be undone', async () => {
  await right('hades');
  await press(row('Remove from shelves'));
  await undo();
  expect(h.calls).toEqual([['off', 'me', 1], ['back']]);
});

it('stays inside the window, growing from the corner at the pointer', () => {
  const win = { w: 960, h: 640 };
  const size = { w: 236, h: 459 };
  expect(place({ x: 100, y: 60 }, size, win)).toEqual({ x: 100, y: 60, from: '0 0' });
  expect(place({ x: 955, y: 635 }, size, win)).toEqual({ x: 716, y: 173, from: '100% 100%' });
  // too tall for either side of the pointer
  expect(place({ x: 2, y: 300 }, size, win)).toEqual({ x: 8, y: 36, from: '0 100%' });
});
