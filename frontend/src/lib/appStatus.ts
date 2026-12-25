/**
 * The app-wide switches from the Dev Console (maintenance, banner, minimum version),
 * plus two things about the signed-in user: are they a dev, are they suspended.
 * Fetched once on startup, whenever the session changes, and pushed live via
 * Supabase Realtime on `public.app_settings`.
 */
import { useSyncExternalStore } from 'react';
import { supabase } from './supabaseClient';

export type BannerTone = 'info' | 'warning' | 'release';
export type AppStatus = {
  maintenance: boolean;
  message: string;
  min_version: string;
  /** `id` changes each time a banner is posted, even with the same words. */
  banner: { id?: string; tone: BannerTone; text: string } | null;
  dev: boolean;
  suspended: { at: string; reason: string; note?: string | null; username: string } | null;
};

/** null until the first answer. The app keeps working if it never comes. */
let status: AppStatus | null = null;
const subs = new Set<() => void>();
const set = (next: AppStatus) => {
  status = next;
  subs.forEach(f => f());
};

/** Asks now. Resolves to the answer, or to what was known before when it fails. */
export async function refreshStatus(): Promise<AppStatus | null> {
  const { data, error } = await supabase.rpc('app_status');
  if (!error && data) {
    set(data as AppStatus);
  }
  return status;
}

let started = false;
function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  void refreshStatus();
  supabase.auth.onAuthStateChange(event => {
    // these two belong to the account that left, not to whoever signs in next
    if (event === 'SIGNED_OUT' && status) set({ ...status, dev: false, suspended: null });
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') void refreshStatus();
  });
  if (typeof supabase.channel === 'function') {
    supabase
      .channel('app_settings_changes')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'app_settings' }, () => void refreshStatus())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'app_settings' }, () => void refreshStatus())
      .subscribe();
  }
}

export function useAppStatus(): AppStatus | null {
  start();
  return useSyncExternalStore(
    f => { subs.add(f); return () => void subs.delete(f); },
    () => status,
    () => null
  );
}

const USER_VIEW_KEY = 'ra:user-view';
let userViewPreview =
  typeof window !== 'undefined' && window.sessionStorage.getItem(USER_VIEW_KEY) === '1';
const userViewSubs = new Set<() => void>();

/** Lets dev accounts preview the regular-user experience (without ML debug UI). */
export function setUserViewPreview(next: boolean): void {
  userViewPreview = next;
  if (typeof window !== 'undefined') {
    if (next) window.sessionStorage.setItem(USER_VIEW_KEY, '1');
    else window.sessionStorage.removeItem(USER_VIEW_KEY);
  }
  userViewSubs.forEach(f => f());
}

export function useUserViewPreview(): boolean {
  return useSyncExternalStore(
    f => { userViewSubs.add(f); return () => void userViewSubs.delete(f); },
    () => userViewPreview,
    () => false
  );
}

