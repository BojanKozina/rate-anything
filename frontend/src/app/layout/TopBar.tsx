import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { takeBackGone } from '@/features/addons/share';
import { useLocation, useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { Notification01Icon, Search01Icon } from '@hugeicons/core-free-icons';
import logo from '@/assets/loader/logo-mark-coral.svg';
import { MainTopNav, useDiscoverNewCount } from '@/components/MainTopNav';
import { cachedLibrary, libraryOwner, onLibraryChange } from '@/features/library/api';
import { lovedOf } from '@/features/library/love';
import { OPEN_LEAVE } from '@/features/left/data';
import type { LeaveAsk } from '@/features/left/data';
import { OPEN_TOUR } from '@/features/tour/steps';
import { useTourOffer } from '@/features/tour/useTourOffer';
import { useBadge } from '@/features/notifications/api';
import { Avatar } from '@/features/profile/parts';
import { supabase } from '@/lib/supabaseClient';
import { OPEN_SEARCH, setCovered } from './openAdd';
import type { OpenSearch } from './openAdd';

const SearchScreen = lazy(() => import('./SearchScreen'));
const Tour = lazy(() => import('@/features/tour/Tour'));
const TermsChanged = lazy(() => import('@/features/settings/TermsChanged').then(m => ({ default: m.TermsChanged })));
const LeaveSomething = lazy(() => import('@/features/left/LeaveDialog'));
const TitleMenu = lazy(() => import('@/features/library/TitleMenu'));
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

/** The one bar every signed-in screen shares: pages, search, notifications, profile. */
export default function TopBar() {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const [search, setSearch] = useState<OpenSearch | null>(null);
  const [leave, setLeave] = useState<{ n: number; ask: LeaveAsk } | null>(null);
  const left = useCallback(() => setLeave(null), []);
  /** Asked for from Settings, or offered with the welcome. The number starts it over. */
  const [tour, setTour] = useState<{ n: number; welcome: boolean } | null>(null);
  const tourOver = useCallback(() => setTour(null), []);
  const startTour = useCallback((welcome: boolean) => setTour(t => ({ n: (t?.n ?? 0) + 1, welcome })), []);
  useTourOffer(pathname === '/home', useCallback(() => startTour(true), [startTour]));
  const searchButton = useRef<HTMLButtonElement>(null);
  const badge = useBadge();
  const me = useMe();
  const [shelf, setShelf] = useState(() => ({ uid: libraryOwner(), count: lovedOf(cachedLibrary()).length }));
  // titles taken off an add-on shelf without internet: friends are told as soon as there is some
  useEffect(() => {
    void takeBackGone();
    window.addEventListener('online', takeBackGone);
    return () => window.removeEventListener('online', takeBackGone);
  }, []);
  useEffect(() => onLibraryChange(() => setShelf({ uid: libraryOwner(), count: lovedOf(cachedLibrary()).length })), []);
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

  useEffect(() => {
    const on = (e: Event) => {
      setNotes(false);
      setSearch((e as CustomEvent<OpenSearch | null>).detail);
    };
    const onLeave = (e: Event) => {
      setNotes(false);
      setLeave(l => ({ n: (l?.n ?? 0) + 1, ask: (e as CustomEvent<LeaveAsk>).detail }));
    };
    window.addEventListener(OPEN_SEARCH, on);
    const onTour = () => startTour(false);
    window.addEventListener(OPEN_LEAVE, onLeave);
    window.addEventListener(OPEN_TOUR, onTour);
    return () => {
      window.removeEventListener(OPEN_SEARCH, on);
      window.removeEventListener(OPEN_LEAVE, onLeave);
      window.removeEventListener(OPEN_TOUR, onTour);
    };
  }, [startTour]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable]')) return;
      // a question already on screen gets answered first
      if (document.querySelector('[aria-modal=true]')) return;
      e.preventDefault();
      setNotes(false);
      setSearch({ type: null, query: '' });
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);

  useEffect(() => {
    setCovered(!!search);
    return () => setCovered(false);
  }, [search]);

  const mine = me && pathname.toLowerCase() === `/@${me.username.toLowerCase()}`;

  return (
    <>
      <header
        className="@container relative z-40 h-(--bar-h) shrink-0 border-b border-white/9 bg-ground"
      >
        <div className="flex h-full items-center gap-4 pl-5.5 pr-6 @max-[800px]:gap-2 @max-[800px]:px-3">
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
            ref={searchButton}
            type="button"
            aria-label="Search"
            data-tour="search"
            aria-expanded={!!search}
            aria-keyshortcuts="/"
            onClick={() => setSearch({ type: null, query: '' })}
            className="flex h-10.5 cursor-pointer items-center gap-3 rounded-control bg-raised px-3.5 text-body font-semibold text-white/75 transition-colors hover:bg-overlay hover:text-white min-[1180px]:w-65"
          >
            <HugeiconsIcon icon={Search01Icon} size={18} strokeWidth={2.2} />
            <span className="@max-[800px]:hidden">Search</span>
            <kbd className="ml-auto hidden rounded-[4px] border border-white/25 px-1.5 font-sans text-micro min-[1180px]:block">/</kbd>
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
        </div>
      </header>

      {search && (
        <Suspense fallback={null}>
          <SearchScreen
            // asked for again while open, say with other words: start over
            key={`${search.type}:${search.query}:${search.love}`}
            start={search}
            onClose={() => {
              setSearch(null);
              // opened with / there is nothing else to hand focus back to
              requestAnimationFrame(() => document.activeElement === document.body && searchButton.current?.focus());
            }}
          />
        </Suspense>
      )}
      {tour && (
        <Suspense fallback={null}>
          <Tour key={tour.n} welcome={tour.welcome} onDone={tourOver} />
        </Suspense>
      )}
      {leave && (
        <Suspense fallback={null}>
          <LeaveSomething key={leave.n} ask={leave.ask} onDone={left} />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <TitleMenu />
        <TermsChanged />
      </Suspense>
      {notes && (
        <Suspense fallback={null}>
          <NotificationsPanel onClose={() => setNotes(false)} />
        </Suspense>
      )}
    </>
  );
}
