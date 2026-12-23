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
  searchMock,
  setShelfMock,
  removeMock,
  allowMock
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
  searchMock: vi.fn(),
  setShelfMock: vi.fn(),
  removeMock: vi.fn(),
  allowMock: vi.fn()
}));

vi.mock('react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('@/features/library/api', () => ({
  libraryOwner: () => 'user-1',
  fetchLibrary: fetchLibraryMock,
  onLibraryChange: () => () => {},
  shelveMedia: shelveMock,
  removeFromLibrary: removeMock,
  setShelfState: setShelfMock,
  STATUS: { finished: 'finished', notStarted: 'not_started' }
}));

vi.mock('@/features/library/catalogSearch', () => ({ NO_FILTERS: {}, searchCatalog: searchMock }));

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
    fetchLibraryMock.mockReset().mockResolvedValue([1, 2, 3].map(n => ({ mediaId: n, title: `T${n}`, type: 'game', rating: 5, cover: null })));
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

  it('asks for three titles first and saves them together', async () => {
    fetchLibraryMock.mockResolvedValue([]);
    searchMock.mockImplementation(async (_q: string, f: { type: string }) => ({
      items: [1, 2].map(n => ({ id: n + f.type.length * 10, type: f.type, title: `${f.type} ${n}`, cover: null, releaseDate: null }))
    }));
    const { host, click, close } = await open();
    expect(host.textContent).toContain('Pick three things you love');
    expect(refillMock).not.toHaveBeenCalled();
    const pick = (i: number) => act(async () => host.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')[i].click());
    await pick(0);
    await pick(1);
    expect(setShelfMock).not.toHaveBeenCalled();
    await pick(2);
    expect(setShelfMock).toHaveBeenCalledTimes(3);
    expect(setShelfMock).toHaveBeenLastCalledWith('user-1', 41, { status: 'finished', finished: { at: null, precision: null }, rating: 5 });
    await click('Search for something else');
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
    await click('✓ On your reading list');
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
      const busy = () => host.querySelector('main')!.getAttribute('aria-busy');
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

  it('switches to Taste TV, where the media filter has no place', async () => {
    asUser();
    const { button, click, close } = await open();
    expect(button('Tune TV')).toBeTruthy();
    await click('Taste TV');
    expect(button('Games')).toBeUndefined();
    await close();
  });
});
