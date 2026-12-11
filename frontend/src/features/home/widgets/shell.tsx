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
    <div className="relative h-full w-full overflow-hidden rounded-panel border border-white/9 bg-[rgba(18,14,16,.72)] backdrop-blur-[14px] [container-type:size]">
      {children}
    </div>
  );
}

/** Uppercase label, nowrap and ellipsised: a narrow tile truncates rather than wraps. */
export function Title({ children }: { children: React.ReactNode }) {
  return (
    <span className="min-w-0 flex-1 truncate text-micro font-bold uppercase tracking-[0.12em] text-white/55">
      {children}
    </span>
  );
}

/** A count beside the title — "1 of 6", "12 updates". Never shrinks. */
export function Count({ children }: { children: React.ReactNode }) {
  return <span className="shrink-0 whitespace-nowrap text-[12px] text-white/50 tabular-nums">{children}</span>;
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
            ? 'no-drag flex max-w-full cursor-pointer items-center gap-1 truncate text-micro font-bold uppercase tracking-[0.12em] text-white/55 transition-colors hover:text-white/85'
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
                className="flex h-7 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-control px-2 text-left text-[12px] font-semibold hover:bg-white/8"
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

/** A cover, or a readable stand-in when the catalogue has no image for it. */
export function Cover({ src, alt, className = '' }: { src: string | null; alt: string; className?: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={`bg-white/8 object-cover ${className}`} />
  ) : (
    <span className={`flex items-end bg-white/8 p-1.5 ${className}`}>
      <span className="line-clamp-3 text-[9px] font-bold uppercase leading-tight text-white/60">{alt}</span>
    </span>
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
export function Pad({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`flex h-full flex-col gap-2.5 px-5.5 py-5 ${className}`}>{children}</div>;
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
