import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { SEARCH_FN, cachedLibrary, fetchLibrary, libraryOwner, onLibraryChange } from './api';
import { looseEnds } from './loose';
import type { SeriesParts } from './loose';
import { STATUS } from './shelf';
import type { Status } from './shelf';
import type { MediaType } from './labels';

type Row = {
  series_id: number; media_type: MediaType; name: string | null; external_id: string; title: string; cover: string | null;
  position: number; media_id: number | null; is_out: boolean; release_date: string | null; status: Status | null; rating: number | null;
};
type Answer = { parts: Row[]; away: number[]; due: { id: number; type: 'game' | 'movie' }[] };

/** One copy for the widget, the library pages, the details page and the page itself. */
let held: { who: string; series: SeriesParts[]; away: number[] } | null = null;
let failed = false;
let inFlight: { who: string; run: Promise<void> } | null = null;
let later: ReturnType<typeof setTimeout> | undefined;
/** What was finished when the server was last asked. */
let askedWith = '';
let stamp = 0;
const watchers = new Set<() => void>();
const publish = () => {
  stamp++;
  watchers.forEach(fn => fn());
};
const subscribe = (fn: () => void) => {
  watchers.add(fn);
  const off = onLibraryChange(() => {
    stamp++;
    fn();
  });
  return () => {
    watchers.delete(fn);
    off();
  };
};

/** Asked for already since the app started, answered or not: a source that is down is not retried in a loop. */
const asked = new Set<string>();

/** Has the server look up which series these titles belong to. True when something may be new. */
export async function findSeries(type: MediaType, ids: number[]): Promise<boolean> {
  const fresh = ids.filter(id => !asked.has(`${type}:${id}`)).slice(0, 50);
  if (!fresh.length) return false;
  fresh.forEach(id => asked.add(`${type}:${id}`));
  // a book's series is known; what can be missing is its other books
  const bodies: object[] = [];
  if (type === 'book') bodies.push(...fresh.slice(0, 3).map(seriesId => ({ seriesId, save: true })));
  else for (let i = 0; i < fresh.length; i += 10) bodies.push({ series: fresh.slice(i, i + 10) });
  // one after the other: fifty saved at once ran past the database's time limit
  const done: boolean[] = [];
  for (const body of bodies) done.push(await supabase.functions.invoke(SEARCH_FN[type], { body }).then(r => !r.error, () => false));
  return done.some(Boolean);
}

async function ask(who: string): Promise<Answer> {
  const { data, error } = await supabase.rpc('my_series');
  if (error) throw error;
  const answer = data as Answer;
  // someone else signed in meanwhile
  if (libraryOwner() !== who) return answer;
  const series = new Map<number, SeriesParts>();
  for (const r of answer.parts) {
    const s = series.get(r.series_id) ?? { id: r.series_id, type: r.media_type, name: r.name ?? 'Series', parts: [] };
    s.parts.push({
      externalId: r.external_id, title: r.title, cover: r.cover, position: Number(r.position), mediaId: r.media_id,
      out: r.is_out, releaseDate: r.release_date ?? null, status: r.status, rating: Number(r.rating ?? 0)
    });
    series.set(r.series_id, s);
  }
  held = { who, series: [...series.values()], away: answer.away };
  failed = false;
  publish();
  return answer;
}

/** Everything finished, as one string: the only library change that can open a new series. */
const finishedIds = () =>
  cachedLibrary().filter(i => i.status === STATUS.finished).map(i => i.mediaId).sort((a, b) => a - b).join();

export function loadSeries(who: string): Promise<void> {
  if (inFlight?.who === who) return inFlight.run;
  const job = { who, run: Promise.resolve() };
  inFlight = job;
  job.run = (async () => {
    askedWith = finishedIds();
    let more = false;
    try {
      const { due, parts } = await ask(who);
      const gaps = [...new Set(parts.filter(p => p.media_type === 'book' && !p.media_id).map(p => p.series_id))];
      const found = await Promise.all([
        findSeries('game', due.filter(d => d.type === 'game').map(d => d.id)),
        findSeries('movie', due.filter(d => d.type === 'movie').map(d => d.id)),
        findSeries('book', gaps)
      ]);
      if (found.some(Boolean)) await ask(who);
      more = due.some(d => !asked.has(`${d.type}:${d.id}`));
    } catch (e) {
      console.error('[RateAnything] series lookup failed', e);
      if (libraryOwner() === who) {
        failed = held?.who !== who;
        publish();
      }
    }
    if (inFlight === job) inFlight = null;
    if (libraryOwner() !== who) return;
    // finished something while this was running: the answer may be from before it
    if (finishedIds() !== askedWith) void loadSeries(who);
    // a big library goes fifty titles a minute, so searching still fits in the same limit
    else if (more) {
      clearTimeout(later);
      later = setTimeout(() => void (libraryOwner() === who && loadSeries(who)), 60_000);
    }
  })();
  return job.run;
}

export async function putAway(id: number, on: boolean) {
  const was = held;
  if (!was) return;
  held = { ...was, away: on ? [...was.away, id] : was.away.filter(x => x !== id) };
  publish();
  const { error } = on
    ? await supabase.from('series_put_away').upsert({ user_id: was.who, series_id: id }, { onConflict: 'user_id,series_id', ignoreDuplicates: true })
    : await supabase.from('series_put_away').delete().eq('user_id', was.who).eq('series_id', id);
  if (!error) return;
  held = was;
  publish();
  throw error;
}

/** A part that was only a name now has a page of its own. */
export function partSaved(type: MediaType, externalId: string, mediaId: number) {
  if (!held) return;
  held = {
    ...held,
    series: held.series.map(s =>
      s.type === type ? { ...s, parts: s.parts.map(p => (p.externalId === externalId ? { ...p, mediaId } : p)) } : s
    )
  };
  publish();
}

/** The series you left open, up to date with your shelf. `ends` is null until they are known. */
export function useLooseEnds() {
  const [who, setWho] = useState(libraryOwner());
  const version = useSyncExternalStore(subscribe, () => stamp);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(async ({ data }) => {
      const uid = data.session?.user.id;
      if (!uid || !alive) return;
      setWho(uid);
      await fetchLibrary(uid).catch(() => {});
      if (held?.who !== uid) void loadSeries(uid);
    });
    return () => {
      alive = false;
    };
  }, []);

  // asked a moment after the change: the shelf is told before the write has landed
  const finished = finishedIds();
  useEffect(() => {
    if (held?.who !== who || finished === askedWith) return;
    const t = setTimeout(() => void loadSeries(who), 1200);
    return () => clearTimeout(t);
  }, [who, finished]);

  const [ends, away, series] = useMemo(() => {
    if (!held || held.who !== who) return [null, [], null];
    const shelf = libraryOwner() === who ? new Map(cachedLibrary().map(i => [i.mediaId, i])) : null;
    const known: SeriesParts[] = held.series.map(s => ({
      ...s,
      parts: s.parts.map(p => {
        const mine = shelf?.get(p.mediaId ?? -1);
        return shelf ? { ...p, status: mine?.status ?? null, rating: mine?.rating ?? 0 } : p;
      })
    }));
    const all = looseEnds(known);
    const put = new Set(held.away);
    return [all.filter(s => !put.has(s.id)), all.filter(s => put.has(s.id)), known.filter(s => !put.has(s.id))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, who]);

  return { ends, away, /** All of them, finished ones too, without what was put away. */ series, version, failed: failed && !ends, retry: () => loadSeries(who) };
}
