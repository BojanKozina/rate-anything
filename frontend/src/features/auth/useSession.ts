import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';

/**
 * null while the check is in flight — both callers need that third state to
 * avoid flashing the wrong screen for a frame.
 * "Remember me" needs no boot check: an unremembered session lived in
 * sessionStorage and is already gone with the old window.
 */
export function useSession() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) setSignedIn(!!data.session);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!cancelled) setSignedIn(!!session);
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  return signedIn;
}
