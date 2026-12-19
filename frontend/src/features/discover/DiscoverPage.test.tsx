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
  openAddMock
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
  openAddMock: vi.fn()
}));

vi.mock('react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('@/features/library/api', () => ({
  libraryOwner: () => 'user-1',
  fetchLibrary: fetchLibraryMock,
  onLibraryChange: () => () => {},
  shelveMedia: shelveMock
}));

vi.mock('@/app/layout/LiquidAdd', () => ({ openAdd: openAddMock }));

vi.mock('@/features/home/widgets/data', () => ({
  forgetCommunity: vi.fn()
}));

vi.mock('./ConstellationCanvas', () => ({
  ConstellationCanvas: ({
    picks,
    onSelectPick,
    onOpenPick
  }: {
    picks: { pickId: number; pickTitle: string; pickType: 'game' | 'movie' | 'book' }[];
    onSelectPick: (id: number) => void;
    onOpenPick: (pick: { pickId: number; pickTitle: string; pickType: 'game' | 'movie' | 'book' }) => void;
  }) => (
    <div data-canvas>
      {picks.map(p => (
        <button
          key={p.pickId}
          type="button"
          onClick={() => onSelectPick(p.pickId)}
          onDoubleClick={() => onOpenPick(p)}
        >
          {p.pickTitle}
        </button>
      ))}
    </div>
  )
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
    refillDiscoverCatalog: refillMock
  };
});

import DiscoverPage from './DiscoverPage';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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
    fetchLibraryMock.mockReset().mockResolvedValue([]);
    refillMock.mockReset().mockResolvedValue(0);
    openAddMock.mockReset();
  });

  it('shows the locked onboarding CTA below DISCOVER_AT without refilling the catalog', async () => {
    fetchConstellationMock.mockResolvedValue([]);
    fetchLibraryMock.mockResolvedValue([{ id: 1, rating: 4 }]);
    const host = document.createElement('div');
    document.body.append(host);
    await act(async () => {
      createRoot(host).render(
        <MemoryRouter>
          <DiscoverPage />
        </MemoryRouter>
      );
    });
    await act(async () => {
      await new Promise(r => setTimeout(r, 1300));
    });
    expect(host.textContent).toContain('Discover unlocks soon');
    expect(host.textContent).not.toContain('Fetch more titles');
    const log = [...host.querySelectorAll('button')].find(b => b.textContent === 'Log a title')!;
    await act(async () => log.click());
    expect(openAddMock).toHaveBeenCalled();
    expect(refillMock).not.toHaveBeenCalled();
    host.remove();
  });

  it('renders Taste DNA, selects the first pick, and shelves + dismisses picks', async () => {
    const host = document.createElement('div');
    document.body.append(host);

    await act(async () => {
      createRoot(host).render(
        <MemoryRouter>
          <DiscoverPage />
        </MemoryRouter>
      );
    });

    expect(host.textContent).toContain('The Expanse');
    expect(host.textContent).toContain('91% match');
    expect(host.textContent).toContain('Space Opera');
    expect(host.textContent).toContain('Theme IDF cosine (34%)');
    expect(host.textContent).toContain('384D Neural plot match (36%)');
    expect(host.textContent).toContain('74%');
    expect(host.textContent).toContain('Copy ML report');

    const nodeBtn = [...host.querySelectorAll('[data-canvas] button')].find(b =>
      b.textContent?.includes('The Expanse')
    )!;
    await act(async () => {
      nodeBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(navigateMock).toHaveBeenCalledWith('/books/101', {
      state: {
        discover: true,
        discoverState: { filter: 'all', view: 'constellation', selectedId: 101 }
      }
    });

    const mapBtn = [...host.querySelectorAll('button')].find(b => b.textContent === '2D Taste Map')!;
    await act(async () => mapBtn.click());
    expect(host.querySelector('[data-map]')).not.toBeNull();

    const addBtn = [...host.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Want to read')
    )!;
    await act(async () => addBtn.click());
    expect(shelveMock).toHaveBeenCalledWith('user-1', 101, 'not_started');
    expect(host.textContent).toContain('Added to Want to read');

    const dismissBtn = [...host.querySelectorAll('button')].find(b =>
      b.getAttribute('aria-label') === 'Not for me'
    )!;
    await act(async () => dismissBtn.click());
    expect(dismissMock).toHaveBeenCalledWith(101, 10);
    // Advances selection smoothly to the remaining recommendation
    expect(host.textContent).toContain('86% match');

    const previewBtn = [...host.querySelectorAll('button')].find(b =>
      b.textContent === 'Preview as user'
    )!;
    await act(async () => previewBtn.click());
    expect(setUserViewPreviewMock).toHaveBeenCalledWith(true);

    host.remove();
  });

  it('renders clean Constellation and Taste TV link without ML debug info for regular users', async () => {
    useAppStatusMock.mockReturnValue({
      dev: false,
      maintenance: false,
      message: '',
      min_version: '0.0.0',
      banner: null,
      suspended: null
    });

    const host = document.createElement('div');
    document.body.append(host);

    await act(async () => {
      createRoot(host).render(
        <MemoryRouter>
          <DiscoverPage />
        </MemoryRouter>
      );
    });

    expect(host.querySelector('[data-canvas]')).not.toBeNull();
    expect(host.textContent).toContain('The Expanse');
    expect(host.textContent).toContain('91% match');
    expect(host.textContent).toContain('Taste TV');
    expect(host.textContent).not.toContain('2D Taste Map');
    expect(host.textContent).not.toContain('Copy ML report');
    expect(host.textContent).not.toContain('ML breakdown');
    expect(host.textContent).not.toContain('384D gte-small');
    expect(fetchSvdMapMock).not.toHaveBeenCalled();

    host.remove();
  });

  it('lets devs preview clean user Constellation and return via Dev view', async () => {
    useUserViewPreviewMock.mockReturnValue(true);

    const host = document.createElement('div');
    document.body.append(host);

    await act(async () => {
      createRoot(host).render(
        <MemoryRouter>
          <DiscoverPage />
        </MemoryRouter>
      );
    });

    expect(host.querySelector('[data-canvas]')).not.toBeNull();
    expect(host.textContent).not.toContain('2D Taste Map');
    expect(host.textContent).not.toContain('ML breakdown');

    const devBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Dev view')!;
    await act(async () => devBtn.click());
    expect(setUserViewPreviewMock).toHaveBeenCalledWith(false);

    host.remove();
  });

  it('shows ConstellationLoading over NightSky while threads are loading', async () => {
    let resolveLoad!: (rows: typeof SAMPLE) => void;
    fetchConstellationMock.mockReturnValueOnce(
      new Promise(res => {
        resolveLoad = res;
      })
    );
    useAppStatusMock.mockReturnValue({
      dev: false,
      maintenance: false,
      message: '',
      min_version: '0.0.0',
      banner: null,
      suspended: null
    });

    const host = document.createElement('div');
    document.body.append(host);

    await act(async () => {
      createRoot(host).render(
        <MemoryRouter>
          <DiscoverPage />
        </MemoryRouter>
      );
    });

    expect(host.querySelector('[role="img"][aria-label="Loading: stars join up into your taste map"]')).not.toBeNull();
    expect(host.textContent).toContain('Reading your ratings…');
    expect(host.textContent).toContain('Click any outer title on the map to see why it matched.');

    await act(async () => {
      resolveLoad(SAMPLE);
    });

    expect(host.textContent).toContain('The Expanse');

    // Switching category filter shows L3+ quick-switch skeleton (aria-busy), then updates cleanly.
    let resolveFilter!: (rows: typeof SAMPLE) => void;
    fetchConstellationMock.mockReturnValueOnce(
      new Promise(res => {
        resolveFilter = res;
      })
    );
    const gamesPill = [...host.querySelectorAll<HTMLButtonElement>('header button')].find(b => b.textContent === 'Games')!;
    await act(async () => gamesPill.click());
    expect(host.querySelector('main')?.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('[role="status"][aria-label="Updating recommendations"]')).not.toBeNull();

    await act(async () => {
      resolveFilter(SAMPLE);
    });
    expect(host.querySelector('main')?.getAttribute('aria-busy')).toBeNull();

    host.remove();
  });

  it('uses L3+ quick skeleton on repeat visits and L1 long constellation when refreshing catalogs', async () => {
    localStorage.setItem('ra:discover:formed:v1', '1');
    let resolveInitial!: (rows: typeof SAMPLE) => void;
    fetchConstellationMock.mockReturnValueOnce(
      new Promise(res => {
        resolveInitial = res;
      })
    );

    const host = document.createElement('div');
    document.body.append(host);

    await act(async () => {
      createRoot(host).render(
        <MemoryRouter>
          <DiscoverPage />
        </MemoryRouter>
      );
    });

    expect(host.querySelector('[role="status"][aria-label="Updating recommendations"]')).not.toBeNull();
    expect(host.querySelector('[role="img"][aria-label="Loading: stars join up into your taste map"]')).toBeNull();

    await act(async () => {
      resolveInitial(SAMPLE);
    });
    expect(host.textContent).toContain('The Expanse');

    // Clicking "Check catalogs for fresh matches" triggers the long L1 constellation animation while pulling.
    let resolvePull!: (n: number) => void;
    const pullBtn = [...host.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Check catalogs for fresh matches')
    )!;
    const apiMod = await import('./api');
    vi.mocked(apiMod.refillDiscoverCatalog).mockReturnValueOnce(
      new Promise(res => {
        resolvePull = res;
      })
    );
    await act(async () => pullBtn.click());
    expect(host.querySelector('[role="img"][aria-label="Loading: stars join up into your taste map"]')).not.toBeNull();

    await act(async () => {
      resolvePull(4);
    });
    expect(host.textContent).toContain('The Expanse');

    host.remove();
  });

  it('switches cleanly between Map and Taste TV and exposes Tune Taste TV from this', async () => {
    const host = document.createElement('div');
    document.body.append(host);

    await act(async () => {
      createRoot(host).render(
        <MemoryRouter>
          <DiscoverPage />
        </MemoryRouter>
      );
    });

    // Inspector exposes the "Tune Taste TV from this" button for the selected pick.
    const tuneBtn = [...host.querySelectorAll('button')].find(b =>
      b.getAttribute('aria-label') === 'Tune Taste TV from this'
    );
    expect(tuneBtn).toBeDefined();

    // Header hosts the Map | Taste TV segmented view toggle.
    const tvTab = [...host.querySelectorAll<HTMLButtonElement>('header button')].find(b => b.textContent === 'Taste TV')!;
    expect(tvTab).toBeDefined();
    await act(async () => tvTab.click());

    // In Taste TV mode, map-only filter pills (All/Games/Movies/Books inside header) are hidden.
    const headerGamesPill = [...host.querySelectorAll('header button')].find(b => b.textContent === 'Games');
    expect(headerGamesPill).toBeUndefined();

    host.remove();
  });
});
