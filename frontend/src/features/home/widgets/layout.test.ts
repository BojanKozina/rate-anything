import { describe, expect, it } from 'vitest';
import {
  COLS,
  DEF_SIZE,
  KINDS,
  LAYOUTS,
  LIM,
  NAMES,
  NARROW_COLS,
  narrowed,
  bottom,
  colWidth,
  compactUp,
  defaultLayout,
  presetLayout,
  samePlaces,
  dropCell,
  firstFree,
  ghostSize,
  fits,
  hash,
  overGrid,
  overlaps,
  resolve,
  sizeName,
  sizeOptions,
  validate
} from './layout';
import type { Kind, Widget } from './layout';

const w = (kind: Kind, x: number, y: number, ww: number, h: number): Widget =>
  ({ kind, x, y, w: ww, h, media: 'all' });

describe('the widget catalogue', () => {
  it('names and describes every kind', () => {
    // a missing entry renders a blank card in the add sheet rather than throwing
    for (const k of KINDS) {
      expect(NAMES[k]).toBeTruthy();
      expect(LIM[k]).toHaveLength(4);
      expect(DEF_SIZE[k]).toHaveLength(2);
    }
  });

  it('gives every widget a default size it is actually allowed', () => {
    // the add sheet places the default without asking, so a default outside the
    // limits would create a tile that validate() then throws the whole layout out for
    for (const k of KINDS) {
      const [dw, dh] = DEF_SIZE[k];
      expect(fits(k, dw, dh), k).toBe(true);
    }
  });

  it('keeps min under max and inside the grid', () => {
    for (const k of KINDS) {
      const [minW, maxW, minH, maxH] = LIM[k];
      expect(minW).toBeLessThanOrEqual(maxW);
      expect(minH).toBeLessThanOrEqual(maxH);
      expect(maxW).toBeLessThanOrEqual(COLS);
    }
  });

  it('offers at least one named size for every widget', () => {
    // with no preset inside a widget's limits the size buttons would be an empty row
    for (const k of KINDS) expect(sizeOptions(k).length, k).toBeGreaterThan(0);
  });
});

describe('sizeOptions', () => {
  it('never offers a size the widget forbids', () => {
    for (const k of KINDS) for (const [sw, sh] of sizeOptions(k)) expect(fits(k, sw, sh), k).toBe(true);
  });

  it('always includes the default, even when four larger ones also fit', () => {
    for (const k of KINDS) {
      const [dw, dh] = DEF_SIZE[k];
      expect(sizeOptions(k).some(([sw, sh]) => sw === dw && sh === dh), k).toBe(true);
    }
  });

  it('shows at most four, ordered by area', () => {
    for (const k of KINDS) {
      const opts = sizeOptions(k);
      expect(opts.length).toBeLessThanOrEqual(4);
      const areas = opts.map(([sw, sh]) => sw * sh);
      expect([...areas].sort((a, b) => a - b)).toEqual(areas);
    }
  });
});

describe('sizeName', () => {
  it('names the sizes on the preset list', () => {
    expect(sizeName(8, 2)).toBe('Large');
    expect(sizeName(12, 3)).toBe('Hero');
    expect(sizeName(3, 1)).toBe('Mini');
  });

  it('calls anything else Custom, rather than showing nothing', () => {
    expect(sizeName(5, 2)).toBe('Custom');
    expect(sizeName(7, 1)).toBe('Custom');
  });
});

describe('overlaps', () => {
  it('is false for boxes that only touch', () => {
    // two tiles side by side share an edge; treating that as a collision would make
    // every drop push its neighbour down
    expect(overlaps(w('otd', 0, 0, 4, 1), w('spin', 4, 0, 4, 1))).toBe(false);
    expect(overlaps(w('otd', 0, 0, 4, 1), w('spin', 0, 1, 4, 1))).toBe(false);
  });

  it('is true for any shared cell', () => {
    expect(overlaps(w('otd', 0, 0, 4, 2), w('spin', 3, 1, 4, 1))).toBe(true);
    expect(overlaps(w('otd', 0, 0, 12, 3), w('spin', 5, 1, 3, 1))).toBe(true);
  });
});

describe('the default layout', () => {
  const def = defaultLayout();

  it('places seven widgets, none overlapping', () => {
    expect(def).toHaveLength(7);
    for (const a of def) {
      for (const b of def) {
        if (a.kind !== b.kind) expect(overlaps(a, b), `${a.kind} over ${b.kind}`).toBe(false);
      }
    }
  });

  it('stays inside twelve columns', () => {
    for (const i of def) expect(i.x + i.w).toBeLessThanOrEqual(COLS);
  });

  it('survives its own validator', () => {
    // the one layout that must never be rejected, or a fresh account loops on reset
    expect(validate(def)).toEqual(def);
  });

  it('gives every tile the unfiltered view to start with', () => {
    for (const i of def) expect(i.media).toBe('all');
  });
});

describe('validate', () => {
  const good = [{ kind: 'otd', x: 0, y: 0, w: 4, h: 1, media: 'book' }];

  it('keeps a layout that is entirely sound', () => {
    expect(validate(good)).toEqual([{ kind: 'otd', x: 0, y: 0, w: 4, h: 1, media: 'book' }]);
  });

  it('falls back on null, a non-array and an empty list', () => {
    // null is what a profile that has never been edited stores
    expect(validate(null)).toEqual(defaultLayout());
    expect(validate(undefined)).toEqual(defaultLayout());
    expect(validate({ kind: 'otd' })).toEqual(defaultLayout());
    expect(validate([])).toEqual(defaultLayout());
    expect(validate('[]')).toEqual(defaultLayout());
  });

  it('rejects a widget that no longer exists', () => {
    // a kind dropped in a later release, still sitting in someone's saved layout
    expect(validate([...good, { kind: 'horoscope', x: 4, y: 0, w: 4, h: 1 }])).toEqual(defaultLayout());
  });

  it('rejects a size outside the widget’s limits', () => {
    expect(validate([{ kind: 'otd', x: 0, y: 0, w: 12, h: 1 }])).toEqual(defaultLayout()); // maxW 6
    expect(validate([{ kind: 'year', x: 0, y: 0, w: 4, h: 1 }])).toEqual(defaultLayout()); // minH 2
  });

  it('rejects a tile hanging off the right edge', () => {
    expect(validate([{ kind: 'otd', x: 9, y: 0, w: 4, h: 1 }])).toEqual(defaultLayout());
  });

  it('rejects negative and fractional coordinates', () => {
    expect(validate([{ kind: 'otd', x: -1, y: 0, w: 4, h: 1 }])).toEqual(defaultLayout());
    expect(validate([{ kind: 'otd', x: 0, y: -2, w: 4, h: 1 }])).toEqual(defaultLayout());
    expect(validate([{ kind: 'otd', x: 0.5, y: 0, w: 4, h: 1 }])).toEqual(defaultLayout());
    expect(validate([{ kind: 'otd', x: 0, y: 0, w: 4, h: NaN }])).toEqual(defaultLayout());
  });

  it('rejects the same widget twice', () => {
    // the add sheet cannot produce this, but a hand-edited row can, and RGL would
    // render two tiles under one key
    expect(validate([...good, { kind: 'otd', x: 4, y: 0, w: 4, h: 1 }])).toEqual(defaultLayout());
  });

  it('does not throw a layout away over an unreadable filter', () => {
    // the filter only decides what one tile counts; losing the arrangement over it
    // would cost the user far more than the dropdown resetting
    expect(validate([{ kind: 'otd', x: 0, y: 0, w: 4, h: 1, media: 'vhs' }])[0].media).toBe('all');
    expect(validate([{ kind: 'otd', x: 0, y: 0, w: 4, h: 1 }])[0].media).toBe('all');
  });

  it('ignores extra keys, so an older stored shape still loads', () => {
    const withId = [{ id: 'otd', kind: 'otd', x: 0, y: 0, w: 4, h: 1, media: 'all' }];
    expect(validate(withId)).toEqual([{ kind: 'otd', x: 0, y: 0, w: 4, h: 1, media: 'all' }]);
  });
});

describe('bottom', () => {
  it('is the row just past the lowest tile', () => {
    expect(bottom([w('otd', 0, 0, 4, 1), w('spin', 0, 3, 4, 2)])).toBe(5);
  });

  it('is zero for an empty home', () => {
    expect(bottom([])).toBe(0);
  });
});

describe('compactUp', () => {
  it('floats everything to the top, in the order it sits in', () => {
    const list = [w('continue', 0, 3, 8, 1), w('otd', 0, 7, 4, 1)];
    const out = compactUp(list);
    expect(out.find(i => i.kind === 'continue')!.y).toBe(0);
    expect(out.find(i => i.kind === 'otd')!.y).toBe(1);
  });

  it('stops a tile under whatever is actually above it, not at the top', () => {
    const list = [w('continue', 0, 0, 8, 2), w('otd', 0, 5, 4, 1)];
    expect(compactUp(list).find(i => i.kind === 'otd')!.y).toBe(2);
  });

  it('lets a tile rise past one that does not share its columns', () => {
    const list = [w('continue', 0, 0, 8, 2), w('otd', 8, 6, 4, 1)];
    expect(compactUp(list).find(i => i.kind === 'otd')!.y).toBe(0);
  });

  it('leaves an already-compact layout untouched', () => {
    const list = defaultLayout();
    expect(compactUp(list)).toEqual(list);
  });

  it('never makes two tiles overlap', () => {
    const list = [
      w('continue', 0, 2, 8, 2), w('year', 8, 4, 4, 2),
      w('taste', 0, 9, 8, 1), w('otd', 8, 1, 4, 1), w('spin', 4, 6, 4, 1)
    ];
    const out = compactUp(list);
    for (const a of out) for (const b of out) {
      if (a.kind !== b.kind) expect(overlaps(a, b), `${a.kind} over ${b.kind}`).toBe(false);
    }
    expect(Math.min(...out.map(i => i.y))).toBe(0);
  });

  it('keeps the input order, so React never re-keys the whole grid', () => {
    const list = [w('otd', 0, 4, 4, 1), w('continue', 0, 1, 8, 1)];
    expect(compactUp(list).map(i => i.kind)).toEqual(['otd', 'continue']);
  });
});

describe('firstFree', () => {
  it('fills a gap before going to the bottom', () => {
    // the whole point of free placement: a hole the user left is still usable
    const list = [w('continue', 0, 0, 8, 1), w('otd', 0, 1, 4, 1)];
    expect(firstFree(list, 4, 1)).toEqual({ x: 8, y: 0 });
  });

  it('scans left to right, then down', () => {
    const list = [w('continue', 0, 0, 4, 1)];
    expect(firstFree(list, 4, 1)).toEqual({ x: 4, y: 0 });
  });

  it('goes below everything when no row has room', () => {
    const list = [w('continue', 0, 0, 12, 2)];
    expect(firstFree(list, 6, 1)).toEqual({ x: 0, y: 2 });
  });

  it('never returns a spot that hangs off the right edge', () => {
    const list = [w('continue', 0, 0, 8, 1)];
    const spot = firstFree(list, 6, 1);
    expect(spot.x + 6).toBeLessThanOrEqual(COLS);
  });

  it('puts the first widget at the origin', () => {
    expect(firstFree([], 8, 2)).toEqual({ x: 0, y: 0 });
  });
});

describe('resolve', () => {
  it('leaves a layout with no collisions exactly as it is', () => {
    const list = [w('continue', 0, 0, 8, 2), w('year', 8, 0, 4, 2)];
    expect(resolve(list, 'continue')).toEqual(list);
  });

  it('pins the moved tile and pushes what it lands on straight down', () => {
    const list = [w('otd', 0, 0, 4, 1), w('continue', 0, 0, 8, 1)];
    const out = resolve(list, 'continue');
    expect(out.find(i => i.kind === 'continue')).toMatchObject({ x: 0, y: 0 });
    expect(out.find(i => i.kind === 'otd')).toMatchObject({ x: 0, y: 1 });
  });

  it('cascades a push through a stack', () => {
    // dropping a tall tile on a column of three must move all three, not just the first
    const list = [
      w('otd', 0, 0, 4, 1),
      w('spin', 0, 1, 4, 1),
      w('nudge', 0, 2, 4, 1),
      w('continue', 0, 0, 8, 2)
    ];
    const out = resolve(list, 'continue');
    expect(out.find(i => i.kind === 'otd')!.y).toBe(2);
    expect(out.find(i => i.kind === 'spin')!.y).toBe(3);
    expect(out.find(i => i.kind === 'nudge')!.y).toBe(4);
  });

  it('pulls a stranded tile back up instead of leaving it at the bottom', () => {
    // the whole point of compaction: nothing sits below empty space
    const list = [w('continue', 0, 0, 8, 1), w('otd', 0, 4, 4, 1)];
    expect(resolve(list, 'continue').find(i => i.kind === 'otd')!.y).toBe(1);
  });

  it('pushes down by one row, not to the bottom', () => {
    // dropping a 1-row tile on another must not shove it past the rest of the grid
    const list = [w('otd', 0, 0, 4, 1), w('spin', 8, 0, 4, 1), w('nudge', 0, 0, 4, 1)];
    expect(resolve(list, 'nudge').find(i => i.kind === 'otd')!.y).toBe(1);
  });

  it('leaves a tile beside the moved one alone', () => {
    const list = [w('continue', 0, 0, 8, 2), w('year', 8, 0, 4, 2)];
    expect(resolve(list, 'continue').find(i => i.kind === 'year')).toMatchObject({ x: 8, y: 0 });
  });

  it('returns a layout with nothing overlapping anything', () => {
    const list = [
      w('continue', 0, 0, 8, 2), w('year', 6, 1, 4, 2),
      w('taste', 0, 1, 8, 1), w('otd', 7, 0, 4, 1)
    ];
    const out = resolve(list, 'continue');
    for (const a of out) for (const b of out) {
      if (a.kind !== b.kind) expect(overlaps(a, b), `${a.kind} over ${b.kind}`).toBe(false);
    }
  });

  it('keeps the input order, so React never re-keys the whole grid', () => {
    const list = [w('otd', 0, 0, 4, 1), w('continue', 0, 0, 8, 1), w('spin', 8, 0, 4, 1)];
    expect(resolve(list, 'continue').map(i => i.kind)).toEqual(['otd', 'continue', 'spin']);
  });

  it('is a no-op when the moved tile is not in the list', () => {
    const list = [w('otd', 0, 0, 4, 1)];
    expect(resolve(list, 'favs')).toEqual(list);
  });
});

describe('hash', () => {
  it('is stable, so a tile does not re-sync its wiggle on every render', () => {
    expect(hash('favs')).toBe(hash('favs'));
  });

  it('separates the kinds, so tiles are not all in step', () => {
    const seen = new Set(KINDS.map(k => hash(k) % 160));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('drag-to-place geometry', () => {
  // 1200px wide: 12 columns and 11 gaps of 16 = 1200 - 176 = 1024, so 85.33 a column
  const W = 1200;

  it('splits the width into columns without counting the gaps as columns', () => {
    expect(colWidth(W)).toBeCloseTo(1024 / 12);
    expect(colWidth(W) * 12 + 16 * 11).toBe(W);
  });

  it('sizes the ghost as the tile it will become', () => {
    // a 1x1 is exactly one column by one row
    expect(ghostSize(W, 1, 1)).toEqual({ width: 1024 / 12, height: 182 });
    // and the gaps between cells belong to the tile that spans them
    expect(ghostSize(W, 2, 2)).toEqual({ width: (1024 / 12) * 2 + 16, height: 182 * 2 + 16 });
    expect(ghostSize(W, 12, 1).width).toBe(W);
  });

  it('snaps to the cell a ghost mostly covers, not the one its corner is in', () => {
    const step = colWidth(W) + 18;
    expect(dropCell(0, 0, W, 4, 10)).toEqual({ x: 0, y: 0 });
    // 60% of the way into column 2 rounds up to 2, not down to 1
    expect(dropCell(step * 1.6, 0, W, 4, 10).x).toBe(2);
    expect(dropCell(step * 1.4, 0, W, 4, 10).x).toBe(1);
    expect(dropCell(0, 198 * 3, W, 4, 10).y).toBe(3);
  });

  it('never lets a tile hang off the right edge', () => {
    // an 8-wide tile dropped at the far right starts at column 4, not 11
    expect(dropCell(99_999, 0, W, 8, 10).x).toBe(4);
    expect(dropCell(99_999, 0, W, 12, 10).x).toBe(0);
    expect(dropCell(-500, -500, W, 4, 10)).toEqual({ x: 0, y: 0 });
  });

  it('clamps the row to the bottom of what is already there', () => {
    expect(dropCell(0, 99_999, W, 4, 5).y).toBe(5);
    // an empty grid still has row 0 to drop into
    expect(dropCell(0, 99_999, W, 4, 0).y).toBe(0);
    expect(dropCell(0, 99_999, W, 4, -3).y).toBe(0);
  });

  it('starts aiming before the pointer is strictly over the grid', () => {
    const box = { left: 100, top: 200, right: 1300, bottom: 900 };
    expect(overGrid(700, 500, box)).toBe(true);
    // the sheet is at the bottom of the screen, so a drag arrives from below and
    // should target from 140px above the grid and 80px to either side
    expect(overGrid(700, 80, box)).toBe(true);
    expect(overGrid(700, 50, box)).toBe(false);
    expect(overGrid(30, 500, box)).toBe(true);
    expect(overGrid(1375, 500, box)).toBe(true);
    expect(overGrid(1390, 500, box)).toBe(false);
    // below the grid is not the grid: that is where the cancel strip lives
    expect(overGrid(700, 950, box)).toBe(false);
  });
});

describe('layout presets', () => {
  it('offers every preset the design names', () => {
    expect(LAYOUTS.map(([name]) => name)).toEqual([
      'Balanced',
      'Catch up',
      'Stats',
      'Social',
      'Minimal'
    ]);
  });

  // The guard that matters: `resolve` and `validate` throw away a layout they do not
  // like, so a typo here would apply on screen and be gone after a reload.
  it.each(LAYOUTS)('%s is a layout the grid will keep', (_name, _desc, rows) => {
    const list = presetLayout(rows);

    for (const w of list) {
      expect(fits(w.kind, w.w, w.h), `${w.kind} ${w.w}x${w.h}`).toBe(true);
      expect(w.x, `${w.kind} x`).toBeGreaterThanOrEqual(0);
      expect(w.y, `${w.kind} y`).toBeGreaterThanOrEqual(0);
      expect(w.x + w.w, `${w.kind} right edge`).toBeLessThanOrEqual(COLS);
    }

    // one tile per kind, or the grid has two things with the same key
    expect(new Set(list.map(w => w.kind)).size).toBe(list.length);

    for (const a of list) {
      for (const b of list) {
        if (a !== b) expect(overlaps(a, b), `${a.kind} over ${b.kind}`).toBe(false);
      }
    }
  });

  it('puts every widget the app offers in at least one preset', () => {
    // a preset row is the only place most people will meet a widget: one that is in
    // none of them is reachable from the add sheet alone
    const placed = new Set(LAYOUTS.flatMap(([, , rows]) => rows.map(([kind]) => kind)));
    expect([...KINDS].filter(k => !placed.has(k))).toEqual([]);
  });

  it('starts every preset tile on All media', () => {
    for (const [, , rows] of LAYOUTS) {
      expect(presetLayout(rows).every(w => w.media === 'all')).toBe(true);
    }
  });

  it('has Balanced be the default home, so the two cannot drift apart', () => {
    const balanced = LAYOUTS.find(([n]) => n === 'Balanced')!;
    expect(samePlaces(presetLayout(balanced[2]), defaultLayout())).toBe(true);
  });
});

describe('samePlaces', () => {
  const a = defaultLayout();

  it('does not care what order the tiles come in', () => {
    // the grid reorders its items as they are dragged, which must not read as a change
    expect(samePlaces(a, [...a].reverse())).toBe(true);
  });

  it('does not care what each tile counts', () => {
    const filtered = a.map(w => ({ ...w, media: 'book' as const }));
    expect(samePlaces(a, filtered)).toBe(true);
  });

  it('notices a tile that moved, resized, or went missing', () => {
    expect(samePlaces(a, a.map((w, i) => (i ? w : { ...w, x: w.x + 1 })))).toBe(false);
    expect(samePlaces(a, a.map((w, i) => (i ? w : { ...w, w: w.w - 1 })))).toBe(false);
    expect(samePlaces(a, a.slice(1))).toBe(false);
  });
});

describe('the home on a narrow window', () => {
  it('keeps every widget, on eight columns, with none on top of another', () => {
    for (const [, , rows] of LAYOUTS) {
      const out = narrowed(presetLayout(rows));
      expect(out).toHaveLength(rows.length);
      out.forEach((a, i) => {
        expect(fits(a.kind, a.w, a.h)).toBe(true);
        expect(a.x + a.w).toBeLessThanOrEqual(NARROW_COLS);
        for (const b of out.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
      });
    }
  });
});
