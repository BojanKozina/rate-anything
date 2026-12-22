import { supabase } from '@/lib/supabaseClient';
import type { MediaType, SearchHit } from './api';
import { STATUS } from './shelf';
import type { Status } from './shelf';

export type CatalogHit = {
  id: number;
  type: MediaType;
  title: string;
  externalId: string | null;
  releaseDate: string | null;
  status: Status | null;
  cover: string | null;
  by: string | null;
};

export type Filters = {
  type: MediaType | null;
  /** '' is any; 'none' not added, 'any' in the library, or one shelf status. */
  status: '' | 'none' | 'any' | Status;
  year: string;
  theme: string;
  sort: 'best' | 'new' | 'old' | 'az';
};
export const NO_FILTERS: Filters = { type: null, status: '', year: '', theme: '', sort: 'best' };

export type CatalogPage = {
  items: CatalogHit[];
  total: number;
  types: Partial<Record<MediaType, number>>;
  statuses: Partial<Record<Status | 'none', number>>;
  years: Record<string, number>;
  themes: Record<string, number> | null;
};

/** One search over every title we already store. */
export async function searchCatalog(query: string, f: Filters, limit: number, themes = false): Promise<CatalogPage> {
  const { data, error } = await supabase.rpc('search_catalog', {
    p_query: query,
    p_type: f.type,
    p_status: f.status || null,
    p_year: f.year || null,
    p_theme: f.theme || null,
    p_sort: f.sort,
    p_limit: limit,
    p_themes: themes
  });
  if (error) throw error;
  return data as CatalogPage;
}

/** The same keys search_catalog answers with. */
export const YEARS: [string, string][] = [
  ['2020', '2020s'], ['2010', '2010s'], ['2000', '2000s'], ['1900', '20th century'], ['old', 'Before 1900'], ['none', 'No year']
];
export const yearKey = (y: string | null) => {
  const n = Number(y);
  if (!y || !n) return 'none';
  return n >= 2020 ? '2020' : n >= 2010 ? '2010' : n >= 2000 ? '2000' : n >= 1900 ? '1900' : 'old';
};

/** The source answers in its own best order; year and the other sorts are ours to do. */
export function narrow(hits: SearchHit[], year: string, sort: Filters['sort']) {
  const kept = hits.filter(h => !year || yearKey(h.year) === year);
  if (sort === 'best') return kept;
  if (sort === 'az') return kept.sort((a, b) => a.title.localeCompare(b.title));
  return kept.sort((a, b) =>
    sort === 'new' ? Number(b.year ?? 0) - Number(a.year ?? 0) : Number(a.year ?? 9999) - Number(b.year ?? 9999)
  );
}

export const statusCount = (s: CatalogPage['statuses'], key: Filters['status']) => {
  const all = Object.values(s).reduce((a, b) => a + b, 0);
  if (key === '') return all;
  if (key === 'any') return all - (s.none ?? 0);
  return s[key] ?? 0;
};
export const STATUS_FILTERS: [Filters['status'], string][] = [
  ['', 'Any'], ['none', 'Not added'], ['any', 'In your library'], [STATUS.notStarted, 'Want to'],
  [STATUS.inProgress, 'On the go'], [STATUS.finished, 'Finished'], [STATUS.shelved, 'Shelved'], [STATUS.gaveUp, 'Gave up']
];

const recentKey = (uid: string) => `ra:recent:${uid}`;
export function readRecent(uid: string | null): string[] {
  if (!uid) return [];
  try {
    const v: unknown = JSON.parse(localStorage.getItem(recentKey(uid)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
}
/** A pasted paragraph isn't a search worth remembering, so anything over 60 is dropped. */
export function keepRecent(uid: string | null, text: string) {
  const q = text.replace(/\s+/g, ' ').trim();
  if (!uid || q.length < 2 || q.length > 60) return;
  const next = [q, ...readRecent(uid).filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 5);
  try {
    localStorage.setItem(recentKey(uid), JSON.stringify(next));
  } catch { /* a full disk only costs the shortcut */ }
}
