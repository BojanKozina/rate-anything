/**
 * The panel that blooms open when you click a day on the Activity heatmap.
 *
 * Its own file because it is a self-contained overlay with a measured origin, a
 * two-frame mount dance and a staggered entrance — none of which the heatmap itself
 * needs to know about beyond "a day was clicked".
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from '@/components/motion';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { titled } from '@/features/library/menuTag';
import { Cover, SMALL, useOpenItem } from './shell';
import { dayTally } from './stats';
import type { DayEvent } from './stats';
import type { Media } from './layout';

/** The panel's own ground: the media filter's colour, dark enough to read on. */
const HUE: Record<Media, string> = { all: '#542629', game: '#1F3560', movie: '#5A3015', book: '#40295E' };

export type Origin = { x: number; y: number };

/** How long the circle takes to shrink away, and the same for a plain fade. */
const EXIT_MS = 420;
const EXIT_REDUCED = 150;

/** The gap between covers, and the room the edge arrows need either side of them. */
const GAP = 18;
const RAIL = 44;

/** The two arrows at the ends of a row that does not fit. */
const ROUND =
  'no-drag flex shrink-0 cursor-pointer items-center justify-center rounded-full ' +
  'border border-ink/20 transition-colors hover:bg-ink/15';

export function DayBloom({
  day,
  events,
  media,
  h,
  origin,
  onClose,
  heading
}: {
  /** Stands in for the date, for the finishes that have none. */
  heading?: string;
  /** The day key, yyyy-mm-dd. */
  day: string;
  events: DayEvent[];
  media: Media;
  /** Rows tall: one row puts the words beside the cover, not under it. */
  h: number;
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

  // the keyboard comes along, and goes back to the day it came from
  const shut = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    shut.current?.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === document.body) from?.focus({ preventScroll: true });
    };
  }, []);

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
    const per = events.length <= all ? events.length : Math.max(1, Math.floor((el.clientWidth - 2 * RAIL + GAP) / step));
    const next = Math.ceil(events.length / per);
    fit.current = { per, pages: next, step };
    setPages(next);
    setPage(p => Math.min(p, next - 1));
  };
  useEffect(measure, [events.length, open, h]);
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
  const date = d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
  // the cover takes what the header and the words leave
  const coverH = h === 1 ? 'calc(100cqh - 66px)' : 'calc(100cqh - 122px)';
  const circle = `circle(${open ? 1400 : 0}px at ${origin.x}px ${origin.y}px)`;

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={`${heading ?? date}, ${dayTally(events)}`}
      aria-hidden={!open}
      className={`absolute inset-0 z-[6] flex flex-col pl-5.5 pr-5 ${h === 1 ? 'gap-1.5 py-3' : 'gap-2.5 py-3.5'}`}
      style={{
        pointerEvents: open ? undefined : 'none',
        background: HUE[media],
        // reduced motion gets a plain fade: the circle growing across the tile is the
        // part that moves, so there is nothing to soften, only to skip
        ...(reduced
          ? { opacity: open ? 1 : 0, transition: `opacity ${EXIT_REDUCED}ms` }
          : {
              clipPath: circle,
              transition: `clip-path ${open ? '620ms' : `${EXIT_MS}ms`} cubic-bezier(.65,0,.25,1)`
            })
      }}
    >
      <div className="flex h-8 shrink-0 items-center gap-3.5">
        <b className="whitespace-nowrap text-[20px] font-bold tracking-[-0.02em]">{heading ?? date}</b>
        <span className="min-w-0 flex-1 truncate text-meta text-ink/80">{dayTally(events)}</span>
        {pages > 1 && (
          <span className="flex shrink-0 gap-[6px]">
            {Array.from({ length: pages }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => go(i, false)}
                aria-label={`Covers page ${i + 1} of ${pages}`}
                aria-current={i === page}
                className="no-drag h-[6px] cursor-pointer rounded-full transition-colors duration-200"
                style={{ width: i === page ? 18 : 6, background: i === page ? '#fff' : 'rgba(255,255,255,.35)' }}
              />
            ))}
          </span>
        )}
        <button ref={shut} type="button" onClick={close} aria-label="Close" className={SMALL}>Close</button>
      </div>

      <div className="relative flex min-h-0 flex-1">
      <div
        ref={row}
        // overflow-hidden, not auto: the row is paged, so there is no scrollbar to
        // hide and no half-cover to land on
        data-covers=""
        className="flex min-w-0 flex-1 items-start overflow-hidden pt-1"
        style={{ gap: GAP, paddingInline: pages > 1 ? RAIL : 0, justifyContent: 'safe center' }}
      >
        {events.map((e, i) => (
          <button
            key={`${e.item.mediaId}-${e.verb}-${e.at}`}
            {...titled(e.item)}
            type="button"
            onClick={() => openItem(e.item.type, e.item.mediaId)}
            className={`no-drag flex shrink-0 cursor-pointer text-left ${h === 1 ? 'items-center gap-3' : 'flex-col'}`}
            style={{
              opacity: open ? 1 : 0,
              transform: open ? 'none' : 'translateY(36px)',
              transition: reduced
                ? `opacity ${EXIT_REDUCED}ms`
                : open
                  ? `opacity .4s ${0.18 + i * 0.07}s, transform .55s ${0.18 + i * 0.07}s cubic-bezier(.2,1.3,.4,1)`
                  : // on the way out they go together: a stagger would hold the last
                    // card on screen after the circle had already closed over it
                    'opacity .18s, transform .3s cubic-bezier(.4,0,1,1)'
            }}
          >
            <Cover
              src={e.item.cover}
              alt={e.item.title}
              className="shrink-0 rounded-[6px]"
              style={{ height: coverH, width: `calc((${coverH}) * .75)` }}
            />
            <span className={`flex flex-col ${h === 1 ? 'w-32.5' : 'mt-1.5'}`} style={h === 1 ? undefined : { width: `calc((${coverH}) * .75)` }}>
              <span className="truncate text-meta font-bold">{e.item.title}</span>
              <span className="truncate text-[13px] text-ink/80">
                {e.verb}
                {e.rating !== null && ` ★ ${e.rating}`}
              </span>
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

    </div>
  );
}
