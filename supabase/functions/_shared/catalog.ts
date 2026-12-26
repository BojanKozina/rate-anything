/**
 * What a title looks like when it is saved to the shared catalogue, and the rules for
 * picking the right book. No imports, so the frontend's tests can read it too.
 */
export type MediaType = 'game' | 'movie' | 'book';

export type Hit = {
  externalId: string;
  title: string;
  year: string | null;
  summary: string | null;
  releaseDate: string | null;
  rating: number | null;
  ratingCount: number | null;
  covers: string[];
  screenshots: string[];
  videos: { url: string; name: string | null }[];
  genres: string[];
  themeScores: Record<string, number>;
  svd: number[];
  semanticHint: string;
  developers: string[];
  publishers: string[];
  cast?: { name: string; character: string | null; photo: string | null }[];
  seriesId?: number | null;
  seriesName?: string | null;
  seriesPosition?: number | null;
  seriesCount?: number | null;
};

/** One book of a series, as Hardcover lists it. `users` picks between translations. */
export type SeriesRow = { externalId: string; title: string; cover: string | null; position: number | null; users?: number };

export const SOURCE = { game: 'igdb', movie: 'tmdb', book: 'hardcover' } as const;
/** [who made it, who released it]: the details page lists the roles by these names. */
const ROLES = { game: ['developer', 'publisher'], movie: ['director', 'studio'], book: ['author', 'publisher'] } as const;

/** The jsonb that public.save_catalog_item takes. */
export function catalogItem(type: MediaType, hit: Hit, strip: SeriesRow[] = []) {
  const [made, released] = ROLES[type];
  // an actor billed twice keeps one row; their parts are joined so neither is lost
  const cast = new Map<string, { photo: string | null; parts: string[] }>();
  for (const c of hit.cast ?? []) {
    const held = cast.get(c.name) ?? { photo: null, parts: [] };
    held.photo ??= c.photo;
    if (c.character) held.parts.push(c.character);
    cast.set(c.name, held);
  }
  return {
    media_type: type,
    external_source: SOURCE[type],
    external_id: hit.externalId,
    name: hit.title,
    summary: hit.summary,
    release_date: hit.releaseDate,
    rating: hit.rating,
    rating_count: hit.ratingCount,
    series_id: hit.seriesId ?? null,
    series_name: hit.seriesName ?? null,
    series_position: hit.seriesPosition ?? null,
    series_count: hit.seriesCount ?? null,
    assets: [
      ...hit.covers.map((path, position) => ({ kind: 'cover', path, name: null, position })),
      ...hit.screenshots.map((path, position) => ({ kind: 'screenshot', path, name: null, position })),
      ...hit.videos.map((v, position) => ({ kind: 'trailer', path: v.url, name: v.name, position }))
    ],
    genres: hit.genres,
    credits: [
      ...[...hit.developers.map(name => ({ name, role: made })), ...hit.publishers.map(name => ({ name, role: released }))]
        .map((c, position) => ({ ...c, character_name: null, photo: null, position })),
      ...[...cast].map(([name, c], position) => ({
        name, role: 'cast', character_name: c.parts.join(' / ') || null, photo: c.photo, position
      }))
    ],
    strip: strip.map(s => ({ external_id: s.externalId, title: s.title, cover: s.cover, position: s.position })),
    themes: hit.themeScores,
    svd: hit.svd,
    semantic_hint: hit.semanticHint
  };
}

/**
 * The real books of a series, out of everything Hardcover files under it.
 *
 * Every translation is its own book record sharing the original's position, so "Red
 * Rising Saga" answers with thirty-seven rows carrying seven different #1s — Hungarian,
 * Hebrew, Greek, Latvian and so on. One book per position is the whole rule, and the
 * one to keep is the edition most people have, which is the language the series was
 * written in rather than whichever translation happened to sort first.
 *
 * Whole numbers only: split foreign editions (4.1), novellas and companion works are
 * filed under the series but are not part of the strip you would read.
 */
export function primaryBooks<T extends SeriesRow>(rows: T[]): T[] {
  const best = new Map<number, T>();
  for (const r of rows) {
    if (r.position === null || !Number.isInteger(r.position)) continue;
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
 * gained a book since somebody last looked. More than claimed is normal: `primaryBooks`
 * drops translations the count still includes.
 */
export function needsStrip(held: number, expected: number | null): boolean {
  if (!held) return true;
  return expected !== null && held < expected;
}

export const cleanTitle = (t: string) => t.replace(/\s*\([^)]*\)\s*$/, '').trim();
// letters of any alphabet: with only a-z, every Japanese title was the same empty word
const norm = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The search result that is the same book as one of our imported rows, or none.
 *
 * The imported year is often a reprint, so an earlier original is fine; a book published
 * after our row's year is a different, newer book with the same title. A known author that
 * matches nothing means a same-titled stranger: take no book over the wrong one. With no
 * author, two same-titled books (Krakauer's Into the Wild vs Warriors) are a coin toss.
 */
export function pickBook<T extends Pick<Hit, 'title' | 'year' | 'developers'>>(
  ours: { name: string; year: number | null; authors: string[] },
  results: T[]
): T | null {
  const target = norm(cleanTitle(ours.name));
  if (!target) return null;
  const authors = ours.authors.map(norm).filter(Boolean);
  const same = results.filter(
    r => norm(cleanTitle(r.title)) === target && !(ours.year && r.year && Number(r.year) > ours.year + 2)
  );
  if (!authors.length) return same.length === 1 ? same[0] : null;
  const byAuthor = (r: T) =>
    r.developers.map(norm).some(a => a && authors.some(o => a === o || a.includes(o) || o.includes(a)));
  return same.find(byAuthor) ?? same.find(r => !r.developers.length) ?? null;
}
