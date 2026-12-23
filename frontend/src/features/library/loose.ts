import { STATUS } from './shelf';
import type { Status } from './shelf';
import type { MediaType } from './labels';

/** The Loose ends rules: which series you left open, and which part comes next. */
export type Part = {
  externalId: string;
  title: string;
  cover: string | null;
  position: number;
  /** Null until somebody saves it: opening it does. */
  mediaId: number | null;
  out: boolean;
  releaseDate: string | null;
  status: Status | null;
  rating: number;
};
export type SeriesParts = { id: number; type: MediaType; name: string; parts: Part[] };
export type LooseEnd = SeriesParts & { next: Part; last: Part; progress: string };

const DONE: Record<MediaType, string> = { game: 'played', movie: 'watched', book: 'read' };

/** What to play, watch or read next: the first open part after the last one you finished, else the
 *  first one you skipped. Null when nothing is finished, or nothing that is out is still open. */
export function looseEnd(s: SeriesParts): LooseEnd | null {
  const done = s.parts.filter(p => p.status === STATUS.finished);
  if (!done.length) return null;
  const open = (p: Part) => p.out && p.status !== STATUS.finished && p.status !== STATUS.gaveUp;
  const last = done[done.length - 1];
  const next = s.parts.slice(s.parts.indexOf(last) + 1).find(open) ?? s.parts.find(open);
  if (!next) return null;

  const first = done[0];
  const progress =
    s.parts.indexOf(next) > s.parts.indexOf(last)
      ? `${done.length} of ${s.parts.filter(p => p.out).length} ${DONE[s.type]}`
      : s.parts.indexOf(next) > s.parts.indexOf(first)
        ? `You skipped number ${next.position}`
        : s.parts.indexOf(first) === 1
          ? 'You skipped the first one'
          : `You started at number ${first.position}`;
  return { ...s, next, last, progress };
}

/** Every series left open, the ones you liked most first. */
export const looseEnds = (all: SeriesParts[]) =>
  all.flatMap(s => looseEnd(s) ?? []).sort((a, b) => b.last.rating - a.last.rating || a.name.localeCompare(b.name));

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export const countWord = (n: number) => COUNT[n] ?? String(n);
