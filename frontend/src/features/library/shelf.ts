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

export type ShelfPatch = {
  status?: Status;
  rating?: number | null;
  favourited?: boolean;
  cover_asset_id?: number | null;
};

/**
 * What to write to the shelf row, given the row as it stands. Pure, so the rules it
 * carries can be tested instead of trusted:
 *  - moving into finished stamps the date; moving out of it clears the date, so
 *    "Recently finished" orders by when you finished rather than when you added it
 *  - re-picking the status you already have keeps the original date, so a game you
 *    finished last year does not jump to the top of that row
 *  - going back to not started drops the rating with it: you cannot have rated
 *    something you never began
 */
export function shelfWrite(
  patch: ShelfPatch,
  was: { status: Status; finishedAt: string | null } | null,
  now: string
): ShelfPatch & { finished_at?: string | null; rated_at?: string | null } {
  // "Recently rated" means the order the stars went on, which nothing else records:
  // created_at is when it was shelved and finished_at is when it ended.
  const rated = (r: number | null | undefined) =>
    r === undefined ? {} : { rated_at: r ? now : null };

  if (patch.status === undefined) return { ...patch, ...rated(patch.rating) };

  const keep = was?.status === STATUS.finished ? was.finishedAt : null;
  const clears = patch.status === STATUS.notStarted;
  return {
    ...patch,
    finished_at: patch.status === STATUS.finished ? keep ?? now : null,
    ...(clears ? { rating: null } : {}),
    ...rated(clears ? null : patch.rating)
  };
}
