// IGDB rejects browser requests (no CORS) and needs a client secret, so the
// search has to happen server-side. Deploy with:
//   supabase secrets set IGDB_CLIENT_ID=... IGDB_CLIENT_SECRET=...
//   supabase functions deploy igdb-search
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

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
  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${id}&client_secret=${secret}&grant_type=client_credentials`,
    { method: 'POST' }
  );
  if (!res.ok) throw new Error(`Twitch auth failed: ${res.status}`);
  const body = await res.json();
  token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return token.value;
}

serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const clientId = Deno.env.get('IGDB_CLIENT_ID');
    const clientSecret = Deno.env.get('IGDB_CLIENT_SECRET');
    if (!clientId || !clientSecret) throw new Error('IGDB_CLIENT_ID / IGDB_CLIENT_SECRET not set');

    const { query, deep } = await req.json();
    // "Search deeper" asks for a second helping: twice the kept results, and a wider
    // fetch so there are still that many left after the filters below.
    const take = deep ? 40 : 20;
    const fetchLimit = deep ? 120 : 50;
    if (!query || typeof query !== 'string' || query.trim().length < 2) {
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
      involved_companies?: { company?: { name: string }; developer?: boolean; publisher?: boolean }[];
      total_rating?: number;
      total_rating_count?: number;
      hypes?: number;
    };

    const safe = query.replace(/"/g, '\\"');
    const FIELDS = `fields name, summary, first_release_date, total_rating, total_rating_count, hypes,
                           cover.image_id, videos.video_id, videos.name,
                           artworks.image_id, artworks.width, artworks.height,
                           screenshots.image_id, screenshots.width, screenshots.height,
                           genres.name, themes.name,
                           involved_companies.company.name, involved_companies.developer,
                           involved_companies.publisher;`;
    // game_type, NOT the retired `category` field — filtering on category matches zero
    // rows. Kept: 0 main, 2 expansion, 4 standalone expansion, 8 remake, 9 remaster,
    // 10 expanded. Dropped: DLC, bundles, packs, ports, seasons, mods; version_parent
    // drops edition reissues; theme 42 is Erotic; the last clause demands one sign of a
    // real release, which removes zero-signal shovelware and fan demakes.
    const WHERE = `game_type = (0,2,4,8,9,10) & version_parent = null & themes != (42)
                   & (total_rating_count > 0 | hypes > 0 | age_ratings != null)`;

    const ask = async (body: string): Promise<Game[]> => {
      const res = await fetch('https://api.igdb.com/v4/games', {
        method: 'POST',
        headers: { 'Client-ID': clientId, Authorization: `Bearer ${await appToken(clientId, clientSecret)}` },
        body
      });
      if (!res.ok) throw new Error(`IGDB ${res.status}: ${await res.text()}`);
      return await res.json();
    };

    // `search` is a word index: it knows abbreviations and alternative names ("gta",
    // "botw", "half life") but returns nothing for a mid-word prefix like "disho".
    // Substring matching is the exact opposite, so it is the fallback, not the default.
    let raw = await ask(`search "${safe}"; ${FIELDS} where ${WHERE}; limit ${fetchLimit};`);
    if (!raw.length) {
      raw = await ask(
        `${FIELDS} where name ~ *"${safe}"* & ${WHERE}; sort total_rating_count desc; limit ${fetchLimit};`
      );
    }


    // /covers holds every cover a game has — alternative (9), historical (10) and
    // square (11) editions, not just the default. One batched call covers the whole
    // page of results; `games` cannot expand a plural `covers` field.
    const ranked = raw
      .filter(g => (g.total_rating_count ?? 0) > 0 || (g.hypes ?? 0) > 0 || !NSFW_TITLE.test(g.name))
      .sort(
        (a, b) =>
          (b.total_rating_count ?? 0) - (a.total_rating_count ?? 0) ||
          (b.hypes ?? 0) - (a.hypes ?? 0)
      )
      .slice(0, take);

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

    // IGDB sorts by search relevance, which buries the canonical entry under
    // shovelware with similar names. Fetch wide, rank by how many people actually
    // rated it (hypes breaks ties for unreleased games), then keep the top `take`.
    const results = ranked.map(g => {
        const date = g.first_release_date ? new Date(g.first_release_date * 1000) : null;
        const covers =
          coversByGame.get(g.id) ?? (g.cover ? [IMG('cover_big_2x', g.cover.image_id)] : []);
        const companies = g.involved_companies ?? [];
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
          genres: (g.genres ?? []).map(x => x.name),
          themes: (g.themes ?? []).map(x => x.name),
          developers: companies.filter(c => c.developer && c.company).map(c => c.company!.name),
          publishers: companies.filter(c => c.publisher && c.company).map(c => c.company!.name)
        };
      });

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
