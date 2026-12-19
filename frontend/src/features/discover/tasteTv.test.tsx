// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryItem } from '@/features/library/api';
import {
  Y_MAX,
  Y_MIN,
  defaultSlots,
  explainTasteTvMatch,
  formatYearReadout,
  knobWord,
  pickEmptyQuote,
  rankTasteTvPool,
  selectBalancedSeeds,
  TASTE_TV_QUOTES
} from './tasteTv';
import type { TasteTvCandidate, TasteTvPool } from './tasteTv';

const {
  navigateMock,
  fetchLibraryMock,
  shelveMock,
  removeMock,
  fetchTasteTvPoolMock,
  searchTasteTvSeedsMock,
  hydrateMock
} = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  fetchLibraryMock: vi.fn(),
  shelveMock: vi.fn(),
  removeMock: vi.fn(),
  fetchTasteTvPoolMock: vi.fn(),
  searchTasteTvSeedsMock: vi.fn(),
  hydrateMock: vi.fn()
}));

vi.mock('react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock('@/features/library/api', () => ({
  STATUS: { notStarted: 'not_started', shelved: 'shelved', inProgress: 'in_progress', finished: 'finished', gaveUp: 'gave_up' },
  libraryOwner: () => 'user-1',
  fetchLibrary: fetchLibraryMock,
  onLibraryChange: () => () => {},
  shelveMedia: shelveMock,
  removeFromLibrary: removeMock
}));

vi.mock('@/lib/appStatus', () => ({
  useAppStatus: () => ({ dev: false, maintenance: false, message: '', min_version: '0.0.0', banner: null, suspended: null }),
  useUserViewPreview: () => false,
  setUserViewPreview: vi.fn()
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } } }) } }
}));

vi.mock('./api', async importOriginal => {
  const actual = await importOriginal<typeof import('./api')>();
  return {
    ...actual,
    fetchTasteTvPool: fetchTasteTvPoolMock,
    searchTasteTvSeeds: searchTasteTvSeedsMock,
    hydrateDiscoverCovers: hydrateMock
  };
});

import TasteTvPage from './TasteTvPage';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const SAMPLE_POOL: TasteTvPool = {
  seed: {
    id: 101,
    title: 'Red Rising',
    kind: 'book',
    year: '2014',
    cover: null,
    dims: [
      { id: 1, name: 'Sci-Fi', start: 85 },
      { id: 2, name: 'Romance', start: 25 },
      { id: 3, name: 'War', start: 80 },
      { id: 4, name: 'Scheming', start: 75 },
      { id: 5, name: 'Revenge', start: 65 }
    ]
  },
  candidates: [
    {
      id: 201,
      title: 'Dune',
      kind: 'book',
      year: '1965',
      rating: 91,
      baseScore: 0.88,
      cover: null,
      vec: [0.9, 0.2, 0.75, 0.85, 0.65]
    },
    {
      id: 202,
      title: 'Fourth Wing',
      kind: 'book',
      year: '2023',
      rating: 82,
      baseScore: 0.62,
      cover: null,
      vec: [0.1, 0.95, 0.7, 0.4, 0.3]
    },
    {
      id: 203,
      title: 'Mass Effect 2',
      kind: 'game',
      year: '2010',
      rating: 94,
      baseScore: 0.85,
      cover: null,
      vec: [0.9, 0.55, 0.8, 0.4, 0.3]
    }
  ]
};

describe('tasteTv pure helpers', () => {
  it('maps knob values to UI words and assigns top 4 dims in seed order', () => {
    expect(knobWord(5)).toBe('None');
    expect(knobWord(30)).toBe('Less');
    expect(knobWord(50)).toBe('Some');
    expect(knobWord(80)).toBe('More');
    expect(knobWord(95)).toBe('Max');

    expect(defaultSlots(SAMPLE_POOL.seed.dims)).toEqual([0, 2, 3, 4]);
  });

  it('reranks candidates live when knob weights change and respects activeIndices in Normal mode', () => {
    const startRanked = rankTasteTvPool(SAMPLE_POOL.candidates, [85, 25, 80, 75, 65], 'all');
    expect(startRanked[0]?.title).toBe('Dune');

    // Cranking Romance to 95 and dropping Sci-Fi to 10 promotes Fourth Wing.
    const romRanked = rankTasteTvPool(SAMPLE_POOL.candidates, [10, 95, 70, 40, 30], 'all');
    expect(romRanked[0]?.title).toBe('Fourth Wing');

    // Normal mode passing only [0, 2, 3, 4] ignores Romance[1] cleanly.
    const normalOnly = rankTasteTvPool(SAMPLE_POOL.candidates, [90, 95, 80, 85, 65], 'all', [0, 2, 3, 4]);
    expect(normalOnly[0]?.title).toBe('Dune');
    expect(explainTasteTvMatch(SAMPLE_POOL.candidates[0], SAMPLE_POOL.seed.dims, 'Red Rising', [0, 2, 3, 4])).toBe(
      'Lots of sci-fi and war. Close to Red Rising, the one you tuned from.'
    );
    expect(explainTasteTvMatch(SAMPLE_POOL.candidates[0], SAMPLE_POOL.seed.dims, 'Red Rising')).toBe(
      'Lots of sci-fi and war, not much romance. Close to Red Rising, the one you tuned from.'
    );
  });

  it('applies extra soft penalty only past 0.85 on None knobs and omits None themes from the blurb', () => {
    const dims = [
      { id: 1, name: 'War', start: 90 },
      { id: 2, name: 'Action', start: 85 },
      { id: 3, name: 'Comedy', start: 80 },
      { id: 4, name: 'Drama', start: 70 }
    ];
    const maxedWar: TasteTvCandidate = {
      id: 10,
      title: 'Buffalo Soldiers',
      kind: 'movie',
      year: '2001',
      rating: 70,
      baseScore: 0.72,
      cover: null,
      vec: [1.0, 0.85, 0.85, 0.75]
    };
    const moderateWar: TasteTvCandidate = {
      id: 11,
      title: 'Moderate Match',
      kind: 'movie',
      year: '1980',
      rating: 72,
      baseScore: 0.7,
      cover: null,
      vec: [0.8, 0.7, 0.7, 0.65]
    };

    const ranked = rankTasteTvPool([maxedWar, moderateWar], [0, 85, 85, 75], 'all', [0, 1, 2, 3]);
    expect(ranked[0]?.title).toBe('Moderate Match');
    // Still kept in the pool (soft penalty, not hard-filtered out)
    expect(ranked).toHaveLength(2);
    expect(ranked[1]?.title).toBe('Buffalo Soldiers');
    expect(ranked[1]!.matchPct).toBeLessThan(ranked[0]!.matchPct);

    // Blurb skips War when dialed to None (0), even though Buffalo Soldiers has 1.0 in War.
    expect(explainTasteTvMatch(maxedWar, dims, 'Beer Run', [0, 1, 2, 3], [0, 85, 85, 75])).toBe(
      'Lots of action and comedy. Close to Beer Run, the one you tuned from.'
    );
  });

  it('filters candidates by year range and formats year readouts', () => {
    expect(formatYearReadout([Y_MIN, Y_MAX])).toBe('ANY YEAR');
    expect(formatYearReadout([1990, Y_MAX])).toBe('1990 – NOW');
    expect(formatYearReadout([Y_MIN, 2010])).toBe('ANY – 2010');
    expect(formatYearReadout([2006, 2006])).toBe('2006 ONLY');

    const modern = rankTasteTvPool(SAMPLE_POOL.candidates, [85, 25, 80, 75, 65], 'all', undefined, [2000, 2020]);
    expect(modern.map(c => c.title)).toEqual(['Mass Effect 2']);

    const classic = rankTasteTvPool(SAMPLE_POOL.candidates, [85, 25, 80, 75, 65], 'all', undefined, [Y_MIN, 1980]);
    expect(classic.map(c => c.title)).toEqual(['Dune']);
  });

  it('selects balanced favourite seeds across games, movies, and books', () => {
    const lib = [
      {
        mediaId: 1,
        status: 'finished',
        rating: 5,
        favourited: true,
        addedAt: '2026-12-01',
        ratedAt: '2026-12-01',
        title: 'Red Rising',
        type: 'book',
        year: '2014',
        cover: null
      },
      {
        mediaId: 2,
        status: 'finished',
        rating: 5,
        favourited: true,
        addedAt: '2026-12-02',
        ratedAt: '2026-12-02',
        title: 'Dishonored 2',
        type: 'game',
        year: '2016',
        cover: null
      },
      {
        mediaId: 3,
        status: 'gave_up',
        rating: 2,
        favourited: false,
        addedAt: '2026-12-03',
        ratedAt: '2026-12-03',
        title: 'Skipped Movie',
        type: 'movie',
        year: '2020',
        cover: null
      }
    ] as unknown as LibraryItem[];

    expect(selectBalancedSeeds(lib, 5).map(s => s.title)).toEqual(['Dishonored 2', 'Red Rising']);
  });
});

describe('TasteTvPage', () => {
  beforeEach(() => {
    sessionStorage.clear();
    navigateMock.mockReset();
    shelveMock.mockReset().mockResolvedValue(undefined);
    removeMock.mockReset().mockResolvedValue(undefined);
    hydrateMock.mockReset().mockResolvedValue({});
    searchTasteTvSeedsMock.mockReset().mockResolvedValue([]);
    fetchLibraryMock.mockReset().mockResolvedValue([
      {
        mediaId: 101,
        status: 'finished',
        rating: 5,
        favourited: true,
        addedAt: '2026-12-10',
        ratedAt: '2026-12-10',
        title: 'Red Rising',
        type: 'book',
        year: '2014',
        cover: null
      }
    ]);
    fetchTasteTvPoolMock.mockReset().mockResolvedValue(SAMPLE_POOL);
  });

  it('tunes channels via band dial, knob keys, drawer latch, and Add to list', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <TasteTvPage />
        </MemoryRouter>
      );
    });

    expect(host.textContent).toContain('Dune');
    expect(host.textContent).toContain('MORE TUNING');
    expect(host.textContent).toContain('ANY YEAR');
    expect(host.textContent).toContain('POWER');

    // Next channel steps cleanly
    const nextBtn = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Next channel'))!;
    await act(async () => {
      nextBtn.click();
    });
    expect(host.textContent).toContain('Mass Effect 2');

    // Band dial FILMS has no movies in SAMPLE_POOL -> NO SIGNAL + Show all bands
    const filmsBtn = [...host.querySelectorAll('[role="radio"]')].find(b => b.textContent === 'FILMS') as HTMLButtonElement;
    await act(async () => {
      filmsBtn.click();
    });
    expect(host.textContent).toContain('NO SIGNAL');
    expect(host.textContent).toContain('Show all bands');

    // Narrow years via keyboard on Oldest year needle -> updates readout & persists, Widen years resets it
    const oldestNeedle = host.querySelector('[aria-label="Oldest year"]') as HTMLElement;
    await act(async () => {
      oldestNeedle.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
    });
    expect(host.textContent).toContain('1960 – NOW');

    const gamesBtn = [...host.querySelectorAll('[role="radio"]')].find(b => b.textContent === 'GAMES') as HTMLButtonElement;
    await act(async () => {
      gamesBtn.click();
    });
    expect(host.textContent).toContain('Mass Effect 2');

    const addBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Add to list')!;
    await act(async () => {
      addBtn.click();
    });
    expect(shelveMock).toHaveBeenCalledWith('user-1', 203, 'not_started');
    expect(host.textContent).toContain('On your list ✓');

    // Normal mode hides the extra-themes line until MORE TUNING (Advanced mode) is opened.
    expect(host.textContent).not.toContain('1 more theme:');

    // Open More tuning rocker (Advanced mode)
    const latchBtn = host.querySelector('.tv-rock') as HTMLButtonElement;
    await act(async () => {
      latchBtn.click();
    });
    expect(latchBtn.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('Swap any of them onto a dial from its label.');

    // Unmount and remount -> selected band (GAMES), drawer state, and year range persist.
    await act(async () => root.unmount());
    const remount = createRoot(host);
    await act(async () => {
      remount.render(
        <MemoryRouter>
          <TasteTvPage />
        </MemoryRouter>
      );
    });
    const gamesAfter = [...host.querySelectorAll('[role="radio"]')].find(b => b.textContent === 'GAMES');
    const latchAfter = host.querySelector('.tv-rock');
    expect(gamesAfter?.getAttribute('aria-checked')).toBe('true');
    expect(latchAfter?.getAttribute('aria-expanded')).toBe('true');
    expect(host.textContent).toContain('1960 – NOW');
    expect(host.textContent).toContain('Mass Effect 2');

    await act(async () => remount.unmount());
    host.remove();
  });

  it('cycles band-specific no-signal quotes without repeating and clears cleanly', async () => {
    const first = pickEmptyQuote('movie', null);
    const second = pickEmptyQuote('movie', first.index);
    expect(first.quote.media).toBe('movie');
    expect(second.quote.media).toBe('movie');
    expect(second.index).not.toBe(first.index);
    expect(TASTE_TV_QUOTES).toHaveLength(30);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <TasteTvPage />
        </MemoryRouter>
      );
    });

    const filmsBtn = [...host.querySelectorAll('[role="radio"]')].find(
      b => b.textContent === 'FILMS'
    ) as HTMLButtonElement;
    await act(async () => {
      filmsBtn.click();
    });

    expect(host.textContent).toContain('NO SIGNAL');
    const quoteEl = host.querySelector('.tv-q');
    expect(quoteEl?.textContent).toBeTruthy();
    const firstLine = quoteEl?.textContent;

    const anotherBtn = host.querySelector('.tv-qn') as HTMLButtonElement;
    await act(async () => {
      anotherBtn.click();
    });
    expect(host.querySelector('.tv-q')?.textContent).not.toBe(firstLine);

    await act(async () => root.unmount());
    host.remove();
  });
});
