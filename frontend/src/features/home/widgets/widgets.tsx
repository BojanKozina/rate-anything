/**
 * The ten home widgets.
 *
 * Every one of them takes the same context and renders inside the same tile, because
 * the grid has no idea what it is holding. They differ only in what they count.
 *
 * None of them fetches anything: the shelf, the themes and the friend feed are loaded
 * once by the grid and handed down. A tile that re-queried on every resize would fire
 * ten requests per drag.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight, Heart } from '@/components/icons';
import { CoverTint } from '@/components/coverTint';
import { swatchOf } from '@/features/profile/data';
import { openAdd } from '@/app/layout/openAdd';
import { useReducedMotion } from '@/components/motion';
import { StarPicker } from '@/components/stars';
import { FinishRate } from './rating';
import { errText, libraryOwner, setShelfState } from '@/features/library/api';
import { GHOST, UNDO } from '@/components/controls';
import { STATUS, noon, ymd } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import { statusLabel } from '@/features/library/labels';
import { NextCard, QUIET_LINK, useNext } from '@/features/library/NextPart';
import { useLooseEnds } from '@/features/library/useLooseEnds';
import { DayBloom } from './bloom';
import type { Origin } from './bloom';
import { Because, HotTakes, SINGULAR, TasteTwin } from './community';
import { TasteTvPortable } from './tvport';
import type { TvPortProps } from './tvport';
import { TasteBingo } from './bingo';
import { LeftForYou, QuietFriends } from './left';
import { SoonWidget } from '@/features/soon/SoonWidget';
import { ShelfWidget } from '@/features/addons/ShelfWidget';
import { TheirPicture, shelfPath, useLooks } from '@/features/addons/Shared';
import { isTyped } from '@/features/addons/contract';
import { tintUp } from '@/features/addons/home';
import { fetchNews } from '@/features/addons/share';
import type { News } from '@/features/addons/share';
import { useStored } from '@/features/addons/store';
import { cachedRemote, fetchBlurbs, fetchSkipped, skippedKey } from './data';
import type { FriendEvent } from './data';
import { Toast } from '@/features/notifications/parts';
import { mute, undoBlock, unmute } from '@/features/profile/safety';
import { BlockDialog, MoreMenu, ReportDialog } from '@/features/profile/safetyUi';
import type { Who } from '@/features/profile/safetyUi';
import { AGES, AGE_LABEL } from './layout';
import type { Age, Kind, Media } from './layout';
import {
  Acts,
  Aside,
  BTN,
  Blank,
  Cover,
  Covers,
  EmptyState,
  Head,
  MEDIA_META,
  MediaFilter,
  ON_HOVER,
  Pad,
  Picker,
  Poster,
  SMALL,
  Sub,
  TYPE_LABEL,
  Title,
  tight,
  useOpenItem,
  useWidth
} from './shell';
import {
  ago,
  backlog,
  byMedia,
  finishedYears,
  activeSince,
  dayEvents,
  undatedEvents,
  heatmap,
  inProgress,
  onThisDay,
  ratingStats,
  spinPool,
  tasteLine,
  topThemes,
  yearStats
} from './stats';
import type { Day, Logged } from './stats';
import { titled } from '@/features/library/menuTag';

export type WidgetCtx = {
  userId: string;
  items: Logged[];
  themes: ReadonlyMap<number, readonly string[]>;
  friends: FriendEvent[];
  /** Non-empty when the feed could not load. The tile says so rather than reading empty. */
  friendsError: string;
  /** One clock for the whole page, so twelve widgets cannot disagree about today. */
  now: Date;
  /** `stars` omitted leaves the rating alone; `null` clears it. One write, both columns. */
  finish: (item: Logged, stars?: number | null) => Promise<void>;
  /** `ratedAt` puts a rating back with the date it was first given. */
  setStatus: (item: Logged, status: Status, stars?: number | null, ratedAt?: string | null) => Promise<void>;
  /** Put a title the user has never shelved on the backlog, or take it off again. */
  shelve: (mediaId: number, on: boolean) => Promise<void>;
  /** Save a rating straight from a widget. Quick rate's whole job. */
  rate: (mediaId: number, stars: number) => Promise<void>;
  /** Hide something from the rate queue without rating it. `false` is the undo. */
  skip: (mediaId: number, on: boolean) => Promise<void>;
};

export type WidgetProps = {
  ctx: WidgetCtx;
  media: Media;
  onMedia: (m: Media) => void;
  /** Only the backlog widget reads these; the grid passes them to all of them. */
  age: Age;
  onAge: (a: Age) => void;
  /** Cells wide and tall. Widgets use it to decide what to drop, not to size anything. */
  w: number;
  h: number;
};

/** A one-row tile is 180px tall: enough for a header and one line, and no more. */
const roomy = (h: number) => h >= 2;

/**
 * Run `reset` the moment `on` changes, during render rather than in an effect.
 *
 * Every widget that holds a position — a carousel index, a spin, how far through the
 * backlog you are — has to go back to the start when the media filter changes. Doing
 * it in an effect renders once with the old index against the new list first, which
 * shows the wrong item for a frame. This is React's documented way to adjust state
 * when a prop changes: the re-render happens before anything is painted.
 */
function useResetOn(on: unknown, reset: () => void) {
  const [seen, setSeen] = useState(on);
  if (seen !== on) {
    setSeen(on);
    reset();
  }
}

/** The date a row joined the shelf. There is no "started on" column to read instead. */
/** The open title's size: with the panel's width, less for a long name. */
const titleSize = (title: string, share: number, h: number) => {
  const fit = title.length > 40 ? 0.62 : title.length > 24 ? 0.8 : 1;
  const [lo, k, hi] = h === 1 ? [26, 0.052, 34] : [34, 0.069, 72];
  return `clamp(${Math.round(lo * Math.max(fit, 0.75))}px, ${(share * k * fit).toFixed(2)}cqw, ${Math.round(hi * fit)}px)`;
};

const shelvedOn = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

// ================================================================== on the go

function Continue({ ctx, media, onMedia, w, h }: WidgetProps) {
  const open = useOpenItem();
  const [at, setAt] = useState(0);
  /** The item whose rating step is open. Nothing is written until it closes. */
  const [rating, setRating] = useState<Logged | null>(null);
  /** What was just finished, the stars it got, and the rating it had before. */
  const [undo, setUndo] = useState<{ item: Logged; stars: number | null; was: number; wasAt: string | null } | null>(
    null
  );
  /** A save that did not land. Said in the tile, never as a success toast. */
  const [failed, setFailed] = useState('');

  /**
   * Back to in progress. A skipped rating never moved, so it is left out of the
   * write; a changed one goes back to what it was, dated when it was first given.
   */
  const takeBack = async () => {
    if (!undo) return;
    const { item: was, stars, was: before, wasAt } = undo;
    setUndo(null);
    try {
      await (stars === null
        ? ctx.setStatus(was, STATUS.inProgress)
        : ctx.setStatus(was, STATUS.inProgress, before || null, before ? wasAt : null));
    } catch (e) {
      setFailed(errText(e, 'Could not undo that.'));
    }
  };

  const list = useMemo(() => inProgress(byMedia(ctx.items, media)), [ctx.items, media]);
  // The list shrinks under us when something is marked finished, and a filter change
  // resets to the first item.
  const index = list.length ? at % list.length : 0;
  const item = list[index];

  useResetOn(media, () => {
    setAt(0);
    setRating(null); // the step belongs to an item this filter may not even show
  });

  // one line about each, for the open panel; without it the date it was shelved stands in
  const [blurbs, setBlurbs] = useState<Record<number, string>>({});
  const ids = list.map(i => i.mediaId).sort((a, b) => a - b).join();
  useEffect(() => {
    if (!ids || h === 1) return;
    let alive = true;
    fetchBlurbs(ids.split(',').map(Number))
      .then(b => alive && setBlurbs(b))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ids, h]);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 4500);
    return () => clearTimeout(t);
  }, [undo]);

  if (!item && media === 'all') {
    return (
      <Pad>
        <div className={`my-auto flex flex-col gap-1.5 ${w < 8 ? 'max-w-[74%]' : 'max-w-[62%]'}`}>
          <b className={`leading-[1.1] tracking-[-0.025em] ${h > 1 ? 'text-2xl' : 'text-xl'}`}>
            {ctx.items.length ? 'Nothing on the go' : 'Your home starts here'}
          </b>
          <p className={`text-ink/68 ${h > 1 ? 'text-[15px] leading-[1.45]' : 'text-[14px] leading-[1.35]'}`}>
            Start something and it stays here until you finish it.
          </p>
          <span className="mt-2 flex flex-wrap gap-2">
            {(['game', 'movie', 'book'] as const).map(t => (
              <button key={t} type="button" onClick={() => openAdd(t)} className={`no-drag h-10 px-4.5 ${GHOST}`}>
                Find a {t}
              </button>
            ))}
            {undo && (
              <button type="button" onClick={() => void takeBack()} className={`no-drag h-10 ${GHOST}`}>
                Undo last
              </button>
            )}
          </span>
        </div>
        <span aria-hidden className={`absolute inset-y-5 right-5 flex gap-2.5 ${w < 8 ? 'w-[22%]' : 'w-[34%]'}`}>
          {[0, 1, 2].map(i => <i key={i} className="flex-1 rounded-control border-2 border-dashed border-ink/16" />)}
        </span>
      </Pad>
    );
  }

  if (!item) {
    return (
      <Pad>
        <Head title="On the go" media={media} onMedia={onMedia} />
        <EmptyState
          title={`No ${MEDIA_META[media].label.toLowerCase()} in progress`}
          action={{ label: 'Find something', onClick: () => openAdd(media === 'all' ? null : media) }}
        >
          Start something from your list and it shows up here.
        </EmptyState>
        {/* Marking the last one finished lands here, and the toast below renders only
            when there is an item, so without this the undo would vanish with it. */}
        {undo && (
          <button type="button" onClick={() => void takeBack()} className={`self-start ${SMALL}`}>
            Undo last
          </button>
        )}
      </Pad>
    );
  }

  // As many spines as leave the open one room; the strip at the end turns the page.
  const room = Math.min(8, Math.max(4, w - 3));
  const from = Math.floor(index / room) * room;
  const page = list.slice(from, from + room);
  // the open panel's share of the tile, in cqw: it takes nine parts to each spine's one
  const share = 900 / (8 + page.length);
  const rest = list.length - page.length;

  return (
    <>
      <div className="flex h-full">
        {page.map((d, i) => {
          const on = from + i === index;
          return (
            <div
              key={d.mediaId}
              {...titled(d)}
              className={`relative min-w-0 basis-0 overflow-hidden transition-[flex-grow] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${on ? 'grow-9' : 'grow hover:grow-[1.35]'}`}
            >
              <CoverTint src={d.cover} />
              <span aria-hidden className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_1px_rgba(244,239,234,.08)]" />
              {on ? (
                <div className={`open-in relative flex h-full items-center ${h === 1 ? 'gap-5.5 px-5 py-4' : 'gap-7.5 px-7.5 py-7'}`}>
                  <button
                    type="button"
                    onClick={() => open(d.type, d.mediaId)}
                    aria-label={`Open ${d.title}`}
                    className="no-drag aspect-3/4 shrink-0 cursor-pointer overflow-hidden rounded-[6px] ring-1 ring-ink/13"
                    style={{ width: `min(calc((100cqh - ${h === 1 ? 32 : 56}px) * .75), 42% + 25px)` }}
                  >
                    <Cover src={d.cover} alt={d.title} className="h-full w-full" />
                  </button>
                  <div className={`flex min-w-0 flex-1 flex-col ${h === 1 ? 'gap-1.75' : 'gap-3.5'}`}>
                    <span className="text-body font-semibold text-ink/80">{statusLabel(STATUS.inProgress, d.type)}</span>
                    <button
                      type="button"
                      onClick={() => open(d.type, d.mediaId)}
                      title={d.title}
                      className={`no-drag cursor-pointer break-words pb-[0.06em] text-left font-bold leading-none tracking-[-0.03em] text-balance hover:underline ${h === 1 ? 'line-clamp-2' : 'line-clamp-3'}`}
                      style={{ fontSize: titleSize(d.title, share, h) }}
                    >
                      {d.title}
                    </button>
                    {roomy(h) && (
                      // no blurb: there is no "started on" column, so this says what it knows
                      <span className="line-clamp-2 text-body leading-[1.45] text-ink/80">
                        {blurbs[d.mediaId] || `On your shelf since ${shelvedOn(d.addedAt)}`}
                      </span>
                    )}
                    <div className="mt-1 flex flex-wrap gap-2">
                      <button type="button" onClick={() => open(d.type, d.mediaId)} className={`no-drag ${BTN} h-10 ${h === 1 && w === 6 ? '!px-3' : '!px-4.5'} bg-ink text-ground hover:bg-white`}>
                        Open
                      </button>
                      <button
                        type="button"
                        // opens the rating step; nothing is written until it answers
                        onClick={() => setRating(d)}
                        className={`no-drag ${BTN} h-10 ${h === 1 && w === 6 ? '!px-3' : '!px-4.5'} border border-ink/40 hover:border-white`}
                      >
                        Mark {statusLabel(STATUS.finished, d.type).toLowerCase()}
                      </button>
                    </div>
                  </div>
                  {/* no width and not positioned: the menu is measured against the panel */}
                  <div className={`flex w-0 shrink-0 justify-end self-start ${ON_HOVER} ${h === 1 ? '-ml-5.5' : '-ml-7.5 -mt-3'}`}>
                    <MediaFilter value={media} onPick={onMedia} />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAt(from + i)}
                  aria-label={`Show ${d.title}`}
                  className="no-drag absolute inset-0 flex cursor-pointer items-center justify-center py-4 transition-colors hover:bg-ink/8"
                >
                  <span className="max-h-full truncate text-lead font-bold tracking-[-0.01em] [writing-mode:vertical-rl] rotate-180">
                    {d.title}
                  </span>
                </button>
              )}
            </div>
          );
        })}
        {rest > 0 && (
          <button
            type="button"
            onClick={() => setAt(from + room < list.length ? from + room : 0)}
            aria-label={`${rest} more in progress`}
            className="no-drag w-11 shrink-0 cursor-pointer border-l border-ink/8 text-meta font-bold text-ink/72 hover:bg-ink/6 hover:text-white"
          >
            +{rest}
          </button>
        )}
      </div>

      {rating && (
        <FinishRate
          item={rating}
          onBack={() => setRating(null)}
          onDone={async stars => {
            setRating(null);
            setFailed('');
            try {
              // skipping leaves any rating it already had alone
              await ctx.finish(rating, stars === null ? undefined : stars);
              // only now: a toast saying it was finished must mean it was
              setUndo({ item: rating, stars, was: rating.rating, wasAt: rating.ratedAt });
            } catch (e) {
              setFailed(errText(e, 'Could not save that.'));
            }
          }}
        />
      )}

      {failed && !undo && (
        <div
          role="alert"
          className="absolute bottom-3 right-3 z-30 flex max-w-[calc(100%-24px)] items-center gap-2.5 rounded-card border border-ink/14 bg-raised py-1.5 pl-3 pr-1.5 text-meta font-semibold text-coral-soft"
        >
          <span className="truncate">{failed}</span>
          <button type="button" onClick={() => setFailed('')} aria-label="Dismiss" className={`no-drag ${UNDO}`}>
            OK
          </button>
        </div>
      )}

      {undo && (
        <div
          role="status"
          className="absolute bottom-3 right-3 z-30 flex max-w-[calc(100%-24px)] items-center gap-2.5 rounded-card border border-ink/14 bg-raised py-1.5 pl-3 pr-1.5 text-meta font-semibold"
        >
          <span className="truncate">
            {undo.item.title} · {statusLabel(STATUS.finished, undo.item.type).toLowerCase()}
            {undo.stars !== null && ` · ★ ${undo.stars}`}
          </span>
          <button
            type="button"
            onClick={() => void takeBack()}
            className="no-drag h-6.5 cursor-pointer rounded-control bg-ink/8 px-2.5 text-meta font-extrabold text-coral-soft hover:bg-coral/16"
          >
            Undo
          </button>
        </div>
      )}
    </>
  );
}

// ======================================================================= year so far

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Everything finished in one month, laid over the tile it was picked from. */
function MonthPanel({ title, items, onClose }: { title: string; items: Logged[]; onClose: () => void }) {
  const open = useOpenItem();
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <div
      role="dialog"
      aria-label={`${title}, ${items.length} finished`}
      onKeyDown={e => {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // the panel owns Escape while it is open, not the grid
        onClose();
      }}
      className="twin-card absolute inset-0 z-[6] flex flex-col bg-panel"
    >
      <div className="flex items-center gap-2.5 pb-3 pl-5.5 pr-4 pt-3.5">
        <b className="whitespace-nowrap text-[20px] font-bold tracking-[-0.02em]">{title}</b>
        <span className="min-w-0 flex-1 truncate text-meta text-ink/65">{items.length} finished</span>
        <button ref={close} type="button" onClick={onClose} className={SMALL}>Close</button>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(88px,1fr))] content-start gap-x-3 gap-y-3.5 overflow-y-auto px-5.5 pb-4.5 pt-1 scrollbar-thin">
        {items.map(i => (
          <button key={i.mediaId} {...titled(i)} type="button" onClick={() => open(i.type, i.mediaId)} title={i.title} className="no-drag min-w-0 cursor-pointer text-left">
            <Cover src={i.cover} alt={i.title} className="aspect-3/4 w-full rounded-[6px]" />
            <span className="mt-1.5 block truncate text-[13px] font-bold">{i.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Year({ ctx, media, onMedia, w }: WidgetProps) {
  const [hover, setHover] = useState<number | null>(null);
  // the clicked column; 12 is the "?" one
  const [month, setMonth] = useState<{ at: number; from: HTMLElement } | null>(null);
  useResetOn(media, () => setMonth(null));
  const shown = useMemo(() => byMedia(ctx.items, media), [ctx.items, media]);
  const years = useMemo(() => finishedYears(shown, ctx.now), [shown, ctx.now]);

  // Not persisted, unlike the media filter: a year saved today reads as stale the
  // moment the next one starts, and "this year" is what the widget is for.
  const [year, setYear] = useState(ctx.now.getFullYear());
  // the filter can remove the only year that had anything in it
  const on = years.includes(year) ? year : ctx.now.getFullYear();

  const stats = useMemo(() => yearStats(shown, ctx.now, on), [shown, ctx.now, on]);
  useResetOn(on, () => setMonth(null));

  const inMonth = useMemo(
    () =>
      !month
        ? []
        : shown
            .filter(i => {
              if (!i.finishedAt) return false;
              const d = new Date(i.finishedAt);
              if (d.getFullYear() !== on) return false;
              return month.at === 12 ? i.finishedPrecision === 'year' : i.finishedPrecision !== 'year' && d.getMonth() === month.at;
            })
            .sort((a, b) => a.finishedAt!.localeCompare(b.finishedAt!)),
    [month, shown, on]
  );

  const openCol = (at: number, n: number) =>
    n
      ? {
          role: 'button' as const,
          tabIndex: 0,
          'aria-label': `${at === 12 ? 'No month' : MONTHS[at]}, ${n} finished`,
          onClick: (e: React.MouseEvent<HTMLElement>) => setMonth({ at, from: e.currentTarget }),
          onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            setMonth({ at, from: e.currentTarget });
          },
          style: { cursor: 'pointer' }
        }
      : {};
  const peak = Math.max(1, ...stats.months, stats.undated);

  // hover 12 is the "?" column: finished this year, month never given
  const big = hover === null ? stats.total : hover === 12 ? stats.undated : stats.months[hover];
  // the breakdown follows the hover too, so the bar you are pointing at is explained
  // rather than annotated — a native title tooltip sat over the chart and said less
  const perType = hover === null ? stats.perType : hover === 12 ? stats.undatedTypes : stats.monthTypes[hover];

  return (
    <Pad className="!gap-3">
      <div className="-mr-1.5 flex items-center gap-2">
        {hover === null ? (
          <Picker
            value={on}
            onPick={setYear}
            label="Year"
            tone="title"
            left={12}
            choices={years.map(y => ({
              value: y,
              label: y === ctx.now.getFullYear() ? `${y} so far` : String(y)
            }))}
          />
        ) : (
          <span className="flex h-7 min-w-0 flex-1 items-center truncate text-body font-bold text-ink/72">
            {hover === 12 ? `No month, ${on}` : `${MONTHS[hover]} ${on}`}
          </span>
        )}
        <MediaFilter value={media} onPick={onMedia} />
      </div>

      <div className="flex shrink-0 items-baseline gap-3">
        <span className={`font-bold leading-[0.82] tracking-[-0.055em] tabular-nums ${w === 3 ? 'text-[88px]' : 'text-[112px]'}`}>
          {big}
        </span>
        <span className="text-[16px] text-ink/65">{hover === 12 ? 'with no date' : 'finished'}</span>
      </div>

      <div onMouseLeave={() => setHover(null)} className="flex min-h-0 flex-1 items-end gap-1.25 border-b-2 border-ink/18">
        {[...stats.months, stats.undated].map((n, i) => {
          const loose = i === 12; // finished this year, month never given
          return (
            <div
              key={i}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              title={loose ? `${n} with no month` : undefined}
              className={`no-drag flex h-full min-w-0 flex-1 items-end ${loose ? 'ml-2' : ''} ${loose && !n ? 'hidden' : ''}`}
              {...openCol(i, n)}
            >
              <div
                className={`flex w-full flex-col overflow-hidden rounded-t-[4px] transition-[height,opacity] duration-600 ${
                  loose ? 'min-h-5.5 items-center justify-center border-2 border-b-0 border-dashed border-ink/42 text-meta font-bold text-ink/75' : ''
                }`}
                style={{ height: `${n ? Math.max(6, (n / peak) * 96) : 0}%`, opacity: hover === null || hover === i ? 1 : 0.35 }}
              >
                {loose
                  ? '?'
                  : stats.monthTypes[i].map(k =>
                      k.count ? <span key={k.type} style={{ flexGrow: k.count, flexBasis: 0, background: MEDIA_META[k.type].colour }} /> : null
                    )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 justify-between gap-2.5 text-meta font-bold">
        {perType.map(k => (
          // the picked type stays bright and the rest step back, rather than vanish
          <span key={k.type} className="flex items-center gap-1.75 whitespace-nowrap" style={{ opacity: media === 'all' || media === k.type ? 1 : 0.4 }}>
            <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: MEDIA_META[k.type].colour }} />
            {k.count}
            {w > 3 && ` ${SINGULAR[k.type]}${k.count === 1 ? '' : 's'}`}
          </span>
        ))}
      </div>

      {month && (
        <MonthPanel
          title={month.at === 12 ? 'No date' : new Date(on, month.at, 1).toLocaleDateString(undefined, { month: 'long' })}
          items={inMonth}
          onClose={() => {
            month.from.focus();
            setMonth(null);
          }}
        />
      )}
    </Pad>
  );
}

// ========================================================================== friends

/** What a friend did, as the end of a sentence that starts with their name. */
const DID: Record<FriendEvent['verb'], string> = {
  finished: 'finished it', rated: 'rated it', started: 'started it', shelved: 'shelved it', 'gave up': 'gave up on it',
  'wants to play': 'wants to play it', 'wants to watch': 'wants to watch it', 'wants to read': 'wants to read it'
};

function Friends({ ctx, media, onMedia, w, h }: WidgetProps) {
  const open = useOpenItem();
  const navigate = useNavigate();
  // who was muted or blocked from this tile since the feed loaded, so their rows go at once
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [clearedAt, setClearedAt] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('ra:friends-cleared') || '0');
      return Number.isFinite(v) ? v : 0;
    } catch {
      return 0;
    }
  });
  const [dialog, setDialog] = useState<{ kind: 'block' | 'report'; who: Who } | null>(null);
  const [toast, setToast] = useState<{ text: string; undo: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const { data: news } = useStored(() => fetchNews(), 'news');
  const look = useLooks([...new Set(news?.map(n => n.addon))]);
  const all = useMemo(() => {
    const own = byMedia(ctx.friends, media).map(f => ({ key: f.key, userId: f.userId, muted: f.muted, user: f.user, avatar: f.avatar, at: f.at, title: f.title, rating: f.rating, own: f as FriendEvent | null, news: null as News | null }));
    // an add-on's titles are no game, movie or book
    if (media !== 'all' || !news?.length) return own;
    const theirs = news.map(n => ({ key: n.key, userId: n.who.id, muted: false, user: n.who.username, avatar: n.who.photo, at: n.at, title: n.title, rating: n.rating, own: null, news: n }));
    return [...own, ...theirs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [ctx.friends, media, news]);
  const visible = all.filter(f => !f.muted && !gone.has(f.userId));
  const feed = visible.filter(f => {
    if (!clearedAt) return true;
    const ms = Date.parse(f.at);
    return !Number.isFinite(ms) || ms > clearedAt;
  });
  const hidden = all.length - visible.length;

  const hide = (id: string, on: boolean) =>
    setGone(g => {
      const next = new Set(g);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const offer = (text: string, undo: () => void) => {
    setToast({ text, undo: () => { setToast(null); undo(); } });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 4500);
  };
  const muteThem = async (who: Who) => {
    hide(who.id, true);
    try {
      await mute(who.id);
      offer(`${who.username} muted`, () => { hide(who.id, false); void unmute(who.id); });
    } catch {
      hide(who.id, false);
    }
  };

  const clearFeed = () => {
    const prev = clearedAt;
    const now = Date.now();
    setClearedAt(now);
    try { localStorage.setItem('ra:friends-cleared', String(now)); } catch {}
    offer('Cleared friend activity', () => {
      setClearedAt(prev);
      try { localStorage.setItem('ra:friends-cleared', String(prev)); } catch {}
    });
  };

  return (
    <Pad>
      <Head title="Friends" media={media} onMedia={onMedia}>
        {feed.length > 0 && (
          <button
            type="button"
            onClick={clearFeed}
            className={`no-drag h-7 shrink-0 cursor-pointer rounded-control px-2 text-meta font-bold text-ink/72 hover:bg-ink/9 hover:text-white ${ON_HOVER}`}
          >
            Clear
          </button>
        )}
      </Head>

      {ctx.friendsError ? (
        <EmptyState title="Couldn’t load this" action={{ label: 'Try again', onClick: () => window.dispatchEvent(new Event('ra-friends-activity')) }}>
          {ctx.friendsError}
        </EmptyState>
      ) : !feed.length && !hidden && !ctx.friends.length && !news?.length ? (
        <QuietFriends h={h} />
      ) : !feed.length ? (
        <Blank>
          {hidden
            ? 'Nothing from friends right now.'
            : ctx.friends.length
            ? `Nothing from your friends about ${MEDIA_META[media].label.toLowerCase()} yet.`
            : 'Follow someone and what they log turns up here.'}
        </Blank>
      ) : (
        <div className={`-mx-2.5 min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]! ${w >= 7 ? 'grid grid-cols-2 content-start gap-x-1.5' : 'flex flex-col'}`}>
          {feed.map(f => {
            const who: Who = { id: f.userId, username: f.user, colour: null, photo: f.avatar };
            const of = f.news && look(f.news.addon);
            const shape = of?.addon?.shape ?? 'square';
            const did = f.rating > 0 ? (w === 3 ? `★ ${f.rating}` : `gave it ${f.rating} ${f.rating === 1 ? 'star' : 'stars'}`)
              : !f.news ? DID[f.own!.verb] : f.news.fav ? 'loves it' : of?.addon?.statuses[f.news.status ?? -1] ? `marked it ${of.addon.statuses[f.news.status!]}` : 'added it';
            return (
              <div key={f.key} {...(f.own && titled(f.own))} className="group/row relative grid shrink-0 grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-[13px] rounded-card px-2.5 py-2 hover:bg-ink/5">
                <button
                  type="button"
                  onClick={() => navigate(`/@${f.user}`, { state: { from: 'home' } })}
                  aria-label={`Open ${f.user}'s profile`}
                  title={f.user}
                  className="no-drag h-9.5 w-9.5 cursor-pointer overflow-hidden rounded-full"
                >
                  {f.avatar ? (
                    <img src={f.avatar} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span
                      aria-hidden
                      className="flex h-full w-full items-center justify-center text-body font-bold text-ink-inverse"
                      style={{ background: swatchOf(f.user, null)[2] }}
                    >
                      {f.user.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => (!f.news ? open(f.own!.type, f.own!.mediaId) : navigate(of!.here && !isTyped(f.news.item) ? `/addons/${f.news.addon}/t/${encodeURIComponent(f.news.item)}` : shelfPath(f.user, f.news.addon), { state: { from: 'home' } }))}
                  title={f.title}
                  className="no-drag col-span-2 grid cursor-pointer grid-cols-subgrid items-center text-left"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-body font-bold">{f.title}</span>
                    <span className="mt-0.5 block truncate text-meta text-ink/65">
                      {f.user} {did}, {ago(f.at, ctx.now)}
                    </span>
                    {f.news && (
                      <span className="mt-0.5 flex items-center gap-[7px] text-meta text-ink/65">
                        <i className="size-[9px] shrink-0 rounded-[2px]" style={{ background: tintUp(of?.addon?.color ?? null) }} />
                        <span className="truncate">{of?.addon?.name ?? f.news.addonName}</span>
                      </span>
                    )}
                  </span>
                  {f.news ? <TheirPicture look={of!} src={f.news.picture} title={f.title} className={`justify-self-end rounded-[4px] ${shape === 'square' ? 'size-12.5' : shape === 'portrait' ? 'h-14.5 w-10' : w === 3 ? 'h-9 w-13.5' : 'h-10 w-15'}`} />
                    : <Cover src={f.own!.cover} alt={f.title} className="aspect-3/4 w-10.5 justify-self-end rounded-[4px]" />}
                </button>
                {/* over the end of the words, so it takes no room until the row is pointed at */}
                <span className="absolute right-15 top-1/2 -translate-y-1/2 rounded-control bg-overlay opacity-0 focus-within:z-10 focus-within:opacity-100 group-hover/row:opacity-100">
                <MoreMenu
                  small
                  who={who}
                  muted={false}
                  onMute={() => void muteThem(who)}
                  onReport={() => setDialog({ kind: 'report', who })}
                  onBlock={() => setDialog({ kind: 'block', who })}
                />
                </span>
              </div>
            );
          })}
        </div>
      )}
      {hidden > 0 && (
        <p className="m-0 text-[13px] text-ink/60">
          {hidden} {hidden === 1 ? 'item' : 'items'} hidden from people you muted or blocked
        </p>
      )}
      {dialog?.kind === 'block' && (
        <BlockDialog
          who={dialog.who}
          friends
          onClose={() => setDialog(null)}
          onDone={() => {
            const w = dialog.who;
            setDialog(null);
            hide(w.id, true);
            offer(`${w.username} blocked`, () => { hide(w.id, false); void undoBlock(w.id); });
          }}
        />
      )}
      {dialog?.kind === 'report' && (
        <ReportDialog who={dialog.who} blocked={false} onClose={() => setDialog(null)} onBlocked={() => hide(dialog.who.id, true)} />
      )}
      {toast && createPortal(<Toast text={toast.text} onUndo={toast.undo} ms={4500} onClose={() => setToast(null)} />, document.body)}
    </Pad>
  );
}

// ======================================================================== your taste

/** The sentence is the picture here, so it is as big as its length leaves room for. */
const tasteSize = (line: string, w: number, h: number) => {
  const px = (h === 1 ? [28, 34, 44] : [40, 56, 78])[w < 8 ? 0 : w < 11 ? 1 : 2];
  const n = line.length;
  return Math.max(24, Math.round(n > 34 ? px * Math.sqrt(34 / n) * (n > 50 ? 0.86 : 0.94) : px));
};

function Taste({ ctx, media, onMedia, w, h }: WidgetProps) {
  const themes = useMemo(
    () => topThemes(byMedia(ctx.items, media), ctx.themes, h > 1 ? 8 : 4),
    [ctx.items, ctx.themes, media, h]
  );

  return (
    <div className="relative flex h-full items-center gap-[7%] px-7.5 py-5.5">
      <span
        className={`shrink-0 text-balance font-bold leading-[1.02] tracking-[-0.035em] ${
          themes.length ? (w < 8 ? 'w-[42%]' : 'w-[46%]') : 'w-[70%]'
        }`}
        style={{ fontSize: tasteSize(tasteLine(themes), w, h) }}
      >
        {tasteLine(themes)}
      </span>
      <div className={`flex min-w-0 flex-1 flex-col ${h === 1 ? 'mt-5.5 gap-2.25' : 'mt-8.5 gap-3.75'}`}>
        {themes.map(t => (
          // not a button: a theme is not a page, and a row that looks clickable and
          // is not is worse than one that plainly is not
          <div key={t.name} className="grid grid-cols-[minmax(86px,42%)_minmax(0,1fr)] items-center gap-3.5 text-meta font-bold leading-none">
            <span className="truncate pb-px" title={t.name}>{t.name}</span>
            <span role="img" aria-label={`${Math.round(t.share * 100)}% of your top theme`} className="flex h-2 overflow-hidden rounded-[4px] bg-ink/9">
              {(['game', 'movie', 'book'] as const).map(k => (
                <span key={k} style={{ width: `${(t.types[k] / t.score) * t.share * 100}%`, background: MEDIA_META[k].colour }} />
              ))}
            </span>
          </div>
        ))}
      </div>
      {/* no width and not positioned: the menu is measured against the tile */}
      <div className="-mr-3.5 -mt-2 ml-[calc(14px-7%)] flex w-0 shrink-0 justify-end self-start">
        <MediaFilter value={media} onPick={onMedia} />
      </div>
    </div>
  );
}

// ====================================================================== your ratings

function Ratings({ ctx, media, onMedia }: WidgetProps) {
  const [hover, setHover] = useState<number | null>(null);
  const stats = useMemo(() => ratingStats(byMedia(ctx.items, media)), [ctx.items, media]);
  const peak = Math.max(1, ...stats.halves);

  return (
    <div className="flex h-full gap-6.5 pb-4.5 pl-5.5 pr-4 pt-3.5">
      <div className="flex w-28 shrink-0 flex-col">
        <span className="whitespace-nowrap text-body font-bold leading-7 text-ink/72">Your ratings</span>
        <span className="mt-auto text-[56px] font-bold leading-[0.95] tracking-[-0.05em] tabular-nums">
          {hover !== null ? stats.halves[hover] : stats.rated ? stats.avg.toFixed(1) : '—'}
        </span>
        <span className="mt-1.25 truncate text-meta text-ink/65">
          {hover !== null ? `rated ★ ${(hover + 1) / 2}` : `${stats.rated} rated`}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-end">
        <MediaFilter value={media} onPick={onMedia} />
        <div onMouseLeave={() => setHover(null)} className="flex min-h-0 w-full flex-1 gap-1 border-b-2 border-ink/18">
          {stats.halves.map((n, i) => (
            <div
              key={i}
              role="img"
              aria-label={`${n} rated ${(i + 1) / 2}`}
              onMouseEnter={() => setHover(i)}
              className="no-drag flex min-w-0 flex-1 flex-col justify-end"
            >
              <span
                className="rounded-[3px] bg-gold transition-[height,opacity] duration-300"
                style={{ height: n ? `${Math.max(5, (n / peak) * 100)}%` : 3, opacity: hover === null || hover === i ? 1 : 0.35 }}
              />
              {/* only the whole stars are named: ten labels do not fit under ten thin bars */}
              <span className="h-5 shrink-0 text-center text-[13px] font-bold leading-5">{i % 2 ? (i + 1) / 2 : ''}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ========================================================================= activity

/** The gap between the heatmap's squares, and the line the month names take under them. */
const CELL_GAP = 3;
const LABEL = 20;

/** The clickable day within 12px of a point, closest first: a 24px target around a small square. */
export function nearestDay(box: Element, x: number, y: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = 12;
  for (const el of box.querySelectorAll<HTMLElement>('[data-day][role=button]')) {
    const r = el.getBoundingClientRect();
    const d = Math.hypot((r.left + r.right) / 2 - x, (r.top + r.bottom) / 2 - y);
    if (d <= least) [best, least] = [el, d];
  }
  return best;
}

/** What the current filter calls one day's worth of activity. */
const NOUN: Record<Media, string> = { all: 'thing', game: 'game', movie: 'movie', book: 'book' };

/** The two year arrows, which sit either side of the year. */
const STEP_BTN =
  'flex h-7 w-7 cursor-pointer items-center justify-center rounded-control transition-colors ' +
  'hover:bg-ink/9 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent';

/** The bloom key for the finishes with no day of their own. */
const UNDATED = '?';

function Activity({ ctx, media, onMedia, w, h }: WidgetProps) {
  const [hover, setHover] = useState<number | null>(null);
  /** The open day panel: which day, where on the tile it grew from, and what to
   *  hand the focus back to when it closes. */
  const [bloom, setBloom] = useState<{ day: string; at: Origin; from: HTMLElement } | null>(null);
  const tile = useRef<HTMLDivElement>(null);
  const opens = (c: Day) => c.n > 0 && !c.future;
  const thisYear = ctx.now.getFullYear();
  const [year, setYear] = useState(thisYear);
  const since = useMemo(() => activeSince(ctx.items, ctx.now), [ctx.items, ctx.now]);
  // Clamped on the way out rather than trusted: `since` only drops as the library
  // loads, so a tile that mounted empty starts on a year it is then allowed to be on.
  const shown = Math.min(thisYear, Math.max(since, year));
  const map = useMemo(
    () => heatmap(byMedia(ctx.items, media), ctx.now, shown),
    [ctx.items, ctx.now, media, shown]
  );
  const lastDay = map.cells.findLast(opens);
  const { rgb } = MEDIA_META[media];
  // a tall tile that is not a long one draws the year as two halves, one over the other
  const bands = h > 1 && w < 10 ? 2 : 1;
  const cols = Math.ceil(map.cols / bands);
  /** Where a band starts in the cells: the first one is short by the days before 1 January. */
  const startOf = (b: number) => Math.max(0, b * cols * 7 - map.lead);
  /** The first full week of each month, for the names under the grid. */
  const months = useMemo(
    () => map.cells.flatMap((c, i) => (c.day.endsWith('-01') ? [Math.ceil((i + map.lead) / 7)] : [])),
    [map]
  );

  const step = (d: number) => {
    setHover(null); // the cell under the pointer belongs to the year being left
    setBloom(null); // and so does the open day
    setYear(Math.min(thisYear, Math.max(since, shown + d)));
  };

  // a day in Games is not the same day in All media, so the panel cannot survive it
  useResetOn(media, () => setBloom(null));

  // UNDATED is finishes this year with no real day
  const shownEvents = useMemo(
    () =>
      !bloom
        ? []
        : bloom.day === UNDATED
          ? undatedEvents(byMedia(ctx.items, media), shown)
          : dayEvents(byMedia(ctx.items, media), bloom.day),
    [bloom, ctx.items, media, shown]
  );

  /**
   * Where the circle grows from, in the tile's own coordinates.
   *
   * Divided by the tile's scale: the add sheet draws widgets at half size, and a
   * centre measured in screen pixels would put the origin off the tile entirely.
   */
  const originOf = (cell: HTMLElement): Origin => {
    const el = tile.current!;
    const box = el.getBoundingClientRect();
    // A tile with no laid-out width makes this 0/0. Unguarded that is NaN, which is
    // not an error anywhere — it is a clip-path the browser drops, so the panel opens
    // invisible and the tile looks like it swallowed the click.
    const ratio = box.width / el.offsetWidth;
    const k = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    const c = cell.getBoundingClientRect();
    return { x: (c.left + c.width / 2 - box.left) / k, y: (c.top + c.height / 2 - box.top) / k };
  };

  const cell = hover === null || hover >= map.cells.length ? null : map.cells[hover];
  const days = `${map.active} active ${map.active === 1 ? 'day' : 'days'}`;
  const [big, small] = cell
    ? [
        new Date(`${cell.day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
        cell.n ? `${cell.n} ${NOUN[media]}${cell.n === 1 ? '' : 's'}` : 'nothing'
      ]
    : shown !== thisYear
      // a finished year has no run ending today, so it reports its total instead
      ? [days, `in ${shown}`]
      : [map.streak ? `${map.streak} day streak` : 'No streak yet', `${days} so far`];
  // one long row has the width to put the words beside the squares instead of above
  const beside = h === 1 && w >= 10;

  return (
    <Pad ref={tile} className={beside ? '!flex-row !gap-7.5 !py-4.5' : '!gap-2 !py-3.5'}>
      <div className={beside ? 'flex w-59 shrink-0 flex-col justify-between' : 'flex min-h-8 shrink-0 items-center justify-between gap-4'}>
        <div className="-ml-2 flex shrink-0 items-center">
          <button type="button" onClick={() => step(-1)} disabled={shown <= since} aria-label="Previous year" className={`no-drag ${STEP_BTN}`}>
            <ChevronLeft size={13} />
          </button>
          <span aria-live="polite" className="text-body font-bold tabular-nums">{shown}</span>
          <button type="button" onClick={() => step(1)} disabled={shown >= thisYear} aria-label="Next year" className={`no-drag ${STEP_BTN}`}>
            <ChevronRight size={13} />
          </button>
          <MediaFilter value={media} onPick={onMedia} left={104} />
        </div>
        <div className={`flex min-w-0 whitespace-nowrap ${beside ? 'flex-col gap-0.5' : 'items-baseline gap-3'}`}>
          <span data-says className={`font-bold tracking-[-0.03em] ${beside ? 'leading-none' : 'text-[26px]'}`} style={beside ? { fontSize: Math.min(44, Math.round(500 / big.length)) } : undefined}>{big}</span>
          <span className="truncate text-meta text-ink/65">{small}</span>
          {map.undated > 0 && (
            <button
              type="button"
              data-undated=""
              onClick={e => setBloom({ day: UNDATED, at: originOf(e.currentTarget), from: e.currentTarget })}
              className={`no-drag ${beside ? 'self-start' : ''} cursor-pointer text-meta font-bold underline decoration-ink/35 underline-offset-3 hover:decoration-white`}
            >
              {map.undated} with no date
            </button>
          )}
        </div>
      </div>

      <div
        data-days
        onMouseLeave={() => setHover(null)}
        onClick={e => {
          // the squares are 10 to 15px, so a click just beside one still counts
          if (!(e.target as Element).closest('[role=button]')) nearestDay(e.currentTarget, e.clientX, e.clientY)?.click();
        }}
        className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden [container-type:size]"
      >
        <div
          key={`${shown}${media}`}
          style={{
            ['--cell' as string]: `min((100cqw - ${(cols - 1) * CELL_GAP}px) / ${cols}, (100cqh - ${bands * (18 + LABEL) + (bands - 1) * 8}px) / ${7 * bands})`
          }}
        >
          {Array.from({ length: bands }, (_, b) => (
            <div key={b} className={b ? 'mt-2' : ''}>
              <div
                className="grid grid-flow-col"
                style={{ gap: CELL_GAP, gridTemplateRows: 'repeat(7, var(--cell))', gridAutoColumns: 'var(--cell)' }}
              >
                {map.cells.slice(startOf(b), startOf(b + 1)).map((c, k) => {
                  const i = startOf(b) + k;
                  const at = i + map.lead;
                  return (
                    <span
                      key={c.day}
                      role={opens(c) ? 'button' : undefined}
                      data-stop={opens(c) ? '' : undefined}
                      // one stop for Tab; the arrow keys go from day to day
                      tabIndex={opens(c) ? (c === lastDay ? 0 : -1) : undefined}
                      aria-label={opens(c) ? `${c.day}, ${c.n} logged` : undefined}
                      onMouseEnter={c.future ? undefined : () => setHover(i)}
                      onFocus={opens(c) ? () => setHover(i) : undefined}
                      onBlur={opens(c) ? () => setHover(null) : undefined}
                      onClick={opens(c) ? e => setBloom({ day: c.day, at: originOf(e.currentTarget), from: e.currentTarget }) : undefined}
                      onKeyDown={
                        opens(c)
                          ? e => {
                              const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
                              if (by) {
                                e.preventDefault();
                                const days = [...e.currentTarget.closest('[data-days]')!.querySelectorAll<HTMLElement>('[data-stop]')];
                                days[days.indexOf(e.currentTarget) + by]?.focus();
                                return;
                              }
                              if (e.key !== 'Enter' && e.key !== ' ') return;
                              e.preventDefault();
                              setBloom({ day: c.day, at: originOf(e.currentTarget), from: e.currentTarget });
                            }
                          : undefined
                      }
                      data-day={c.day}
                      className={c.n ? 'heat-in' : undefined}
                      style={{
                        // the year starts on its own weekday; everything after it flows on
                        gridRowStart: i === 0 ? map.lead + 1 : undefined,
                        animationDelay: c.n ? `${Math.floor(at / 7) * 13 + (at % 7) * 20}ms` : undefined,
                        cursor: opens(c) ? 'pointer' : 'default',
                        borderRadius: 'calc(var(--cell) / 4.5)',
                        background: c.future
                          ? 'rgba(255,255,255,.025)'
                          : c.n
                            ? `rgba(${rgb},${level(c.n, map.max)})`
                            : 'rgba(255,255,255,.06)',
                        boxShadow: hover === i ? '0 0 0 2px var(--color-panel)' : undefined,
                        transform: hover === i ? 'scale(1.55)' : undefined,
                        transition: 'background .2s, transform .12s',
                        pointerEvents: c.future ? 'none' : undefined
                      }}
                    />
                  );
                })}
              </div>
              <div aria-hidden className="relative text-[13px] font-semibold text-ink/62" style={{ height: LABEL, lineHeight: `${LABEL}px` }}>
                {months.map((col, m) =>
                  Math.floor(col / cols) === b ? (
                    <span key={m} className="absolute" style={{ left: `calc(${col % cols} * (var(--cell) + ${CELL_GAP}px))` }}>{MONTHS[m]}</span>
                  ) : null
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {bloom && (
        <DayBloom
          day={bloom.day === UNDATED ? `${shown}-01-01` : bloom.day}
          heading={bloom.day === UNDATED ? 'No date' : undefined}
          events={shownEvents}
          media={media}
          h={h}
          origin={bloom.at}
          onClose={() => {
            // the square is a button; closing the panel has to put the keyboard back
            // where it was rather than at the top of the document
            bloom.from.focus();
            setBloom(null);
          }}
        />
      )}
    </Pad>
  );
}

/**
 * Three filled steps against the busiest day in the current filter, as an alpha.
 *
 * Thirds by ceiling, not by threshold: with a busiest day of 3, one entry has to land
 * in the first step rather than the second.
 */
function level(n: number, max: number): number {
  if (max <= 0) return 0;
  return [0, 0.3, 0.6, 1][Math.min(3, Math.ceil((n / max) * 3))];
}

// ======================================================================= favourites

function Favourites({ ctx, media, onMedia, w, h }: WidgetProps) {
  const open = useOpenItem();
  const [at, setAt] = useState(0);
  const favs = useMemo(() => byMedia(ctx.items, media).filter(i => i.favourited), [ctx.items, media]);
  const [box, width] = useWidth();
  /** Which way the last page turn went; 0 before any, so nothing slides on load. */
  const [dir, setDir] = useState(0);
  const [failed, setFailed] = useState('');
  useResetOn(media, () => setAt(0));

  if (!favs.length) {
    return (
      <Pad>
        <Head title="Favourites" media={media} onMedia={onMedia} />
        <EmptyState title="No favourites yet" action={{ label: 'Find a title', onClick: () => openAdd() }}>
          Heart the games, movies and books you love and they’ll sit here.
        </EmptyState>
      </Pad>
    );
  }

  // as many near-full-size covers as the room beside the count holds
  const left = w < 6 ? 136 : 178;
  const room = (width || w * 102 - 16) - left - 22;
  const base = h > 1 ? 127 : 111;
  const across = Math.max(1, Math.floor((room + 10) / (base + 10)));
  const cw = Math.min((room - (across - 1) * 10) / across, base * 1.13);
  const per = across * h;
  const pages = Math.ceil(favs.length / per);
  const page = Math.min(at, pages - 1);
  const turn = (d: number) => {
    setDir(d);
    setAt((page + d + pages) % pages);
  };

  return (
    <div ref={box} className="flex h-full">
      <div className="flex shrink-0 flex-col pb-4 pl-5.5 pr-2 pt-3.5" style={{ width: left }}>
        <div className="-ml-[9px] flex">
          <MediaFilter value={media} onPick={onMedia} left={12} />
        </div>
        <span className="mt-auto text-[44px] font-bold leading-none tracking-[-0.04em] tabular-nums">{favs.length}</span>
        <span className="mt-0.75 text-body font-bold text-ink/72">{favs.length === 1 ? 'Favourite' : 'Favourites'}</span>
        {pages > 1 && (
          <span className="-ml-2 mt-1.5 flex items-center gap-0.5">
            <button type="button" onClick={() => turn(-1)} aria-label="Previous favourites" className={`no-drag ${STEP_BTN}`}>
              <ChevronLeft size={13} />
            </button>
            <span aria-live="polite" className="whitespace-nowrap text-[13px] font-bold text-ink/70 tabular-nums">{page + 1} of {pages}</span>
            <button type="button" onClick={() => turn(1)} aria-label="Next favourites" className={`no-drag ${STEP_BTN}`}>
              <ChevronRight size={13} />
            </button>
          </span>
        )}
        {failed && <span role="alert" className="mt-1 text-[13px] text-coral-soft">{failed}</span>}
      </div>
      <div
        key={page}
        className="grid content-center gap-2.5"
        style={{ gridTemplateColumns: `repeat(${across}, ${cw.toFixed(1)}px)`, gridAutoRows: h > 1 ? 169 : 148 }}
      >
        {favs.slice(page * per, page * per + per).map((f, i) => (
          <div
            key={f.mediaId}
            {...titled(f)}
            className={`group/fav relative min-w-0 ${dir ? 'slide-in' : ''}`}
            style={{ ['--dx' as string]: `${dir * 70}px`, animationDelay: `${(dir > 0 ? i % across : across - 1 - (i % across)) * 28}ms` }}
          >
            <button
              type="button"
              onClick={() => open(f.type, f.mediaId)}
              title={f.title}
              aria-label={`Open ${f.title}`}
              className="peer no-drag relative block h-full w-full cursor-pointer overflow-hidden rounded-[6px] ring-1 ring-ink/13"
            >
              <Cover src={f.cover} alt={f.title} className="h-full w-full" />
              <span aria-hidden className="absolute inset-x-0 bottom-0 translate-y-[101%] truncate bg-ground px-[9px] py-1.5 text-left text-[13px] font-bold transition-transform duration-200 group-hover/fav:translate-y-0 in-focus-visible:translate-y-0">
                {f.title}
              </span>
            </button>
            <button
              type="button"
              aria-label={`Remove ${f.title} from favourites`}
              onClick={async () => {
                try {
                  await setShelfState(ctx.userId, f.mediaId, { favourited: false });
                  setFailed('');
                } catch (e) {
                  setFailed(errText(e, 'Could not save that.'));
                }
              }}
              className="no-drag absolute right-1.5 top-1.5 flex h-8 w-8 cursor-pointer items-center justify-center rounded-control bg-ground/80 text-coral opacity-0 transition-opacity focus-visible:opacity-100 group-hover/fav:opacity-100"
            >
              <Heart size={16} on />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ====================================================================== on this day

function OnThisDay({ ctx, media, onMedia, w, h }: WidgetProps) {
  const [at, setAt] = useState(0);
  const memories = useMemo(() => onThisDay(byMedia(ctx.items, media), ctx.now), [ctx.items, ctx.now, media]);
  useResetOn(media, () => setAt(0));
  const memory = memories.length ? memories[at % memories.length] : null;
  const head = <Head title="On this day" media={media} onMedia={onMedia} bare={tight(w, h)} />;

  if (!memory) {
    return (
      <Pad>
        {head}
        <EmptyState title="Nothing on this date yet" action={{ label: 'Log something', onClick: () => openAdd() }}>
          Come back next year.
        </EmptyState>
      </Pad>
    );
  }
  return (
    <Poster item={memory.item} w={w} h={h} head={head}>
      <Sub>
        In {new Date(memory.when).getFullYear()}, you {memory.verb === 'Added' ? 'put it on your list' : memory.verb === 'Rated' ? `gave it ${memory.item.rating} ${memory.item.rating === 1 ? 'star' : 'stars'}` : `${statusLabel(STATUS.finished, memory.item.type).toLowerCase()} it`}
      </Sub>
      {memories.length > 1 && (
        <Acts>
          <button type="button" onClick={() => setAt(a => a + 1)} className={SMALL}>
            {memories.every(m => m.years === memory.years) ? 'Another' : 'Another year'}
          </button>
        </Acts>
      )}
    </Poster>
  );
}

// ===================================================================== backlog check

function Nudge({ ctx, media, onMedia, age, onAge, w, h }: WidgetProps) {
  const navigate = useNavigate();
  const [done, setDone] = useState<{ kept: number; dropped: number }>({ kept: 0, dropped: 0 });
  const [seen, setSeen] = useState<number[]>([]);
  /** One picked from "Next in line", ahead of its turn. */
  const [front, setFront] = useState(0);

  const stale = useMemo(
    () => backlog(byMedia(ctx.items, media), ctx.now, age),
    [ctx.items, ctx.now, media, age]
  );
  const [failed, setFailed] = useState('');
  const reset = () => {
    setSeen([]);
    setDone({ kept: 0, dropped: 0 });
    setFailed('');
  };
  // widening the window brings back items already judged, so the run starts over
  useResetOn(`${media}/${age}`, reset);

  const left = stale.filter(i => !seen.includes(i.mediaId));
  const item = left.find(i => i.mediaId === front) ?? left[0];
  const next = w < 7 ? [] : left.filter(i => i !== item).slice(0, w - 4);
  const wide = next.length > 1;

  const picker = (
    <Picker
      value={age}
      onPick={onAge}
      label="Sitting for"
      bare={!!item && (w <= 4 || wide)}
      choices={AGES.map(a => ({ value: a, label: AGE_LABEL[a] }))}
    />
  );
  const head = item && wide ? (
    <div className="flex h-7 items-center"><Title>Backlog check</Title></div>
  ) : (
    <Head title="Backlog check" media={media} onMedia={onMedia} bare={tight(w, h)}>
      {!item && picker}
    </Head>
  );

  if (!stale.length) {
    return (
      <Pad>
        {head}
        <EmptyState title="Your list is fresh" action={{ label: 'View your list', onClick: () => navigate('/home', { state: { page: { all: 1, game: 1, movie: 2, book: 3 }[media] } }) }}>
          Nothing has been sitting there {AGE_LABEL[age].toLowerCase()}. Yet.
        </EmptyState>
      </Pad>
    );
  }
  if (!item) {
    return (
      <Pad>
        {head}
        <EmptyState title="List sorted." action={{ label: 'Start over', onClick: reset }}>
          {done.kept} kept, {done.dropped} dropped.
        </EmptyState>
      </Pad>
    );
  }
  return (
    <Poster
      item={item}
      w={w}
      h={h}
      head={head}
      aside={wide && (
        <Aside label="Next in line" menu={<MediaFilter value={media} onPick={onMedia} />}>
          <Covers items={next} says={i => `Bring up ${i.title}`} onPick={i => setFront(i.mediaId)} look="h-28 w-21" />
        </Aside>
      )}
    >
      <Sub>{failed ? <span role="alert" className="text-coral-soft">{failed}</span> : <>Since {new Date(item.addedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</>}</Sub>
      <Acts>
        <button
          type="button"
          onClick={() => {
            setFailed('');
            setSeen(s => [...s, item.mediaId]);
            setDone(d => ({ ...d, kept: d.kept + 1 }));
          }}
          className={SMALL}
        >
          Keep
        </button>
        <button
          type="button"
          onClick={async () => {
            setFailed('');
            try {
              await ctx.setStatus(item, STATUS.gaveUp);
            } catch (e) {
              return setFailed(errText(e, 'Could not save that.'));
            }
            setSeen(s => [...s, item.mediaId]);
            setDone(d => ({ ...d, dropped: d.dropped + 1 }));
          }}
          className={SMALL}
        >
          Drop
        </button>
        <span className={ON_HOVER}>{picker}</span>
      </Acts>
    </Poster>
  );
}

// ======================================================================== can't pick

/** The reel's run, matching .reel in index.css. */
const SPIN_MS = 1700;
const anyOf = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

function Spin({ ctx, media, onMedia, w, h }: WidgetProps) {
  const open = useOpenItem();
  const reduced = useReducedMotion();
  const pool = useMemo(() => spinPool(byMedia(ctx.items, media)), [ctx.items, media]);
  const [pick, setPick] = useState<number | null>(null);
  /** What "Start it" started. Held here, because starting it takes it out of the pool. */
  const [started, setStarted] = useState<Logged | null>(null);
  const [failed, setFailed] = useState('');
  /** The covers going past, the one being left first and the one being landed on last. */
  const [reel, setReel] = useState<Logged[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useResetOn(media, () => {
    setPick(null);
    setStarted(null);
    setReel(null);
    setFailed('');
  });
  useEffect(() => clearTimeout(timer.current), [media]);

  const item = started ?? pool.find(i => i.mediaId === pick) ?? pool[0] ?? null;

  const head = <Head title="Can’t pick?" media={media} onMedia={onMedia} bare={tight(w, h)} />;

  if (!item) {
    return (
      <Pad>
        {head}
        <EmptyState
          title="Your list is empty"
          action={{ label: 'Add something', onClick: () => openAdd(media === 'all' ? null : media) }}
        >
          Enviable.
        </EmptyState>
      </Pad>
    );
  }

  const spin = () => {
    const others = pool.filter(i => i.mediaId !== item.mediaId);
    if (reel || !others.length) return;
    setFailed('');
    const to = anyOf(others);
    const land = () => {
      setPick(to.mediaId);
      setStarted(null);
      setReel(null);
    };
    if (reduced) return land();
    setReel([item, ...Array.from({ length: 11 }, () => anyOf(others)), to]);
    timer.current = setTimeout(land, SPIN_MS);
  };

  return (
    // the covers are fetched as the pointer arrives, so the first spin is not a blank one
    <div className="h-full" onPointerEnter={() => pool.slice(0, 16).forEach(i => i.cover && (new Image().src = i.cover))}>
      <Poster
        item={item}
        w={w}
        h={h}
        head={head}
        title={reel ? 'Spinning…' : undefined}
        pic={
          reel && (
            <span className="reel flex flex-col" style={{ height: `${reel.length * 100}%`, ['--to' as string]: `${(-100 * (reel.length - 1)) / reel.length}%` }}>
              {reel.map((r, i) => <Cover key={i} src={r.cover} alt="" className="min-h-0 w-full flex-1" />)}
            </span>
          )
        }
      >
        <Sub>
          {failed
            ? <span role="alert" className="text-coral-soft">{failed}</span>
            : reel
            ? 'Let’s see'
            : started
              ? `${statusLabel(STATUS.inProgress, item.type)} now. Good pick.`
              : [TYPE_LABEL[item.type], item.releaseDate?.slice(0, 4)].filter(Boolean).join(', ')}
        </Sub>
        <Acts>
          <button
            type="button"
            onClick={spin}
            aria-disabled={!!reel}
            className={`${SMALL} !border-coral bg-coral text-ink-inverse hover:bg-coral-hover`}
          >
            Spin
          </button>
          <button
            type="button"
            disabled={!!reel}
            onClick={async () => {
              if (started) return open(item.type, item.mediaId);
              setFailed('');
              try {
                await ctx.setStatus(item, STATUS.inProgress);
                setStarted(item);
              } catch (e) {
                setFailed(errText(e, 'Could not save that.'));
              }
            }}
            className={SMALL}
          >
            {started ? 'Open' : 'Start it'}
          </button>
        </Acts>
      </Poster>
    </div>
  );
}

// ============================================================================= index

// ======================================================================= quick rate

/** When it was finished, said only as exactly as it was given. */
function finishedOn(i: Logged, now: Date): string {
  if (!i.finishedAt) return ', no date';
  const d = new Date(i.finishedAt);
  const year = d.getFullYear() === now.getFullYear() ? undefined : ('numeric' as const);
  if (i.finishedPrecision === 'year') return ` in ${d.getFullYear()}`;
  if (i.finishedPrecision === 'month') return ` in ${d.toLocaleDateString(undefined, { month: 'long', year })}`;
  return ` ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year })}`;
}

function QuickRate({ ctx, media, onMedia, w, h }: WidgetProps) {
  /** The last thing done, and how to take it back. Only ever the most recent one. */
  const [last, setLast] = useState<{ item: Logged; stars: number | null } | null>(null);
  /** Handled in this session. The shelf cache catches up a moment later. */
  const [done, setDone] = useState<ReadonlySet<number>>(new Set());
  /**
   * Skipped on an earlier visit. Its own fetch, so a database without the column yet
   * costs this tile its memory and nothing else.
   */
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(
    () => cachedRemote<ReadonlySet<number>>(skippedKey(libraryOwner())) ?? new Set()
  );

  useEffect(() => {
    let alive = true;
    fetchSkipped(libraryOwner())
      .then(s => alive && setSkipped(s))
      .catch(() => {}); // no memory of skips is a worse tile, not a broken one
    return () => {
      alive = false;
    };
  }, []);

  const queue = useMemo(
    () =>
      byMedia(ctx.items, media)
        .filter(
          i =>
            i.status === STATUS.finished &&
            !i.rating &&
            !skipped.has(i.mediaId) &&
            !done.has(i.mediaId)
        )
        // newest finish first: the thing you just put down is the one you have an
        // opinion about
        .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '')),
    [ctx.items, media, done, skipped]
  );

  useResetOn(media, () => setLast(null));

  const item = queue[0];
  const mark = (id: number, on: boolean) =>
    setDone(s => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  /** It didn't save: back in the queue, and nothing claims otherwise. */
  const undone = (it: Logged) => {
    mark(it.mediaId, false);
    setLast(l => (l?.item.mediaId === it.mediaId ? null : l));
  };

  const give = async (it: Logged, stars: number) => {
    mark(it.mediaId, true);
    setLast({ item: it, stars });
    await ctx.rate(it.mediaId, stars).catch(() => undone(it));
  };

  const skip = async (it: Logged) => {
    mark(it.mediaId, true);
    setLast({ item: it, stars: null });
    await ctx.skip(it.mediaId, true).catch(() => undone(it));
  };

  const undo = async () => {
    if (!last) return;
    const { item: it, stars } = last;
    setLast(null);
    mark(it.mediaId, false); // back to the front of the queue, newest finish first
    // 0 is unrated, and the shelf write stores it as nothing, so this clears
    // rather than scoring it zero
    await (stars === null ? ctx.skip(it.mediaId, false) : ctx.rate(it.mediaId, 0)).catch(() =>
      mark(it.mediaId, true)
    );
  };

  const kind = media as 'game' | 'movie' | 'book';
  const head = (
    <Head title={last && w <= 4 ? '' : 'Quick rate'} media={media} onMedia={onMedia} bare={tight(w, h) || (w === 4 && !!last)}>
      {last && (
        <button
          type="button"
          onClick={() => void undo()}
          title={`${last.stars === null ? 'Skipped' : `Rated ★ ${last.stars}`} ${last.item.title}. Click to undo`}
          className="no-drag flex h-7 min-w-0 max-w-45 cursor-pointer items-center gap-1.5 rounded-control px-2 text-meta transition-colors hover:bg-ink/9"
        >
          <span className="truncate text-ink/60">
            {last.stars === null ? `Skipped ${last.item.title}` : `Rated ${last.item.title}`}
          </span>
          <span className="shrink-0 font-bold underline">Undo</span>
        </button>
      )}
    </Head>
  );

  if (!item) {
    return (
      <Pad>
        {head}
        <EmptyState title="Nothing to rate" action={{ label: 'Log something', onClick: () => openAdd() }}>
          {media === 'all'
            ? 'Everything you’ve finished has a rating.'
            : `Every ${SINGULAR[kind]} you’ve finished has a rating.`}
        </EmptyState>
      </Pad>
    );
  }
  return (
    <Poster item={item} w={w} h={h} head={head}>
      <Sub>
        {statusLabel(STATUS.finished, item.type)}{finishedOn(item, ctx.now)}
      </Sub>
      <Acts className={`no-drag ${h === 1 ? 'justify-between' : '!gap-3.5'}`}>
        {/* keyed, or the hover from the last title carries onto the next and a double
            click rates both */}
        <StarPicker key={item.mediaId} value={0} size={w > 3 ? 26 : h === 1 ? 19 : 22} gap={w > 3 ? 4 : 3} onPick={n => void give(item, n)} />
        <button
          type="button"
          onClick={() => void skip(item)}
          className="cursor-pointer text-meta font-bold text-ink/62 transition-colors hover:text-white"
        >
          Skip
        </button>
      </Acts>
    </Poster>
  );
}

// ======================================================================== loose ends

function LooseEnds({ media, onMedia, w, h }: WidgetProps) {
  const navigate = useNavigate();
  const { ends, failed, retry } = useLooseEnds();
  const next = useNext({ page: 0 });
  const list = (ends ?? []).filter(z => media === 'all' || z.type === media);
  const cols = w >= 11 ? 4 : w >= 8 ? 3 : w >= 6 ? 2 : 1;
  const shown = list.slice(0, cols * h);

  return (
    <Pad className="!gap-2 !pb-4 !pt-3">
      <Head title="Loose ends" media={media} onMedia={onMedia} bare={w === 4}>
        {list.length > 0 && (
          <button type="button" onClick={() => navigate('/loose', { state: { kind: media } })} className={`${QUIET_LINK} order-1 mx-1.5`}>
            {list.length > shown.length ? `See all ${list.length}` : 'See all'}
          </button>
        )}
      </Head>
      {shown.length ? (
        <div className="grid min-h-0 flex-1 gap-x-5.5 gap-y-3.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {shown.map(z => <NextCard key={z.id} z={z} next={next} />)}
        </div>
      ) : failed ? (
        <EmptyState title="Couldn’t load your series" action={{ label: 'Try again', onClick: () => void retry() }}>Something went wrong on our side.</EmptyState>
      ) : ends ? (
        <EmptyState title="No loose ends">Start a series and the next one waits here.</EmptyState>
      ) : (
        <div aria-busy="true" aria-label="Loading your series" className="flex-1" />
      )}
      {next.toast}
    </Pad>
  );
}

const BODIES: Record<Kind, (p: TvPortProps) => React.ReactElement> = {
  continue: Continue,
  year: Year,
  friends: Friends,
  taste: Taste,
  ratings: Ratings,
  streak: Activity,
  favs: Favourites,
  otd: OnThisDay,
  nudge: Nudge,
  spin: Spin,
  hot: HotTakes,
  because: Because,
  twin: TasteTwin,
  qrate: QuickRate,
  tvport: TasteTvPortable,
  bingo: TasteBingo,
  loose: LooseEnds,
  left: LeftForYou,
  soon: SoonWidget,
  addsh: ShelfWidget
};

export function WidgetBody({ kind, ...props }: TvPortProps & { kind: Kind }) {
  const Body = BODIES[kind];
  return <Body {...props} />;
}

/** What the finish date is stamped with when a widget marks something done. */
export const today = (now: Date) => ({ at: noon(ymd(now)), precision: 'day' as const });
