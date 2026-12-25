/**
 * Add-ons and their ratings on this computer: IndexedDB, one set per account. What someone
 * wants backed up goes on to backup.ts from here; nothing else leaves.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { backupOn, compare, pull, push, unpush, unpushAll } from './backup';
import { checkAddon, checkItem, isTyped, newerOf } from './contract';
import type { Item } from './contract';
import type { Offer } from './registry';
import { openTitle } from './runner';

export type Installed = Offer & {
  code: string;
  /** false once it is removed. The row stays, so its ratings can still be found. */
  on: boolean;
  /** Why the list switched it off, or null. */
  off: string | null;
};

const CHANGED = 'ra-addons';
const changed = () => window.dispatchEvent(new Event(CHANGED));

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
  const id = (await supabase.auth.getSession()).data.session?.user.id;
  if (!id) throw new Error('You’re signed out.');
  return id;
};
/** Every key that starts with these parts: an array sorts after any text. */
const under = (...parts: string[]) => IDBKeyRange.bound(parts, [...parts, []]);

// ---------------------------------------------------------------- installed

const readRow = (r: Record<string, unknown>): Installed[] => {
  try {
    if (typeof r.code !== 'string' || typeof r.base !== 'string') return [];
    return [{ addon: checkAddon(r.addon), code: r.code, base: r.base, badge: r.badge as Installed['badge'], on: r.on === true, off: typeof r.off === 'string' ? r.off : null }];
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

export async function itemsOf({ addon }: Pick<Installed, 'addon'>): Promise<Item[]> {
  const owner = await me();
  const rows = await tx<unknown[]>('items', 'readonly', s => s.getAll(under(owner, addon.id)));
  return rows.flatMap(r => checkItem(r, addon) ?? []).sort((a, b) => b.at - a.at);
}

const keep = async (addon: string, items: Item[]) => {
  const owner = await me();
  await tx('items', 'readwrite', s => { for (const i of items) s.put({ ...i, owner, addon }); });
  changed();
};

/** Removed here while the backup couldn't be told; told the next time it answers. */
const goneKey = (owner: string) => `ra:addons:gone:${owner}`;
const readGone = (owner: string): [string, string][] => {
  try { return JSON.parse(localStorage.getItem(goneKey(owner)) ?? '[]') as [string, string][]; } catch { return []; }
};
const writeGone = (owner: string, gone: [string, string][]) => {
  if (gone.length) localStorage.setItem(goneKey(owner), JSON.stringify(gone));
  else localStorage.removeItem(goneKey(owner));
};

/** Never in the way: what is on this computer is saved either way, and syncing evens it out. */
const mirror = async (work: () => Promise<void>) => {
  try { if (await backupOn()) await work(); } catch (e) { console.warn('[RateAnything] add-on backup is behind', e); }
};

export async function saveItems(addon: string, items: Item[]) {
  await keep(addon, items);
  const owner = await me();
  const ids = new Set(items.map(i => i.id));
  writeGone(owner, readGone(owner).filter(([a, id]) => a !== addon || !ids.has(id)));
  void mirror(() => push(addon, items));
}

/** How many were taken in; the ones already here and newer are left alone. */
export async function importItems(row: Installed, items: Item[]): Promise<number> {
  const take = newerOf(await itemsOf(row), items);
  await saveItems(row.addon.id, take);
  return take.length;
}

export async function dropItem(addon: string, id: string) {
  const owner = await me();
  await tx('items', 'readwrite', s => s.delete([owner, addon, id]));
  changed();
  if (isTyped(id)) return;
  void mirror(async () => {
    writeGone(owner, [...readGone(owner), [addon, id]]);
    await unpush(addon, [id]);
    writeGone(owner, readGone(owner).filter(([a, i]) => a !== addon || i !== id));
  });
}

/** For good, so the backup goes first: were it to fail, nothing is half deleted. */
export async function dropAll(addon: string) {
  const owner = await me();
  if (await backupOn()) await unpushAll(addon);
  await tx('items', 'readwrite', s => s.delete(under(owner, addon)));
  writeGone(owner, readGone(owner).filter(([a]) => a !== addon));
  changed();
}

/** The account is gone, so what it kept here goes too. */
export async function forgetOwner(owner: string) {
  await tx('items', 'readwrite', s => s.delete(under(owner)));
  await tx('installed', 'readwrite', s => s.delete(under(owner)));
  localStorage.removeItem(goneKey(owner));
}

const syncing = new Map<string, Promise<number>>();
/**
 * Evens this computer and the backup out, newest word winning. A title that is only in the
 * backup has no name there, so the add-on is asked for it, one after another. Gives back how
 * many are still missing, because their website didn't answer.
 */
export function sync(row: Installed): Promise<number> {
  const { id } = row.addon;
  const running = syncing.get(id);
  if (running) return running;
  const work = (async () => {
    if (!(await backupOn())) return 0;
    const owner = await me();
    const gone = readGone(owner).filter(([a]) => a === id).map(([, i]) => i);
    if (gone.length) {
      await unpush(id, gone);
      writeGone(owner, readGone(owner).filter(([a, i]) => a !== id || !gone.includes(i)));
    }
    const { up, down, missing } = compare(await itemsOf(row), await pull(row.addon));
    if (up.length) await push(id, up);
    if (down.length) await keep(id, down);
    let left = missing.length;
    let failed = 0;
    for (const k of missing) {
      try {
        const page = await openTitle(row, k.id);
        // it may have been rated here again while this was on its way
        if (!(await itemsOf(row)).some(i => i.id === k.id)) await keep(id, [{ ...page, ...k }]);
        left--;
        failed = 0;
      } catch (e) {
        console.warn('[RateAnything] not brought back yet', k.id, e);
        if (++failed === 3) break; // the website is down, not one title
      }
      await new Promise(r => setTimeout(r, 250));
    }
    return left;
  })().finally(() => syncing.delete(id));
  syncing.set(id, work);
  return work;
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
      if (now) await keep(addon.id, [{ ...now, picture }]);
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
  useEffect(() => {
    let live = true;
    const ask = () => read().then(
      value => { if (live) { setData({ key, value }); setFailed(false); } },
      e => { console.error('[RateAnything] add-ons', e); if (live) setFailed(true); }
    );
    void ask();
    window.addEventListener(CHANGED, ask);
    return () => { live = false; window.removeEventListener(CHANGED, ask); };
    // `read` is rebuilt each render; `key` says what it reads
  }, [key, round]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data: data?.key === key ? data.value : null, failed, retry: useCallback(() => setRound(r => r + 1), []) };
}
