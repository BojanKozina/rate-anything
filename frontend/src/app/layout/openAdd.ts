import { useSyncExternalStore } from 'react';
import type { MediaType } from '@/features/library/labels';

export const OPEN_SEARCH = 'ra-open-search';
export type OpenSearch = { type: MediaType | null; query: string; /** "Three things you love": one button per title, and the places to fill. */ love?: boolean };

/** Opens the main search from anywhere, narrowed to one type when given. */
export const openAdd = (type: MediaType | null = null, query = '', love = false) =>
  window.dispatchEvent(new CustomEvent<OpenSearch | null>(OPEN_SEARCH, { detail: { type, query, love } }));
/** Whether the search covers the page. What moves behind it can rest until it is gone. */
let covered = false;
const watchers = new Set<() => void>();
export const setCovered = (on: boolean) => {
  covered = on;
  watchers.forEach(fn => fn());
};
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
export const useCovered = () => useSyncExternalStore(watch, () => covered);
export const closeAdd = () => window.dispatchEvent(new CustomEvent<OpenSearch | null>(OPEN_SEARCH, { detail: null }));
