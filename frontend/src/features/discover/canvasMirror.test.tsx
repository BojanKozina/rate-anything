// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConstellationCanvas } from './ConstellationCanvas';
import { LatentMapCanvas } from './LatentMapCanvas';
import type { ConstellationPick, SvdMapNode } from './api';

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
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

describe('ConstellationCanvas keyboard mirror', () => {
  const pick = (pickId: number, pickTitle: string) =>
    ({
      seedId: 10, seedTitle: 'Mass Effect', seedType: 'game', seedCover: null, seedRating: 5,
      pickId, pickTitle, pickType: 'book', pickCover: null, pickYear: '2011', pickRating: 88,
      match: 90, reason: '', sharedThemes: []
    }) as unknown as ConstellationPick;
  const picks = [pick(101, 'The Expanse'), pick(102, 'Hyperion')];

  it('selects first, opens on a second press, and does not select on focus', async () => {
    const onSelectPick = vi.fn();
    const onOpenPick = vi.fn();
    const onOpenSeed = vi.fn();
    const render = (selected: number | null) =>
      act(async () =>
        root.render(
          <ConstellationCanvas picks={picks} selectedPickId={selected} onSelectPick={onSelectPick} onOpenPick={onOpenPick} onOpenSeed={onOpenSeed} paused />
        )
      );
    await render(null);
    await act(async () => mirror('Hyperion').focus());
    expect(onSelectPick).not.toHaveBeenCalled();
    await act(async () => mirror('Hyperion').click());
    expect(onSelectPick).toHaveBeenCalledWith(102);
    expect(onOpenPick).not.toHaveBeenCalled();

    // the seed's first press selects its first pick; once on its thread it opens
    await act(async () => mirror('Mass Effect').click());
    expect(onSelectPick).toHaveBeenLastCalledWith(101);
    await render(102);
    await act(async () => mirror('Hyperion').click());
    expect(onOpenPick).toHaveBeenCalledWith(picks[1]);
    await act(async () => mirror('Mass Effect').click());
    expect(onOpenSeed).toHaveBeenCalledWith('game', 10);
  });
});
