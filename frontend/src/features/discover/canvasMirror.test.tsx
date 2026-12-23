// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LatentMapCanvas } from './LatentMapCanvas';
import { TasteMap, layoutMap } from './TasteMap';
import type { ConstellationPick, SvdMapNode } from './api';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as never;
  // jsdom has no 2D canvas; the screen-reader mirror is what is under test
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const mirror = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('.sr-only button')].find(b => b.textContent === label)!;

describe('LatentMapCanvas keyboard mirror', () => {
  const nodes = [
    { nodeId: 10, title: 'Mass Effect', kind: 'game', role: 'seed', cover: null, rating: 5, matchScore: null, seedId: null, svd: [0.5, 0.5] },
    { nodeId: 101, title: 'The Expanse', kind: 'book', role: 'pick', cover: null, rating: null, matchScore: 90, seedId: 10, svd: [0.4, 0.6] }
  ] as unknown as SvdMapNode[];

  it('selects an unselected pick, opens a selected one, and opens seeds', async () => {
    const onSelectPick = vi.fn();
    const onOpenItem = vi.fn();
    const render = (selected: number | null) =>
      act(async () =>
        root.render(<LatentMapCanvas nodes={nodes} selectedPickId={selected} onSelectPick={onSelectPick} onOpenItem={onOpenItem} />)
      );
    await render(null);
    expect(host.querySelectorAll('.sr-only button')).toHaveLength(2);
    await act(async () => mirror('The Expanse').click());
    expect(onSelectPick).toHaveBeenCalledWith(101);
    expect(onOpenItem).not.toHaveBeenCalled();
    await render(101);
    await act(async () => mirror('The Expanse').click());
    expect(onOpenItem).toHaveBeenCalledWith('book', 101);
    await act(async () => mirror('Mass Effect').click());
    expect(onOpenItem).toHaveBeenCalledWith('game', 10);
  });
});

const pick = (seedId: number, pickId: number, pickTitle: string) =>
  ({
    seedId, seedTitle: `Seed ${seedId}`, seedType: 'game', seedCover: null, seedRating: 5,
    pickId, pickTitle, pickType: 'book', pickCover: null, pickYear: '2011', pickRating: 88,
    match: 90, reason: '', sharedThemes: []
  }) as unknown as ConstellationPick;

describe('TasteMap', () => {
  const picks = [pick(10, 101, 'The Expanse'), pick(10, 102, 'Hyperion')];
  const node = (id: number) => host.querySelector<HTMLButtonElement>(`[data-node="${id}"]`)!;

  it('selects a pick on the first press and opens it on the second; your own title goes to the middle', async () => {
    const onSelect = vi.fn();
    const onOpen = vi.fn();
    const onHub = vi.fn();
    const render = (selectedId: number | null, loading: 'quick' | null = null) =>
      act(async () =>
        root.render(<TasteMap picks={picks} selectedId={selectedId} loading={loading} ratingCount={3} onSelect={onSelect} onHub={onHub} onOpen={onOpen} />)
      );
    await render(101);
    await act(async () => node(102).click());
    expect(onSelect).toHaveBeenCalledWith(102);
    expect(onOpen).not.toHaveBeenCalled();
    await render(102);
    await act(async () => node(102).click());
    expect(onOpen).toHaveBeenCalledWith('book', 102);
    await act(async () => node(10).click());
    expect(onHub).toHaveBeenCalledWith(10);
    // nothing to reach while the map is a grey outline
    await render(102, 'quick');
    expect(node(102).tabIndex).toBe(-1);
  });

  it('puts each title behind the one it came from', () => {
    const nodes = layoutMap([pick(1, 11, 'a'), pick(2, 21, 'b'), pick(1, 12, 'c')]);
    expect(nodes.map(n => [n.id, n.par])).toEqual([[1, -1], [2, -1], [11, 0], [12, 0], [21, 1]]);
    expect(nodes[4].ang).toBe(nodes[1].ang);
    expect(layoutMap([]).length).toBe(18);
  });
});
