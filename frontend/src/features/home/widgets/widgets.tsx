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
import { ChevronLeft, ChevronRight, Check, Clock, Heart, Star } from '@/components/icons';
import { openAdd } from '@/app/layout/LiquidAdd';
import { StarPicker } from '@/components/stars';
import { FinishRate } from './rating';
import { errText, libraryOwner } from '@/features/library/api';
import { UNDO } from '@/components/controls';
import { STATUS, noon, ymd } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import { statusLabel } from '@/features/library/labels';
import { DayBloom } from './bloom';
import type { Origin } from './bloom';
import type { DayEvent } from './stats';
import { Because, HotTakes, SINGULAR, TasteTwin } from './community';
import { TasteTvPortable } from './tvport';
import type { TvPortProps } from './tvport';
import { TasteBingo } from './bingo';
import { cachedRemote, fetchSkipped, skippedKey } from './data';
import type { FriendEvent } from './data';
import { Toast } from '@/features/notifications/parts';
import { mute, undoBlock, unmute } from '@/features/profile/safety';
import { BlockDialog, MoreMenu, ReportDialog } from '@/features/profile/safetyUi';
import type { Who } from '@/features/profile/safetyUi';
import { AGES, AGE_LABEL } from './layout';
import type { Age, Kind, Media } from './layout';
import {
  Blank,
  Cover,
  Count,
  EmptyState,
  GHOST,
  Head,
  MEDIA_META,
  MediaFilter,
  Pad,
  Picker,
  SOLID,
  TYPE_LABEL,
  Title,
  useOpenItem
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

/**
 * The shape a cover of each kind actually is, for the two tiles that show one big.
 *
 * Covers are cropped to fill their box, so the box has to be roughly the right shape
 * or the crop eats the artwork: a book or a poster is 2:3, and squeezing one into the
 * 3:4 a game box wants takes the title off the top of it. Small thumbnails stay 3:4
 * throughout — at 26px the crop is invisible and ragged widths are not.
 *
 * The artwork gets this shape inside a slot that is always 3:4, the widest of them.
 * Both tiles sit text next to the cover and flip between items: without the fixed
 * slot, stepping from a game to a book narrows the cover and everything beside it
 * slides across to follow.
 */
const RATIO: Record<Logged['type'], string> = {
  game: 'aspect-3/4', movie: 'aspect-2/3', book: 'aspect-2/3'
};

/** The cover slot: 3:4 whatever is in it, with the artwork centred at its own shape. */
const SLOT = 'no-drag flex aspect-3/4 shrink-0 cursor-pointer items-center justify-center';

const TYPE_COLOUR = { game: MEDIA_META.game, movie: MEDIA_META.movie, book: MEDIA_META.book } as const;

/** The date a row joined the shelf. There is no "started on" column to read instead. */
const shelvedOn = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

// ============================================================ pick up where you left off

function Continue({ ctx, media, onMedia, h }: WidgetProps) {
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
  // resets to the first item. Modulo rather than clamping: the arrows wrap.
  const index = list.length ? at % list.length : 0;
  const item = list[index];

  useResetOn(media, () => {
    setAt(0);
    setRating(null); // the step belongs to an item this filter may not even show
  });

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 4500);
    return () => clearTimeout(t);
  }, [undo]);

  const step = (d: number) => setAt(a => (a + d + list.length) % Math.max(1, list.length));

  if (!item) {
    return (
      <Pad className="justify-center">
        <Head title="Pick up where you left off" media={media} onMedia={onMedia} />
        <span className="text-title font-extrabold">
          {media === 'all' ? 'You’re all caught up.' : `No ${MEDIA_META[media].label.toLowerCase()} in progress.`}
        </span>
        <span className="text-meta text-white/65">
          Nothing is in progress. Start something from your backlog and it shows up here.
        </span>
        {/* Marking the last one finished lands here, and the toast below renders only
            when there is an item, so without this the undo would vanish with it. */}
        {undo && (
          <button
            type="button"
            onClick={() => void takeBack()}
            className={`no-drag self-start ${GHOST}`}
          >
            Undo last
          </button>
        )}
      </Pad>
    );
  }

  const tint = TYPE_COLOUR[item.type];

  return (
    <>
      <div className="relative flex h-full flex-col gap-[clamp(10px,2.6cqh,20px)] py-[clamp(14px,3cqw,26px)] pl-[clamp(56px,7cqw,76px)] pr-[clamp(56px,7cqw,76px)]">
        {/* The header spans the tile, so the title gets the full width and the filter
            sits in the corner its menu opens from. No counter: it squeezed the title
            down to "Pick up where yo…", and the dots below already say which of how
            many this is. */}
        <Head title="Pick up where you left off" media={media} onMedia={onMedia} />

        <div className="flex min-h-0 flex-1 items-center gap-[clamp(18px,4.5cqw,44px)]">
          <button
            type="button"
            onClick={() => open(item.type, item.mediaId)}
            aria-label={`Open ${item.title}`}
            // fills the height left over, but never more than a share of the width:
            // a tall narrow tile would otherwise be nothing but cover
            className={`${SLOT} h-[min(100%,40cqw)] transition-transform duration-200 motion-safe:hover:-translate-y-1`}
          >
            <Cover
              src={item.cover}
              alt={item.title}
              className={`${RATIO[item.type]} h-full overflow-hidden rounded-card shadow-[0_18px_40px_rgba(0,0,0,.55)]`}
            />
          </button>

          <div className="flex min-w-0 flex-1 flex-col gap-[clamp(8px,2.2cqh,16px)]">
            <button
              type="button"
              onClick={() => open(item.type, item.mediaId)}
              title={item.title}
              className="no-drag line-clamp-2 cursor-pointer break-words pb-[0.08em] text-left text-[clamp(18px,4.6cqw,36px)] font-extrabold leading-[1.12] tracking-[-0.02em] transition-colors hover:text-[#FFD0D0]"
            >
              {item.title}
            </button>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-meta text-white/70">
              <span
                className="rounded-control px-2 py-0.5 text-micro font-extrabold tracking-wide"
                style={{ background: `color-mix(in oklab, ${tint.colour} 20%, transparent)`, color: tint.colour }}
              >
                {statusLabel(STATUS.inProgress, item.type)}
              </span>
              {/* there is no "started on" column, so this is honest about what it is */}
              <span>On your shelf since {shelvedOn(item.addedAt)}</span>
            </div>

            {roomy(h) && (
              <div className="mt-[clamp(4px,1.8cqh,14px)] flex flex-wrap gap-2.5">
                <button type="button" onClick={() => open(item.type, item.mediaId)} className={`no-drag ${SOLID}`}>
                  Open
                </button>
                <button
                  type="button"
                  // opens the rating step; nothing is written until it answers
                  onClick={() => setRating(item)}
                  className={`no-drag ${GHOST} hover:border-status-finished hover:text-mint`}
                >
                  Mark {statusLabel(STATUS.finished, item.type).toLowerCase()}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* under the whole tile, not under the text: they count the items, and the
            cover is one of them */}
        {list.length > 1 && (
          <div className="flex shrink-0 justify-center gap-1.5">
            {list.map((d, i) => (
              <button
                key={d.mediaId}
                type="button"
                onClick={() => setAt(i)}
                aria-label={`Show ${d.title}`}
                aria-current={i === index}
                className={`no-drag h-1.5 cursor-pointer rounded-full transition-colors duration-200 ${
                  i === index ? 'w-4.5 bg-white' : 'w-1.5 bg-white/30 hover:bg-white/50'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      {list.length > 1 &&
        ([-1, 1] as const).map(d => (
          <button
            key={d}
            type="button"
            onClick={() => step(d)}
            aria-label={d < 0 ? 'Previous' : 'Next'}
            className={`no-drag absolute top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-[rgba(10,8,10,.6)] transition-colors hover:border-coral ${
              d < 0 ? 'left-2.5' : 'right-2.5'
            }`}
          >
            {d < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
        ))}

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
          className="absolute bottom-3 right-3 z-30 flex max-w-[calc(100%-24px)] items-center gap-2.5 rounded-card border border-white/14 bg-raised py-1.5 pl-3 pr-1.5 text-meta font-semibold text-coral-soft"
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
          className="absolute bottom-3 right-3 z-30 flex max-w-[calc(100%-24px)] items-center gap-2.5 rounded-card border border-white/14 bg-raised py-1.5 pl-3 pr-1.5 text-meta font-semibold"
        >
          <span className="truncate">
            {undo.item.title} · {statusLabel(STATUS.finished, undo.item.type).toLowerCase()}
            {undo.stars !== null && ` · ★ ${undo.stars}`}
          </span>
          <button
            type="button"
            onClick={() => void takeBack()}
            className="no-drag h-6.5 cursor-pointer rounded-control bg-white/8 px-2.5 text-meta font-extrabold text-coral-soft hover:bg-coral/16"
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

function Year({ ctx, media, onMedia, w }: WidgetProps) {
  const [hover, setHover] = useState<number | null>(null);
  // a clicked column opens the same panel a heatmap day does; 12 is the "?" column
  const [bloom, setBloom] = useState<{ month: number; at: Origin; from: HTMLElement } | null>(null);
  const tile = useRef<HTMLDivElement>(null);
  useResetOn(media, () => setBloom(null));
  const shown = useMemo(() => byMedia(ctx.items, media), [ctx.items, media]);
  const years = useMemo(() => finishedYears(shown, ctx.now), [shown, ctx.now]);

  // Not persisted, unlike the media filter: a year saved today reads as stale the
  // moment the next one starts, and "this year" is what the widget is for.
  const [year, setYear] = useState(ctx.now.getFullYear());
  // the filter can remove the only year that had anything in it
  const on = years.includes(year) ? year : ctx.now.getFullYear();

  const stats = useMemo(() => yearStats(shown, ctx.now, on), [shown, ctx.now, on]);
  useResetOn(on, () => setBloom(null));
  useResetOn(w > 3, () => setBloom(null)); // shrunk to 3 wide with a month open

  const bloomEvents = useMemo((): DayEvent[] => {
    if (!bloom) return [];
    return shown
      .filter(i => {
        if (!i.finishedAt) return false;
        const d = new Date(i.finishedAt);
        if (d.getFullYear() !== on) return false;
        return bloom.month === 12 ? i.finishedPrecision === 'year' : i.finishedPrecision !== 'year' && d.getMonth() === bloom.month;
      })
      .map(i => ({ item: i, verb: i.type === 'movie' ? 'Watched' : 'Finished', at: i.finishedAt!, rating: null }) as DayEvent)
      .sort((a, b) => a.at.localeCompare(b.at));
  }, [bloom, shown, on]);

  /** The column's centre in the tile's own coordinates, scaled like the heatmap's. */
  const originOf = (col: HTMLElement): Origin => {
    const el = tile.current!;
    const box = el.getBoundingClientRect();
    const ratio = box.width / el.offsetWidth;
    const k = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    const c = col.getBoundingClientRect();
    return { x: (c.left + c.width / 2 - box.left) / k, y: (c.top + c.height / 2 - box.top) / k };
  };
  // 3 wide is too narrow for a panel worth opening; wider tiles hold 1, 2, then 3 covers
  const perPage = w >= 6 ? 3 : w - 3;
  const openCol = (month: number, n: number) =>
    n && w > 3
      ? {
          role: 'button' as const,
          tabIndex: 0,
          'aria-label': `${month === 12 ? 'No month' : MONTHS[month]}, ${n} finished`,
          onClick: (e: React.MouseEvent<HTMLElement>) => setBloom({ month, at: originOf(e.currentTarget), from: e.currentTarget }),
          onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            setBloom({ month, at: originOf(e.currentTarget), from: e.currentTarget });
          },
          style: { cursor: 'pointer' }
        }
      : {};
  const peak = Math.max(1, ...stats.months, stats.undated);
  const tint = MEDIA_META[media].colour;
  const current = on === ctx.now.getFullYear();

  // hover 12 is the "?" column: finished this year, month never given
  const big = hover === null ? stats.total : hover === 12 ? stats.undated : stats.months[hover];
  // the breakdown follows the hover too, so the bar you are pointing at is explained
  // rather than annotated — a native title tooltip sat over the chart and said less
  const perType = hover === null ? stats.perType : hover === 12 ? stats.undatedTypes : stats.monthTypes[hover];

  return (
    <Pad ref={tile}>
      <div className="flex items-center gap-2">
        {hover === null ? (
          <Picker
            value={on}
            onPick={setYear}
            label="Year"
            tone="title"
            side="left"
            choices={years.map(y => ({
              value: y,
              label: y === ctx.now.getFullYear() ? `${y} so far` : String(y)
            }))}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate text-meta font-bold text-white/70">
            {hover === 12 ? `No month, ${on}` : `${MONTHS[hover]} ${on}`}
          </span>
        )}
        <MediaFilter value={media} onPick={onMedia} />
      </div>

      <div className="flex items-baseline gap-2">
        <span className="text-[clamp(34px,13cqw,58px)] font-extrabold leading-[0.9] tracking-[-0.03em] tabular-nums">
          {big}
        </span>
        <span className="text-meta text-white/65">
          finished{current && hover === null ? ' so far' : ''}
        </span>
      </div>

      <div className="flex flex-col gap-0.5">
          {perType.map(k => (
            <div
              key={k.type}
              className="-mx-2 flex items-center gap-2.5 rounded-card px-2 py-1 text-meta transition-colors hover:bg-white/6"
              // the picked type stays bright and the rest step back, rather than vanish
              style={{ opacity: media === 'all' || media === k.type ? 1 : 0.4 }}
            >
              <span className="h-2.25 w-2.25 shrink-0 rounded-[3px]" style={{ background: MEDIA_META[k.type].colour }} />
              <span className="flex-1 text-white/85">{`${TYPE_LABEL[k.type]}s`}</span>
              <span className="font-extrabold tabular-nums">{k.count}</span>
            </div>
          ))}
      </div>

      <div
        onMouseLeave={() => setHover(null)}
        className="mt-auto grid h-[min(34cqh,90px)] grid-cols-[repeat(12,1fr)_6px_1fr] items-end gap-1"
      >
        {stats.months.map((n, i) => (
          <div
            key={MONTHS[i]}
            onMouseEnter={() => setHover(i)}
            className="no-drag flex h-full items-end"
            {...openCol(i, n)}
          >
            <div
              className="flex w-full flex-col-reverse gap-px overflow-hidden rounded-[2px] transition-opacity duration-200"
              style={{
                // a month with nothing still shows a sliver, so the axis stays readable
                height: `${n ? Math.max(6, (n / peak) * 100) : 3}%`,
                background: n ? (media === 'all' ? undefined : tint) : 'rgba(255,255,255,.12)',
                opacity: hover === null || hover === i ? 1 : 0.45
              }}
            >
              {/* All media stacks the month by type, so the colours add up to the bar */}
              {media === 'all' &&
                n > 0 &&
                stats.monthTypes[i].map(k =>
                  k.count ? (
                    <span key={k.type} style={{ flexGrow: k.count, flexBasis: 0, background: MEDIA_META[k.type].colour }} />
                  ) : null
                )}
            </div>
          </div>
        ))}
        {/* a gap, then the year-only finishes: counted, but never placed in a month */}
        <span aria-hidden />
        <div onMouseEnter={() => setHover(12)} className="no-drag relative flex h-full items-end" title={`${stats.undated} with no month`} {...openCol(12, stats.undated)}>
          <div
            className="flex w-full flex-col-reverse gap-px overflow-hidden rounded-[2px] transition-opacity duration-200"
            style={{
              height: `${stats.undated ? Math.max(6, (stats.undated / peak) * 100) : 3}%`,
              background: stats.undated ? undefined : 'rgba(255,255,255,.12)',
              opacity: hover === null || hover === 12 ? 1 : 0.45
            }}
          >
            {/* the same stack as a month, outlined softly to distinguish undated items */}
            {stats.undatedTypes.map(k =>
              k.count && (media === 'all' || media === k.type) ? (
                <span
                  key={k.type}
                  style={{
                    flexGrow: k.count,
                    flexBasis: 0,
                    background: `color-mix(in oklab, ${MEDIA_META[k.type].colour} 55%, transparent)`,
                    outline: `1px dashed ${MEDIA_META[k.type].colour}`,
                    outlineOffset: '-1px'
                  }}
                />
              ) : null
            )}
          </div>
          <span className="pointer-events-none absolute -bottom-4 inset-x-0 text-center text-micro text-white/60">?</span>
        </div>
      </div>

      {bloom && (
        <DayBloom
          day={`${on}-${String(Math.min(bloom.month, 11) + 1).padStart(2, '0')}-01`}
          heading={{
            over: String(on),
            title: bloom.month === 12 ? 'No month given' : new Date(on, bloom.month, 1).toLocaleDateString(undefined, { month: 'long' }),
            // a month entry shows its day; a year-only one has no date worth printing
            stamp: bloom.month === 12 ? 'none' : 'day'
          }}
          events={bloomEvents}
          rgb={MEDIA_META[media].rgb}
          origin={bloom.at}
          per={perPage}
          onClose={() => {
            bloom.from.focus();
            setBloom(null);
          }}
        />
      )}
    </Pad>
  );
}

// ========================================================================== friends

function Friends({ ctx, media, onMedia }: WidgetProps) {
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
  const all = useMemo(() => byMedia(ctx.friends, media), [ctx.friends, media]);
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
    <Pad className="gap-2 pl-5.5 pr-3">
      <Head title="Friends" media={media} onMedia={onMedia}>
        {feed.length > 0 && (
          <button
            type="button"
            onClick={clearFeed}
            className="no-drag h-[26px] shrink-0 cursor-pointer rounded-control bg-white/6 px-2.5 text-micro font-extrabold text-white/75 transition-colors hover:bg-white/12 hover:text-white"
          >
            Clear
          </button>
        )}
      </Head>

      {ctx.friendsError ? (
        <Blank>{ctx.friendsError}</Blank>
      ) : !feed.length && !hidden && !ctx.friends.length ? (
        <EmptyState
          icon={<Heart size={15} />}
          tint="rgba(255,255,255,.08)"
          ink="rgba(255,255,255,.8)"
          title="No friends yet"
          action={{ label: 'Find friends', onClick: () => navigate('/profile', { state: { friends: true, from: 'home' } }) }}
        >
          Follow someone and what they log turns up here.
        </EmptyState>
      ) : !feed.length ? (
        <Blank>
          {hidden
            ? 'Nothing from friends right now.'
            : ctx.friends.length
            ? `Nothing from your friends about ${MEDIA_META[media].label.toLowerCase()} yet.`
            : 'Follow someone and what they log turns up here.'}
        </Blank>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1.5 scrollbar-thin">
          {feed.map(f => {
            const who: Who = { id: f.userId, username: f.user, colour: null, photo: f.avatar };
            return (
              <div key={f.key} className="friends-row -ml-1.5 shrink-0 rounded-card hover:bg-white/6">
                <button
                  type="button"
                  onClick={() => navigate(`/@${f.user}`, { state: { from: 'home' } })}
                  aria-label={`Open ${f.user}'s profile`}
                  title={f.user}
                  className="no-drag flex min-w-0 cursor-pointer items-center gap-2 text-left"
                >
                  {f.avatar ? (
                    <img src={f.avatar} alt="" className="h-7 w-7 shrink-0 rounded-card object-cover" />
                  ) : (
                    <span
                      aria-hidden
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-card text-micro font-extrabold text-ink-inverse"
                      style={{ background: MEDIA_META[f.type].colour }}
                    >
                      {f.user.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 truncate text-micro font-bold text-white hover:underline">{f.user}</span>
                </button>
                <button
                  type="button"
                  onClick={() => open(f.type, f.mediaId)}
                  title={f.title}
                  className="no-drag flex min-w-0 cursor-pointer items-center justify-between gap-2.5 border-l border-white/8 pl-2.5 text-left"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="truncate text-meta text-white/75">
                      {f.verb} <span className="font-bold text-white">{f.title}</span>
                    </span>
                    <span className="text-micro text-white/60">
                      {TYPE_LABEL[f.type]}
                      {f.rating > 0 && <span className="text-gold"> · ★ {f.rating}</span>} · {ago(f.at, ctx.now)}
                    </span>
                  </span>
                  <Cover src={f.cover} alt={f.title} className="aspect-3/4 w-6.5 shrink-0 rounded-[3px]" />
                </button>
                <MoreMenu
                  small
                  who={who}
                  muted={false}
                  onMute={() => void muteThem(who)}
                  onReport={() => setDialog({ kind: 'report', who })}
                  onBlock={() => setDialog({ kind: 'block', who })}
                />
              </div>
            );
          })}
        </div>
      )}
      {hidden > 0 && (
        <p className="m-0 text-[12px] text-white/60">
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
      {toast && createPortal(<Toast text={toast.text} onUndo={toast.undo} onClose={() => setToast(null)} />, document.body)}
    </Pad>
  );
}

// ======================================================================== your taste

function Taste({ ctx, media, onMedia }: WidgetProps) {
  const themes = useMemo(
    () => topThemes(byMedia(ctx.items, media), ctx.themes),
    [ctx.items, ctx.themes, media]
  );
  const tint = MEDIA_META[media].colour;

  return (
    // The header spans the tile rather than sitting in the left column: the filter
    // belongs in the corner, where its menu opens, and where every other widget has it.
    // Its own padded column rather than Pad's: this one wants more air above and below
    // than the rest, and the rows are trimmed to pay for it on a one-row tile.
    <div className="flex h-full flex-col gap-2.5 px-5.5 py-6">
      <Head title="Your taste" media={media} onMedia={onMedia} />

      <div className="grid min-h-0 flex-1 items-center gap-4.5 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
        <span className="text-balance text-center text-[clamp(18px,3.4cqw,26px)] font-extrabold leading-tight">
          {tasteLine(themes)}
        </span>

        {/* capped and centred, so the bars have the same air either side of them that
            the line opposite has — stretched edge to edge they sat lopsided against it */}
        <div className="mx-auto flex w-full max-w-110 flex-col gap-0.75">
        {themes.map(t => (
          // not a button: a theme is not a page, and a row that looks clickable and
          // is not is worse than one that plainly is not
          <div
            key={t.name}
            className="-mx-2 grid grid-cols-[104px_minmax(0,1fr)_30px] items-center gap-2.5 rounded-card px-2 py-0.75 text-meta transition-colors hover:bg-white/7"
          >
            <span className="truncate font-semibold">{t.name}</span>
            <span className="h-1.75 overflow-hidden rounded-full bg-white/8">
              <span
                className="block h-full rounded-full"
                style={{ width: `${Math.max(4, t.share * 100)}%`, background: tint }}
              />
            </span>
            <span className="text-right text-micro text-white/55 tabular-nums">{Math.round(t.share * 100)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ====================================================================== your ratings

function Ratings({ ctx, media, onMedia }: WidgetProps) {
  const stats = useMemo(() => ratingStats(byMedia(ctx.items, media)), [ctx.items, media]);
  const peak = Math.max(1, ...stats.dist.map(d => d.count));

  return (
    <Pad>
      <Head title="Your ratings" media={media} onMedia={onMedia} />

      <div className="flex min-h-0 flex-1 items-center gap-4.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-[clamp(30px,11cqw,46px)] font-extrabold leading-[0.95] tabular-nums">
            {stats.rated ? stats.avg.toFixed(1) : '—'}
          </span>
          <span className="text-micro text-white/55">average</span>
        </div>

        <div className="flex flex-1 flex-col gap-px">
          {stats.dist.map(d => (
            <div
              key={d.star}
              className="-mx-1.5 grid grid-cols-[20px_minmax(0,1fr)_22px] items-center gap-1.75 rounded-control px-1.5 py-0.5 text-micro transition-colors hover:bg-[rgba(245,196,81,.12)]"
            >
              <span className="font-bold text-gold">{d.star}★</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-white/8">
                <span
                  className="block h-full rounded-full bg-gold"
                  style={{ width: `${(d.count / peak) * 100}%` }}
                />
              </span>
              <span className="text-right text-white/55 tabular-nums">{d.count}</span>
            </div>
          ))}
        </div>
      </div>
    </Pad>
  );
}

// ========================================================================= activity

/**
 * The gap between the heatmap's squares.
 *
 * 3px rather than the 2 the design asks for: a hovered square pops to 1.3 and wears a
 * 1.5px outline 1px clear of itself, so at 2 it sat on its neighbours.
 */
const CELL_GAP = 3;

/** What the current filter calls one day's worth of activity. */
const NOUN: Record<Media, string> = { all: 'thing', game: 'game', movie: 'movie', book: 'book' };

/** The status line's tint per filter — a lighter wash than the squares' own colour. */
const STATUS_INK: Record<Media, string> = {
  all: '#FF9A9A',
  game: '#9CC3FF',
  movie: '#FFB27A',
  book: '#D2AEFF'
};

/** The two year arrows, which sit either side of the year inside one bordered pill. */
const STEP_BTN =
  'flex h-full w-6 cursor-pointer items-center justify-center transition-colors ' +
  'hover:bg-white/10 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent';

/** The bloom key for the heatmap's "?" square. */
const UNDATED = '?';

function Activity({ ctx, media, onMedia, h }: WidgetProps) {
  const [hover, setHover] = useState<number | null>(null);
  /** The open day panel: which day, where on the tile it grew from, and what to
   *  hand the focus back to when it closes. */
  const [bloom, setBloom] = useState<{ day: string; at: Origin; from: HTMLElement } | null>(null);
  const tile = useRef<HTMLDivElement>(null);
  // One row leaves about 90px under the header: a cover alone is taller than that, so
  // the panel would open onto nothing. The squares stay a read-only chart until 2.
  const opens = (c: Day) => h > 1 && c.n > 0 && !c.future;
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
  const { rgb } = MEDIA_META[media];
  const cols = Math.ceil((map.cells.length + 1) / 7);

  const step = (d: number) => {
    setHover(null); // the cell under the pointer belongs to the year being left
    setBloom(null); // and so does the open day
    setYear(Math.min(thisYear, Math.max(since, shown + d)));
  };

  // a day in Games is not the same day in All media, so the panel cannot survive it
  useResetOn(media, () => setBloom(null));
  useResetOn(h > 1, () => setBloom(null)); // shrunk to one row with a day open

  // UNDATED is the "?" square: finishes this year with no real day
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
  const q = hover === map.cells.length;
  const head = q
    ? `No exact day · ${map.undated} ${NOUN[media]}${map.undated === 1 ? '' : 's'}`
    : cell
    ? `${new Date(`${cell.day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${
        cell.n ? `${cell.n} ${NOUN[media]}${cell.n === 1 ? '' : 's'}` : 'nothing'
      }`
    : shown !== thisYear
      // a finished year has no run ending today, so it reports its total instead
      ? `${map.active} active ${map.active === 1 ? 'day' : 'days'}`
      : map.streak
        ? `${map.streak}-day streak`
        : 'No streak yet';

  return (
    <Pad ref={tile}>
      <Head title="Activity" media={media} onMedia={onMedia}>
        <span
          className="min-w-0 shrink truncate text-right text-meta font-extrabold"
          // a hovered day is a fact about that day, not about the filter, so it drops
          // the tint and reads white until the pointer leaves
          style={{ color: cell ? '#fff' : STATUS_INK[media] }}
        >
          {head}
        </span>

        <div className="no-drag flex h-[26px] shrink-0 items-center overflow-hidden rounded-md border border-white/14 bg-white/4">
          <button
            type="button"
            onClick={() => step(-1)}
            disabled={shown <= since}
            aria-label="Previous year"
            className={STEP_BTN}
          >
            <ChevronLeft size={11} />
          </button>
          <span
            aria-live="polite"
            className="min-w-[38px] text-center text-micro font-extrabold tabular-nums"
          >
            {shown}
          </span>
          <button
            type="button"
            onClick={() => step(1)}
            disabled={shown >= thisYear}
            aria-label="Next year"
            className={STEP_BTN}
          >
            <ChevronRight size={11} />
          </button>
        </div>
      </Head>

      <div
        onMouseLeave={() => setHover(null)}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden [container-type:size]"
      >
        <div
          className="grid grid-flow-col"
          style={{
            gap: CELL_GAP,
            ['--cell' as string]: `min((100cqw - ${(cols - 1) * CELL_GAP}px - 2px) / ${cols + 0.3}, (100cqh - ${6 * CELL_GAP}px - 2px) / 7.3, 22px)`,
            padding: 'calc(var(--cell) * .15)',
            gridTemplateRows: 'repeat(7, var(--cell))',
            gridAutoColumns: 'var(--cell)'
          }}
        >
          {map.cells.map((c, i) => (
            <span
              key={c.day}
              role={opens(c) ? 'button' : undefined}
              tabIndex={opens(c) ? 0 : undefined}
              aria-label={opens(c) ? `${c.day}, ${c.n} logged` : undefined}
              onMouseEnter={c.future ? undefined : () => setHover(i)}
              onClick={
                opens(c)
                  ? e =>
                      setBloom({
                        day: c.day,
                        at: originOf(e.currentTarget),
                        from: e.currentTarget
                      })
                  : undefined
              }
              onKeyDown={
                opens(c)
                  ? e => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      setBloom({ day: c.day, at: originOf(e.currentTarget), from: e.currentTarget });
                    }
                  : undefined
              }
              data-day={c.day}
              style={{
                cursor: opens(c) ? 'pointer' : 'default',
                borderRadius: 'calc(var(--cell) / 4)',
                background: c.future
                  ? 'rgba(255,255,255,.025)'
                  : c.n
                    ? `rgba(${rgb},${level(c.n, map.max)})`
                    : 'rgba(255,255,255,.06)',
                outline: hover === i ? '1.5px solid #fff' : 'none',
                outlineOffset: '1px',
                transform: hover === i ? 'scale(1.3)' : undefined,
                transition: 'background .2s, transform .12s',
                pointerEvents: c.future ? 'none' : undefined
              }}
            />
          ))}
          <span
            data-undated=""
            role={h > 1 && map.undated ? 'button' : undefined}
            tabIndex={h > 1 && map.undated ? 0 : undefined}
            aria-label={map.undated ? `No exact day, ${map.undated} finished` : undefined}
            onMouseEnter={() => setHover(map.cells.length)}
            onClick={h > 1 && map.undated ? e => setBloom({ day: UNDATED, at: originOf(e.currentTarget), from: e.currentTarget }) : undefined}
            onKeyDown={
              h > 1 && map.undated
                ? e => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    setBloom({ day: UNDATED, at: originOf(e.currentTarget), from: e.currentTarget });
                  }
                : undefined
            }
            className="flex items-center justify-center font-extrabold text-white/80"
            style={{
              fontSize: 'max(11px, calc(var(--cell) * .65))',
              cursor: h > 1 && map.undated ? 'pointer' : 'default',
              borderRadius: 'calc(var(--cell) / 4)',
              background: map.undated
                ? `rgba(${rgb},${(level(map.undated, Math.max(map.max, map.undated)) * 0.5).toFixed(2)})`
                : 'rgba(255,255,255,.06)',
              border: map.undated ? `1px dashed rgba(${rgb},.75)` : undefined,
              outline: q ? '1.5px solid #fff' : 'none',
              outlineOffset: '1px',
              transform: q ? 'scale(1.3)' : undefined,
              transition: 'background .2s, transform .12s'
            }}
          >
            ?
          </span>
        </div>
      </div>

      {bloom && (
        <DayBloom
          day={bloom.day === UNDATED ? `${shown}-01-01` : bloom.day}
          heading={bloom.day === UNDATED ? { over: String(shown), title: 'No exact day', stamp: 'none' } : undefined}
          events={shownEvents}
          rgb={rgb}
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

function Favourites({ ctx, media, onMedia }: WidgetProps) {
  const open = useOpenItem();
  const navigate = useNavigate();
  const rail = useRef<HTMLDivElement>(null);
  const favs = useMemo(() => byMedia(ctx.items, media).filter(i => i.favourited), [ctx.items, media]);

  const scroll = (d: number) => rail.current?.scrollBy({ left: d * rail.current.clientWidth * 0.8, behavior: 'smooth' });

  return (
    <Pad>
      <Head title="Favourites" media={media} onMedia={onMedia}>
        {favs.length > 1 &&
          ([-1, 1] as const).map(d => (
            <button
              key={d}
              type="button"
              onClick={() => scroll(d)}
              aria-label={d < 0 ? 'Scroll left' : 'Scroll right'}
              className="no-drag flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/20 transition-colors hover:border-coral"
            >
              {d < 0 ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
            </button>
          ))}
      </Head>

      {!favs.length ? (
        <EmptyState
          icon={<Heart size={15} />}
          tint="rgba(255,113,168,.16)"
          ink="#FF71A8"
          title="No favourites yet"
          action={{ label: 'Add favourites', onClick: () => navigate('/profile') }}
        >
          Heart your top games, movies, or books and they’ll showcase here.
        </EmptyState>
      ) : (
        <div
          ref={rail}
          // a horizontal rail inside a page that scrolls vertically is unreachable by
          // wheel otherwise: the page takes the gesture and the rail never moves
          onWheel={e => {
            if (!rail.current || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
            rail.current.scrollLeft += e.deltaY;
          }}
          className="flex min-h-0 flex-1 items-start gap-2.5 overflow-x-auto overflow-y-hidden px-0.5 py-1 [scrollbar-width:none]"
        >
          {favs.map(f => (
            <button
              key={f.mediaId}
              type="button"
              onClick={() => open(f.type, f.mediaId)}
              title={f.title}
              aria-label={`Open ${f.title}`}
              className="no-drag aspect-3/4 h-[min(100%,170px)] shrink-0 cursor-pointer overflow-hidden rounded-card shadow-card transition-transform duration-150 motion-safe:hover:-translate-y-1"
            >
              <Cover src={f.cover} alt={f.title} className="h-full w-full" />
            </button>
          ))}
        </div>
      )}
    </Pad>
  );
}

// ====================================================================== on this day

function OnThisDay({ ctx, media, onMedia }: WidgetProps) {
  const open = useOpenItem();
  const [at, setAt] = useState(0);
  const memories = useMemo(() => onThisDay(byMedia(ctx.items, media), ctx.now), [ctx.items, ctx.now, media]);

  useResetOn(media, () => setAt(0));

  const memory = memories.length ? memories[at % memories.length] : null;

  return (
    <Pad className="gap-2.5 px-5 py-4.5">
      <Head
        title={memory ? `${memory.years} year${memory.years === 1 ? '' : 's'} ago today` : 'On this day'}
        media={media}
        onMedia={onMedia}
      >
        {memories.length > 1 && (
          <button
            type="button"
            onClick={() => setAt(a => a + 1)}
            className="no-drag h-6.5 shrink-0 cursor-pointer rounded-control bg-white/6 px-2 text-micro font-bold text-white/75 hover:bg-white/12"
          >
            Another
          </button>
        )}
      </Head>

      {!memory ? (
        <EmptyState
          icon={<Clock size={15} />}
          tint="rgba(255,255,255,.08)"
          ink="rgba(255,255,255,.8)"
          title="Nothing on this date yet"
          action={{ label: 'Log something', onClick: () => openAdd() }}
        >
          Come back next year.
        </EmptyState>
      ) : (
        <div className="flex min-h-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={() => open(memory.item.type, memory.item.mediaId)}
            aria-label={`Open ${memory.item.title}`}
            className="no-drag aspect-3/4 h-[min(76cqh,110px)] shrink-0 cursor-pointer overflow-hidden rounded-card transition-transform duration-150 motion-safe:hover:-translate-y-0.5"
          >
            <Cover src={memory.item.cover} alt={memory.item.title} className="h-full w-full" />
          </button>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-meta text-white/60">
              {memory.verb} {new Date(memory.when).getFullYear()}
            </span>
            <button
              type="button"
              onClick={() => open(memory.item.type, memory.item.mediaId)}
              className="no-drag line-clamp-2 cursor-pointer text-left text-body font-extrabold leading-tight transition-colors hover:text-[#FFD0D0]"
            >
              {memory.item.title}
            </button>
            {memory.item.rating > 0 && (
              <span className="flex items-center gap-1 text-meta font-bold text-gold">
                <Star size={11} on /> {memory.item.rating}
              </span>
            )}
          </div>
        </div>
      )}
    </Pad>
  );
}

// ===================================================================== backlog check

function Nudge({ ctx, media, onMedia, age, onAge }: WidgetProps) {
  const open = useOpenItem();
  const navigate = useNavigate();
  const [done, setDone] = useState<{ kept: number; dropped: number }>({ kept: 0, dropped: 0 });
  const [seen, setSeen] = useState<number[]>([]);

  const stale = useMemo(
    () => backlog(byMedia(ctx.items, media), ctx.now, age),
    [ctx.items, ctx.now, media, age]
  );
  const reset = () => {
    setSeen([]);
    setDone({ kept: 0, dropped: 0 });
  };
  // widening the window brings back items already judged, so the run starts over
  useResetOn(`${media}/${age}`, reset);

  const left = stale.filter(i => !seen.includes(i.mediaId));
  const item = left[0];

  return (
    <Pad className="gap-2.5 px-5 py-4.5">
      <div className="flex items-center gap-2">
        <Title>Backlog check</Title>
        {!!stale.length && <Count>{`${Math.min(seen.length + 1, stale.length)} of ${stale.length}`}</Count>}
        <Picker
          value={age}
          onPick={onAge}
          label="Sitting for"
          choices={AGES.map(a => ({ value: a, label: AGE_LABEL[a] }))}
        />
        <MediaFilter value={media} onPick={onMedia} />
      </div>

      {!stale.length ? (
        <EmptyState
          icon={<Clock size={15} />}
          tint="rgba(91,155,255,.16)"
          ink="#5B9BFF"
          title="Backlog is fresh"
          action={{ label: 'View backlog', onClick: () => navigate('/profile') }}
        >
          Nothing has been sitting there {AGE_LABEL[age].toLowerCase()}. Yet.
        </EmptyState>
      ) : !item ? (
        <div className="flex flex-1 flex-col justify-center gap-1.5">
          <span className="text-body font-extrabold">Backlog sorted.</span>
          <span className="text-meta text-white/60">
            {done.kept} kept, {done.dropped} dropped.
          </span>
          <button
            type="button"
            onClick={reset}
            className="no-drag h-7 cursor-pointer self-start rounded-control border border-white/16 px-2.5 text-micro font-bold hover:border-white/30"
          >
            Start over
          </button>
        </div>
      ) : (
        <>
          <span className="text-meta leading-snug text-white/72">
            Shelved over {AGE_LABEL[age].toLowerCase()} ago. Still want it?
          </span>
          <div className="mt-auto flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => open(item.type, item.mediaId)}
              aria-label={`Open ${item.title}`}
              className="no-drag aspect-3/4 w-9.5 shrink-0 cursor-pointer overflow-hidden rounded-[5px]"
            >
              <Cover src={item.cover} alt={item.title} className="h-full w-full" />
            </button>
            <button
              type="button"
              onClick={() => open(item.type, item.mediaId)}
              className="no-drag min-w-0 flex-1 cursor-pointer truncate text-left text-meta font-extrabold hover:text-[#FFD0D0]"
            >
              {item.title}
            </button>
            <button
              type="button"
              onClick={async () => {
                await ctx.setStatus(item, STATUS.gaveUp);
                setSeen(s => [...s, item.mediaId]);
                setDone(d => ({ ...d, dropped: d.dropped + 1 }));
              }}
              className="no-drag h-8 shrink-0 cursor-pointer rounded-control border border-white/18 px-3 text-meta font-bold hover:border-coral hover:text-coral-soft"
            >
              Drop
            </button>
            <button
              type="button"
              onClick={() => {
                setSeen(s => [...s, item.mediaId]);
                setDone(d => ({ ...d, kept: d.kept + 1 }));
              }}
              className="no-drag h-8 shrink-0 cursor-pointer rounded-control bg-white px-3 text-meta font-extrabold text-ink-inverse hover:bg-[#FFE3E3]"
            >
              Keep
            </button>
          </div>
        </>
      )}
    </Pad>
  );
}

// ======================================================================== can't pick

function Spin({ ctx, media, onMedia }: WidgetProps) {
  const open = useOpenItem();
  const [turn, setTurn] = useState(0);
  const [started, setStarted] = useState(false);

  const pool = useMemo(() => spinPool(byMedia(ctx.items, media)), [ctx.items, media]);
  useResetOn(media, () => {
    setTurn(0);
    setStarted(false);
  });

  // Indexed off a counter rather than Math.random() in render: a render is not allowed
  // to be random, and a re-render for any reason would otherwise reshuffle the pick.
  const item = pool.length ? pool[turn % pool.length] : null;

  return (
    <Pad className="gap-2.5 px-5 py-4.5">
      <Head title="Can’t pick?" media={media} onMedia={onMedia}>
      </Head>

      {!item ? (
        <EmptyState
          icon={<Check size={15} />}
          tint="rgba(255,255,255,.08)"
          ink="rgba(255,255,255,.8)"
          title="Your backlog is empty"
          action={{ label: 'Add to backlog', onClick: () => openAdd(media === 'all' ? null : media) }}
        >
          Enviable.
        </EmptyState>
      ) : (
        <div className="flex min-h-0 flex-1 items-stretch gap-3.5">
          <button
            type="button"
            onClick={() => open(item.type, item.mediaId)}
            aria-label={`Open ${item.title}`}
            // grows with the tile: capped by the height available, and by a share of
            // the width so a tall narrow widget does not end up all cover
            className={`${SLOT} h-[min(100%,46cqw)] self-start transition-transform duration-200`}
            style={{ transform: `rotate(${(turn % 5) - 2}deg)` }}
          >
            <Cover
              src={item.cover}
              alt={item.title}
              className={`${RATIO[item.type]} h-full overflow-hidden rounded-card shadow-card`}
            />
          </button>

          <div className="flex min-w-0 flex-1 flex-col gap-0.75">
            <span
              className="text-micro font-bold"
              style={{ color: MEDIA_META[item.type].colour }}
            >
              {TYPE_LABEL[item.type]}
            </span>
            <button
              type="button"
              onClick={() => open(item.type, item.mediaId)}
              className="no-drag cursor-pointer truncate text-left text-[clamp(15px,2.6cqw,26px)] font-extrabold leading-tight hover:text-[#FFD0D0]"
            >
              {item.title}
            </button>
            <span className="truncate text-meta text-mint">
              {started ? `${statusLabel(STATUS.inProgress, item.type)} now. Good pick.` : 'Waiting on your shelf.'}
            </span>

            <div className="mt-auto flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setTurn(t => t + 1);
                  setStarted(false);
                }}
                className="no-drag h-7.5 shrink-0 cursor-pointer rounded-control border border-white/18 px-3 text-meta font-bold hover:border-coral"
              >
                Spin again
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (started) return open(item.type, item.mediaId);
                  await ctx.setStatus(item, STATUS.inProgress);
                  setStarted(true);
                }}
                className="no-drag h-7.5 shrink-0 cursor-pointer rounded-control bg-white px-3 text-meta font-extrabold text-ink-inverse hover:bg-[#FFE3E3]"
              >
                {started ? 'Open' : 'Start it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Pad>
  );
}

// ============================================================================= index

// ======================================================================= quick rate

/** What finishing is called, per kind. You watch a film; you do not finish it. */
const FINISH_VERB = { game: 'Finished', movie: 'Watched', book: 'Finished' } as const;

function QuickRate({ ctx, media, onMedia, h }: WidgetProps) {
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

  const give = async (it: Logged, stars: number) => {
    mark(it.mediaId, true);
    setLast({ item: it, stars });
    await ctx.rate(it.mediaId, stars).catch(() => mark(it.mediaId, false));
  };

  const skip = async (it: Logged) => {
    mark(it.mediaId, true);
    setLast({ item: it, stars: null });
    await ctx.skip(it.mediaId, true).catch(() => mark(it.mediaId, false));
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
  const empty = (
    <EmptyState
      icon={<Check size={15} />}
      tint="rgba(245,196,81,.16)"
      ink="#F5C451"
      title="Nothing to rate"
      action={{ label: 'Log finished media', onClick: () => openAdd() }}
    >
      {media === 'all'
        ? 'Everything you’ve finished has a rating. Finish something and it shows up here.'
        : `Every ${SINGULAR[kind]} you’ve finished has a rating.`}
    </EmptyState>
  );

  const when = item?.finishedAt ? ago(item.finishedAt, ctx.now) : null;
  const whenText = when === 'now' ? 'just now' : when ? `${when} ago` : 'a while ago';

  return (
    <Pad>
      <Head title="Quick rate" media={media} onMedia={onMedia}>
        {last && (
          <button
            type="button"
            onClick={() => void undo()}
            title={`${last.stars === null ? 'Skipped' : `Rated ★ ${last.stars}`} ${last.item.title} — click to undo`}
            className="no-drag flex h-[26px] max-w-45 shrink-0 cursor-pointer items-center gap-1.5 rounded-control bg-white/6 px-2.5 text-micro transition-colors hover:bg-white/12"
          >
            <span className="truncate font-semibold text-white/60">
              {last.stars === null ? `Skipped ${last.item.title}` : `Rated ${last.item.title}`}
            </span>
            <span className="shrink-0 font-extrabold text-white underline">Undo</span>
          </button>
        )}
      </Head>

      {!item ? (
        empty
      ) : (
        <div className="flex min-h-0 flex-1 items-center gap-3.5 overflow-hidden">
          <Cover
            src={item.cover}
            alt={item.title}
            className="h-full shrink-0 rounded-card aspect-3/4"
          />
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
            <span className="truncate text-meta leading-tight text-white/60">
              {FINISH_VERB[item.type]} {whenText}
            </span>
            <span
              title={item.title}
              className="line-clamp-2 break-words text-body font-extrabold leading-[1.2]"
            >
              {item.title}
            </span>

            {/* the app rates in halves everywhere else, so this does too */}
            <div className={`no-drag flex items-center ${h === 1 ? 'gap-2.5' : 'flex-col items-start gap-1.5'}`}>
              {/* keyed, or the hover from the last title carries onto the next and a
                  double click rates both */}
              <StarPicker key={item.mediaId} value={0} size={26} onPick={n => void give(item, n)} />
              <button
                type="button"
                onClick={() => void skip(item)}
                className="no-drag w-fit cursor-pointer text-meta font-semibold text-white/55 transition-colors hover:text-white"
              >
                Skip
              </button>
            </div>
          </div>
        </div>
      )}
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
  bingo: TasteBingo
};

export function WidgetBody({ kind, ...props }: TvPortProps & { kind: Kind }) {
  const Body = BODIES[kind];
  return <Body {...props} />;
}

/** What the finish date is stamped with when a widget marks something done. */
export const today = (now: Date) => ({ at: noon(ymd(now)), precision: 'day' as const });
