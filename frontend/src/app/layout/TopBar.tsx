import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { Notification01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import logo from '@/assets/loader/logo-mark-coral.svg';
import { MainTopNav, useDiscoverNewCount } from '@/components/MainTopNav';
import { cachedLibrary, libraryOwner, onLibraryChange } from '@/features/library/api';
import { useBadge } from '@/features/notifications/api';
import { Avatar } from '@/features/profile/parts';
import { supabase } from '@/lib/supabaseClient';
import LiquidAdd from './LiquidAdd';

const NotificationsPanel = lazy(() => import('@/features/notifications/NotificationsPage'));

type Me = { username: string; profile_image_url: string | null; avatar_color: string | null };

/** Who is signed in, for the avatar. Asked again when the profile is edited. */
function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let alive = true;
    const ask = async () => {
      const uid = (await supabase.auth.getSession()).data.session?.user.id;
      if (!uid) return;
      const { data } = await supabase
        .from('profiles')
        .select('username, profile_image_url, avatar_color')
        .eq('id', uid)
        .maybeSingle<Me>();
      if (alive && data) setMe(data);
    };
    const refresh = () => void ask().catch(() => {}); // no name yet just means no letter yet
    refresh();
    window.addEventListener('ra-friends-changed', refresh);
    return () => {
      alive = false;
      window.removeEventListener('ra-friends-changed', refresh);
    };
  }, []);
  return me;
}

/** The one bar every signed-in screen shares: pages, add, notifications, profile. */
export default function TopBar({ inert }: { inert: boolean }) {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const plus = useRef<HTMLSpanElement>(null);
  const toggle = useRef<(() => void) | null>(null);
  const [adding, setAdding] = useState(false);
  const [covered, setCovered] = useState(false);
  const badge = useBadge();
  const me = useMe();
  const [shelf, setShelf] = useState(() => ({ uid: libraryOwner(), count: cachedLibrary().length }));
  useEffect(() => onLibraryChange(() => setShelf({ uid: libraryOwner(), count: cachedLibrary().length })), []);
  const unseen = useDiscoverNewCount(shelf.uid, shelf.count, pathname === '/discover');

  // the bell opens a panel over this screen; /notifications lands on home with it open
  const [notes, setNotes] = useState(false);
  const landed = !!(state as { notes?: boolean } | null)?.notes;
  useEffect(() => {
    if (!landed) return;
    setNotes(true);
    // read once: left in the history entry, a reload of this screen would reopen it
    const h = window.history.state as { usr?: { notes?: boolean } } | null;
    if (!h?.usr?.notes) return;
    const { notes: _, ...usr } = h.usr;
    window.history.replaceState({ ...h, usr }, '');
  }, [landed]);

  const mine = me && pathname.toLowerCase() === `/@${me.username.toLowerCase()}`;

  return (
    <>
      <header
        // inert, not just dimmed: while the home is rearranged nothing here may take a click or focus
        inert={inert}
        className={`relative z-40 flex h-(--bar-h) shrink-0 items-center gap-4 border-b border-white/9 bg-ground pl-5.5 pr-6 transition-opacity duration-200 ${inert ? 'opacity-35' : ''}`}
      >
        <button
          type="button"
          aria-label="RateAnything, home"
          onClick={() => navigate('/home', { state: { page: 0 }, replace: pathname === '/home' })}
          className="shrink-0 cursor-pointer rounded-control"
        >
          <img src={logo} alt="" className="h-8 w-7" />
        </button>

        <MainTopNav unseenDiscover={unseen} />

        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            aria-label="Add something"
            aria-expanded={adding}
            title="Add something"
            onClick={() => toggle.current?.()}
            className="cursor-pointer rounded-control"
          >
            {/* while the picker is up, LiquidAdd draws the + in its place */}
            <span
              ref={plus}
              className="flex h-10 w-11 items-center justify-center rounded-control bg-coral text-ink-inverse transition-colors hover:bg-coral-hover"
              style={{ opacity: covered ? 0 : 1 }}
            >
              <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={2.6} />
            </span>
          </button>

          <button
            type="button"
            aria-label={badge ? `Notifications, ${badge} unread` : 'Notifications'}
            aria-expanded={notes}
            title="Notifications"
            onClick={() => setNotes(o => !o)}
            className={`relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-control transition-colors hover:bg-white/8 hover:text-white ${notes ? 'bg-white/8 text-white' : 'text-white/70'}`}
          >
            <HugeiconsIcon icon={Notification01Icon} size={22} strokeWidth={1.9} />
            {badge > 0 && (
              <span className="absolute right-0 top-0 flex h-4.5 min-w-4.5 items-center justify-center rounded-full border-2 border-ground bg-coral px-1 text-micro font-extrabold leading-none text-ink-inverse tabular-nums">
                {badge > 99 ? '99+' : badge}
              </span>
            )}
          </button>

          <button
            type="button"
            aria-label="Your profile"
            aria-current={mine ? 'page' : undefined}
            title="Your profile"
            onClick={() => navigate('/profile')}
            className={`ml-1 flex h-9.5 w-9.5 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-raised ${mine ? 'ring-2 ring-white/70 ring-offset-2 ring-offset-ground' : ''}`}
          >
            {me && <Avatar name={me.username} photo={me.profile_image_url} colour={me.avatar_color} size={38} />}
          </button>
        </div>
      </header>

      <LiquidAdd
        anchor={() => plus.current}
        toggle={toggle}
        onPhase={p => setAdding(p !== 'closed')}
        onCovered={setCovered}
      />
      {notes && (
        <Suspense fallback={null}>
          <NotificationsPanel onClose={() => setNotes(false)} />
        </Suspense>
      )}
    </>
  );
}
