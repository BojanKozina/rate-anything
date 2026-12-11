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

vi.mock('./data', () => ({
  // nothing kept between tests: each one starts from the loadLayout mock below
  cachedLayout: vi.fn(() => null),
  cachedThemes: () => null,
  cachedFriends: () => null,
  clearWidgetCache: () => {},
  loadLayout: vi.fn(async () => defaultLayout()),
  saveLayout: vi.fn(async (...args: unknown[]) => void saved(...args)),
  fetchThemes: vi.fn(async () => new Map([[1, ['Stealth', 'Sci-fi']]])),
  fetchFriendFeed: vi.fn(async () => [])
}));

// api.ts boots a Supabase client at import time, which needs a browser it does not
// have here. The grid only uses these four.
vi.mock('@/features/library/api', () => ({
  STATUS: {
    notStarted: 'not_started', shelved: 'shelved', inProgress: 'in_progress',
    finished: 'finished', gaveUp: 'gave_up'
  },
  errText: (_e: unknown, fallback: string) => fallback,
  libraryOwner: () => 'me',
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
    expect(host.textContent).toContain('Pick up where you left off');
    expect(host.textContent).toContain('Your ratings');
  });

  it('shows its own empty state rather than nothing at all', async () => {
    const all: Widget[] = KINDS.map((kind, i) => ({ kind, x: 0, y: i, w: 12, h: 2, media: 'all' }));
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce(all);

    await mount(grid());
    expect(host.textContent).toContain('You’re all caught up.');
    expect(host.textContent).toContain('Heart something and it lands here.');
    expect(host.textContent).toContain('Follow someone and what they log turns up here.');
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
    expect(host.textContent).toContain('Reset to default');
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

const press = async (el: Element, key: string, shiftKey = false) => {
  await act(async () => {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
  });
};

/** A sheet card, by the size group it holds — the card itself is the drag handle. */
const cardFor = (kind: 'streak' | 'friends' | 'spin' | 'nudge' | 'year') => {
  const label = { streak: 'Activity', friends: 'Friends', spin: 'Can’t pick?', nudge: 'Backlog check', year: 'Year so far' }[kind];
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
    // one dot per item, the first one current — the counter that used to say this
    // squeezed the title down to "Pick up where yo…"
    expect(host.querySelectorAll('[aria-label^="Show "]')).toHaveLength(2);
    expect(host.querySelector('[aria-current="true"]')!.getAttribute('aria-label')).toBe('Show Dishonored 2');
    expect(host.textContent).not.toContain('1 of 2');
    expect(host.textContent).toContain('Pick up where you left off');
  });

  it('Continue wraps around with the arrows', async () => {
    await only('continue');
    await mount(grid({
      items: [shelf({ mediaId: 1, title: 'First' }), shelf({ mediaId: 2, title: 'Second' })]
    }));
    await click(host.querySelector('[aria-label="Previous"]'));
    // back one from the first lands on the last, not out of bounds
    expect(host.querySelector('[aria-current="true"]')!.getAttribute('aria-label')).toBe('Show Second');
    expect(host.textContent).toContain('Second');
  });

  it('Continue marks a thing finished through the shelf, not behind its back', async () => {
    const { setShelfState } = await import('@/features/library/api');
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood' })] }));

    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Mark finished')!);
    expect(setShelfState).toHaveBeenCalledWith(
      'me', 7, expect.objectContaining({ status: 'finished' })
    );
    expect(host.textContent).toContain('Undo');
  });

  it('keeps the undo reachable when the last in-progress item is finished', async () => {
    // the empty state replaces the carousel, and the toast lives inside the carousel
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 7, title: 'Darkwood' })] }));

    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Mark finished')!);
    // what really follows: the shelf cache updates and the item leaves the carousel.
    // Same tree, new props, so the widget keeps the undo it is holding.
    await mount(grid({ items: [] }));
    expect(host.textContent).toContain('You’re all caught up.');
    expect(host.textContent).toContain('Undo last');
  });

  it('Activity says there is no streak rather than “0-day streak”', async () => {
    await only('streak', 12, 2);
    await mount(grid({ items: [] }));
    expect(host.textContent).toContain('No streak yet');
    expect(host.textContent).not.toContain('0-day streak');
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
    expect(host.textContent).toContain('2-day streak');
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
    expect(text).toContain('Games1');
    expect(text).toContain('Books1');
    expect(text).toContain('Movies0');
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
    expect(host.textContent).toContain('Backlog sorted.');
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
});

describe('the media filter', () => {
  const twoKinds = [
    shelf({ mediaId: 1, title: 'A Game' }),
    shelf({ mediaId: 2, title: 'A Book', type: 'book' })
  ];

  const openFilter = async () => {
    await click(host.querySelector('[aria-label^="Filter: "]'));
  };

  it('appears on every widget', async () => {
    await mount(grid());
    expect(host.querySelectorAll('[aria-label^="Filter: "]')).toHaveLength(defaultLayout().length);
  });

  it('narrows the widget to one medium', async () => {
    await only('continue');
    await mount(grid({ items: twoKinds }));
    expect(host.querySelectorAll('[aria-label^="Show "]')).toHaveLength(2);

    await openFilter();
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent?.includes('Books'))!);
    // one left, so the dots go away entirely
    expect(host.querySelectorAll('[aria-label^="Show "]')).toHaveLength(0);
    expect(host.textContent).toContain('A Book');
  });

  it('says so rather than going blank when the filter empties it', async () => {
    await only('continue');
    await mount(grid({ items: [shelf({ mediaId: 1, type: 'game' })] }));
    await openFilter();
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent?.includes('Movies'))!);
    expect(host.textContent).toContain('No movies in progress.');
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

    await click(host.querySelector('[aria-label="Remove Favourites"]'));
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(before - 1);
    expect(host.textContent).not.toContain('Favourites removed');

    // nothing is lost: it goes straight back into the sheet to be dragged out again
    await openSheet();
    expect(host.querySelector('[role="dialog"]')!.textContent).toContain('Favourites');
  });

  it('saves the removal rather than waiting on an undo window', async () => {
    await mount(grid({ editing: true }));
    await click(host.querySelector('[aria-label="Remove Favourites"]'));
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved.mock.calls.at(-1)![1]).not.toContainEqual(expect.objectContaining({ kind: 'favs' }));
  });

  it('adds a widget from the sheet at its default size', async () => {
    await mount(grid({ editing: true }));
    expect(host.querySelector('[data-tile="streak"]')).toBeNull();

    await openSheet();
    // Enter on the card is the keyboard route now the Add button is gone
    await press(cardFor('streak'), 'Enter');

    expect(host.querySelector('[data-tile="streak"]')).not.toBeNull();
    // and it is gone from the sheet, because it is on the home now
    await openSheet();
    expect(host.querySelector('[role="dialog"]')!.textContent).not.toContain('Activity');
  });

  it('pre-selects a widget’s default size, not the smallest it allows', async () => {
    // Activity is [6,12,1,2] and defaults to 8x1; sizeOptions is ordered by area, so
    // the first button is 6x1 and taking it would place every widget undersized
    await mount(grid({ editing: true }));
    await openSheet();
    const sizes = host.querySelector('[aria-label="Activity size"]')!;
    const on = [...sizes.querySelectorAll('[role="radio"]')].find(b => b.getAttribute('aria-checked') === 'true');
    expect(on!.textContent).toBe('8×1');

    await press(cardFor('streak'), 'Enter');
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));
    expect(saved.mock.calls.at(-1)![1])
      .toContainEqual(expect.objectContaining({ kind: 'streak', w: 8, h: 1 }));
  });

  it('moves a focused tile with the arrow keys and announces it', async () => {
    await mount(grid({ editing: true }));
    const tile = host.querySelector('[data-tile="continue"]')!;

    await press(tile, 'ArrowRight');
    expect(host.querySelector('[aria-live="polite"]')!.textContent)
      .toBe('Continue moved to column 2, row 1');
  });

  it('resizes with shift and the arrows, stopping at the widget’s limit', async () => {
    await only('otd', 6, 1); // otd maxes out at 6 wide
    await mount(grid({ editing: true, items: [] }));
    const tile = host.querySelector('[data-tile="otd"]')!;

    await press(tile, 'ArrowRight', true);
    expect(host.querySelector('[aria-live="polite"]')!.textContent)
      .toBe('On this day resized to 6 by 1, Half');
  });

  it('never lets the keyboard push a tile off the grid', async () => {
    await only('otd', 4, 1);
    await mount(grid({ editing: true, items: [] }));
    const tile = host.querySelector('[data-tile="otd"]')!;

    for (let i = 0; i < 20; i++) await press(tile, 'ArrowRight');
    // 12 columns, 4 wide: the furthest left edge is column 9
    expect(host.querySelector('[aria-live="polite"]')!.textContent)
      .toBe('On this day moved to column 9, row 1');
  });

  it('puts the default arrangement back', async () => {
    await only('otd', 4, 1);
    await mount(grid({ editing: true }));
    expect(host.querySelectorAll('[data-tile]')).toHaveLength(1);

    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Reset to default')!);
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
    [...host.querySelectorAll('.border-dashed.absolute')].map(box).sort((a, b) =>
      a.top - b.top || a.left - b.left
    )[y * 12 + x];

  it('is only drawn while editing', async () => {
    await mount(grid());
    expect(host.querySelectorAll('.border-dashed.absolute')).toHaveLength(0);
  });

  it('draws twelve columns and stops where the tiles stop', async () => {
    await only('otd', 4, 1);
    await mount(grid({ editing: true }));
    // one row of layout and nothing under it: edit mode used to add six spare rows,
    // which is a screenful of empty page to scroll through holding a widget
    expect(host.querySelectorAll('.border-dashed.absolute')).toHaveLength(12 * 1);
  });

  it('still gives an empty home somewhere to aim', async () => {
    const { loadLayout } = await import('./data');
    vi.mocked(loadLayout).mockResolvedValueOnce([] as never);
    await mount(grid({ editing: true }));
    // nothing to take its height from, so this is the one home that gets rows of
    // its own — without them the first widget has nothing to be dropped onto
    expect(host.querySelectorAll('.border-dashed.absolute')).toHaveLength(12 * 6);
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
    expect(b.left - (a.left + a.width)).toBe(18);
    expect(cellAt(0, 1).top - (a.top + a.height)).toBe(18);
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
    expect(host.textContent).toContain('Shelved over a month ago');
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
    expect(host.textContent).toContain('Backlog sorted.');

    // widening brings back things already judged, so the counter has to reset
    await pick('A month');
    expect(host.textContent).toContain('1 of 2');
    expect(host.textContent).not.toContain('Backlog sorted.');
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
    expect(host.textContent).toContain('1finished so far');

    await click(host.querySelector('[aria-label^="Year: "]'));
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent === '2024')!);
    expect(host.textContent).toContain('2finished');
    expect(host.textContent).not.toContain('finished so far'); // 2024 is over
    expect(host.textContent).toContain('Books1');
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
    await click(host.querySelector('[data-tile="otd"] [aria-label^="Filter"]'));
    await click([...host.querySelectorAll('[role="menuitemradio"]')].find(b => b.textContent === 'Books')!);
    await dbl(document.body);
    // the page reacts to onEditing(false) by re-rendering with editing off
    await mount(grid({ editing: false, onEditing }));

    expect(saved).toHaveBeenCalledWith('me', expect.arrayContaining([
      expect.objectContaining({ kind: 'otd', media: 'book' })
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

  it('puts the header across the tile, above the cover, not beside it', async () => {
    await only('continue');
    await mount(grid({ items: two }));
    const cover = host.querySelector('[aria-label="Open Metal Gear Solid V"]')!;
    const title = [...host.querySelectorAll('span')].find(n => n.textContent === 'Pick up where you left off')!;

    // the header used to live in the text column, which started after the cover
    expect(cover.parentElement!.contains(title)).toBe(false);
    expect(title.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('centres the dots under the whole tile, not under the text', async () => {
    await only('continue');
    await mount(grid({ items: two }));
    const dots = host.querySelector('[aria-label="Show Iron Gold"]')!.parentElement!;
    expect(dots.className).toContain('justify-center');
    // a sibling of the cover row, so they count the cover too
    expect(dots.contains(host.querySelector('[aria-label="Open Metal Gear Solid V"]'))).toBe(false);
  });

  it('spells the filter out in full', async () => {
    await only('continue');
    await mount(grid({ items: two }));
    expect(host.querySelector('[aria-label="Filter: All media"]')!.textContent).toContain('All media');
  });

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

describe('dragging a widget out of the sheet', () => {
  const openWith = async (kind: 'streak' = 'streak') => {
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
    // Activity defaults to 8x1, and Continue in the default layout is also 8 wide,
    // so the ghost has to measure exactly the same as a real tile of that span
    const eightWide = box(host.querySelector('[data-tile="continue"]')!.closest('.react-grid-item')!).width;
    expect(Math.round(parseFloat(ghostEl()!.style.width))).toBe(eightWide);
    expect(ghostEl()!.style.height).toBe('180px');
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
    expect(host.querySelector('[data-tile="streak"]')).not.toBeNull();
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
    const streak = placed.find(w => w.kind === 'streak')!;
    expect(streak).toMatchObject({ w: 8, h: 1 });
    // dropped low and right, so not the top-left hole firstFree would have picked
    expect(streak.y).toBeGreaterThan(0);
  });

  it('throws it away when released over the cancel strip', async () => {
    const card = await openWith();
    await grab(card);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200); // over the grid first
    expect(host.querySelector('[data-tile="streak"]')).not.toBeNull();

    await pointer('pointermove', 400, window.innerHeight - 20);
    expect(host.querySelector('[data-tile="streak"]')).toBeNull();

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
    expect(host.querySelector('[data-tile="streak"]')).toBeNull();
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
    expect(host.querySelector('[data-tile="streak"]')).toBeNull();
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
    const six = [...card.querySelectorAll('[role="radio"]')].find(b => b.textContent === '6×1')!;
    await act(async () => {
      six.dispatchEvent(
        new window.MouseEvent('pointerdown', { bubbles: true, clientX: 400, clientY: 900, button: 0 })
      );
    });
    await pointer('pointermove', 460, 820);
    expect(ghostEl()).toBeNull();

    await click(six);
    expect(card.textContent).toContain('6×1');
  });
});

describe('the cancel rail', () => {
  it('spans the window and grows when the pointer reaches it', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    const card = cardFor('streak');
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
    await grab(cardFor('streak'));
    await pointer('pointermove', 430, 880);
    expect(plus()).toBeNull();

    await pointer('pointerup', 430, 880);
    expect(plus()).not.toBeNull();
  });
});

describe('the drag ghost', () => {
  it('is under the pointer on its very first paint', async () => {
    // it used to paint once at the window's top-left: the ghost only exists after
    // React commits, a frame after the move that lifted it
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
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
    await grab(cardFor('streak'), 400, 900);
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
    await grab(cardFor('streak'), 400, 900);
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
    await grab(cardFor('streak'), 400, 900);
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

  it('adds no empty page under a home that has tiles on it', async () => {
    // a widget in hand used to mean six spare rows below the grid — over a thousand
    // pixels of nothing, which the page could scroll down into
    await mount(grid({ editing: true }));
    stubGrid();
    expect(pad()).toBe('');

    const before = host.querySelectorAll('.border-dashed.absolute').length;
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 300);

    // and the underlay still sits the drag out rather than rebuilding every cell
    expect(host.querySelectorAll('.border-dashed.absolute').length).toBe(before);
    expect(pad()).toBe('');

    await pointer('pointerup', 400, 300);
    expect(pad()).toBe('');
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
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    // parked deep in what used to be the autoscroll band, for plenty of frames
    await pointer('pointermove', 430, window.innerHeight - 100);
    await act(async () => void (await new Promise(r => setTimeout(r, 200))));
    expect(host.scrollTop).toBe(0);
  });

  it('still drops, rather than clamping, when aimed below everything', async () => {
    await only('otd', 4, 1); // one row, so the old clamp sat at row 1
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);

    // row 2: past the end of the layout, and nowhere near the rail
    await pointer('pointermove', 100, 2 * 198 + 20);
    await pointer('pointerup', 100, 2 * 198 + 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    const placed = saved.mock.calls.at(-1)![1] as { kind: string; y: number }[];
    expect(placed.map(w => w.kind)).toContain('streak');
    // the grid compacts, so it settles under the tile that was already there
    expect(placed.find(w => w.kind === 'streak')!.y).toBe(1);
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
    expect(host.querySelectorAll('.border-dashed.absolute')).toHaveLength(12 * 6);

    stubGrid();
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 100, 20);
    await pointer('pointerup', 100, 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    const placed = saved.mock.calls.at(-1)![1] as { kind: string }[];
    expect(placed.map(w => w.kind)).toEqual(['streak']);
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
    await grab(cardFor('streak'), 400, 900);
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
    expect(placed.map(w => w.kind)).not.toContain('streak');
  });
});

describe('the landing spot', () => {
  it('is an outline, not a second live copy of the widget', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);

    const landing = host.querySelector('[data-landing]')!;
    expect(landing.getAttribute('data-tile')).toBe('streak');
    // the ghost under the pointer is the widget; the grid only shows where it goes
    expect(landing.textContent).toBe('');
    expect(landing.querySelector('.border-dashed')).not.toBeNull();
  });

  it('is gone once the widget is down', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);
    await pointer('pointerup', 400, 200);

    expect(host.querySelector('[data-landing]')).toBeNull();
    expect(host.querySelector('[data-tile="streak"]')!.textContent).toContain('Activity');
  });
});

describe('releasing on the rail', () => {
  it('does not add the widget', async () => {
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    // over the grid first, so a slot is picked, then down onto the rail
    await pointer('pointermove', 400, 200);
    await pointer('pointermove', 400, window.innerHeight - 20);
    await pointer('pointerup', 400, window.innerHeight - 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    expect(host.querySelector('[data-tile="streak"]')).toBeNull();
    const placed = (saved.mock.calls.at(-1)?.[1] ?? []) as { kind: string }[];
    expect(placed.map(w => w.kind)).not.toContain('streak');
  });

  it('does not add it when the release is the only thing that reached the rail', async () => {
    // a quick flick down arrives as a pointerup with no pointermove in the band —
    // deciding from the last move the browser bothered to send placed the widget at
    // the slot the pointer had already left
    await mount(grid({ editing: true }));
    stubGrid();
    await openSheet();
    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    await pointer('pointermove', 400, 200);
    await pointer('pointerup', 400, window.innerHeight - 20);
    await act(async () => void (await new Promise(r => setTimeout(r, 900))));

    expect(host.querySelector('[data-tile="streak"]')).toBeNull();
    const placed = (saved.mock.calls.at(-1)?.[1] ?? []) as { kind: string }[];
    expect(placed.map(w => w.kind)).not.toContain('streak');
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

    await grab(cardFor('streak'), 400, 900);
    await pointer('pointermove', 430, 880);
    // a second finger on a second card, with the first never released. Without ending
    // the first drag, its six window listeners are unreachable for ever and both of
    // the wheel handlers scroll the same page.
    await grab(cardFor('spin'), 400, 900);
    await pointer('pointermove', 430, 880);

    await wheel(300);
    expect(host.scrollTop).toBe(300);
  });
});
