import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useOutletContext } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import PatternWaves from '@/components/PatternWaves';
import { Lock } from '@/components/icons';
import { useReducedMotion } from '@/components/motion';
import { useScrollMemory } from '@/components/scrollMemory';
import { openAdd } from '@/app/layout/openAdd';
import { cachedLibrary, errText, fetchLibrary, libraryOwner, onLibraryChange } from '@/features/library/api';
import type { LibraryItem, MediaType } from '@/features/library/api';
import CategoryPage from './CategoryPage';
import AppLoader from './AppLoader';
import { CATS, DISCOVER_AT, greeting, typeOf } from './homeData';
import { Banner } from './Banner';
import { QuickAdd, SectionHeading } from './cards';
import WidgetGrid from './widgets/WidgetGrid';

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
  const [page, setPage] = useState(landing);
  const [prev, setPrev] = useState(landing);
  const [dir, setDir] = useState(1);
  const [phase, setPhase] = useState<'idle' | 'start' | 'run'>('idle');
  const [username, setUsername] = useState(() => (libraryOwner() && lastUser === libraryOwner() ? lastUsername : ''));
  // Whose shelves are already in hand, so a remount knows who it is before the auth
  // round trip answers — everything cached for this page is stamped with the user id,
  // and an empty one matches none of it.
  const [uid, setUid] = useState(libraryOwner);
  // lives here, not in the grid: it also switches off the top bar and the arrow keys
  const [editing, setEditing] = useState(false);
  const setBarOff = useOutletContext<((off: boolean) => void) | null>();
  useEffect(() => {
    setBarOff?.(editing);
    return () => setBarOff?.(false);
  }, [editing, setBarOff]);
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

  const openSheet = (preset: MediaType | null = null) => openAdd(preset);

  return (
    <div className="relative h-full w-full overflow-hidden bg-ground text-white">
      {loading && (
        <AppLoader
          ready={shelvesReady}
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
                live={i === page && phase === 'idle'}
                onDiscover={() => navigate('/discover')}
                username={username}
                userId={uid}
                items={items}
                ready={shelvesReady}
                loadError={loadError}
                editing={editing}
                onEditing={setEditing}
                onAdd={openSheet}
              />
            ) : (
              <CategoryPage
                category={CATS[i - 1]}
                live={i === page && phase === 'idle'}
                items={items}
                ready={shelvesReady}
                loadError={loadError}
                onRetry={async () => { if (session.current) await reload(session.current); }}
                onAdd={() => openSheet(typeOf(CATS[i - 1]))}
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
  editing: boolean;
  onEditing: (editing: boolean) => void;
  onAdd: (preset?: MediaType | null) => void;
  onDiscover: () => void;
};

function HomeContent({
  live, username, userId, items, ready, loadError, editing, onEditing, onAdd, onDiscover
}: HomeProps & { live: boolean }) {
  // a warm start already holds the shelves; a cold one must not flash the welcome
  const known = ready || items.length > 0;
  const empty = known && items.length === 0;
  const unlocked = items.length >= DISCOVER_AT;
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
        className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin"
      >
        <div className="mx-auto flex max-w-[1320px] flex-col gap-7.5 px-8 pb-24 pt-9 min-[1180px]:px-10">

          {/* The greeting steps aside while editing: the toolbar needs the width,
              and a "Good evening" over a grid being rearranged is just noise. */}
          {!editing && <Banner />}
          {!editing && (
            <header className="py-3 text-center">
              <h1 className="break-words text-[min(64px,7.4cqw)] font-bold leading-[1.05] tracking-[-0.035em]">
                {greeting()}{username && `, ${username}`}
              </h1>
              <p className="mt-2.5 text-lead text-white/65">
                {!known
                  ? '\u00A0'
                  : empty
                    ? 'Let’s build your shelves.'
                    : items.some(i => i.status === 'in_progress')
                      ? `${items.filter(i => i.status === 'in_progress').length} in progress right now. What are we rating today?`
                      : unlocked
                        ? `${items.length} titles logged so far. What’s next?`
                        : 'Nice start. Keep going.'}
              </p>
            </header>
          )}

          {loadError && (
            <p className="rounded-panel border border-coral-soft/40 bg-coral-soft/10 p-4 text-body text-coral-soft">
              {loadError}
            </p>
          )}

          {/* Discover leads the page now, above the widgets. */}
          {!editing && known && (unlocked ? <DiscoverRow onOpen={onDiscover} /> : <DiscoverLocked count={items.length} />)}

          {/* Nothing on any shelf yet: ten empty widgets would be a dead end, so the
              three add tiles stay until there is something to count. */}
          {empty && !editing && (
            <section>
              <SectionHeading title="Start with something you loved" />
              <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
                {CATS.map(c => <QuickAdd key={c} category={c} onAdd={() => onAdd(typeOf(c))} />)}
              </div>
            </section>
          )}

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

function DiscoverRow({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full cursor-pointer items-center justify-between gap-8 rounded-panel border border-white/8 bg-panel px-8 py-4 text-left transition-colors hover:border-white/25"
    >
      <span className="min-w-0 flex-1 py-2">
        <span className="block text-[26px] font-bold tracking-[-0.015em]">Discover</span>
        <span className="mt-1 block max-w-105 text-body leading-snug text-white/65">
          Suggestions grown from what you’ve rated. Follow the threads to your next game, movie or book.
        </span>
      </span>
      <Threads />
      <span className="flex h-10 shrink-0 items-center rounded-control bg-coral px-5 text-meta font-bold text-ink-inverse transition-colors group-hover:bg-coral-hover">
        Explore
      </span>
    </button>
  );
}

function DiscoverLocked({ count }: { count: number }) {
  const left = Math.max(0, DISCOVER_AT - count);
  return (
    <div
      className="flex items-center justify-between gap-8 rounded-panel border-[1.5px] border-dashed border-white/16 bg-panel px-8 py-5"
    >
      <div className="min-w-0">
        <p className="flex items-center gap-2.5 text-title font-extrabold text-white/80">
          <Lock size={22} className="shrink-0 text-white/60" />
          Discover
        </p>
        <p className="mt-1 max-w-150 text-body leading-relaxed text-white/65">
          Add {left} more thing{left === 1 ? '' : 's'} to your shelves and we’ll start suggesting what to play, watch and read next.
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-section font-extrabold">{count} / {DISCOVER_AT}</p>
        <div className="mt-2 h-1.5 w-50 overflow-hidden rounded-full bg-white/12">
          <div
            className="h-full origin-left rounded-full bg-coral transition-transform duration-300"
            style={{ transform: `scaleX(${Math.min(1, count / DISCOVER_AT)})` }}
          />
        </div>
      </div>
    </div>
  );
}
