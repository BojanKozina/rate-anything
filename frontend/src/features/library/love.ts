import { supabase } from '@/lib/supabaseClient';
import { cachedLibrary, fetchLibrary, libraryOwner, removeFromLibrary, restoreShelf, setShelfState } from './api';
import type { LibraryItem } from './api';
import { STATUS } from './shelf';

/** Rated 4 or more, oldest first: what Discover draws its first map from. */
export const lovedOf = (items: LibraryItem[]) =>
  items.filter(i => i.rating >= 4).sort((a, b) => a.addedAt.localeCompare(b.addedAt));

/** What each title loved from the search was before, so it can go back to exactly that. */
const before = new Map<string, LibraryItem | null>();
const key = (id: number) => `${libraryOwner()}:${id}`;
export const canUnlove = (id: number) => before.has(key(id));

/** "I love it": finished, five stars, no finish date. One already finished keeps its date. */
export async function love(id: number) {
  // what it was has to be known for certain: taking it back must never drop an older entry
  await fetchLibrary(libraryOwner());
  const was = cachedLibrary().find(i => i.mediaId === id) ?? null;
  await setShelfState(
    libraryOwner(), id,
    was?.status === STATUS.finished
      ? { rating: 5 }
      : { status: STATUS.finished, finished: { at: null, precision: null }, rating: 5 }
  );
  // a second press before the page caught up must not remember the loved row as the old one
  if (!before.has(key(id)) || was?.rating !== 5) before.set(key(id), was);
}

export async function unlove(id: number) {
  const was = before.get(key(id));
  if (was === undefined) return;
  const uid = libraryOwner();
  const now = cachedLibrary().find(i => i.mediaId === id);
  // anything added since is the person's own work: then it stays, and is changed on its own page
  const untouched = now?.status === STATUS.finished && now.rating === 5 && now.favourited === (was?.favourited ?? false)
    && now.finishedAt === (was?.status === STATUS.finished ? was.finishedAt : null);
  if (untouched && was) await restoreShelf(uid, was);
  else if (untouched) {
    const { data, error } = await supabase.from('reviews').select('id').eq('user_id', uid).eq('media_id', id).maybeSingle();
    if (error) throw error;
    if (!data) await removeFromLibrary(uid, id);
  }
  before.delete(key(id));
}
