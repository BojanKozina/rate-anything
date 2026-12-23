/**
 * The series rules, with no Supabase import, so they can be read and tested without
 * standing up a client. `api.ts` re-exports everything here, which is where the rest
 * of the app keeps importing it from.
 */

/** One book of a series, as the strip on the details page draws it. */
export type SeriesBook = {
  externalId: string;
  title: string;
  cover: string | null;
  position: number | null;
};

/**
 * Whether a position is a book in the series rather than something filed beside it.
 *
 * Whole numbers only. Hardcover gives a split foreign edition its own position — Iron
 * Gold is 4 in English and 4.1 in French, Dark Age is 5, 5.1 and 5.2 — and it numbers
 * novellas and companion pieces the same way. Nothing in the row says which kind a
 * fraction is, and the strip is meant to be the series you would read, not every
 * artifact filed under it. The server saves strips by the same rule
 * (`primaryBooks`); this cleans the ones stored before it existed.
 */
export const isPrimary = (position: number | null): position is number =>
  position !== null && Number.isInteger(position);
