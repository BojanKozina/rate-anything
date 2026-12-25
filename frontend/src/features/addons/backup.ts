/**
 * The backup: a title's id, stars, status, date and heart in our database, off until someone
 * says yes. No names, notes or pictures, and nothing typed in by hand. Only the app talks to
 * it; an add-on can't reach it.
 */
import { supabase } from '@/lib/supabaseClient';
import { cleanMine, isTyped, worthSaving } from './contract';
import type { Addon, Item, Mine } from './contract';

type Row = { addon: string; item: string; rating: number | null; status: number | null; day: string | null; fav: boolean; at: string };
const TABLE = 'addon_backup';
const PAGE = 1000;

/** true, false, or null when they were never asked. `ask` the server before anything is sent: it may have been turned off on another computer. */
export async function backupOn(ask = false): Promise<boolean | null> {
  let user = (await supabase.auth.getSession()).data.session?.user;
  if (ask && user) {
    const { data, error } = await supabase.auth.getUser();
    if (error) throw error;
    user = data.user;
  }
  const v: unknown = user?.user_metadata?.addon_backup;
  return typeof v === 'boolean' ? v : null;
}
const remember = async (on: boolean) => {
  const { error } = await supabase.auth.updateUser({ data: { addon_backup: on } });
  if (error) throw error;
};

/** Off also deletes what was kept: a backup nobody wants is only something to lose. */
export async function setBackup(on: boolean) {
  if (on) {
    const { error } = await supabase.from(TABLE).select('item').limit(1);
    if (error) throw new Error('The backup can’t be reached right now. Try again later.');
  } else {
    const { error } = await supabase.from(TABLE).delete().gte('at', '1970-01-01');
    if (error) throw error;
  }
  await remember(on);
}
export const declineBackup = () => remember(false);

const toRow = (addon: string, i: Item): Row => ({
  addon, item: i.id, rating: i.rating ? i.rating * 2 : null, status: i.status, day: i.day, fav: i.fav, at: new Date(i.at).toISOString()
});
/** Nothing in it but a note is nothing to back up. */
const holds = (m: Mine) => m.rating > 0 || m.status !== null || m.fav || m.day !== null;
const counts = (i: Item) => !isTyped(i.id) && holds(i);

export async function push(addon: string, items: Item[]) {
  for (const i of items) if (!isTyped(i.id) && !holds(i)) await empty(addon, i.at, i.id);
  const rows = items.filter(counts).map(i => toRow(addon, i));
  for (let i = 0; i < rows.length; i += PAGE) {
    const { error } = await supabase.from(TABLE).upsert(rows.slice(i, i + PAGE), { onConflict: 'user_id,addon,item' });
    if (error) throw error;
  }
}
/**
 * Taken off the shelf, or left with only a note. The row stays, with nothing in it: were it
 * deleted, another computer that still has the title would send it straight back.
 * Without an id, all of the add-on's.
 */
export async function empty(addon: string, at: number, id?: string) {
  const when = new Date(at).toISOString();
  const all = supabase.from(TABLE).update({ rating: null, status: null, day: null, fav: false, at: when }).eq('addon', addon).lt('at', when);
  const { error } = await (id === undefined ? all : all.eq('item', id));
  if (error) throw error;
}

export type Kept = Mine & { id: string; at: number };
export async function pull(addon: Addon): Promise<Kept[]> {
  const all: Kept[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(TABLE).select('item, rating, status, day, fav, at').eq('addon', addon.id).order('item').range(from, from + PAGE - 1);
    if (error) throw error;
    for (const r of data as Omit<Row, 'addon'>[]) {
      all.push({ ...cleanMine({ ...r, rating: (r.rating ?? 0) / 2, note: '' }, addon), id: r.item, at: Date.parse(r.at) });
    }
    if (data.length < PAGE) return all;
  }
}

/** Everything of theirs that is kept, for the download of their data. */
export async function backupRows(): Promise<Row[]> {
  const all: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(TABLE).select('addon, item, rating, status, day, fav, at').order('addon').order('item').range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...(data as Row[]));
    if (data.length < PAGE) return all;
  }
}

/**
 * Which side has the newer word on each title. Notes and versions never leave this computer,
 * so a newer copy keeps the ones here. `gone` says when a title was taken off here, for the
 * ones the backup hasn't heard about.
 */
export function compare(here: Item[], there: Kept[], gone: ReadonlyMap<string, number> = new Map()) {
  const mine = new Map(here.map(i => [i.id, i]));
  const kept = new Map(there.map(k => [k.id, k]));
  const newer = there.flatMap(k => {
    const i = mine.get(k.id);
    return i && k.at > i.at ? [{ ...i, ...k, note: i.note, version: i.version }] : [];
  });
  return {
    up: here.filter(i => {
      const k = kept.get(i.id);
      return !isTyped(i.id) && (holds(i) || (!!k && holds(k))) && i.at > (k?.at ?? 0);
    }),
    down: newer.filter(worthSaving),
    /** Taken off on another computer, and with nothing here that it couldn't know about. */
    off: newer.filter(i => !worthSaving(i)).map(i => i.id),
    /** Taken off here, and still in the backup. */
    late: there.filter(k => holds(k) && !mine.has(k.id) && (gone.get(k.id) ?? 0) >= k.at).map(k => k.id),
    missing: there.filter(k => holds(k) && !mine.has(k.id) && (gone.get(k.id) ?? 0) < k.at)
  };
}
