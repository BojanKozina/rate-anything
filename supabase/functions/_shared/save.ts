import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.121.0';
import { SOURCE, catalogItem } from './catalog.ts';
import type { Hit, MediaType, SeriesRow } from './catalog.ts';
import type { Series } from './series.ts';

/** The server's own database access. Everything it saves was fetched here from the source,
 *  never taken from the caller: that is what keeps the shared catalogue honest. */
export const adminClient = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

/** Saves a title in one step and returns its id. `mediaId` fills that row instead of finding one by id. */
export async function saveHit(
  admin: ReturnType<typeof adminClient>,
  type: MediaType,
  hit: Hit,
  opts: { mediaId?: number; strip?: SeriesRow[] } = {}
): Promise<number> {
  const { data, error } = await admin.rpc('save_catalog_item', {
    p_item: catalogItem(type, hit, opts.strip),
    p_media_id: opts.mediaId ?? null
  });
  if (error) {
    console.error('save_catalog_item', error);
    throw new Error('Could not save that title');
  }
  return Number(data);
}

/** Of these titles, the ones whose series was never looked up, or not for a month: a series gains
 *  parts. Anyone signed in can ask, so what was just answered is never asked again. */
export async function seriesDue(admin: ReturnType<typeof adminClient>, type: 'game' | 'movie', ids: unknown) {
  const wanted = (Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 50);
  if (!wanted.length) return [];
  const { data, error } = await admin
    .from('media')
    .select('id, external_id')
    .in('id', wanted)
    .eq('external_source', SOURCE[type])
    .or(`series_checked_at.is.null,series_checked_at.lt.${new Date(Date.now() - 30 * 86_400_000).toISOString()}`);
  if (error) throw new Error('Could not read those titles');
  return (data ?? []).map(r => ({ mediaId: Number(r.id), externalId: Number(r.external_id) }));
}

/** Saves what was found, "no series" included, so it isn't asked for again. */
export async function saveSeries(admin: ReturnType<typeof adminClient>, found: { mediaId: number; series: Series | null }[]) {
  if (!found.length) return;
  const { error } = await admin.rpc('save_series', {
    p_items: found.map(({ mediaId, series }) => ({
      media_id: mediaId,
      series_id: series?.id ?? null,
      name: series?.name ?? null,
      position: series?.position ?? null,
      parts: (series?.parts ?? []).map(p => ({
        external_id: p.externalId, title: p.title, cover: p.cover, position: p.position, release_date: p.releaseDate
      }))
    }))
  });
  if (error) {
    console.error('save_series', error);
    throw new Error('Could not save those series');
  }
}
