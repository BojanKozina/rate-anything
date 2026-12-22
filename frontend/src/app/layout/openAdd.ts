import type { MediaType } from '@/features/library/labels';

export const OPEN_SEARCH = 'ra-open-search';
export type OpenSearch = { type: MediaType | null; query: string };

/** Opens the main search from anywhere, narrowed to one type when given. */
export const openAdd = (type: MediaType | null = null, query = '') =>
  window.dispatchEvent(new CustomEvent<OpenSearch>(OPEN_SEARCH, { detail: { type, query } }));
