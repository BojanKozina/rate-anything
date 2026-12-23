import type { SeriesRow } from './catalog.ts';

/**
 * Which parts a game or movie series has, and in what order. Hardcover numbers its books itself;
 * IGDB and TMDB don't, so here a series is its parts by release date. No imports that run, so the
 * frontend's tests can read it too.
 */
export type SeriesPart = SeriesRow & { releaseDate: string | null };
export type Series = { id: number; name: string; position: number; parts: SeriesPart[] };

/** series_books keys on the number alone, and three sources count from 1: games and movies are
 *  moved out of Hardcover's range. Both stay inside a Postgres integer. */
const GAME_BASE = 1_000_000_000;
const MOVIE_BASE = 2_000_000_000;

/** Longer than this is a brand (Mario, Pokémon), not something anyone finishes. */
const MAX_PARTS = 20;

export type SeriesGame = {
  id: number;
  name: string;
  /** 0 main game, 4 standalone expansion, 8 remake, 9 remaster, 10 expanded edition */
  game_type?: number;
  parent_game?: number;
  first_release_date?: number;
  total_rating_count?: number;
  hypes?: number;
  cover?: { image_id: string };
  collections?: number[];
};

const byDate = (a: { releaseDate: string | null }, b: { releaseDate: string | null }) =>
  (a.releaseDate ?? '9999').localeCompare(b.releaseDate ?? '9999');

/**
 * The parts of one IGDB collection, each with every version of it.
 *
 * A collection holds remasters, mobile spin-offs and rumours beside the games people mean by the
 * series. A remake or remaster counts as the game it remakes, so finishing either finishes that
 * part. A released game needs a fair share of the ratings of the series' best known one (new ones
 * only a few), an unreleased one needs people waiting for it.
 */
function collectionParts(games: SeriesGame[], now: number) {
  const byId = new Map(games.map(g => [g.id, g]));
  const root = (g: SeriesGame) => {
    // at most a few steps (remaster of a remake of a game); the bound is against a loop in the data
    for (let i = 0; i < 5; i++) {
      if (![8, 9, 10].includes(g.game_type ?? 0)) break;
      // the parent can be an edition that isn't listed; then the main game of the same name is meant
      const parent = byId.get(g.parent_game ?? -1) ?? games.find(m => !m.game_type && m.name === g.name);
      if (!parent) break;
      g = parent;
    }
    return g.id;
  };
  const versions = new Map<number, SeriesGame[]>();
  for (const g of games) versions.set(root(g), [...(versions.get(root(g)) ?? []), g]);

  const votes = (g: SeriesGame) => g.total_rating_count ?? 0;
  const top = Math.max(0, ...games.map(votes));
  return [...versions]
    .map(([main, all]) => {
      const best = all.reduce((a, b) => (votes(b) > votes(a) ? b : a));
      const dates = all.flatMap(g => g.first_release_date ?? []);
      const date = dates.length ? Math.min(...dates) * 1000 : null;
      const out = date !== null && date <= now;
      const recent = out && now - date! < 2 * 365 * 86_400_000;
      return {
        // the game itself first, then its other versions
        ids: [main, ...all.map(g => g.id)],
        keep: out ? votes(best) >= (recent ? 20 : Math.max(20, top * 0.05)) : Math.max(...all.map(g => g.hypes ?? 0)) >= 10,
        externalId: String(best.id),
        title: best.name,
        cover: best.cover ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${best.cover.image_id}.webp` : null,
        releaseDate: date === null ? null : new Date(date).toISOString().slice(0, 10)
      };
    })
    .filter(p => p.keep)
    .sort(byDate);
}

/** The series a game belongs to: of its collections with at least two parts, the one where it is a
 *  part of its own rather than a version of another ("Final Fantasy VII Remake"), then the
 *  narrowest ("Assassin's Creed II" before "Assassin's Creed"). */
export function gameSeries(id: number, collections: { id: number; name: string }[], games: SeriesGame[], now = Date.now()): Series | null {
  let found: (Series & { rank: number }) | null = null;
  for (const c of collections) {
    const parts = collectionParts(games.filter(g => g.collections?.includes(c.id)), now);
    const position = parts.findIndex(p => p.ids.includes(id)) + 1;
    if (!position || parts.length < 2 || parts.length > MAX_PARTS) continue;
    const rank = parts.length + (parts[position - 1].ids[0] === id ? 0 : 100);
    if (found && found.rank <= rank) continue;
    found = {
      rank,
      id: GAME_BASE + c.id,
      name: c.name,
      position,
      parts: parts.map(({ externalId, title, cover, releaseDate }, i) => ({ externalId, title, cover, releaseDate, position: i + 1 }))
    };
  }
  return found;
}

export type Collection = {
  id: number;
  name: string;
  parts?: { id: number; title?: string; poster_path?: string | null; release_date?: string; adult?: boolean }[];
};

/** A TMDB collection as a series. */
export function movieSeries(id: number, c: Collection): Series | null {
  const parts = (c.parts ?? [])
    .filter(p => !p.adult)
    .map(p => ({
      externalId: String(p.id),
      title: p.title ?? 'Untitled',
      cover: p.poster_path ? `https://image.tmdb.org/t/p/w780${p.poster_path}` : null,
      releaseDate: p.release_date || null
    }))
    .sort(byDate)
    .map((p, i) => ({ ...p, position: i + 1 }));
  const position = parts.findIndex(p => p.externalId === String(id)) + 1;
  if (!position || parts.length < 2) return null;
  return { id: MOVIE_BASE + c.id, name: c.name.replace(/ collection$/i, ''), position, parts };
}
