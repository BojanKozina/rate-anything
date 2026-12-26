/**
 * The home widget grid: which widgets exist, how big each may be, and where they sit.
 *
 * Everything here is pure arithmetic over plain objects so it can be tested without a
 * DOM — the grid itself (drag, resize, push-down) is react-grid-layout's job, and this
 * module only covers what RGL does not: validating what came out of the database,
 * finding a hole for a new tile, and putting an undone removal back.
 */

export const KINDS = [
  'continue', 'year', 'friends', 'taste', 'ratings', 'streak', 'favs', 'otd', 'nudge', 'spin',
  'hot', 'because', 'twin', 'qrate', 'tvport', 'bingo', 'loose', 'left', 'soon', 'addsh'
] as const;
export type Kind = (typeof KINDS)[number];

/** Which media a widget counts. Each widget remembers its own choice. */
export const MEDIA = ['all', 'game', 'movie', 'book'] as const;
export type Media = (typeof MEDIA)[number];

/** How long something has to have sat before the backlog widget nags about it. */
export const AGES = ['week', 'month', 'half', 'year'] as const;
export type Age = (typeof AGES)[number];
export const AGE_LABEL: Record<Age, string> = {
  week: 'A week', month: 'A month', half: 'Half a year', year: 'A year'
};
export const AGE_DEFAULT: Age = 'half';

/**
 * One tile. `kind` doubles as the identity: the add sheet only offers widgets that are
 * not already placed, so a home can never hold two of the same, and a separate `id`
 * would be the same string twice in every stored row.
 *
 * `age` is only read by the backlog widget. It is optional rather than on every row
 * because nine of the ten widgets have no use for it.
 */
export type Widget = {
  kind: Kind; x: number; y: number; w: number; h: number; media: Media; age?: Age;
  /** Optional saved Taste TV — Portable seed id and 4 dial positions (0–100). */
  seed?: number; dials?: number[];
  /** Which add-on's shelf that widget shows. */
  addon?: string;
};
/** What a widget may save about itself. */
export type Patch = Pick<Widget, 'seed' | 'dials' | 'addon'>;

export const COLS = 12;
export const ROW_H = 182;
export const GAP = 16;

export const NAMES: Record<Kind, string> = {
  continue: 'On the go',
  year: 'Year so far',
  friends: 'Friends',
  taste: 'Your taste',
  ratings: 'Your ratings',
  streak: 'Activity',
  favs: 'Favourites',
  otd: 'On this day',
  nudge: 'Backlog check',
  spin: 'Can’t pick?',
  hot: 'Hot takes',
  because: 'Because you liked…',
  twin: 'Taste twin',
  qrate: 'Quick rate',
  tvport: 'Taste TV — Portable',
  bingo: 'Taste bingo',
  loose: 'Loose ends',
  left: 'Left for you',
  soon: 'Coming up',
  addsh: 'Add-on shelf'
};

export const DESC: Record<Kind, string> = {
  continue: 'Everything you’re playing, watching or reading. The rest stand beside it as spines.',
  year: 'How many things you finished this year, by type and month.',
  friends: 'What people you follow just finished, rated or reviewed.',
  taste: 'Your top themes, weighted by your ratings.',
  ratings: 'Your average and how your stars are spread.',
  streak: 'Days you logged, rated or finished something.',
  favs: 'Everything you’ve hearted.',
  otd: 'What you were into on this day in other years.',
  nudge: 'Old shelved things, one at a time. Keep or drop.',
  spin: 'Picks something random from your list.',
  hot: 'Where your rating differs most from everyone else’s.',
  because: 'Games, movies and books picked from what you rated highest.',
  twin: 'The friend whose ratings match yours best, and what you both loved.',
  qrate: 'Things you finished but never rated. Tap the stars.',
  tvport: 'A tiny Taste TV for Home: four dials, one pick.',
  bingo: 'A new card of themes every month. Finish things to fill it.',
  loose: 'Series you started, with the next one ready.',
  left: 'Titles friends left for you, with their note.',
  soon: 'What’s out next, starting with yours.',
  addsh: 'Your newest titles from one add-on.'
};

/** [minW, maxW, minH, maxH] in grid cells. */
export const LIM: Record<Kind, [number, number, number, number]> = {
  continue: [6, 12, 1, 3],
  year: [3, 8, 2, 3],
  friends: [3, 8, 2, 3],
  taste: [6, 12, 1, 2],
  ratings: [3, 6, 1, 2],
  streak: [6, 12, 1, 2],
  favs: [4, 12, 1, 2],
  otd: [3, 6, 1, 2],
  nudge: [3, 8, 1, 1],
  spin: [3, 6, 1, 2],
  hot: [4, 8, 1, 2],
  because: [8, 12, 1, 3],
  twin: [4, 8, 1, 2],
  qrate: [3, 6, 1, 2],
  tvport: [4, 4, 2, 2],
  bingo: [4, 6, 2, 3],
  loose: [4, 12, 1, 2],
  left: [4, 8, 1, 2],
  soon: [3, 8, 1, 2],
  addsh: [3, 12, 1, 2]
};

/** The size a widget arrives at from the add sheet. */
export const DEF_SIZE: Record<Kind, [number, number]> = {
  continue: [8, 2], year: [4, 2], friends: [4, 2], taste: [8, 2], ratings: [4, 1],
  streak: [12, 1], favs: [8, 1], otd: [4, 1], nudge: [4, 1], spin: [4, 1],
  hot: [4, 1], because: [8, 2], twin: [4, 1], qrate: [4, 1], tvport: [4, 2], bingo: [4, 2],
  loose: [8, 1], left: [4, 1], soon: [4, 2], addsh: [4, 2]
};

/** Named sizes, shown on the resize label and the add sheet's size buttons. */
export const PRESETS: [number, number, string][] = [
  [3, 1, 'Mini'], [4, 1, 'Small'], [4, 2, 'Tall'], [6, 1, 'Half'], [6, 2, 'Half tall'],
  [8, 1, 'Wide'], [8, 2, 'Large'], [12, 1, 'Banner'], [12, 2, 'Full'], [4, 3, 'Tower'],
  [8, 3, 'Poster'], [12, 3, 'Hero']
];

export const sizeName = (w: number, h: number) =>
  PRESETS.find(p => p[0] === w && p[1] === h)?.[2] ?? 'Custom';

export function fits(kind: Kind, w: number, h: number): boolean {
  const [minW, maxW, minH, maxH] = LIM[kind];
  return w >= minW && w <= maxW && h >= minH && h <= maxH;
}

/** Only sizes a widget allows, the default guaranteed among them, four at most. */
export function sizeOptions(kind: Kind): [number, number, string][] {
  const all = PRESETS.filter(([w, h]) => fits(kind, w, h));
  const [dw, dh] = DEF_SIZE[kind];
  const isDefault = (p: [number, number, string]) => p[0] === dw && p[1] === dh;
  // Default first so the slice can never drop it, then ordered by area for display.
  return [...all.filter(isDefault), ...all.filter(p => !isDefault(p))]
    .slice(0, 4)
    .sort((a, b) => a[0] * a[1] - b[0] * b[1]);
}

const DEFAULT: [Kind, number, number, number, number][] = [
  ['continue', 0, 0, 8, 2],
  ['tvport', 8, 0, 4, 2],
  ['streak', 0, 2, 12, 1],
  ['year', 0, 3, 4, 2],
  ['taste', 4, 3, 8, 2],
  ['friends', 0, 5, 4, 2],
  ['favs', 4, 5, 8, 1],
  ['spin', 4, 6, 4, 1],
  ['ratings', 8, 6, 4, 1],
  ['loose', 0, 7, 8, 1],
  ['left', 8, 7, 4, 1]
];

export const defaultLayout = (): Widget[] =>
  DEFAULT.map(([kind, x, y, w, h]) => ({ kind, x, y, w, h, media: 'all' as Media }));

/** A layout as the preset table writes it, before it becomes widgets. */
export type Rows = [Kind, number, number, number, number][];

/**
 * The arrangements edit mode offers to start from.
 *
 * Every one is checked against `fits` and for overlaps by the tests, because a typo
 * here is a layout `resolve` would throw away on the next load — the user would pick
 * a preset, watch it apply, and find the default home waiting for them after a reload.
 */
export const LAYOUTS: [string, Rows][] = [
  ['Balanced', DEFAULT],
  ['Everything', [
    ['continue', 0, 0, 8, 2],
    ['tvport', 8, 0, 4, 2],
    ['streak', 0, 2, 12, 1],
    ['year', 0, 3, 4, 2],
    ['taste', 4, 3, 8, 2],
    ['friends', 0, 5, 4, 2],
    ['hot', 4, 5, 4, 1],
    ['qrate', 8, 5, 4, 1],
    ['spin', 4, 6, 4, 1],
    ['twin', 8, 6, 4, 1],
    ['favs', 0, 7, 8, 1],
    ['ratings', 8, 7, 4, 1],
    ['because', 0, 8, 8, 2],
    ['bingo', 8, 8, 4, 2],
    ['otd', 0, 10, 4, 1],
    ['nudge', 4, 10, 8, 1],
    ['loose', 0, 11, 8, 1],
    ['left', 8, 11, 4, 1],
    ['soon', 0, 12, 4, 2],
    ['addsh', 4, 12, 8, 2]
  ]],
  ['Stats', [
    ['streak', 0, 0, 12, 2],
    ['year', 0, 2, 4, 2],
    ['taste', 4, 2, 8, 2],
    ['favs', 0, 4, 8, 1],
    ['ratings', 8, 4, 4, 1],
    ['loose', 0, 5, 12, 1]
  ]],
  ['Social', [
    ['friends', 0, 0, 4, 3],
    ['continue', 4, 0, 8, 2],
    ['left', 4, 2, 4, 1],
    ['twin', 8, 2, 4, 1],
    ['hot', 0, 3, 4, 2],
    ['because', 4, 3, 8, 2],
    ['loose', 0, 5, 12, 1]
  ]],
  ['Minimal', [
    ['continue', 0, 0, 12, 2],
    ['streak', 0, 2, 12, 1],
    ['loose', 0, 3, 8, 1],
    ['left', 8, 3, 4, 1]
  ]]
];

/** A preset as a layout. Presets never carry a filter: every tile starts on All media. */
export const presetLayout = (rows: Rows): Widget[] =>
  rows.map(([kind, x, y, w, h]) => ({ kind, x, y, w, h, media: 'all' as Media }));

const places = (l: readonly Widget[]) =>
  l.map(w => `${w.kind},${w.x},${w.y},${w.w},${w.h}`).sort().join('|');

/**
 * Whether two layouts put the same widgets in the same places.
 *
 * Order-blind and filter-blind, which is what decides if a preset is the active one:
 * the grid reorders its items as they are dragged, and a preset says nothing about
 * what each tile counts, so neither can be allowed to make a match look like a miss.
 */
export const samePlaces = (a: readonly Widget[], b: readonly Widget[]) =>
  a.length === b.length && places(a) === places(b);

type Box = { x: number; y: number; w: number; h: number };

export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The row just past the lowest tile — how tall the grid has to be. */
export const bottom = (list: readonly Box[]) => list.reduce((m, i) => Math.max(m, i.y + i.h), 0);

/**
 * Pull every tile up into the space above it, keeping the order they sit in.
 *
 * The grid compacts vertically, so a tile that gets pushed out of the way comes back
 * as soon as there is room. Without this a single drag could shove a tile down three
 * rows and leave it stranded there with empty space above it.
 */
export function compactUp(list: readonly Widget[]): Widget[] {
  const placed: Widget[] = [];

  for (const item of [...list].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const moved = { ...item };
    while (moved.y > 0 && !placed.some(p => overlaps(p, { ...moved, y: moved.y - 1 }))) moved.y--;
    placed.push(moved);
  }

  // Keep the caller's order; only the coordinates changed.
  return list.map(i => placed.find(p => p.kind === i.kind) ?? i);
}

/**
 * Settle a layout around one tile that just moved, grew or came back.
 *
 * The moved tile is pinned where it was put and anything it overlaps drops straight
 * down — by as little as it takes to clear, never to the bottom of the grid. Then the
 * whole layout floats back up, so a tile only stays low while something is actually in
 * its way. RGL does this itself during a drag; this is for the moves it does not see
 * — undo, and the keyboard.
 */
export function resolve(list: readonly Widget[], movedKind: Kind): Widget[] {
  const moved = list.find(i => i.kind === movedKind);
  const placed: Widget[] = moved ? [moved] : [];

  for (const other of list
    .filter(i => i.kind !== movedKind)
    .map(i => ({ ...i }))
    .sort((a, b) => a.y - b.y || a.x - b.x)) {
    // Each push can land on a tile already settled, so keep dropping until it is clear.
    // Bounded by the tile count: every pass puts `other` strictly below one more tile.
    for (let pass = 0; pass <= placed.length; pass++) {
      const clash = placed.find(p => overlaps(p, other));
      if (!clash) break;
      other.y = clash.y + clash.h;
    }
    placed.push(other);
  }

  // Keep the caller's order; only the coordinates changed.
  return compactUp(list.map(i => placed.find(p => p.kind === i.kind) ?? i));
}

/** Below this width twelve columns are too thin to read, so the home shows eight. */
export const NARROW = 1100;
export const NARROW_COLS = 8;

/**
 * The same home on a narrow window: every tile half or all of the width, in the order
 * they read. Only ever drawn, never saved, so a wide window gets its own layout back.
 */
export function narrowed(list: readonly Widget[]): Widget[] {
  const out: Widget[] = [];
  for (const i of [...list].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const w = i.w <= 4 || LIM[i.kind][1] < NARROW_COLS ? 4 : NARROW_COLS;
    out.push({ ...i, w, ...firstFree(out, w, i.h, NARROW_COLS) });
  }
  return out;
}

/** Top-left-most hole a w×h tile fits in, scanning rows then columns. */
export function firstFree(list: readonly Widget[], w: number, h: number, cols = COLS): { x: number; y: number } {
  const rows = bottom(list) + h;
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x <= cols - w; x++) {
      if (!list.some(o => overlaps(o, { x, y, w, h }))) return { x, y };
    }
  }
  return { x: 0, y: bottom(list) };
}

// ------------------------------------------------- dragging a new tile in

/**
 * How much grid an empty home offers, in rows.
 *
 * Only when there is nothing on it: a home with tiles is exactly as tall as they are.
 * With no tiles there is no grid to aim the first widget at and no height for the
 * container to be over, so this is the floor rather than spare room — edit mode used
 * to add six rows under every home, which meant a screenful of empty page to scroll
 * through with a widget in hand.
 */
export const EMPTY_ROWS = 6;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One column, in pixels. The gaps between columns are not columns. */
export const colWidth = (gridWidth: number) => (gridWidth - GAP * (COLS - 1)) / COLS;

/** What a w×h tile measures on screen, so the drag ghost is its true size. */
export const ghostSize = (gridWidth: number, w: number, h: number) => ({
  width: w * colWidth(gridWidth) + (w - 1) * GAP,
  height: h * ROW_H + (h - 1) * GAP
});

/**
 * Which cell a ghost whose top-left is `dx,dy` from the grid's top-left is aiming at.
 *
 * Rounded, not floored: the cell you are nearest to is the one you mean, so a tile
 * snaps to the slot it mostly covers rather than the one its corner happens to be in.
 */
export function dropCell(dx: number, dy: number, gridWidth: number, w: number, maxY: number) {
  return {
    x: clamp(Math.round(dx / (colWidth(gridWidth) + GAP)), 0, COLS - w),
    y: clamp(Math.round(dy / (ROW_H + GAP)), 0, Math.max(0, maxY))
  };
}

/**
 * Is the pointer close enough to the grid to be aiming at it?
 *
 * Generous on purpose — 80px to either side and 140px above. The sheet sits at the
 * bottom of the screen, so a drag arrives travelling upward and should start targeting
 * before it is strictly inside the grid.
 */
export const overGrid = (
  px: number,
  py: number,
  box: { left: number; top: number; right: number; bottom: number }
) => px >= box.left - 80 && px <= box.right + 80 && py >= box.top - 140 && py <= box.bottom;

const isMedia = (v: unknown): v is Media => MEDIA.includes(v as Media);
const isAge = (v: unknown): v is Age => AGES.includes(v as Age);

/**
 * What came back from `profiles.home_layout`, or the default if any of it is wrong.
 *
 * All-or-nothing on purpose: a layout is a single arrangement, and silently dropping
 * the one tile that failed would leave a hole the user never made and cannot explain.
 * A widget this version has never heard of is the exception: it was put there by a newer
 * one on another computer, and the rest of the home is still theirs.
 */
export function validate(raw: unknown): Widget[] {
  // an empty one was emptied on purpose; nobody starts with it, a new account has no layout at all
  if (!Array.isArray(raw)) return defaultLayout();

  const seen = new Set<string>();
  const out: Widget[] = [];

  for (const row of raw) {
    if (!row || typeof row !== 'object') return defaultLayout();
    const { kind, x, y, w, h, media, age, seed, dials, addon } = row as Record<string, unknown>;

    if (typeof kind === 'string' && !KINDS.includes(kind as Kind)) continue;
    if (typeof kind !== 'string' || seen.has(kind)) return defaultLayout();
    if (![x, y, w, h].every(n => Number.isInteger(n))) return defaultLayout();

    const box = { x: x as number, y: y as number, w: w as number, h: h as number };
    if (box.x < 0 || box.y < 0 || box.x + box.w > COLS) return defaultLayout();
    if (!fits(kind as Kind, box.w, box.h)) return defaultLayout();

    seen.add(kind as string);
    const validSeed = typeof seed === 'number' && Number.isInteger(seed) && seed > 0 ? seed : undefined;
    const validDials =
      Array.isArray(dials) &&
      dials.length === 4 &&
      dials.every(n => typeof n === 'number' && Number.isFinite(n))
        ? dials.map(n => Math.max(0, Math.min(100, Math.round(n))))
        : undefined;
    // An unreadable filter is not worth discarding a whole layout over: it only decides
    // what one tile counts, and "All media" is what a tile shows before anyone picks.
    out.push({
      kind: kind as Kind,
      ...box,
      media: isMedia(media) ? media : 'all',
      // same reasoning as media: a filter nobody can read is not worth a reset
      ...(isAge(age) ? { age } : {}),
      ...(validSeed !== undefined ? { seed: validSeed } : {}),
      ...(validDials !== undefined ? { dials: validDials } : {}),
      ...(typeof addon === 'string' && /^[a-z0-9.-]{2,70}$/.test(addon) ? { addon } : {})
    });
  }

  // a skipped one leaves a gap, and nothing else ever leaves one
  return out.length < raw.length ? compactUp(out) : out;
}

/** Stable per-tile jitter, so the wiggle does not run in lockstep across the grid. */
export const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
