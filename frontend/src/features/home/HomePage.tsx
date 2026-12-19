import { useBadge } from '@/features/notifications/api';
import { MainTopNav, useDiscoverNewCount } from '@/components/MainTopNav';
import type { TopNavTab } from '@/components/MainTopNav';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import AppDock from '@/app/layout/AppDock';
import PatternWaves from '@/components/PatternWaves';
import { ChevronLeft, ChevronRight, Lock } from '@/components/icons';
import { useReducedMotion } from '@/components/motion';
import { useScrollMemory } from '@/components/scrollMemory';
import { openAdd } from '@/app/layout/LiquidAdd';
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
const PILL =
  'z-10 cursor-pointer rounded-control border border-white/14 bg-raised/55 font-semibold backdrop-blur-[14px] transition-colors hover:bg-raised/80';

// sessionStorage, not module scope: navigating back far enough can reload the
// document, and the loader must not replay mid-session. Signing out clears it.
const PLAYED = 'loaderPlayed';
const played = () => sessionStorage.getItem(PLAYED) === '1';
let lastUser = '';
let lastUsername = '';
export default function HomePage() {
  const navigate = useNavigate();
  const badge = useBadge();
  const reduced = useReducedMotion();
  // a details page sends you back to the tab you came from
  const landing = (useLocation().state as { page?: number } | null)?.page ?? 0;
  const [loading, setLoading] = useState(!played());
  const [revealed, setRevealed] = useState(played());
  const [shelvesReady, setShelvesReady] = useState(false);
  const [page, setPage] = useState(landing);
  const [prev, setPrev] = useState(landing);
  /**
   * Which of the four pages have been mounted. Each owns a WebGL background, so a
   * page mounts when it is first shown and stays mounted after, rather than all
   * four compiling shaders on every arrival.
   */
  const [seen, setSeen] = useState<ReadonlySet<number>>(() => new Set([landing]));
  const [dir, setDir] = useState(1);
  const [phase, setPhase] = useState<'idle' | 'start' | 'run'>('idle');
  const [username, setUsername] = useState(() => (libraryOwner() && lastUser === libraryOwner() ? lastUsername : ''));
  // Whose shelves are already in hand, so a remount knows who it is before the auth
  // round trip answers — everything cached for this page is stamped with the user id,
  // and an empty one matches none of it.
  const [uid, setUid] = useState(libraryOwner);
  // lives here, not in the grid: it also hides the dock and the page arrows
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState<LibraryItem[]>(cachedLibrary());
  const [loadError, setLoadError] = useState('');
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1500);
  const unseenDiscover = useDiscoverNewCount(uid, items.length, false);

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

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 1500);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const busy = useRef(false);
  function goTo(next: number, direction: number) {
    if (busy.current || next === page) return;
    busy.current = true;
    setSeen(s => (s.has(next) ? s : new Set(s).add(next)));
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
      const mask = `linear-gradient(${dir > 0 ? 270 : 90}deg, #000 40%, transparent 60%)`;
      const pos = run ? (dir > 0 ? '100% 0' : '0% 0') : dir > 0 ? '0% 0' : '100% 0';
      return {
        zIndex: 3,
        maskImage: mask, WebkitMaskImage: mask,
        maskSize: '300% 100%', WebkitMaskSize: '300% 100%',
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

  const arrow = (d: -1 | 1) => {
    const target = PAGES[(page + d + PAGES.length) % PAGES.length];
    // the destination's own tint, so the button already looks like where it goes
    const tint = target === 'Home' ? 'var(--color-coral-soft)' : `var(--color-${target.toLowerCase()}-tint)`;
    return (
      <button
        type="button"
        onClick={() => step(d)}
        aria-label={`Go to ${target}`}
        style={{ '--tint': tint } as React.CSSProperties}
        className={`${PILL} group absolute top-1/2 flex h-13 -translate-y-1/2 items-center gap-2.5 overflow-hidden px-5 text-body hover:border-[color-mix(in_oklab,var(--tint)_45%,transparent)] hover:bg-[color-mix(in_oklab,var(--tint)_12%,var(--color-raised))] focus-visible:border-[var(--tint)] ${d < 0 ? 'left-7 flex-row' : 'right-7 flex-row-reverse'}`}
      >
        <span
          className={`transition-transform duration-200 ease-out motion-reduce:transition-none ${d < 0 ? 'group-hover:-translate-x-1' : 'group-hover:translate-x-1'}`}
          style={{ color: 'var(--tint)' }}
        >
          {d < 0 ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
        </span>
        {!narrow && <span>{target}</span>}
        <span aria-hidden className="pointer-events-none absolute inset-y-2.5 w-[3px] rounded-full" style={{ background: 'var(--tint)', [d < 0 ? 'right' : 'left']: 0 }} />
      </button>
    );
  };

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
        {revealed && PAGES.map((_, i) => seen.has(i) && (
          <div key={i} className="absolute inset-0" style={pageStyle(i)}>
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

      {/* Top center page tabs (Home · Games · Movies · Books · Discover) */}
      {revealed && !loading && !editing && (
        <div className="pointer-events-none absolute inset-x-0 top-3.5 z-30 flex justify-center">
          <div className="pointer-events-auto">
            <MainTopNav
              active={(['home', 'games', 'movies', 'books'] as const)[page] as TopNavTab}
              unseenDiscover={unseenDiscover}
              onSelectHomeTab={next => goTo(next, next > page ? 1 : -1)}
            />
          </div>
        </div>
      )}

      {/* Paging away mid-rearrange would strand the edit; the dock goes with them. */}
      {!editing && arrow(-1)}
      {!editing && arrow(1)}


      {/* Dock positions itself absolutely, so its wrapper must be full-size, not
          a zero-height box. pointer-events pass through everything but the dock.
          While editing it slides out of the way: the add button takes the bottom
          centre, and the dock is inert rather than merely invisible. */}
      {/* inert, not aria-hidden: it hides the dock from screen readers, takes it out
          of the tab order AND moves focus out of it. aria-hidden did the first only,
          so tabbing to the dock and then starting a rearrange left focus on a button
          nobody could see. */}
      <div
        inert={editing}
        className={`pointer-events-none absolute inset-0 z-40 transition-[transform,opacity] duration-400 ease-[cubic-bezier(.2,.8,.2,1)] ${
          editing ? 'translate-y-35 opacity-0' : '[&>*]:pointer-events-auto'
        }`}
      >
        <AppDock
          onHome={() => goTo(0, -1)}
          onProfile={() => navigate('/profile')}
          notifications={badge}
          here="home"
        />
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
        <PatternWaves color="#5A96D7" backgroundColor="#0B0909" markSize={0.55} speed={0.3} interactive={false} paused={!live} />
      </div>
      {/* the wave field is busy behind text, so the same scrim the category pages use */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, rgba(11,9,9,.55) 0%, rgba(11,9,9,.72) 45%, rgba(11,9,9,.94) 80%)' }}
      />

      <div
        ref={scroller}
        className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin"
      >
        <div className="mx-auto flex max-w-[1480px] flex-col gap-10 px-30 pb-40 pt-20">

          {/* The greeting steps aside while editing: the toolbar needs the width,
              and a "Good evening" over a grid being rearranged is just noise. */}
          {!editing && <Banner />}
          {!editing && (
            <header className="text-center">
              <h1 className="text-hero font-extrabold tracking-tight">
                {greeting()}{username && `, ${username}`}
              </h1>
              <p className="mt-3 text-lead text-white/75">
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

function DiscoverRow({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full cursor-pointer items-center justify-between gap-8 rounded-panel border border-white/12 bg-panel px-8 py-5 text-left transition-colors hover:border-coral/70"
    >
      <span className="min-w-0">
        <span className="block text-title font-extrabold text-white transition-colors group-hover:text-coral">
          Discover
        </span>
        <span className="mt-1 block max-w-150 text-body leading-relaxed text-white/78">
          Suggestions grown from what you’ve rated. Follow the threads to your next game, film or book.
        </span>
      </span>
      <span className="shrink-0 rounded-control bg-coral px-4 py-2 text-meta font-bold text-ink-inverse transition-colors group-hover:bg-coral-hover">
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
