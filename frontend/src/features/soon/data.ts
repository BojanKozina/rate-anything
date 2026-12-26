/** Coming up: the shared list of well-known releases, together with what is on your own shelf. */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import {
  STATUS, cachedLibrary, errText, libraryOwner, saveCatalogItem, shelveMedia, takeOffShelf
} from '@/features/library/api';
import { onlyWanted, ymd } from '@/features/library/shelf';
import { partSaved, useLooseEnds } from '@/features/library/useLooseEnds';
import type { Say } from '@/features/left/data';
import { byDate, keyOf, knownOf, yoursOf } from './rules';
import type { Known, Soon } from './rules';

const DAY = 86_400_000;
const KINDS = 3;
let held: { day: string; list: Known[] } | null = null;
let asking: Promise<Known[]> | null = null;

async function read(): Promise<Known[]> {
  const { data, error } = await supabase.from('coming_up').select('media_type, external_id, title, cover, release_date, precision, rank').order('rank');
  if (error) throw error;
  return data.map(r => ({ type: r.media_type, externalId: r.external_id, title: r.title, cover: r.cover, date: r.release_date, precision: r.precision, rank: r.rank }) as Known);
}

/** The list, made anew first when it is over a day old; only the first person of the day waits for that. */
async function ask(): Promise<Known[]> {
  const { data, error } = await supabase.from('coming_up_asked').select('at');
  if (error) throw error;
  const due = data.length < KINDS || data.some(r => Date.parse(r.at) < Date.now() - DAY);
  // yesterday's is still good when a source doesn't answer
  if (due) await supabase.functions.invoke('coming-up').catch(() => {});
  return read();
}
export function loadKnown(): Promise<Known[]> {
  const day = ymd(new Date());
  if (held?.day === day) return Promise.resolve(held.list);
  asking ??= ask().then(list => {
    held = { day, list };
    return list;
  }).finally(() => { asking = null; });
  return asking;
}

/** The titles this account doesn't want to see here, by key. `retry` when they could not be read. */
let away: { who: string; keys: ReadonlySet<string>; retry?: boolean } | null = null;
const watchers = new Set<() => void>();
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
const setAway = (next: typeof away) => {
  away = next;
  watchers.forEach(fn => fn());
};

export const hiddenKeys = () => [...(away?.keys ?? [])];
export async function loadHidden() {
  const who = (await supabase.auth.getSession()).data.session?.user.id;
  if (!who || (away?.who === who && !away.retry)) return;
  const { data, error } = await supabase.from('soon_hidden').select('key').eq('user_id', who);
  // not knowing them only means seeing them once more
  if (error) console.error('[RateAnything] hidden titles', error);
  setAway({ who, keys: new Set(data?.map(r => r.key as string)), retry: !!error });
}

export async function setHidden(s: Pick<Soon, 'key' | 'title'>, on: boolean) {
  const who = away?.who;
  if (!who) throw new Error('Could not save that. Try again.');
  const put = (yes: boolean) => {
    if (away?.who !== who) return;
    const keys = new Set(away.keys);
    if (yes) keys.add(s.key);
    else keys.delete(s.key);
    setAway({ ...away, keys });
  };
  put(on);
  const { error } = on
    ? await supabase.from('soon_hidden').upsert({ user_id: who, key: s.key, title: s.title.slice(0, 300) }, { onConflict: 'user_id,key', ignoreDuplicates: true })
    : await supabase.from('soon_hidden').delete().eq('user_id', who).eq('key', s.key);
  if (!error) return;
  put(!on);
  throw error;
}

export function useSoon() {
  const hide = useSyncExternalStore(watch, () => away);
  const [ready, setReady] = useState(!!away && away.who === libraryOwner());
  const { series, version, failed: seriesFailed, retry: retrySeries } = useLooseEnds();
  const [known, setKnown] = useState<Known[] | null>(held?.list ?? null);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const list = await loadKnown();
      if (alive.current) setKnown(list);
    } catch (e) {
      console.error('[RateAnything] coming up', e);
      if (alive.current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    void load();
    void loadHidden().catch(() => {}).then(() => { if (alive.current) setReady(true); });
    return () => { alive.current = false; };
  }, [load]);

  const today = ymd(new Date());
  const lists = useMemo(() => {
    // held back until it is known what is hidden, or it would show for a moment
    if (!ready) return { yours: [], known: null, hidden: [] };
    const yours = yoursOf(libraryOwner() ? cachedLibrary() : [], series ?? [], known ?? [], today);
    const off = (key: string) => !!hide?.keys.has(key);
    return {
      yours: yours.filter(s => !off(s.key)),
      known: known && known.filter(k => !off(keyOf(k.type, k.externalId, null))),
      hidden: [...yours, ...restOf(known, yours, today)].filter(s => off(s.key)).sort(byDate)
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, version, known, today, hide, ready]);
  return { today, ...lists, failed, loading: !ready || (!known && !failed) || (!series && !seriesFailed), retry: () => { void load(); if (seriesFailed) void retrySeries(); } };
}
/** Yours first, then the best known of the others. */
export const restOf = (known: Known[] | null, yours: readonly Soon[], today: string) => knownOf(known ?? [], new Set(yours.map(s => s.key)), today);

/** Opening one and putting it on your shelf; one nobody saved yet is saved first. */
export function useSoonActs(say: Say, state: object) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState('');
  const run = async (s: Soon, fallback: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(s.key);
    say(null);
    try {
      await work();
    } catch (e) {
      say({ text: errText(e, fallback) });
    }
    setBusy('');
  };
  const itemOf = (s: Soon) => cachedLibrary().find(i => i.type === s.type && (s.externalId ? i.externalId === s.externalId : i.mediaId === s.mediaId));
  const idOf = async (s: Soon) => {
    const known = s.mediaId ?? itemOf(s)?.mediaId;
    if (known) return known;
    const id = await saveCatalogItem(s.type, s.externalId!);
    partSaved(s.type, s.externalId!, id);
    return id;
  };
  return {
    busy, itemOf,
    open: (s: Soon) => run(s, `Could not open ${s.title}.`, async () => void navigate(`/${s.type}s/${await idOf(s)}`, { state })),
    toggle: (s: Soon) => run(s, 'Could not save that. Try again.', async () => {
      const uid = libraryOwner();
      const on = itemOf(s);
      const undo = (work: () => Promise<void>) => () => {
        say(null);
        void work().catch(e => say({ text: errText(e, 'Could not undo that.') }));
      };
      if (on && !onlyWanted(on)) return;
      const id = await idOf(s);
      if (on) {
        const back = await takeOffShelf(uid, id);
        say({ text: `${s.title} is off your shelf`, undo: undo(back) });
      } else {
        await shelveMedia(uid, id, STATUS.notStarted);
        say({ text: `${s.title} is on your shelf`, undo: undo(async () => void (await takeOffShelf(uid, id))) });
      }
    })
  };
}
