/**
 * What a typed query is matched against on the shelf.
 *
 * The box used to look at the title and nothing else, so "howey" found none of the
 * four Hugh Howey books and "silo" missed Dust and Shift — both Silo novels, neither
 * with Silo in the title. It now also sees whoever made the thing and the series it
 * belongs to.
 *
 * The same three fields for every medium, on purpose: a film's director, a game's
 * studio and a book's author all arrive as plain credits, so nothing here knows or
 * cares which kind it is. Actors are left out for the same reason — a film carries
 * twenty and a game carries none, and including them would make one medium's search
 * quietly better than the others'.
 */

/** Joined on a newline because a query never contains one: without a separator a
 *  search for "dust hugh" would match across the gap between the title and the
 *  author and find a book whose name contains neither phrase. */
const GAP = '\n';

/** Built once per item at fetch time. Lower-cased here rather than on every keystroke
 *  of every row — a shelf of five hundred re-filters on each letter typed. */
export const searchKey = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join(GAP).toLowerCase();

/** Whether an item matches. The needle is expected already trimmed and lower-cased,
 *  which is what the page's debounce produces. */
export const matches = (key: string, needle: string) => !needle || key.includes(needle);
