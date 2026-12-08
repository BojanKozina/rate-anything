/**
 * How long a review is allowed to be, and how far past that one has gone.
 *
 * Nothing stopped a title at all before: a 128,612-character one saved fine and then
 * owned every page it appeared on. These are soft limits — the field keeps accepting
 * what you type so a paste is never silently truncated — and the Post button is what
 * actually refuses.
 */
export const TITLE_MAX = 100;
export const BODY_MAX = 8000;

/**
 * Characters past the limit, or 0 inside it.
 *
 * Counted in code points, not `String.length`, which counts UTF-16 units and would
 * charge two for every emoji and four for a flag. Postgres counts characters the same
 * way, so a limit enforced here means the same thing as one enforced in the column.
 */
export const over = (text: string, max: number) => Math.max(0, [...text].length - max);

/** What to say about it. Empty while the text is inside its limit. */
export function overflowNote(text: string, max: number, what: string): string {
  const past = over(text, max);
  if (!past) return '';
  return `That ${what} is ${past.toLocaleString()} character${past === 1 ? '' : 's'} too long. Trim it to post.`;
}
