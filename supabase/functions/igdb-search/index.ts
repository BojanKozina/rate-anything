// IGDB rejects browser requests (no CORS) and needs a client secret, so the
// search has to happen server-side. Deploy with:
//   supabase secrets set IGDB_CLIENT_ID=... IGDB_CLIENT_SECRET=...
//   supabase functions deploy igdb-search
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

const COVER = 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/{id}.webp';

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

    const { query } = await req.json();
    if (!query || typeof query !== 'string' || query.trim().length < 2) {
      return new Response(JSON.stringify({ results: [] }), {
        headers: { ...CORS, 'Content-Type': 'application/json' }
      });
    }

    const igdb = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: { 'Client-ID': clientId, Authorization: `Bearer ${await appToken(clientId, clientSecret)}` },
      // escape quotes so a title with a " cannot break out of the search literal.
      // game_type, NOT the retired `category` field — filtering on category matches zero
      // rows. Kept: 0 main, 2 expansion, 4 standalone expansion, 8 remake, 9 remaster,
      // 10 expanded — anything someone would rate on its own (Blood and Wine, Opposing
      // Force, Death of the Outsider). Dropped: DLC, bundles, packs, ports, seasons,
      // mods; version_parent = null drops "Ellie / Definitive / GOTY Edition" reissues.
      body: `search "${query.replace(/"/g, '\\"')}";
             fields name, summary, first_release_date, cover.image_id;
             where game_type = (0,2,4,8,9,10) & version_parent = null;
             limit 15;`
    });
    if (!igdb.ok) throw new Error(`IGDB ${igdb.status}: ${await igdb.text()}`);

    type Game = {
      id: number;
      name: string;
      summary?: string;
      first_release_date?: number;
      cover?: { image_id: string };
    };

    const results = ((await igdb.json()) as Game[]).map(g => {
      const date = g.first_release_date ? new Date(g.first_release_date * 1000) : null;
      return {
        externalId: String(g.id),
        title: g.name,
        summary: g.summary ?? null,
        releaseDate: date ? date.toISOString().slice(0, 10) : null,
        year: date ? String(date.getUTCFullYear()) : null,
        cover: g.cover ? COVER.replace('{id}', g.cover.image_id) : null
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
