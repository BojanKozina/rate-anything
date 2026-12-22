import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CATEGORIES } from './homeData';
import type { CategoryKey } from './homeData';
import { BTN, MENU } from '@/components/controls';
import { CoverTint } from '@/components/coverTint';
import { Heart } from '@/components/icons';
import { StarPicker, Stars } from '@/components/stars';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { STATUS, STATUS_META, libraryOwner, setShelfState, statusLabel } from '@/features/library/api';
import { FinishPopup } from '@/features/library/FinishDialog';
import { StatusOptions } from '@/features/library/StatusOptions';
import type { Finish, LibraryItem, Status } from '@/features/library/api';

function Cover({
  src,
  alt,
  ratio = 'aspect-3/4',
  className = ''
}: {
  src: string | null;
  alt: string;
  ratio?: string;
  className?: string;
}) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={`${ratio} w-full bg-white/6 object-cover ${className}`} />
  ) : (
    <div className={`flex ${ratio} w-full items-end bg-white/6 p-2 ${className}`}>
      <span className="line-clamp-2 text-micro font-semibold text-white/55">{alt}</span>
    </div>
  );
}

/** The card's own rating control. Not started cannot be rated — the same rule the
 *  details page enforces, since a rating implies you have started the thing. */
function CardRating({ item, fail }: { item: LibraryItem; fail: (msg: string) => void }) {
  if (item.status === STATUS.notStarted) return <Stars n={item.rating} />;

  async function rate(n: number) {
    try {
      // clicking the star you are on clears the rating
      await setShelfState(libraryOwner(), item.mediaId, { rating: n === item.rating ? null : n });
      fail('');
    } catch {
      fail('Could not save that');
    }
  }

  /* The halves are narrow here, which SC 2.5.8 allows: the details page carries the
     same rating on a bigger control, and a wider box would not fit a 136px card. */
  return (
    // unrated stars wait for the pointer or the keyboard, so a shelf reads as covers
    <span className={`relative z-20 flex items-center transition-opacity ${item.rating ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
      <StarPicker value={item.rating} onPick={rate} size={14} box="h-6" />
    </span>
  );
}

export function SectionHeading({ title }: { title: string }) {
  return (
    <div className="mb-4 flex items-baseline justify-between">
      <h2 className="text-title font-bold">{title}</h2>
    </div>
  );
}

/** One title on a shelf: the cover, then its name, status and stars on the page. */
export function ShelfCard({ item }: { item: LibraryItem }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));

  const { status } = item;
  const label = statusLabel(status, item.type);

  async function save(patch: Parameters<typeof setShelfState>[2]) {
    setOpen(false);
    try {
      await setShelfState(libraryOwner(), item.mediaId, patch);
      setErr('');
    } catch {
      setErr('Could not save that');
    }
  }
  const [asking, setAsking] = useState(false);
  const pick = (s: Status) => {
    if (s !== STATUS.finished) return void save({ status: s });
    setOpen(false);
    setAsking(true);
  };

  return (
    <article
      /* isolate keeps the menu's z inside this box, so a card can never paint over
         the sticky filter bar; the open card still rises above its siblings. */
      className={`group relative isolate min-w-0 ${open ? 'z-30' : ''}`}
    >
      <div className="relative transition-transform duration-300 motion-safe:group-hover:-translate-y-1.5">
        <div className="overflow-hidden rounded-control ring-1 ring-white/13">
          <Cover src={item.cover} alt={item.title} ratio={item.type === 'book' ? 'aspect-2/3' : 'aspect-3/4'} />
        </div>
        <button
          type="button"
          aria-pressed={item.favourited}
          aria-label={`${item.favourited ? 'Remove from' : 'Add to'} favourites: ${item.title}`}
          onClick={() => void save({ favourited: !item.favourited })}
          className="absolute right-2 top-2 z-20 flex h-9 w-9 cursor-pointer items-center justify-center rounded-control bg-ground/80 text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Heart size={18} on={item.favourited} className={item.favourited ? 'text-coral' : ''} />
        </button>
      </div>

      <h3 id={`card-${item.mediaId}`} className="mt-2.5 truncate text-body font-bold" title={item.year ? `${item.title} (${item.year})` : item.title}>
        {item.title}
      </h3>

      <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
        {/* focusout rather than a full-screen scrim: the card lifts on hover, and a
            transform would anchor a fixed overlay to the card instead of the page */}
        <div className="relative" onBlur={closeOnFocusOut(() => setOpen(false))}>
          <button
            ref={trigger}
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={`${item.title}: ${label}. Change status`}
            onClick={() => setOpen(o => !o)}
            className="relative z-20 flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap text-meta text-white/70 transition-colors hover:text-white"
          >
            <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: STATUS_META[status].dot }} />
            {label}
          </button>

          {open && (
            <div
              ref={menu}
              role="menu"
              aria-label="Set status"
              onKeyDown={onKeyDown}
              className={`${MENU} bottom-8 left-0 w-fit min-w-57`}
            >
              <StatusOptions value={status} type={item.type} onPick={pick} />
            </div>
          )}
        </div>
        <CardRating item={item} fail={setErr} />
      </div>

      {/* Over the footer row rather than below it, so the card never changes height.
          Only a failure shows: a success is visible in the card itself. */}
      {err && (
        <div className="absolute inset-x-0 bottom-0 z-40 flex h-6 items-center bg-ground">
          <span role="status" className="truncate text-micro text-coral-soft">{err}</span>
        </div>
      )}

      {/* The whole card opens the title, but as a sibling of the other controls rather
          than their parent — nesting one button inside another is invalid. */}
      <button
        type="button"
        aria-labelledby={`card-${item.mediaId}`}
        onClick={() => navigate(`/${item.type}s/${item.mediaId}`)}
        className="absolute inset-0 z-10 cursor-pointer rounded-control"
      />

      {asking && (
        <FinishPopup
          item={item}
          saved={status === STATUS.finished ? { at: item.finishedAt, precision: item.finishedPrecision } : null}
          onClose={() => setAsking(false)}
          onPick={finished => {
            setAsking(false);
            void save({ status: STATUS.finished, finished });
          }}
        />
      )}
    </article>
  );
}

/** Something you are in the middle of, as a wide panel in its own cover's colour. */
export function NowPanel({ item }: { item: LibraryItem }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  const go = () => navigate(`/${item.type}s/${item.mediaId}`);

  async function finish(finished: Finish) {
    setAsking(false);
    try {
      await setShelfState(libraryOwner(), item.mediaId, { status: STATUS.finished, finished });
    } catch {
      setErr('Could not save that. Try again.');
    }
  }

  return (
    <article className="relative flex h-62.5 min-w-0 overflow-hidden rounded-panel only:col-span-full">
      <CoverTint src={item.cover} />
      <button
        type="button"
        onClick={go}
        aria-label={`Open ${item.title}`}
        className="relative h-full w-37.5 shrink-0 cursor-pointer min-[1180px]:w-47"
      >
        <Cover src={item.cover} alt={item.title} ratio="h-full" />
      </button>
      <div className="relative flex min-w-0 flex-1 flex-col gap-2 p-5 min-[1180px]:px-7 min-[1180px]:py-6.5">
        <span className="text-body font-bold text-white/80">{statusLabel(item.status, item.type)} now</span>
        <h3 title={item.title} className="line-clamp-3 break-words text-[28px] font-bold leading-[1.04] tracking-[-0.03em] min-[1180px]:text-[40px]">
          {item.title}
        </h3>
        {err && <p role="alert" className="text-meta font-bold">{err}</p>}
        <div className="mt-auto flex flex-wrap gap-2.5">
          <button type="button" onClick={go} className={`${BTN} h-10 bg-ink text-ground hover:bg-white`}>Open</button>
          <button type="button" onClick={() => setAsking(true)} className={`${BTN} h-10 border border-white/45 hover:border-white`}>
            Mark {statusLabel(STATUS.finished, item.type).toLowerCase()}
          </button>
        </div>
      </div>
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-panel ring-1 ring-inset ring-white/8" />

      {asking && <FinishPopup item={item} onClose={() => setAsking(false)} onPick={f => void finish(f)} />}
    </article>
  );
}

/** Fan of dashed ghost cards behind an accent plus tile. */
function GhostFan({ accent }: { accent: string }) {
  // one `transform` per card: mixing Tailwind's -translate-x-1/2 with the individual
  // `translate` property composes them instead of combining, which breaks the fan.
  // Outer cards stay unfilled — a solid fill turns the fan into one dark blob.
  const at = (x: number, deg: number) => `translateX(calc(-50% + ${x}px)) rotate(${deg}deg)`;

  return (
    <div aria-hidden className="relative mx-auto mb-7 h-26 w-84">
      {[[-104, -18], [-52, -9], [52, 9], [104, 18]].map(([x, deg]) => (
        <span
          key={x}
          className="absolute left-1/2 top-1 h-24 w-18 rounded-card border border-dashed border-white/30"
          style={{ transform: at(x, deg) }}
        />
      ))}
      <span
        className="absolute left-1/2 top-0 z-10 flex h-26 w-20 items-center justify-center rounded-panel border-2 text-section font-bold"
        style={{
          transform: at(0, 0),
          borderColor: accent,
          background: `color-mix(in oklab, ${accent} 10%, transparent)`,
          color: accent
        }}
      >
        +
      </span>
    </div>
  );
}

export function EmptyShelf({ category, onAdd }: { category: CategoryKey; onAdd: () => void }) {
  const cat = CATEGORIES[category];
  return (
    <div className="rounded-panel border border-dashed border-white/16 bg-raised/50 px-6 pb-10 pt-11 text-center">
      <GhostFan accent={cat.accent} />
      <h2 className="text-section font-extrabold">{cat.emptyTitle}</h2>
      <p className="mx-auto mt-3 max-w-120 text-body leading-relaxed text-white/70">{cat.emptyBody}</p>
      <button
        type="button"
        onClick={onAdd}
        className="mt-6 cursor-pointer rounded-control bg-coral px-6 py-3 text-body font-bold text-ink-inverse transition-colors hover:bg-coral-hover"
      >
        + Add a {cat.singular}
      </button>
    </div>
  );
}

/** Dashed quick-add tile used on an empty Home. */
export function QuickAdd({ category, onAdd }: { category: CategoryKey; onAdd: () => void }) {
  const cat = CATEGORIES[category];
  return (
    <button
      type="button"
      onClick={onAdd}
      className="flex cursor-pointer flex-col items-start gap-3 rounded-panel border border-dashed border-white/16 p-5 text-left transition-colors hover:border-white/28 hover:bg-white/3"
    >
      <span
        className="flex h-12 w-12 items-center justify-center rounded-panel text-title font-bold"
        style={{ background: `color-mix(in oklab, ${cat.accent} 12%, transparent)`, color: cat.accent }}
      >
        +
      </span>
      <span className="text-lead font-bold">Add a {cat.singular}</span>
      <span className="text-meta leading-snug text-white/60">{cat.emptyBody}</span>
    </button>
  );
}
