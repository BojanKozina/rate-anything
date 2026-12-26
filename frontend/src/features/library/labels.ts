import { STATUS } from './shelf';
import type { Status } from './shelf';

/**
 * How a stored value is shown: what a status is called for each media type, what
 * colour it wears, how a poster path becomes a URL, and what a failed call says out
 * loud. No network, no client — so unlike the rest of api.ts, these can be tested.
 */
export type MediaType = 'game' | 'movie' | 'book';

/** [who made it, who released it], in the order the details page shows them. */
export const CREDIT_ROLES: Record<MediaType, [string, string]> = {
  game: ['developer', 'publisher'],
  movie: ['director', 'studio'],
  book: ['author', 'publisher']
};


const v = (name: string) => `var(--color-${name})`;
/** The chip is the one place a status colour is filled. A 70% tint toward white is
 *  the lightest common rule under which dark ink clears 4.5:1 on all five — measured
 *  6.48 (Not started) to 13.63 (Playing). The raw token fails: #6f6868 reads 3.02. */
const fill = (name: string) => ({
  background: `color-mix(in oklab, ${v(name)} 70%, white)`,
  color: 'var(--color-ink-inverse)'
});

/** Labels and colours for every status, shared by the shelf cards and the details
 *  page so the two can never disagree again. `dot` is the solid swatch, `pill` the
 *  filled badge. */
export const STATUS_META: Record<Status, {
  label: string;
  dot: string;
  pill: { background: string; color: string };
}> = {
  not_started: { label: 'Not started', dot: v('status-not-started'), pill: fill('status-not-started') },
  shelved:     { label: 'Shelved',     dot: v('status-shelved'),     pill: fill('status-shelved') },
  in_progress: { label: 'Playing',     dot: v('status-playing'),     pill: fill('status-playing') },
  finished:    { label: 'Finished',    dot: v('status-finished'),    pill: fill('status-finished') },
  gave_up:     { label: 'Gave up',     dot: v('status-gave-up'),     pill: fill('status-gave-up') }
};

/** The statuses a user can choose, in order: a shelf life from untouched to
 *  abandoned. `not_started` is pickable so a start can be taken back. */
export const STATUS_ORDER: Status[] = [STATUS.notStarted, STATUS.inProgress, STATUS.finished, STATUS.shelved, STATUS.gaveUp];

/** Only these three read differently per media type; the rest are shared. */
const TYPED_LABEL: Partial<Record<Status, Record<MediaType, string>>> = {
  not_started: { game: 'Want to play', movie: 'Want to watch', book: 'Want to read' },
  in_progress: { game: 'Playing', movie: 'Watching', book: 'Reading' },
  finished: { game: 'Finished', movie: 'Watched', book: 'Read' }
};
export const statusLabel = (s: Status, type: MediaType) =>
  TYPED_LABEL[s]?.[type] ?? STATUS_META[s].label;


/** The one place the image host lives, so a size is a render-time choice and a bad
 *  host is one edit rather than a DELETE over every stored row. */
export const castPhoto = (path: string | null, size: 'w185' | 'w342' = 'w342') =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : null;

/** The sharpest copy of a stored screenshot. IGDB's 2x and 4K sizes are the same 1080p picture
 *  blown up, and its original is an 8 MB PNG; TMDB's original really is up to 4K. */
export const sharpShot = (path: string) =>
  path.replace(/\/t_screenshot_[a-z]+\//, '/t_1080p/').replace(/\/t\/p\/w\d+\//, '/t/p/original/');

/** media_credits.role for an actor. Everything else in that table is crew. */
export const CAST_ROLE = 'cast';

export const year = (d: string | null) => (d ? String(d).slice(0, 4) : null);

/** Supabase rejects with a plain {message, code, hint} object, not an Error, so
 *  `e instanceof Error` silently loses the only useful part. */
export const errText = (e: unknown, fallback: string): string => {
  // one of our functions refused: its message only says "non-2xx status code"
  if (e instanceof Error && e.name === 'FunctionsHttpError')
    return (e as { context?: Response }).context?.status === 429 ? 'Too many requests just now. Try again in a minute.' : fallback;
  const m = e && typeof e === 'object' ? (e as { message?: unknown }).message : null;
  return typeof m === 'string' && m ? m : fallback;
};
