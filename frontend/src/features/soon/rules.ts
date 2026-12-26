/** What is coming out, and in which order it is told: no network, so all of it can be tested. */
import type { LibraryItem } from '@/features/library/api';
import type { MediaType } from '@/features/library/labels';
import type { SeriesParts } from '@/features/library/loose';
import { STATUS } from '@/features/library/shelf';

/** How much of the date is known. */
export type Precision = 'day' | 'month' | 'quarter' | 'year';
export type Soon = {
  key: string;
  type: MediaType;
  externalId: string | null;
  /** Null until somebody saves it: opening it does. */
  mediaId: number | null;
  title: string;
  cover: string | null;
  /** YYYY-MM-DD, or null while nobody knows. */
  date: string | null;
  precision: Precision;
  /** "On your shelf" or "Next in Metro"; empty for the well-known ones. */
  why: string;
  /** 1 is the best known of its kind. */
  rank: number;
};
export type Known = Omit<Soon, 'key' | 'mediaId' | 'why'> & { externalId: string; date: string };

const keyOf = (type: MediaType, externalId: string | null, mediaId: number | null) => (externalId ? `${type}:${externalId}` : `m:${mediaId}`);
/** The first or last day of a year is how a source says it only knows the year. */
const guess = (date: string): Precision => (/-(01-01|12-31)$/.test(date) ? 'year' : 'day');

const KEY = (s: Soon) => {
  const d = s.date;
  if (!d) return '9999';
  if (s.precision === 'day') return d;
  if (s.precision === 'month') return `${d.slice(0, 7)}-99`;
  return `${d.slice(0, 4)}-98${s.precision === 'quarter' ? d.slice(5, 7) : '99'}`;
};
export const byDate = (a: Soon, b: Soon) => KEY(a).localeCompare(KEY(b)) || a.rank - b.rank || a.title.localeCompare(b.title);

/** What is on your shelf and not out yet, and the next part of a series you are up to date with. */
export function yoursOf(shelf: readonly LibraryItem[], series: readonly SeriesParts[], known: readonly Known[], today: string): Soon[] {
  const dates = new Map(known.map(k => [keyOf(k.type, k.externalId, null), k]));
  const out = new Map<string, Soon>();
  const add = (s: Omit<Soon, 'key' | 'precision' | 'rank'>) => {
    const key = keyOf(s.type, s.externalId, s.mediaId);
    const k = dates.get(key);
    const date = k?.date ?? s.date;
    if (out.has(key) || (date && date < today)) return;
    out.set(key, { ...s, key, date, precision: k?.precision ?? (date ? guess(date) : 'day'), rank: k?.rank ?? 0 });
  };
  for (const i of shelf) {
    // without a date it is far more often an old title than one that is still to come
    if (!i.releaseDate || i.status === STATUS.finished || i.status === STATUS.gaveUp) continue;
    add({ type: i.type, externalId: i.externalId, mediaId: i.mediaId, title: i.title, cover: i.cover, date: i.releaseDate.slice(0, 10), why: 'On your shelf' });
  }
  for (const s of series) {
    const last = s.parts.map(p => p.status).lastIndexOf(STATUS.finished);
    const next = last < 0 ? undefined : s.parts.slice(last + 1).find(p => p.status !== STATUS.gaveUp);
    const date = next?.releaseDate?.slice(0, 10) ?? null;
    if (!next || (next.out && date !== today)) continue;
    add({ type: s.type, externalId: next.externalId, mediaId: next.mediaId, title: next.title, cover: next.cover, date, why: next.status ? 'On your shelf' : `Next in ${s.name}` });
  }
  return [...out.values()].sort(byDate);
}

/** The rest of the list: without yours, and without what came out since it was made. */
export const knownOf = (known: readonly Known[], yours: ReadonlySet<string>, today: string): Soon[] =>
  known
    .map(k => ({ ...k, key: keyOf(k.type, k.externalId, null), mediaId: null, why: '' }))
    .filter(k => !yours.has(k.key) && k.date >= today)
    .sort(byDate);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = (d: string) => Number(d.slice(5, 7)) - 1;
const quarter = (d: string) => {
  const first = month(d) - (month(d) % 3);
  return `${MONTHS[first]} to ${MONTHS[first + 2]}`;
};

export type Group = { key: string; name: string; year: string; items: Soon[] };
/** Today, then month by month, then what only has a year, then what has nothing. */
export function groupsOf(list: readonly Soon[], today: string): Group[] {
  const groups = new Map<string, Group>();
  for (const s of list) {
    const d = s.date;
    const [key, name, year] = !d ? ['none', 'No date yet', '']
      : s.precision === 'day' && d === today ? ['today', 'Today', '']
      : s.precision === 'day' || s.precision === 'month' ? [d.slice(0, 7), MONTHS[month(d)], d.slice(0, 4)]
      : [d.slice(0, 4), `Later in ${d.slice(0, 4)}`, ''];
    const g = groups.get(key) ?? { key, name, year, items: [] };
    g.items.push(s);
    groups.set(key, g);
  }
  return [...groups.values()];
}

const DAY = 86_400_000;
/** The big number on the right, or what is still missing from the date. */
export function countdown(s: Soon, today: string): { big: string; small: string; now?: boolean } {
  if (!s.date) return { big: '', small: '' };
  if (s.precision === 'month') return { big: '', small: 'Day not set' };
  if (s.precision === 'quarter') return { big: '', small: quarter(s.date) };
  if (s.precision === 'year') return { big: '', small: 'Month not set' };
  const n = Math.round((Date.parse(s.date) - Date.parse(today)) / DAY);
  return n <= 0 ? { big: 'Out', small: 'today', now: true } : { big: String(n), small: n === 1 ? 'day' : 'days' };
}

const KIND: Record<MediaType, string> = { game: 'Game', movie: 'Movie', book: 'Book' };
/** "Movie, 15 January": the year stands beside the month already. */
export function lineOf(s: Soon): string {
  const d = s.date;
  const when = !d ? '' : s.precision === 'day' ? `${Number(d.slice(8))} ${MONTHS[month(d)]}` : s.precision === 'month' ? `${MONTHS[month(d)]} ${d.slice(0, 4)}` : d.slice(0, 4);
  return [KIND[s.type], when].filter(Boolean).join(', ');
}

/** The `n` best known, still in the order of their dates. */
export function bestKnown(items: readonly Soon[], n: number): Soon[] {
  const best = new Set([...items].sort((a, b) => a.rank - b.rank).slice(0, n));
  return items.filter(i => best.has(i));
}
