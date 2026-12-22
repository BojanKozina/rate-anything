/**
 * The top bar's +: three liquid blobs pick a type, then the + stretches into a search
 * bar for that type. The search API takes one type at a time, which is why the type
 * comes first. Two stacked layers share one origin: a goo layer of coral shapes only
 * (blurred and thresholded so close shapes merge), and a crisp layer of the real,
 * clickable controls moving with the same transforms.
 */
import { Cover } from '@/components/controls';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { supabase } from '@/lib/supabaseClient';
import { Spinner } from '@/components/controls';
import { Toast } from '@/features/notifications/parts';
import { CATEGORIES } from '@/features/home/homeData';
import {
  SOURCE, STATUS, cachedLibrary, enrichHit, errText, removeFromLibrary, saveCatalogItem, searchMedia, setShelfState
} from '@/features/library/api';
import type { MediaType, SearchHit } from '@/features/library/api';
import type { Status } from '@/features/library/shelf';
import { statusLabel } from '@/features/library/labels';

type Phase = 'closed' | 'open' | 'search';

const KINDS: MediaType[] = ['game', 'movie', 'book'];
const NAME: Record<MediaType, string> = { game: 'Game', movie: 'Movie', book: 'Book' };
const BY: Record<MediaType, string> = { game: 'game title or studio', movie: 'movie title or director', book: 'book title or author' };
const POS: Record<MediaType, [number, number]> = { game: [-92, 74], movie: [0, 116], book: [92, 74] };
const ICON: Record<MediaType, string> = {
  game: 'M7 8h10a5 5 0 015 5v1a3 3 0 01-5.3 1.9L15 14H9l-1.7 1.9A3 3 0 012 14v-1a5 5 0 015-5zM7.5 10.5v3M6 12h3M15.5 11.5h.01M17.5 13h.01',
  movie: 'M4 11h16v8a1 1 0 01-1 1H5a1 1 0 01-1-1zM3.6 10.6l-.5-2.8a1 1 0 01.8-1.2l13.8-2.4a1 1 0 011.2.8l.4 2.4zM7.7 6.3l2.4 3.1M12.6 5.4l2.4 3.1',
  book: 'M6 4h9a3 3 0 013 3v13H9a3 3 0 01-3-3zM6 17a3 3 0 013-3h9'
};
const PICK: Status[] = [STATUS.notStarted, STATUS.inProgress, STATUS.finished];
// the app's own status names, so a title reads the same here as on the shelves
const VERB = (t: MediaType) => PICK.map(s => statusLabel(s, t));
const accent = (t: MediaType) => CATEGORIES[`${t}s` as keyof typeof CATEGORIES].accent;
const CORAL = 'var(--color-coral)';
const DARK = '#1F191B';
const BAR = 600;
const SLOW_MS = 8000;
const GIVE_UP_MS = 20000;

const shelfLabel = (type: MediaType, s: Status) => ({
  text: statusLabel(s, type),
  color: s === STATUS.finished ? 'var(--color-status-finished)' : s === STATUS.inProgress ? 'var(--color-status-playing)' : 'rgba(255,255,255,.75)'
});

const Glyph = ({ d, size = 24, color = 'currentColor', w = 2 }: { d: string; size?: number; color?: string; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const OPEN_ADD = 'ra-open-add';
/** Opens the top bar's add search from anywhere, straight to a type's search when given. */
export const openAdd = (type?: MediaType | null) => window.dispatchEvent(new CustomEvent(OPEN_ADD, { detail: type ?? null }));

export default function LiquidAdd({ anchor, toggle, onPhase, onCovered }: {
  /** The bar's coral +: where everything grows from, and where focus returns. */
  anchor: () => HTMLElement | null;
  /** Filled in here, so the bar's + can open and close this. */
  toggle: React.RefObject<(() => void) | null>;
  onPhase: (p: Phase) => void;
  /** Whether this is drawing the + itself, so the bar should hide its own. */
  onCovered: (b: boolean) => void;
}) {
  const navigate = useNavigate();
  const [phase, setPhaseRaw] = useState<Phase>('closed');
  const [from, setFrom] = useState<Phase>('closed');
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState({ x: 0, y: 0, w: 48, h: 40 });
  /** The base stays drawn after a close only while the search bar shrinks back. */
  const [base, setBase] = useState(false);
  const [type, setType] = useState<MediaType>('movie');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  /** The text the current results answer, so a pause in typing never reads as no match. */
  const [done, setDone] = useState('');
  const [err, setErr] = useState('');
  /** Past 8s with no answer: offer to keep waiting or stop. */
  const [slow, setSlow] = useState(false);
  /** The query the user gave up on, so its row says so rather than spinning. */
  const [stopped, setStopped] = useState('');
  const [mine, setMine] = useState<Record<string, Status>>({});
  const [toast, setToast] = useState<{ text: string; undo: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const go = useCallback((next: Phase, was: Phase) => {
    moved.current = Date.now();
    setFrom(was);
    setPhaseRaw(next);
    onPhase(next);
  }, [onPhase]);

  /** When the last open/close began. A press during one used to start a second on
   *  top of it, and the + was left hidden; the longest one (search → closed) is 720ms. */
  const moved = useRef(0);
  const settling = () => Date.now() - moved.current < 750;

  const open = () => {
    moved.current = Date.now();
    const el = anchor();
    if (el) {
      const r = el.getBoundingClientRect();
      setAt({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height });
    }
    setShown(true);
    setBase(true);
    onCovered(true);
    // one frame at the closed pose, so the blobs have somewhere to travel from
    requestAnimationFrame(() => requestAnimationFrame(() => go('open', 'closed')));
  };

  const close = useCallback((was: Phase) => {
    go('closed', was);
    setQuery('');
    // from the blobs, the bar's own + takes over at once and the blobs sink into it;
    // from search, it waits for the bar to shrink back to the +'s size
    const hand = () => {
      setBase(false);
      onCovered(false);
    };
    if (was === 'search') later(hand, 720);
    else hand();
    later(() => setShown(false), 480);
    anchor()?.closest('button')?.focus();
  }, [go, anchor, onCovered]);

  const pick = (t: MediaType) => {
    setType(t);
    setMine(Object.fromEntries(cachedLibrary().filter(i => i.externalId).map(i => [i.externalId!, i.status])));
    go('search', 'open');
    later(() => input.current?.focus(), 260);
  };

  const reopen = () => {
    go('closed', 'search');
    later(() => go('open', 'closed'), 440);
  };

  useEffect(() => {
    toggle.current = () => {
      if (settling()) return;
      if (phase === 'closed') open();
      else close(phase);
    };
  });
  // latest open/pick, without re-subscribing every render
  const fromOutside = useRef<(t: MediaType | null) => void>(() => {});
  const opening = useRef(false);
  useEffect(() => {
    fromOutside.current = t => {
      // a second press while it is still opening used to open it twice and strand the +
      if (opening.current || settling() || phase === 'search') return;
      if (phase === 'open') return void (t && pick(t));
      opening.current = true;
      open();
      later(() => {
        opening.current = false;
        if (t) pick(t);
      }, 420);
    };
  });
  useEffect(() => {
    const on = (e: Event) => fromOutside.current((e as CustomEvent<MediaType | null>).detail);
    window.addEventListener(OPEN_ADD, on);
    return () => window.removeEventListener(OPEN_ADD, on);
  }, []);
  useEffect(() => {
    if (phase === 'closed') return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close(phase);
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [phase, close]);

  const run = useCallback(async (q: string, force: boolean) => {
    const ticket = ++latest.current;
    setBusy(true);
    setErr('');
    setSlow(false);
    setStopped('');
    later(() => ticket === latest.current && setSlow(true), SLOW_MS);
    // the search API takes no signal, so giving up means ignoring its late answer
    later(() => {
      if (ticket !== latest.current) return;
      latest.current++;
      setBusy(false);
      setSlow(false);
      setErr('That search took too long.');
      setDone(q);
    }, GIVE_UP_MS);
    try {
      const r = await searchMedia(type, q, force);
      if (ticket === latest.current) {
        setHits(r);
        setDone(q);
      }
    } catch (e) {
      if (ticket !== latest.current) return;
      setErr(errText(e, 'Search failed.'));
      setHits([]);
      setDone(q);
    } finally {
      if (ticket === latest.current) {
        setBusy(false);
        setSlow(false);
      }
    }
  }, [type]);

  useEffect(() => {
    if (phase !== 'search' || query.trim().length < 2) {
      latest.current++;
      setBusy(false);
      setHits([]);
      return;
    }
    const t = setTimeout(() => run(query.trim(), false), 350);
    return () => clearTimeout(t);
  }, [query, phase, run]);

  const shelve = async (hit: SearchHit, i: number) => {
    const uid = (await supabase.auth.getSession()).data.session?.user.id;
    if (!uid) return;
    const status = PICK[i];
    setMine(m => ({ ...m, [hit.externalId]: status }));
    try {
      const id = await saveCatalogItem(type, SOURCE[type], await enrichHit(type, hit));
      await setShelfState(uid, id, { status });
      setToast({
        text: `${hit.title} · ${VERB(type)[i]}`,
        undo: () => {
          setToast(null);
          setMine(m => {
            const next = { ...m };
            delete next[hit.externalId];
            return next;
          });
          void removeFromLibrary(uid, id).catch(() => {});
        }
      });
      later(() => setToast(t => (t?.text.startsWith(hit.title) ? null : t)), 4000);
    } catch (e) {
      setMine(m => {
        const next = { ...m };
        delete next[hit.externalId];
        return next;
      });
      setErr(errText(e, 'Could not add that.'));
    }
  };

  const openHit = async (hit: SearchHit) => {
    try {
      const id = await saveCatalogItem(type, SOURCE[type], await enrichHit(type, hit));
      close('search');
      navigate(`/${type}s/${id}`);
    } catch (e) {
      setErr(errText(e, 'Could not open that.'));
    }
  };

  const isOpen = phase === 'open';
  const inSearch = phase === 'search';
  const leftSearch = from === 'search';
  const bar = Math.min(BAR, window.innerWidth - 32);
  // the + sits near the right edge, so the search bar slides left to stay on screen
  const barX = Math.max(16, Math.min(at.x - bar / 2, window.innerWidth - bar - 16)) - at.x;
  const q = query.trim();

  const blob = (k: MediaType, i: number) => {
    const [x, y] = isOpen ? POS[k] : [0, 0];
    return {
      transform: `translate(${x}px,${y}px) scale(${isOpen ? 1 : 0})`,
      transition: isOpen
        ? `transform .45s cubic-bezier(.16,1,.3,1) ${i * 0.05}s, opacity .18s ${0.08 + i * 0.05}s`
        : 'transform .28s cubic-bezier(.55,0,.45,1), opacity .18s'
    };
  };

  return (
    <>
    <div className="lq" style={{ visibility: shown ? 'visible' : 'hidden' }}>
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <filter id="lq-goo" x="-50%" y="-50%" width="200%" height="200%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur" />
          <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="goo" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </svg>

      {/* the page dims behind; a press on it closes the picker */}
      <div
        aria-hidden
        onClick={phase === 'closed' ? undefined : () => close(phase)}
        className="fixed inset-0 z-45 bg-scrim transition-opacity duration-250"
        style={{ opacity: isOpen ? 0.55 : inSearch ? 0.7 : 0, pointerEvents: phase === 'closed' ? 'none' : 'auto' }}
      />

      {inSearch && (
        <div
          className="lq-up fixed z-46 flex flex-col overflow-hidden rounded-panel border border-white/12 bg-raised shadow-lifted"
          style={{ left: at.x + barX, top: at.y + 28, width: bar, maxHeight: `min(380px, calc(100vh - ${at.y + 52}px))` }}
        >
          {err && <p className="px-4.5 pt-3 text-meta text-coral-soft">{err}</p>}
          {q.length < 2 ? (
            <p className="px-4.5 py-4 text-body text-white/60">Type to search {type}s.</p>
          ) : stopped === q ? (
            <p className="px-4.5 py-4 text-body text-white/65">
              Search stopped.{' '}
              <button type="button" onClick={() => void run(q, false)} className="cursor-pointer font-semibold text-white/75 underline underline-offset-4">
                Try again
              </button>
            </p>
          ) : !hits.length && done !== q ? (
            <div className="flex flex-col gap-2.5 px-4.5 py-4">
              <p className="flex items-center gap-2 text-body text-white/60"><Spinner label="Searching" /> Searching…</p>
              {slow && (
                <p className="flex flex-wrap items-center gap-3 text-meta text-white/65">
                  This is taking longer than usual.
                  <button type="button" onClick={() => setSlow(false)} className="cursor-pointer font-bold text-white underline underline-offset-4">Keep waiting</button>
                  <button
                    type="button"
                    onClick={() => {
                      latest.current++;
                      setBusy(false);
                      setSlow(false);
                      setStopped(q);
                    }}
                    className="cursor-pointer font-bold text-white underline underline-offset-4"
                  >
                    Cancel
                  </button>
                </p>
              )}
            </div>
          ) : !hits.length ? (
            <p className="px-4.5 py-4.5 text-body text-white/65">
              No {type}s match.{' '}
              <button type="button" onClick={() => run(q, true)} className="cursor-pointer font-semibold text-white/75 underline underline-offset-4">
                Search deeper
              </button>
            </p>
          ) : (
            <div role="group" className="overflow-y-auto p-1.5 scrollbar-thin" aria-label="Results">
              {hits.map(hit => {
                const s = mine[hit.externalId];
                const lab = s && shelfLabel(type, s);
                return (
                  <div key={hit.externalId} className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-white/5">
                    <button type="button" onClick={() => void openHit(hit)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left">
                      {/* a 34px thumb needs TMDB's small size, not the 780px poster */}
                      <Cover src={hit.cover?.replace('/t/p/w780/', '/t/p/w185/') ?? null} alt={hit.title} className="aspect-[3/4] w-8.5 shrink-0 rounded-[3px]" />
                      <span className="flex min-w-0 flex-col gap-px">
                        <span className="truncate text-[14px] font-bold">
                          {hit.title} {hit.year && <span className="font-normal text-white/50">{hit.year}</span>}
                        </span>
                        {hit.developers[0] && <span className="truncate text-[12px] text-white/55">{hit.developers[0]}</span>}
                      </span>
                    </button>
                    {lab ? (
                      <span className="shrink-0 text-[12px] font-bold" style={{ color: lab.color }}>{lab.text}</span>
                    ) : (
                      <div className="flex shrink-0 gap-1">
                        {VERB(type).map((v, i) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => void shelve(hit, i)}
                            aria-label={`${v}: ${hit.title}`}
                            className="h-7.5 cursor-pointer whitespace-nowrap rounded-md border border-white/18 px-2.5 text-[12px] font-bold hover:border-white/35 hover:bg-white/8"
                          >
                            {i === 0 ? 'Want' : v}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* goo: coral shapes only. The box needs a real size, or the filter clips it away. */}
      <div aria-hidden className="pointer-events-none fixed z-47 h-55 w-320" style={{ left: at.x - 640, top: at.y - 40, filter: 'url(#lq-goo)' }}>
        <div className="absolute h-0 w-0" style={{ left: 640, top: 40 }}>
          <span
            className="absolute rounded-xl"
            style={{
              top: inSearch ? -20 : -at.h / 2,
              height: inSearch ? 40 : at.h,
              opacity: base ? 1 : 0,
              left: inSearch ? barX : -at.w / 2,
              width: inSearch ? bar : at.w,
              background: inSearch ? DARK : CORAL,
              transition: `top .42s cubic-bezier(.65,0,.35,1) ${inSearch ? ".16s" : "0s"}, height .42s cubic-bezier(.65,0,.35,1) ${inSearch ? ".16s" : "0s"}, left .42s cubic-bezier(.65,0,.35,1) ${inSearch ? '.16s' : '0s'}, width .42s cubic-bezier(.65,0,.35,1) ${inSearch ? '.16s' : '0s'}, background .25s ${inSearch ? '.16s' : leftSearch ? '.3s' : '0s'}`
            }}
          />
          {KINDS.map((k, i) => {
            const [x, y] = isOpen ? POS[k] : [0, 0];
            return (
              <span key={k}>
                <span
                  className="absolute -left-5 -top-5 h-10 w-10 rounded-full"
                  style={{
                    background: accent(k),
                    transform: `translate(${x}px,${y}px) scale(${isOpen ? 0.7 : 0})`,
                    transition: isOpen ? `transform .62s cubic-bezier(.5,0,.2,1) ${0.09 + i * 0.05}s` : 'transform .22s cubic-bezier(.5,0,.2,1)'
                  }}
                />
                <span className="absolute -left-7 -top-7 h-14 w-14 rounded-full" style={{ background: accent(k), ...blob(k, i) }} />
              </span>
            );
          })}
        </div>
      </div>

      {/* crisp: the real controls, on the same transforms */}
      <div className="fixed z-48 h-0 w-0" style={{ left: at.x, top: at.y }}>
        {KINDS.map((k, i) => (
          <button
            key={k}
            type="button"
            onClick={() => pick(k)}
            tabIndex={isOpen ? 0 : -1}
            aria-hidden={!isOpen}
            aria-label={`Add a ${k}`}
            className="lq-blob absolute -left-7 -top-7 flex h-14 w-14 cursor-pointer items-center justify-center rounded-full text-ink-inverse"
            style={{ ...blob(k, i), opacity: isOpen ? 1 : 0, pointerEvents: isOpen ? 'auto' : 'none' }}
          >
            <Glyph d={ICON[k]} />
            <span
              className="pointer-events-none absolute left-1/2 top-full mt-1.5 -translate-x-1/2 whitespace-nowrap text-micro font-extrabold text-ink"
              style={{ opacity: isOpen ? 1 : 0, transition: `opacity .2s ${isOpen ? 0.3 + i * 0.05 : 0}s` }}
            >
              {NAME[k]}
            </span>
          </button>
        ))}

        {!inSearch && (
          <button
            type="button"
            onClick={() => close(phase)}
            aria-label={isOpen ? 'Close' : 'Add something'}
            aria-expanded={isOpen}
            className="absolute flex cursor-pointer items-center justify-center rounded-card text-ink-inverse"
            style={{ left: -at.w / 2, top: -at.h / 2, width: at.w, height: at.h, opacity: base ? 1 : 0, pointerEvents: base ? 'auto' : 'none' }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"
              style={{ transform: `rotate(${isOpen ? 135 : 0}deg)`, transition: 'transform .3s cubic-bezier(.16,1,.3,1)' }}>
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        )}

        {inSearch && (
          <div
            className="lq-fade absolute flex h-10 items-center gap-2.5 rounded-xl px-1.25 shadow-[inset_0_0_0_1px_rgba(255,255,255,.12)]"
            style={{ left: barX, top: -20, width: bar }}
          >
            <button
              type="button"
              onClick={reopen}
              aria-label={`Change type, now ${NAME[type]}`}
              title="Change type"
              className="flex h-7.5 shrink-0 cursor-pointer items-center gap-1.75 rounded-[7px] bg-white/10 px-2.5 text-[12px] font-extrabold"
            >
              <Glyph d={ICON[type]} size={16} color={accent(type)} w={2.2} />
              {NAME[type]}
            </button>
            <input
              ref={input}
              type="text"
              enterKeyHint="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={`Search by ${BY[type]}`}
              aria-label={`Search by ${BY[type]}`}
              className="min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none! placeholder:text-white/50"
            />
            {busy && <Spinner label="Searching" />}
            <button
              type="button"
              onClick={() => close('search')}
              aria-label="Close"
              className="flex h-7.5 w-7.5 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink-inverse"
              style={{ background: CORAL }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        )}
      </div>

    </div>
    {/* outside .lq: that goes hidden on close, and Undo has to outlive the search */}
    {toast && <Toast text={toast.text} onUndo={toast.undo} onClose={() => setToast(null)} />}
    </>
  );
}
