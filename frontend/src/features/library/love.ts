import { cachedLibrary, fetchLibrary, libraryOwner, removeFromLibrary, setShelfState } from './api';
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
  before.set(key(id), was);
}

export async function unlove(id: number) {
  const was = before.get(key(id));
  if (was === undefined) return;
  if (was) await setShelfState(libraryOwner(), id, { ...(was.status === STATUS.finished ? {} : { status: was.status }), rating: was.rating || null });
  else await removeFromLibrary(libraryOwner(), id);
  before.delete(key(id));
}
