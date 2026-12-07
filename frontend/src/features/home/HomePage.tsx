import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import AppDock from '@/app/layout/AppDock';
import PatternWaves from '@/components/PatternWaves';
import { ChevronLeft, ChevronRight, Lock } from '@/components/icons';
import { useReducedMotion } from '@/components/motion';
import AddSheet from '@/features/library/AddSheet';
import { cachedLibrary, clearLibraryCache, errText, fetchLibrary, onLibraryChange } from '@/features/library/api';
import type { LibraryItem, MediaType } from '@/features/library/api';
import CategoryPage from './CategoryPage';
import AppLoader from './AppLoader';
import { CATEGORIES, CATS, DISCOVER_AT, greeting, typeOf } from './homeData';
import type { CategoryKey } from './homeData';
import { QuickAdd, Shelf, SectionHeading } from './cards';

const PAGES = ['Home', 'Games', 'Movies', 'Books'] as const;
const WIPE_MS = 700;
const EASE = 'cubic-bezier(.65,0,.35,1)';
const PILL =
  'z-10 cursor-pointer rounded-control border border-white/14 bg-raised/55 font-semibold backdrop-blur-[14px] transition-colors hover:bg-raised/80';

// sessionStorage, not module scope: navigating back far enough can reload the
// document, and the loader replaying mid-session was the bug. A fresh launch gets
// a fresh session and plays it; signing out clears the flag by hand.
const PLAYED = 'loaderPlayed';
let played = sessionStorage.getItem(PLAYED) === '1';
export default function HomePage() {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  // a details page sends you back to the tab you came from
  const landing = (useLocation().state as { page?: number } | null)?.page ?? 0;
  const [loading, setLoading] = useState(!played);
  const [revealed, setRevealed] = useState(played);
  const [shelvesReady, setShelvesReady] = useState(false);
  const [page, setPage] = useState(landing);
  const [prev, setPrev] = useState(landing);
  const [dir, setDir] = useState(1);
  const [phase, setPhase] = useState<'idle' | 'start' | 'run'>('idle');
  const [username, setUsername] = useState('');
  const [items, setItems] = useState<LibraryItem[]>(cachedLibrary());
  const [loadError, setLoadError] = useState('');
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1500);
  const [sheet, setSheet] = useState<{ open: boolean; preset: MediaType | null }>({ open: false, preset: null });

  const session = useRef('');

  const reload = useCallback(async (uid: string) => {
    try {
      setItems(await fetchLibrary(uid));
      setLoadError('');
    } catch (e) {
      setLoadError(errText(e, 'Could not load your shelves.'));
    } finally {
      setShelvesReady(true); // an error still releases the loader
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      if (!u) return setShelvesReady(true);
      session.current = u.id;
      setUsername(u.user_metadata?.username ?? u.email ?? '');
      reload(u.id);
    });
  }, [reload]);

  // a card writes its own shelf row, so the shelves have to re-sort around it
  useEffect(() => onLibraryChange(() => setItems(cachedLibrary())), []);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 1500);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  async function signOut() {
    played = false;
    sessionStorage.removeItem(PLAYED);
    clearLibraryCache();
    await supabase.auth.signOut();
    navigate('/');
  }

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
      if (sheet.open || el?.closest('input,textarea,[contenteditable],[role="menu"],[aria-expanded="true"]')) {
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

  const openSheet = (preset: MediaType | null = null) => setSheet({ open: true, preset });

  const arrow = (d: -1 | 1) => {
    const target = PAGES[(page + d + PAGES.length) % PAGES.length];
    return (
      <button
        type="button"
        onClick={() => step(d)}
        aria-label={`Go to ${target}`}
        className={`${PILL} absolute top-1/2 flex h-13 -translate-y-1/2 items-center gap-2 px-5 text-body ${d < 0 ? 'left-7' : 'right-7'}`}
      >
        {d < 0 && <ChevronLeft size={20} />}
        {!narrow && target}
        {d > 0 && <ChevronRight size={20} />}
      </button>
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-ground font-['Segoe_UI',system-ui,sans-serif] text-white">
      {loading && (
        <AppLoader
          ready={shelvesReady}
          onReveal={() => setRevealed(true)}
          onDone={() => { played = true; sessionStorage.setItem(PLAYED, '1'); setLoading(false); }}
        />
      )}
      <div className="absolute inset-0 isolate z-0">
        {revealed && PAGES.map((_, i) => (
          <div key={i} className="absolute inset-0" style={pageStyle(i)}>
            {i === 0 ? (
              <HomeContent
                live={i === page && phase === 'idle'}
                username={username}
                items={items}
                loadError={loadError}
                onOpen={c => goTo(CATS.indexOf(c) + 1, 1)}
                onAdd={openSheet}
              />
            ) : (
              <CategoryPage
                category={CATS[i - 1]}
                live={i === page && phase === 'idle'}
                items={items}
                loadError={loadError}
                onRetry={async () => { if (session.current) await reload(session.current); }}
                onAdd={() => openSheet(typeOf(CATS[i - 1]))}
              />
            )}
          </div>
        ))}
      </div>

      {arrow(-1)}
      {arrow(1)}

      <button type="button" onClick={signOut} className={`${PILL} absolute right-7 top-7 h-10 px-4 text-meta`}>
        Log out
      </button>

      <AddSheet
        open={sheet.open}
        preset={sheet.preset}
        library={items}
        onClose={() => setSheet({ open: false, preset: null })}
      />

      {/* Dock positions itself absolutely, so its wrapper must be full-size, not
          a zero-height box. pointer-events pass through everything but the dock. */}
      <div className="pointer-events-none absolute inset-0 z-40 [&>*]:pointer-events-auto">
        <AppDock
          onHome={() => {
            setSheet({ open: false, preset: null });
            goTo(0, -1);
          }}
          onAdd={() => (sheet.open ? setSheet({ open: false, preset: null }) : openSheet())}
          addOpen={sheet.open}
        />
      </div>
    </div>
  );
}

type HomeProps = {
  username: string;
  items: LibraryItem[];
  loadError: string;
  onOpen: (c: CategoryKey) => void;
  onAdd: (preset?: MediaType | null) => void;
};

function HomeContent({ live, username, items, loadError, onOpen, onAdd }: HomeProps & { live: boolean }) {
  const empty = items.length === 0;
  const unlocked = items.length >= DISCOVER_AT;
  // newest rating first. A row rated before rated_at existed has no stamp, so it
  // falls back to when it was finished and then to when it was shelved.
  const ratedKey = (i: LibraryItem) => i.ratedAt ?? i.finishedAt ?? i.addedAt;
  const rated = items
    .filter(i => i.rating > 0)
    .sort((a, b) => ratedKey(b).localeCompare(ratedKey(a)));
  const favourites = items.filter(i => i.favourited);

  return (
    <>
      <div className="absolute inset-0 overflow-hidden">
        <PatternWaves color="#5A96D7" backgroundColor="#0B0909" markSize={0.55} speed={0.3} cursorStrength={0.02} paused={!live} />
      </div>
      {/* the wave field is busy behind text, so the same scrim the category pages use */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, rgba(11,9,9,.55) 0%, rgba(11,9,9,.72) 45%, rgba(11,9,9,.94) 80%)' }}
      />

      <div className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-14 px-30 pb-40 pt-33">

          <header className="pt-9 text-center">
            <h1 className="text-display font-bold">
              {greeting()}{username && `, ${username}`}
            </h1>
            <p className="mt-3 text-lead text-white/70">
              {empty ? 'Let’s build your shelves.' : unlocked ? 'What are we rating today?' : 'Nice start. Keep going.'}
            </p>
          </header>

          {loadError && (
            <p className="rounded-panel border border-coral-soft/40 bg-coral-soft/10 p-4 text-body text-coral-soft">
              {loadError}
            </p>
          )}

          {unlocked ? <DiscoverRow /> : <DiscoverLocked count={items.length} />}

          <section>
            <SectionHeading title="Your shelves" />
            <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
              {CATS.map(c => {
                const cat = CATEGORIES[c];
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onOpen(c)}
                    className="flex h-45 cursor-pointer flex-col justify-end overflow-hidden rounded-panel border border-white/10 p-5 text-left transition-transform duration-200 motion-safe:hover:-translate-y-1"
                    style={{
                      background: `linear-gradient(160deg, color-mix(in oklab, ${cat.accent} 18%, transparent), var(--color-panel) 70%)`
                    }}
                  >
                    <span className="text-section font-extrabold">{cat.name}</span>
                    <span className="mt-2 text-body text-white/70">{cat.tagline}</span>
                    <span className="mt-3 inline-flex items-center gap-1 text-body font-semibold" style={{ color: cat.text }}>
                      Open<ChevronRight size={15} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {empty ? (
            <section>
              <SectionHeading title="Start with something you loved" />
              <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
                {CATS.map(c => <QuickAdd key={c} category={c} onAdd={() => onAdd(typeOf(c))} />)}
              </div>
            </section>
          ) : (
            <>
              {/* Shelf renders nothing for an empty list, so no guard is needed */}
              <Shelf title="Your favourites" items={favourites} />
              <Shelf title="Recently rated" items={rated} />
            </>
          )}
        </div>
      </div>
    </>
  );
}

function DiscoverRow() {
  return (
    <div
      className="flex min-h-42 items-center justify-between gap-8 rounded-panel border border-white/12 px-8.5 py-7.5 text-left shadow-panel"
      style={{
        background:
          'radial-gradient(45% 120% at 12% 30%, rgba(91,155,255,.30), transparent 70%), radial-gradient(40% 120% at 50% 110%, rgba(255,138,61,.26), transparent 70%), radial-gradient(45% 120% at 88% 20%, rgba(181,123,255,.32), transparent 70%), var(--color-panel)'
      }}
    >
      <span className="min-w-0">
        <span className="mt-1 block text-display font-extrabold">Discover</span>
        <span className="mt-1 block max-w-150 text-body leading-relaxed text-white/78">
          Suggestions grown from what you’ve rated. Follow the threads to your next game, film or book.
        </span>
      </span>
      <span className="flex h-11.5 shrink-0 items-center rounded-control bg-white px-6 text-body font-bold text-ink-inverse">
        <span className="inline-flex items-center gap-1">Explore<ChevronRight size={15} /></span>
      </span>
    </div>
  );
}

function DiscoverLocked({ count }: { count: number }) {
  const left = Math.max(0, DISCOVER_AT - count);
  return (
    <div
      className="flex min-h-42 items-center justify-between gap-8 rounded-panel border-[1.5px] border-dashed border-white/16 px-8.5 py-7.5"
      style={{
        background:
          'radial-gradient(45% 120% at 12% 30%, rgba(91,155,255,.12), transparent 70%), radial-gradient(45% 120% at 88% 20%, rgba(181,123,255,.13), transparent 70%), var(--color-panel)'
      }}
    >
      <div className="min-w-0">
        <p className="flex items-center gap-2.5 text-display font-extrabold text-white/75">
          <Lock size={22} className="shrink-0 text-white/45" />
          Discover
        </p>
        <p className="mt-1 max-w-150 text-body leading-relaxed text-white/55">
          Add {left} more thing{left === 1 ? '' : 's'} to your shelves and we’ll start suggesting what to play, watch and read next.
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-section font-extrabold">{count} / {DISCOVER_AT}</p>
        <div className="mt-2 h-1.5 w-50 overflow-hidden rounded-full bg-white/12">
          <div className="h-full rounded-full bg-coral transition-[width] duration-300" style={{ width: `${(count / DISCOVER_AT) * 100}%` }} />
        </div>
      </div>
    </div>
  );
}
