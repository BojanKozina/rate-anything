// Quota-safe Discover catalog helper:
//   1. `hydrate`: lazily fills missing TMDB poster & summary for starter movies on demand
//      (stored permanently in Postgres so each movie costs at most 1 TMDB call ever).
//   2. `refill`: pulls up to 12 fresh items from IGDB / TMDB / Hardcover for a sparse
//      canonical theme at most once every 24h globally per (source, theme).
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { buildSemanticPrompt, canonicalThemeOf, embedText, explainMediaText, hasEmbedSignal, scoreMediaML, tagsOf } from '../_shared/ml.ts';
import { adminClient } from '../_shared/save.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

const TMDB_IMG = (path: string) => `https://image.tmdb.org/t/p/w780${path}`;
const IGDB_IMG = (id: string) => `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${id}.webp`;
const COOLDOWN_MS = 24 * 60 * 60 * 1000;

const RATE_WINDOW = 60_000;
const RATE_MAX = 15;
const seen = new Map<string, number[]>();

function overBudget(key: string) {
  const now = Date.now();
  const hits = (seen.get(key) ?? []).filter(t => now - t < RATE_WINDOW);
  hits.push(now);
  seen.set(key, hits);
  if (seen.size > 500) for (const [k, v] of seen) if (!v.some(t => now - t < RATE_WINDOW)) seen.delete(k);
  return hits.length > RATE_MAX;
}

function caller(req: Request) {
  const jwt = req.headers.get('authorization')?.replace(/^Bearer /i, '');
  const sub = jwt?.split('.')[1];
  if (sub) {
    try {
      return String(JSON.parse(atob(sub.replace(/-/g, '+').replace(/_/g, '/'))).sub ?? 'anon');
    } catch {
      // fall through
    }
  }
  return 'anon';
}

let igdbTok: { value: string; expires: number } | null = null;
async function getIgdbToken(id: string, secret: string) {
  if (igdbTok && igdbTok.expires > Date.now() + 60_000) return igdbTok.value;
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' })
  });
  if (!res.ok) throw new Error(`Twitch auth ${res.status}`);
  const b = await res.json();
  igdbTok = { value: b.access_token, expires: Date.now() + b.expires_in * 1000 };
  return igdbTok.value;
}

let tmdbGenreNames: Map<number, string> | null = null;
async function getTmdbGenres(token: string) {
  if (tmdbGenreNames) return tmdbGenreNames;
  const res = await fetch('https://api.themoviedb.org/3/genre/movie/list?language=en-US', {
    headers: { Authorization: `Bearer ${token}`, accept: 'application/json' }
  });
  if (!res.ok) return new Map<number, string>();
  const b = await res.json();
  tmdbGenreNames = new Map((b.genres ?? []).map((g: { id: number; name: string }) => [g.id, g.name]));
  return tmdbGenreNames;
}

type AdminClient = ReturnType<typeof adminClient>;

async function persistCatalogItem(
  admin: AdminClient,
  item: {
    mediaType: 'game' | 'movie' | 'book';
    name: string;
    summary: string | null;
    releaseDate: string | null;
    externalSource: string;
    externalId: string;
    externalRating: number | null;
    ratingCount: number | null;
    cover: string | null;
    genres: string[];
    rawThemes?: string[];
    keywords?: string[];
  },
  // bulk seeding skips the 384D vector: 20 per call exhausts the worker (546), and
  // ml/weekly.cmd computes missing vectors locally anyway
  embed = true
): Promise<boolean> {
  const ml = scoreMediaML({
    title: item.name,
    summary: item.summary,
    genres: item.genres,
    rawThemes: item.rawThemes,
    keywords: item.keywords
  });

  // A title we already have keeps everything it has: it may be an imported one, whose
  // summary and ranking score are better than what a list request returns.
  const { data: row, error } = await admin
    .from('media')
    .upsert(
      {
        media_type: item.mediaType,
        name: item.name,
        summary: item.summary,
        release_date: item.releaseDate,
        external_source: item.externalSource,
        external_id: item.externalId,
        external_rating: item.externalRating,
        // what the details page shows; external_rating is the ranking's own column
        source_rating: item.externalRating,
        source_rating_count: item.ratingCount
      },
      { onConflict: 'external_source,external_id', ignoreDuplicates: true }
    )
    .select('id')
    .maybeSingle();
  if (error || !row) return false;

  if (item.cover) {
    await admin
      .from('media_assets')
      .upsert(
        [{ media_id: row.id, asset_type: 'cover', path: item.cover, position: 0 }],
        { onConflict: 'media_id,asset_type,path', ignoreDuplicates: true }
      );
  }
  const canEmbed = hasEmbedSignal({
    genres: item.genres,
    themes: ml.promptThemes,
    semanticHint: ml.semanticHint,
    summary: item.summary
  });
  const embedding = embed && canEmbed
    ? await embedText(
        buildSemanticPrompt({
          mediaType: item.mediaType,
          title: item.name,
          genres: item.genres,
          themes: ml.promptThemes,
          semanticHint: ml.semanticHint,
          summary: item.summary
        })
      )
    : null;
  await admin.rpc('save_media_ml', {
    p_media_id: row.id,
    p_themes: ml.themeScores,
    p_svd: ml.svd,
    p_embedding: embedding,
    p_semantic_hint: ml.semanticHint
  });
  return true;
}

/** Drops the titles we already have, so a refill spends its twelve on new ones. */
async function newOnes<T extends { id: number }>(admin: AdminClient, source: string, rows: T[]): Promise<T[]> {
  const { data } = await admin
    .from('media')
    .select('external_id')
    .eq('external_source', source)
    .in('external_id', rows.map(r => String(r.id)));
  const have = new Set((data ?? []).map(r => r.external_id));
  return rows.filter(r => !have.has(String(r.id)));
}

serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

  const sub = caller(req);
  if (sub === 'anon') return json({ error: 'Sign in required' }, 401);

  try {
    const admin = adminClient();

    const body = await req.json();
    // the two bulk dev actions pace themselves; the budget is for app traffic
    if (body.action !== 'backfill_embeddings' && body.action !== 'seed_movies' && body.action !== 'seed_books' && overBudget(sub)) {
      return json({ error: 'Too many requests just now.' }, 429);
    }

    if (body.action === 'hydrate') {
      const ids = Array.isArray(body.mediaIds)
        ? [...new Set(body.mediaIds.map(Number).filter(Number.isInteger))].slice(0, 12)
        : [];
      if (!ids.length) return json({ hydrated: {} });

      const tmdbToken = Deno.env.get('TMDB_API_READ_ACCESS_TOKEN');
      const hcToken = Deno.env.get('HARDCOVER_TOKEN');

      const [{ data: rows }, { data: assets }] = await Promise.all([
        admin.from('media').select('id, external_source, external_id, summary, svd, name, media_type, release_date').in('id', ids),
        admin.from('media_assets').select('media_id, path').eq('asset_type', 'cover').in('media_id', ids)
      ]);
      const hasGoodCover = new Set(
        (assets ?? [])
          .filter(
            a =>
              typeof a.path === 'string' &&
              !/nophoto/i.test(a.path) &&
              !/gr-assets\.com\/books\/\d+[ms]\//i.test(a.path)
          )
          .map(a => Number(a.media_id))
      );
      const hydrated: Record<number, { cover: string | null; summary: string | null }> = {};

      for (const r of rows ?? []) {
        if (r.external_source === 'tmdb' && tmdbToken) {
          if (hasGoodCover.has(Number(r.id)) && r.summary) continue;

          const res = await fetch(
            `https://api.themoviedb.org/3/movie/${encodeURIComponent(String(r.external_id))}?language=en-US&append_to_response=keywords`,
            { headers: { Authorization: `Bearer ${tmdbToken}`, accept: 'application/json' } }
          );
          if (!res.ok) continue;
          const m = await res.json();
          const cover = m.poster_path ? TMDB_IMG(m.poster_path) : null;
          const summary = typeof m.overview === 'string' && m.overview.trim() ? m.overview.trim() : null;

          if (summary && !r.summary) {
            await admin.from('media').update({ summary }).eq('id', r.id);
          }
          if (cover && !hasGoodCover.has(Number(r.id))) {
            await admin
              .from('media_assets')
              .upsert(
                [{ media_id: r.id, asset_type: 'cover', path: cover, position: 0 }],
                { onConflict: 'media_id,asset_type,path', ignoreDuplicates: true }
              );
          }
          const movieGenres = (m.genres ?? []).map((g: { name: string }) => g.name);
          const ml = scoreMediaML({
            title: r.name,
            summary,
            genres: movieGenres,
            keywords: (m.keywords?.keywords ?? []).map((k: { name: string }) => k.name)
          });
          const canEmbed = hasEmbedSignal({
            genres: movieGenres,
            themes: ml.promptThemes,
            semanticHint: ml.semanticHint,
            summary
          });
          const embedding = canEmbed
            ? await embedText(
                buildSemanticPrompt({
                  mediaType: 'movie',
                  title: r.name,
                  genres: movieGenres,
                  themes: ml.promptThemes,
                  semanticHint: ml.semanticHint,
                  summary
                })
              )
            : null;
          await admin.rpc('save_media_ml', {
            p_media_id: r.id,
            p_themes: ml.themeScores,
            p_svd: !r.svd ? ml.svd : null,
            p_embedding: embedding,
            p_semantic_hint: ml.semanticHint
          });
          hydrated[Number(r.id)] = { cover, summary };
        } else if (r.external_source === 'bookgenome' && hcToken && (!hasGoodCover.has(Number(r.id)) || !r.summary)) {
          // Clean any old Goodreads 'nophoto' grey placeholder and fetch crisp cover + summary from Hardcover
          const cleanTitle = String(r.name ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim();
          if (!cleanTitle) continue;
          const gql = async (query: string, variables: Record<string, unknown>) => {
            const res = await fetch('https://api.hardcover.app/v1/graphql', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${hcToken.replace(/^Bearer /i, '')}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({ query, variables })
            });
            return res.ok ? (await res.json()).data : null;
          };
          const found = await gql(
            'query S($q: String!) { search(query: $q, query_type: "Book", per_page: 5) { ids } }',
            { q: cleanTitle }
          );
          const bookIds = (found?.search?.ids ?? []).filter((n: unknown) => Number.isInteger(n)).slice(0, 5);
          if (!bookIds.length) continue;
          const got = await gql(
            'query B($ids: [Int!]!) { books(where: {id: {_in: $ids}}) { id title release_year description image { url } } }',
            { ids: bookIds }
          );
          // Same rule as the details page: exact title, not newer than our row (its year is
          // often a reprint), and exactly one such book. A search by title alone handed
          // The Martian the cover of The Martian Chronicles.
          const norm = (t: unknown) => String(t ?? '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const ourYear = r.release_date ? Number(String(r.release_date).slice(0, 4)) : null;
          const matched = ((got?.books ?? []) as {
            title?: string | null;
            release_year?: number | null;
            description?: string | null;
            image?: { url?: string | null } | null;
          }[]).filter(b => norm(b.title) === norm(cleanTitle) && !(ourYear && b.release_year && b.release_year > ourYear + 2));
          const books = matched.length === 1 ? matched : [];
          const cover = books
            .map(b => b.image?.url)
            .find((u: unknown): u is string => typeof u === 'string' && u.length > 0 && !/nophoto/i.test(u)) ?? null;
          const summary = books
            .map(b => (typeof b.description === 'string' ? b.description.trim() : ''))
            .find(Boolean) ?? null;
          if (!cover && !summary) continue;

          if (summary && !r.summary) {
            await admin.from('media').update({ summary }).eq('id', r.id);
          }
          if (cover && !hasGoodCover.has(Number(r.id))) {
            await admin
              .from('media_assets')
              .delete()
              .eq('media_id', r.id)
              .or('path.ilike.%nophoto%,path.ilike.%gr-assets.com%');
            await admin
              .from('media_assets')
              .upsert(
                [{ media_id: r.id, asset_type: 'cover', path: cover, position: 0 }],
                { onConflict: 'media_id,asset_type,path', ignoreDuplicates: true }
              );
          }
          hydrated[Number(r.id)] = { cover, summary: summary ?? r.summary ?? null };
        }
      }

      return json({ hydrated });
    }

    // Only app versions up to 0.3.0 call this; delete it once the minimum version is above that.
    // Their tag lists are ignored: any signed-in user could have made them up.
    if (body.action === 'score_and_save_ml') {
      const mediaId = Number(body.mediaId);
      if (!Number.isInteger(mediaId) || mediaId <= 0) return json({ error: 'Invalid mediaId' }, 400);
      const { data: row } = await admin
        .from('media')
        .select('id, media_type, name, summary, svd, embedding, media_categories(categories(name))')
        .eq('id', mediaId)
        .maybeSingle();
      if (!row) return json({ error: 'Title not found' }, 404);
      // Never overwrite catalog ML data another write already settled.
      if (row.svd && row.embedding) return json({ ok: true, skipped: true });

      const genres = ((row as { media_categories?: { categories?: { name?: string } | null }[] }).media_categories ?? [])
        .map(c => c.categories?.name)
        .filter((n): n is string => !!n);
      const ml = scoreMediaML({
        title: row.name,
        summary: row.summary,
        genres
      });
      const embedding =
        !row.embedding &&
        hasEmbedSignal({ genres, themes: ml.promptThemes, semanticHint: ml.semanticHint, summary: row.summary })
          ? await embedText(
              buildSemanticPrompt({
                mediaType: row.media_type,
                title: row.name,
                genres,
                themes: ml.promptThemes,
                semanticHint: ml.semanticHint,
                summary: row.summary
              })
            )
          : null;
      const { error: saveErr } = await admin.rpc('save_media_ml', {
        p_media_id: row.id,
        p_themes: row.svd ? {} : ml.themeScores,
        p_svd: !row.svd ? ml.svd : null,
        p_embedding: !row.embedding ? embedding : null,
        p_semantic_hint: ml.semanticHint
      });
      if (saveErr) throw saveErr;
      return json({ ok: true });
    }

    // Dev-only catalog growth: one page (20) of TMDB's most-voted films from a year on,
    // driven page by page by ml/seed_recent.py. The imported movie set ends around 2017.
    if (body.action === 'seed_movies') {
      const { data: dev } = await admin.from('devs').select('user_id').eq('user_id', sub).maybeSingle();
      if (!dev) return json({ error: 'Dev only' }, 403);
      const tmdbToken = Deno.env.get('TMDB_API_READ_ACCESS_TOKEN');
      if (!tmdbToken) return json({ error: 'TMDB_API_READ_ACCESS_TOKEN not set' }, 500);
      const page = Math.min(500, Math.max(1, Number(body.page) || 1));
      const from = /^\d{4}$/.test(String(body.yearFrom)) ? String(body.yearFrom) : '2018';
      const tmdb = async (path: string) => {
        const res = await fetch(`https://api.themoviedb.org/3${path}`, {
          headers: { Authorization: `Bearer ${tmdbToken}`, accept: 'application/json' }
        });
        return res.ok ? await res.json() : null;
      };
      const list = await tmdb(
        `/discover/movie?sort_by=vote_count.desc&primary_release_date.gte=${from}-01-01&include_adult=false&language=en-US&page=${page}`
      );
      const results = ((list?.results ?? []) as { id: number; poster_path?: string | null }[]).filter(m => m.poster_path);
      // titles already in the catalog keep their richer imported data: never re-saved
      const { data: have } = await admin
        .from('media')
        .select('external_id')
        .eq('external_source', 'tmdb')
        .in('external_id', results.map(m => String(m.id)));
      const known = new Set((have ?? []).map(r => r.external_id));
      let added = 0;
      for (const r of results) {
        if (known.has(String(r.id))) continue;
        const m = await tmdb(`/movie/${r.id}?language=en-US&append_to_response=keywords`);
        if (!m?.overview) continue;
        await persistCatalogItem(admin, {
          mediaType: 'movie',
          name: m.title ?? 'Untitled',
          summary: m.overview,
          releaseDate: m.release_date || null,
          externalSource: 'tmdb',
          externalId: String(m.id),
          externalRating: m.vote_average ? Math.round(m.vote_average * 10) : null,
          ratingCount: m.vote_count ?? null,
          cover: TMDB_IMG(m.poster_path),
          genres: (m.genres ?? []).map((g: { name: string }) => g.name),
          keywords: (m.keywords?.keywords ?? []).map((k: { name: string }) => k.name)
        }, false);
        added++;
      }
      return json({ added, skipped: results.length - added, totalPages: list?.total_pages ?? 0 });
    }

    // Same as seed_movies for books: Hardcover's most-read books from a year on, 20 a page.
    // Their tags are broad, so ml/weekly.cmd gives them proper themes afterwards.
    if (body.action === 'seed_books') {
      const { data: dev } = await admin.from('devs').select('user_id').eq('user_id', sub).maybeSingle();
      if (!dev) return json({ error: 'Dev only' }, 403);
      const hcToken = Deno.env.get('HARDCOVER_TOKEN');
      if (!hcToken) return json({ error: 'HARDCOVER_TOKEN not set' }, 500);
      const page = Math.min(500, Math.max(1, Number(body.page) || 1));
      const from = Math.max(1800, Math.min(2100, Number(body.yearFrom) || 2018));
      const res = await fetch('https://api.hardcover.app/v1/graphql', {
        method: 'POST',
        headers: { Authorization: `Bearer ${hcToken.replace(/^Bearer /i, '')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: `query P($from: Int!, $offset: Int!) {
            books(where: {release_year: {_gte: $from}}, order_by: {users_count: desc}, limit: 20, offset: $offset) {
              id title description release_date rating ratings_count cached_tags image { url }
            }
          }`,
          variables: { from, offset: (page - 1) * 20 }
        })
      });
      if (!res.ok) return json({ error: `Hardcover ${res.status}` }, 502);
      const body2 = await res.json();
      if (body2.errors) return json({ error: JSON.stringify(body2.errors).slice(0, 300) }, 502);
      const books = (body2.data?.books ?? []) as {
        id: number; title?: string; description?: string | null; release_date?: string | null;
        rating?: number | null; ratings_count?: number | null; cached_tags?: Record<string, unknown> | null; image?: { url?: string | null } | null;
      }[];
      const { data: have } = await admin
        .from('media')
        .select('external_id')
        .eq('external_source', 'hardcover')
        .in('external_id', books.map(b => String(b.id)));
      const known = new Set((have ?? []).map(r => r.external_id));
      const tags = (b: (typeof books)[number], key: string) => {
        const v = b.cached_tags?.[key];
        return Array.isArray(v)
          ? v.map(t => (typeof t === 'string' ? t : (t as { tag?: string })?.tag)).filter((t): t is string => !!t)
          : [];
      };
      let added = 0;
      for (const b of books) {
        if (known.has(String(b.id)) || !b.image?.url || !b.description) continue;
        await persistCatalogItem(admin, {
          mediaType: 'book',
          name: b.title ?? 'Untitled',
          summary: b.description,
          releaseDate: b.release_date || null,
          externalSource: 'hardcover',
          externalId: String(b.id),
          externalRating: b.rating ? Math.round(Number(b.rating) * 20) : null,
          ratingCount: b.ratings_count ?? null,
          cover: b.image.url,
          genres: tags(b, 'Genre'),
          keywords: [...tags(b, 'Mood'), ...tags(b, 'Tag')].slice(0, 24)
        }, false);
        added++;
      }
      // Hardcover gives no page count: a short page is the last one
      return json({ added, skipped: books.length - added, totalPages: books.length < 20 ? page : page + 1 });
    }

    if (body.action === 'refill') {
      const kind = body.kind as 'game' | 'movie' | 'book';
      const rawTheme = typeof body.theme === 'string' ? body.theme.trim() : '';
      if (!['game', 'movie', 'book'].includes(kind) || !rawTheme) {
        return json({ pulled: 0, cached: false });
      }
      // Only canonical themes may create discover_cache rows or spend external quota.
      const theme = canonicalThemeOf(rawTheme);
      if (!theme) return json({ error: 'Invalid canonical theme', pulled: 0, cached: false }, 400);

      const { data: cacheRow } = await admin
        .from('discover_cache')
        .select('last_pulled_at')
        .eq('source', kind)
        .eq('theme_name', theme)
        .maybeSingle();

      if (cacheRow?.last_pulled_at && Date.now() - Date.parse(cacheRow.last_pulled_at) < COOLDOWN_MS) {
        return json({ pulled: 0, cached: true });
      }

      await admin
        .from('discover_cache')
        .upsert(
          { source: kind, theme_name: theme, last_pulled_at: new Date().toISOString(), pulled_count: 0 },
          { onConflict: 'source,theme_name' }
        );

      // The source's own tags for this theme ("vampires", "gritty"), not the theme's name: searching
      // titles for "Dark" only finds things called Dark.
      const tags = tagsOf(theme).slice(0, 8);
      let pulled = 0;

      try {
        if (kind === 'game') {
          const cid = Deno.env.get('IGDB_CLIENT_ID');
          const csec = Deno.env.get('IGDB_CLIENT_SECRET');
          if (!cid || !csec) throw new Error('IGDB credentials missing');
          const quoted = tags.map(t => t.replaceAll('\\', '\\\\').replaceAll('"', '\\"'));
          const match = quoted.flatMap(t => [`themes.name ~ "${t}"`, `genres.name ~ "${t}"`, `keywords.name ~ "${t}"`]).join(' | ');
          const res = await fetch('https://api.igdb.com/v4/games', {
            method: 'POST',
            headers: { 'Client-ID': cid, Authorization: `Bearer ${await getIgdbToken(cid, csec)}` },
            body: `fields name, summary, first_release_date, total_rating, total_rating_count, cover.image_id, genres.name, themes.name, keywords.name; where (${match}) & game_type = (0,2,4,8,9,10) & version_parent = null & themes != (42) & total_rating_count >= 25; sort total_rating_count desc; limit 200;`
          });
          if (!res.ok) throw new Error(`IGDB ${res.status}`);
          type Named = { name: string }[];
          const found = (await res.json()) as {
            id: number; name: string; summary?: string; first_release_date?: number; total_rating?: number; total_rating_count?: number;
            cover?: { image_id: string }; genres?: Named; themes?: Named; keywords?: Named;
          }[];
          for (const g of (await newOnes(admin, 'igdb', found.filter(x => x.cover?.image_id && x.summary))).slice(0, 12)) {
            const saved = await persistCatalogItem(admin, {
              mediaType: 'game',
              name: g.name,
              summary: g.summary!,
              releaseDate: g.first_release_date ? new Date(g.first_release_date * 1000).toISOString().slice(0, 10) : null,
              externalSource: 'igdb',
              externalId: String(g.id),
              externalRating: g.total_rating ? Number(g.total_rating) : null,
              ratingCount: g.total_rating_count ?? null,
              cover: IGDB_IMG(g.cover!.image_id),
              genres: (g.genres ?? []).map(x => x.name),
              rawThemes: (g.themes ?? []).map(x => x.name),
              keywords: (g.keywords ?? []).map(x => x.name)
            });
            if (saved) pulled++;
          }
        } else if (kind === 'movie') {
          const tmdbToken = Deno.env.get('TMDB_API_READ_ACCESS_TOKEN');
          if (!tmdbToken) throw new Error('TMDB token missing');
          const tmdb = async (path: string) => {
            const res = await fetch(`https://api.themoviedb.org/3${path}`, {
              headers: { Authorization: `Bearer ${tmdbToken}`, accept: 'application/json' }
            });
            if (!res.ok) throw new Error(`TMDB ${res.status}`);
            return await res.json();
          };
          const genreNames = await getTmdbGenres(tmdbToken);
          const genreId = [...genreNames].find(([, name]) => tags.includes(name.toLowerCase()))?.[0];
          const keywordIds = genreId
            ? []
            : (await Promise.all(tags.slice(0, 4).map(t => tmdb(`/search/keyword?query=${encodeURIComponent(t)}&page=1`))))
                .flatMap((r, i) => ((r.results ?? []) as { id: number; name: string }[]).filter(k => k.name.toLowerCase() === tags[i]))
                .map(k => k.id);
          if (genreId || keywordIds.length) {
            const by = genreId ? `with_genres=${genreId}` : `with_keywords=${keywordIds.join('%7C')}`;
            type Movie = {
              id: number; title?: string; overview?: string; poster_path?: string | null; release_date?: string;
              vote_average?: number; vote_count?: number; genre_ids?: number[];
            };
            const pages = await Promise.all(
              [1, 2, 3, 4, 5].map(page =>
                tmdb(`/discover/movie?${by}&sort_by=vote_count.desc&vote_count.gte=80&include_adult=false&language=en-US&page=${page}`)
              )
            );
            const found = pages.flatMap(p => (p.results ?? []) as Movie[]).filter(m => m.poster_path && m.overview);
            for (const m of (await newOnes(admin, 'tmdb', found)).slice(0, 12)) {
              const saved = await persistCatalogItem(admin, {
                mediaType: 'movie',
                name: m.title ?? 'Untitled',
                summary: m.overview!,
                releaseDate: m.release_date || null,
                externalSource: 'tmdb',
                externalId: String(m.id),
                externalRating: m.vote_average ? Math.round(m.vote_average * 10) : null,
                ratingCount: m.vote_count ?? null,
                cover: TMDB_IMG(m.poster_path!),
                genres: (m.genre_ids ?? []).map(id => genreNames.get(id)).filter((n): n is string => !!n)
              });
              if (saved) pulled++;
            }
          }
        } else {
          const hcToken = Deno.env.get('HARDCOVER_TOKEN');
          if (!hcToken) throw new Error('Hardcover token missing');
          const gql = async (query: string, variables: Record<string, unknown>) => {
            const r = await fetch('https://api.hardcover.app/v1/graphql', {
              method: 'POST',
              headers: { Authorization: `Bearer ${hcToken.replace(/^Bearer /i, '')}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ query, variables })
            });
            const b = r.ok ? await r.json() : null;
            if (!b || b.errors) throw new Error(`Hardcover ${r.status}`);
            return b.data;
          };
          const found = await gql('query S($q: String!) { search(query: $q, query_type: "Book", per_page: 40) { ids } }', { q: tags[0] ?? theme });
          const ids = (found?.search?.ids ?? []).filter((n: unknown) => Number.isInteger(n)) as number[];
          const got = ids.length
            ? await gql(
                'query B($ids: [Int!]!) { books(where: {id: {_in: $ids}}) { id title description release_date rating ratings_count cached_tags image { url } } }',
                { ids }
              )
            : null;
          const books = (got?.books ?? []) as {
            id: number; title?: string; description?: string | null; release_date?: string | null; rating?: number | null;
            ratings_count?: number | null; cached_tags?: Record<string, unknown> | null; image?: { url?: string | null } | null;
          }[];
          for (const b of await newOnes(admin, 'hardcover', books.filter(x => x.image?.url && x.description))) {
            if (pulled >= 12) break;
            const named = (key: string) => {
              const v = b.cached_tags?.[key];
              return Array.isArray(v)
                ? v.map(t => (typeof t === 'string' ? t : (t as { tag?: string })?.tag)).filter((t): t is string => !!t)
                : [];
            };
            const genres = named('Genre');
            const keywords = [...named('Mood'), ...named('Tag')].slice(0, 24);
            // Hardcover can only search by words, so check the book's own tags say it fits
            if (![...genres, ...keywords].some(t => tags.includes(t.toLowerCase()))) continue;
            const saved = await persistCatalogItem(admin, {
              mediaType: 'book',
              name: b.title ?? 'Untitled',
              summary: b.description!,
              releaseDate: b.release_date || null,
              externalSource: 'hardcover',
              externalId: String(b.id),
              externalRating: b.rating ? Math.round(Number(b.rating) * 20) : null,
              ratingCount: b.ratings_count ?? null,
              cover: b.image!.url!,
              genres,
              keywords
            });
            if (saved) pulled++;
          }
        }
      } catch (e) {
        // the source failed, not the theme: don't make people wait a day for the next try
        await admin.from('discover_cache').delete().eq('source', kind).eq('theme_name', theme);
        throw e;
      }

      await admin
        .from('discover_cache')
        .update({ pulled_count: pulled })
        .eq('source', kind)
        .eq('theme_name', theme);

      return json({ pulled, cached: false });
    }

    if (body.action === 'inspect') {
      const mediaId = Number(body.mediaId);
      if (!Number.isInteger(mediaId)) return json({ error: 'Invalid mediaId' }, 400);
      const { data: row, error } = await admin
        .from('media')
        .select('id, name, media_type, summary, external_source, media_categories(categories(name))')
        .eq('id', mediaId)
        .single();
      if (error || !row) return json({ error: 'Title not found' }, 404);

      const genres = ((row as { media_categories?: { categories?: { name?: string } | null }[] }).media_categories ?? [])
        .map(c => c.categories?.name)
        .filter((n): n is string => !!n);
      const ridge = explainMediaText({
        title: row.name,
        summary: row.summary,
        genres
      });
      return json({ mediaId: row.id, name: row.name, summary: row.summary, genres, ridge });
    }

    if (body.action === 'embed_one') {
      const mediaId = Number(body.mediaId);
      if (!Number.isInteger(mediaId)) return json({ ok: false }, 400);
      const { data: row } = await admin
        .from('media')
        .select('id, media_type, name, summary, semantic_hint, feel_line, embedding, media_categories(categories(name)), media_themes(accuracy, themes(name))')
        .eq('id', mediaId)
        .maybeSingle();
      if (!row || row.embedding) return json({ ok: true, skipped: true });

      const genres = ((row as { media_categories?: { categories?: { name?: string } | null }[] }).media_categories ?? [])
        .map(c => c.categories?.name)
        .filter((n): n is string => !!n);
      const themes = ((row as { media_themes?: { accuracy: number; themes?: { name?: string } | null }[] }).media_themes ?? [])
        .filter(t => Number(t.accuracy ?? 0) >= 0.50)
        .sort((a, b) => Number(b.accuracy ?? 0) - Number(a.accuracy ?? 0))
        .map(t => t.themes?.name)
        .filter((n): n is string => !!n);
      const feelLine = (row as { feel_line?: string | null }).feel_line;
      if (!hasEmbedSignal({ feelLine, genres, themes, semanticHint: row.semantic_hint, summary: row.summary })) {
        return json({ ok: true, skipped: true, reason: 'sparse' });
      }
      const vec = await embedText(
        buildSemanticPrompt({
          mediaType: row.media_type,
          title: row.name,
          feelLine,
          genres,
          themes,
          semanticHint: row.semantic_hint,
          summary: row.summary
        })
      );
      if (vec) {
        await admin.rpc('save_media_ml', { p_media_id: row.id, p_themes: {}, p_embedding: vec });
      }
      return json({ ok: !!vec });
    }

    if (body.action === 'backfill_embeddings') {
      const { data: isDev } = await admin.from('devs').select('user_id').eq('user_id', sub).maybeSingle();
      if (!isDev) return json({ error: 'Forbidden' }, 403);

      const batchLimit = Math.min(8, Math.max(1, Number(body.limit) || 6));
      const { data: rows, error: rowsErr } = await admin
        .from('media')
        .select('id, media_type, name, summary, semantic_hint, feel_line, media_categories(categories(name)), media_themes(accuracy, themes(name))')
        .is('embedding', null)
        .or('external_rating_count.is.null,external_rating_count.gte.120')
        .order('id', { ascending: true })
        .limit(batchLimit);
      if (rowsErr) throw rowsErr;

      let processed = 0;
      const list = rows ?? [];
      // Run sequentially so gte-small ONNX memory & Edge 2s CPU budget stay well within limits.
      for (const row of list) {
        const genres = ((row as { media_categories?: { categories?: { name?: string } | null }[] }).media_categories ?? [])
          .map(c => c.categories?.name)
          .filter((n): n is string => !!n);
        const themes = ((row as { media_themes?: { accuracy: number; themes?: { name?: string } | null }[] }).media_themes ?? [])
          .filter(t => Number(t.accuracy ?? 0) >= 0.50)
          .sort((a, b) => Number(b.accuracy ?? 0) - Number(a.accuracy ?? 0))
          .map(t => t.themes?.name)
          .filter((n): n is string => !!n);
        const vec = await embedText(
          buildSemanticPrompt({
            mediaType: row.media_type,
            title: row.name,
            feelLine: (row as { feel_line?: string | null }).feel_line,
            genres,
            themes,
            semanticHint: row.semantic_hint,
            summary: row.summary
          })
        );
        if (vec) {
          await admin.rpc('save_media_ml', { p_media_id: row.id, p_themes: {}, p_embedding: vec });
          processed++;
        }
      }

      return json({ processed, more: list.length === batchLimit });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (err) {
    return json({ error: String(err instanceof Error ? err.message : err) }, 500);
  }
});
