// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  navigateMock,
  fetchConstellationMock,
  fetchSvdMapMock,
  fetchTasteDnaMock,
  dismissMock,
  hydrateMock,
  shelveMock,
  useAppStatusMock,
  useUserViewPreviewMock,
  setUserViewPreviewMock,
  fetchLibraryMock,
  refillMock,
  setShelfMock,
  removeMock,
  allowMock,
  aroundMock,
  endsMock
} = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  fetchConstellationMock: vi.fn(),
  fetchSvdMapMock: vi.fn(),
  fetchTasteDnaMock: vi.fn(),
  dismissMock: vi.fn(),
  hydrateMock: vi.fn(),
  shelveMock: vi.fn(),
  useAppStatusMock: vi.fn(),
  useUserViewPreviewMock: vi.fn(),
  setUserViewPreviewMock: vi.fn(),
  fetchLibraryMock: vi.fn(),
  refillMock: vi.fn(),
  setShelfMock: vi.fn(),
  removeMock: vi.fn(),
  allowMock: vi.fn(),
  aroundMock: vi.fn(),
  endsMock: vi.fn()
}));

vi.mock('react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('@/features/library/api', async original => ({
  ...(await original<typeof import('@/features/library/api')>()),
  libraryOwner: () => 'user-1',
  fetchLibrary: fetchLibraryMock,
  onLibraryChange: () => () => {},
  shelveMedia: shelveMock,
  removeFromLibrary: removeMock,
  setShelfState: setShelfMock
}));

vi.mock('@/features/library/useLooseEnds', () => ({ useLooseEnds: endsMock, partSaved: vi.fn() }));
vi.mock('./hub', async original => {
  const real = await original<typeof import('./hub')>();
  return {
    ...real, fetchAround: aroundMock,
    fetchOwn: async (seeds: Parameters<typeof real.fetchOwn>[0], filter: Parameters<typeof real.fetchOwn>[1]) =>
      real.shareOut(seeds, await Promise.all(seeds.map(s => aroundMock(s))), filter)
  };
});

vi.mock('@/features/home/widgets/data', () => ({
  forgetCommunity: vi.fn()
}));

vi.mock('./LatentMapCanvas', () => ({
  LatentMapCanvas: () => <div data-map>2D Map</div>
}));

vi.mock('@/lib/appStatus', () => ({
  useAppStatus: useAppStatusMock,
  useUserViewPreview: useUserViewPreviewMock,
  setUserViewPreview: setUserViewPreviewMock
}));

vi.mock('./api', async importOriginal => {
  const actual = await importOriginal<typeof import('./api')>();
  return {
    ...actual,
    fetchConstellation: fetchConstellationMock,
    fetchSvdMap: fetchSvdMapMock,
    fetchTasteDna: fetchTasteDnaMock,
    dismissRecommendation: dismissMock,
    hydrateDiscoverCovers: hydrateMock,
    refillDiscoverCatalog: refillMock,
    allowRecommendation: allowMock
  };
});

import DiscoverPage from './DiscoverPage';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  window.matchMedia ??= (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as never;
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

const SAMPLE = [
  {
    seedId: 10,
    seedTitle: 'Mass Effect',
    seedType: 'game' as const,
    seedCover: null,
    seedRating: 5,
    pickId: 101,
    pickTitle: 'The Expanse',
    pickType: 'book' as const,
    pickCover: 'expanse.jpg',
    pickYear: '2011',
    pickRating: 88,
    match: 91,
    reason: 'Shares Space Opera and Aliens & First Contact',
    sharedThemes: ['Space Opera', 'Aliens & First Contact'],
    themeScore: 0.74,
    tasteScore: 0.62,
    svdScore: 0.81,
    neuralScore: 0.87,
    seedThemes: { 'Space Opera': 0.94, 'Aliens & First Contact': 0.88 },
    pickThemes: { 'Space Opera': 0.92, 'Aliens & First Contact': 0.85 }
  },
  {
    seedId: 10,
    seedTitle: 'Mass Effect',
    seedType: 'game' as const,
    seedCover: null,
    seedRating: 5,
    pickId: 102,
    pickTitle: 'Arrival',
    pickType: 'movie' as const,
    pickCover: null,
    pickYear: '2016',
    pickRating: 84,
    match: 86,
    reason: 'Grounded in Aliens & First Contact',
    sharedThemes: ['Aliens & First Contact'],
    themeScore: 0.65,
    tasteScore: 0.55,
    svdScore: 0.78,
    neuralScore: 0.82,
    seedThemes: { 'Space Opera': 0.94 },
    pickThemes: { 'Aliens & First Contact': 0.91 }
  }
];

describe('DiscoverPage', () => {
  beforeEach(() => {
    localStorage.clear();
    navigateMock.mockReset();
    fetchConstellationMock.mockReset().mockResolvedValue(SAMPLE);
    fetchSvdMapMock.mockReset().mockResolvedValue([
      { nodeId: 10, title: 'Mass Effect', kind: 'game', role: 'seed', cover: null, rating: 5, matchScore: null, seedId: null, svd: [0.5, 0.5] }
    ]);
    fetchTasteDnaMock.mockReset().mockResolvedValue([
      { theme: 'Space Opera', liking: 4.9, items: 3, kinds: ['game', 'book'] }
    ]);
    dismissMock.mockReset().mockResolvedValue(undefined);
    hydrateMock.mockReset().mockResolvedValue({});
    shelveMock.mockReset().mockResolvedValue(undefined);
    useAppStatusMock.mockReset().mockReturnValue({ dev: true, maintenance: false, message: '', min_version: '0.0.0', banner: null, suspended: null });
    useUserViewPreviewMock.mockReset().mockReturnValue(false);
    setUserViewPreviewMock.mockReset();
    fetchLibraryMock.mockReset().mockResolvedValue([1, 2, 3].map(n => ({ mediaId: n, title: `T${n}`, type: 'game', rating: 5, cover: null, addedAt: '2026-01-01' })));
    aroundMock.mockReset().mockResolvedValue([]);
    endsMock.mockReset().mockReturnValue({ ends: [], away: [] });
    refillMock.mockReset().mockResolvedValue(0);
    allowMock.mockReset().mockResolvedValue(undefined);
    removeMock.mockReset().mockResolvedValue(undefined);
    setShelfMock.mockReset().mockResolvedValue(undefined);
  });

  const open = async (at = '/discover') => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<MemoryRouter initialEntries={[at]}><DiscoverPage /></MemoryRouter>));
    const button = (name: string) =>
      [...host.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name)!;
    const click = (name: string) => act(async () => button(name).click());
    return { host, button, click, close: () => act(async () => { root.unmount(); host.remove(); }) };
  };
  const asUser = () =>
    useAppStatusMock.mockReturnValue({ dev: false, maintenance: false, message: '', min_version: '0.0.0', banner: null, suspended: null });
  const slow = () => {
    let done!: (rows: typeof SAMPLE) => void;
    fetchConstellationMock.mockReturnValueOnce(new Promise(res => { done = res; }));
    return () => act(async () => done(SAMPLE));
  };

  it('asks for three things you love first, and opens the search for them', async () => {
    // three on the shelves, but only one of them loved
    fetchLibraryMock.mockResolvedValue([5, 3, 0].map((rating, n) => ({ mediaId: n + 1, title: `T${n}`, type: 'game', rating, cover: null, addedAt: `2026-01-0${n + 1}` })));
    const asked = vi.fn();
    window.addEventListener('ra-open-search', asked);
    const { host, click, close } = await open();
    expect(host.textContent).toContain('Discover starts with three things you love');
    expect(host.textContent).toContain('2 to go');
    await click('Open search');
    expect(asked.mock.calls[0][0].detail).toEqual({ type: null, query: '', love: true });
    window.removeEventListener('ra-open-search', asked);
    await close();
  });

  const near = (pickId: number, pickType: 'game' | 'movie' | 'book', match: number) => ({ ...SAMPLE[0], pickId, pickType, pickTitle: `Near ${pickId}`, match });
  const nodes = (host: HTMLElement) => [...host.querySelectorAll('[data-node]')].map(n => Number((n as HTMLElement).dataset.node));

  it('puts a title in the middle with nine picks, and goes back to the whole map', async () => {
    asUser();
    aroundMock.mockResolvedValue([...Array.from({ length: 10 }, (_, i) => near(200 + i, 'game', 95 - i)), near(300, 'movie', 60)]);
    const { host, click, close } = await open();
    await click('Mass Effect, game you like, show its picks');
    expect(nodes(host)).toEqual([10, 200, 201, 202, 203, 204, 205, 206, 207, 300]);
    expect(host.querySelector('aside')!.textContent).toContain('Near 200');
    await click('Not interested');
    expect(dismissMock).toHaveBeenCalledWith(200, 10);
    expect(nodes(host)).toEqual([10, 208, 201, 202, 203, 204, 205, 206, 207, 300]);
    await click('Undo');
    expect(nodes(host)[1]).toBe(200);
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(nodes(host)).toEqual([10, 101, 102]);
    await close();
  });

  it('never takes a title off the shelf that was rated or started meanwhile', async () => {
    asUser();
    fetchLibraryMock.mockResolvedValue([...[1, 2, 3].map(n => ({ mediaId: n, title: `T${n}`, type: 'game', status: 'finished', rating: 5, cover: null, addedAt: '2026-01-01' })),
      { mediaId: 101, title: 'The Expanse', type: 'book', status: 'finished', rating: 4, favourited: false, cover: null, addedAt: '2026-01-01' }]);
    const { host, close } = await open();
    const button = [...host.querySelectorAll('aside button')].find(b => b.textContent?.startsWith('✓')) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await act(async () => button.click());
    expect(removeMock).not.toHaveBeenCalled();
    expect(shelveMock).not.toHaveBeenCalled();
    await close();
  });

  it('puts the next part of its series first, unless another type is shown', async () => {
    asUser();
    aroundMock.mockResolvedValue([near(200, 'game', 95), near(300, 'movie', 60)]);
    const part = (n: number, over = {}) => ({ externalId: `e${n}`, title: `Part ${n}`, cover: null, position: n, mediaId: n, out: true, releaseDate: null, status: null, rating: 0, ...over });
    const parts = [part(1, { mediaId: 10, status: 'finished', rating: 5 }), part(2, { mediaId: 77 })];
    endsMock.mockReturnValue({ ends: [{ id: 1, type: 'game', name: 'Mass Effect Trilogy', parts, last: parts[0], next: parts[1], progress: '' }], away: [] });
    const { host, button, click, close } = await open();
    await click('Mass Effect, game you like, show its picks');
    const panel = host.querySelector('aside')!;
    expect(panel.textContent).toContain('You finished Part 1, so this comes next. Game 2 in the Mass Effect Trilogy.');
    expect(button('Already played it')).toBeTruthy();
    expect(button('Not interested')).toBeUndefined();
    // on the map too: a second press opens its own page, not the stand-in's
    await click('Part 2, game, next in the series');
    expect(navigateMock).toHaveBeenCalledWith('/games/77', expect.anything());
    await click('Movies');
    expect(panel.textContent).toContain('Near 300');
    expect(nodes(host)).toEqual([10, 300]);
    await close();
  });

  it('says why a title is there, shelves it, and takes it back off', async () => {
    asUser();
    const { host, button, click, close } = await open();
    const panel = host.querySelector('aside')!;
    expect(panel.textContent).toContain('You gave Mass Effect five stars. They share space opera and aliens & first contact.');
    expect(host.textContent).not.toContain('ML breakdown');
    expect(button('2D Taste Map')).toBeUndefined();
    expect(fetchSvdMapMock).not.toHaveBeenCalled();
    await click('Want to read');
    expect(shelveMock).toHaveBeenCalledWith('user-1', 101, 'not_started');
    await click('✓ On your list');
    expect(removeMock).toHaveBeenCalledWith('user-1', 101);
    await click('Details');
    expect(navigateMock).toHaveBeenCalledWith('/books/101', {
      state: { discover: true, discoverState: { filter: 'all', view: 'constellation', selectedId: 101 } }
    });
    await close();
  });

  it('Not interested brings in the next match, and Undo puts the old one back', async () => {
    asUser();
    const { host, click, close } = await open();
    fetchConstellationMock.mockResolvedValueOnce([{ ...SAMPLE[0], pickId: 103, pickTitle: 'Contact' }, SAMPLE[1]]);
    await click('Not interested');
    expect(dismissMock).toHaveBeenCalledWith(101, 10);
    expect(host.querySelector('[data-node="101"]')).toBeNull();
    expect(host.querySelector('[data-node="103"]')).not.toBeNull();
    expect(host.textContent).toContain('We won’t suggest The Expanse again');
    await click('Undo');
    expect(allowMock).toHaveBeenCalledWith(101);
    expect(host.querySelector('[data-node="101"]')).not.toBeNull();
    expect(host.querySelector('[data-node="103"]')).toBeNull();
    await close();
  });

  it('gives devs the scoring, the 2D map and a user preview', async () => {
    const { host, button, click, close } = await open();
    expect(host.textContent).toContain('ML breakdown');
    expect(host.textContent).toContain('91% match');
    expect(button('Copy ML report')).toBeTruthy();
    await click('2D Taste Map');
    expect(host.querySelector('[data-map]')).not.toBeNull();
    await click('Preview as user');
    expect(setUserViewPreviewMock).toHaveBeenCalledWith(true);
    await close();
  });

  it('shows the grey outline for a saved map, and the stars once the matches are being worked out again', async () => {
    asUser();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      const stars = () => host.querySelector('[aria-label="Drawing your map"]');
      const outline = () => host.querySelector('[aria-label="Updating your map"]');
      const busy = () => host.querySelector('[aria-busy="true"]');
      let arrive = slow();
      const { host, click, close } = await open();
      await wait(300);
      expect(outline()).not.toBeNull();
      await arrive();
      await wait(1000);
      expect(busy()).toBeNull();
      expect(stars()).toBeNull();

      arrive = slow();
      await click('Games');
      expect(outline()).not.toBeNull();
      await wait(650);
      expect(stars()).not.toBeNull();
      expect(host.textContent).toContain('Reading your 3 ratings…');
      // the answer comes right after the stars did: they still get their moment
      await arrive();
      expect(stars()).not.toBeNull();
      await wait(1000);
      expect(busy()).toBeNull();
      await close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws a map from chosen titles, and goes back to the usual one', async () => {
    asUser();
    fetchLibraryMock.mockResolvedValue([1, 2, 3, 4, 5, 6, 7].map(n => ({ mediaId: n, title: `T${n}`, type: 'game', status: 'finished', rating: 5, cover: null, addedAt: '2026-01-01' })));
    // T2 leads nowhere
    aroundMock.mockImplementation(async (s: { id: number; title: string }) => (s.id === 2 ? [] : [1, 2, 3].map(i => ({ ...near(s.id * 100 + i, 'movie', 90 - i), seedId: s.id, seedTitle: s.title }))));
    const { host, button, click, close } = await open();
    const usual = nodes(host);
    await click('Pick your own');
    expect(button('Draw my map').disabled).toBe(true);
    for (const n of [1, 2, 3, 4, 5, 6, 7]) await click(`T${n}`);
    expect(host.textContent).toContain('Six is the most. Take one out first.');
    for (const n of [4, 5, 6]) await click(`Take out T${n}`);
    expect(host.textContent).toContain('Grows from 3 titles.');
    expect(nodes(host)).toEqual(usual);
    await click('Draw my map');
    expect(nodes(host)).toEqual([1, 3, 101, 102, 103, 301, 302, 303]);
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('Nothing close to T2 yet.');
    expect(host.querySelector('aside')!.textContent).toContain('You picked T1.');
    await click('T3, game you like, show its picks');
    expect(button('‹ All your picks')).toBeTruthy();
    // opened again, the panel has them; Escape only closes the panel, not the title in the middle
    await click('Your picks');
    expect(host.textContent).toContain('Grows from 3 titles.');
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(button('Draw my map')).toBeUndefined();
    expect(button('‹ All your picks')).toBeTruthy();
    // one title: in the middle, with no bigger map behind it
    await click('Your picks');
    for (const n of [2, 3]) await click(`Take out T${n}`);
    await click('Draw my map');
    expect(nodes(host)).toEqual([1, 101, 102, 103]);
    expect(button('‹ All your picks')).toBeUndefined();
    await click('Your usual map');
    expect(nodes(host)).toEqual(usual);
    expect(button('Pick your own')).toBeTruthy();
    await close();
  });

  it('switches to Taste TV, where the media filter has no place', async () => {
    asUser();
    const { button, click, close } = await open();
    expect(button('Tune Taste TV')).toBeTruthy();
    await click('Taste TV');
    expect(button('Games')).toBeUndefined();
    await close();
  });
});
