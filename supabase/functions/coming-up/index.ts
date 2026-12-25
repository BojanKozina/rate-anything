// Fills the coming_up table: well-known games, movies and books that aren't out yet. The app
// calls it when the list is older than a day; claim_coming_up() lets only the first caller of
// the day through, so a crowd costs the sources the same as one person. Deploy with:
//   supabase functions deploy coming-up
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { adminClient } from '../_shared/save.ts';
import { upcomingBooks, upcomingGames, upcomingMovies } from '../_shared/upcoming.ts';
import type { Upcoming } from '../_shared/upcoming.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

/** Signed in, not just carrying the key every copy of the app has. verify_jwt already checked the token. */
function signedIn(req: Request) {
  try {
    const part = req.headers.get('authorization')!.split('.')[1];
    return !!JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).sub;
  } catch {
    return false;
  }
}

const key = (name: string) => {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`${name} not set`);
  return v;
};
async function read(what: string, url: string, init: RequestInit) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${what} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.json();
}
const DAY_MS = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const LISTS: Record<'game' | 'movie' | 'book', (now: number) => Promise<Upcoming[]>> = {
  async game(now) {
    const id = key('IGDB_CLIENT_ID');
    const { access_token } = await read('Twitch', 'https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: id, client_secret: key('IGDB_CLIENT_SECRET'), grant_type: 'client_credentials' })
    });
    // the same kinds of game the search finds: no DLC, bundles or editions, and theme 42 is Erotic
    const games = await read('IGDB', 'https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: { 'Client-ID': id, Authorization: `Bearer ${access_token}` },
      body: `fields name, first_release_date, cover.image_id, release_dates.date, release_dates.human;
             where first_release_date > ${Math.floor(now / 1000)} & hypes > 4 & cover != null
               & game_type = (0,2,4,8,9,10) & version_parent = null & themes != (42);
             sort hypes desc; limit 100;`
    });
    return upcomingGames(games, dayOf(now));
  },
  async movie(now) {
    const pages = await Promise.all([1, 2, 3, 4].map(page => read('TMDB',
      `https://api.themoviedb.org/3/discover/movie?sort_by=popularity.desc&include_adult=false&include_video=false&language=en-US` +
      `&primary_release_date.gte=${dayOf(now + DAY_MS)}&primary_release_date.lte=${dayOf(now + 730 * DAY_MS)}&page=${page}`,
      { headers: { Authorization: `Bearer ${key('TMDB_API_READ_ACCESS_TOKEN')}`, accept: 'application/json' } }
    )));
    // the primary date is the one it was found by; release_date can be a later one in another country
    return upcomingMovies(pages.flatMap(p => p.results ?? []).filter(m => m.poster_path), dayOf(now));
  },
  async book(now) {
    const body = await read('Hardcover', 'https://api.hardcover.app/v1/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key('HARDCOVER_TOKEN').replace(/^Bearer /i, '')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `query Upcoming($from: date!, $to: date!) {
          books(where: {release_date: {_gt: $from, _lte: $to}, image_id: {_is_null: false}}, order_by: {users_count: desc_nulls_last}, limit: 100) {
            id title release_date image { url }
          }
        }`,
        variables: { from: dayOf(now), to: dayOf(now + 730 * DAY_MS) }
      })
    });
    if (body.errors?.length) throw new Error(`Hardcover query: ${JSON.stringify(body.errors).slice(0, 300)}`);
    return upcomingBooks(body.data?.books ?? [], dayOf(now));
  }
};

serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (!signedIn(req)) return json({ error: 'Sign in required' }, 401);

  const admin = adminClient();
  const { data: due, error } = await admin.rpc('claim_coming_up');
  if (error) {
    console.error('claim_coming_up', error);
    return json({ error: 'Could not read the list' }, 500);
  }
  const saved = await Promise.all(((due ?? []) as (keyof typeof LISTS)[]).map(async type => {
    // one source being down leaves the other two alone
    const items = await LISTS[type](Date.now()).catch(e => { console.error(type, e); return null; });
    const { error } = await admin.rpc('save_coming_up', { p_type: type, p_items: items });
    if (error) console.error('save_coming_up', type, error);
    return !!items?.length && !error;
  }));
  return json({ updated: saved.filter(Boolean).length });
});
