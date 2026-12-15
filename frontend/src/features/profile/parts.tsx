/**
 * Small pieces the profile shares with notifications and the safety dialogs.
 */
import type { MediaType } from '@/features/library/api';
import { initialOf, swatchOf } from './data';

/** [type, column heading, what one of them is called, its colour] */
export const KINDS = [
  ['game', 'Games', 'game', 'var(--color-games)'],
  ['movie', 'Movies', 'movie', 'var(--color-movies)'],
  ['book', 'Books', 'book', 'var(--color-books)']
] as const satisfies readonly (readonly [MediaType, string, string, string])[];

/**
  * The square. A photo if there is one, else the handle's own colour and its first
  * letter — never a grey silhouette, which is what every profile would be today.
  *
  * Rounded like a review's avatar rather than a circle, and by the same proportion
  * at every size: 4px on a 120px square reads as a hard corner.
  */
export function Avatar({
  name, photo, colour, size
}: {
  name: string;
  photo: string | null;
  colour: string | null;
  size: number;
}) {
  const sw = swatchOf(name, colour);
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center font-extrabold text-ink-inverse"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.4),
        borderRadius: Math.max(4, Math.round(size * 0.085)),
        background: photo ? `url(${photo}) center/cover no-repeat, var(--color-raised)` : sw[2],
      }}
    >
      {photo ? '' : initialOf(name)}
    </span>
  );
}
