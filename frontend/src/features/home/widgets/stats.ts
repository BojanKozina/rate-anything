/**
 * What the home widgets count.
 *
 * Every function here takes a plain list and a clock and returns plain data, so the
 * widgets stay about layout and the arithmetic can be tested without a DOM. Each one
 * expects its input already filtered by the tile's media dropdown — the filter belongs
 * to the tile, not to the sum.
 *
 * Dates are read in local time throughout. A timestamp is a moment, but "what did I
 * finish in March" and "did I log something today" are questions about the calendar on
 * the user's wall, and UTC answers them wrong for half the day.
 */
import { STATUS, ymd } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import { AGE_DEFAULT } from './layout';
import type { Age, Media } from './layout';

/** The shape the widgets need. A subset of LibraryItem, so tests need no fixtures. */
export type Logged = {
  mediaId: number;
  title: string;
  type: 'game' | 'movie' | 'book';
  cover: string | null;
  status: Status;
  rating: number;
  favourited: boolean;
  addedAt: string;
  finishedAt: string | null;
  ratedAt: string | null;
};

export const byMedia = <T extends { type: string }>(items: readonly T[], media: Media) =>
  media === 'all' ? [...items] : items.filter(i => i.type === media);

const day = (iso: string) => ymd(new Date(iso));

// ---------------------------------------------------------------- year so far

export type TypeCount = { type: Logged['type']; count: number };

export type YearStats = {
  total: number;
  perType: TypeCount[];
  /** Index 0 is January. Always twelve entries, so the chart never reflows. */
  months: number[];
  /** `perType` for one month, so hovering a bar can break that month down. */
  monthTypes: TypeCount[][];
};

const KINDS = ['game', 'movie', 'book'] as const;

export function yearStats(items: readonly Logged[], now = new Date(), forYear?: number): YearStats {
  const year = forYear ?? now.getFullYear();
  // one row per month, counted by type: every other number here is a sum of it
  const table = Array.from({ length: 12 }, () => ({ game: 0, movie: 0, book: 0 }));
  let total = 0;

  for (const i of items) {
    if (!i.finishedAt) continue;
    const d = new Date(i.finishedAt);
    if (d.getFullYear() !== year) continue;
    table[d.getMonth()][i.type]++;
    total++;
  }

  const counts = (row: (typeof table)[number]): TypeCount[] =>
    KINDS.map(type => ({ type, count: row[type] }));

  return {
    total,
    perType: counts(
      table.reduce((a, m) => ({ game: a.game + m.game, movie: a.movie + m.movie, book: a.book + m.book }))
    ),
    months: table.map(m => m.game + m.movie + m.book),
    monthTypes: table.map(counts)
  };
}

/**
 * Every year the user finished something, newest first, with this one always present.
 *
 * The current year leads even when nothing has been finished in it yet: the widget
 * opens on "this year so far", and a picker that could not show you the year you are
 * looking at would be absurd.
 */
export function finishedYears(items: readonly Logged[], now = new Date()): number[] {
  const years = new Set<number>([now.getFullYear()]);
  for (const i of items) if (i.finishedAt) years.add(new Date(i.finishedAt).getFullYear());
  return [...years].sort((a, b) => b - a);
}

// ----------------------------------------------------------------- your ratings

export type RatingStats = { avg: number; rated: number; dist: { star: number; count: number }[] };

/**
 * Average and spread over rated items only. An unrated shelf row is not a zero —
 * counting it as one would drag every average towards the floor.
 *
 * A half lands on the star above it, because the chart has five rows and 4.5 is
 * nobody's idea of a three-star review.
 */
export function ratingStats(items: readonly Logged[]): RatingStats {
  const rated = items.filter(i => i.rating > 0);
  const counts = [0, 0, 0, 0, 0]; // index 0 is one star

  let sum = 0;
  for (const i of rated) {
    sum += i.rating;
    counts[Math.ceil(i.rating) - 1]++;
  }

  return {
    avg: rated.length ? sum / rated.length : 0,
    rated: rated.length,
    // five down to one: the row order the chart reads in
    dist: [5, 4, 3, 2, 1].map(star => ({ star, count: counts[star - 1] }))
  };
}

// -------------------------------------------------------------------- activity

export type Day = { day: string; n: number };
export type Heatmap = { cells: Day[]; max: number; streak: number };

export const WEEKS = 30;

/**
 * One cell per day for the last `WEEKS` weeks, counting everything logged that day:
 * added to a shelf, rated, or finished. One item can score three times, on three
 * different days, which is the point — the map is about activity, not about items.
 *
 * Cells run column by column, oldest first, so a 7-row grid with `grid-auto-flow:
 * column` lays them out as weeks. The last column ends on today.
 */
export function heatmap(items: readonly Logged[], now = new Date()): Heatmap {
  const counts = new Map<string, number>();
  const bump = (iso: string | null) => {
    if (!iso) return;
    const k = day(iso);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  };

  for (const i of items) {
    bump(i.addedAt);
    bump(i.ratedAt);
    bump(i.finishedAt);
  }

  const cells: Day[] = [];
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0); // noon, so a DST shift cannot step the date twice
  cursor.setDate(cursor.getDate() - (WEEKS * 7 - 1));

  let max = 0;
  for (let n = 0; n < WEEKS * 7; n++) {
    const key = ymd(cursor);
    const hits = counts.get(key) ?? 0;
    if (hits > max) max = hits;
    cells.push({ day: key, n: hits });
    cursor.setDate(cursor.getDate() + 1);
  }

  return { cells, max, streak: streakFrom(counts, now) };
}

/**
 * Days in a row ending today. A day that has not finished yet does not break a run, so
 * an empty today falls back to yesterday — otherwise every streak would read zero each
 * morning until the user logged something.
 */
function streakFrom(counts: Map<string, number>, now: Date): number {
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  if (!counts.get(ymd(cursor))) cursor.setDate(cursor.getDate() - 1);

  let run = 0;
  while (counts.get(ymd(cursor))) {
    run++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return run;
}

// ----------------------------------------------------------------- on this day

export type Memory = { item: Logged; verb: 'Finished' | 'Rated'; when: string; years: number };

/**
 * Things finished or rated on today's date in an earlier year, newest first.
 *
 * 29 February simply has no matches in a common year. Shifting it to the 28th would
 * invent an anniversary the user did not have.
 */
export function onThisDay(items: readonly Logged[], now = new Date()): Memory[] {
  const month = now.getMonth();
  const date = now.getDate();
  const year = now.getFullYear();
  const out: Memory[] = [];

  for (const item of items) {
    // finished wins when both landed today: it is the bigger event of the two
    for (const [iso, verb] of [[item.finishedAt, 'Finished'], [item.ratedAt, 'Rated']] as const) {
      if (!iso) continue;
      const d = new Date(iso);
      if (d.getMonth() !== month || d.getDate() !== date || d.getFullYear() >= year) continue;
      out.push({ item, verb, when: iso, years: year - d.getFullYear() });
      break;
    }
  }

  return out.sort((a, b) => a.years - b.years);
}

// --------------------------------------------------------------- backlog check

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long each setting counts as "sitting there". Half a year is 182 days, not six
 *  calendar months: the widget is a nudge, not an anniversary. */
export const AGE_DAYS: Record<Age, number> = { week: 7, month: 30, half: 182, year: 365 };

/** Shelved or never started, and sitting there longer than `age`. Oldest first. */
export function backlog(items: readonly Logged[], now = new Date(), age: Age = AGE_DEFAULT): Logged[] {
  const cutoff = now.getTime() - AGE_DAYS[age] * DAY_MS;
  return items
    .filter(i => (i.status === STATUS.shelved || i.status === STATUS.notStarted) && new Date(i.addedAt).getTime() < cutoff)
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt));
}

/** Everything that could be started: the pool the spinner draws from. */
export const spinPool = (items: readonly Logged[]) =>
  items.filter(i => i.status === STATUS.shelved || i.status === STATUS.notStarted);

/** In progress, most recently shelved first. */
export const inProgress = (items: readonly Logged[]) =>
  items.filter(i => i.status === STATUS.inProgress).sort((a, b) => b.addedAt.localeCompare(a.addedAt));

// ------------------------------------------------------------------ your taste

export type Theme = { name: string; score: number; share: number };

/**
 * Top themes, weighted by what the user thought of the things carrying them.
 *
 * An unrated item still counts, at the midpoint — it is on the shelf, which is a weak
 * signal, but silence is not a bad review. Scores are returned as a share of the top
 * theme so the bars fill the width whatever the absolute numbers are.
 */
export function topThemes(
  items: readonly Logged[],
  themesOf: ReadonlyMap<number, readonly string[]>,
  limit = 4
): Theme[] {
  const score = new Map<string, number>();

  for (const i of items) {
    const weight = i.rating > 0 ? i.rating : 2.5;
    for (const name of themesOf.get(i.mediaId) ?? []) {
      score.set(name, (score.get(name) ?? 0) + weight);
    }
  }

  const ranked = [...score.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);

  const top = ranked[0]?.[1] ?? 0;
  return ranked.map(([name, s]) => ({ name, score: s, share: top ? s / top : 0 }));
}

// ------------------------------------------------------------------- elapsed

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How long ago, short enough for a feed row: "now", "4m", "2h", "3d", "7w", "2y".
 *
 * Deliberately not `Intl.RelativeTimeFormat`, which spells the unit out — "2 hours
 * ago" does not fit beside a title and a rating in a 32px row.
 */
export function ago(iso: string, now = new Date()): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (ms < MINUTE) return 'now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  const days = Math.floor(ms / DAY);
  if (days < 7) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 365)}y`;
}

/** The headline over the bars. Reads as a sentence at one, two or no themes. */
export function tasteLine(themes: readonly Theme[]): string {
  const [a, b] = themes;
  if (!a) return 'Rate a few more things and your taste shows up here.';
  if (!b) return `You keep coming back to ${a.name.toLowerCase()}.`;
  return `You love ${a.name.toLowerCase()} and ${b.name.toLowerCase()}.`;
}
