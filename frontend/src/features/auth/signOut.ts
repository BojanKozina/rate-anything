import { supabase } from '@/lib/supabaseClient';
import { clearLibraryCache } from '@/features/library/api';
import { clearWidgetCache } from '@/features/home/widgets/data';
import { clearProfileCache } from '@/features/profile/api';
import { clearFeedCache } from '@/features/notifications/api';

/** Forget everything the last account loaded, so the next one starts clean. */
export async function signOut() {
  // this device only: "Log out of other devices" has its own button. It also works without
  // internet. First, or what is still on screen would load this account's things again.
  await supabase.auth.signOut({ scope: 'local' });
  sessionStorage.removeItem('loaderPlayed'); // HomePage's PLAYED: the intro plays again
  sessionStorage.removeItem('ra:taste-tv:v2');
  clearLibraryCache();
  clearWidgetCache();
  clearProfileCache();
  clearFeedCache();
}
