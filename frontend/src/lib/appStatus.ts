/**
 * The app-wide switches from the Dev Console (maintenance, banner, minimum version),
 * plus two things about the signed-in user: are they a dev, are they suspended.
 * Asked for every 15 seconds, whenever the window comes back into focus, and
 * whenever the session changes.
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
  if (!error && data) set(data as AppStatus);
  return status;
}

// one small query; at a minute, switching maintenance on looked like it did nothing
export const POLL_MS = 15_000;
let started = false;
function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  void refreshStatus();
  setInterval(() => void refreshStatus(), POLL_MS);
  window.addEventListener('focus', () => void refreshStatus());
  supabase.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') void refreshStatus();
  });
}

export function useAppStatus(): AppStatus | null {
  start();
  return useSyncExternalStore(
    f => { subs.add(f); return () => void subs.delete(f); },
    () => status,
    () => null
  );
}

