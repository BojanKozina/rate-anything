/** Turning what the three sources send into one list of titles that aren't out yet. */
export type Precision = 'day' | 'month' | 'quarter' | 'year';
export type Upcoming = {
  external_id: string;
  title: string;
  cover: string | null;
  release_date: string;
  precision: Precision;
  /** 1 is the best known. */
  rank: number;
};
/** How many of each kind are kept. */
export const KEEP = 60;

export type UpcomingGame = {
  id: number;
  name: string;
  first_release_date?: number;
  cover?: { image_id: string };
  release_dates?: { date?: number; human?: string }[];
};
export type UpcomingMovie = { id: number; title?: string; poster_path?: string | null; release_date?: string };
export type UpcomingBook = { id: number; title?: string | null; release_date?: string | null; image?: { url?: string | null } | null };

/** IGDB writes a date the way it is known: "Mar 26, 2027", "Mar 2027", "Q1 2027" or "2027". */
export function precisionOf(human: string | undefined): Precision {
  const t = (human ?? '').trim();
  if (/^\d{4}$/.test(t) || /TBD/i.test(t)) return 'year';
  if (/^Q[1-4]\b/i.test(t)) return 'quarter';
  if (/^[A-Za-z]+\.? \d{4}$/.test(t)) return 'month';
  return 'day';
}
/** The first or the last day of a year is how a source says it only knows the year. */
const edge = (day: string): Precision => (/-(01-01|12-31)$/.test(day) ? 'year' : 'day');
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** In the order they came, which is best known first; a second book of the same name is a translation or another edition. */
function ranked(rows: (Omit<Upcoming, 'rank'> | null)[], today: string): Upcoming[] {
  const names = new Set<string>();
  return rows
    .filter((r): r is Omit<Upcoming, 'rank'> => {
      if (!r || !r.title || /^untitled$/i.test(r.title) || !DAY.test(r.release_date) || r.release_date <= today) return false;
      const name = r.title.toLowerCase();
      return !names.has(name) && !!names.add(name);
    })
    .slice(0, KEEP)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export const upcomingGames = (games: UpcomingGame[], today: string) =>
  ranked(games.map(g => g.first_release_date ? {
    external_id: String(g.id),
    title: g.name,
    cover: g.cover ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${g.cover.image_id}.webp` : null,
    release_date: new Date(g.first_release_date * 1000).toISOString().slice(0, 10),
    precision: precisionOf(g.release_dates?.find(d => d.date === g.first_release_date)?.human)
  } : null), today);

export const upcomingMovies = (movies: UpcomingMovie[], today: string) =>
  ranked(movies.map(m => ({
    external_id: String(m.id),
    title: m.title ?? '',
    cover: m.poster_path ? `https://image.tmdb.org/t/p/w780${m.poster_path}` : null,
    release_date: m.release_date ?? '',
    precision: edge(m.release_date ?? '')
  })), today);

export const upcomingBooks = (books: UpcomingBook[], today: string) =>
  ranked(books.map(b => ({
    external_id: String(b.id),
    title: b.title ?? '',
    cover: b.image?.url ?? null,
    release_date: b.release_date ?? '',
    precision: edge(b.release_date ?? '')
  })), today);
