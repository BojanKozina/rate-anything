// IGDB rejects browser requests (no CORS) and needs a client secret, so the
// search has to happen server-side. Deploy with:
//   supabase secrets set IGDB_CLIENT_ID=... IGDB_CLIENT_SECRET=...
//   supabase functions deploy igdb-search
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { scoreMediaML } from '../_shared/ml.ts';
import { adminClient, saveHit, saveSeries, seriesDue } from '../_shared/save.ts';
import { gameSeries } from '../_shared/series.ts';
import type { SeriesGame } from '../_shared/series.ts';

// Stays a wildcard on purpose. The callers are a Vite dev server and a desktop
// webview serving itself from its own scheme, and CORS only ever restrains browser
// pages — anyone willing to use curl sends no Origin at all. The budget below is
// what actually stops this function's IGDB quota being spent by someone else.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

/** Per-caller budget. IGDB allows four requests a second in total and one search here
 *  costs up to three, so one user cannot be allowed to spend the whole allowance.
 *  Per-isolate, which is the right scope: the limit is about one client hammering it,
 *  and Supabase keeps a hot isolate per region. */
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

// Both endpoints carry logo plates, key-art posters and ultrawide banners. Measured
// across IGDB's 30 most-rated games, real captures land between 4:3 (older titles)
// and 16:9; everything outside that was marketing art — 0.75 posters, 1.0 logo
// squares, 2.0-4.1 banners. Stopping at 1.25 keeps Portal and BioShock's 4:3 shots.
const inGame = (x: { width?: number; height?: number }) =>
  !!x.width && !!x.height && x.width >= 640 && x.width / x.height >= 1.25 && x.width / x.height <= 1.9;

const IMG = (size: string, id: string) => `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.webp`;

// Second line of defence behind the theme filter: only ever applied to entries with
// no ratings and no hypes, so a real game called e.g. "Strip Poker" that people have
// actually rated still comes through.
const NSFW_TITLE = /\b(?:hentai|porn|porno|xxx|nsfw|erotic|erotica|sex|sexes|sexual|sex-slave|s\.e\.x|waifu|futanari|ecchi|uncensored|strip|nude|nudity|naked|boobs|tits|milf|bdsm|fetish|succubus|harem|brothel|stripper|orgasm|kink|lewds?|adult[- ]only|18\+)\b/i;

let token: { value: string; expires: number } | null = null;

async function appToken(id: string, secret: string) {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  // Body, not query string. Twitch accepts either, but URLs are the part of a request
  // that gets written to logs — by proxies, by platforms, by error trackers — and this
  // one carries the client secret.
  const res = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      grant_type: 'client_credentials'
    })
  });
  if (!res.ok) throw new Error(`Twitch auth failed: ${res.status}`);
  const body = await res.json();
  token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return token.value;
}

serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  // the key every copy of the app carries opens the gate too, but it is nobody
  const sub = caller(req);
  if (sub === 'anon') {
    return new Response(JSON.stringify({ error: 'Sign in required' }), { status: 401, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
  if (overBudget(sub)) {
    return new Response(JSON.stringify({ error: 'Too many searches just now. Try again in a minute.' }), {
      status: 429,
      headers: { ...CORS, 'Content-Type': 'application/json' }
    });
  }

  try {
    const clientId = Deno.env.get('IGDB_CLIENT_ID');
    const clientSecret = Deno.env.get('IGDB_CLIENT_SECRET');
    if (!clientId || !clientSecret) throw new Error('IGDB_CLIENT_ID / IGDB_CLIENT_SECRET not set');

    const { query, deep, id, save, series } = await req.json();
    const singleId = Number(id);
    const hasSingleId = Number.isInteger(singleId) && singleId > 0;
    // "Search deeper" asks for a second helping: twice the kept results, and a wider
    // fetch so there are still that many left after the filters below.
    const take = hasSingleId ? 1 : deep ? 40 : 20;
    const fetchLimit = deep ? 120 : 50;
    if (!series && !hasSingleId && (!query || typeof query !== 'string' || query.trim().length < 2)) {
      return new Response(JSON.stringify({ results: [] }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      });
    }

    type Shot = { image_id: string; width?: number; height?: number };
    type Game = {
      id: number;
      name: string;
      summary?: string;
      first_release_date?: number;
      cover?: { image_id: string };
      artworks?: Shot[];
      screenshots?: Shot[];
      videos?: { video_id: string; name?: string }[];
      genres?: { name: string }[];
      themes?: { name: string }[];
      keywords?: { name: string }[];
      game_modes?: { name: string }[];
      player_perspectives?: { name: string }[];
      involved_companies?: { company?: { name: string }; developer?: boolean; publisher?: boolean }[];
      total_rating?: number;
      total_rating_count?: number;
      hypes?: number;
    };

    // Backslash first: escaping only the quote let a query ending in one escape the
    // closing quote instead, which IGDB rejects as a malformed query.
    const safe = typeof query === 'string' ? query.replaceAll('\\', '\\\\').replaceAll('"', '\\"') : '';
    const FIELDS = `fields name, summary, first_release_date, total_rating, total_rating_count, hypes,
                           cover.image_id, videos.video_id, videos.name,
                           artworks.image_id, artworks.width, artworks.height,
                           screenshots.image_id, screenshots.width, screenshots.height,
                           genres.name, themes.name, keywords.name,
                           game_modes.name, player_perspectives.name,
                           involved_companies.company.name, involved_companies.developer,
                           involved_companies.publisher;`;
    // game_type, NOT the retired `category` field — filtering on category matches zero
    // rows. Kept: 0 main, 2 expansion, 4 standalone expansion, 8 remake, 9 remaster,
    // 10 expanded. Dropped: DLC, bundles, packs, ports, seasons, mods; version_parent
    // drops edition reissues; theme 42 is Erotic; the last clause demands one sign of a
    // real release, which removes zero-signal shovelware and fan demakes.
    const WHERE = `game_type = (0,2,4,8,9,10) & version_parent = null & themes != (42)
                   & (total_rating_count > 0 | hypes > 0 | age_ratings != null)`;

    const ask = async <T = Game>(body: string): Promise<T[]> => {
      const res = await fetch('https://api.igdb.com/v4/games', {
        method: 'POST',
        headers: { 'Client-ID': clientId, Authorization: `Bearer ${await appToken(clientId, clientSecret)}` },
        body
      });
      if (!res.ok) {
        // log the body, tell the caller only the status: it can name our key
        console.error(`IGDB ${res.status}: ${await res.text()}`);
        throw new Error(`IGDB ${res.status}`);
      }
      return await res.json();
    };

    // Which series these saved games belong to, looked up together and stored.
    if (series) {
      const admin = adminClient();
      const due = await seriesDue(admin, 'game', series);
      if (due.length) {
        const own = await ask<{ id: number; collections?: { id: number; name: string }[] }>(
          `fields collections.name; where id = (${due.map(d => d.externalId).join(',')}); limit 50;`
        );
        const ids = [...new Set(own.flatMap(g => (g.collections ?? []).map(c => c.id)))];
        const games: SeriesGame[] = [];
        // 500 is IGDB's page; a few big brands at once can need more than one
        for (let page = 0; ids.length && page < 6; page++) {
          const got = await ask<SeriesGame>(
            `fields name, game_type, parent_game, first_release_date, total_rating_count, hypes, cover.image_id, collections;
             where collections = (${ids.join(',')}) & version_parent = null & game_type = (0,4,8,9,10) & themes != (42);
             sort id asc; limit 500; offset ${page * 500};`
          );
          games.push(...got);
          if (got.length < 500) break;
        }
        const of = new Map(own.map(g => [g.id, g.collections ?? []]));
        await saveSeries(admin, due.map(d => ({ mediaId: d.mediaId, series: gameSeries(d.externalId, of.get(d.externalId) ?? [], games) })));
      }
      return new Response(JSON.stringify({ checked: due.length }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      });
    }

    let raw: Game[];
    if (hasSingleId) {
      raw = await ask(`${FIELDS} where id = ${singleId}; limit 1;`);
    } else {
      // `search` is a word index: it knows abbreviations and alternative names ("gta",
      // "botw", "half life") but returns nothing for a mid-word prefix like "disho".
      // Substring matching is the exact opposite, so it is the fallback, not the default.
      raw = await ask(`search "${safe}"; ${FIELDS} where ${WHERE}; limit ${fetchLimit};`);
      if (!raw.length) {
        raw = await ask(
          `${FIELDS} where name ~ *"${safe}"* & ${WHERE}; sort total_rating_count desc; limit ${fetchLimit};`
        );
      }
    }
    // IGDB sorts by search relevance, which buries the canonical entry under
    // shovelware with similar names. Rank by how many people actually rated it
    // (hypes breaks ties for unreleased games), then keep the top `take`.
    const ranked = raw
      .filter(g => (g.total_rating_count ?? 0) > 0 || (g.hypes ?? 0) > 0 || !NSFW_TITLE.test(g.name))
      .sort(
        (a, b) =>
          (b.total_rating_count ?? 0) - (a.total_rating_count ?? 0) ||
          (b.hypes ?? 0) - (a.hypes ?? 0)
      )
      .slice(0, take);

    // /covers holds every cover a game has (alternative, historical, square editions);
    // `games` cannot expand a plural `covers` field, so it is one batched call.
    const coversByGame = new Map<number, string[]>();
    if (ranked.length) {
      const res = await fetch('https://api.igdb.com/v4/covers', {
        method: 'POST',
        headers: { 'Client-ID': clientId, Authorization: `Bearer ${await appToken(clientId, clientSecret)}` },
        body: `fields game, image_id, image_type; where game = (${ranked.map(g => g.id).join(',')}); limit ${take * 8};`
      });
      if (res.ok) {
        for (const c of (await res.json()) as { game: number; image_id: string; image_type?: number }[]) {
          const list = coversByGame.get(c.game) ?? [];
          // the game's own cover leads; the rest follow in image_type order
          const primary = ranked.find(g => g.id === c.game)?.cover?.image_id === c.image_id;
          list[primary ? 'unshift' : 'push'](IMG('cover_big_2x', c.image_id));
          coversByGame.set(c.game, list);
        }
      }
    }

    const results = ranked.map(g => {
        const date = g.first_release_date ? new Date(g.first_release_date * 1000) : null;
        const covers =
          coversByGame.get(g.id) ?? (g.cover ? [IMG('cover_big_2x', g.cover.image_id)] : []);
        const companies = g.involved_companies ?? [];
        const genres = (g.genres ?? []).map(x => x.name);
        const rawThemes = (g.themes ?? []).map(x => x.name);
        const keywords = (g.keywords ?? []).map(x => x.name);
        const gameModes = (g.game_modes ?? []).map(x => x.name);
        const perspectives = (g.player_perspectives ?? []).map(x => x.name);
        const ml = scoreMediaML({
          title: g.name,
          summary: g.summary ?? null,
          genres,
          gameModes,
          perspectives,
          rawThemes,
          keywords
        });
        return {
          externalId: String(g.id),
          title: g.name,
          summary: g.summary ?? null,
          releaseDate: date ? date.toISOString().slice(0, 10) : null,
          year: date ? String(date.getUTCFullYear()) : null,
          rating: g.total_rating ?? null,
          ratingCount: g.total_rating_count ?? null,
          cover: covers[0] ?? null,
          covers,
          screenshots: [
            ...(g.screenshots ?? []).filter(inGame).map(sh => IMG('screenshot_big', sh.image_id)),
            ...(g.artworks ?? []).filter(inGame).map(a => IMG('1080p', a.image_id))
          ].slice(0, 7),
          videos: (g.videos ?? []).map(v => ({
            url: `https://www.youtube.com/watch?v=${v.video_id}`,
            name: v.name ?? null
          })),
          genres,
          themes: ml.themes,
          themeScores: ml.themeScores,
          svd: ml.svd,
          semanticHint: ml.semanticHint,
          keywords: keywords.slice(0, 24),
          developers: [...new Set(companies.filter(c => c.developer && c.company).map(c => c.company!.name))].slice(0, 3),
          publishers: [...new Set(companies.filter(c => c.publisher && c.company).map(c => c.company!.name))].slice(0, 2)
        };
      });

    if (hasSingleId) {
      // searches leave Erotic games out, so a made-up request can't add one either
      const ok = save && results[0] && !(ranked[0].themes ?? []).some(t => t.name === 'Erotic');
      const mediaId = ok ? await saveHit(adminClient(), 'game', results[0]) : null;
      return new Response(JSON.stringify(save ? { mediaId } : { result: results[0] ?? null }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify({ results }), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err instanceof Error ? err.message : err) }), {
      status: 500,
      headers: { ...CORS, 'Content-Type': 'application/json' }
    });
  }
});
