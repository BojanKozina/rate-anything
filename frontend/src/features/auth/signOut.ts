import { supabase } from '@/lib/supabaseClient';
import { clearLibraryCache } from '@/features/library/api';
import { clearWidgetCache } from '@/features/home/widgets/data';
import { clearProfileCache } from '@/features/profile/api';
import { clearFeedCache } from '@/features/notifications/api';

/** Forget everything the last account loaded, so the next one starts clean. */
export async function signOut() {
  sessionStorage.removeItem('loaderPlayed'); // HomePage's PLAYED: the intro plays again
  clearLibraryCache();
  clearWidgetCache();
  clearProfileCache();
  clearFeedCache();
  await supabase.auth.signOut();
}
