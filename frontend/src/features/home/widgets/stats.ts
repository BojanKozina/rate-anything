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
import { STATUS, releaseState, ymd } from '@/features/library/shelf';
import type { Precision, Status } from '@/features/library/shelf';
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
  /** 'year' means the month in finishedAt is a placeholder, not something you said */
  finishedPrecision?: Precision | null;
  ratedAt: string | null;
  releaseDate?: string | null;
};

export const byMedia = <T extends { type: string }>(items: readonly T[], media: Media) =>
  media === 'all' ? [...items] : items.filter(i => i.type === media);

const day = (iso: string) => ymd(new Date(iso));

/** How much was logged on each local day: added, rated and finished all count. */
export function logDays(items: readonly Logged[]): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (iso: string | null) => {
    if (!iso) return;
    const k = day(iso);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  };
  for (const i of items) {
    bump(i.addedAt);
    bump(i.ratedAt);
    if (!noDay(i)) bump(i.finishedAt);
  }
  return counts;
}

/** A finish given only a month or a year: its stored day is a placeholder, not a day. */
export const noDay = (i: Logged) =>
  !!i.finishedAt && (i.finishedPrecision === 'year' || i.finishedPrecision === 'month');

/** Finishes in `year` with no real day: the heatmap's "?" square. */
export function undatedEvents(items: readonly Logged[], year: number): DayEvent[] {
  return items
    .filter(i => noDay(i) && new Date(i.finishedAt!).getFullYear() === year)
    .map(i => ({ item: i, verb: i.type === 'movie' ? 'Watched' : 'Finished', at: i.finishedAt!, rating: null }) as DayEvent)
    .sort((a, b) => a.at.localeCompare(b.at));
}

// ---------------------------------------------------------------- year so far

export type TypeCount = { type: Logged['type']; count: number };

export type YearStats = {
  total: number;
  perType: TypeCount[];
  /** Index 0 is January. Always twelve entries, so the chart never reflows. */
  months: number[];
  /** `perType` for one month, so hovering a bar can break that month down. */
  monthTypes: TypeCount[][];
  /** Finished this year with no month given: in the total, never in a month's bar. */
  undated: number;
  undatedTypes: TypeCount[];
};

const KINDS = ['game', 'movie', 'book'] as const;

export function yearStats(items: readonly Logged[], now = new Date(), forYear?: number): YearStats {
  const year = forYear ?? now.getFullYear();
  // one row per month, counted by type: every other number here is a sum of it
  const table = Array.from({ length: 12 }, () => ({ game: 0, movie: 0, book: 0 }));
  const loose = { game: 0, movie: 0, book: 0 };
  let total = 0;

  for (const i of items) {
    if (!i.finishedAt) continue;
    const d = new Date(i.finishedAt);
    if (d.getFullYear() !== year) continue;
    if (i.finishedPrecision === 'year') loose[i.type]++;
    else table[d.getMonth()][i.type]++;
    total++;
  }

  const counts = (row: (typeof table)[number]): TypeCount[] =>
    KINDS.map(type => ({ type, count: row[type] }));

  return {
    total,
    perType: counts(
      [...table, loose].reduce((a, m) => ({ game: a.game + m.game, movie: a.movie + m.movie, book: a.book + m.book }))
    ),
    months: table.map(m => m.game + m.movie + m.book),
    monthTypes: table.map(counts),
    undated: loose.game + loose.movie + loose.book,
    undatedTypes: counts(loose)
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

export type RatingStats = { avg: number; rated: number; /** Index 0 is half a star, 9 is five. */ halves: number[] };

/**
 * Average and spread over rated items only. An unrated shelf row is not a zero —
 * counting it as one would drag every average towards the floor.
 */
export function ratingStats(items: readonly Logged[]): RatingStats {
  const rated = items.filter(i => i.rating > 0);
  const halves = Array.from({ length: 10 }, () => 0); // index 0 is half a star

  let sum = 0;
  for (const i of rated) {
    sum += i.rating;
    halves[Math.round(i.rating * 2) - 1]++;
  }

  return {
    avg: rated.length ? sum / rated.length : 0,
    rated: rated.length,
    halves
  };
}

// -------------------------------------------------------------------- activity

/** One square. `future` days are in the shown year but have not happened yet. */
export type Day = { day: string; n: number; future: boolean };

export type Heatmap = {
  /** Jan 1 to Dec 31 of the shown year, in order. */
  cells: Day[];
  /** Blank squares before Jan 1, so the first column starts on a Monday. */
  lead: number;
  /** Columns the grid needs: 53 or 54, depending on where Jan 1 falls. */
  cols: number;
  max: number;
  /** Days with anything on them. What a past year shows instead of a streak. */
  active: number;
  /** Counted up to today, so only the current year has one. */
  streak: number;
  /** Finishes this year given only a month or a year, kept off the day squares. */
  undated: number;
};

/**
 * One cell per day of `year`, counting everything logged that day: added to a shelf,
 * rated, or finished. One item can score three times, on three different days, which
 * is the point — the map is about activity, not about items.
 *
 * A whole calendar year rather than a rolling window, because the year is the thing
 * people compare: a rolling 30 weeks straddles two of them and belongs to neither.
 *
 * Cells run column by column, so a 7-row grid with `grid-auto-flow: column` lays them
 * out as weeks. `lead` blank squares come first: Jan 1 is rarely a Monday, and without
 * the padding every column would be a week offset from the calendar.
 */
export function heatmap(
  items: readonly Logged[],
  now = new Date(),
  year = now.getFullYear()
): Heatmap {
  const counts = logDays(items);

  // noon, so a DST shift cannot step the date twice
  const cursor = new Date(year, 0, 1, 12);
  // JS calls Sunday 0; a week that starts on Monday needs Sunday to be the sixth day.
  const lead = (cursor.getDay() + 6) % 7;
  const today = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12));

  const cells: Day[] = [];
  let max = 0;
  let active = 0;
  while (cursor.getFullYear() === year) {
    const key = ymd(cursor);
    const n = counts.get(key) ?? 0;
    if (n > max) max = n;
    if (n) active++;
    // ISO dates compare correctly as strings, so this needs no second Date
    cells.push({ day: key, n, future: key > today });
    cursor.setDate(cursor.getDate() + 1);
  }

  return {
    cells,
    lead,
    cols: Math.ceil((lead + cells.length) / 7),
    max,
    active,
    // a past year has no run "ending today" to count, and a future one has no days
    streak: year === now.getFullYear() ? streakFrom(counts, now) : 0,
    undated: undatedEvents(items, year).length
  };
}

/** One thing that happened on a day: the bloom shows events, not titles. */
export type DayEvent = {
  item: Logged;
  verb: 'Added' | 'Finished' | 'Watched' | 'Rated';
  at: string;
  /** Only on a Rated event, so a re-rate shows the score it was given. */
  rating: number | null;
};

/**
 * Everything logged on one day, earliest first.
 *
 * The same expansion `heatmap` counts, kept as events rather than a number: one title
 * can appear twice on a day because it was finished and then rated, and the panel is
 * about what happened, not about which titles were involved.
 *
 * Built from the shelf already in memory rather than fetched. Every timestamp a day
 * could hold is on the row the page loaded with, so a round trip would be asking the
 * server to read back what the client is holding.
 */
export function dayEvents(items: readonly Logged[], dayKey: string): DayEvent[] {
  const out: DayEvent[] = [];
  for (const i of items) {
    const add = (at: string | null, verb: DayEvent['verb'], rating: number | null) => {
      if (at && day(at) === dayKey) out.push({ item: i, verb, at, rating });
    };
    add(i.addedAt, 'Added', null);
    // a film is watched, not finished
    if (!noDay(i)) add(i.finishedAt, i.type === 'movie' ? 'Watched' : 'Finished', null);
    add(i.ratedAt, 'Rated', i.rating || null);
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** "2 games · 1 movie", in the order games, movies, books, with zeros left out. */
export function dayTally(events: readonly DayEvent[]): string {
  const order = ['game', 'movie', 'book'] as const;
  const seen = new Map<string, number>();
  for (const e of events) seen.set(e.item.type, (seen.get(e.item.type) ?? 0) + 1);
  const parts = order
    .filter(t => seen.get(t))
    .map(t => `${seen.get(t)} ${seen.get(t) === 1 ? t : `${t}s`}`);
  return parts.join(', ') || 'nothing';
}

/**
 * The earliest year the user logged anything, which is as far back as the map goes.
 *
 * A range, not a list of years that have data: stepping has to cross a year the user
 * took off, or the years after it are unreachable.
 */
export function activeSince(items: readonly Logged[], now = new Date()): number {
  let first = now.getFullYear();
  for (const i of items) {
    for (const iso of [i.addedAt, i.ratedAt, i.finishedAt]) {
      if (iso) first = Math.min(first, new Date(iso).getFullYear());
    }
  }
  return first;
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

export type Memory = { item: Logged; verb: 'Finished' | 'Rated' | 'Added'; when: string; years: number };

/** Only a month or a year was given, so the stored day is a stand-in. */
const dated = (i: Logged) => !i.finishedPrecision || i.finishedPrecision === 'day';

/**
 * Things finished, rated or put on the list on today's date in an earlier year, newest first.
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
    // one line per title: finishing it is the bigger event, putting it on the list the smallest
    for (const [iso, verb] of [[dated(item) ? item.finishedAt : null, 'Finished'], [item.ratedAt, 'Rated'], [item.addedAt, 'Added']] as const) {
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

/** Could be started today: one that isn't out yet can't. */
const waiting = (i: Logged) => (i.status === STATUS.shelved || i.status === STATUS.notStarted) && releaseState(i.releaseDate ?? null).released;

/** Shelved or never started, and sitting there longer than `age`. Oldest first. */
export function backlog(items: readonly Logged[], now = new Date(), age: Age = AGE_DEFAULT): Logged[] {
  const cutoff = now.getTime() - AGE_DAYS[age] * DAY_MS;
  return items
    .filter(i => waiting(i) && new Date(i.addedAt).getTime() < cutoff)
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt));
}

/** Everything that could be started: the pool the spinner draws from. */
export const spinPool = (items: readonly Logged[]) =>
  items.filter(waiting);

/** In progress, most recently shelved first. */
export const inProgress = (items: readonly Logged[]) =>
  items.filter(i => i.status === STATUS.inProgress).sort((a, b) => b.addedAt.localeCompare(a.addedAt));

// ------------------------------------------------------------------ your taste

export type Theme = {
  name: string;
  score: number;
  share: number;
  /** The score again, by the medium it came from: the bar's colours. */
  types: Record<Logged['type'], number>;
};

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
  const types = new Map<string, Theme['types']>();

  for (const i of items) {
    const weight = i.rating > 0 ? i.rating : 2.5;
    for (const name of themesOf.get(i.mediaId) ?? []) {
      score.set(name, (score.get(name) ?? 0) + weight);
      const t = types.get(name) ?? { game: 0, movie: 0, book: 0 };
      t[i.type] += weight;
      types.set(name, t);
    }
  }

  const ranked = [...score.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit);

  const top = ranked[0]?.[1] ?? 0;
  return ranked.map(([name, s]) => ({ name, score: s, share: top ? s / top : 0, types: types.get(name)! }));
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
export function tasteLine(themes: readonly Pick<Theme, 'name'>[]): string {
  const [a, b] = themes;
  if (!a) return 'Rate a few more things and your taste shows up here.';
  if (!b) return `You keep coming back to ${a.name.toLowerCase()}.`;
  return `You love ${a.name.toLowerCase()} and ${b.name.toLowerCase()}.`;
}
