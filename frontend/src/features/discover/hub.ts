import type { MediaType } from '@/features/library/labels';
import { supabase } from '@/lib/supabaseClient';
import { aroundCache as pools } from './api';
import type { ConstellationPick, DiscoverFilter } from './api';

/** Discover's map from one title: that title in the middle, its nine closest round it. */
export type HubSeed = { id: number; title: string; type: MediaType; cover: string | null; rating: number };

/** Stands for the next part of a series, which may not have a page of its own yet. */
export const NEXT_ID = -1;

export const RING = 9;
const TYPES: MediaType[] = ['game', 'movie', 'book'];
/** Enough of each type to fill a one-type ring and still replace a few "Not interested". */
const POOL = 16;

/** The titles closest to this one, best first, on the same match scale as everything else. */
export async function fetchAround(seed: HubSeed, owner: string): Promise<ConstellationPick[]> {
  const key = `${owner}:${seed.id}`;
  const held = pools.get(key);
  if (held) return held;
  type Row = { media_id: number; title: string; kind: MediaType; cover: string | null; match: number; reason: string };
  const asked = await Promise.all(
    TYPES.map(async media => await supabase.rpc('recommendations_for', { seed_id: seed.id, media, want: POOL }))
  );
  // two types are still a map; none is an error
  const failed = asked.filter(a => a.error);
  if (failed.length === TYPES.length) throw failed[0].error;
  const rows = asked.flatMap(a => (a.data ?? []) as Row[]);
  const { data, error } = await supabase
    .from('media')
    .select('id,release_date,media_themes(accuracy,themes(name))')
    .in('id', [seed.id, ...rows.map(r => r.media_id)]);
  if (error) throw error;
  type Extra = { id: number; release_date: string | null; media_themes: { accuracy: number; themes: { name: string } | null }[] };
  const extra = new Map((data as unknown as Extra[]).map(m => [m.id, m]));
  const themes = (id: number) =>
    Object.fromEntries((extra.get(id)?.media_themes ?? []).flatMap(t => (t.themes ? [[t.themes.name, Number(t.accuracy)]] : [])));
  const own = themes(seed.id);
  const pool = rows
    .map((r): ConstellationPick => {
      const theirs = themes(r.media_id);
      return {
        seedId: seed.id, seedTitle: seed.title, seedType: seed.type, seedCover: seed.cover, seedRating: seed.rating,
        pickId: r.media_id, pickTitle: r.title, pickType: r.kind, pickCover: r.cover,
        pickYear: extra.get(r.media_id)?.release_date?.slice(0, 4) ?? '', pickRating: null, match: r.match,
        reason: `Both have ${r.reason.toLowerCase()}.`,
        sharedThemes: Object.keys(own).filter(t => own[t] >= 0.25 && theirs[t] >= 0.25).sort((a, b) => own[b] * theirs[b] - own[a] * theirs[a]),
        themeScore: 0, tasteScore: 0, svdScore: 0, neuralScore: 0, seedThemes: own, pickThemes: theirs
      };
    })
    .sort((a, b) => b.match - a.match);
  if (!failed.length) pools.set(key, pool);
  return pool;
}

/** Which of them go in the ring. All: the ones it already had on the big map, two of each type,
 *  then the closest left. One type: the closest of that type. Best first either way. */
export function ring(pool: ConstellationPick[], filter: DiscoverFilter, keep: number[]): ConstellationPick[] {
  if (filter !== 'all') return pool.filter(p => p.pickType === filter).slice(0, RING);
  const first = [
    ...pool.filter(p => keep.includes(p.pickId)),
    ...TYPES.flatMap(t => pool.filter(p => p.pickType === t).slice(0, 2)),
    ...pool
  ];
  const chosen = new Set(first.map(p => p.pickId));
  const ids = [...chosen].slice(0, RING);
  return pool.filter(p => ids.includes(p.pickId));
}

/** "Not interested" in the ring: the next closest takes its place and nobody else moves. */
export function replaceInRing(list: ConstellationPick[], pool: ConstellationPick[], filter: DiscoverFilter, goneId: number) {
  const next = pool.find(
    p => p.pickId !== goneId && (filter === 'all' || p.pickType === filter) && !list.some(x => x.pickId === p.pickId)
  );
  return list.flatMap(p => (p.pickId !== goneId ? p : next ?? []));
}

/** "Pick your own": how many titles the map can grow from, and how many matches each then gets. */
export const MAX_OWN = 6;
const EACH = [RING, 5, 4, 3, 2, 2];

/** The matches for a map grown from chosen titles. They are given out in turns, so the last
 *  title doesn't get the leftovers, and with All each title starts with a different type. */
export function shareOut(seeds: readonly HubSeed[], pools: ConstellationPick[][], filter: DiscoverFilter): ConstellationPick[] {
  if (seeds.length === 1) return ring(pools[0], filter, []);
  const taken = new Set(seeds.map(s => s.id));
  const queues = pools.map(pool => {
    const nth = new Map<ConstellationPick, number>();
    for (const t of TYPES) pool.filter(p => p.pickType === t).forEach((p, i) => nth.set(p, i));
    return filter === 'all'
      ? [...pool].sort((a, b) => nth.get(a)! - nth.get(b)! || b.match - a.match)
      : pool.filter(p => p.pickType === filter);
  });
  const got: ConstellationPick[][] = seeds.map(() => []);
  for (let turn = 0; turn < EACH[seeds.length - 1]; turn++)
    queues.forEach((queue, i) => {
      const p = queue.find(x => !taken.has(x.pickId));
      if (!p) return;
      taken.add(p.pickId);
      got[i].push(p);
    });
  return got.flat();
}

export async function fetchOwn(seeds: readonly HubSeed[], filter: DiscoverFilter, owner: string) {
  const pools: ConstellationPick[][] = [];
  // each title is three heavy questions to the database, so two titles at a time
  for (let i = 0; i < seeds.length; i += 2)
    pools.push(...(await Promise.all(seeds.slice(i, i + 2).map(s => fetchAround(s, owner)))));
  return shareOut(seeds, pools, filter);
}
