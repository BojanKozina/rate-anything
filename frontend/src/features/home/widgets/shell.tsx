/**
 * The parts every widget shares: the glass tile, its header row, and the media filter.
 *
 * Tiles are sized by the grid, not by their contents, so each one is a size container
 * and the bodies scale themselves with `cqw`/`cqh`. A widget never knows how many cells
 * it got — only that it has to look right at any of them.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronDown } from '@/components/icons';
import { Cover } from '@/components/controls';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { STATUS, statusLabel } from '@/features/library/api';
import type { MediaType } from '@/features/library/api';
import { titled } from '@/features/library/menuTag';
import { MEDIA } from './layout';
import type { Media } from './layout';

export const MEDIA_META: Record<Media, { label: string; colour: string; rgb: string }> = {
  all: { label: 'All media', colour: '#ffffff', rgb: '255,113,113' },
  game: { label: 'Games', colour: 'var(--color-games)', rgb: '91,155,255' },
  movie: { label: 'Movies', colour: 'var(--color-movies)', rgb: '255,138,61' },
  book: { label: 'Books', colour: 'var(--color-books)', rgb: '181,123,255' }
};

/** The house pills and the cover fallback live in components/controls now: the
 *  profile wears the same ones, and it has no business importing from the widgets. */
export { BTN, CORAL, Cover, DEAD, GHOST, QUIET, SOLID } from '@/components/controls';

/** What a medium calls one of its own. */
export const TYPE_LABEL = { game: 'Game', movie: 'Movie', book: 'Book' } as const;

/**
 * Route to an item's details page. The three are the same page under three paths.
 *
 * `page: 0` is the home itself: the details page's back rail normally returns to the
 * category the item belongs to, which is not where you were if you opened it from a
 * widget.
 */
export const useOpenItem = () => {
  const navigate = useNavigate();
  return (type: 'game' | 'movie' | 'book', mediaId: number) =>
    navigate(`/${type}s/${mediaId}`, { state: { page: 0 } });
};

/**
 * The tile itself.
 *
 * `container-type: size` rather than `inline-size`: the bodies need the height too — a
 * 1-row Activity and a 2-row Activity differ only in how tall they are, and the cell
 * size is computed from both.
 */
export function Tile({ children }: { children: React.ReactNode }) {
  return (
    <div className="group/tile relative h-full w-full overflow-hidden rounded-panel border border-ink/8 bg-panel [container-type:size]">
      {children}
    </div>
  );
}

/** Nowrap and ellipsised: a narrow tile truncates rather than wraps. */
export function Title({ children }: { children: React.ReactNode }) {
  return (
    <span className="min-w-0 flex-1 truncate text-body font-bold text-ink/72">
      {children}
    </span>
  );
}

/**
 * A menu that opens inside the tile.
 *
 * Three widgets need one now — the media filter everywhere, the backlog's "sitting
 * for", and the year picker — so it is one component rather than three copies of the
 * same twenty lines.
 *
 * The menu is positioned against the tile, not the trigger, and a dim overlay covers
 * the tile behind it. Anything escaping the tile would be clipped away entirely on a
 * one-row widget, which is 180px tall and holds nothing.
 */
export function Picker<T extends string | number>({
  value,
  choices,
  onPick,
  label,
  tone = 'pill',
  left,
  bare
}: {
  value: T;
  choices: { value: T; label: string; short?: string; dot?: string }[];
  onPick: (v: T) => void;
  /** What a screen reader hears before the current value. */
  label: string;
  /** `pill` is the bordered control in a header; `title` is the header text itself. */
  tone?: 'pill' | 'title';
  /** Opens this far from the tile's left edge instead of against its right one. */
  left?: number;
  /** Only the dot and the arrow, for a header with no room for the word. */
  bare?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));
  const current = choices.find(c => c.value === value);

  return (
    <div className={tone === 'title' ? 'min-w-0 flex-1' : 'shrink-0'} onBlur={closeOnFocusOut(() => setOpen(false))}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${current?.label ?? value}`}
        onClick={() => setOpen(o => !o)}
        className={
          tone === 'title'
            ? 'no-drag flex h-7 max-w-full cursor-pointer items-center gap-1.5 truncate text-body font-bold text-ink/72 transition-colors hover:text-white'
            : 'no-drag flex h-7 cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-control px-[9px] text-meta font-bold text-ink/72 transition-colors hover:bg-ink/9 hover:text-white aria-expanded:bg-ink/9'
        }
      >
        {current?.dot && <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: current.dot }} />}
        {!bare && <span className="truncate">{current?.short ?? current?.label ?? value}</span>}
        <ChevronDown size={11} className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          <div
            aria-hidden
            onClick={() => setOpen(false)}
            className="absolute inset-0 z-40 bg-[rgba(13,11,12,.62)]"
          />
          <div
            ref={menu}
            role="menu"
            aria-label={label}
            onKeyDown={onKeyDown}
            className="no-drag absolute top-2.5 z-50 flex max-h-[calc(100%-20px)] min-w-39.5 flex-col overflow-y-auto rounded-card bg-overlay p-[5px] shadow-panel scrollbar-thin"
            style={left === undefined ? { right: 10 } : { left }}
          >
            {choices.map(c => (
              <button
                key={c.value}
                type="button"
                role="menuitemradio"
                aria-checked={c.value === value}
                data-current={c.value === value}
                onClick={() => {
                  onPick(c.value);
                  setOpen(false);
                }}
                className="flex h-8.5 shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 text-left text-meta font-bold hover:bg-ink/9 aria-checked:bg-ink/12"
              >
                {c.dot && <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: c.dot }} />}
                <span className="flex-1">{c.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The media filter every widget carries. */
export function MediaFilter({ value, onPick, bare, left }: { value: Media; onPick: (m: Media) => void; bare?: boolean; left?: number }) {
  return (
    <Picker
      value={value}
      onPick={onPick}
      label="Filter"
      bare={bare}
      left={left}
      choices={MEDIA.map(m => ({
        value: m,
        label: MEDIA_META[m].label,
        short: m === 'all' ? 'All' : undefined,
        dot: MEDIA_META[m].colour
      }))}
    />
  );
}

/** For a control the tile only offers once you are on it: pointer or keyboard. */
export const ON_HOVER =
  'opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-within/tile:opacity-100';

/** A one-title tile this small shows only the filter's dot. */
export const tight = (w: number, h: number) => w === 3 || (w === 4 && h === 2);

/** An element's own width, for the tiles that have to count what fits. 0 until laid out. */
export function useWidth() {
  // state, not a ref: the box often arrives later than the widget, with the shelf
  const [el, ref] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, width] as const;
}

/** What a tile says when it has nothing to show. Centred, quiet, never empty. */
export function Blank({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center px-2 text-center text-meta text-ink/55">
      {children}
    </div>
  );
}

/** The standard padded column every widget lays its header and body out in. */
export function Pad({
  children,
  className = '',
  ref
}: {
  children: React.ReactNode;
  className?: string;
  /** The heatmap measures it: the day bloom grows from a point inside this box. */
  ref?: React.Ref<HTMLDivElement>;
}) {
  return (
    // relative, so an overlay pinned to inset-0 is pinned to the padded box
    <div ref={ref} className={`relative flex h-full flex-col gap-2.5 px-5.5 py-5 ${className}`}>
      {children}
    </div>
  );
}

/** The header row: title, then whatever the widget wants, then the filter. */
export function Head({
  title,
  media,
  onMedia,
  bare,
  children
}: {
  title: React.ReactNode;
  media: Media;
  onMedia: (m: Media) => void;
  bare?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="-mr-1.5 flex min-h-7 shrink-0 items-center gap-1.5">
      <Title>{title}</Title>
      {children}
      <MediaFilter value={media} onPick={onMedia} bare={bare} />
    </div>
  );
}

/** What a widget says before it has anything to show: what is missing, what would
 *  fill it and, where there is one, the way there. */
export function EmptyState({
  title,
  children,
  action,
  other
}: {
  title: string;
  children: React.ReactNode;
  action?: { label: string; onClick: () => void };
  other?: { label: string; onClick: () => void };
}) {
  return (
    <div className="my-auto flex max-w-107.5 flex-col items-start gap-1.5">
      <span className="text-[clamp(20px,6.6cqh,24px)] font-bold leading-[1.1] tracking-[-0.025em]">{title}</span>
      <p className="text-[clamp(14px,4cqh,15px)] leading-[1.4] text-ink/68 [text-wrap:pretty]">{children}</p>
      {action && (
        <span className="mt-1.5 flex flex-wrap gap-2">
          {[action, other].map(a => a && <button key={a.label} type="button" onClick={a.onClick} className={SMALL}>{a.label}</button>)}
        </span>
      )}
    </div>
  );
}

/** The one-line-high button a tile has room for. */
export const SMALL =
  'no-drag h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-control border border-ink/20 px-[13px] text-meta font-bold transition-colors hover:border-ink/50 disabled:cursor-default disabled:opacity-50';

/**
 * One title at a time, shared by the six widgets that show a single thing.
 *
 * One row: the cover fills the left edge. Two rows: the name on top, and under it the
 * cover above the words, or beside them from five columns up.
 */
export function Poster({
  item,
  w,
  h,
  head,
  pic,
  title,
  size = h === 1 ? (w === 3 ? 'w-26' : 'w-34') : 'h-72 w-54',
  under,
  aside,
  children
}: {
  item: { mediaId: number; title: string; type: 'game' | 'movie' | 'book'; cover: string | null };
  w: number;
  h: number;
  head: React.ReactNode;
  /** Stands in for the cover and the title while something is still being picked. */
  pic?: React.ReactNode;
  title?: string;
  /** The cover's size beside the words: its width in one row, both in two. */
  size?: string;
  /** Goes below the cover and the words, which then stand side by side at any width. */
  under?: React.ReactNode;
  /** What is waiting behind this title, at the right end of a wide tile. */
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const open = useOpenItem();
  const go = () => open(item.type, item.mediaId);
  const middle = centred(w, h) && !under;
  const cover = (look: string) => (
    <button type="button" onClick={go} aria-label={`Open ${item.title}`} className={`no-drag cursor-pointer overflow-hidden ${look}`}>
      {pic ?? <Cover src={item.cover} alt={item.title} className="h-full w-full" />}
    </button>
  );
  const name = (look: string) => (
    <button
      type="button"
      key={title ?? item.mediaId}
      onClick={go}
      title={item.title}
      className={`title-in no-drag max-w-full shrink-0 cursor-pointer font-bold tracking-[-0.02em] hover:underline ${look}`}
    >
      {title ?? item.title}
    </button>
  );

  // The head must never sit in a positioned box of its own: its menu is measured
  // against the nearest one, and has to get the whole tile.
  if (h === 1)
    return (
      <div {...(!pic && titled(item))} className="relative flex h-full">
        {cover(`h-full shrink-0 ${size}`)}
        <div className={`flex min-w-0 flex-1 flex-col gap-0.75 pb-4 pt-3.5 ${w === 3 ? 'pl-3.5 pr-3' : w === 4 ? 'pl-4 pr-3' : 'pl-4.5 pr-4'}`}>
          <div className="mb-auto">{head}</div>
          {name(`text-left ${aside ? 'line-clamp-2 pb-[0.06em] text-[25px] leading-[1.08]' : `truncate leading-[1.25] ${w >= 6 ? 'text-[28px]' : 'text-[20px]'}`}`)}
          {children}
        </div>
        {aside}
      </div>
    );
  return (
    <div {...(!pic && titled(item))} className="relative flex h-full flex-col">
      <div className="shrink-0 pl-5 pr-3.5 pt-3.5">{head}</div>
      {middle ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 px-4 pb-4.5 pt-1.5">
          {cover('aspect-3/4 min-h-30 flex-[0_1_196px] rounded-[6px]')}
          <div className="flex w-full shrink-0 flex-col items-center gap-0.75 text-center">
            {name('line-clamp-2 pb-[0.06em] text-[23px] leading-[1.1]')}
            {children}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center pb-5 pl-5 pr-3.5">
          <div className="flex items-center">
            {cover(`shrink-0 rounded-[6px] ${size}`)}
            <div className={`flex min-w-0 flex-1 flex-col gap-1.25 pr-1.5 ${under ? 'pl-4' : 'pl-6'}`}>
              {name(`line-clamp-3 pb-[0.06em] text-left leading-[1.04] ${under ? 'text-[24px]' : 'text-[28px]'}`)}
              {children}
            </div>
            {aside}
          </div>
          {under}
        </div>
      )}
    </div>
  );
}

/** Two rows high and narrow: the words sit centred under the picture. */
export const centred = (w: number, h: number) => h > 1 && w <= 4;

/** The right end of a wide one-row tile: a name and the tile's menu above a row of covers. */
export function Aside({ label, menu, children }: { label: string; menu: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col justify-between pb-4 pl-2 pr-4 pt-3.5">
      <div className="-mr-1.5 flex h-7 items-center justify-between gap-2">
        <span className="whitespace-nowrap text-meta text-ink/66">{label}</span>
        {menu}
      </div>
      {children}
    </div>
  );
}

type Small = { mediaId: number; title: string; type: 'game' | 'movie' | 'book'; cover: string | null };

/** A few more titles as small covers. What a click does is the widget's to say. */
export function Covers({ items, says, onPick, look }: { items: readonly Small[]; says: (i: Small) => string; onPick: (i: Small) => void; look: string }) {
  return (
    <div className="flex gap-2">
      {items.map((i, n) => (
        // keyed by place, so the keyboard stays put when a click swaps the titles
        <button
          key={n}
          type="button"
          {...titled(i)}
          onClick={() => onPick(i)}
          title={i.title}
          aria-label={says(i)}
          className={`no-drag cursor-pointer overflow-hidden rounded-[5px] ring-1 ring-ink/13 transition-transform motion-safe:hover:-translate-y-0.75 ${look}`}
        >
          <Cover src={i.cover} alt="" className="h-full w-full" />
        </button>
      ))}
    </div>
  );
}

/** The quiet second line under a Poster's title. */
export const Sub = ({ children }: { children: React.ReactNode }) => (
  <span className="line-clamp-2 shrink-0 text-meta leading-[1.35] text-ink/66">{children}</span>
);

/** The row of buttons under it. */
export const Acts = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <div className={`mt-2 flex min-h-8 shrink-0 items-center gap-2 ${className}`}>{children}</div>
);

/**
 * Put a title on the shelf, or take it off again.
 *
 * Only ever adds as `not_started`, and only removes a row it would itself have made —
 * a title the user has actually started, finished or rated is not something a widget
 * button should be able to throw away.
 */
export function BacklogButton({ type, on, onToggle, large }: { type: MediaType; on: boolean; onToggle: () => void; large?: boolean }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      className={`no-drag mt-auto w-fit shrink-0 whitespace-nowrap cursor-pointer rounded-control border font-extrabold transition-colors ${
        large ? 'h-8 px-3.5 text-meta' : 'h-[26px] px-2.5 text-micro'
      }`}
      style={
        on
          ? { borderColor: 'color-mix(in oklab, var(--color-mint) 40%, transparent)', background: 'color-mix(in oklab, var(--color-mint) 14%, transparent)', color: 'var(--color-mint)' }
          : { borderColor: 'rgba(255,255,255,.18)', background: 'transparent', color: '#fff' }
      }
    >
      {on ? '✓ On your list' : statusLabel(STATUS.notStarted, type)}
    </button>
  );
}
