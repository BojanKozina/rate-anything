import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import PatternWaves from '@/components/PatternWaves';
import { keyTaken } from '@/components/overlay';
import { useReducedMotion } from '@/components/motion';
import { useScrollMemory } from '@/components/scrollMemory';
import { openAdd, useCovered } from '@/app/layout/openAdd';
import { cachedLibrary, errText, fetchLibrary, libraryOwner, onLibraryChange } from '@/features/library/api';
import type { LibraryItem } from '@/features/library/api';
import CategoryPage from './CategoryPage';
import AppLoader from './AppLoader';
import { whenSettled } from './settled';
import { fetchFriendFeed, loadLayout } from './widgets/data';
import { lovedOf } from '@/features/library/love';
import { CATS, DISCOVER_AT, greeting, typeOf } from './homeData';
import { Banner } from './Banner';
import WidgetGrid from './widgets/WidgetGrid';
import { NO_MENU, opensWith } from '@/features/library/menuTag';

const PAGES = ['Home', 'Games', 'Movies', 'Books'] as const;
const WIPE_MS = 700;
const EASE = 'cubic-bezier(.65,0,.35,1)';

// sessionStorage, not module scope: navigating back far enough can reload the
// document, and the loader must not replay mid-session. Signing out clears it.
const PLAYED = 'loaderPlayed';
const played = () => sessionStorage.getItem(PLAYED) === '1';
let lastUser = '';
let lastUsername = '';
export default function HomePage() {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  // a details page sends you back to the tab you came from
  const landing = (useLocation().state as { page?: number } | null)?.page ?? 0;
  const [loading, setLoading] = useState(!played());
  const [revealed, setRevealed] = useState(played());
  const [shelvesReady, setShelvesReady] = useState(false);
  const [settled, setSettled] = useState(false);
  useEffect(() => (loading && revealed ? whenSettled(() => setSettled(true)) : undefined), [loading, revealed]);
  const [page, setPage] = useState(landing);
  const [prev, setPrev] = useState(landing);
  const [dir, setDir] = useState(1);
  const [phase, setPhase] = useState<'idle' | 'start' | 'run'>('idle');
  const [username, setUsername] = useState(() => (libraryOwner() && lastUser === libraryOwner() ? lastUsername : ''));
  // Whose shelves are already in hand, so a remount knows who it is before the auth
  // round trip answers — everything cached for this page is stamped with the user id,
  // and an empty one matches none of it.
  const [uid, setUid] = useState(libraryOwner);
  // lives here, not in the grid: it also switches off the arrow keys
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState<LibraryItem[]>(cachedLibrary());
  const [loadError, setLoadError] = useState('');

  const session = useRef('');

  const reload = useCallback(async (uid: string) => {
    try {
      const next = await fetchLibrary(uid);
      setItems(prev => (prev === next ? prev : next));
      setLoadError(prev => (prev ? '' : prev));
    } catch (e) {
      setLoadError(errText(e, 'Could not load your shelves.'));
    } finally {
      setShelvesReady(true); // an error still releases the loader
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const loadName = (userId: string) => {
      void supabase
        .from('profiles')
        .select('username')
        .eq('id', userId)
        .maybeSingle<{ username: string }>()
        .then(({ data }) => {
          if (!alive || !data?.username) return;
          lastUser = userId;
          lastUsername = data.username;
          setUsername(prev => (prev === data.username ? prev : data.username));
        });
    };

    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      if (!u) return setShelvesReady(true);
      session.current = u.id;
      setUid(prev => (prev === u.id ? prev : u.id));
      const fallbackName = lastUser === u.id && lastUsername ? lastUsername : (u.user_metadata?.username ?? u.email ?? '');
      if (fallbackName) {
        lastUser = u.id;
        lastUsername = fallbackName;
        setUsername(prev => (prev === fallbackName ? prev : fallbackName));
      }
      loadName(u.id);
      reload(u.id);
      // asked during the opening animation, so the widgets find the answers; the grid reports a failure itself
      if (!played()) void Promise.allSettled([loadLayout(u.id), fetchFriendFeed(u.id)]);
    });

    const onProfile = () => {
      if (session.current) loadName(session.current);
    };
    window.addEventListener('ra-friends-changed', onProfile);
    return () => {
      alive = false;
      window.removeEventListener('ra-friends-changed', onProfile);
    };
  }, [reload]);

  // a card writes its own shelf row, so the shelves have to re-sort around it
  useEffect(() => onLibraryChange(() => setItems(cachedLibrary())), []);


  const busy = useRef(false);
  function goTo(next: number, direction: number) {
    if (busy.current || next === page) return;
    busy.current = true;
    setEditing(false);
    setPrev(page);
    setDir(direction);
    setPage(next);
    setPhase('start');
    // Stamp the shelf you are on into THIS history entry. Back from a game pops to
    // this entry, so the state has to live here — putting it on the game's entry
    // (where the forward navigate would place it) is never read on the way back.
    navigate('/home', { replace: true, state: { page: next } });
  }
  const step = (d: number) => goTo((page + d + PAGES.length) % PAGES.length, d);

  // The top bar asks for a tab through the history entry. Only while idle: a press
  // mid-wipe is picked up when that wipe ends.
  useEffect(() => {
    if (phase === 'idle' && landing !== page) goTo(landing, landing > page ? 1 : -1);
  }, [landing, phase]); // eslint-disable-line react-hooks/exhaustive-deps -- page only changes with these

  // the mask has to be painted in its start position for one frame before it animates
  useEffect(() => {
    if (phase !== 'start') return;
    const t = setTimeout(() => setPhase('run'), 40);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'run') return;
    const t = setTimeout(() => {
      setPhase('idle');
      busy.current = false;
    }, WIPE_MS);
    return () => clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // arrows belong to whatever has focus first: a caret in a search box, or an
      // open menu. Only a bare page gets to page.
      const el = e.target as HTMLElement | null;
      if (keyTaken(e)) return;
      // while the home is being rearranged the arrows move a tile, not the page
      if (editing || el?.closest('input,textarea,[contenteditable],[role="menu"],[aria-expanded="true"]')) {
        return;
      }
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const covered = useCovered();

  function pageStyle(i: number): React.CSSProperties {
    const moving = phase !== 'idle';
    if (!moving) return i === page ? { zIndex: 3 } : { visibility: 'hidden' };
    if (i !== page && i !== prev) return { visibility: 'hidden' };

    const run = phase === 'run';
    // Reduced motion keeps the change legible without sweeping the viewport: the
    // incoming page fades up in place, no mask, no translate, no scale.
    if (reduced) {
      const fade = { transition: run ? 'opacity 160ms linear' : 'none' };
      return i === page
        ? { zIndex: 3, opacity: run ? 1 : 0, ...fade }
        : { zIndex: 2, opacity: run ? 0 : 1, ...fade };
    }
    if (i === page) {
      // A nearly hard edge: both pages share a layout, so a wide fade shows two of everything.
      const mask = `linear-gradient(${dir > 0 ? 270 : 90}deg, #000 49.5%, transparent 50.5%)`;
      const pos = run ? (dir > 0 ? '100% 0' : '0% 0') : dir > 0 ? '0% 0' : '100% 0';
      return {
        zIndex: 3,
        maskImage: mask, WebkitMaskImage: mask,
        maskSize: '204% 100%', WebkitMaskSize: '204% 100%',
        maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat',
        maskPosition: pos, WebkitMaskPosition: pos,
        transform: run ? 'none' : `translateX(${dir > 0 ? 5 : -5}%)`,
        transition: run
          ? `mask-position ${WIPE_MS}ms ${EASE}, -webkit-mask-position ${WIPE_MS}ms ${EASE}, transform ${WIPE_MS}ms ${EASE}`
          : 'none'
      };
    }
    return {
      zIndex: 2,
      transform: run ? `translateX(${dir > 0 ? -5 : 5}%) scale(0.97)` : 'none',
      transition: run ? `transform ${WIPE_MS}ms ${EASE}` : 'none'
    };
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-ground text-white">
      {loading && (
        <AppLoader
          ready={shelvesReady}
          settled={settled}
          onReveal={() => setRevealed(true)}
          onDone={() => { sessionStorage.setItem(PLAYED, '1'); setLoading(false); }}
        />
      )}
      <div className="absolute inset-0 isolate z-0">
        {revealed && PAGES.map((_, i) => (i === page || (phase !== 'idle' && i === prev)) && (
          // only the visible page (plus the outgoing one mid-wipe) stays mounted, so offscreen WebGL backgrounds dispose
          // solid, or the page being left shows through the one coming in
          <div key={i} className="absolute inset-0 bg-ground" style={pageStyle(i)}>
            {i === 0 ? (
              <HomeContent
                live={i === page && phase === 'idle' && !covered && !loading}
                onDiscover={() => navigate('/discover')}
                username={username}
                userId={uid}
                items={items}
                ready={shelvesReady}
                loadError={loadError}
                onRetry={async () => { if (session.current) await reload(session.current); }}
                editing={editing}
                onEditing={setEditing}
              />
            ) : (
              <CategoryPage
                category={CATS[i - 1]}
                live={i === page && phase === 'idle' && !covered && !loading}
                items={items}
                ready={shelvesReady}
                loadError={loadError}
                onRetry={async () => { if (session.current) await reload(session.current); }}
                onAdd={() => openAdd(typeOf(CATS[i - 1]))}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

type HomeProps = {
  username: string;
  userId: string;
  items: LibraryItem[];
  /** The shelves have answered. Before that, no items means "not known yet", not empty. */
  ready: boolean;
  loadError: string;
  onRetry: () => Promise<void>;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  onDiscover: () => void;
};

function HomeContent({
  live, username, userId, items, ready, loadError, onRetry, editing, onEditing, onDiscover
}: HomeProps & { live: boolean }) {
  // a warm start already holds the shelves; a cold one must not flash the welcome
  const known = ready || items.length > 0;
  const [retrying, setRetrying] = useState(false);
  const unlocked = lovedOf(items).length >= DISCOVER_AT;
  // the home scrolls in here, not in the app shell, so this is the box to put back
  const scroller = useScrollMemory<HTMLDivElement>('home');

  return (
    <>
      <div className="absolute inset-0 overflow-hidden">
        <PatternWaves color="#5A96D7" backgroundColor="#0D0B0C" markSize={0.55} speed={0.3} interactive={false} paused={!live} />
      </div>
      {/* the wave field is busy behind text, so the same scrim the category pages use */}
      <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(13,11,12,.55) 0%, rgba(13,11,12,.72) 45%, rgba(13,11,12,.94) 80%)' }} />

      <div
        ref={scroller}
        {...opensWith({ page: 0 })}
        {...(editing && NO_MENU)}
        className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin"
      >
        <div className="mx-auto flex max-w-[1320px] flex-col gap-7.5 px-8 pb-24 pt-9 min-[1180px]:px-10 [@media(max-height:700px)]:gap-4 [@media(max-height:700px)]:pt-4">

          <Banner />
          <header className="py-3 text-center [@media(max-height:700px)]:py-0">
            <h1 className="break-words text-[min(78px,6.6cqw)] font-bold leading-[1.05] tracking-[-0.035em]">
              {greeting()}{username && `, ${username}`}
            </h1>
            <p className="mt-2.5 text-lead text-white/65">
              {!known
                ? '\u00A0'
                : items.length
                  ? `${items.length} ${items.length === 1 ? 'title' : 'titles'} logged so far. What’s next?`
                  : 'Nothing logged yet. What did you finish last?'}
            </p>
            {known && !loadError && !items.length && (
              <button type="button" onClick={() => openAdd()} className="mt-4 h-10 cursor-pointer rounded-control bg-coral px-5 text-[14px] font-bold text-ink-inverse transition-colors hover:bg-coral-hover">
                Log your first title
              </button>
            )}
          </header>

          {loadError && (
            <div role="alert" className="flex items-center gap-4 rounded-panel border border-coral-soft/40 bg-coral-soft/10 p-4 text-body text-coral-soft">
              <span className="flex-1">{loadError}</span>
              <button type="button" disabled={retrying} onClick={() => { setRetrying(true); void onRetry().finally(() => setRetrying(false)); }}
                      className="cursor-pointer font-bold text-ink hover:underline disabled:cursor-default disabled:opacity-50">
                {retrying ? 'Retrying…' : 'Try again'}
              </button>
            </div>
          )}

          {/* Discover leads the page now, above the widgets. */}
          {known && <DiscoverRow locked={!unlocked} quiet={!items.length} onOpen={onDiscover} />}

          {userId && (
            <WidgetGrid items={items} userId={userId} editing={editing} onEditing={onEditing} />
          )}
        </div>
      </div>
    </>
  );
}

/** Three threads, one per medium, running into one point. */
const Threads = () => (
  <svg viewBox="0 0 380 100" fill="none" strokeWidth={1.75} aria-hidden className="hidden h-25 w-95 shrink-0 min-[1100px]:block">
    <path d="M78 9c50 26 100 32 150 14s85-10 140 22" pathLength={1} className="thread" stroke="var(--color-games)" />
    <path d="M8 55c70-10 140-18 200-6 60 10 100 10 160-4" pathLength={1} className="thread" stroke="var(--color-movies)" />
    <path d="M98 91c30-26 70-22 120-12s110 0 150-34" pathLength={1} className="thread" stroke="var(--color-books)" />
    {[[78, 9, 'games'], [228, 23, 'games'], [8, 55, 'movies'], [208, 49, 'movies'], [98, 91, 'books'], [218, 79, 'books']].map(([x, y, c], i) => (
      <circle key={i} cx={x} cy={y} r={i % 2 ? 4 : 5} fill={`var(--color-${c})`} />
    ))}
    <circle cx={368} cy={45} r={6} fill="var(--color-coral)" />
  </svg>
);

/** In a low window it is one line, so the first widgets are in view under it. */
function DiscoverRow({ locked, quiet, onOpen }: { locked: boolean; /** Something else on the page is the main action. */ quiet: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full cursor-pointer items-center justify-between gap-8 rounded-panel border border-white/8 bg-panel px-8 py-4 text-left [@media(max-height:700px)]:px-5 [@media(max-height:700px)]:py-0 transition-colors hover:border-white/25"
    >
      <span className="min-w-0 flex-1 py-2 [@media(max-height:700px)]:flex [@media(max-height:700px)]:items-baseline [@media(max-height:700px)]:gap-4">
        <span className="block text-[26px] font-bold tracking-[-0.015em] [@media(max-height:700px)]:text-[20px]">Discover</span>
        <span className="mt-1 block max-w-105 text-body leading-snug text-white/65 [@media(max-height:700px)]:min-w-0 [@media(max-height:700px)]:max-w-none [@media(max-height:700px)]:truncate">
          {locked
            ? 'Pick three things you love and this turns into a map of what to play, watch and read next.'
            : 'Suggestions grown from what you’ve rated. Follow the threads to your next game, movie or book.'}
        </span>
      </span>
      <span className="contents [@media(max-height:700px)]:hidden"><Threads /></span>
      <span className={`flex h-10 shrink-0 items-center rounded-control px-5 text-meta font-bold transition-colors [@media(max-height:700px)]:h-8 [@media(max-height:700px)]:px-4 ${quiet ? 'border border-ink/20 group-hover:border-ink/50' : 'bg-coral text-ink-inverse group-hover:bg-coral-hover'}`}>
        {locked ? 'Unlock' : 'Explore'}
      </span>
    </button>
  );
}
