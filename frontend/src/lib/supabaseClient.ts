import { createClient } from '@supabase/supabase-js';
import { markOnline, watchedFetch } from './netStatus';

// vite/client types these as `any`, so a missing var would otherwise surface as a
// confusing createClient(undefined, undefined) failure at runtime.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY missing from .env.local');
}

const REMEMBER_KEY = 'ra-remember';
const AUTH_KEY = /^sb-.*-auth-token/;

export const getRemember = () => localStorage.getItem(REMEMBER_KEY) !== '0';

/** Drop any session tokens sitting in a store we are no longer using. */
const purge = (s: Storage) => Object.keys(s).filter(k => AUTH_KEY.test(k)).forEach(k => s.removeItem(k));

/**
 * Call before signing in — it decides which store the new session is written to.
 * Also clears the store being abandoned, so flipping the box can never leave a
 * usable token behind in the other one.
 */
export const setRemember = (on: boolean) => {
  localStorage.setItem(REMEMBER_KEY, on ? '1' : '0');
  purge(on ? sessionStorage : localStorage);
};

// Unchecked "remember me" must mean the tokens never reach disk, not merely that
// we sign out on the next boot — a localStorage token is readable for as long as
// the app stays closed. sessionStorage dies with the window but survives a reload,
// which is exactly the line this setting draws.
const store = () => (getRemember() ? localStorage : sessionStorage);
const other = () => (getRemember() ? sessionStorage : localStorage);

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  global: { fetch: watchedFetch((...a) => fetch(...a)) },
  auth: {
    storage: {
      getItem: key => store().getItem(key),
      // every write and removal also clears the twin, so one store is ever authoritative
      setItem: (key, value) => {
        other().removeItem(key);
        store().setItem(key, value);
      },
      removeItem: key => {
        other().removeItem(key);
        store().removeItem(key);
      }
    }
  }
});

/** True when the API answers at all: the offline banner and the 503 page ask this. */
export async function reachable(): Promise<boolean> {
  try {
    const r = await fetch(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: supabasePublishableKey }, signal: AbortSignal.timeout(8_000) });
    markOnline();
    return r.ok;
  } catch {
    return false;
  }
}
