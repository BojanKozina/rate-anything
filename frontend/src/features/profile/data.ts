/**
 * What the profile page counts, names and checks.
 *
 * Pure: a list in, plain data out. The page stays about layout, and the parts that
 * are easy to get wrong — the username rules, the six stats, the merged feed — are
 * testable without a DOM or a database.
 */
import { STATUS } from '@/features/library/shelf';
import type { MediaType } from '@/features/library/labels';
import { ratingStats } from '@/features/home/widgets/stats';
import type { Logged } from '@/features/home/widgets/stats';

export const BIO_MAX = 160;
export const NAME_MAX = 20;

// ------------------------------------------------------------------ avatar colour

/** The six colours an avatar can be, in the order the picker shows them. */
export const SWATCHES = [
  ['coral', 'Coral', '#FF7171', 'rgba(255,113,113,.5)'],
  ['lilac', 'Lilac', '#D2AEFF', 'rgba(210,174,255,.5)'],
  ['sky', 'Sky', '#9CC3FF', 'rgba(156,195,255,.5)'],
  ['mint', 'Mint', '#BFF0D2', 'rgba(191,240,210,.5)'],
  ['sun', 'Sun', '#F5C451', 'rgba(245,196,81,.5)'],
  ['ember', 'Ember', '#FF8A3D', 'rgba(255,138,61,.5)']
] as const satisfies readonly (readonly [string, string, string, string])[];

export type Swatch = (typeof SWATCHES)[number][0];

/**
 * Which colour to draw. Every row that predates the picker has none, so rather
 * than painting half the app coral the handle picks its own — the same name
 * always lands on the same colour.
 */
export function swatchOf(username: string, stored: string | null): (typeof SWATCHES)[number] {
  const chosen = SWATCHES.find(s => s[0] === stored);
  if (chosen) return chosen;
  let h = 7;
  for (const c of username) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SWATCHES[h % SWATCHES.length];
}

/** The letter in the circle when there is no photo. */
export const initialOf = (username: string) => (username.trim()[0] ?? '?').toUpperCase();

// --------------------------------------------------------------------- username

/** What typing gives you: a handle, not a sentence. Spaces become underscores. */
export const cleanName = (raw: string) =>
  raw.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9._]/g, '').slice(0, NAME_MAX);

export type NameCheck = {
  /** What sits under the field. Empty while the name is unchanged. */
  msg: string;
  tone: 'bad' | 'good' | 'quiet';
  /** Whether saving is allowed. An unchanged name is fine. */
  ok: boolean;
  /** Whether it is worth asking the server. Shape first, round trip second. */
  askServer: boolean;
};

/**
 * The shape rules, which are the server's too (profiles_username_shape).
 *
 * `taken` is what the debounced lookup last said about this exact name: null
 * while nothing is known, which keeps the field quiet rather than guessing.
 */
/** Names nobody can take. The same list is in the database (profiles_username_free,
 *  username_available), which refuses them too. */
export const RESERVED = new Set([
  'admin', 'administrator', 'rateanything', 'support', 'help', 'about', 'api', 'profile', 'profiles', 'settings',
  'login', 'signup', 'signin', 'logout', 'root', 'me', 'you', 'new', 'search', 'home', 'notifications', 'marketplace'
]);

export function checkName(name: string, current: string, taken: boolean | null = null): NameCheck {
  const bad = (msg: string): NameCheck => ({ msg, tone: 'bad', ok: false, askServer: false });
  if (name === current) return { msg: `rateanything.app/@${name}`, tone: 'quiet', ok: true, askServer: false };
  if (!name) return bad('Pick a username.');
  if (name.length < 3) return bad('At least 3 characters.');
  if (!/^[a-z0-9._]+$/.test(name)) return bad('Lowercase letters, numbers, dots and underscores only.');
  if (/^[._]|[._]$/.test(name)) return bad('Can’t start or end with a dot or underscore.');
  if (RESERVED.has(name)) return bad(`@${name} is reserved.`);
  if (taken === true) return bad(`@${name} is taken.`);
  if (taken === null) return { msg: 'Checking…', tone: 'quiet', ok: false, askServer: true };
  return { msg: `@${name} is free.`, tone: 'good', ok: true, askServer: true };
}

// ------------------------------------------------------------------------- feed

/** One review of the profile's own, as the page loads them. */
export type OwnReview = {
  id: number;
  mediaId: number;
  rating: number;
  /** The title they gave it. */
  headline: string | null;
  body: string | null;
  spoiler: boolean;
  createdAt: string;
  /** Resolved from the shelf row where there is one. */
  title: string;
  type: MediaType;
  cover: string | null;
};

// ------------------------------------------------------------------- sidebar + diary

/** The sidebar's four rows. `both` is how you line up with them, on someone else's. */
export function sideStats(items: readonly Logged[], both: ReturnType<typeof overlap> | null): [string, string][] {
  const { avg, rated } = ratingStats(items);
  const n = (x: number) => x.toLocaleString('en-US');
  const average: [string, string] = ['Average', rated ? `★ ${avg.toFixed(1)}` : '–'];
  const finished: [string, string] = ['Finished', n(items.filter(i => i.status === STATUS.finished).length)];
  if (both) return [['Taste match', both.match === null ? '–' : `${both.match}%`], finished, average, ['You both loved', n(both.loved.length)]];
  return [['Ratings', n(rated)], average, finished, ['On your list', n(items.filter(i => i.status === STATUS.notStarted).length)]];
}

type Finished = Logged & { finishedAt: string };
const finishedIn = (items: readonly Logged[], year: number) =>
  items.filter((i): i is Finished => i.status === STATUS.finished && !!i.finishedAt && new Date(i.finishedAt).getFullYear() === year);

/** Years that have anything finished in them, newest first; this year always there. */
export function diaryYears(items: readonly Logged[], now = new Date()): number[] {
  const ys = new Set([now.getFullYear()]);
  for (const i of items) if (i.status === STATUS.finished && i.finishedAt) ys.add(new Date(i.finishedAt).getFullYear());
  return [...ys].sort((a, b) => b - a);
}

/** Finishes where only the year is known, and those saved as "Can't remember", which
 *  show under the current year only. Both sort after the real months. */
export const YEAR_ONLY = -1;
export const UNDATED = -2;

/** One row per month with something finished, newest month first, newest first inside. */
export function diary(items: readonly Logged[], year: number, type: MediaType | 'all', now = new Date()) {
  const on = finishedIn(items, year).filter(i => type === 'all' || i.type === type);
  const undated =
    year === now.getFullYear()
      ? items.filter(i => i.status === STATUS.finished && !i.finishedAt && (type === 'all' || i.type === type))
      : [];
  const months = new Map<number, Logged[]>();
  for (const i of on) {
    const m = i.finishedPrecision === 'year' ? YEAR_ONLY : new Date(i.finishedAt).getMonth();
    months.set(m, [...(months.get(m) ?? []), i]);
  }
  for (const list of months.values()) list.sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''));
  if (undated.length) months.set(UNDATED, undated);
  return {
    total: on.length + undated.length,
    // newest month first; the two negative groups sort last on their own
    months: [...months.entries()].sort((a, b) => b[0] - a[0]).map(([m, list]) => ({ month: m, items: list }))
  };
}

/**
 * The year's best, as slides: the 5★ things you reviewed; with no reviewed ones, every
 * 5★ thing; with no 5★ at all, the single highest rated. Newest finished first.
 * Empty when nothing finished that year is rated.
 */
export function bestOf(items: readonly Logged[], reviews: readonly OwnReview[], year: number) {
  const said = new Map(reviews.map(r => [r.mediaId, r.body?.trim() || '']));
  const rated = finishedIn(items, year)
    .filter(i => i.rating > 0)
    .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
  const fives = rated.filter(i => i.rating >= 5);
  const reviewed = fives.filter(i => said.get(i.mediaId));
  const picks = reviewed.length ? reviewed : fives.length ? fives : rated.sort((a, b) => b.rating - a.rating).slice(0, 1);
  // one line of the review: its first sentence, or the first 140 characters
  const line = (id: number) => ((said.get(id) ?? '').split(/(?<=[.!?])\s/)[0] ?? '').slice(0, 140);
  return picks.map(item => ({ item, quote: line(item.mediaId) }));
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long' });
export const monthName = (m: number) => MONTH.format(new Date(2026, m, 1));

/** "14 February", with the year when it isn't this one, never more exact than was given. */
export function dayText(at: string | null, precision: Logged['finishedPrecision'] = null, now = new Date()): string {
  if (!at) return 'no date';
  const d = new Date(at);
  if (precision === 'year') return `in ${d.getFullYear()}`;
  const month = monthName(d.getMonth());
  const year = d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`;
  return precision === 'month' ? `in ${month}${year}` : `${d.getDate()} ${month}${year}`;
}

// ------------------------------------------------------------------ the spine shelf

export type Spine = { item: Logged; w: number; h: number; gap: number; label: string };

const hash = (s: string) => {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
};
/** Books vary the most, films are all one box, games stand tallest. */
function spineSize({ title, type }: Logged) {
  const h = hash(title);
  if (type === 'book') return { w: 28 + (h % 21), h: 232 + ((h >>> 5) % 37) };
  if (type === 'movie') return { w: 27, h: 246 };
  return { w: 40 + (h % 5), h: 258 + ((h >>> 5) % 9) };
}

/**
 * Lays titles out as spines in rows of `width`, oldest first, with a wider gap and a
 * label where the month changes; a finish that is only a year gets the year. `fill` stretches them a little so full rows reach the
 * end of the shelf.
 */
export function shelfRows(items: readonly Logged[], width: number, fill: boolean): Spine[][] {
  const label = (i: Logged) =>
    !i.finishedAt ? '' : i.finishedPrecision === 'year' ? i.finishedAt.slice(0, 4) : monthName(new Date(i.finishedAt).getMonth()).slice(0, 3);
  // a year on its own is stored as a day in it, and would otherwise land in that month
  const key = (i: Logged) => (i.finishedPrecision === 'year' ? '' : i.finishedAt ?? '');
  const list = [...items].sort((a, b) => key(a).localeCompare(key(b)));
  const raw = list.reduce((n, i) => n + spineSize(i).w, 0);
  const gaps = list.reduce((n, i, k) => n + (k ? (label(i) !== label(list[k - 1]) ? 16 : 2) : 0), 0);
  const count = Math.max(1, Math.ceil((raw + gaps) / (width * 1.07)));
  const grow = fill ? Math.min(1.35, Math.max(0.92, (width * count * (count > 1 ? 0.95 : 1) - gaps - 1) / Math.max(1, raw))) : 1;
  const rows: Spine[][] = [[]];
  let x = 0;
  let last: string | null = null;
  for (const item of list) {
    const size = spineSize(item);
    const w = Math.floor(size.w * grow);
    const month = label(item);
    let gap = x ? (month !== last ? 16 : 2) : 0;
    if (x && x + gap + w > width) {
      rows.push([]);
      x = gap = 0;
    }
    rows[rows.length - 1].push({ item, w, h: size.h, gap, label: month !== last || !x ? month : '' });
    x += gap + w;
    last = month;
  }
  return rows.filter(r => r.length);
}

/** How two libraries line up: the same rule as taste_twins (5 shared ratings, within a star). */
export function overlap<T extends Logged>(mine: readonly Logged[], theirs: readonly T[]) {
  const rated = new Map(mine.filter(i => i.rating > 0).map(i => [i.mediaId, i.rating]));
  const shared = theirs.filter(i => i.rating > 0 && rated.has(i.mediaId));
  const agree = shared.filter(i => Math.abs(i.rating - rated.get(i.mediaId)!) <= 1).length;
  return {
    match: shared.length >= 5 ? Math.round((100 * agree) / shared.length) : null,
    loved: shared.filter(i => i.rating >= 4 && rated.get(i.mediaId)! >= 4)
  };
}
