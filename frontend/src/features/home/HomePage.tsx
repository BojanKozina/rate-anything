import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import AppDock from '@/app/layout/AppDock';
import PatternWaves from '@/components/PatternWaves';
import AddSheet from '@/features/library/AddSheet';
import { cachedLibrary, clearLibraryCache, errText, fetchLibrary } from '@/features/library/api';
import type { LibraryItem, MediaType } from '@/features/library/api';
import CategoryPage from './CategoryPage';
import AppLoader from './AppLoader';
import { CATEGORIES, CATS, DISCOVER_AT, greeting, typeOf } from './homeData';
import type { CategoryKey } from './homeData';
import { QuickAdd, Shelf, SectionHeading, log } from './cards';

const PAGES = ['Home', 'Games', 'Movies', 'Books'] as const;
const WIPE_MS = 700;
const EASE = 'cubic-bezier(.65,0,.35,1)';
const PILL =
  'z-10 cursor-pointer rounded-[4px] border border-white/14 bg-[#0A080A]/55 font-semibold backdrop-blur-[14px] transition-colors hover:bg-[#282022]/80';

// Module scope so navigating to a details page and back does not replay the
// loader; a reload (i.e. a real boot) resets it, and so does signing out.
let played = false;
export default function HomePage() {
  const navigate = useNavigate();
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
      setUsername(u.user_metadata?.username ?? u.email ?? '');
      reload(u.id);
    });
  }, [reload]);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 1500);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  async function signOut() {
    played = false;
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
      if (sheet.open) return;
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
        className={`${PILL} absolute top-1/2 flex h-13 -translate-y-1/2 items-center gap-2 px-5 text-[14px] ${d < 0 ? 'left-7' : 'right-7'}`}
      >
        {d < 0 && <span className="text-[20px] leading-none">‹</span>}
        {!narrow && target}
        {d > 0 && <span className="text-[20px] leading-none">›</span>}
      </button>
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#060608] font-['Segoe_UI',system-ui,sans-serif] text-white">
      {loading && (
        <AppLoader
          ready={shelvesReady}
          onReveal={() => setRevealed(true)}
          onDone={() => { played = true; setLoading(false); }}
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
                onAdd={() => openSheet(typeOf(CATS[i - 1]))}
              />
            )}
          </div>
        ))}
      </div>

      {arrow(-1)}
      {arrow(1)}

      <button type="button" onClick={signOut} className={`${PILL} absolute right-7 top-7 h-10 px-4 text-[13px]`}>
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
  const rated = items.filter(i => i.rating > 0);

  return (
    <>
      <div className="absolute inset-0 overflow-hidden">
        <PatternWaves color="#5A96D7" backgroundColor="#0A0A10" markSize={0.55} speed={0.3} cursorStrength={0.02} paused={!live} />
      </div>
      {/* the wave field is busy behind text, so the same scrim the category pages use */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, rgba(8,8,11,0) 0%, rgba(8,8,11,.35) 45%, rgba(8,8,11,.92) 80%)' }}
      />

      <div className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-14 px-30 pb-40 pt-33">

          <header className="pt-9 text-center">
            <h1 className="text-[56px] font-bold tracking-[-0.02em]">
              {greeting()}{username && `, ${username}`}
            </h1>
            <p className="mt-3 text-[17px] text-white/70">
              {empty ? 'Let’s build your shelves.' : unlocked ? 'What are we rating today?' : 'Nice start. Keep going.'}
            </p>
          </header>

          {loadError && (
            <p className="rounded-xl border border-[#FF8A8A]/40 bg-[#FF8A8A]/10 p-4 text-[14px] text-[#FF8A8A]">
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
                    className="flex h-45 cursor-pointer flex-col justify-end overflow-hidden rounded-[14px] border border-white/10 p-5 text-left transition-transform duration-200 hover:-translate-y-1"
                    style={{ background: `linear-gradient(160deg, ${cat.accent}2E, #0F0C12 70%)` }}
                  >
                    <span className="text-[34px] font-extrabold leading-none">{cat.name}</span>
                    <span className="mt-2 text-[14px] text-white/70">{cat.tagline}</span>
                    <span className="mt-3 text-[14px] font-semibold" style={{ color: cat.text }}>Open →</span>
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
            <Shelf title="Recently rated" items={rated} action="See all" />
          )}
        </div>
      </div>
    </>
  );
}

function DiscoverRow() {
  return (
    <button
      type="button"
      onClick={log('Discover')}
      className="flex min-h-42 cursor-pointer items-center justify-between gap-8 rounded-[18px] border border-white/12 px-8.5 py-7.5 text-left shadow-[0_20px_60px_rgba(0,0,0,.35)] transition-all duration-200 hover:-translate-y-[3px] hover:border-white/28"
      style={{
        background:
          'radial-gradient(45% 120% at 12% 30%, rgba(91,155,255,.30), transparent 70%), radial-gradient(40% 120% at 50% 110%, rgba(255,138,61,.26), transparent 70%), radial-gradient(45% 120% at 88% 20%, rgba(181,123,255,.32), transparent 70%), #0F0C12'
      }}
    >
      <span className="min-w-0">
        <span className="block text-[12px] font-bold tracking-[0.12em] text-[#FF9A9A]">12 NEW PICKS</span>
        <span className="mt-1 block text-[42px] font-extrabold leading-tight">Discover</span>
        <span className="mt-1 block max-w-150 text-[15px] leading-relaxed text-white/78">
          Suggestions grown from what you’ve rated. Follow the threads to your next game, film or book.
        </span>
      </span>
      <span className="flex h-11.5 shrink-0 items-center rounded-[4px] bg-white px-6 text-[15px] font-bold text-[#111]">
        Explore →
      </span>
    </button>
  );
}

function DiscoverLocked({ count }: { count: number }) {
  const left = Math.max(0, DISCOVER_AT - count);
  return (
    <div
      className="flex min-h-42 items-center justify-between gap-8 rounded-[18px] border-[1.5px] border-dashed border-white/16 px-8.5 py-7.5"
      style={{
        background:
          'radial-gradient(45% 120% at 12% 30%, rgba(91,155,255,.12), transparent 70%), radial-gradient(45% 120% at 88% 20%, rgba(181,123,255,.13), transparent 70%), #0F0C12'
      }}
    >
      <div className="min-w-0">
        <p className="text-[12px] font-bold tracking-[0.12em] text-white/45">🔒 LOCKED</p>
        <p className="mt-1 text-[42px] font-extrabold leading-tight text-white/75">Discover</p>
        <p className="mt-1 max-w-150 text-[15px] leading-relaxed text-white/55">
          Add {left} more thing{left === 1 ? '' : 's'} to your shelves and we’ll start suggesting what to play, watch and read next.
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[28px] font-extrabold">{count} / {DISCOVER_AT}</p>
        <div className="mt-2 h-1.5 w-50 overflow-hidden rounded-full bg-white/12">
          <div className="h-full rounded-full bg-[#FF7171] transition-[width] duration-300" style={{ width: `${(count / DISCOVER_AT) * 100}%` }} />
        </div>
      </div>
    </div>
  );
}
