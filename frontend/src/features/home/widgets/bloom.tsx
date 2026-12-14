/**
 * The panel that blooms open when you click a day on the Activity heatmap.
 *
 * Its own file because it is a self-contained overlay with a measured origin, a
 * two-frame mount dance and a staggered entrance — none of which the heatmap itself
 * needs to know about beyond "a day was clicked".
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Close } from '@/components/icons';
import { useReducedMotion } from '@/components/motion';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { Cover, useOpenItem } from './shell';
import { dayTally } from './stats';
import type { DayEvent } from './stats';

/** The colour each media type marks its action line with. */
const DOT = { game: '#5B9BFF', movie: '#FF8A3D', book: '#B57BFF' } as const;

export type Origin = { x: number; y: number };

/** How long the circle takes to shrink away, and the same for a plain fade. */
const EXIT_MS = 420;
const EXIT_REDUCED = 150;

/** The gap between covers, and the room the edge arrows need either side of them. */
const GAP = 16;
const CARD_W = 'calc(min(46cqh, 176px) * .75)';
const RAIL = 44;

/** A round edge control: the two covers arrows and the close button are the same button. */
const ROUND =
  'no-drag flex shrink-0 cursor-pointer items-center justify-center rounded-full ' +
  'border border-white/20 transition-colors hover:bg-white/15';

export function DayBloom({
  day,
  events,
  rgb,
  origin,
  onClose,
  heading,
  per: fixed
}: {
  /** Covers per page, when the caller decides it instead of measuring. */
  per?: number;
  /**
   * Overrides the date heading, so a month or "no month" can open the same panel.
   * `stamp` replaces each entry's time: a day for a month, nothing for no month.
   */
  heading?: { over: string; title: string; stamp?: 'day' | 'none' };
  /** The day key, yyyy-mm-dd. */
  day: string;
  events: DayEvent[];
  /** The media filter's colour, so the glow follows the filter. */
  rgb: string;
  /** Where the circle grows from, in the tile's own coordinates. */
  origin: Origin;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();
  const shutting = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const row = useRef<HTMLDivElement>(null);
  const openItem = useOpenItem();

  // Two frames: the closed state has to paint before the open one, or the browser
  // coalesces them into no transition at all.
  useLayoutEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setOpen(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, []);

  /**
   * Closing is the opening in reverse, so the panel has to stay mounted while the
   * circle shrinks. The parent only hears about it once there is nothing left to see.
   * Closing is quicker than opening: an exit nobody is reading just delays the tile.
   */
  const close = () => {
    if (shutting.current) return; // Escape during the shrink would queue a second one
    shutting.current = true;
    setOpen(false);
    timer.current = setTimeout(onClose, reduced ? EXIT_REDUCED : EXIT_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // a press anywhere outside the panel closes it, as Escape does
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (open && !panel.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // the bloom owns Escape while it is open, not the grid
      close();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });

  /**
   * The covers are paged, not scrolled: whole screenfuls, so a cover is never left
   * half off the edge, and the row keeps no scrollbar of its own.
   */
  const [page, setPage] = useState(0);
  const fit = useRef({ per: 1, pages: 1, step: 0 });
  const [pages, setPages] = useState(1);

  /**
   * How many covers fit, measured rather than assumed: the cards are sized in `cqh`,
   * so the same day holds a different number at 8x1 than at 12x2.
   */
  const measure = () => {
    const el = row.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first?.offsetWidth) return;
    const step = first.offsetWidth + GAP;
    // if everything fits without arrows, there are no arrows: reserving their room
    // turned two covers that fit into two pages of one
    const all = Math.floor((el.clientWidth + GAP) / step);
    // otherwise the arrows sit inside the padding, and the last cover owes no trailing gap
    const per = fixed ? Math.min(fixed, events.length) // the row is sized to exactly this many
       : events.length <= all ? events.length : Math.max(1, Math.floor((el.clientWidth - 2 * RAIL + GAP) / step));
    const next = Math.ceil(events.length / per);
    fit.current = { per, pages: next, step };
    setPages(next);
    setPage(p => Math.min(p, next - 1));
  };
  useEffect(measure, [events.length, open, fixed]);
  // the cards are sized in cqh, so a tile that changes shape holds a different number
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  /** Arrows wrap, the way the Continue widget's do; a dot goes straight to its page. */
  const go = (p: number, wrap = true) => {
    const { per, pages: n, step } = fit.current;
    if (n < 2) return;
    const to = wrap ? ((p % n) + n) % n : Math.max(0, Math.min(n - 1, p));
    row.current?.scrollTo({ left: to * per * step, behavior: 'smooth' });
    setPage(to);
  };

  const d = new Date(`${day}T12:00:00`);
  const circle = `circle(${open ? 1400 : 0}px at ${origin.x}px ${origin.y}px)`;

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={`${heading ? `${heading.title} ${heading.over}` : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}, ${dayTally(events)}`}
      aria-hidden={!open}
      className="absolute inset-0 z-[6] flex flex-col gap-[clamp(8px,3cqh,14px)] px-[22px] pt-[clamp(12px,4cqh,20px)]"
      style={{
        // paged, the dots need room under the cards that they do not need without it
        paddingBottom: pages > 1 ? 'clamp(22px,7cqh,32px)' : 'clamp(12px,4cqh,20px)',
        pointerEvents: open ? undefined : 'none',
        background: `radial-gradient(circle at ${origin.x}px ${origin.y}px, rgba(${rgb},.55), rgba(${rgb},.16) 45%, rgba(18,14,16,0) 80%), #120E10`,
        // reduced motion gets a plain fade: the circle growing across the tile is the
        // part that moves, so there is nothing to soften, only to skip
        ...(reduced
          ? { opacity: open ? 1 : 0, transition: `opacity ${EXIT_REDUCED}ms` }
          : {
              clipPath: circle,
              transition: `clip-path ${open ? '650ms' : `${EXIT_MS}ms`} cubic-bezier(.65,0,.25,1)`
            })
      }}
    >
      <div className="flex shrink-0 items-center gap-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-micro font-bold text-white/60">
            {heading?.over ?? d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
          </span>
          <span className="truncate text-[clamp(16px,5cqh,24px)] font-extrabold -tracking-[0.01em]">
            {heading?.title ?? d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric' })}
          </span>
        </span>

        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className={`${ROUND} h-[34px] w-[34px] bg-[rgba(10,8,10,.4)]`}
        >
          <Close size={13} />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1">
      <div
        ref={row}
        // overflow-hidden, not auto: the row is paged, so there is no scrollbar to
        // hide and no half-cover to land on
        data-covers=""
        className="flex min-w-0 flex-1 items-end overflow-hidden"
        style={{
          gap: GAP,
          padding: pages > 1 ? `0 ${RAIL}px` : 0,
          justifyContent: 'safe center',
          // a fixed count is a window exactly that many cards wide, so no extra peeks in
          ...(fixed && {
            flex: 'none',
            margin: '0 auto',
            // overflow clips at the padding edge, so only enough padding for the tilt:
            // less than GAP, so it never shows the next card
            padding: '0 6px',
            width: `calc(${Math.min(fixed, events.length)} * ${CARD_W} + ${(Math.min(fixed, events.length) - 1) * GAP + 12}px)`,
            maxWidth: '100%'
          })
        }}
      >
        {events.map((e, i) => (
          <button
            key={`${e.item.mediaId}-${e.verb}-${e.at}`}
            type="button"
            onClick={() => openItem(e.item.type, e.item.mediaId)}
            className="no-drag flex shrink-0 cursor-pointer flex-col gap-[5px] text-left"
            style={{
              width: CARD_W,
              opacity: open ? 1 : 0,
              // alternating tilt, so a row of covers reads as a handful rather than a shelf
              transform: open ? `translateY(0) rotate(${i % 2 ? 1.5 : -1.5}deg)` : 'translateY(36px)',
              transition: reduced
                ? `opacity ${EXIT_REDUCED}ms`
                : open
                  ? `opacity .4s ${0.18 + i * 0.07}s, transform .55s ${0.18 + i * 0.07}s cubic-bezier(.16,1,.3,1)`
                  : // on the way out they go together: a stagger would hold the last
                    // card on screen after the circle had already closed over it
                    'opacity .18s, transform .3s cubic-bezier(.4,0,1,1)'
            }}
          >
            <span className="text-micro font-bold tabular-nums text-white/60">
              {heading?.stamp === 'none'
                ? ''
                : heading?.stamp === 'day'
                  ? new Date(e.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
                  : new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
            </span>
            <Cover
              src={e.item.cover}
              alt={e.item.title}
              className="aspect-3/4 w-full rounded-lg shadow-[0_18px_36px_rgba(0,0,0,.55)]"
              style={{ height: 'min(46cqh, 176px)' }}
            />
            <span className="truncate text-meta font-extrabold">{e.item.title}</span>
            <span className="flex items-center gap-1.5 truncate text-meta text-white/75">
              <span
                className="h-2 w-2 shrink-0 rounded-[2px]"
                style={{ background: DOT[e.item.type] }}
              />
              {e.verb}
              {e.rating !== null && (
                <span className="font-bold" style={{ color: '#F5C451' }}>★ {e.rating}</span>
              )}
            </span>
          </button>
        ))}
      </div>

      {pages > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(page - 1)}
            aria-label="Previous covers"
            className={`${ROUND} absolute left-0 top-[calc(50%-17px)] z-[2] h-[34px] w-[34px] bg-[rgba(10,8,10,.6)]`}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            onClick={() => go(page + 1)}
            aria-label="Next covers"
            className={`${ROUND} absolute right-0 top-[calc(50%-17px)] z-[2] h-[34px] w-[34px] bg-[rgba(10,8,10,.6)]`}
          >
            <ChevronRight size={14} />
          </button>
        </>
      )}
      </div>

      {pages > 1 && (
        <div className="absolute left-1/2 flex -translate-x-1/2 gap-[6px] bottom-[clamp(8px,2.6cqh,14px)]">
          {Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => go(i, false)}
              aria-label={`Covers page ${i + 1} of ${pages}`}
              aria-current={i === page}
              className="no-drag h-[6px] cursor-pointer rounded-full transition-colors duration-200"
              style={{
                width: i === page ? 18 : 6,
                background: i === page ? '#fff' : 'rgba(255,255,255,.35)'
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
