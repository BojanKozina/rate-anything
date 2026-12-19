/**
 * The parts every widget shares: the glass tile, its header row, and the media filter.
 *
 * Tiles are sized by the grid, not by their contents, so each one is a size container
 * and the bodies scale themselves with `cqw`/`cqh`. A widget never knows how many cells
 * it got — only that it has to look right at any of them.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ChevronDown } from '@/components/icons';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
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
    <div className="relative h-full w-full overflow-hidden rounded-panel border border-white/9 bg-[rgba(18,14,16,.88)] [container-type:size]">
      {children}
    </div>
  );
}

/** Uppercase label, nowrap and ellipsised: a narrow tile truncates rather than wraps. */
export function Title({ children }: { children: React.ReactNode }) {
  return (
    <span className="min-w-0 flex-1 truncate text-meta font-bold text-white/70">
      {children}
    </span>
  );
}

/** A count beside the title — "1 of 6", "12 updates". Never shrinks. */
export function Count({ children }: { children: React.ReactNode }) {
  return <span className="shrink-0 whitespace-nowrap text-meta text-white/60 tabular-nums">{children}</span>;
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
  side = 'right'
}: {
  value: T;
  choices: { value: T; label: string; dot?: string }[];
  onPick: (v: T) => void;
  /** What a screen reader hears before the current value. */
  label: string;
  /** `pill` is the bordered control in a header; `title` is the header text itself. */
  tone?: 'pill' | 'title';
  side?: 'left' | 'right';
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
            ? 'no-drag flex max-w-full cursor-pointer items-center gap-1 truncate text-meta font-bold text-white/70 transition-colors hover:text-white'
            : 'no-drag flex h-6.5 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control border border-white/14 bg-white/4 pl-2.5 pr-2 text-micro font-bold transition-colors hover:bg-white/10'
        }
      >
        <span className="truncate">{current?.label ?? value}</span>
        <ChevronDown size={11} className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          <div
            aria-hidden
            onClick={() => setOpen(false)}
            className="absolute inset-0 z-40 bg-[rgba(8,6,8,.35)]"
          />
          <div
            ref={menu}
            role="menu"
            aria-label={label}
            onKeyDown={onKeyDown}
            className={`no-drag absolute top-2.5 z-50 flex max-h-[calc(100%-20px)] min-w-35 flex-col gap-0.5 overflow-y-auto rounded-control border border-white/14 bg-raised p-1 shadow-panel scrollbar-thin ${
              side === 'right' ? 'right-2.5' : 'left-2.5'
            }`}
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
                className="flex h-7 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-control px-2 text-left text-meta font-semibold hover:bg-white/8"
              >
                {c.dot && <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: c.dot }} />}
                <span className="flex-1">{c.label}</span>
                {c.value === value && <span className="text-coral">✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The media filter every widget carries. */
export function MediaFilter({ value, onPick }: { value: Media; onPick: (m: Media) => void }) {
  return (
    <Picker
      value={value}
      onPick={onPick}
      label="Filter"
      choices={MEDIA.map(m => ({
        value: m,
        label: MEDIA_META[m].label,
        dot: MEDIA_META[m].colour
      }))}
    />
  );
}

/** What a tile says when it has nothing to show. Centred, quiet, never empty. */
export function Blank({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center px-2 text-center text-meta text-white/55">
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
  children
}: {
  title: string;
  media: Media;
  onMedia: (m: Media) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <Title>{title}</Title>
      {children}
      <MediaFilter value={media} onPick={onMedia} />
    </div>
  );
}

/**
 * What the four newest widgets show before they have anything to show.
 *
 * Richer than `Blank` on purpose: these four can be empty because the user has not
 * done enough yet (nothing rated ★5, no friends followed), so the tile has to say
 * what would fill it and, where there is one, offer the way there. The four share a
 * layout rather than four near-copies, because the only thing that differs is which
 * colour the mark is in.
 */
export function EmptyState({
  icon,
  tint,
  ink,
  title,
  children,
  action
}: {
  icon: React.ReactNode;
  /** The round mark's background, a wash of the widget's own colour. */
  tint: string;
  /** The mark itself. */
  ink: string;
  title: string;
  children: React.ReactNode;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
      <div className="es-empty-inner flex max-w-[320px] flex-col items-center gap-2 pb-1">
        <span
          className="es-empty-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-full opacity-85"
          style={{ background: tint, color: ink }}
        >
          {icon}
        </span>
        <span className="text-meta font-bold leading-tight text-white/90">{title}</span>
        <p className="es-empty-desc text-[12px] leading-[1.45] text-white/65 [text-wrap:pretty]">{children}</p>
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="no-drag mt-0.5 h-7 cursor-pointer rounded-control border border-white/10 bg-white/[0.04] px-3 text-micro font-bold text-white/75 transition-colors hover:bg-white/10 hover:text-white"
          >
            {action.label}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Put a title on the shelf, or take it off again.
 *
 * Only ever adds as `not_started`, and only removes a row it would itself have made —
 * a title the user has actually started, finished or rated is not something a widget
 * button should be able to throw away.
 */
export function BacklogButton({ on, onToggle, large }: { on: boolean; onToggle: () => void; large?: boolean }) {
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
      {on ? '✓ In backlog' : '+ Backlog'}
    </button>
  );
}
