import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';

/**
 * What the last check said, kept across mounts: every guarded route has its own
 * RequireAuth, and starting each one from `null` blanked the app on every navigation.
 * The next mount starts from it and verifies in the background.
 */
let known: boolean | null = null;

/**
 * null while the first check is in flight — both callers need that third state to
 * avoid flashing the wrong screen for a frame.
 * "Remember me" needs no boot check: an unremembered session lived in
 * sessionStorage and is already gone with the old window.
 */
export function useSession() {
  const [signedIn, setSignedIn] = useState<boolean | null>(known);

  useEffect(() => {
    let cancelled = false;
    const settle = (value: boolean) => {
      known = value;
      if (!cancelled) setSignedIn(value);
    };

    supabase.auth.getSession().then(({ data }) => settle(!!data.session));

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => settle(!!session));

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  return signedIn;
}
