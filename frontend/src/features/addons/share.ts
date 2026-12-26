/**
 * What friends may see of an add-on shelf: titles with their stars, status and heart, for the
 * add-ons someone switched on. Never notes, dates or versions. The database decides who a
 * friend is; `addon_shares` is the switch, and turning it off deletes what was sent.
 */
import { supabase } from '@/lib/supabaseClient';
import { storedUserId } from '@/lib/storedUser';
import { FRESH_MS } from '@/features/library/api';
import { mutedIds } from '@/features/profile/safety';
import { cleanMine, isTyped, safePicture } from './contract';
import type { Addon, Item, Mine } from './contract';

/** Something about add-ons changed: whoever shows them reads again. */
export const CHANGED = 'ra-addons';
export const changed = () => window.dispatchEvent(new Event(CHANGED));
const PAGE = 1000;
/** Deletes go by address, which has a limit. */
const FEW = 50;

const me = async () => {
  const id = (await supabase.auth.getSession()).data.session?.user.id ?? storedUserId();
  if (!id) throw new Error('You’re signed out.');
  return id;
};
/** One loaded from somebody's own files means something else on every computer. */
export const canShare = (addon: string) => !/^(file|local)\./.test(addon);
/** A note alone is nobody's business, not even that there is one. */
const counts = (i: Item) => i.rating > 0 || i.status !== null || i.fav || isTyped(i.id);

type Sent = { addon: string; item: string; title: string; picture: string | null; rating: number | null; status: number | null; fav: boolean; at: string };
export const toSent = (addon: string, i: Item): Sent => ({
  addon, item: i.id, title: i.title, picture: i.picture?.startsWith('https://') && i.picture.length <= PAGE ? i.picture : null,
  rating: i.rating ? i.rating * 2 : null, status: i.status, fav: i.fav, at: new Date(i.at).toISOString()
});

let held: { who: string; at: number; on: Map<string, string> } | null = null;
/** The switched-on ones, each with the name it was shared under. */
export async function shares(fresh = false): Promise<Map<string, string>> {
  const who = await me();
  if (!fresh && held?.who === who && Date.now() - held.at < FRESH_MS) return held.on;
  const { data, error } = await supabase.from('addon_shares').select('addon, name').eq('user_id', who);
  if (error) throw error;
  held = { who, at: Date.now(), on: new Map(data.map(r => [r.addon as string, r.name as string])) };
  return held.on;
}

/** Taken off here while friends couldn't be told; done the next time there is an answer. */
const goneKey = (who: string) => `ra:addons:unshare:${who}`;
const gone = (who: string): [string, string][] => {
  try { return JSON.parse(localStorage.getItem(goneKey(who)) ?? '[]') as [string, string][]; } catch { return []; }
};
const setGone = (who: string, list: [string, string][]) =>
  (list.length ? localStorage.setItem(goneKey(who), JSON.stringify(list)) : localStorage.removeItem(goneKey(who)));

async function send(addon: string, items: Item[]) {
  const rows = items.filter(counts).map(i => toSent(addon, i));
  for (let i = 0; i < rows.length; i += PAGE) {
    const { error } = await supabase.from('addon_shared').upsert(rows.slice(i, i + PAGE), { onConflict: 'user_id,addon,item' });
    if (error) throw error;
  }
}
async function take(who: string, addon: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += FEW) {
    const { error } = await supabase.from('addon_shared').delete().eq('user_id', who).eq('addon', addon).in('item', ids.slice(i, i + FEW));
    if (error) throw error;
  }
}

let line: Promise<unknown> = Promise.resolve();
const next = <T>(work: () => Promise<T>): Promise<T> => {
  const run = line.then(work);
  line = run.catch(() => {});
  return run;
};

/** After a save, or after `off` left the shelf. Never in the way: opening the add-on evens it out. */
export function tellFriends(who: string, addon: string, items: Item[], off: string[] = []) {
  if (!canShare(addon)) return;
  const away = [...off, ...items.filter(i => !counts(i)).map(i => i.id)];
  const saved = new Set(items.filter(counts).map(i => i.id));
  // written down first: it has to come true even if the app closes now
  setGone(who, [...gone(who).filter(([a, i]) => a !== addon || (!saved.has(i) && !away.includes(i))), ...away.map((i): [string, string] => [addon, i])]);
  void next(async () => {
    if ((await me()) !== who) return;
    // something to take back: a minute-old answer could say it isn't shared, and it would stay up for good
    if ((await shares(away.length > 0)).has(addon)) {
      await send(addon, items);
      await take(who, addon, away);
    }
    setGone(who, gone(who).filter(([a, i]) => a !== addon || !away.includes(i)));
  }).catch(e => console.warn('[RateAnything] friends see an older shelf', e));
}

/** Sends what friends haven't got yet, and takes back what is gone. */
export const evenShared = (addon: string, items: Item[]) => next(async () => {
  const who = await me();
  const late = gone(who).filter(([a]) => a === addon).map(([, i]) => i);
  if (!canShare(addon)) return;
  if ((await shares(late.length > 0)).has(addon)) {
    const there = new Map((await rowsOf(who, addon, 'item, at')).map(r => [r.item, Date.parse(r.at)]));
    await send(addon, items.filter(i => i.at > (there.get(i.id) ?? 0)));
    const here = new Set(items.filter(counts).map(i => i.id));
    await take(who, addon, late.filter(i => !here.has(i)));
  }
  setGone(who, gone(who).filter(([a, i]) => a !== addon || !late.includes(i)));
});

/** What was taken off without internet, also of add-ons nobody opens again. */
export const takeBackGone = () => next(async () => {
  const who = await me();
  const late = gone(who);
  if (!late.length) return;
  const on = await shares(true);
  for (const addon of new Set(late.map(([a]) => a))) {
    if (on.has(addon)) await take(who, addon, late.filter(([a]) => a === addon).map(([, i]) => i));
  }
  setGone(who, gone(who).filter(([a, i]) => !late.some(([x, y]) => x === a && y === i)));
}).catch(e => console.warn('[RateAnything] friends see an older shelf', e));

/** On sends the whole shelf, off deletes all of it from our database. */
export const setShared = (addon: Pick<Addon, 'id' | 'name'>, on: boolean, items: Item[] = []) => next(async () => {
  const who = await me();
  const off = async () => {
    const { error } = await supabase.from('addon_shares').delete().eq('user_id', who).eq('addon', addon.id);
    if (error) throw error;
  };
  if (on) {
    const { error } = await supabase.from('addon_shares').insert({ addon: addon.id, name: addon.name });
    if (error && error.code !== '23505') throw error; // already on, from another computer
    // half a shelf is worse than none, but what another computer shared is not ours to undo
    try { await send(addon.id, items); } catch (e) { if (!error) await off().catch(() => {}); throw e; }
  } else await off();
  held = null;
  changed();
});

// ---------------------------------------------------------------- what friends share

async function rowsOf(who: string, addon: string, columns: string): Promise<Sent[]> {
  const all: Sent[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('addon_shared').select(columns).eq('user_id', who).eq('addon', addon).order('item').range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...(data as unknown as Sent[]));
    if (data.length < PAGE) return all;
  }
}

export type Friend = { id: string; username: string; photo: string | null; colour: string | null };
const PERSON = 'id, username, profile_image_url, avatar_color';
const toFriend = (p: Record<string, unknown>): Friend =>
  ({ id: p.id as string, username: p.username as string, photo: p.profile_image_url as string | null, colour: p.avatar_color as string | null });

export type Theirs = Pick<Item, 'id' | 'title' | 'picture' | 'at'> & Pick<Mine, 'rating' | 'status' | 'fav'>;
/** Somebody else's row: it holds only what this add-on allows, or an address could be used to see who looks. */
export function readTheirs(r: Sent, addon: Addon): Theirs {
  const { rating, status, fav } = cleanMine({ ...r, rating: (r.rating ?? 0) / 2 }, addon);
  return { id: r.item, title: r.title, picture: safePicture(r.picture, addon.hosts), rating, status, fav, at: Date.parse(r.at) };
}

/** Null when there is nobody by that name. `rows` is null when they don't share it, or not with you. */
export async function fetchShelf(username: string, addon: string): Promise<{ who: Friend; name: string; rows: Sent[] | null } | null> {
  const { data: p, error } = await supabase.from('profiles').select(PERSON).eq('username', username).maybeSingle();
  if (error) throw error;
  if (!p) return null;
  const who = toFriend(p);
  const { data: s, error: failed } = await supabase.from('addon_shares').select('name').eq('user_id', who.id).eq('addon', addon).maybeSingle();
  if (failed) throw failed;
  return { who, name: (s?.name as string | undefined) ?? '', rows: s ? await rowsOf(who.id, addon, '*') : null };
}

export type ShelfCard = { addon: string; name: string; titles: number; pictures: string[] };
export async function fetchShelves(who: string): Promise<ShelfCard[]> {
  const { data, error } = await supabase.rpc('addon_shelves_of', { p_user: who });
  if (error) throw error;
  return data as ShelfCard[];
}

/** The friends who have this title too, best rated first. */
export async function friendsWith(addon: Addon, item: string): Promise<(Theirs & { who: Friend })[]> {
  const mine = await me();
  // shortcut: the first 100, count on the server if anyone ever has more friends than that with one title
  const [{ data, error }, muted] = await Promise.all([
    supabase.from('addon_shared').select('*').eq('addon', addon.id).eq('item', item).neq('user_id', mine).order('rating', { ascending: false, nullsFirst: false }).limit(100),
    mutedIds()
  ]);
  if (error) throw error;
  const rows = (data as (Sent & { user_id: string })[]).filter(r => !muted.has(r.user_id));
  if (!rows.length) return [];
  const { data: people, error: failed } = await supabase.from('profiles').select(PERSON).in('id', rows.map(r => r.user_id));
  if (failed) throw failed;
  const by = new Map(people.map(p => [p.id as string, toFriend(p)]));
  return rows.flatMap(r => { const who = by.get(r.user_id); return who ? [{ ...readTheirs(r, addon), who }] : []; });
}

export type News = { key: string; who: Friend; addon: string; addonName: string; item: string; title: string; picture: string | null; rating: number; status: number | null; fav: boolean; at: string };
let news: { who: string; at: number; got: Promise<News[]> } | null = null;
/** Who is a friend, muted or blocked has changed. */
export function forgetNews() {
  if (!news) return;
  news = null;
  changed();
}
/** What friends lately did in add-ons, newest first. */
export async function fetchNews(fresh = false): Promise<News[]> {
  const who = await me();
  if (!fresh && news?.who === who && Date.now() - news.at < FRESH_MS) return news.got;
  const got = (async () => {
    const { data, error } = await supabase.rpc('addon_news');
    if (error) throw error;
    return (data as Record<string, unknown>[]).map((r): News => ({
      key: `${r.user_id}:${r.addon}:${r.item}`,
      who: { id: r.user_id as string, username: r.username as string, photo: r.photo as string | null, colour: r.colour as string | null },
      addon: r.addon as string, addonName: r.addon_name as string, item: r.item as string, title: r.title as string, picture: r.picture as string | null,
      rating: ((r.rating as number | null) ?? 0) / 2, status: r.status as number | null, fav: r.fav as boolean, at: r.at as string
    }));
  })();
  news = { who, at: Date.now(), got };
  got.catch(() => { news = null; });
  return got;
}
