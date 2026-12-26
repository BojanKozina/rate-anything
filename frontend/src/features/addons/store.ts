/**
 * Add-ons and their ratings on this computer: IndexedDB, one set per account. What someone
 * wants backed up goes on to backup.ts from here, and what friends may see to share.ts; nothing else leaves.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { storedUserId } from '@/lib/storedUser';
import { supabase } from '@/lib/supabaseClient';
import { backupOn, compare, empty, pull, push } from './backup';
import { checkAddon, checkItem, isTyped, newerOf } from './contract';
import type { Item } from './contract';
import type { Offer } from './registry';
import { openTitle } from './runner';
import { CHANGED, changed, evenShared, tellFriends } from './share';

export type Installed = Offer & {
  code: string;
  /** false once it is removed. The row stays, so its ratings can still be found. */
  on: boolean;
  /** Why the list switched it off, or null. */
  off: string | null;
};

let opening: Promise<IDBDatabase> | null = null;
const open = () =>
  (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('ra-addons', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('installed', { keyPath: ['owner', 'id'] });
      r.result.createObjectStore('items', { keyPath: ['owner', 'addon', 'id'] });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }).catch(e => {
    opening = null; // the next call may fare better
    throw e;
  }));

/** One transaction: all of `work` is kept, or none of it. */
async function tx<T>(store: 'installed' | 'items', mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise<T>((ok, no) => {
    const t = db.transaction(store, mode);
    const r = work(t.objectStore(store));
    t.oncomplete = () => ok(r?.result as T);
    t.onerror = t.onabort = () => no(t.error ?? new Error('Could not save that on this computer.'));
  });
}

const me = async () => {
  // offline for over an hour the login can't be renewed, but this is still theirs
  const id = (await supabase.auth.getSession()).data.session?.user.id ?? storedUserId();
  if (!id) throw new Error('You’re signed out.');
  return id;
};
/** Every key that starts with these parts: an array sorts after any text. */
const under = (...parts: string[]) => IDBKeyRange.bound(parts, [...parts, []]);

// ---------------------------------------------------------------- installed

const readRow = (r: Record<string, unknown>): Installed[] => {
  try {
    if (typeof r.code !== 'string' || typeof r.base !== 'string') return [];
    return [{ addon: checkAddon(r.addon), code: r.code, base: r.base, badge: r.badge as Installed['badge'], on: r.on === true, off: typeof r.off === 'string' ? r.off : null,
      ...(r.files ? { files: Object.fromEntries(Object.entries(r.files).filter(([, v]) => typeof v === 'string' && v.startsWith('data:image/'))) } : {}) }];
  } catch { return []; }
};

export async function installed(): Promise<Installed[]> {
  const owner = await me();
  const rows = await tx<Record<string, unknown>[]>('installed', 'readonly', s => s.getAll(under(owner)));
  return rows.flatMap(readRow).sort((a, b) => a.addon.name.localeCompare(b.addon.name));
}

export async function setInstalled(row: Installed) {
  const owner = await me();
  await tx('installed', 'readwrite', s => s.put({ ...row, owner, id: row.addon.id }));
  // asks the browser not to clear this when the disk runs low; it may say no
  if (row.on) void navigator.storage?.persist?.().catch(() => {});
  changed();
}

const edit = async (id: string, patch: Partial<Installed>) => {
  const row = (await installed()).find(r => r.addon.id === id);
  if (row) await setInstalled({ ...row, ...patch });
};
export const uninstall = (id: string) => edit(id, { on: false });
export const switchOff = (id: string, why: string | null) => edit(id, { off: why });

// ---------------------------------------------------------------- titles

export async function itemsOf({ addon }: Pick<Installed, 'addon'>, who?: string): Promise<Item[]> {
  const owner = who ?? await me();
  const rows = await tx<unknown[]>('items', 'readonly', s => s.getAll(under(owner, addon.id)));
  return rows.flatMap(r => checkItem(r, addon) ?? []).sort((a, b) => b.at - a.at);
}

const keep = async (addon: string, items: Item[], who?: string) => {
  const owner = who ?? await me();
  await tx('items', 'readwrite', s => { for (const i of items) s.put({ ...i, owner, addon }); });
  changed();
};

/** Removed here while the backup couldn't be told; told the next time it answers. */
const goneKey = (owner: string) => `ra:addons:gone:${owner}`;
type Gone = [addon: string, id: string, at?: number];
const readGone = (owner: string): Gone[] => {
  try { return JSON.parse(localStorage.getItem(goneKey(owner)) ?? '[]') as Gone[]; } catch { return []; }
};
const writeGone = (owner: string, gone: Gone[]) => {
  if (gone.length) localStorage.setItem(goneKey(owner), JSON.stringify(gone));
  else localStorage.removeItem(goneKey(owner));
};

let line: Promise<void> = Promise.resolve();
/** Never in the way: what is on this computer is saved either way, and syncing evens it out. One after another, so an older word can't arrive last. */
const mirror = (work: () => Promise<void>) => {
  line = line.then(async () => {
    try { if ((await backupOn()) && (await backupOn(true))) await work(); } catch (e) { console.warn('[RateAnything] add-on backup is behind', e); }
  });
};

export async function saveItems(addon: string, items: Item[]) {
  await keep(addon, items);
  const owner = await me();
  const ids = new Set(items.map(i => i.id));
  writeGone(owner, readGone(owner).filter(([a, id]) => a !== addon || !ids.has(id)));
  mirror(() => push(addon, items));
  tellFriends(owner, addon, items);
}

/** How many were taken in; the ones already here and newer are left alone. */
export async function importItems(row: Installed, items: Item[]): Promise<number> {
  const take = newerOf(await itemsOf(row), items);
  await saveItems(row.addon.id, take);
  return take.length;
}

export async function dropItem(addon: string, id: string) {
  const owner = await me();
  const at = Date.now();
  await tx('items', 'readwrite', s => s.delete([owner, addon, id]));
  if (!isTyped(id) && (await backupOn())) {
    writeGone(owner, [...readGone(owner).filter(([a, i]) => a !== addon || i !== id), [addon, id, at]]);
    mirror(async () => {
      await empty(addon, at, id);
      writeGone(owner, readGone(owner).filter(([a, i, when]) => a !== addon || i !== id || when !== at));
    });
  }
  tellFriends(owner, addon, [], [id]);
  changed();
}

/** For good, so the backup goes first: were it to fail, nothing is half deleted. */
export async function dropAll(addon: string) {
  const owner = await me();
  // titles still being brought back would arrive after this
  const running = syncing.get(`${owner} ${addon}`);
  if (running) {
    halted.add(`${owner} ${addon}`);
    await running.catch(() => {});
  }
  if (await backupOn()) await empty(addon, Date.now());
  const ids = (await tx<{ id: string }[]>('items', 'readonly', s => s.getAll(under(owner, addon)))).map(i => i.id);
  await tx('items', 'readwrite', s => s.delete(under(owner, addon)));
  tellFriends(owner, addon, [], ids);
  writeGone(owner, readGone(owner).filter(([a]) => a !== addon));
  changed();
}

/** The account is gone, so what it kept here goes too. */
export async function forgetOwner(owner: string) {
  await tx('items', 'readwrite', s => s.delete(under(owner)));
  await tx('installed', 'readwrite', s => s.delete(under(owner)));
  localStorage.removeItem(goneKey(owner));
}

/** On opening the add-on: friends get what they missed. */
export const catchUp = async (row: Installed) => evenShared(row.addon.id, await itemsOf(row));

const syncing = new Map<string, Promise<number>>();
const halted = new Set<string>();
/**
 * Evens this computer and the backup out, newest word winning. A title that is only in the
 * backup has no name there, so the add-on is asked for it, one after another. Gives back how
 * many are still missing, because their website didn't answer.
 */
export async function sync(row: Installed): Promise<number> {
  const owner = await me();
  const key = `${owner} ${row.addon.id}`;
  const running = syncing.get(key);
  if (running) return running;
  const work = even(row, owner, key).finally(() => { syncing.delete(key); halted.delete(key); });
  syncing.set(key, work);
  return work;
}
async function even(row: Installed, owner: string, key: string): Promise<number> {
  const { id } = row.addon;
  if (!(await backupOn()) || !(await backupOn(true))) return 0;
  // the backup first: what is changed here while it is on its way is then newer, and wins
  const there = await pull(row.addon);
  const gone = new Map(readGone(owner).filter(([a]) => a === id).map(([, i, at]) => [i, at ?? Date.now()]));
  const { up, down, off, late, missing } = compare(await itemsOf(row, owner), there, gone);
  for (const i of late) await empty(id, gone.get(i)!, i);
  writeGone(owner, readGone(owner).filter(([a, i, at]) => a !== id || !gone.has(i) || (at ?? 0) > gone.get(i)!));
  if (up.length) await push(id, up);
  if (down.length) await keep(id, down, owner);
  if (off.length) {
    await tx('items', 'readwrite', s => { for (const i of off) s.delete([owner, id, i]); });
    changed();
  }
  let left = missing.length;
  let failed = 0;
  for (const k of missing) {
    try {
      const { title, subtitle, picture, url, facts } = await openTitle(row, k.id);
      // deleted meanwhile, or someone else is signed in
      if (halted.has(key) || (await me()) !== owner) return 0;
      // it may have been rated here again while this was on its way
      if (!(await itemsOf(row, owner)).some(i => i.id === k.id)) await keep(id, [{ title, subtitle, picture, url, facts, added: k.at, ...k }], owner);
      left--;
      failed = 0;
    } catch (e) {
      console.warn('[RateAnything] not brought back yet', k.id, e);
      if (halted.has(key)) return 0;
      if (++failed === 3) break; // the website is down, not one title
    }
    await new Promise(r => setTimeout(r, 250));
  }
  return left;
}

const looked = new Set<string>();
/**
 * An add-on can change where its pictures come from, which leaves the saved titles without
 * one. Those are asked for again, once for each version of its script while the app is open.
 */
export async function findPictures(row: Installed) {
  const { addon, code } = row;
  if (!addon.hosts.length || looked.has(`${addon.id} ${code}`)) return;
  looked.add(`${addon.id} ${code}`);
  let failed = 0;
  // shortcut: 100 at a time, the rest at the next start; keep a mark on titles that have none if shelves get much longer
  for (const { id } of (await itemsOf(row)).filter(i => !i.picture && !isTyped(i.id)).slice(0, 100)) {
    try {
      const { picture } = await openTitle(row, id);
      // read again: it may have been rated, or taken off, while this was on its way
      const now = picture && (await itemsOf(row)).find(i => i.id === id);
      if (now) {
        await keep(addon.id, [{ ...now, picture }]);
        tellFriends(await me(), addon.id, [{ ...now, picture }]);
      }
      failed = 0;
    } catch (e) {
      console.warn('[RateAnything] no picture yet', id, e);
      if (++failed === 3) return;
    }
    await new Promise(r => setTimeout(r, 250));
  }
}

/** Reads again after every change. `data` is null until the first answer. */
export function useStored<T>(read: () => Promise<T>, key: string) {
  const [data, setData] = useState<{ key: string; value: T } | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  // the newest one: an update can change what a saved title may hold
  const reader = useRef(read);
  useEffect(() => { reader.current = read; });
  useEffect(() => {
    let live = true;
    const ask = () => reader.current().then(
      value => { if (live) { setData({ key, value }); setFailed(false); } },
      e => { console.error('[RateAnything] add-ons', e); if (live) setFailed(true); }
    );
    void ask();
    window.addEventListener(CHANGED, ask);
    return () => { live = false; window.removeEventListener(CHANGED, ask); };
  }, [key, round]);
  return { data: data?.key === key ? data.value : null, failed, retry: useCallback(() => setRound(r => r + 1), []) };
}
