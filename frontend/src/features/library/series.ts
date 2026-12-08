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
  /** How many Hardcover users have it. Only used to pick between translations of the
   *  same book, and not stored: the strip has no use for it afterwards. */
  users?: number;
};

/**
 * The real books of a series, out of everything Hardcover files under it.
 *
 * Every translation is its own book record sharing the original's position, so "Red
 * Rising Saga" answers with thirty-seven rows carrying seven different #1s — Hungarian,
 * Hebrew, Greek, Latvian and so on. One book per position is the whole rule, and the
 * one to keep is the edition most people have, which is the language the series was
 * written in rather than whichever translation happened to sort first.
 *
 * Rows with no position are companion works and art books. They are filed under the
 * series but they are not part of it, and they have no number to put on the badge.
 */
/**
 * Whether a position is a book in the series rather than something filed beside it.
 *
 * Whole numbers only. Hardcover gives a split foreign edition its own position — Iron
 * Gold is 4 in English and 4.1 in French, Dark Age is 5, 5.1 and 5.2 — and it numbers
 * novellas and companion pieces the same way. Nothing in the row says which kind a
 * fraction is, and the strip is meant to be the series you would read, not every
 * artifact filed under it. Read as well as written through this, so a strip stored
 * before the rule existed is cleaned on its way to the page.
 */
export const isPrimary = (position: number | null): position is number =>
  position !== null && Number.isInteger(position);

export function primaryBooks(rows: SeriesBook[]): SeriesBook[] {
  const best = new Map<number, SeriesBook>();
  for (const r of rows) {
    if (!isPrimary(r.position)) continue;
    const held = best.get(r.position);
    if (!held || (r.users ?? 0) > (held.users ?? 0)) best.set(r.position, r);
  }
  return [...best.values()].sort((a, b) => a.position! - b.position!);
}

/**
 * Whether the stored strip is worth refetching from Hardcover.
 *
 * `held` is how many rows we already have, `expected` what the catalog claims the
 * series runs to. Nothing stored means fetch it. Fewer than claimed means the series
 * gained a book since somebody last looked — the only way a new release ever reaches
 * a strip that is otherwise written once and read forever. More than claimed is
 * normal: `primaryBooks` drops translations the count still includes.
 */
export function needsStrip(held: number, expected: number | null): boolean {
  if (!held) return true;
  return expected !== null && held < expected;
}

