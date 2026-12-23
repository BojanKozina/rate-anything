import { useEffect } from 'react';
import { fetchLibrary } from '@/features/library/api';
import { supabase } from '@/lib/supabaseClient';
import { isNewcomer } from './steps';

const key = (uid: string) => `ra:tour:${uid}`;

/** Asked on the account, so another computer knows too; this one remembers it either way. */
async function wasOffered(uid: string) {
  localStorage.setItem(key(uid), '1');
  await supabase.auth.updateUser({ data: { tour: true } });
}

/** Offers the tour once: the first time a new account sees its empty Home. */
export function useTourOffer(onHome: boolean, offer: () => void) {
  useEffect(() => {
    if (!onHome) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    void (async () => {
      const u = (await supabase.auth.getSession()).data.session?.user;
      // the shelf is only read for the few it could be meant for
      if (!u || !isNewcomer(u, 0) || localStorage.getItem(key(u.id))) return;
      const shelf = await fetchLibrary(u.id);
      if (!alive || !isNewcomer(u, shelf.length)) return;
      const wait = () => {
        // after the opening animation, and never on top of another question
        if (sessionStorage.getItem('loaderPlayed') !== '1' || document.querySelector('[aria-modal=true]')) {
          timer = setTimeout(wait, 400);
          return;
        }
        offer();
        void wasOffered(u.id).catch(() => {});
      };
      timer = setTimeout(wait, 900);
    })().catch(() => {}); // no shelf, no offer: it comes with the next visit
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [onHome, offer]);
}
