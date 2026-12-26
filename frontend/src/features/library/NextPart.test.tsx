// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { expect, it, vi } from 'vitest';

const { shelve, setState } = vi.hoisted(() => ({ shelve: vi.fn(async () => {}), setState: vi.fn(async () => {}) }));
vi.mock('./api', async original => ({
  ...(await original<typeof import('./api')>()), libraryOwner: () => 'u', shelveMedia: shelve, setShelfState: setState
}));
import { WantButton, useNext } from './NextPart';
import { looseEnd } from './loose';
import type { Part } from './loose';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const press = async (status: Part['status']) => {
  const part = (n: number, over: Partial<Part>): Part => ({ externalId: `e${n}`, title: `Part ${n}`, cover: null, position: n, mediaId: n, out: true, releaseDate: null, status: null, rating: 0, ...over });
  const z = looseEnd({ id: 1, type: 'game', name: 'S', parts: [part(1, { status: 'finished', rating: 5 }), part(2, { status })] })!;
  const One = () => <><WantButton z={z} next={useNext()} /><i>{useLocation().pathname}</i></>;
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(<MemoryRouter><One /></MemoryRouter>));
  const label = host.querySelector('button')!.textContent;
  await act(async () => host.querySelector('button')!.click());
  const at = host.querySelector('i')!.textContent;
  await act(async () => root.unmount());
  return { label, at };
};

it('never turns a shelved next part into one you want: it opens its page', async () => {
  expect(await press('shelved')).toEqual({ label: 'Shelved for now', at: '/games/2' });
  expect(shelve).not.toHaveBeenCalled();
  expect(setState).not.toHaveBeenCalled();
  expect(await press(null)).toEqual({ label: 'Want to play', at: '/' });
  expect(shelve).toHaveBeenCalledWith('u', 2);
});
