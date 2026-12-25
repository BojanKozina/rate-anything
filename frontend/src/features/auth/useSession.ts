import { useEffect, useState } from 'react';
import { storedUserId } from '@/lib/storedUser';
import { supabase } from '@/lib/supabaseClient';

/**
 * What the last check said, kept across mounts: every guarded route has its own
 * RequireAuth, and starting each one from `null` blanked the app on every navigation.
 * The next mount starts from it and verifies in the background.
 */
let known: boolean | null = null;
/** Once per app run: the server confirmed the saved session's user still exists. */
let verified = false;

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

    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session || verified) return settle(!!data.session || storedUserId() !== null);
      // The saved session is only trusted locally until the server has seen it once:
      // after an account is deleted (or the database wiped) it still looks valid here
      // for up to an hour. Offline is not a "no"; only the server refusing the user is.
      const { error } = await supabase.auth.getUser();
      if (error && error.status && error.status >= 400 && error.status < 500 && error.status !== 429) {
        await supabase.auth.signOut({ scope: 'local' });
        return settle(false);
      }
      verified = true;
      settle(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => settle(!!session || (event !== 'SIGNED_OUT' && storedUserId() !== null)));

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  return signedIn;
}
