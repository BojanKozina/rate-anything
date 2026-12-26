// TMDB needs a secret and is rate-limited per key, so the search runs server-side.
// Deploy with:
//   supabase secrets set TMDB_API_READ_ACCESS_TOKEN=...
//   supabase functions deploy tmdb-search
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { scoreMediaML } from '../_shared/ml.ts';
import { Busy, ask as upstream, refusal } from '../_shared/upstream.ts';
import { catalogItem } from '../_shared/catalog.ts';
import { adminClient, saveHit, saveSeries, seriesDue } from '../_shared/save.ts';
import { movieSeries } from '../_shared/series.ts';
import type { Collection, Series } from '../_shared/series.ts';

// Wildcard on purpose, same reasoning as igdb-search: the budget below is the guard.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Expose-Headers': 'Retry-After'
};

/** Per-caller budget, same shape as igdb-search. A list search costs two TMDB
 *  requests and a detail fetch costs one, so 30 a minute cannot exhaust a key. */
const RATE_WINDOW = 60_000;
const RATE_MAX = 30;
const seen = new Map<string, number[]>();

function overBudget(key: string) {
  const now = Date.now();
  const hits = (seen.get(key) ?? []).filter(t => now - t < RATE_WINDOW);
  hits.push(now);
  seen.set(key, hits);
  // the map would otherwise grow for the life of the isolate
  if (seen.size > 500) for (const [k, v] of seen) if (!v.some(t => now - t < RATE_WINDOW)) seen.delete(k);
  return hits.length > RATE_MAX;
}

/** Who is calling, for the budget above: the JWT's subject. Everyone without a readable
 *  token shares one bucket on purpose. The only other identifier here is x-forwarded-for,
 *  which the caller writes itself, so a budget keyed on it is no budget at all. */
function caller(req: Request) {
  const jwt = req.headers.get('authorization')?.replace(/^Bearer /i, '');
  const sub = jwt?.split('.')[1];
  if (sub) {
    try {
      return String(JSON.parse(atob(sub.replace(/-/g, '+').replace(/_/g, '/'))).sub ?? 'anon');
    } catch {
      // unreadable token: into the shared bucket
    }
  }
  return 'anon';
}

const IMG = (size: string, path: string) => `https://image.tmdb.org/t/p/${size}${path}`;
const img = (size: string, path?: string | null) => (path ? IMG(size, path) : null);

type Movie = {
  id: number;
  adult?: boolean;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  vote_average?: number;
  vote_count?: number;
  genre_ids?: number[];
  genres?: { id: number; name: string }[];
  keywords?: { keywords?: { name: string }[] };
  production_companies?: { name: string }[];
  videos?: {
    results: { site: string; type: string; key: string; name?: string; official?: boolean; published_at?: string }[];
  };
  credits?: {
    crew: { job: string; name: string }[];
    cast: { name: string; character?: string; order: number; profile_path?: string | null }[];
  };
  images?: { posters: { file_path: string }[]; backdrops: { file_path: string }[] };
};

/** Genre ids only come back from /search, so the id→name table is fetched once and
 *  kept for the life of the isolate. It changes about never. */
let genreNames: Map<number, string> | null = null;

async function ask(path: string, token: string) {
  const res = await upstream(`https://api.themoviedb.org/3${path}`, {
    headers: { Authorization: `Bearer ${token}`, accept: 'application/json' }
  });
  if (!res.ok) {
    // log the body, tell the caller only the status: it can name our key
    console.error(`TMDB ${res.status}: ${await res.text()}`);
    throw new Error(`TMDB ${res.status}`);
  }
  return await res.json();
}

async function genres(token: string) {
  if (genreNames) return genreNames;
  const body = await ask('/genre/movie/list?language=en-US', token);
  genreNames = new Map((body.genres ?? []).map((g: { id: number; name: string }) => [g.id, g.name]));
  return genreNames;
}

/** The shape the frontend's SearchHit expects, filled as far as the endpoint allows.
 *  A /search row has no cast, trailers or extra images; the detail call adds them. */
function hit(m: Movie, genreOf: Map<number, string>) {
  const poster = img('w780', m.poster_path);
  const date = m.release_date || null;
  const posters = (m.images?.posters ?? []).map(p => IMG('w780', p.file_path));
  const backdrops = (m.images?.backdrops ?? []).map(b => IMG('w1280', b.file_path));
  const fallbackShot = img('w1280', m.backdrop_path);

  const genreList = m.genres?.length
    ? m.genres.map(g => g.name)
    : ((m.genre_ids ?? []).map(id => genreOf.get(id)).filter(Boolean) as string[]);
  const keywords = (m.keywords?.keywords ?? []).map(k => k.name);
  const title = m.title ?? m.name ?? 'Untitled';
  const ml = scoreMediaML({
    title,
    summary: m.overview || null,
    genres: genreList,
    keywords
  });

  return {
    externalId: String(m.id),
    title,
    summary: m.overview || null,
    releaseDate: date,
    year: date ? date.slice(0, 4) : null,
    // TMDB scores out of 10; the catalog column and every rating badge assume IGDB's
    // 0-100, so convert here rather than teach the UI two scales.
    rating: m.vote_average ? Math.round(m.vote_average * 10) : null,
    ratingCount: m.vote_count ?? null,
    cover: poster,
    // the movie's own poster leads, alternates follow
    covers: [...new Set([poster, ...posters].filter(Boolean))].slice(0, 10) as string[],
    screenshots: (backdrops.length ? backdrops : [fallbackShot].filter(Boolean) as string[]).slice(0, 7),
    // What people expect first is the main theatrical trailer. It is a `Trailer`
    // rather than a `Teaser`, is flagged official, usually says so in its name, and
    // came out during the original campaign — home-release promos ("Now on 4K UHD")
    // carry the same type but are published years later, so the date breaks ties.
    videos: (m.videos?.results ?? [])
      .filter(v => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
      .sort(
        (a, b) =>
          Number(a.type !== 'Trailer') - Number(b.type !== 'Trailer') ||
          Number(!a.official) - Number(!b.official) ||
          Number(!/official trailer/i.test(a.name ?? '')) -
            Number(!/official trailer/i.test(b.name ?? '')) ||
          (a.published_at ?? '').localeCompare(b.published_at ?? '')
      )
      .slice(0, 6)
      .map(v => ({ url: `https://www.youtube.com/watch?v=${v.key}`, name: v.name ?? null })),
    genres: genreList,
    themes: ml.themes,
    themeScores: ml.themeScores,
    svd: ml.svd,
    semanticHint: ml.semanticHint,
    keywords: keywords.slice(0, 24),
    // `developers` is whoever made it and `publishers` whoever put it out; for a film
    // that is the director and the studio. api.ts names the credit rows per media type.
    developers: (m.credits?.crew ?? []).filter(c => c.job === 'Director').map(c => c.name).slice(0, 4),
    publishers: (m.production_companies ?? []).map(c => c.name).slice(0, 3),
    // Only the path is kept, never a built URL: the size belongs to whatever is
    // rendering the face, and a host baked into every row is a migration waiting
    // to happen. api.ts turns these into URLs.
    cast: (m.credits?.cast ?? [])
      .slice()
      .sort((a, b) => a.order - b.order)
      .slice(0, 20)
      .map(c => ({ name: c.name, character: c.character || null, photo: c.profile_path ?? null }))
  };
}

const film = (id: string | number, token: string): Promise<Movie> =>
  ask(`/movie/${id}?language=en-US&append_to_response=videos,credits,images,keywords&include_image_language=en,null`, token);

/** TMDB lets nobody keep its data longer than 6 months, so an hourly job in the database asks for
 *  this. claim_old_movies() hands out only films that are due, so it needs no signing in: calling
 *  it more often finds nothing to do. One that fails is handed out again a day later. */
async function refreshOld(token: string) {
  const admin = adminClient();
  const { data, error } = await admin.rpc('claim_old_movies');
  if (error) throw new Error('Could not read which films are due');
  const due = (data ?? []) as { id: number; external_id: string }[];
  if (!due.length) return { due: 0, refreshed: 0 };
  const names = await genres(token);
  const one = async (d: (typeof due)[number]) => {
    try {
      // null: TMDB no longer has it. People's ratings hang on ours, so it stays as it is
      const m = await film(d.external_id, token).catch(e => {
        if (e instanceof Error && e.message === 'TMDB 404') return null;
        throw e;
      });
      const h = m && hit(m, names);
      const { error } = await admin.rpc('refresh_movie', {
        p_media_id: d.id,
        // the main poster only: ten for every film would fill the database
        p_item: h && catalogItem('movie', { ...h, covers: h.covers.slice(0, 1) })
      });
      if (error) throw error;
      return true;
    } catch (e) {
      console.error('refresh', d.external_id, e);
      return false;
    }
  };
  let refreshed = 0;
  for (let i = 0; i < due.length; i += 5) refreshed += (await Promise.all(due.slice(i, i + 5).map(one))).filter(Boolean).length;
  return { due: due.length, refreshed };
}

serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  if (new URL(req.url).searchParams.has('refresh')) {
    try {
      const token = Deno.env.get('TMDB_API_READ_ACCESS_TOKEN');
      if (!token) throw new Error('TMDB_API_READ_ACCESS_TOKEN not set');
      return new Response(JSON.stringify(await refreshOld(token)), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    } catch (err) {
      return refusal(err, CORS);
    }
  }

  // the key every copy of the app carries opens the gate too, but it is nobody
  const sub = caller(req);
  if (sub === 'anon') {
    return new Response(JSON.stringify({ error: 'Sign in required' }), { status: 401, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
  if (overBudget(sub)) {
    return refusal(new Busy(60), CORS);
  }

  try {
    const token = Deno.env.get('TMDB_API_READ_ACCESS_TOKEN');
    if (!token) throw new Error('TMDB_API_READ_ACCESS_TOKEN not set');

    const { query, deep, id, save, series } = await req.json();

    // Which series these saved films belong to, looked up together and stored. A film that fails
    // is left out rather than saved as "no series", so the next visit asks again.
    if (series) {
      const admin = adminClient();
      const due = await seriesDue(admin, 'movie', series);
      const collections = new Map<number, Promise<Collection>>();
      const lookUp = async (d: (typeof due)[number]): Promise<{ mediaId: number; series: Series | null } | null> => {
        try {
          const of = (await ask(`/movie/${d.externalId}?language=en-US`, token)).belongs_to_collection as { id: number } | null;
          if (!of) return { mediaId: d.mediaId, series: null };
          if (!collections.has(of.id)) collections.set(of.id, ask(`/collection/${of.id}?language=en-US`, token));
          return { mediaId: d.mediaId, series: movieSeries(d.externalId, await collections.get(of.id)!) };
        } catch {
          return null;
        }
      };
      const found = [];
      for (let i = 0; i < due.length; i += 10) found.push(...(await Promise.all(due.slice(i, i + 10).map(lookUp))));
      await saveSeries(admin, found.filter(f => f !== null));
      return new Response(JSON.stringify({ checked: due.length }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      });
    }

    // One film, everything about it. Only ever asked for the title being added, so
    // the per-result detail fetch never runs across a whole page of search results.
    // A word instead of a number ("popular") is another page of TMDB, not a film.
    if (Number.isInteger(Number(id)) && Number(id) > 0) {
      const m = await film(Number(id), token);
      const result = hit(m, await genres(token));
      // searches leave adult films out, so a made-up request can't add one either
      const mediaId = save && !m.adult ? await saveHit(adminClient(), 'movie', result) : null;
      return new Response(JSON.stringify(save ? { mediaId } : { result }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      });
    }

    if (!query || typeof query !== 'string' || !query.trim()) {
      return new Response(JSON.stringify({ results: [] }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      });
    }

    const take = deep ? 40 : 20;
    const genreOf = await genres(token);
    const q = `/search/movie?query=${encodeURIComponent(query.trim().slice(0, 100))}&include_adult=false&language=en-US`;
    // one page is 20; "Search deeper" wants more than that, so it asks for a second. Only the
    // second may fail quietly: without the first, "nothing found" would be a lie
    const pages = await Promise.all(
      [ask(`${q}&page=1`, token), ...(deep ? [ask(`${q}&page=2`, token).catch(() => ({ results: [] }))] : [])]
    );

    const results = pages
      .flatMap(p => (p.results ?? []) as Movie[])
      // a film with no poster is nearly always a duplicate or a stub record
      .filter(m => m.poster_path)
      .slice(0, take)
      .map(m => hit(m, genreOf));

    return new Response(JSON.stringify({ results }), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return refusal(err, CORS);
  }
});
