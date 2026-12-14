/**
 * What the profile page counts, names and checks.
 *
 * Pure: a list in, plain data out. The page stays about layout, and the parts that
 * are easy to get wrong — the username rules, the six stats, the merged feed — are
 * testable without a DOM or a database.
 */
import { STATUS, ymd } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import { STATUS_ORDER, statusLabel } from '@/features/library/labels';
import type { MediaType } from '@/features/library/labels';
import { heatmap, ratingStats } from '@/features/home/widgets/stats';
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
export function checkName(name: string, current: string, taken: boolean | null = null): NameCheck {
  const bad = (msg: string): NameCheck => ({ msg, tone: 'bad', ok: false, askServer: false });
  if (name === current) return { msg: '', tone: 'quiet', ok: true, askServer: false };
  if (name.length < 3) return bad('At least 3 characters');
  if (!/^[a-z0-9._]+$/.test(name)) return bad('Use lowercase letters, numbers, . and _ only');
  if (/^[._]|[._]$/.test(name)) return bad('Can’t start or end with . or _');
  if (taken === true) return bad(`@${name} is already taken`);
  if (taken === null) return { msg: 'Checking…', tone: 'quiet', ok: false, askServer: true };
  return { msg: `✓ @${name} is available`, tone: 'good', ok: true, askServer: true };
}

// ------------------------------------------------------------------------ stats

export type Stat = { n: string; label: string; tint: string };

/**
 * The numbers across the top, as one line of text rather than six boxed cells.
 *
 * `–` rather than 0.0 for an average nobody has earned yet: a zero average reads as
 * "rates everything one star". A streak of nothing is left out entirely — a zero
 * beside the word streak is just a reminder that you broke it.
 */
export function profileStats(items: readonly Logged[], reviews: number, now = new Date()): Stat[] {
  const { avg, rated } = ratingStats(items);
  const count = (s: Status) => items.filter(i => i.status === s).length;
  const streak = heatmap(items, now).streak;
  return [
    { n: String(rated), label: 'rated', tint: '' },
    { n: String(count(STATUS.finished)), label: 'finished', tint: '' },
    { n: rated ? avg.toFixed(1) : '–', label: 'average ★', tint: 'var(--color-gold)' },
    { n: String(reviews), label: reviews === 1 ? 'review' : 'reviews', tint: '' },
    { n: String(count(STATUS.notStarted)), label: 'in backlog', tint: '' },
    ...(streak ? [{ n: String(streak), label: 'day streak', tint: 'var(--color-coral)' }] : [])
  ];
}

export type Shelf = {
  status: Status;
  label: string;
  n: number;
  /** Everything on it, newest first — the card is a way into the shelf, not a
   *  summary of it. The first four are the card's face. */
  items: { mediaId: number; title: string; cover: string | null; type: MediaType }[];
  /** games, movies, books — what the shelf is made of. */
  parts: { type: MediaType; n: number }[];
};

const TYPES: MediaType[] = ['game', 'movie', 'book'];

/**
 * One card per shelf the app has, in shelf order.
 *
 * Five, not the four the design asks for: the app's statuses are five, the tab
 * shows the total of them, and a fourth card would leave that total not adding up.
 */
export function shelves(items: readonly Logged[]): Shelf[] {
  return STATUS_ORDER.map(status => {
    const on = items.filter(i => i.status === status);
    return {
      status,
      // the generic label: a shelf holding all three media cannot be "Watched"
      label: statusLabel(status, 'game'),
      n: on.length,
      items: on.map(i => ({ mediaId: i.mediaId, title: i.title, cover: i.cover, type: i.type })),
      parts: TYPES.map(type => ({ type, n: on.filter(i => i.type === type).length }))
    };
  });
}

/** "3 games · 1 movie · 2 books", zeros left out. */
export const splitLine = (s: Shelf) =>
  s.parts
    .filter(p => p.n)
    .map(p => `${p.n} ${p.type}${p.n === 1 ? '' : 's'}`)
    .join(' · ');

// ------------------------------------------------------------------------- feed

/** One review of the profile's own, as the page loads them. */
export type OwnReview = {
  mediaId: number;
  rating: number;
  body: string | null;
  createdAt: string;
  /** Resolved from the shelf row where there is one. */
  title: string;
  type: MediaType;
  cover: string | null;
};

export type Event = {
  /** Stable across re-renders: one media row can carry four events. */
  key: string;
  mediaId: number;
  title: string;
  type: MediaType;
  cover: string | null;
  verb: string;
  at: string;
  rating: number | null;
  /** The review, on a reviewed event. */
  quote: string | null;
};

const FINISH: Record<MediaType, string> = { game: 'finished', movie: 'watched', book: 'read' };

/**
 * Everything that has happened on this profile, newest first.
 *
 * Built from rows the page already holds — shelf timestamps and the reviews the
 * Reviews tab needs anyway — rather than from a feed table. A rating written at
 * the same time as a review is dropped: saving a review rates the item too, and
 * "rated Hades ★5 · reviewed Hades ★5" is one thing that happened, not two.
 */
export function feed(items: readonly Logged[], reviews: readonly OwnReview[]): Event[] {
  const out: Event[] = [];
  const reviewed = new Set(reviews.map(r => `${r.mediaId}:${ymd(new Date(r.createdAt))}`));

  for (const i of items) {
    const add = (at: string | null, verb: string, rating: number | null) => {
      if (at) out.push({ key: `${i.mediaId}:${verb}:${at}`, mediaId: i.mediaId, title: i.title, type: i.type, cover: i.cover, verb, at, rating, quote: null });
    };
    add(i.addedAt, 'added', null);
    add(i.finishedAt, FINISH[i.type], null);
    if (i.ratedAt && !reviewed.has(`${i.mediaId}:${ymd(new Date(i.ratedAt))}`)) {
      add(i.ratedAt, 'rated', i.rating || null);
    }
  }

  for (const r of reviews) {
    out.push({
      key: `${r.mediaId}:reviewed:${r.createdAt}`,
      mediaId: r.mediaId, title: r.title, type: r.type, cover: r.cover,
      verb: 'reviewed', at: r.createdAt, rating: r.rating,
      quote: r.body?.trim() || null
    });
  }

  return out.sort((a, b) => b.at.localeCompare(a.at));
}
