// @vitest-environment jsdom
/**
 * Does the grid actually mount?
 *
 * react-grid-layout v1 reaches for `ReactDOM.findDOMNode`, which React 19 removed, so
 * it crashes on mount. v2 is a rewrite that does not — but "the package no longer
 * mentions findDOMNode" is a grep, not a guarantee. This renders the real grid with
 * the real library against the real React and checks it comes up.
 *
 * It also covers the wiring the pure tests cannot: that every widget body survives
 * being handed an empty shelf, and that edit mode makes the tile chrome appear.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { COLS, GAP, KINDS, NAMES, defaultLayout } from './layout';
import type { Widget } from './layout';

// jsdom has neither, and both are read during the first render.
beforeAll(() => {
  // without it React warns on every act() and may not flush effects
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.matchMedia ??= (query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
  // the grid measures its container; jsdom reports every box as zero
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1200 });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 1200 });
  HTMLElement.prototype.scrollIntoView = () => {};
});

const saved = vi.fn();

vi.mock('@/features/left/data', async () => ({
  ...(await vi.importActual<object>('@/features/left/data')),
  useFriends: () => [],
  useLeft: () => ({ inbox: [], sent: [], waiting: [], kept: [], mineOf: () => undefined, failed: false, retry: async () => {} })
}));
vi.mock('./data', () => ({
  // nothing kept between tests: each one starts from the loadLayout mock below
  cachedLayout: vi.fn(() => null),
  cachedThemes: () => null,
  cachedFriends: () => null,
  // nothing remembered either: a test's fetch mock is the only answer there is
  cachedRemote: () => null,
  takesKey: (media: string) => `takes:${media}`,
  twinsKey: (media: string) => `twins:${media}`,
  picksKey: (id: number, media: string) => `picks:${id}:${media}`,
  skippedKey: (userId: string) => `skipped:${userId}`,
  clearWidgetCache: () => {},
  forgetCommunity: () => {},
  loadLayout: vi.fn(async () => defaultLayout()),
  saveLayout: vi.fn(async (...args: unknown[]) => void saved(...args)),
  fetchBlurbs: vi.fn(async () => ({})),
  fetchThemes: vi.fn(async () => new Map([[1, ['Stealth', 'Sci-fi']]])),
  fetchFriendFeed: vi.fn(async () => []),
  // the three that ask the server about other people: empty unless a test says so
  fetchHotTakes: vi.fn(async () => []),
  fetchPicks: vi.fn(async () => []),
  hydratePicksCovers: vi.fn(async () => ({})),
  fetchTwins: vi.fn(async () => []),
  fetchSkipped: vi.fn(async () => new Set<number>()),
  skipRating: vi.fn(async () => {}),
  bingoKey: (userId: string, month: string) => `bingo:${userId}:${month}`,
  fetchBingoCard: vi.fn(async () => null),
  saveBingoCard: vi.fn(async (_userId: string, _month: string, themes: string[]) => themes),
  fetchCanonicalThemes: vi.fn(async () => [
    'Action & Adventure', 'Stealth', 'Drama', 'Science Fiction',
    'Mystery', 'Fantasy', 'Comedy', 'Horror',
    'Thriller', 'Romance', 'Historical', 'Crime & Heist',
    'Survival', 'Dystopian', 'Dark Fantasy', 'Revenge'
  ]),
  fetchBingoPick: vi.fn(async () => ({
    mediaId: 901,
    title: 'Thief II: The Metal Age',
    type: 'game' as const,
    cover: null,
    year: '2000',
    rating: 89
  }))
}));

vi.mock('@/features/discover/api', () => ({
  fetchTasteTvPool: vi.fn(async () => ({
    seed: {
      id: 1,
      title: 'Dishonored',
      kind: 'game',
      year: '2012',
      cover: null,
      dims: [
        { id: 1, name: 'Stealth', start: 95 },
        { id: 2, name: 'Action & Adventure', start: 90 },
        { id: 3, name: 'Steampunk', start: 85 },
        { id: 4, name: 'Drama', start: 40 }
      ]
    },
    candidates: [
      {
        id: 77,
        title: 'Thief II: The Metal Age',
        kind: 'game',
        year: '2000',
        cover: null,
        rating: 89,
        baseScore: 0.91,
        vec: [0.95, 0.9, 0.85, 0.4]
      }
    ]
  }))
}));

// api.ts boots a Supabase client at import time, which needs a browser it does not
// have here. The grid only uses these four.
vi.mock('@/features/library/api', () => ({
  STATUS: {
    notStarted: 'not_started', shelved: 'shelved', inProgress: 'in_progress',
    finished: 'finished', gaveUp: 'gave_up'
  },
  errText: (_e: unknown, fallback: string) => fallback,
  statusLabel: () => 'Want to play',
  libraryOwner: () => 'me',
  // what the shelf holds right now: the backlog buttons ask it before writing
  cachedLibrary: vi.fn(() => []),
  onLibraryChange: vi.fn(() => () => {}),
  removeFromLibrary: vi.fn(async () => {}),
  setShelfState: vi.fn(async () => {})
}));

const { default: WidgetGrid } = await import('./WidgetGrid');

let host: HTMLDivElement;
let root: Root;

const mount = async (node: React.ReactNode) => {
  await act(async () => {
    root.render(<MemoryRouter>{node}</MemoryRouter>);
  });
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  saved.mockClear();
});

const grid = (over: Partial<React.ComponentProps<typeof WidgetGrid>> = {}) => (
  <WidgetGrid items={[]} userId="me" editing={false} onEditing={() => {}} {...over} />
);

describe('mounting', () => {
  it('comes up without reaching for findDOMNode', async () => {
    // the whole reason this file exists
    await mount(grid());
    expect(host.querySelector('.react-grid-layout')).not.toBeNull();
  });

  it('asks for nothing until it knows who is asking', async () => {
    // the bug: uid is '' for the moment before auth answers, and on a reload the page
    // is already on screen by then. Postgres rejects '' as a uuid, so both fetches
    // failed and the home came up with two red banners and the default layout.
    const { loadLayout, fetchFriendFeed } = await import('./data');
    vi.mocked(loadLayout).mockClear();
    vi.mocked(fetchFriendFeed).mockClear();
    await mount(grid({ userId: '' }));
    expect(loadLayout).not.toHaveBeenCalled();
    expect(fetchFriendFeed).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('Could not load');
  });

  it('has its measured container in the DOM before the layout arrives', async () => {
    // the bug: while the layout loaded this returned a bare spinner, so RGL's
    // useContainerWidth — which observes the container in a mount effect whose
    // dependencies never change again — found nothing to measure and kept its 1280px
    // fallback for the life of the page. Twelve columns across 1280px in a 1240px
    // container made every tile ~3% too wide, visible only at the right-hand edge.
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockReturnValueOnce(new Promise(() => {}) as never);
    await mount(grid());

    const waiting = host.querySelector('[aria-busy="true"]');
    expect(waiting).not.toBeNull();
    expect(waiting!.parentElement!.className).toContain('relative');
  });

  it('renders one tile per widget in the default layout', async () => {
    await mount(grid());
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(defaultLayout().length);
  });

  it('places each tile where the layout says', async () => {
    await mount(grid());
    for (const w of defaultLayout()) {
      expect(host.querySelector(`[data-tile="${w.kind}"]`), w.kind).not.toBeNull();
    }
  });
});

describe('coming back to a home that was already loaded', () => {
  it('paints the remembered arrangement rather than waiting for the fetch', async () => {
    // pressing back remounts the grid; asking the database before drawing anything
    // made that a blank page every time
    const { cachedLayout, loadLayout } = await import('./data');
    vi.mocked(cachedLayout).mockReturnValueOnce(defaultLayout() as never);
    vi.mocked(loadLayout).mockReturnValueOnce(new Promise(() => {})); // never lands

    await mount(grid());
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(defaultLayout().length);
  });

  it('shows nothing but a placeholder when there is nothing remembered', async () => {
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockReturnValueOnce(new Promise(() => {}));

    await mount(grid());
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(0);
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});

describe('every widget body', () => {
  it('survives an empty shelf, whatever size it is given', async () => {
    // one tile of each kind at once: a crash in any body fails the render outright
    const all: Widget[] = KINDS.map((kind, i) => ({ kind, x: 0, y: i, w: 12, h: 2, media: 'all' }));
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce(all);

    await mount(grid());
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(KINDS.length);
    // and each one said something rather than rendering a blank box
    expect(host.textContent).toContain('Your home starts here');
    expect(host.textContent).toContain('Your ratings');
  });

  it('shows its own empty state rather than nothing at all', async () => {
    const all: Widget[] = KINDS.map((kind, i) => ({ kind, x: 0, y: i, w: 12, h: 2, media: 'all' }));
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce(all);

    await mount(grid());
    expect(host.textContent).toContain('Your home starts here');
    expect(host.textContent).toContain('No favourites yet');
    expect(host.textContent).toContain('Follow someone and what they log turns up here.');
    // each empty state hands over a next step rather than a dead end
    const labels = [...host.querySelectorAll('button')].map(b => b.textContent ?? '');
    expect(labels).toEqual(expect.arrayContaining(['Find friends', 'Log something', 'Add something']));
  });
});

describe('edit mode', () => {
  it('offers the Edit home button when idle, and no remove buttons', async () => {
    await mount(grid());
    expect(host.textContent).toContain('Edit home');
    expect(host.querySelector('[aria-label^="Remove "]')).toBeNull();
  });

  it('shows a remove button on every tile, and the toolbar, once editing', async () => {
    await mount(grid({ editing: true }));
    expect(host.querySelectorAll('[aria-label^="Remove "]')).toHaveLength(defaultLayout().length);
    expect(host.textContent).toContain('Done');
    expect(host.textContent).toContain('Reset');
    expect(host.textContent).not.toContain('Edit home');
  });

  it('opens the widget list on a click, not on hover', async () => {
    await mount(grid({ editing: true }));
    const plus = host.querySelector('[aria-label="Add widgets"]')!;
    const peek = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Add more widgets'))!;

    // shut until asked: hovering the bottom of the screen on the way to the dock
    // should not throw a panel up
    expect(peek.hasAttribute('inert')).toBe(true);
    expect(plus.getAttribute('aria-expanded')).toBe('false');

    await click(plus);
    expect(peek.hasAttribute('inert')).toBe(false);
    expect(host.querySelector('[aria-label="Hide widget list"]')).not.toBeNull();
  });

  it('opens the full sheet from the peek, and the sheet is inert until then', async () => {
    await mount(grid({ editing: true }));
    const sheet = host.querySelector('[role="dialog"][aria-label="Add widgets"]')!;
    // mounted so it can slide, but inert, so the keyboard cannot land in it
    expect(sheet.hasAttribute('inert')).toBe(true);
    // and none of the ten live widget previews are being rendered behind it
    expect(sheet.querySelector('[role="radiogroup"]')).toBeNull();

    await openSheet();
    expect(host.querySelector('[role="dialog"]')!.hasAttribute('inert')).toBe(false);
    expect(host.querySelectorAll('[role="dialog"] [role="radiogroup"]').length).toBeGreaterThan(0);
    // and the peek steps aside rather than sitting behind the sheet
    expect(host.querySelector('[aria-label="Add widgets"]')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('only offers widgets that are not already placed', async () => {
    await mount(grid({ editing: true }));
    await openSheet();
    const sheet = host.querySelector('[role="dialog"]')!;
    const placed = defaultLayout().map(w => w.kind);
    for (const kind of KINDS) {
      const offered = sheet.textContent!.includes(NAMES[kind]);
      expect(offered, NAMES[kind]).toBe(!placed.includes(kind));
    }
  });

  it('hides the resize handles until editing', async () => {
    // RGL renders them either way, and ours are drawn rather than invisible-until-
    // hover: unscoped, every tile on the ordinary home page wore white corner brackets
    await mount(grid());
    expect(host.querySelector('.ra-editing')).toBeNull();

    await mount(grid({ editing: true }));
    expect(host.querySelector('.ra-editing')).not.toBeNull();
    expect(host.querySelectorAll('.react-resizable-handle')).toHaveLength(defaultLayout().length * 4);
  });

  it('makes tiles reachable by keyboard', async () => {
    await mount(grid({ editing: true }));
    const tile = host.querySelector('[data-tile]') as HTMLElement;
    expect(tile.tabIndex).toBe(0);
  });

  it('leaves the tiles out of the tab order when not editing', async () => {
    await mount(grid());
    const tile = host.querySelector('[data-tile]') as HTMLElement;
    expect(tile.tabIndex).toBe(-1);
  });
});

describe('a broken layout', () => {
  it('falls back to the default and says so, rather than rendering nothing', async () => {
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockRejectedValueOnce(new Error('column does not exist'));

    await mount(grid());
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(defaultLayout().length);
    expect(host.textContent).toContain('Could not load your home layout');
  });
});

describe('saving', () => {
  it('does not write the layout straight back on first load', async () => {
    // RGL fires onLayoutChange on mount; writing there would hit the database on
    // every visit to the home page and for no reason at all
    await mount(grid());
    await act(async () => {
      await new Promise(r => setTimeout(r, 900));
    });
    expect(saved).not.toHaveBeenCalled();
  });
});

// ============================================================ with a real shelf

/** Enough of a LibraryItem for the widgets; the grid passes the list straight down. */
const shelf = (over: Record<string, unknown> = {}) => ({
  mediaId: 1, externalId: null, title: 'Dishonored 2', type: 'game', cover: null,
  year: '2016', status: 'in_progress', favourited: false, rating: 0,
  addedAt: '2026-11-01T12:00:00Z', finishedAt: null, finishedPrecision: null,
  releaseDate: null, search: '', ratedAt: null, ...over
}) as never;

const click = async (el: Element | null) => {
  expect(el).not.toBeNull();
  await act(async () => void (el as HTMLElement).click());
};

/** The day panel shrinks before it unmounts, so closing it is not done on the click. */
const shutOut = async () => {
  await act(async () => {
    await new Promise(r => setTimeout(r, 500));
  });
};

const press = async (el: Element, key: string, shiftKey = false) => {
  await act(async () => {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
  });
};

/** A sheet card, by the size group it holds — the card itself is the drag handle. */
const cardFor = (kind: 'because' | 'streak' | 'friends' | 'spin' | 'nudge' | 'year') => {
  const label = { because: 'Because you liked…', streak: 'Activity', friends: 'Friends', spin: 'Can’t pick?', nudge: 'Backlog check', year: 'Year so far' }[kind];
  return [...host.querySelectorAll('[role="dialog"] [role="button"]')].find(
    c => c.querySelector(`[aria-label="${label} size"]`)
  )!;
};

/** The plus opens the peek; the peek opens the sheet. */
const plus = () => host.querySelector('button[aria-label="Add widgets"]');

const openSheet = async () => {
  await click(plus());
  await click([...host.querySelectorAll('button')].find(b => b.textContent?.includes('Add more widgets'))!);
};

const only = async (kind: string, w = 12, h = 2) => {
  const { loadLayout } = await import('./data');
  vi.mocked(loadLayout).mockResolvedValueOnce([{ kind, x: 0, y: 0, w, h, media: 'all' }] as never);
};

describe('widgets against real data', () => {
  it('Continue shows what is in progress and counts it', async () => {
    await only('continue');
    await mount(grid({
      items: [
        shelf({ mediaId: 1, title: 'Dishonored 2' }),
        shelf({ mediaId: 2, title: 'Darkwood', type: 'book' })
      ]
    }));
    expect(host.textContent).toContain('Dishonored 2');
    expect(host.textContent).toContain('Playing'); // a game is played, not watched
    // one open, the other a spine beside it
    expect(host.querySelector('[aria-label="Open Dishonored 2"]')).not.toBeNull();
    expect(host.querySelectorAll('[aria-label^="Show "]')).toHaveLength(1);
  });

  it('Continue opens the spine that is clicked', async () => {
    await only('continue');
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'First' }), shelf({ mediaId: 2, title: 'Second' })]
    }));
    await click(host.querySelector('[aria-label="Show Second"]'));
    expect(host.querySelector('[aria-label="Open Second"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="Show First"]')).not.toBeNull();
  });

  it('Continue turns to the ones that did not fit, and back round', async () => {
    await only('continue', 6, 1); // room for four
    await mount(grid({ items: [1, 2, 3, 4, 5].map(n => shelf({ mediaId: n, title: `T${n}` })) }));
    const more = () => click(host.querySelector('[aria-label$="more in progress"]'));
    await more();
    expect(host.querySelector('[aria-label="Open T5"]')).not.toBeNull();
    await more();
    expect(host.querySelector('[aria-label="Open T1"]')).not.toBeNull();
  });

  const markFinished = async (label = 'Mark finished') =>
    await click([...host.querySelectorAll('button')].find(b => b.textContent === label)!);
  const step = () => host.querySelector('[role="dialog"][aria-label^="Rate"]');
  const star = (n: number) =>
    step()!.querySelector(`[aria-label="Rate ${n} of 5"]`) as HTMLButtonElement;

  it('asks how it was before it writes anything', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood' })] }));

    await markFinished();
    expect(step()).not.toBeNull();
    expect(step()!.textContent).toContain('How was Darkwood?');
    expect(setShelfState).not.toHaveBeenCalled(); // nothing saved yet
  });

  it('starts the keyboard on a whole star, not a half of one', async () => {
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood', rating: 0 })] }));
    await markFinished();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rate 1 of 5');
    // and nothing is previewed until the pointer says so
    expect(step()!.querySelector('[aria-live="polite"]')!.textContent).toBe('Tap to rate');
  });

  it('opens on the rating it already has', async () => {
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood', rating: 4 })] }));
    await markFinished();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Rate 4 of 5');
    expect(step()!.querySelector('[aria-live="polite"]')!.textContent).toBe('Really liked it');
  });

  it('Continue finishes and rates in one write, not two', async () => {
    // two writes is a window where a crash leaves a finished thing with no rating
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood' })] }));

    await markFinished();
    await click(star(4));
    expect(setShelfState).toHaveBeenCalledTimes(1);
    expect(setShelfState).toHaveBeenCalledWith(
      'me', 7, expect.objectContaining({ status: 'finished', rating: 4 })
    );
    expect(step()).toBeNull();
    expect(host.textContent).toContain('Darkwood · finished · ★ 4');
  });

  it('skips the rating without touching one that was already there', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood', rating: 3 })] }));

    await markFinished();
    await click([...step()!.querySelectorAll('button')].find(b => b.textContent === 'Skip rating')!);
    const patch = (setShelfState as Mock).mock.calls[0][2];
    expect(patch.status).toBe('finished');
    expect('rating' in patch).toBe(false); // left alone, not cleared
    expect(host.textContent).toContain('Darkwood · finished');
    expect(host.textContent).not.toContain('★');
  });

  it('backs out of the rating step without writing', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood' })] }));

    await markFinished();
    await click([...step()!.querySelectorAll('button')].find(b => b.textContent === 'Back')!);
    expect(step()).toBeNull();
    expect(setShelfState).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Darkwood'); // still on the same slide

    // and Escape is the same way out
    await markFinished();
    await press(host.querySelector('[data-tile="continue"]')!, 'Escape');
    expect(step()).toBeNull();
    expect(setShelfState).not.toHaveBeenCalled();
  });

  it('puts the old rating back when a finish is undone', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood', rating: 3 })] }));

    await markFinished();
    await click(star(5));
    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Undo')!);
    expect(setShelfState).toHaveBeenLastCalledWith(
      'me', 7, expect.objectContaining({ status: 'in_progress', rating: 3 })
    );
  });

  it('clears the rating on undo when there was none before', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood', rating: 0 })] }));

    await markFinished();
    await click(star(5));
    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Undo')!);
    expect(setShelfState).toHaveBeenLastCalledWith(
      'me', 7, expect.objectContaining({ status: 'in_progress', rating: null })
    );
  });

  it('puts the old rating back with its old date, not today', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    const march = '2026-03-04T12:00:00.000Z';
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood', rating: 3, ratedAt: march })] }));

    await markFinished();
    await click(star(5));
    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Undo')!);
    expect(setShelfState).toHaveBeenLastCalledWith(
      'me', 7, expect.objectContaining({ status: 'in_progress', rating: 3, ratedAt: march })
    );
  });

  it('leaves the rating out of the undo when the rating was skipped', async () => {
    // it never moved, so writing it back would only re-date it
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood', rating: 3 })] }));

    await markFinished();
    await click([...step()!.querySelectorAll('button')].find(b => b.textContent === 'Skip rating')!);
    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Undo')!);
    const patch = (setShelfState as Mock).mock.lastCall![2];
    expect(patch.status).toBe('in_progress');
    expect('rating' in patch).toBe(false);
  });

  it('says a failed finish failed, instead of offering to undo it', async () => {
    const { setShelfState } = await import('@/features/library/api');
    (setShelfState as Mock).mockRejectedValueOnce(new Error('offline'));
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood' })] }));

    await markFinished();
    await click(star(5));
    expect(host.textContent).toContain('Could not save that.');
    expect([...host.querySelectorAll('button')].find(b => b.textContent === 'Undo')).toBeUndefined();
  });

  it('keeps the undo reachable when the last in-progress item is finished', async () => {
    // the empty state replaces the carousel, and the toast lives inside the carousel
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood' })] }));

    await markFinished();
    await click(star(4));
    // what really follows: the shelf cache updates and the item leaves the carousel.
    // Same tree, new props, so the widget keeps the undo it is holding.
    await mount(grid({ items: [] }));
    expect(host.textContent).toContain('Your home starts here');
    expect(host.textContent).toContain('Undo last');
  });

  it('Activity says there is no streak rather than “0-day streak”', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [] }));
    expect(host.textContent).toContain('No streak yet');
    expect(host.textContent).not.toContain('0 day streak');
  });

  it('Activity counts a run of days up to today', async () => {
    const d = (back: number) => {
      const t = new Date();
      t.setHours(12, 0, 0, 0);
      t.setDate(t.getDate() - back);
      return t.toISOString();
    };
    await only('streak', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, addedAt: d(0) }), shelf({ mediaId: 2, addedAt: d(1) })]
    }));
    expect(host.textContent).toContain('2 day streak');
  });

  it('Year counts what was finished this year, by type', async () => {
    const thisYear = `${new Date().getFullYear()}-03-04T12:00:00Z`;
    await only('year', 4, 2);
    await mount(grid({
      items: [
        shelf({ mediaId: 1, status: 'finished', finishedAt: thisYear }),
        shelf({ mediaId: 2, status: 'finished', finishedAt: thisYear, type: 'book' }),
        shelf({ mediaId: 3, status: 'finished', finishedAt: '2019-03-04T12:00:00Z' })
      ]
    }));
    const text = host.textContent!;
    expect(text).toContain('2finished');     // the big number, not three
    expect(text).toContain('1 game');
    expect(text).toContain('1 book');
    expect(text).toContain('0 movies');
  });

  it('Ratings averages the rated and ignores the rest', async () => {
    await only('ratings', 6, 2);
    await mount(grid({
      items: [
        shelf({ mediaId: 1, rating: 5 }),
        shelf({ mediaId: 2, rating: 3 }),
        shelf({ mediaId: 3, rating: 0 }) // unrated is not a zero
      ]
    }));
    expect(host.textContent).toContain('4.0');
  });

  it('Favourites lists only what is hearted', async () => {
    await only('favs');
    await mount(grid({
      items: [
        shelf({ mediaId: 1, title: 'Kept', favourited: true }),
        shelf({ mediaId: 2, title: 'Ignored' })
      ]
    }));
    expect(host.querySelectorAll('[aria-label^="Open "]')).toHaveLength(1);
    expect(host.querySelector('[aria-label="Open Kept"]')).not.toBeNull();
  });

  it('Taste names the themes behind the shelf', async () => {
    await only('taste');
    await mount(grid({ items: [shelf({ mediaId: 1, rating: 5 })] }));
    // the mocked fetchThemes gives media 1 Stealth and Sci-fi; one item scores both
    // the same, so they come back alphabetically rather than in insertion order
    expect(host.textContent).toContain('Stealth');
    expect(host.textContent).toContain('You love sci-fi and stealth.');
  });

  it('Backlog check offers an old shelved item, and dropping it gives up', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('nudge', 8, 1);
    await mount(grid({
      items: [shelf({ mediaId: 4, title: 'Far Cry 3', status: 'shelved', addedAt: '2020-01-01T12:00:00Z' })]
    }));
    expect(host.textContent).toContain('Far Cry 3');

    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Drop')!);
    expect(setShelfState).toHaveBeenCalledWith('me', 4, { status: 'gave_up' });
    expect(host.textContent).toContain('List sorted.');
    expect(host.textContent).toContain('0 kept, 1 dropped.');
  });

  it('Can’t pick draws from the backlog and starts what it picked', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('spin', 6, 2);
    await mount(grid({ items: [shelf({ mediaId: 9, title: 'MGSV', status: 'not_started' })] }));
    expect(host.textContent).toContain('MGSV');

    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Start it')!);
    expect(setShelfState).toHaveBeenCalledWith('me', 9, { status: 'in_progress' });
    expect(host.textContent).toContain('Playing now. Good pick.');
  });

  it('Can’t pick spins, and lands on something else from the backlog', async () => {
    await only('spin', 6, 1);
    await mount(grid({ items: [
      shelf({ mediaId: 9, title: 'MGSV', status: 'not_started' }),
      shelf({ mediaId: 10, title: 'Tunic', status: 'not_started' })
    ] }));
    const button = (t: string) => [...host.querySelectorAll('button')].find(b => b.textContent === t) as HTMLButtonElement;
    vi.useFakeTimers();
    try {
      await click(button('Spin'));
      expect(host.textContent).toContain('Spinning…');
      expect(host.querySelector('.reel')!.children).toHaveLength(13);
      // nothing to start while it is still going round
      expect(button('Start it').disabled).toBe(true);
      await act(async () => void vi.advanceTimersByTime(1700));
    } finally {
      vi.useRealTimers();
    }
    expect(host.querySelector('.reel')).toBeNull();
    expect(host.textContent).toContain('Tunic');
  });

  it('Year opens a month, and hands the keyboard back to its column', async () => {
    await only('year', 4, 2);
    const y = new Date().getFullYear();
    await mount(grid({ items: [shelf({ mediaId: 1, title: 'Tunic', status: 'finished', finishedAt: `${y}-01-05T12:00:00Z` })] }));
    const col = host.querySelector('[data-tile="year"] [role="button"]') as HTMLElement;
    await click(col);
    const panel = host.querySelector('[role="dialog"]')!;
    expect(panel.textContent).toContain('Tunic');
    await press(panel, 'Escape');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(col);
  });

  it('Favourites drops a title when its heart is pressed', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('favs', 8, 1);
    await mount(grid({ items: [shelf({ mediaId: 9, title: 'MGSV', favourited: true })] }));
    await click(host.querySelector('[aria-label="Remove MGSV from favourites"]'));
    expect(setShelfState).toHaveBeenCalledWith('me', 9, { favourited: false });
  });
});

describe('the media filter', () => {
  const twoKinds = [
    shelf({ mediaId: 1, title: 'A Game' }),
    shelf({ mediaId: 2, title: 'A Book', type: 'book' })
  ];

  const openFilter = async () => {
    await click(host.querySelector('[aria-label^="Filter: "]'));
  };

  it('appears on every widget but Taste TV, Left for you and an On the go with nothing in it', async () => {
    await mount(grid());
    expect(host.querySelectorAll('[aria-label^="Filter: "]')).toHaveLength(defaultLayout().length - 3);
  });

  it('narrows the widget to one medium', async () => {
    await only('continue');
    await mount(grid({ items: twoKinds }));
    expect(host.querySelectorAll('[aria-label^="Show "]')).toHaveLength(1);

    await openFilter();
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent?.includes('Books'))!);
    // one left, so no spine stands beside it
    expect(host.querySelectorAll('[aria-label^="Show "]')).toHaveLength(0);
    expect(host.textContent).toContain('A Book');
  });

  it('says so rather than going blank when the filter empties it', async () => {
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 1, type: 'game' })] }));
    await openFilter();
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent?.includes('Movies'))!);
    expect(host.textContent).toContain('No movies in progress');
  });

  it('is saved, so it is still there next visit', async () => {
    await only('otd', 4, 1);
    await mount(grid({ items: twoKinds }));
    await openFilter();
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent?.includes('Books'))!);

    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved).toHaveBeenCalledWith('me', [expect.objectContaining({ kind: 'otd', media: 'book' })]);
  });
});

describe('rearranging', () => {
  it('removes a tile and saves, with no toast to dismiss', async () => {
    await mount(grid({ editing: true }));
    const before = defaultLayout().length;

    await click(host.querySelector('[aria-label="Remove Your ratings"]'));
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(before - 1);
    expect(host.textContent).not.toContain('Your ratings removed');

    // nothing is lost: it goes straight back into the sheet to be dragged out again
    await openSheet();
    expect(host.querySelector('[role="dialog"]')!.textContent).toContain('Your ratings');
  });

  it('saves the removal rather than waiting on an undo window', async () => {
    await mount(grid({ editing: true }));
    await click(host.querySelector('[aria-label="Remove Your ratings"]'));
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved.mock.calls.at(-1)![1]).not.toContainEqual(expect.objectContaining({ kind: 'ratings' }));
  });

  it('adds a widget from the sheet at its default size', async () => {
    await mount(grid({ editing: true }));
    expect(host.querySelector('[data-tile="because"]')).toBeNull();

    await openSheet();
    // Enter on the card is the keyboard route now the Add button is gone
    await press(cardFor('because'), 'Enter');

    expect(host.querySelector('[data-tile="because"]')).not.toBeNull();
    // and it is gone from the sheet, because it is on the home now
    await openSheet();
    expect(host.querySelector('[role="dialog"]')!.textContent).not.toContain('Because you liked');
  });

  it('pre-selects a widget’s default size, not the smallest it allows', async () => {
    // Backlog check goes from 3 to 8 wide and defaults to 4x1; sizeOptions is ordered by area, so
    // the first button is 3x1 and taking it would place every widget undersized
    await mount(grid({ editing: true }));
    await openSheet();
    const sizes = host.querySelector('[aria-label="Backlog check size"]')!;
    const on = [...sizes.querySelectorAll('[role="radio"]')].find(b => b.getAttribute('aria-checked') === 'true');
    expect(on!.textContent).toBe('4×1');

    await press(cardFor('because'), 'Enter');
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved.mock.calls.at(-1)![1])
      .toContainEqual(expect.objectContaining({ kind: 'because', w: 8, h: 2 }));
  });

  it('moves a focused tile with the arrow keys and announces it', async () => {
    await mount(grid({ editing: true }));
    const tile = host.querySelector('[data-tile="continue"]')!;

    await press(tile, 'ArrowRight');
    expect(host.querySelector('p.sr-only[aria-live="polite"]')!.textContent)
      .toBe('On the go moved to column 2, row 1');
  });

  it('resizes with shift and the arrows, stopping at the widget’s limit', async () => {
    await only('otd', 6, 1); // otd maxes out at 6 wide
    await mount(grid({ editing: true, items: [] }));
    const tile = host.querySelector('[data-tile="otd"]')!;

    await press(tile, 'ArrowRight', true);
    expect(host.querySelector('p.sr-only[aria-live="polite"]')!.textContent)
      .toBe('On this day resized to 6 by 1, Half');
  });

  it('never lets the keyboard push a tile off the grid', async () => {
    await only('otd', 4, 1);
    await mount(grid({ editing: true, items: [] }));
    const tile = host.querySelector('[data-tile="otd"]')!;

    for (let i = 0; i < 20; i++) await press(tile, 'ArrowRight');
    // 12 columns, 4 wide: the furthest left edge is column 9
    expect(host.querySelector('p.sr-only[aria-live="polite"]')!.textContent)
      .toBe('On this day moved to column 9, row 1');
  });

  it('puts the default arrangement back', async () => {
    await only('otd', 4, 1);
    await mount(grid({ editing: true }));
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(1);

    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Reset')!);
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(defaultLayout().length);
  });

  it('still saves a change the user walks away from mid-debounce', async () => {
    // drag a tile, click the dock, gone before the 600ms is up
    await mount(grid({ editing: true }));
    await press(host.querySelector('[data-tile="continue"]')!, 'ArrowRight');
    expect(saved).not.toHaveBeenCalled();

    await act(async () => root.unmount());
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved.mock.calls[0][1]).toContainEqual(expect.objectContaining({ kind: 'continue', x: 1 }));

    // the afterEach unmount has to stay safe to call twice
    root = createRoot(host);
  });

  it('writes the arrangement once the dust settles, not on every keystroke', async () => {
    await mount(grid({ editing: true }));
    const tile = host.querySelector('[data-tile="continue"]')!;

    await press(tile, 'ArrowRight');
    await press(tile, 'ArrowRight');
    await press(tile, 'ArrowRight');
    expect(saved).not.toHaveBeenCalled(); // still inside the debounce

    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved.mock.calls[0][1]).toContainEqual(expect.objectContaining({ kind: 'continue', x: 3 }));
  });
});

// ================================================== the underlay lines up exactly

/** Pixel box of an element, from the inline styles RGL and the underlay both set. */
const box = (el: Element) => {
  const s = (el as HTMLElement).style;
  const n = (v: string) => Math.round(parseFloat(v) || 0);
  // RGL positions items with a transform; the underlay cells use left/top
  const m = /translate\((-?[\d.]+)px(?:,\s*(-?[\d.]+)px)?\)/.exec(s.transform);
  const left = m ? n(m[1]) : n(s.left);
  const top = m ? n(m[2] ?? '0') : n(s.top);
  return { left, top, width: n(s.width), height: n(s.height) };
};

describe('the dashed underlay', () => {
  const cellAt = (x: number, y: number) =>
    [...host.querySelectorAll('[data-cell]')].map(box).sort((a, b) =>
      a.top - b.top || a.left - b.left
    )[y * 12 + x];

  it('is only drawn while editing', async () => {
    await mount(grid());
    expect(host.querySelectorAll('[data-cell]')).toHaveLength(0);
  });

  it('draws twelve columns and one spare row under the tiles', async () => {
    await only('otd', 4, 1);
    await mount(grid({ editing: true }));
    // one row of layout plus one to drop into. Six spare rows was a screenful of
    // empty page to scroll through holding a widget; none at all left a full home
    // with nowhere to put anything.
    expect(host.querySelectorAll('[data-cell]')).toHaveLength(12 * 2);
  });

  it('still gives an empty home somewhere to aim', async () => {
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce([] as never);
    await mount(grid({ editing: true }));
    // nothing to take its height from, so this is the one home that gets rows of
    // its own — without them the first widget has nothing to be dropped onto
    expect(host.querySelectorAll('[data-cell]')).toHaveLength(12 * 6);
    expect((host.querySelector('[class*="relative"]') as HTMLElement).style.paddingBottom)
      .toBe(`${6 * (180 + 18)}px`);
  });

  it('puts every cell exactly where a tile of that size would go', async () => {
    // the bug: a CSS grid of twelve 1fr columns and RGL's rounded, sibling-snapped
    // arithmetic disagree by a pixel or so per column, which shows plainly when a
    // dashed cell is meant to sit directly behind a dashed tile
    await mount(grid({ editing: true }));

    for (const w of defaultLayout()) {
      const tile = box(host.querySelector(`[data-tile="${w.kind}"]`)!);
      const topLeft = cellAt(w.x, w.y);
      const bottomRight = cellAt(w.x + w.w - 1, w.y + w.h - 1);

      expect(topLeft.left, `${w.kind} left`).toBe(tile.left);
      expect(topLeft.top, `${w.kind} top`).toBe(tile.top);
      expect(bottomRight.left + bottomRight.width, `${w.kind} right`).toBe(tile.left + tile.width);
      expect(bottomRight.top + bottomRight.height, `${w.kind} bottom`).toBe(tile.top + tile.height);
    }
  });

  it('leaves exactly one gap between neighbouring cells', async () => {
    // the default home, so there is a row below to measure down to
    await mount(grid({ editing: true }));
    const a = cellAt(0, 0);
    const b = cellAt(1, 0);
    expect(b.left - (a.left + a.width)).toBe(GAP);
    expect(cellAt(0, 1).top - (a.top + a.height)).toBe(GAP);
  });
});

// ======================================================== the two new dropdowns

describe('the backlog window', () => {
  const sat = (days: number) => {
    const t = new Date();
    t.setHours(12, 0, 0, 0);
    t.setDate(t.getDate() - days);
    return t.toISOString();
  };

  const pick = async (label: string) => {
    await click(host.querySelector('[aria-label^="Sitting for"]'));
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent?.includes(label))!);
  };

  it('starts at half a year', async () => {
    await only('nudge', 8, 1);
    await mount(grid({ items: [] }));
    expect(host.querySelector('[aria-label="Sitting for: Half a year"]')).not.toBeNull();
  });

  it('only nags about things older than the window', async () => {
    await only('nudge', 8, 1);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Recent', status: 'shelved', addedAt: sat(60) })]
    }));
    // 60 days is not half a year
    expect(host.textContent).toContain('Nothing has been sitting there half a year');

    await pick('A month');
    expect(host.textContent).toContain('Recent');
    expect(host.textContent).toMatch(/Since \w+ \d{4}/);
  });

  it('is saved like the media filter', async () => {
    await only('nudge', 8, 1);
    await mount(grid({ items: [] }));
    await pick('A week');
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved).toHaveBeenCalledWith('me', [expect.objectContaining({ kind: 'nudge', age: 'week' })]);
  });

  it('starts the run over when the window changes', async () => {
    await only('nudge', 8, 1);
    await mount(grid({
      items: [
        shelf({ mediaId: 1, title: 'Old', status: 'shelved', addedAt: sat(400) }),
        shelf({ mediaId: 2, title: 'Newer', status: 'shelved', addedAt: sat(60) })
      ]
    }));
    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Keep')!);
    expect(host.textContent).toContain('List sorted.');

    // widening brings back things already judged, so the counter has to reset
    await pick('A month');
    expect(host.textContent).toContain('Old');
    expect(host.textContent).not.toContain('List sorted.');
  });
});

describe('the year picker', () => {
  const finished = (year: number) => `${year}-03-04T12:00:00Z`;

  it('opens on this year', async () => {
    await only('year', 6, 2);
    await mount(grid({ items: [] }));
    const now = new Date().getFullYear();
    expect(host.querySelector(`[aria-label="Year: ${now} so far"]`)).not.toBeNull();
  });

  it('offers every year something was finished in', async () => {
    await only('year', 6, 2);
    await mount(grid({
      items: [
        shelf({ mediaId: 1, status: 'finished', finishedAt: finished(2024) }),
        shelf({ mediaId: 2, status: 'finished', finishedAt: finished(2019) })
      ]
    }));
    await click(host.querySelector('[aria-label^="Year: "]'));
    const years = [...host.querySelectorAll('[role="menuitemradio"]')].map(b => b.textContent);
    expect(years).toHaveLength(3);
    expect(years.join(' ')).toContain('2024');
    expect(years.join(' ')).toContain('2019');
  });

  it('switches the whole widget to the year picked', async () => {
    await only('year', 6, 2);
    await mount(grid({
      items: [
        shelf({ mediaId: 1, status: 'finished', finishedAt: finished(2024) }),
        shelf({ mediaId: 2, status: 'finished', finishedAt: finished(2024), type: 'book' }),
        shelf({ mediaId: 3, status: 'finished', finishedAt: finished(new Date().getFullYear()) })
      ]
    }));
    expect(host.textContent).toContain('1finished');

    await click(host.querySelector('[aria-label^="Year: "]'));
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent === '2024')!);
    expect(host.textContent).toContain('2finished');
    expect(host.textContent).not.toContain('so far'); // 2024 is over
    expect(host.textContent).toContain('1 book');
  });

  it('is not saved, because a stored year goes stale the moment the next one starts', async () => {
    await only('year', 6, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, status: 'finished', finishedAt: finished(2024) })]
    }));
    await click(host.querySelector('[aria-label^="Year: "]'));
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent === '2024')!);

    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved).not.toHaveBeenCalled();
  });
});

// ===================================================== finishing by clicking away

const dbl = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }));
  });
};

describe('double-clicking away from the grid', () => {
  it('finishes editing', async () => {
    const onEditing = vi.fn();
    await mount(grid({ editing: true, onEditing }));
    await dbl(document.body);
    expect(onEditing).toHaveBeenCalledWith(false);
  });

  it('does nothing when not editing', async () => {
    const onEditing = vi.fn();
    await mount(grid({ onEditing }));
    await dbl(document.body);
    expect(onEditing).not.toHaveBeenCalled();
  });

  it('ignores a double-click on a widget', async () => {
    // double-clicking a tile is how you select text in it, not how you leave
    const onEditing = vi.fn();
    await mount(grid({ editing: true, onEditing }));
    await dbl(host.querySelector('[data-tile="continue"]')!);
    expect(onEditing).not.toHaveBeenCalled();
  });

  it('ignores a double-click in the add sheet or on the add button', async () => {
    const onEditing = vi.fn();
    await mount(grid({ editing: true, onEditing }));
    await dbl(host.querySelector('[role="dialog"]')!);
    await dbl(host.querySelector('[aria-label="Add widgets"]')!);
    expect(onEditing).not.toHaveBeenCalled();
  });

  it('saves what was in flight rather than dropping it', async () => {
    const onEditing = vi.fn();
    await mount(grid({ editing: true, onEditing }));

    // change something, then leave inside the debounce window
    await click(host.querySelector('[data-tile="ratings"] [aria-label^="Filter"]'));
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent === 'Books')!);
    await dbl(document.body);
    // the page reacts to onEditing(false) by re-rendering with editing off
    await mount(grid({ editing: false, onEditing }));

    expect(saved).toHaveBeenCalledWith('me', expect.arrayContaining([
      expect.objectContaining({ kind: 'ratings', media: 'book' })
    ]));
  });
});

// ============================================================ tiles float upward

describe('compaction', () => {
  it('never leaves a tile below empty space', async () => {
    await mount(grid());
    const tops = [...host.querySelectorAll('[data-tile]')].map(t => box(t.closest('.react-grid-item')!).top);
    // the default layout is already compact, so the top row must actually be at 0
    expect(Math.min(...tops)).toBe(0);
  });

  it('pulls a stored layout with a hole in it up to the top', async () => {
    // someone's saved layout from before compaction, or a widget removed above
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce([
      { kind: 'continue', x: 0, y: 0, w: 8, h: 2, media: 'all' },
      { kind: 'otd', x: 0, y: 6, w: 4, h: 1, media: 'all' }
    ] as never);
    await mount(grid());
    const tile = host.querySelector('[data-tile="otd"]')!.closest('.react-grid-item') as HTMLElement;
    // row 2, not row 6: straight under the 2-row tile above it
    expect(tile.style.transform).toContain('396px');
  });
});

// ======================================================= Continue's shape on screen

describe('Continue\u2019s layout', () => {
  const two = [
    shelf({ mediaId: 1, title: 'Metal Gear Solid V' }),
    shelf({ mediaId: 2, title: 'Iron Gold', type: 'book' })
  ];

  it('still opens the item from both the cover and the title', async () => {
    await only('continue');
    await mount(grid({ items: two }));
    expect(host.querySelector('[aria-label="Open Metal Gear Solid V"]')).not.toBeNull();
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Metal Gear Solid V')).toBe(true);
  });
});

// ================================================== dragging a card onto the grid

/** jsdom lays nothing out, so the grid's box has to be stubbed. */
const GRID_BOX = { left: 0, top: 0, right: 1200, bottom: 1200, width: 1200, height: 1200 };

/** The drag measures the container, which is the grid plus the spare rows under it. */
const stubGrid = () => {
  const el = host.querySelector('[class*="relative"]') as HTMLElement;
  el.getBoundingClientRect = () => ({ ...GRID_BOX, x: 0, y: 0, toJSON: () => '' });
};

// jsdom has no PointerEvent; a MouseEvent of the same type reaches the same listeners
const pointer = (type: string, x: number, y: number, movementX = 0) =>
  act(async () => {
    window.dispatchEvent(
      // buttons: 1 — a real move during a drag reports the button still held, and the
      // grid lets go of a drag that says otherwise
      new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: 1, movementX })
    );
  });

const grab = async (card: Element, x = 400, y = 900) => {
  (card.querySelector('[data-preview]') as HTMLElement).getBoundingClientRect = () =>
    ({ left: 300, top: 850, width: 300, height: 176, right: 600, bottom: 1026, x: 300, y: 850, toJSON: () => '' });
  await act(async () => {
    card.dispatchEvent(
      new window.MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, button: 0 })
    );
  });
};

const ghostEl = () => host.querySelector('[data-ghost]') as HTMLElement | null;

describe('press and hold to edit', () => {
  const holdTile = async (onEditing: () => void) => {
    await mount(grid({ onEditing, items: [shelf()] }));
    const tile = host.querySelector('[data-tile="continue"]')!;
    await act(async () => {
      tile.dispatchEvent(
        new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 400, button: 0 })
      );
    });
    return tile;
  };

  /** Longer than HOLD_MS, so a hold that was never cancelled has fired by now. */
  const outlast = async () => {
    await act(async () => {
      await new Promise(r => setTimeout(r, 600));
    });
  };

  it('opens edit mode on a long press', async () => {
    const onEditing = vi.fn();
    await holdTile(onEditing);
    await outlast();
    expect(onEditing).toHaveBeenCalledWith(true);
  });

  it('lets a scroll through a held button be a scroll', async () => {
    // A wheel moves the page, not the mouse, so clientX/clientY never change and the
    // move handler sees nothing: without the wheel cancelling it, scrolling with the
    // button down drops the whole home into edit mode.
    const onEditing = vi.fn();
    const tile = await holdTile(onEditing);
    await act(async () => {
      tile.dispatchEvent(new window.WheelEvent('wheel', { bubbles: true, deltaY: 120 }));
    });
    await outlast();
    expect(onEditing).not.toHaveBeenCalled();
  });

  it('does not open edit mode when holding on Portable TV dials or bottom bar', async () => {
    const onEditing = vi.fn();
    await only('tvport', 4, 2);
    await mount(grid({ onEditing, items: [shelf({ mediaId: 1, title: 'Dishonored', status: 'finished', rating: 5 })] }));
    await act(async () => {});
    const dial = host.querySelector('[data-tile="tvport"] [role="slider"]')!;
    expect(dial).toBeTruthy();
    await act(async () => {
      dial.dispatchEvent(
        new window.MouseEvent('pointerdown', { bubbles: true, clientX: 200, clientY: 200, button: 0 })
      );
    });
    await outlast();
    expect(onEditing).not.toHaveBeenCalled();
  });
});

describe('dragging a widget out of the sheet', () => {
  const openWith = async (kind: 'because' = 'because') => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    return cardFor(kind);
  };

  it('does not lift until the pointer has actually moved', async () => {
    const card = await openWith();
    await grab(card);
    // a press that goes nowhere is a click, not a drag
    await pointer('pointermove', 403, 902);
    expect(ghostEl()).toBeNull();

    await pointer('pointermove', 430, 880);
    expect(ghostEl()).not.toBeNull();
  });

  it('measures the grid only when the grid can have moved', async () => {
    // the bug: the move handler read the container's box straight after writing the
    // ghost's transform, which forced the browser to lay the page out again — sixty
    // times a second, which is what the stutter was
    const card = await openWith();
    const el = host.querySelector('[class*="relative"]') as HTMLElement;
    let reads = 0;
    el.getBoundingClientRect = () => {
      reads++;
      return { ...GRID_BOX, x: 0, y: 0, toJSON: () => '' } as DOMRect;
    };
    await grab(card);
    await pointer('pointermove', 430, 880);

    const settled = reads;
    // five moves that stay inside one cell: nothing has moved, so nothing is measured
    for (const dx of [1, 2, 3, 4, 5]) await pointer('pointermove', 430 + dx, 880);
    expect(reads).toBe(settled);
  });

  it('shows the ghost at the size the widget will actually be', async () => {
    const card = await openWith();
    await grab(card);
    await pointer('pointermove', 430, 880);
    // Because you liked defaults to 8x2, and Continue in the default layout is also 8 wide,
    // so the ghost has to measure exactly the same as a real tile of that span
    const eightWide = box(host.querySelector('[data-tile="continue"]')!.closest('.react-grid-item')!).width;
    expect(Math.round(parseFloat(ghostEl()!.style.width))).toBe(eightWide);
    expect(ghostEl()!.style.height).toBe('380px');
  });

  it('gets out of its own way: the sheet drops and the card dims', async () => {
    const card = await openWith();
    await grab(card);
    await pointer('pointermove', 430, 880);
    expect(host.querySelector('[role="dialog"]')!.getAttribute('style')).toContain('105%');
    expect((card as HTMLElement).style.opacity).toBe('0.3');
  });

  it('pushes the tiles under it down while the pointer is still held', async () => {
    const card = await openWith();
    const before = host.querySelectorAll('[data-tile]').length;
    await grab(card);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 200, 100); // over the grid

    // the incoming tile is in the grid already, so the neighbours have moved aside
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(before + 1);
    expect(host.querySelector('[data-tile="because"]')).not.toBeNull();
    // but nothing is saved until it is dropped
    expect(saved).not.toHaveBeenCalled();
  });

  it('commits where it was dropped, not at the first free spot', async () => {
    const card = await openWith();
    await grab(card);
    await pointer('pointermove', 430, 880);
    // column 4, row 2: x = round(4*(83.5+18)) from the grid's left
    await pointer('pointermove', 406 + 60, 396 + 20);
    await pointer('pointerup', 406 + 60, 396 + 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    const placed = saved.mock.calls.at(-1)![1] as { kind: string; x: number; y: number }[];
    const because = placed.find(w => w.kind === 'because')!;
    expect(because).toMatchObject({ w: 8, h: 2 });
    // dropped low and right, so not the top-left hole firstFree would have picked
    expect(because.y).toBeGreaterThan(0);
  });

  it('throws it away when released over the cancel strip', async () => {
    const card = await openWith();
    await grab(card);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200); // over the grid first
    expect(host.querySelector('[data-tile="because"]')).not.toBeNull();

    await pointer('pointermove', 400, window.innerHeight - 20);
    expect(host.querySelector('[data-tile="because"]')).toBeNull();

    await pointer('pointerup', 400, window.innerHeight - 20);
    expect(ghostEl()).toBeNull();
    expect(saved).not.toHaveBeenCalled();
    // the sheet comes back rather than making the user reopen it
    expect(host.querySelector('[role="dialog"]')!.getAttribute('style')).toContain('translateY(0px)');
  });

  it('drops nothing when released away from the grid', async () => {
    const card = await openWith();
    await grab(card);
    await pointer('pointermove', 430, 880);
    // off the right-hand edge, past the 80px the target zone reaches out
    await pointer('pointermove', 1400, 400);
    await pointer('pointerup', 1400, 400);
    expect(host.querySelector('[data-tile="because"]')).toBeNull();
    expect(saved).not.toHaveBeenCalled();
  });

  it('cancels on Escape without also closing the sheet', async () => {
    const card = await openWith();
    await grab(card);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);

    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(ghostEl()).toBeNull();
    expect(host.querySelector('[data-tile="because"]')).toBeNull();
    expect(host.querySelector('[role="dialog"]')!.hasAttribute('inert')).toBe(false);
  });

  it('still cancels a second drag after the first one was cancelled', async () => {
    // the Escape listener is registered in the capture phase; removing it without
    // that flag leaves it attached, and a stale one swallows the next drag's Escape
    const card = await openWith();
    for (const _ of [0, 1]) {
      await grab(card);
      await pointer('pointermove', 430, 880);
      await pointer('pointermove', 400, 200);
      expect(ghostEl()).not.toBeNull();
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(ghostEl()).toBeNull();
    }
  });

  it('picking a size does not start a drag', async () => {
    const card = await openWith();
    const other = [...card.querySelectorAll('[role="radio"]')].find(b => b.textContent === '12×1')!;
    await act(async () => {
      other.dispatchEvent(
        new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 900, button: 0 })
      );
    });
    await pointer('pointermove', 460, 820);
    expect(ghostEl()).toBeNull();

    await click(other);
    expect(card.textContent).toContain('12×1');
  });
});

describe('the cancel rail', () => {
  it('spans the window and grows when the pointer reaches it', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    const card = cardFor('because');
    await grab(card);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);

    const rail = () => [...host.querySelectorAll('div')].find(d => d.textContent?.includes('cancel'))!;
    expect(rail().style.height).toBe('64px');
    expect(rail().textContent).toContain('Drop here to cancel');

    await pointer('pointermove', 400, window.innerHeight - 20);
    // the hit test reads the resting height, so the rail opening cannot re-trigger it
    expect(rail().style.height).toBe('84px');
    expect(rail().textContent).toContain('Release to cancel');

    await pointer('pointermove', 400, 200);
    expect(rail().style.height).toBe('64px');
  });

  it('gets the add button out from under it', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    expect(plus()).not.toBeNull();

    await openSheet();
    await grab(cardFor('because'));
    await pointer('pointermove', 430, 880);
    expect(plus()).toBeNull();

    await pointer('pointerup', 430, 880);
    expect(plus()).not.toBeNull();
  });
});

describe('the drag ghost', () => {
  it('is under the pointer on its very first paint', async () => {
    // the ghost only exists after React commits, a frame after the move that lifted
    // it, so it must not paint once at the window's top-left
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);

    const t = ghostEl()!.style.transform;
    expect(t).not.toBe('');
    const [, x, y] = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(t)!;
    // grabbed a third of the way across the preview and a quarter down it
    const { width, height } = ghostEl()!.style;
    expect(+x).toBeCloseTo(430 - (100 / 300) * parseFloat(width), 1);
    expect(+y).toBeCloseTo(880 - (50 / 176) * parseFloat(height), 1);
  });

  it('does not tilt or shrink: it is a tile being moved, and those do neither', async () => {
    // the bug: it tilted with the throw and collapsed to half size over the rail, so
    // adding a widget wobbled and then ran away from the cursor
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 600, 300, 40);
    expect(ghostEl()!.style.transform).toMatch(/^translate\([-\d.]+px, [-\d.]+px\)$/);

    await pointer('pointermove', 600, window.innerHeight - 20);
    expect(ghostEl()!.style.transform).toMatch(/^translate\([-\d.]+px, [-\d.]+px\)$/);
    expect(ghostEl()!.className).not.toContain('scale-');
  });

  it('keeps following the pointer once it is over the rail', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 600, 300);
    const overGridT = ghostEl()!.style.transform;

    await pointer('pointermove', 600, window.innerHeight - 20);
    const overRailT = ghostEl()!.style.transform;
    // same x, lower y: it tracks the pointer rather than jumping off somewhere
    expect(overRailT).toContain(/translate\(([-\d.]+)px/.exec(overGridT)![1]);
    expect(parseFloat(/,\s*([-\d.]+)px/.exec(overRailT)![1]))
      .toBeGreaterThan(parseFloat(/,\s*([-\d.]+)px/.exec(overGridT)![1]));
  });
});

// ================================================ scrolling with a widget in hand

/** jsdom gives every box zero height, so the scroll container has to be faked. */
const scrollable = () => {
  host.style.overflowY = 'auto';
  Object.defineProperty(host, 'scrollHeight', { configurable: true, value: 6000 });
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 768 });
  host.scrollTop = 0;
  return host;
};

const wheel = (deltaY: number) =>
  act(async () => {
    window.dispatchEvent(new window.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
  });

describe('moving the page while holding a widget', () => {
  const lift = async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    scrollable();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
  };

  it('scrolls the container the app actually uses, not the window', async () => {
    // the whole bug: this app scrolls an inner overflow-y div, so window.scrollBy
    // moved nothing and the grid below the fold was unreachable
    const moved = vi.spyOn(window, 'scrollBy');
    await lift();
    await wheel(300);
    expect(host.scrollTop).toBe(300);
    expect(moved).not.toHaveBeenCalled();
    moved.mockRestore();
  });

  it('scrolls both ways', async () => {
    await lift();
    await wheel(400);
    await wheel(-150);
    expect(host.scrollTop).toBe(250);
  });

  it('keeps the wheel to itself while a widget is in the air', async () => {
    await lift();
    let prevented = false;
    const ev = new window.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(ev);
      prevented = ev.defaultPrevented;
    });
    expect(prevented).toBe(true);
  });

  it('leaves the wheel alone once the widget is down', async () => {
    await lift();
    await pointer('pointerup', 430, 880);
    const ev = new window.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    await act(async () => void window.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(false);
    expect(host.scrollTop).toBe(0);
  });
});

describe('room to place into', () => {
  const pad = () => (host.querySelector('[class*="relative"]') as HTMLElement).style.paddingBottom;

  it('opens exactly one row under a home that has tiles on it', async () => {
    // a widget in hand must not open over a thousand pixels of empty rows below
    await mount(grid({ editing: true }));
    stubGrid();
    expect(pad()).toBe(`${180 + 18}px`);

    const before = host.querySelectorAll('[data-cell]').length;
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 300);

    // and the underlay still sits the drag out rather than rebuilding every cell
    expect(host.querySelectorAll('[data-cell]').length).toBe(before);
    expect(pad()).toBe(`${180 + 18}px`);

    await pointer('pointerup', 400, 300);
    expect(pad()).toBe(`${180 + 18}px`);
  });

  it('opens one row, not one per tile', async () => {
    // the bug this guards: padding the container by the whole grid's height rather
    // than by the spare part of it, so a three-row home grew four rows of empty page
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce([
      { kind: 'otd', x: 0, y: 0, w: 4, h: 1, media: 'all' },
      { kind: 'spin', x: 0, y: 1, w: 4, h: 1, media: 'all' },
      { kind: 'nudge', x: 0, y: 2, w: 4, h: 1, media: 'all' }
    ] as never);
    await mount(grid({ editing: true }));

    expect(host.querySelectorAll('[data-tile]')).toHaveLength(3);
    // three rows of tiles, and still only one spare row under them
    expect(pad()).toBe(`${180 + 18}px`);
  });

  it('is gone once editing is done', async () => {
    await mount(grid());
    expect(pad()).toBe('');
  });

  it('does not scroll the page by itself when a widget is held near an edge', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    scrollable();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    // parked near the bottom edge for plenty of frames: the page must not scroll
    await pointer('pointermove', 430, window.innerHeight - 100);
    await act(async () => void (await new Promise(r => setTimeout(r, 200))));
    expect(host.scrollTop).toBe(0);
  });

  it('still drops, rather than clamping, when aimed below everything', async () => {
    await only('otd', 4, 1); // one row, so the old clamp sat at row 1
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);

    // row 2: past the end of the layout, and nowhere near the rail
    await pointer('pointermove', 100, 2 * 198 + 20);
    await pointer('pointerup', 100, 2 * 198 + 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    const placed = saved.mock.calls.at(-1)![1] as { kind: string; y: number }[];
    expect(placed.map(w => w.kind)).toContain('because');
    // the grid compacts, so it settles under the tile that was already there
    expect(placed.find(w => w.kind === 'because')!.y).toBe(1);
  });
});

describe('an empty home', () => {
  it('offers the grid to drop onto instead of the empty-state card', async () => {
    // the bug: with nothing placed, the card stood where the grid goes, so a widget
    // dragged out of the sheet had no grid to land on and could never be the first one
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce([] as never);
    await mount(grid({ editing: true }));

    expect(host.textContent).not.toContain('Your home is empty');
    expect(host.querySelectorAll('[data-cell]')).toHaveLength(12 * 6);

    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 100, 20);
    await pointer('pointerup', 100, 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    const placed = saved.mock.calls.at(-1)![1] as { kind: string }[];
    expect(placed.map(w => w.kind)).toEqual(['because']);
  });

  it('still says so when it is not being edited', async () => {
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce([] as never);
    await mount(grid());
    expect(host.textContent).toContain('Your home is empty');
  });
});

describe('a drag that ends without a release', () => {
  const lift = async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 100, 20);
    expect(ghostEl()).not.toBeNull();
  };

  it('lets go when something else takes the window', async () => {
    await lift();
    await act(async () => void window.dispatchEvent(new window.Event('blur')));
    expect(ghostEl()).toBeNull();
  });

  it('does not place the widget it was holding', async () => {
    await lift();
    await act(async () => void window.dispatchEvent(new window.Event('blur')));
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    const placed = (saved.mock.calls.at(-1)?.[1] ?? []) as { kind: string }[];
    expect(placed.map(w => w.kind)).not.toContain('because');
  });
});

describe('the landing spot', () => {
  it('is an outline, not a second live copy of the widget', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);

    const landing = host.querySelector('[data-landing]')!;
    expect(landing.getAttribute('data-tile')).toBe('because');
    // the ghost under the pointer is the widget; the grid only shows where it goes
    expect(landing.textContent).toBe('');
    expect(landing.querySelector('.border-dashed')).not.toBeNull();
  });

  it('is gone once the widget is down', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);
    await pointer('pointerup', 400, 200);

    expect(host.querySelector('[data-landing]')).toBeNull();
    expect(host.querySelector('[data-tile="because"]')!.textContent).toContain('Because you liked');
  });
});

describe('releasing on the rail', () => {
  it('does not add the widget', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    // over the grid first, so a slot is picked, then down onto the rail
    await pointer('pointermove', 400, 200);
    await pointer('pointermove', 400, window.innerHeight - 20);
    await pointer('pointerup', 400, window.innerHeight - 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    expect(host.querySelector('[data-tile="because"]')).toBeNull();
    const placed = (saved.mock.calls.at(-1)?.[1] ?? []) as { kind: string }[];
    expect(placed.map(w => w.kind)).not.toContain('because');
  });

  it('does not add it when the release is the only thing that reached the rail', async () => {
    // a quick flick down arrives as a pointerup with no pointermove in the band —
    // deciding from the last move the browser bothered to send placed the widget at
    // the slot the pointer had already left
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);
    await pointer('pointerup', 400, window.innerHeight - 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    expect(host.querySelector('[data-tile="because"]')).toBeNull();
    const placed = (saved.mock.calls.at(-1)?.[1] ?? []) as { kind: string }[];
    expect(placed.map(w => w.kind)).not.toContain('because');
  });
});

describe('resizing a tile by its corners', () => {
  /** Columns the tile covers, read back off the inline style RGL writes. */
  const span = (kind: string) => {
    const el = host.querySelector(`[data-tile="${kind}"]`)!.closest('.react-grid-item') as HTMLElement;
    // jsdom reports 1200 for every box, which is the width RGL lays out for here
    const unit = (1200 - GAP * (COLS - 1)) / COLS + GAP;
    const left = parseFloat(/translate\((-?[\d.]+)px/.exec(el.style.transform)![1]);
    return { x: left / unit, w: (parseFloat(el.style.width) + 18) / unit };
  };

  const pullLeft = async (handle: Element, from: number, to: number) => {
    await act(async () => {
      handle.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, clientX: from, clientY: 400, button: 0 }));
    });
    for (let x = from; x >= to; x -= 80) {
      await act(async () => {
        document.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: 400, buttons: 1 }));
      });
    }
    await act(async () => {
      document.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, clientX: to, clientY: 400 }));
    });
  };

  const rightmost = async () => {
    const { loadLayout } = await import('./data');
    // flush against the right wall: the case where mistaking the edge costs the gesture
    vi.mocked(loadLayout).mockResolvedValueOnce([
      { kind: 'streak', x: 6, y: 0, w: 6, h: 2, media: 'all' }
    ] as unknown as Widget[]);
    await mount(grid({ editing: true }));
    return host.querySelector('[data-tile="streak"]')!.closest('.react-grid-item')!;
  };

  it('grows a right-edge tile leftwards, the full distance dragged', async () => {
    const tile = await rightmost();
    expect(span('streak').w).toBeCloseTo(6, 1);

    await pullLeft(tile.querySelector('.react-resizable-handle-sw')!, 680, 40);

    // the left edge followed the pointer across the whole grid, rather than one column
    const after = span('streak');
    expect(after.x).toBeCloseTo(0, 1);
    expect(after.w).toBeCloseTo(12, 1);
  });

  it('still grows leftwards when it cannot tell which handle is pulling', async () => {
    const tile = await rightmost();
    const handle = tile.querySelector('.react-resizable-handle-sw')!;
    // as if react-resizable renamed its handles: the class the axis is read from is
    // gone, but the resize still starts, because the listener is a prop on this node
    handle.className = 'grip-bottom-left';

    await pullLeft(handle, 680, 40);

    // the fallback bound is the loose one, so the handle still has room to move. The
    // east rule here would be maxW === the width it already has: a dead gesture.
    expect(span('streak').w).toBeGreaterThan(6.5);
  });
});

describe('getting the save out safely', () => {
  /** Move a tile one column, which is a change worth saving. */
  const nudge = async (kind = 'otd') => {
    await press(host.querySelector(`[data-tile="${kind}"]`)!, 'ArrowRight');
  };

  it('sends one save at a time, so they cannot land out of order', async () => {
    const { saveLayout } = await import('./data');
    // hold each write open, so a second can be attempted while the first is in flight
    const open: ((v?: unknown) => void)[] = [];
    vi.mocked(saveLayout).mockImplementation(
      () => new Promise<void>(res => open.push(res as () => void))
    );

    await only('otd', 4, 1);
    await mount(grid({ editing: true }));

    await nudge();
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(open).toHaveLength(1); // the first is away and unanswered

    await nudge();
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    // the second waits: two writes in flight can arrive in either order, and whichever
    // loses is what the server keeps
    expect(open).toHaveLength(1);

    await act(async () => void open[0]());
    await act(async () => void (await new Promise(r => setTimeout(r, 0))));
    expect(open).toHaveLength(2);

    vi.mocked(saveLayout).mockImplementation(async (...args: unknown[]) => void saved(...args));
  });

  it('sends what is waiting when the tab goes away', async () => {
    await only('otd', 4, 1);
    await mount(grid({ editing: true }));
    await nudge();
    expect(saved).not.toHaveBeenCalled(); // still inside the debounce

    // unmount covers leaving for another page in the app; closing or reloading the
    // tab does not run it, and this is the event that fires on both
    const was = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await act(async () => {
      document.dispatchEvent(new window.Event('visibilitychange'));
    });
    expect(saved).toHaveBeenCalled();

    if (was) Object.defineProperty(Document.prototype, 'hidden', was);
  });

  it('does not scroll twice when a second card is grabbed mid-drag', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    scrollable();
    await openSheet();

    await grab(cardFor('because'), 400, 900);
    await pointer('pointermove', 430, 880);
    // a second finger on a second card, with the first never released. Without ending
    // the first drag, its six window listeners are unreachable for ever and both of
    // the wheel handlers scroll the same page.
    await grab(cardFor('nudge'), 400, 900);
    await pointer('pointermove', 430, 880);

    await wheel(300);
    expect(host.scrollTop).toBe(300);
  });
});

describe('the activity heatmap year', () => {
  const act_ = () => host.querySelector('[data-tile="streak"]')!;
  const spans = () => [...act_().querySelectorAll('.grid > span:not([data-undated])')];
  // the Monday padding is the only thing in the grid that is hidden from the reader
  const pads = () => spans().filter(s => s.hasAttribute('aria-hidden'));
  const cells = () => spans().filter(s => !s.hasAttribute('aria-hidden'));
  /** A day with no title and no pointer is one that has not happened yet. */
  const future = () => cells().filter(s => (s as HTMLElement).style.pointerEvents === 'none');
  const stepper = () => act_().querySelector('[aria-live="polite"]')!.textContent;
  const head = () =>
    act_().querySelector('[data-says]')!.textContent;

  const year = new Date().getFullYear();

  it('draws the shown year end to end, padded to start on a Monday', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [shelf({ addedAt: `${year}-03-04T12:00:00Z` })] }));

    expect(cells()[0].getAttribute('data-day')).toBe(`${year}-01-01`);
    // a non-leap year, counted rather than read off the last cell: the tail of the
    // year is still ahead, and a day that has not happened carries no date to hover
    expect(cells()).toHaveLength(365);
    // flat left edge: no leading blank spacers before Jan 1
    expect(pads()).toHaveLength(0);
  });

  it('asks for exactly the columns its cells fill', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [] }));
    // seven rows, so the column count is the cell count over seven, rounded up
    expect(getComputedStyle(act_().querySelector('.grid')!).gridTemplateRows).toContain('repeat(7,');
    expect(spans()).toHaveLength(365);
    expect(Math.ceil(spans().length / 7)).toBe(53);
  });

  it('will not let a day that has not happened be hovered', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [] }));
    // this year is not over, so some of it is still ahead
    expect(future().length).toBeGreaterThan(0);
    // no date to read out and no hover: it is not an empty day, it is not a day yet
    expect(future().every(s => !s.hasAttribute('title'))).toBe(true);
    // and fainter than an empty day, which is the whole point: a year you have not
    // reached yet must not read as a year you did nothing in
    const faded = (s: Element) => (s as HTMLElement).style.background;
    expect(faded(future()[0])).toMatch(/^rgba\(255, 255, 255, 0\.02/);
    expect(faded(cells()[0])).toBe('rgba(255, 255, 255, 0.06)');
  });

  it('starts on this year, with nowhere further forward to go', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [shelf({ addedAt: `${year}-03-04T12:00:00Z` })] }));

    expect(stepper()).toBe(String(year));
    expect((act_().querySelector('[aria-label="Next year"]') as HTMLButtonElement).disabled).toBe(true);
    // nothing older than this year is logged, so back is closed too
    expect((act_().querySelector('[aria-label="Previous year"]') as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it('steps back as far as the first thing ever logged, and no further', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [shelf({ addedAt: `${year - 1}-05-05T12:00:00Z` })] }));

    const back = () => act_().querySelector('[aria-label="Previous year"]') as HTMLButtonElement;
    expect(back().disabled).toBe(false);

    await click(back());
    expect(stepper()).toBe(String(year - 1));
    // a year that is over has no run ending today, so it counts its days instead
    expect(head()).toBe('1 active day');
    expect(back().disabled).toBe(true);
    expect(cells()[0].getAttribute('data-day')).toBe(`${year - 1}-01-01`);
    // a year that is over is all past, so every one of its days can be hovered
    expect(future()).toHaveLength(0);
  });

  const bloomOf = () => host.querySelector('[role="dialog"]');
  const activeCell = () =>
    [...host.querySelectorAll('[data-tile="streak"] .grid > span')].find(
      c => c.getAttribute('role') === 'button'
    )!;

  it('opens a day panel from the square that was clicked', async () => {
    await only('streak', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Tunic', addedAt: `${year}-03-04T09:00:00Z` })]
    }));

    expect(bloomOf()).toBeNull();
    await click(activeCell());
    expect(bloomOf()).not.toBeNull();
    expect(bloomOf()!.textContent).toContain('Tunic');
    // the panel names the day it came from, and what happened on it
    expect(bloomOf()!.getAttribute('aria-label')).toContain('1 game');
  });

  it('opens from a real point even when the tile has no measurable width', async () => {
    // jsdom lays nothing out, so the scale correction divides zero by zero. A NaN
    // clip-path is not an error the browser reports — it just drops the rule, and
    // the panel opens invisible.
    await only('streak', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Tunic', addedAt: `${year}-03-04T09:00:00Z` })]
    }));

    await click(activeCell());
    const clip = (bloomOf() as HTMLElement).style.clipPath;
    expect(clip).not.toContain('NaN');
    expect(clip).toMatch(/circle\(\d/);
  });

  it('leaves an empty day alone', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [] }));
    // nothing logged all year, so no square is a button and none can be clicked
    expect(host.querySelectorAll('[data-tile="streak"] [role="button"]')).toHaveLength(0);
  });

  it('closes the day panel on its button and on Escape', async () => {
    await only('streak', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Tunic', addedAt: `${year}-03-04T09:00:00Z` })]
    }));

    await click(activeCell());
    await click(bloomOf()!.querySelector('[aria-label="Close"]'));
    // still there, running the circle back down to where it grew from
    expect((bloomOf() as HTMLElement).style.clipPath).toMatch(/circle\(0px/);
    await shutOut();
    expect(bloomOf()).toBeNull();

    await click(activeCell());
    await press(host.querySelector('[data-tile="streak"]')!, 'Escape');
    await shutOut();
    expect(bloomOf()).toBeNull();
  });

  it('ignores a second close while the panel is still shrinking', async () => {
    await only('streak', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Tunic', addedAt: `${year}-03-04T09:00:00Z` })]
    }));

    await click(activeCell());
    await click(bloomOf()!.querySelector('[aria-label="Close"]'));
    await press(host.querySelector('[data-tile="streak"]')!, 'Escape');
    await shutOut();
    expect(bloomOf()).toBeNull();

    // the second close must not have left a timer that shuts the next panel instantly
    await click(activeCell());
    expect(bloomOf()).not.toBeNull();
    await shutOut();
    expect(bloomOf()).not.toBeNull();
  });

  /** jsdom lays nothing out, so the row and its cards have to be given widths. */
  const sizeCovers = (rowWidth: number, cardWidth: number) => {
    const row = host.querySelector('[data-covers]') as HTMLElement;
    Object.defineProperty(row, 'clientWidth', { value: rowWidth, configurable: true });
    for (const c of row.children)
      Object.defineProperty(c, 'offsetWidth', { value: cardWidth, configurable: true });
    row.scrollTo = vi.fn();
    return row;
  };

  const busyDay = (n: number) =>
    grid({
      items: Array.from({ length: n }, (_, i) =>
        shelf({ mediaId: i + 1, title: `Thing ${i}`, addedAt: `${year}-03-04T0${i % 10}:00:00Z` })
      )
    });

  const repage = async () => {
    await act(async () => void window.dispatchEvent(new window.Event('resize')));
  };

  it('pages the covers rather than scrolling them', async () => {
    await only('streak', 12, 2);
    await mount(busyDay(8));
    await click(activeCell());

    // 400 wide, less the 44px rails, plus the gap the last card does not owe:
    // 328 / (132 + 18) = 2 per page, so 8 covers make 4 pages
    const row = sizeCovers(400, 132);
    await repage();

    const dots = () => [...bloomOf()!.querySelectorAll('[aria-label^="Covers page"]')];
    expect(dots()).toHaveLength(4);
    expect(dots()[0].getAttribute('aria-current')).toBe('true');

    await click(bloomOf()!.querySelector('[aria-label="Next covers"]'));
    expect((row.scrollTo as Mock).mock.calls[0][0].left).toBe(1 * 2 * 150);
    expect(dots()[1].getAttribute('aria-current')).toBe('true');

    // the arrows wrap, the way the Continue widget's do
    await click(bloomOf()!.querySelector('[aria-label="Previous covers"]'));
    expect(dots()[0].getAttribute('aria-current')).toBe('true');
    await click(bloomOf()!.querySelector('[aria-label="Previous covers"]'));
    expect(dots()[3].getAttribute('aria-current')).toBe('true');

    // a dot goes straight there
    await click(dots()[1]);
    expect(dots()[1].getAttribute('aria-current')).toBe('true');
  });

  it('shows no arrows or dots when every cover already fits', async () => {
    await only('streak', 12, 2);
    await mount(busyDay(2));
    await click(activeCell());

    sizeCovers(900, 132); // 900 - 88 + 16 = 828, room for five
    await repage();

    const panel = bloomOf()!;
    expect(panel.querySelector('[aria-label="Next covers"]')).toBeNull();
    expect(panel.querySelector('[aria-label^="Covers page"]')).toBeNull();
  });

  it('leaves the wheel to the page', async () => {
    // the panel sits over the grid; swallowing the wheel froze the page behind it
    await only('streak', 12, 2);
    await mount(busyDay(8));
    await click(activeCell());
    sizeCovers(400, 132);
    await repage();

    const row = host.querySelector('[data-covers]') as HTMLElement;
    const wheel = new window.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 });
    await act(async () => void row.dispatchEvent(wheel));
    expect(wheel.defaultPrevented).toBe(false);
  });

  it('hands the keyboard back to the square it grew from', async () => {
    await only('streak', 12, 2);
    await mount(busyDay(2));

    const cell = activeCell() as HTMLElement;
    await click(cell);
    await click(bloomOf()!.querySelector('[aria-label="Close"]'));
    await shutOut(); // the focus goes back once the circle has finished shrinking
    expect(document.activeElement).toBe(cell);
  });

  it('opens a day from the keyboard as well as the mouse', async () => {
    // a focusable square that only answered clicks was a dead end for a keyboard
    await only('streak', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Tunic', addedAt: `${year}-03-04T09:00:00Z` })]
    }));
    const cell = activeCell();
    await act(async () => {
      cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(bloomOf()).not.toBeNull();
  });

  it('opens a day on a one-row tile too', async () => {
    await only('streak', 12, 1);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Tunic', addedAt: `${year}-03-04T09:00:00Z` })]
    }));
    await click(activeCell());
    expect(bloomOf()!.textContent).toContain('Tunic');
  });

  it('closes the day panel when the year moves out from under it', async () => {
    // the day belongs to the year it was clicked in, so it cannot outlive it
    await only('streak', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'Tunic', addedAt: `${year - 1}-03-04T09:00:00Z` })]
    }));

    await click(act_().querySelector('[aria-label="Previous year"]'));
    await click(activeCell());
    expect(bloomOf()).not.toBeNull();

    await click(act_().querySelector('[aria-label="Next year"]'));
    expect(bloomOf()).toBeNull();
  });

  const hover = async (cell: Element) => {
    await act(async () => void cell.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })));
    await act(async () => void cell.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true })));
  };

  it('names the day and what is on it while a square is hovered', async () => {
    await only('streak', 12, 2);
    await mount(grid({
      items: [
        shelf({ mediaId: 1, addedAt: `${year}-03-04T09:00:00Z` }),
        shelf({ mediaId: 2, addedAt: `${year}-03-04T10:00:00Z` }),
        shelf({ mediaId: 3, addedAt: `${year}-05-05T10:00:00Z` })
      ]
    }));

    const dayOf = (key: string) =>
      [...host.querySelectorAll('[data-tile="streak"] .grid > span')].find(
        c => c.getAttribute('data-day') === key
      )!;

    const big = () => act_().querySelector('[data-says]')!;
    const says = () => `${big().textContent} · ${big().nextElementSibling!.textContent}`;

    // written the way this computer writes dates
    const on = (m: number, d: number) => new Date(year, m, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    await hover(dayOf(`${year}-03-04`));
    expect(says()).toBe(`${on(2, 4)} · 2 things`); // the filter is All, so they are things

    await hover(dayOf(`${year}-05-05`));
    expect(says()).toBe(`${on(4, 5)} · 1 thing`); // singular at one

    await hover(dayOf(`${year}-03-05`));
    expect(says()).toBe(`${on(2, 5)} · nothing`);

    // leaving the grid puts the streak back
    const area = act_().querySelector('.grid')!.parentElement!.parentElement!;
    await act(async () => void area.dispatchEvent(new window.MouseEvent('mouseout', { bubbles: true })));
    await act(async () => void area.dispatchEvent(new window.MouseEvent('mouseleave', { bubbles: true })));
    expect(head()).toMatch(/streak/);
  });

  it('fills the squares in thirds of the busiest day', async () => {
    // one day with three, one with two, one with one: ceil(n/3 * 3) puts them on
    // separate steps, and the single one must land on the lightest rather than .6
    await only('streak', 12, 2);
    await mount(grid({
      items: [
        ...Array.from({ length: 3 }, (_, i) =>
          shelf({ mediaId: i + 1, addedAt: `${year}-03-04T0${i}:00:00Z` })
        ),
        ...Array.from({ length: 2 }, (_, i) =>
          shelf({ mediaId: 10 + i, addedAt: `${year}-03-05T0${i}:00:00Z` })
        ),
        shelf({ mediaId: 20, addedAt: `${year}-03-06T01:00:00Z` })
      ]
    }));

    const bg = (key: string) =>
      ([...host.querySelectorAll('[data-tile="streak"] .grid > span')].find(
        c => c.getAttribute('data-day') === key
      ) as HTMLElement).style.background;

    expect(bg(`${year}-03-04`)).toBe('rgb(255, 113, 113)'); // jsdom drops a 1 alpha
    expect(bg(`${year}-03-05`)).toBe('rgba(255, 113, 113, 0.6)');
    expect(bg(`${year}-03-06`)).toBe('rgba(255, 113, 113, 0.3)');
    expect(bg(`${year}-03-07`)).toBe('rgba(255, 255, 255, 0.06)');
  });

  it('pops the hovered square so it reads as pickable', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [shelf({ addedAt: `${year}-03-04T09:00:00Z` })] }));

    const cell = cells()[0] as HTMLElement;
    expect(cell.style.transform).toBe('');
    await hover(cell);
    expect(cell.style.transform).toBe('scale(1.55)');
    expect(cell.style.transition).toContain('transform 0.12s');
  });

  it('forgets the hovered cell when the year changes', async () => {
    // the bug this guards: the index is into the old year's cells, so the readout
    // kept naming a day that is no longer on screen
    await only('streak', 12, 2);
    await mount(grid({ items: [shelf({ addedAt: `${year - 1}-05-05T12:00:00Z` })] }));

    const cell = cells()[0];
    await act(async () => void cell.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })));
    await act(async () => void cell.dispatchEvent(new window.MouseEvent('mouseenter', { bubbles: true })));
    await click(act_().querySelector('[aria-label="Previous year"]'));
    expect(head()).toBe('1 active day');
  });
});

describe('layout presets in edit mode', () => {
  const row = () => host.querySelector('[role="group"][aria-label="Layout presets"]');
  const cards = () => [...(row()?.querySelectorAll('button') ?? [])] as HTMLButtonElement[];
  const card = (name: string) => cards().find(b => (b.textContent ?? '').startsWith(name))!;
  const kinds = () =>
    [...host.querySelectorAll('[data-tile]')].map(t => (t as HTMLElement).dataset.tile!).sort();
  const toast = () => host.querySelector('[role="status"]');

  it('is not on the page until edit mode is on', async () => {
    await mount(grid());
    expect(row()).toBeNull();
  });

  it('offers one card per preset once editing', async () => {
    await mount(grid({ editing: true }));
    expect(cards()).toHaveLength(5);
    // every card states whether it is the current one, not only the one that is
    expect(cards().every(b => b.hasAttribute('aria-pressed'))).toBe(true);
  });

  it('marks the preset the home is already on', async () => {
    // a fresh home is the default layout, which is what Balanced is
    await mount(grid({ editing: true }));
    expect(card('Balanced').getAttribute('aria-pressed')).toBe('true');
    expect(card('Minimal').getAttribute('aria-pressed')).toBe('false');
  });

  it('replaces the whole home with the preset, and saves it', async () => {
    saved.mockClear();
    await mount(grid({ editing: true }));
    expect(kinds()).not.toEqual(['continue', 'left', 'loose', 'streak']);

    await click(card('Minimal'));
    expect(kinds()).toEqual(['continue', 'left', 'loose', 'streak']);
    // the tick moves with it, so the row says what the home is now rather than was
    expect(card('Minimal').getAttribute('aria-pressed')).toBe('true');
    expect(card('Balanced').getAttribute('aria-pressed')).toBe('false');

    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    const sent = saved.mock.calls.at(-1)![1] as { kind: string; media: string }[];
    expect(sent.map(w => w.kind).sort()).toEqual(['continue', 'left', 'loose', 'streak']);
    // a preset says nothing about what a tile counts, so each starts on All media
    expect(sent.every(w => w.media === 'all')).toBe(true);
  });

  it('puts the old home back when the undo is taken', async () => {
    await mount(grid({ editing: true }));
    const before = kinds();

    await click(card('Minimal'));
    expect(kinds()).not.toEqual(before);
    expect(toast()!.textContent).toContain('Minimal layout applied');

    await click([...toast()!.querySelectorAll('button')].find(b => b.textContent === 'Undo')!);
    // a preset throws away an arrangement that took a while to build; this is the
    // only way back that is not doing it again by hand
    expect(kinds()).toEqual(before);
    expect(toast()).toBeNull();
  });

  it('undoes one preset at a time when they are picked one after another', async () => {
    // each toast belongs to the preset that raised it, so undoing Social goes back to
    // Minimal rather than all the way to the home the user started the run on
    await mount(grid({ editing: true }));
    await click(card('Minimal'));
    await click(card('Social'));

    expect(toast()!.textContent).toContain('Social layout applied');
    await click([...toast()!.querySelectorAll('button')].find(b => b.textContent === 'Undo')!);
    expect(kinds()).toEqual(['continue', 'left', 'loose', 'streak']); // Minimal, the one just before
  });

  it('lets the undo go after a few seconds rather than sitting there for ever', async () => {
    await mount(grid({ editing: true }));
    await click(card('Minimal'));
    expect(toast()).not.toBeNull();

    await act(async () => void (await new Promise(r => setTimeout(r, 4700))));
    expect(toast()).toBeNull();
    // and the layout stays applied: the toast expiring is not a cancel
    expect(kinds()).toEqual(['continue', 'left', 'loose', 'streak']);
  });
});

describe('the four newest widgets', () => {
  // These four are the only widgets with a fetch of their own, so each test has to
  // start from nothing: a queued answer the previous test never reached would
  // otherwise turn up in this one.
  beforeEach(async () => {
    const d = await import('./data');
    for (const fn of [d.fetchHotTakes, d.fetchPicks, d.fetchTwins]) {
      vi.mocked(fn).mockReset().mockResolvedValue([] as never);
    }
    vi.mocked(d.skipRating).mockReset().mockResolvedValue(undefined as never);
    vi.mocked(d.fetchSkipped).mockReset().mockResolvedValue(new Set() as never);
  });

  const tile = (kind: string) => host.querySelector(`[data-tile="${kind}"]`)!;
  const text = (kind: string) => tile(kind).textContent ?? '';
  const btn = (kind: string, label: string) =>
    [...tile(kind).querySelectorAll('button')].find(b => (b.textContent ?? '').includes(label))!;

  const take = (over = {}) => ({
    mediaId: 7, title: 'Pentiment', type: 'game' as const, cover: null,
    yours: 2, theirs: 4.3, raters: 48, harsher: true, beat: 94, ...over
  });
  const pick = (over = {}) => ({
    mediaId: 11, title: 'Outer Wilds', type: 'game' as const, cover: null,
    match: 94, reason: 'Slow mystery about time', ...over
  });
  const twin = (over = {}) => ({
    id: 'u2', username: 'noor', avatar: null, shared: 39, agree: 34, match: 87,
    pick: { mediaId: 21, title: 'Aftersun', type: 'movie' as const, cover: null, rating: 5 },
    both: [] as number[],
    ...over
  });

  // ------------------------------------------------------------- hot takes

  it('Hot takes puts your score against the crowd, and names the gap', async () => {
    const { fetchHotTakes } = await import('./data');
    vi.mocked(fetchHotTakes).mockResolvedValue([take(), take({ mediaId: 8, title: 'Tunic' })] as never);
    await only('hot', 8, 2);
    await mount(grid({ items: [] }));

    expect(text('hot')).toContain('Pentiment');
    // both sides of the disagreement, and which way round it is
    expect(text('hot')).toContain('You 2');
    expect(text('hot')).toContain('All 4.3');
    expect(text('hot')).toContain('Harsher than 94% of players');
  });

  it('Hot takes calls the crowd by what they did with it', async () => {
    const { fetchHotTakes } = await import('./data');
    vi.mocked(fetchHotTakes).mockResolvedValue([
      take({ type: 'book', harsher: false, beat: 91 })
    ] as never);
    await only('hot', 8, 2);
    await mount(grid({ items: [] }));
    // you read a book, so the people who disagree are readers, not players
    expect(text('hot')).toContain('Kinder than 91% of readers');
  });

  it('Hot takes wraps around the arrows', async () => {
    const { fetchHotTakes } = await import('./data');
    vi.mocked(fetchHotTakes).mockResolvedValue([
      take(), take({ mediaId: 8, title: 'Tunic' })
    ] as never);
    await only('hot', 8, 2);
    await mount(grid({ items: [] }));

    await click([...tile('hot').querySelectorAll('[aria-label="Previous"]')][0]);
    // one back from the first is the last
    expect(text('hot')).toContain('Tunic');
  });

  it('Hot takes says you agree with everyone when a filter empties it', async () => {
    const { fetchHotTakes } = await import('./data');
    vi.mocked(fetchHotTakes).mockResolvedValue([] as never);
    const { loadLayout } = await import('./data');
    // the tile starts on Movies, which is the state the second empty state is for
    vi.mocked(loadLayout).mockResolvedValueOnce(
      [{ kind: 'hot', x: 0, y: 0, w: 8, h: 2, media: 'movie' }] as never
    );
    await mount(grid({ items: [] }));
    expect(text('hot')).toContain('You agree with everyone');
    expect(text('hot')).toContain('No movies where you’re a star or more off the average.');
  });

  // --------------------------------------------------- because you liked

  it('Because seeds from a ★5 and offers what it found', async () => {
    const { fetchPicks } = await import('./data');
    vi.mocked(fetchPicks).mockResolvedValue([pick()] as never);
    await only('because', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 3, title: 'Disco Elysium', rating: 5, ratedAt: '2026-11-02T12:00:00Z' })]
    }));

    expect(text('because')).toContain('Disco Elysium'); // the seed
    expect(text('because')).toContain('Outer Wilds'); // the pick
    expect(text('because')).toContain('Game, 94%');
    expect(tile('because').querySelector('[title="Slow mystery about time"]')).not.toBeNull();
  });

  it('Because asks a different seed when Another is pressed', async () => {
    const { fetchPicks } = await import('./data');
    vi.mocked(fetchPicks).mockResolvedValue([pick()] as never);
    await only('because', 12, 2);
    await mount(grid({
      items: [
        shelf({ mediaId: 3, title: 'Disco Elysium', rating: 5, ratedAt: '2026-11-02T12:00:00Z' }),
        shelf({ mediaId: 4, title: 'Return of the Obra Dinn', rating: 5, ratedAt: '2026-10-01T12:00:00Z' })
      ]
    }));
    // newest ★5 first
    expect(text('because')).toContain('Disco Elysium');

    await click(btn('because', 'Another'));
    expect(text('because')).toContain('Obra Dinn');
    expect(vi.mocked(fetchPicks).mock.calls.at(-1)![0]).toBe(4);
  });

  it('Because puts a pick on the backlog and says so', async () => {
    const { fetchPicks } = await import('./data');
    const { setShelfState } = await import('@/features/library/api');
    vi.mocked(fetchPicks).mockResolvedValue([pick()] as never);
    await only('because', 12, 2);
    await mount(grid({
      items: [shelf({ mediaId: 3, rating: 5, ratedAt: '2026-11-02T12:00:00Z' })]
    }));

    const add = btn('because', 'Want to play');
    expect(add.getAttribute('aria-pressed')).toBe('false');
    await click(add);
    expect(btn('because', 'On your list').getAttribute('aria-pressed')).toBe('true');
    expect(setShelfState).toHaveBeenCalledWith('me', 11, { status: 'not_started' });
  });

  it('will not knock a title you have since finished back to the backlog', async () => {
    // the suggestion can be a minute stale; the shelf is what counts
    const { fetchPicks } = await import('./data');
    const { setShelfState, cachedLibrary, removeFromLibrary } = await import('@/features/library/api');
    vi.mocked(fetchPicks).mockResolvedValue([pick()] as never);
    vi.mocked(cachedLibrary).mockReturnValue([{ mediaId: 11, status: 'finished', rating: 5 }] as never);
    await only('because', 12, 2);
    await mount(grid({ items: [shelf({ mediaId: 3, rating: 5, ratedAt: '2026-11-02T12:00:00Z' })] }));

    await click(btn('because', 'Want to play'));
    expect(setShelfState).not.toHaveBeenCalled();
    expect(removeFromLibrary).not.toHaveBeenCalled();
    vi.mocked(cachedLibrary).mockReturnValue([]);
  });

  it('Because tells you how to fill it when nothing is rated ★5', async () => {
    await only('because', 12, 2);
    await mount(grid({ items: [shelf({ rating: 3 })] }));
    expect(text('because')).toContain('No picks yet');
    expect(text('because')).toContain('Rate something ★5');
  });

  it('Because shows a skeleton while switching seeds', async () => {
    const { fetchPicks } = await import('./data');
    vi.mocked(fetchPicks).mockResolvedValue([
      { ...pick(), mediaId: 11, title: 'Outer Wilds', year: '2019', themes: ['Space', 'Mystery'] },
      { ...pick(), mediaId: 12, title: 'Return of the Obra Dinn', match: 86 }
    ] as never);

    await only('because', 12, 3);
    await mount(grid({
      items: [
        shelf({ mediaId: 3, title: 'Disco Elysium', rating: 5, ratedAt: '2026-11-02T12:00:00Z' }),
        shelf({ mediaId: 4, title: 'Portal 2', rating: 5, ratedAt: '2026-10-01T12:00:00Z' })
      ]
    }));
    expect(text('because')).toContain('Return of the Obra Dinn');

    let resolveNext!: (rows: unknown[]) => void;
    vi.mocked(fetchPicks).mockReturnValueOnce(
      new Promise(res => {
        resolveNext = res;
      }) as never
    );
    await click(btn('because', 'Another'));
    expect(tile('because').querySelector('[role="status"][aria-label="Updating recommendations"]')).not.toBeNull();
    await act(async () => resolveNext([pick()]));
  });

  it('Because renders compact strip cards at height 1', async () => {
    const { fetchPicks } = await import('./data');
    vi.mocked(fetchPicks).mockResolvedValue([pick()] as never);

    await only('because', 10, 1);
    await mount(grid({
      items: [shelf({ mediaId: 3, title: 'Disco Elysium', rating: 5, ratedAt: '2026-11-02T12:00:00Z' })]
    }));
    expect(text('because')).toContain('Outer Wilds');
    expect(btn('because', 'Want to play').getAttribute('aria-pressed')).toBe('false');
  });

  // --------------------------------------------------------- taste twin

  it('Taste twin shows the match, the agreement and what they loved', async () => {
    const { fetchTwins } = await import('./data');
    vi.mocked(fetchTwins).mockResolvedValue([twin()] as never);
    await only('twin', 8, 2);
    await mount(grid({ items: [] }));

    expect(text('twin')).toContain('noor');
    expect(text('twin')).toContain('87%');
    expect(text('twin')).toContain('Agree on 34 of 39');
    expect(text('twin')).toContain('Aftersun');
    // the ring is the match, said out loud for anyone who cannot see it
    expect(tile('twin').querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('87% match');
  });

  it('Taste twin steps to the next friend, and the backlog button goes with it', async () => {
    const { fetchTwins } = await import('./data');
    vi.mocked(fetchTwins).mockResolvedValue([
      twin(),
      twin({ id: 'u3', username: 'sam', match: 71, pick: { mediaId: 22, title: 'Outer Wilds', type: 'game', cover: null, rating: 5 } })
    ] as never);
    await only('twin', 8, 2);
    await mount(grid({ items: [] }));

    await click(btn('twin', 'Want to play'));
    expect(btn('twin', 'On your list')).toBeTruthy();

    await click(tile('twin').querySelector('[aria-label="Next twin"]'));
    expect(text('twin')).toContain('sam');
    // the pick changed, so the button must not still claim the last one was added
    expect(btn('twin', 'Want to play').getAttribute('aria-pressed')).toBe('false');
  });

  it('Taste twin shows what you both loved, once there are two of them', async () => {
    const { fetchTwins } = await import('./data');
    const items = [shelf({ mediaId: 1, title: 'Hades' }), shelf({ mediaId: 2, title: 'Arrival', type: 'movie' })];
    vi.mocked(fetchTwins).mockResolvedValue([twin({ both: [2, 1, 99] }), twin({ id: 'u3', username: 'sam', both: [1] })] as never);
    await only('twin', 8, 2);
    await mount(grid({ items }));
    // 99 is not on the shelf we hold, so it is left out rather than drawn empty
    expect([...tile('twin').querySelectorAll('[aria-label^="Open "]')].map(b => b.getAttribute('aria-label'))).toEqual(['Open Arrival', 'Open Hades']);
    expect(text('twin')).not.toContain('Loved ');

    await click(btn('twin', 'Next twin'));
    expect(text('twin')).toContain('sam');
    expect(text('twin')).not.toContain('You both loved');
    expect(text('twin')).toContain('Loved Aftersun');
  });

  it('Backlog check brings up the one picked from Next in line, and Keep goes on from there', async () => {
    await only('nudge', 8, 1);
    await mount(grid({ items: [1, 2, 3].map(n => shelf({ mediaId: n, title: `T${n}`, status: 'not_started', addedAt: `2020-01-0${n}T12:00:00Z` })) }));
    await click(tile('nudge').querySelector('[aria-label="Bring up T3"]'));
    expect(tile('nudge').querySelector('[aria-label="Open T3"]')).not.toBeNull();
    await click(btn('nudge', 'Keep'));
    expect(tile('nudge').querySelector('[aria-label="Open T1"]')).not.toBeNull();
    // one more is not a line
    expect(text('nudge')).not.toContain('Next in line');
  });

  it('Taste twin points at the friends page when there is no twin', async () => {
    await only('twin', 8, 2);
    await mount(grid({ items: [] }));
    expect(text('twin')).toContain('No taste twin yet');
    expect(btn('twin', 'Find friends')).toBeTruthy();
  });

  // --------------------------------------------------------- quick rate

  const finished = (over = {}) =>
    shelf({ status: 'finished', rating: 0, finishedAt: '2026-12-09T12:00:00Z', ...over });

  it('Quick rate queues what you finished but never rated, newest first', async () => {
    await only('qrate', 6, 2);
    await mount(grid({
      items: [
        finished({ mediaId: 1, title: 'Pentiment', finishedAt: '2026-12-01T12:00:00Z' }),
        finished({ mediaId: 2, title: 'Tunic', finishedAt: '2026-12-09T12:00:00Z' }),
        finished({ mediaId: 3, title: 'Rated already', rating: 4 })
      ]
    }));
    expect(text('qrate')).toContain('Tunic');
    expect(text('qrate')).not.toContain('Rated already'); // the rated one is not in the queue
  });

  it('Quick rate says watched for a film and finished for a book', async () => {
    await only('qrate', 6, 2);
    await mount(grid({ items: [finished({ type: 'movie', title: 'Aftersun' })] }));
    expect(text('qrate')).toContain('Watched');
    expect(text('qrate')).not.toContain('Finished');
  });

  it('Quick rate saves on one tap and moves to the next', async () => {
    const { setShelfState } = await import('@/features/library/api');
    vi.mocked(setShelfState).mockClear();
    await only('qrate', 6, 2);
    await mount(grid({
      items: [
        finished({ mediaId: 2, title: 'Tunic', finishedAt: '2026-12-09T12:00:00Z' }),
        finished({ mediaId: 1, title: 'Pentiment', finishedAt: '2026-12-01T12:00:00Z' })
      ]
    }));

    await click(tile('qrate').querySelector('[aria-label="Rate 4 of 5"]'));
    expect(setShelfState).toHaveBeenCalledWith('me', 2, { rating: 4 });
    // the next one takes its place without another tap
    expect(text('qrate')).toContain('Pentiment');
    expect(text('qrate')).toContain('Rated Tunic');
  });

  it('Quick rate rates in halves, like the rest of the app', async () => {
    const { setShelfState } = await import('@/features/library/api');
    vi.mocked(setShelfState).mockClear();
    await only('qrate', 6, 2);
    await mount(grid({ items: [finished({ mediaId: 2 })] }));

    await click(tile('qrate').querySelector('[aria-label="Rate 3.5 of 5"]'));
    expect(setShelfState).toHaveBeenCalledWith('me', 2, { rating: 3.5 });
  });

  it('Quick rate takes a rating back and puts the title in front again', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('qrate', 6, 2);
    await mount(grid({ items: [finished({ mediaId: 2, title: 'Tunic' })] }));

    await click(tile('qrate').querySelector('[aria-label="Rate 4 of 5"]'));
    expect(text('qrate')).toContain('Nothing to rate');

    vi.mocked(setShelfState).mockClear();
    await click(btn('qrate', 'Undo'));
    expect(setShelfState).toHaveBeenCalledWith('me', 2, { rating: 0 });
    expect(text('qrate')).toContain('Tunic');
  });

  it('Quick rate skips without rating, and the skip is written down', async () => {
    const { skipRating } = await import('./data');
    vi.mocked(skipRating).mockClear();
    await only('qrate', 6, 2);
    await mount(grid({ items: [finished({ mediaId: 2, title: 'Tunic' })] }));

    await click(btn('qrate', 'Skip'));
    // stamped on the row, not held in the page: a skip has to survive a reload
    expect(vi.mocked(skipRating).mock.calls[0][1]).toBe(2);
    expect(vi.mocked(skipRating).mock.calls[0][2]).toBeTypeOf('string');
    expect(text('qrate')).toContain('Skipped Tunic');

    await click(btn('qrate', 'Undo'));
    expect(vi.mocked(skipRating).mock.calls.at(-1)![2]).toBeNull();
  });

  it('Quick rate leaves out what was skipped on an earlier visit', async () => {
    const { fetchSkipped } = await import('./data');
    vi.mocked(fetchSkipped).mockResolvedValue(new Set([2]) as never);
    await only('qrate', 6, 2);
    await mount(grid({
      items: [
        finished({ mediaId: 2, title: 'Tunic' }),
        finished({ mediaId: 1, title: 'Pentiment' })
      ]
    }));
    expect(text('qrate')).toContain('Pentiment');
    expect(text('qrate')).not.toContain('Tunic');
  });

  it('Quick rate loses only its own memory when the skip column is missing', async () => {
    // the bug this guards: the skip list used to ride along on the library read, so
    // a database without the column yet showed empty shelves across the whole site
    const { fetchSkipped } = await import('./data');
    vi.mocked(fetchSkipped).mockRejectedValue(new Error('column does not exist') as never);
    await only('qrate', 6, 2);
    await mount(grid({ items: [finished({ mediaId: 2, title: 'Tunic' })] }));

    expect(text('qrate')).toContain('Tunic');
    expect(text('qrate')).not.toContain('column does not exist');
  });

  it('Quick rate offers to undo a skip on a one-row tile', async () => {
    await only('qrate', 6, 1);
    await mount(grid({ items: [finished({ mediaId: 2, title: 'Tunic' })] }));

    await click(btn('qrate', 'Skip'));
    expect(text('qrate')).toContain('Skipped Tunic');
    expect(btn('qrate', 'Undo')).toBeTruthy();
  });

  it('Quick rate still offers to undo a rating on a one-row tile', async () => {
    // a rating is a real write, so it keeps its undo at every size
    await only('qrate', 6, 1);
    await mount(grid({ items: [finished({ mediaId: 2, title: 'Tunic' })] }));

    await click(tile('qrate').querySelector('[aria-label="Rate 4 of 5"]'));
    expect(text('qrate')).toContain('Rated Tunic');
    expect(btn('qrate', 'Undo')).toBeTruthy();
  });

  it('Quick rate offers the skip undo once the tile is tall enough', async () => {
    await only('qrate', 6, 2);
    await mount(grid({ items: [finished({ mediaId: 2, title: 'Tunic' })] }));

    await click(btn('qrate', 'Skip'));
    expect(text('qrate')).toContain('Skipped Tunic');
    expect(btn('qrate', 'Undo')).toBeTruthy();
  });

  it('Quick rate is done when everything finished has a score', async () => {
    await only('qrate', 6, 2);
    await mount(grid({ items: [finished({ rating: 5 })] }));
    expect(text('qrate')).toContain('Nothing to rate');
  });

  it('Taste TV Portable renders an empty screen until rated, then shows top pick & dial readout', async () => {
    await only('tvport', 4, 2);
    await mount(grid({ items: [] }));
    expect(text('tvport')).toContain('Nothing to tune from yet');
    expect(btn('tvport', 'Rate something')).toBeTruthy();

    await mount(grid({ items: [finished({ mediaId: 1, title: 'Dishonored', rating: 5, favourited: true })] }));
    await act(async () => {});
    expect(text('tvport')).toContain('Thief II: The Metal Age');
    expect(tile('tvport').querySelectorAll('[role="slider"]')).toHaveLength(4);
  });

  it('Taste bingo builds a 4x4 card, fills current-month finished themes, and offers + Backlog picks', async () => {
    const { fetchBingoCard } = await import('./data');
    vi.mocked(fetchBingoCard).mockResolvedValueOnce([
      'Stealth', 'Sci-fi', 'Drama', 'Fantasy',
      'Mystery', 'Comedy', 'Horror', 'Thriller',
      'Romance', 'Historical', 'Crime & Heist', 'Survival',
      'Dystopian', 'Dark Fantasy', 'Revenge', 'Action & Adventure'
    ] as never);

    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    await only('bingo', 4, 2);
    await mount(
      grid({
        items: [
          finished({
            mediaId: 1,
            title: 'Dishonored',
            rating: 5,
            finishedAt: `${y}-${m}-05T12:00:00Z`
          })
        ]
      })
    );
    await act(async () => {});

    const cells = tile('bingo').querySelectorAll('[aria-label="Bingo card"] button');
    expect(cells).toHaveLength(16);
    expect(text('bingo')).toContain(`${now.toLocaleDateString(undefined, { month: 'long' })} bingo`);

    const emptyCell = [...cells].find(c => c.getAttribute('aria-label')?.includes(': empty')) as HTMLElement;
    expect(emptyCell).toBeTruthy();
    await click(emptyCell);
    await act(async () => {});
    expect(text('bingo')).toContain('Thief II: The Metal Age');
    expect(btn('bingo', 'Want to play')).toBeTruthy();
  });

  it('Taste bingo shows skeleton cells, not fallback themes, while the card loads', async () => {
    const { fetchBingoCard } = await import('./data');
    let resolveCard!: (v: null) => void;
    vi.mocked(fetchBingoCard).mockReturnValueOnce(new Promise(r => (resolveCard = r)) as never);
    await only('bingo', 4, 2);
    await mount(grid({ items: [] }));
    expect(tile('bingo').querySelectorAll('[aria-label="Bingo card"] button')).toHaveLength(0);
    for (const fallback of ['Cyberpunk', 'Western', 'Musical', 'Documentary']) {
      expect(text('bingo')).not.toContain(fallback);
    }
    await act(async () => resolveCard(null));
  });

  it('Taste bingo does not refetch its card when the shelf changes', async () => {
    const { fetchBingoCard } = await import('./data');
    vi.mocked(fetchBingoCard).mockClear();
    await only('bingo', 4, 2);
    await mount(grid({ items: [] }));
    await act(async () => {});
    await mount(grid({ items: [finished({ mediaId: 3, title: 'Prey', rating: 4 })] }));
    await act(async () => {});
    expect(fetchBingoCard).toHaveBeenCalledTimes(1);
  });

  it('Taste bingo rolls back and says so when + Backlog fails', async () => {
    const { fetchBingoCard } = await import('./data');
    const { setShelfState } = await import('@/features/library/api');
    vi.mocked(fetchBingoCard).mockResolvedValueOnce([
      'Stealth', 'Sci-fi', 'Drama', 'Fantasy',
      'Mystery', 'Comedy', 'Horror', 'Thriller',
      'Romance', 'Historical', 'Crime & Heist', 'Survival',
      'Dystopian', 'Dark Fantasy', 'Revenge', 'Action & Adventure'
    ] as never);
    vi.mocked(setShelfState).mockRejectedValueOnce(new Error('offline'));
    await only('bingo', 4, 2);
    await mount(grid({ items: [] }));
    await act(async () => {});
    const cell = tile('bingo').querySelector('[aria-label="Bingo card"] button') as HTMLElement;
    await click(cell);
    await act(async () => {});
    await click(btn('bingo', 'Want to play'));
    await act(async () => {});
    expect(tile('bingo').querySelector('[role="alert"]')).not.toBeNull();
    expect(btn('bingo', 'Want to play')).toBeTruthy();
  });
});
