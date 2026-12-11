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
import { ChevronLeft, ChevronRight, Star } from '@/components/icons';
import { STATUS, noon, ymd } from '@/features/library/shelf';
import type { Status } from '@/features/library/shelf';
import { statusLabel } from '@/features/library/labels';
import type { FriendEvent } from './data';
import { AGES, AGE_LABEL } from './layout';
import type { Age, Kind, Media } from './layout';
import {
  Blank,
  Cover,
  Count,
  Head,
  MEDIA_META,
  MediaFilter,
  Pad,
  Picker,
  TYPE_LABEL,
  Title,
  useOpenItem
} from './shell';
import {
  WEEKS,
  ago,
  backlog,
  byMedia,
  finishedYears,
  heatmap,
  inProgress,
  onThisDay,
  ratingStats,
  spinPool,
  tasteLine,
  topThemes,
  yearStats
} from './stats';
import type { Logged } from './stats';

export type WidgetCtx = {
  items: Logged[];
  themes: ReadonlyMap<number, readonly string[]>;
  friends: FriendEvent[];
  /** Non-empty when the feed could not load. The tile says so rather than reading empty. */
  friendsError: string;
  /** One clock for the whole page, so twelve widgets cannot disagree about today. */
  now: Date;
  finish: (item: Logged) => Promise<void>;
  setStatus: (item: Logged, status: Status) => Promise<void>;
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

const BTN = 'h-9 shrink-0 cursor-pointer rounded-control px-4 text-meta font-bold whitespace-nowrap transition-colors';
const SOLID = `${BTN} bg-white text-[#111] hover:bg-[#FFE3E3]`;
const GHOST = `${BTN} border border-white/20 hover:border-coral`;

const TYPE_COLOUR = { game: MEDIA_META.game, movie: MEDIA_META.movie, book: MEDIA_META.book } as const;

/** The date a row joined the shelf. There is no "started on" column to read instead. */
const shelvedOn = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

// ============================================================ pick up where you left off

function Continue({ ctx, media, onMedia, h }: WidgetProps) {
  const open = useOpenItem();
  const [at, setAt] = useState(0);
  const [undo, setUndo] = useState<Logged | null>(null);

  const list = useMemo(() => inProgress(byMedia(ctx.items, media)), [ctx.items, media]);
  // The list shrinks under us when something is marked finished, and a filter change
  // resets to the first item. Modulo rather than clamping: the arrows wrap.
  const index = list.length ? at % list.length : 0;
  const item = list[index];

  useResetOn(media, () => setAt(0));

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
            onClick={async () => {
              await ctx.setStatus(undo, STATUS.inProgress);
              setUndo(null);
            }}
            className="no-drag h-8 cursor-pointer self-start rounded-control border border-white/18 px-3 text-[12px] font-bold hover:border-coral hover:text-coral-soft"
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
      {/* the cover itself, blown up and blurred, is the tile's background */}
      {item.cover && (
        <img
          src={item.cover}
          alt=""
          aria-hidden
          className="pointer-events-none absolute -inset-10 h-[calc(100%+80px)] w-[calc(100%+80px)] object-cover opacity-50 blur-[40px] saturate-125"
        />
      )}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'linear-gradient(90deg, rgba(10,8,10,.92) 0%, rgba(10,8,10,.55) 100%)' }}
      />

      <div className="relative flex h-full flex-col gap-[clamp(6px,1.8cqh,14px)] py-[clamp(12px,2.6cqw,22px)] pl-[clamp(52px,6cqw,64px)] pr-[clamp(52px,6cqw,64px)]">
        {/* The header spans the tile, so the title gets the full width and the filter
            sits in the corner its menu opens from. No counter: it squeezed the title
            down to "Pick up where yo…", and the dots below already say which of how
            many this is. */}
        <Head title="Pick up where you left off" media={media} onMedia={onMedia} />

        <div className="flex min-h-0 flex-1 items-center gap-[clamp(12px,3cqw,28px)]">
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

          <div className="flex min-w-0 flex-1 flex-col gap-[clamp(6px,1.6cqh,12px)]">
            <button
              type="button"
              onClick={() => open(item.type, item.mediaId)}
              className="no-drag cursor-pointer truncate text-left text-[clamp(18px,5cqw,38px)] font-extrabold leading-[1.05] tracking-[-0.02em] transition-colors hover:text-[#FFD0D0]"
            >
              {item.title}
            </button>

            <div className="flex flex-wrap items-center gap-2 text-meta text-white/70">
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
              <div className="mt-[clamp(2px,1.4cqh,10px)] flex flex-wrap gap-2">
                <button type="button" onClick={() => open(item.type, item.mediaId)} className={`no-drag ${SOLID}`}>
                  Open
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await ctx.finish(item);
                    setUndo(item);
                  }}
                  className={`no-drag ${GHOST} hover:border-[#78C896] hover:text-[#BFF0D2]`}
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
                className={`no-drag h-1.5 cursor-pointer rounded-full transition-all duration-200 ${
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
            className={`no-drag absolute top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-[rgba(10,8,10,.6)] transition-colors hover:bg-white/14 ${
              d < 0 ? 'left-2.5' : 'right-2.5'
            }`}
          >
            {d < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
        ))}

      {undo && (
        <div className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 whitespace-nowrap rounded-card border border-white/14 bg-raised py-1.5 pl-3 pr-1.5 text-[12px] font-semibold">
          Marked {statusLabel(STATUS.finished, undo.type).toLowerCase()}
          <button
            type="button"
            onClick={async () => {
              await ctx.setStatus(undo, STATUS.inProgress);
              setUndo(null);
            }}
            className="no-drag h-6.5 cursor-pointer rounded-control bg-white/8 px-2.5 text-[12px] font-extrabold text-coral-soft hover:bg-coral/16"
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

function Year({ ctx, media, onMedia }: WidgetProps) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = useMemo(() => byMedia(ctx.items, media), [ctx.items, media]);
  const years = useMemo(() => finishedYears(shown, ctx.now), [shown, ctx.now]);

  // Not persisted, unlike the media filter: a year saved today reads as stale the
  // moment the next one starts, and "this year" is what the widget is for.
  const [year, setYear] = useState(ctx.now.getFullYear());
  // the filter can remove the only year that had anything in it
  const on = years.includes(year) ? year : ctx.now.getFullYear();

  const stats = useMemo(() => yearStats(shown, ctx.now, on), [shown, ctx.now, on]);
  const peak = Math.max(1, ...stats.months);
  const tint = MEDIA_META[media].colour;
  const current = on === ctx.now.getFullYear();

  const big = hover === null ? stats.total : stats.months[hover];
  // the breakdown follows the hover too, so the bar you are pointing at is explained
  // rather than annotated — a native title tooltip sat over the chart and said less
  const perType = hover === null ? stats.perType : stats.monthTypes[hover];

  return (
    <Pad>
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
          <span className="min-w-0 flex-1 truncate text-micro font-bold uppercase tracking-[0.12em] text-white/55">
            {MONTHS[hover]} {on}
          </span>
        )}
        <MediaFilter value={media} onPick={onMedia} />
      </div>

      <div className="flex items-baseline gap-2">
        <span className="text-[clamp(34px,13cqw,58px)] font-extrabold leading-[0.9] tracking-[-0.03em] tabular-nums">
          {big}
        </span>
        <span className="text-[14px] text-white/65">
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
        className="mt-auto grid h-[min(34cqh,90px)] grid-cols-12 items-end gap-1"
      >
        {stats.months.map((n, i) => (
          <div
            key={MONTHS[i]}
            onMouseEnter={() => setHover(i)}
            className="flex h-full items-end"
          >
            <div
              className="w-full rounded-[2px] transition-[height,background] duration-200"
              style={{
                // a month with nothing still shows a sliver, so the axis stays readable
                height: `${n ? Math.max(6, (n / peak) * 100) : 3}%`,
                background: n ? tint : 'rgba(255,255,255,.12)',
                opacity: hover === null || hover === i ? 1 : 0.45
              }}
            />
          </div>
        ))}
      </div>
    </Pad>
  );
}

// ========================================================================== friends

function Friends({ ctx, media, onMedia }: WidgetProps) {
  const open = useOpenItem();
  const feed = useMemo(() => byMedia(ctx.friends, media), [ctx.friends, media]);

  return (
    <Pad className="gap-2 pl-5.5 pr-3">
      <Head title="Friends" media={media} onMedia={onMedia}>
        <Count>{feed.length ? `${feed.length} update${feed.length === 1 ? '' : 's'}` : ''}</Count>
      </Head>

      {ctx.friendsError ? (
        <Blank>{ctx.friendsError}</Blank>
      ) : !feed.length ? (
        <Blank>
          {ctx.friends.length
            ? `Nothing from your friends about ${MEDIA_META[media].label.toLowerCase()} yet.`
            : 'Follow someone and what they log turns up here.'}
        </Blank>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pr-1.5 scrollbar-thin">
          {feed.map(f => (
            <button
              key={f.key}
              type="button"
              onClick={() => open(f.type, f.mediaId)}
              className="no-drag -ml-2 flex shrink-0 cursor-pointer items-center gap-2.5 rounded-card px-2 py-1.5 text-left hover:bg-white/6"
            >
              {f.avatar ? (
                <img src={f.avatar} alt="" className="h-8 w-8 shrink-0 rounded-card object-cover" />
              ) : (
                <span
                  aria-hidden
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-card text-meta font-extrabold text-ink-inverse"
                  style={{ background: MEDIA_META[f.type].colour }}
                >
                  {f.user.slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-px">
                <span className="truncate text-meta text-white/70">
                  <span className="font-bold text-white">{f.user}</span> {f.verb}{' '}
                  <span className="font-bold text-white">{f.title}</span>
                </span>
                <span className="text-micro text-white/50">
                  {TYPE_LABEL[f.type]}
                  {f.rating > 0 && ` · ★ ${f.rating}`} · {ago(f.at, ctx.now)}
                </span>
              </span>
              <Cover src={f.cover} alt={f.title} className="aspect-3/4 w-6.5 shrink-0 rounded-[3px]" />
            </button>
          ))}
        </div>
      )}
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
            className="-mx-2 grid grid-cols-[104px_minmax(0,1fr)_30px] items-center gap-2.5 rounded-card px-2 py-0.75 text-[12px] transition-colors hover:bg-white/7"
          >
            <span className="truncate font-semibold">{t.name}</span>
            <span className="h-1.75 overflow-hidden rounded-full bg-white/8">
              <span
                className="block h-full rounded-full transition-[width] duration-300"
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
                  className="block h-full rounded-full bg-gold transition-[width] duration-300"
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

function Activity({ ctx, media, onMedia }: WidgetProps) {
  const [hover, setHover] = useState<number | null>(null);
  const map = useMemo(() => heatmap(byMedia(ctx.items, media), ctx.now), [ctx.items, ctx.now, media]);
  const { rgb } = MEDIA_META[media];

  const cell = hover === null ? null : map.cells[hover];
  const head = cell
    ? `${new Date(`${cell.day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${cell.n} ${cell.n === 1 ? 'entry' : 'entries'}`
    : map.streak
      ? `${map.streak}-day streak`
      : 'No streak yet';

  return (
    <Pad>
      <Head title="Activity" media={media} onMedia={onMedia}>
        <span className="flex-1" />
        <span
          className="min-w-0 shrink truncate text-right text-meta font-extrabold"
          style={{ color: `rgba(${rgb},.85)` }}
        >
          {head}
        </span>
      </Head>

      <div
        onMouseLeave={() => setHover(null)}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden"
      >
        <div
          className="grid grid-flow-col gap-[3px]"
          style={{
            // the map has to fit whatever cell count the tile was given, so the square
            // size is solved from the tile rather than fixed
            ['--cell' as string]: `min((100cqw - 44px - ${WEEKS - 1} * 3px) / ${WEEKS}, (100cqh - 82px - 6 * 3px) / 7, 26px)`,
            gridTemplateRows: 'repeat(7, var(--cell))',
            gridAutoColumns: 'var(--cell)'
          }}
        >
          {map.cells.map((c, i) => (
            <span
              key={c.day}
              onMouseEnter={() => setHover(i)}
              title={`${c.day}: ${c.n}`}
              style={{
                borderRadius: 'calc(var(--cell) / 4)',
                background: c.n
                  ? `rgba(${rgb},${level(c.n, map.max)})`
                  : 'rgba(255,255,255,.06)',
                outline: hover === i ? '1.5px solid #fff' : 'none',
                outlineOffset: '1px'
              }}
            />
          ))}
        </div>
      </div>
    </Pad>
  );
}

/** Three filled steps against the busiest day in the current filter. */
function level(n: number, max: number): number {
  if (max <= 0) return 0;
  const share = n / max;
  return share > 0.66 ? 1 : share > 0.33 ? 0.6 : 0.3;
}

// ======================================================================= favourites

function Favourites({ ctx, media, onMedia }: WidgetProps) {
  const open = useOpenItem();
  const rail = useRef<HTMLDivElement>(null);
  const favs = useMemo(() => byMedia(ctx.items, media).filter(i => i.favourited), [ctx.items, media]);

  const scroll = (d: number) => rail.current?.scrollBy({ left: d * rail.current.clientWidth * 0.8, behavior: 'smooth' });

  return (
    <Pad>
      <Head title="Favourites" media={media} onMedia={onMedia}>
        <Count>{favs.length || ''}</Count>
        <span className="flex-1" />
        {favs.length > 1 &&
          ([-1, 1] as const).map(d => (
            <button
              key={d}
              type="button"
              onClick={() => scroll(d)}
              aria-label={d < 0 ? 'Scroll left' : 'Scroll right'}
              className="no-drag flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/16 transition-colors hover:bg-white/10"
            >
              {d < 0 ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
            </button>
          ))}
      </Head>

      {!favs.length ? (
        <Blank>Heart something and it lands here.</Blank>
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
        <Blank>Nothing on this date yet. Come back next year.</Blank>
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
            <span className="text-[12px] text-white/60">
              {memory.verb} {new Date(memory.when).getFullYear()}
            </span>
            <button
              type="button"
              onClick={() => open(memory.item.type, memory.item.mediaId)}
              className="no-drag line-clamp-2 cursor-pointer text-left text-[16px] font-extrabold leading-tight transition-colors hover:text-[#FFD0D0]"
            >
              {memory.item.title}
            </button>
            {memory.item.rating > 0 && (
              <span className="flex items-center gap-1 text-[12px] font-bold text-gold">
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
        <Blank>Nothing has been sitting there {AGE_LABEL[age].toLowerCase()}. Yet.</Blank>
      ) : !item ? (
        <div className="flex flex-1 flex-col justify-center gap-1.5">
          <span className="text-[16px] font-extrabold">Backlog sorted.</span>
          <span className="text-[12px] text-white/60">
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
              className="no-drag min-w-0 flex-1 cursor-pointer truncate text-left text-[14px] font-extrabold hover:text-[#FFD0D0]"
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
              className="no-drag h-8 shrink-0 cursor-pointer rounded-control border border-white/18 px-3 text-[12px] font-bold hover:border-coral hover:text-coral-soft"
            >
              Drop
            </button>
            <button
              type="button"
              onClick={() => {
                setSeen(s => [...s, item.mediaId]);
                setDone(d => ({ ...d, kept: d.kept + 1 }));
              }}
              className="no-drag h-8 shrink-0 cursor-pointer rounded-control bg-white px-3 text-[12px] font-extrabold text-[#111] hover:bg-[#FFE3E3]"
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
        <Count>{pool.length ? `${pool.length} waiting` : ''}</Count>
      </Head>

      {!item ? (
        <Blank>Your backlog is empty. Enviable.</Blank>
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
              className="text-micro font-bold uppercase tracking-wider"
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
            <span className="truncate text-[12px] text-[#BFF0D2]">
              {started ? `${statusLabel(STATUS.inProgress, item.type)} now. Good pick.` : 'Waiting on your shelf.'}
            </span>

            <div className="mt-auto flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setTurn(t => t + 1);
                  setStarted(false);
                }}
                className="no-drag h-7.5 shrink-0 cursor-pointer rounded-control border border-white/18 px-3 text-[12px] font-bold hover:border-coral"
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
                className="no-drag h-7.5 shrink-0 cursor-pointer rounded-control bg-white px-3 text-[12px] font-extrabold text-[#111] hover:bg-[#FFE3E3]"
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

const BODIES: Record<Kind, (p: WidgetProps) => React.ReactElement> = {
  continue: Continue,
  year: Year,
  friends: Friends,
  taste: Taste,
  ratings: Ratings,
  streak: Activity,
  favs: Favourites,
  otd: OnThisDay,
  nudge: Nudge,
  spin: Spin
};

export function WidgetBody({ kind, ...props }: WidgetProps & { kind: Kind }) {
  const Body = BODIES[kind];
  return <Body {...props} />;
}

/** What the finish date is stamped with when a widget marks something done. */
export const today = (now: Date) => ({ at: noon(ymd(now)), precision: 'day' as const });
