/**
 * The shelf row's own rules, with no Supabase import, so they can be read and tested
 * without standing up a client. `api.ts` re-exports everything here, which is where
 * the rest of the app keeps importing it from.
 */

/** user_media.status is the `progress` enum — note: NOT the similarly named `status`
 *  enum, which has an extra 'started' value this column rejects. */
export type Status = 'not_started' | 'shelved' | 'in_progress' | 'finished' | 'gave_up';

export const STATUS = {
  notStarted: 'not_started',
  shelved: 'shelved',
  inProgress: 'in_progress',
  finished: 'finished',
  gaveUp: 'gave_up'
} as const satisfies Record<string, Status>;

/** How precisely the finish date was given. A row written before this existed has
 *  none, which reads as a full day — which is what it was. */
export type Precision = 'day' | 'month' | 'year';

/** What the "when did you finish?" panel answered. `at` null with a status of
 *  finished means they know they finished it and not when. */
export type Finish = { at: string | null; precision: Precision | null };

export type ShelfPatch = {
  status?: Status;
  rating?: number | null;
  favourited?: boolean;
  cover_asset_id?: number | null;
  /** Only read when `status` is finished. Left out, the date is stamped as now. */
  finished?: Finish;
  /** When a rating being put back was first given. Undo uses it: restoring last
   *  March's ★4 must not make it today's rating. Left out, a rating is stamped now. */
  ratedAt?: string | null;
};

/**
 * Whether this has actually come out, and what to call it when it has not.
 *
 * Nothing can go on a shelf before it exists: a status of "finished" on a game that
 * ships next year is not a mistake the app should let someone make, and a rating on it
 * is noise in everyone else's average.
 *
 * Only a date still ahead holds something back. A missing date does not: it is far
 * more often an old film or edition with no recorded day than anything upcoming.
 */
export function releaseState(releaseDate: string | null, now = new Date()) {
  // by the calendar on the wall: as a moment, a plain day starts at midnight UTC
  if (releaseDate && releaseDate.slice(0, 10) > ymd(now)) return { released: false, label: 'Upcoming' };
  return { released: true, label: '' };
}

/**
 * A date written as a plain day is midnight UTC, which in any negative offset reads
 * back as the day before — pick 3 March and the shelf says 2 March. Noon is far
 * enough from both edges that no real zone can shift the date.
 */
export const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();

/** Local calendar day as text. Every date comparison in the picker goes through this
 *  rather than through timestamps: two Dates for the same day differ by the time of
 *  day, which is the bug `noon` exists to avoid reintroducing. */
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * The window a finish date has to fall in, as plain calendar days.
 *
 * `max` is today: you cannot have finished something you have not got to. `min` is the
 * day it came out, for the same reason in the other direction — a game finished before
 * release is a typo, and it sorts above everything in "Recently finished". A release
 * date is a day, so it is sliced rather than parsed: `new Date('2017-12-20')` is
 * midnight UTC and reads back as the 19th anywhere west of Greenwich.
 */
export function finishBounds(releaseDate: string | null, now = new Date()) {
  return { min: releaseDate ? releaseDate.slice(0, 10) : null, max: ymd(now) };
}

/** Whether a day is inside those bounds. Days compare as text because they are text:
 *  'YYYY-MM-DD' sorts the same way the calendar does. */
export const canFinishOn = (day: string, { min, max }: { min: string | null; max: string }) =>
  day <= max && (!min || day >= min);

/** "Mar 3, 2020", "Mar 2020" or "2020", never more precision than was given. Empty
 *  for a finish with no date at all, so the caller shows a bare "Finished". */
export function finishedLabel(at: string | null, precision: Precision | null): string {
  if (!at) return '';
  const d = new Date(at);
  if (precision === 'year') return String(d.getFullYear());
  if (precision === 'month') return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * What to write to the shelf row, given the row as it stands. Pure, so the rules it
 * carries can be tested instead of trusted:
 *  - moving into finished stamps the date; moving out of it clears the date, so
 *    "Recently finished" orders by when you finished rather than when you added it
 *  - re-picking the status you already have keeps the original date, so a game you
 *    finished last year does not jump to the top of that row
 *  - going back to not started drops the rating with it: you cannot have rated
 *    something you never began
 *  - an answer from the "when did you finish?" panel beats both the old date and the
 *    clock, including "I don't know", which is a finished row with no date
 */
export function shelfWrite(
  patch: ShelfPatch,
  was: { status: Status; finishedAt: string | null } | null,
  now: string
): Omit<ShelfPatch, 'finished'> & {
  finished_at?: string | null;
  finished_precision?: Precision | null;
  rated_at?: string | null;
} {
  // "Recently rated" means the order the stars went on, which nothing else records:
  // created_at is when it was shelved and finished_at is when it ended.
  const rated = (r: number | null | undefined) =>
    r === undefined ? {} : { rated_at: r ? (ratedAt ?? now) : null };

  const { finished, ratedAt, ...raw } = patch;
  // 0 is how the app says unrated, and a stored 0 is a real score to every query
  // that asks `rating is not null`. It is written as nothing.
  const rest = raw.rating === 0 ? { ...raw, rating: null } : raw;
  if (rest.status === undefined) return { ...rest, ...rated(rest.rating) };

  const keep = was?.status === STATUS.finished ? was.finishedAt : null;
  const clears = rest.status === STATUS.notStarted;
  const done = rest.status === STATUS.finished;
  return {
    ...rest,
    finished_at: done ? (finished ? finished.at : keep ?? now) : null,
    // Only written when it can have changed: a re-pick that keeps the old date must
    // keep the precision that date was given with, and omitting the column leaves it.
    ...(done
      ? finished
        ? { finished_precision: finished.precision }
        : keep
          ? {}
          : { finished_precision: 'day' as Precision }
      : { finished_precision: null }),
    ...(clears ? { rating: null } : {}),
    ...rated(clears ? null : rest.rating)
  };
}

/** Nothing on it but "want to": the only kind of title a button may take off the shelf, or put on it, without asking. */
export const onlyWanted = (i: { status: Status; rating: number; favourited: boolean }) =>
  i.status === STATUS.notStarted && !i.rating && !i.favourited;
