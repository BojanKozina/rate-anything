// Hardcover's key acts as the account that made it, so this never runs in the browser.
// Deploy with:
//   supabase secrets set HARDCOVER_TOKEN=...
//   supabase functions deploy hardcover-search
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { scoreMediaML } from '../_shared/ml.ts';
import { cleanTitle, needsStrip, pickBook, primaryBooks } from '../_shared/catalog.ts';
import type { SeriesRow } from '../_shared/catalog.ts';
import { Busy, ask as upstream, refusal } from '../_shared/upstream.ts';
import { adminClient, saveHit } from '../_shared/save.ts';

// Same wildcard and the same reasoning as the other two: CORS only restrains browser
// pages, and the budget below is what actually protects the key.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Expose-Headers': 'Retry-After'
};

/** Hardcover allows 60 requests a minute for the whole key, and one search here spends
 *  two of them, so this is 20 rather than the 30 its siblings use: one person typing
 *  fast must not leave the key empty for everyone else.
 *
 *  shortcut: counted per isolate, so the real ceiling is 20 x however many Supabase
 *  happens to be running — under enough concurrency the key can still be emptied.
 *  Upgrade to a shared counter (a Postgres table keyed on caller + minute) if 429s
 *  from Hardcover itself start showing up in the logs. */
const RATE_WINDOW = 60_000;
const RATE_MAX = 20;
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

type Img = { url?: string | null } | null;
type Book = {
  id: number;
  title?: string | null;
  description?: string | null;
  release_date?: string | null;
  release_year?: number | null;
  rating?: number | null;
  ratings_count?: number | null;
  cached_tags?: unknown;
  image?: Img;
  contributions?: { contribution?: string | null; author?: { name?: string | null } | null }[];
  default_physical_edition?: { publisher?: { name?: string | null } | null } | null;
  editions?: { image?: Img }[];
  featured_book_series?: {
    position?: number | null;
    series?: {
      id?: number | null;
      name?: string | null;
      books_count?: number | null;
      primary_books_count?: number | null;
    } | null;
  } | null;
};

/**
 * Hardcover's search returns a raw Typesense blob whose shape is its own business, but
 * the same reply also carries `ids` in the typed schema. Taking the ids and reading the
 * books properly costs one extra request and means the search list and the details page
 * are built from exactly the same fields — a book arrives complete, the way an IGDB game
 * does, so nothing here needs a second "fetch the details" round like TMDB.
 *
 * Every path below is three levels deep at most, which is Hardcover's documented limit.
 */
const BOOKS = `query Books($ids: [Int!]!) {
  books(where: {id: {_in: $ids}}) {
    id title description release_date release_year rating ratings_count cached_tags
    image { url }
    contributions(limit: 10) { contribution author { name } }
    default_physical_edition { publisher { name } }
    editions(
      where: {
        image_id: {_is_null: false},
        _or: [{language: {code2: {_eq: "en"}}}, {language_id: {_is_null: true}}]
      },
      order_by: {users_count: desc_nulls_last},
      limit: 8
    ) { image { url } }
    featured_book_series { position series { id name books_count primary_books_count } }
  }
}`;

const SEARCH = `query Search($q: String!, $per: Int!) {
  search(query: $q, query_type: "Book", per_page: $per) { ids }
}`;

/**
 * Every book in one series, in reading order, for the strip on the details page.
 * Rooted at book_series rather than series because series → book_series → book →
 * image is four levels and Hardcover allows three; from here it is exactly three.
 *
 * `compilation` drops the omnibuses — "Red Rising Trilogy" is not book four. What it
 * cannot drop is translations: Hardcover gives each one its own book record, so a
 * series of eight comes back as thirty-seven rows with seven different #1s. Picking
 * one per position is `primaryBooks`' job; `users_count` is fetched for it to choose by.
 */
const SERIES = `query SeriesBooks($id: Int!) {
  book_series(where: {series_id: {_eq: $id}, compilation: {_eq: false}}, order_by: {position: asc}, limit: 100) {
    position
    book { id title users_count image { url } }
  }
}`;

async function ask(token: string, query: string, variables: Record<string, unknown>) {
  const res = await upstream('https://api.hardcover.app/v1/graphql', {
    method: 'POST',
    // The key is stored bare; sources disagree on whether Hardcover's own copy carries
    // the prefix, so strip any it already has rather than send "Bearer Bearer ...".
    headers: {
      Authorization: `Bearer ${token.replace(/^Bearer /i, '')}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) {
    // The status, and nothing else. The catch at the bottom returns err.message to the
    // caller, and Hardcover's own error bodies talk about the key and the account
    // behind it — which is ours, not the user's. Same shape as igdb-search.
    console.error(`Hardcover ${res.status}: ${await res.text()}`);
    throw new Error(`Hardcover ${res.status}`);
  }
  const body = await res.json();
  // GraphQL answers 200 with an errors array, so a bad query looks like success above
  // — and this is the branch an expired or revoked key actually comes back on. Same
  // rule as the status check above: log the detail, tell the caller nothing. Hardcover
  // writes these messages about the key and the account behind it, which are ours.
  if (body.errors?.length) {
    console.error(`Hardcover query: ${JSON.stringify(body.errors)}`);
    throw new Error('Hardcover query failed');
  }
  return body.data;
}

/** Genres live in `cached_tags`, a denormalised blob rather than a typed relation —
 *  reading the real tags would need a fourth level. It groups tags by category, and
 *  only "Genre" belongs on the details page: the rest are moods and content warnings. */
function genres(cached: unknown): string[] {
  if (!cached || typeof cached !== 'object') return [];
  const group = (cached as Record<string, unknown>).Genre;
  if (!Array.isArray(group)) return [];
  return group
    .map(t => (typeof t === 'string' ? t : (t as { tag?: string })?.tag))
    .filter((t): t is string => !!t)
    .slice(0, 6);
}

/** Moods and general reader tags in `cached_tags` feed our canonical theme ML scorer
 *  without cluttering the details page genre badges. */
function bookTags(cached: unknown): string[] {
  if (!cached || typeof cached !== 'object') return [];
  const out: string[] = [];
  for (const [groupName, list] of Object.entries(cached as Record<string, unknown>)) {
    if (groupName === 'Genre' || /content.?warning/i.test(groupName) || !Array.isArray(list)) continue;
    for (const entry of list) {
      const tag = typeof entry === 'string' ? entry : (entry as { tag?: string })?.tag;
      if (tag) out.push(tag);
    }
  }
  return out.slice(0, 16);
}

/** The shape the frontend's SearchHit expects. Books have no trailers and no stills,
 *  so those stay empty rather than being faked from cover art. */
function hit(b: Book) {
  const cover = b.image?.url ?? null;
  const date = b.release_date || null;
  // alternate editions are where the other cover art lives, and a book has far more
  // of it than a film has posters
  const covers = [...new Set([cover, ...(b.editions ?? []).map(e => e.image?.url)].filter(Boolean))] as string[];
  const g = genres(b.cached_tags);
  const keywords = bookTags(b.cached_tags);
  const title = b.title ?? 'Untitled';
  const ml = scoreMediaML({
    title,
    summary: b.description || null,
    genres: g,
    keywords
  });

  return {
    externalId: String(b.id),
    title,
    summary: b.description || null,
    releaseDate: date,
    year: date ? date.slice(0, 4) : b.release_year ? String(b.release_year) : null,
    // Hardcover rates out of 5; the catalog column and every rating badge assume
    // IGDB's 0-100, so convert here rather than teach the UI a third scale.
    rating: b.rating ? Math.round(Number(b.rating) * 20) : null,
    ratingCount: b.ratings_count ?? null,
    cover,
    covers: covers.slice(0, 10),
    screenshots: [],
    videos: [],
    genres: g,
    themes: ml.themes,
    themeScores: ml.themeScores,
    svd: ml.svd,
    semanticHint: ml.semanticHint,
    // moods and reader tags, so the server-side rescore on save sees them too
    keywords,
    // `developers` is whoever made it and `publishers` whoever put it out; for a book
    // that is the author and the publishing house. api.ts names the credit rows per
    // media type. A contribution with a role is a translator, illustrator or narrator,
    // and listing those as the author is how a book ends up credited to its cover artist.
    developers: (b.contributions ?? [])
      .filter(c => !c.contribution || /^author$/i.test(c.contribution))
      .map(c => c.author?.name)
      .filter((n): n is string => !!n)
      .slice(0, 4),
    publishers: [b.default_physical_edition?.publisher?.name].filter((n): n is string => !!n),
    // books have no cast; leaving this undefined keeps api.ts from writing credit rows
    cast: undefined as undefined,
    // A book can sit in several series, so only the one Hardcover features is stored:
    // "#3 in" means nothing without saying which. primary_books_count counts the real
    // entries, where books_count also counts novellas and omnibus editions.
    seriesId: b.featured_book_series?.series?.id ?? null,
    seriesName: b.featured_book_series?.series?.name ?? null,
    seriesPosition: b.featured_book_series?.position ?? null,
    seriesCount:
      b.featured_book_series?.series?.primary_books_count ??
      b.featured_book_series?.series?.books_count ??
      null
  };
}

async function booksById(token: string, ids: number[]) {
  const got = await ask(token, BOOKS, { ids });
  return ((got?.books ?? []) as Book[]).map(hit);
}

/** Search results in the order Hardcover ranked them; `where _in` answers in any order. */
async function searchBooks(token: string, q: string, per: number) {
  const found = await ask(token, SEARCH, { q, per });
  const ids = (found?.search?.ids ?? []).filter((n: unknown) => Number.isInteger(n)) as number[];
  if (!ids.length) return [];
  const byId = new Map((await booksById(token, ids)).map(b => [b.externalId, b]));
  return ids.flatMap(id => byId.get(String(id)) ?? []);
}

async function seriesRows(token: string, id: number): Promise<SeriesRow[]> {
  const got = await ask(token, SERIES, { id });
  return ((got?.book_series ?? []) as {
    position?: number | null;
    book?: { id?: number | null; title?: string | null; users_count?: number | null; image?: Img } | null;
  }[])
    .filter(r => r.book?.id)
    .map(r => ({
      externalId: String(r.book!.id),
      title: r.book!.title ?? 'Untitled',
      cover: r.book!.image?.url ?? null,
      position: r.position ?? null,
      users: r.book!.users_count ?? 0
    }));
}

/** Saves one book with its series strip, into `mediaId` when given (an imported row being
 *  filled in). The strip is asked for once per series and stored, never on a page view. */
async function saveBook(admin: ReturnType<typeof adminClient>, token: string, book: ReturnType<typeof hit>, mediaId?: number) {
  let strip: SeriesRow[] = [];
  if (book.seriesId) {
    const { count } = await admin
      .from('series_books')
      .select('series_id', { count: 'exact', head: true })
      .eq('series_id', book.seriesId);
    if (needsStrip(count ?? 0, book.seriesCount)) {
      // no strip beats no book
      strip = primaryBooks(await seriesRows(token, book.seriesId).catch(() => []));
    }
  }
  return await saveHit(admin, 'book', book, { mediaId, strip });
}

serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

  // the key every copy of the app carries opens the gate too, but it is nobody
  const sub = caller(req);
  if (sub === 'anon') return json({ error: 'Sign in required' }, 401);
  if (overBudget(sub)) {
    return refusal(new Busy(60), CORS);
  }

  try {
    const token = Deno.env.get('HARDCOVER_TOKEN');
    if (!token) throw new Error('HARDCOVER_TOKEN not set');

    const { query, deep, seriesId, ids: wanted, id, fill, save } = await req.json();

    // Add one book to the catalogue.
    if (save && Number.isInteger(Number(id)) && Number(id) > 0) {
      const [book] = await booksById(token, [Number(id)]);
      if (!book) return json({ mediaId: null });
      return json({ mediaId: await saveBook(adminClient(), token, book), seriesId: book.seriesId });
    }

    // Fill in an imported book, which has no Hardcover id: find it by title and author.
    if (save && Number.isInteger(Number(fill)) && Number(fill) > 0) {
      const admin = adminClient();
      const { data: row, error } = await admin
        .from('media')
        .select('id, name, release_date, media_credits(role, people(name))')
        .eq('id', Number(fill))
        .eq('external_source', 'bookgenome')
        .maybeSingle();
      if (error) throw new Error('Could not read that book');
      if (!row) return json({ mediaId: null });
      const credits = (row.media_credits ?? []) as unknown as { role: string; people: { name: string } | null }[];
      const book = pickBook(
        {
          name: row.name,
          year: row.release_date ? Number(String(row.release_date).slice(0, 4)) : null,
          authors: credits.filter(c => c.role === 'author').flatMap(c => c.people?.name ?? [])
        },
        await searchBooks(token, cleanTitle(row.name), 20)
      );
      return json({ mediaId: book ? await saveBook(admin, token, book, row.id) : null });
    }

    // Give the other books of a stored series their own catalogue rows, so each opens at once.
    // Only the ones still missing, so a run that died halfway is finished by the next one.
    if (save && Number.isInteger(Number(seriesId)) && Number(seriesId) > 0) {
      const admin = adminClient();
      const { data: strip } = await admin.from('series_books').select('external_id').eq('series_id', Number(seriesId));
      const all = (strip ?? []).map(r => String(r.external_id));
      const { data: had } = await admin.from('media').select('external_id').eq('external_source', 'hardcover').in('external_id', all);
      const have = new Set((had ?? []).map(r => r.external_id));
      const missing = all.filter(x => !have.has(x)).map(Number).filter(Number.isInteger).slice(0, 50);
      if (!missing.length) return json({ saved: 0 });
      const books = await booksById(token, missing);
      for (const b of books) await saveHit(admin, 'book', b);
      return json({ saved: books.length });
    }

    // Named books, everything about them. One request covers a whole series, because
    // the books query takes the ids as a list — which is why cataloguing the other
    // seven Dungeon Crawler Carls costs the same as cataloguing one.
    if (Array.isArray(wanted) && wanted.length) {
      return json({ results: await booksById(token, wanted.map(Number).filter(Number.isInteger).slice(0, 50)) });
    }

    // One series, every book in it. Asked for once when the first book of a series is
    // catalogued, never on a page view — the answer is stored and shared from there.
    if (seriesId) {
      // NaN serialises to null, which $id: Int! rejects, which would come back to the
      // caller as a 500 carrying the raw GraphQL message. Nothing to say: no series.
      const series = Number(seriesId);
      if (!Number.isInteger(series)) return json({ series: [] });
      return json({ series: await seriesRows(token, series) });
    }

    if (!query || typeof query !== 'string' || !query.trim()) return json({ results: [] });

    // a book with no cover is nearly always a stub record, same as a film with no poster
    const results = (await searchBooks(token, query.trim().slice(0, 100), deep ? 40 : 20)).filter(b => b.cover);
    return json({ results });
  } catch (err) {
    return refusal(err, CORS);
  }
});
