// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// WebGL backgrounds: nothing to test here, and jsdom has no canvas context
vi.mock('@/components/Grainient', () => ({ default: () => null }));
vi.mock('@/components/Scanner', () => ({ default: () => null }));
vi.mock('./widgets/data', () => ({ cachedThemes: () => null, fetchThemes: async () => new Map([[5, ['Metroidvania']]]) }));
vi.mock('./cards', () => ({
  EmptyShelf: () => <p>empty shelf</p>,
  NowPanel: () => null,
  ShelfCard: ({ item }: { item: { title: string } }) => <i data-card>{item.title}</i>
}));

import CategoryPage from './CategoryPage';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

async function show(ready: boolean) {
  const host = document.createElement('div');
  await act(async () => {
    createRoot(host).render(<MemoryRouter><CategoryPage category="games" live={false} items={[]} ready={ready} onAdd={() => {}} /></MemoryRouter>);
  });
  return host.textContent ?? '';
}

describe('CategoryPage before the shelves answer', () => {
  it('does not claim an empty shelf while it does not know yet', async () => {
    expect(await show(false)).not.toContain('empty shelf');
  });

  it('shows the empty shelf once the answer really is empty', async () => {
    expect(await show(true)).toContain('empty shelf');
  });
});

const it_ = (title: string, over: Record<string, unknown> = {}) => ({
  mediaId: title.length, externalId: null, title, type: 'game', cover: null, year: null,
  status: 'not_started', favourited: false, rating: 0, addedAt: '2026-01-01', finishedAt: null,
  finishedPrecision: null, releaseDate: null, search: title.toLowerCase(), ratedAt: null, ...over
});

describe('the library sort', () => {
  it('orders by what you finished last, unfinished at the bottom', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const items = [
      it_('Celeste', { addedAt: '2026-03-01' }),
      it_('Abzu', { addedAt: '2026-02-01', finishedAt: '2026-05-01' }),
      it_('Braid', { addedAt: '2026-01-01', finishedAt: '2026-06-01' })
    ];
    await act(async () => {
      createRoot(host).render(<MemoryRouter><CategoryPage category="games" live={false} items={items as never} ready onAdd={() => {}} /></MemoryRouter>);
    });
    const grid = () => [...host.querySelectorAll('[data-backlog] [data-card]')].map(c => c.textContent);
    const pick = async (label: string) => {
      const sortBtn = [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith('Sort'))!;
      await act(async () => sortBtn.click());
      const opt = [...host.querySelectorAll('[role="menu"] button, [role="menu"] [role="menuitemradio"], [role="menu"] [role="menuitem"]')]
        .find(b => b.textContent?.startsWith(label)) as HTMLElement;
      await act(async () => opt.click());
    };
    await pick('Recently finished');
    expect(grid()).toEqual(['Braid', 'Abzu', 'Celeste']);
    host.remove();
  });
});

describe('the library search', () => {
  const type = async (host: HTMLElement, text: string) => {
    const box = host.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => void (await new Promise(r => setTimeout(r, 260))));
  };

  it('finds a theme, keeps the tab counts still, and offers the big search when nothing fits', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const items = [it_('Hades'), it_('Braided'), it_('Celeste')]; // ids are title lengths: Hades is 5
    await act(async () => {
      createRoot(host).render(<MemoryRouter><CategoryPage category="games" live={false} items={items as never} ready onAdd={() => {}} /></MemoryRouter>);
    });
    const shown = () => [...host.querySelectorAll('[data-backlog] [data-card]')].map(c => c.textContent);

    await type(host, 'metroid');
    expect(shown()).toEqual(['Hades']);
    expect(host.querySelector('[role="radio"]')!.textContent).toBe('All3');

    const asked = vi.fn();
    window.addEventListener('ra-open-search', asked);
    await type(host, 'zelda');
    expect(host.textContent).toContain('No games here match “zelda”');
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Search everything instead')!.click());
    expect(asked).toHaveBeenCalledOnce();
    host.remove();
  });
});
