import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CATEGORIES } from './homeData';
import type { CategoryKey } from './homeData';
import { Check, Heart, Star } from '@/components/icons';
import { useMenu } from '@/components/overlay';
import { STATUS, STATUS_META, STATUS_ORDER, libraryOwner, setShelfState, statusLabel } from '@/features/library/api';
import type { LibraryItem, Status } from '@/features/library/api';

function Cover({ src, alt, className = '' }: { src: string | null; alt: string; className?: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={`aspect-3/4 w-full bg-white/6 object-cover ${className}`} />
  ) : (
    <div className={`flex aspect-3/4 w-full items-end bg-white/6 p-2 ${className}`}>
      <span className="line-clamp-2 text-micro font-semibold text-white/55">{alt}</span>
    </div>
  );
}

export function Stars({ n }: { n: number }) {
  if (!n) return <span className="text-micro text-white/55">Not rated</span>;
  return (
    <span role="img" className="flex items-center gap-px" aria-label={`${n} out of 5`}>
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} on={i <= n} className={i <= n ? 'text-gold' : 'text-white/40'} />
      ))}
    </span>
  );
}

const stamp = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

/** The card's own rating control. Not started cannot be rated — the same rule the
 *  details page enforces, since a rating implies you have started the thing. */
function CardRating({ item, fail }: { item: LibraryItem; fail: (msg: string) => void }) {
  const [hover, setHover] = useState(0);

  if (item.status === STATUS.notStarted) return <Stars n={item.rating} />;

  async function rate(n: number) {
    try {
      await setShelfState(libraryOwner(), item.mediaId, { rating: n });
      fail('');
    } catch {
      fail('Could not save that');
    }
  }

  const lit = hover || item.rating;
  return (
    <span className="relative z-20 flex items-center" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          type="button"
          aria-label={`Rate ${n} of 5`}
          onMouseEnter={() => setHover(n)}
          onClick={() => rate(n)}
          /* Under 24px wide, which SC 2.5.8 allows here: the details page carries the
             same rating on a 30x32 control. A wider box would not fit a 196px card. */
          className="-my-1.5 cursor-pointer px-0.5 py-1.5 transition-transform duration-100 motion-safe:hover:scale-125"
        >
          <Star on={n <= lit} className={n <= lit ? 'text-gold' : 'text-white/40'} />
        </button>
      ))}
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

/** `fill` lets the card stretch to a grid column; without it it keeps the fixed
 *  width the horizontal shelves need. `lead` is the "what now" row, where every
 *  card shares one status, so the chip drops its fill and gold is the rating only. */
export function ShelfCard({ item, fill, lead }: { item: LibraryItem; fill?: boolean; lead?: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));

  const { status, favourited: fav } = item;
  const label = statusLabel(status, item.type);
  const openable = item.type === 'game';
  const when =
    status === STATUS.finished && item.finishedAt
      ? `Finished ${stamp(item.finishedAt)}`
      : `Added ${stamp(item.addedAt)}`;

  async function toggleFav() {
    try {
      await setShelfState(libraryOwner(), item.mediaId, { favourited: !fav });
      setErr('');
    } catch {
      setErr('Could not save that');
    }
  }

  async function pick(s: Status) {
    setOpen(false);
    try {
      await setShelfState(libraryOwner(), item.mediaId, { status: s });
      setErr('');
    } catch {
      setErr('Could not save that');
    }
  }

  return (
    <article
      /* isolate keeps the chip's z inside this box, so a card can never paint over
         the sticky filter bar; the open card still rises above its siblings. */
      className={`${fill ? 'w-full' : 'w-49 shrink-0'} relative isolate rounded-card bg-raised shadow-card transition-transform duration-200 ${
        open ? 'z-30' : ''
      } ${openable ? 'motion-safe:hover:-translate-y-1' : ''}`}
    >
      <div className="relative overflow-hidden rounded-t-card">
        <Cover src={item.cover} alt={item.title} />
        <button
          type="button"
          aria-pressed={fav}
          aria-label={`${fav ? 'Remove' : 'Add'} ${item.title} ${fav ? 'from' : 'to'} favourites`}
          onClick={toggleFav}
          className={`absolute right-2 top-2 z-20 flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-control border bg-scrim/80 backdrop-blur-[6px] transition-colors hover:border-coral hover:bg-scrim/92 hover:text-coral ${
            fav ? 'border-coral/60 text-coral' : 'border-white/14 text-white/85'
          }`}
        >
          <Heart size={15} on={fav} />
        </button>
      </div>

      <div className="px-3 pb-3 pt-2.5">
        {/* year disambiguates a remaster from its original, and it was already fetched */}
        <h3 id={`card-${item.mediaId}`} className="truncate text-body font-bold" title={item.title}>
          {item.title}
          {item.year && <span className="ml-1.5 font-normal text-white/55">{item.year}</span>}
        </h3>
        {/* the shelf is a diary, so every card carries its own date; always rendered
            at a fixed height so nothing moves when a status changes */}
        <p className="mt-0.5 h-4 truncate text-micro text-ink-faint">{when}</p>

        <div className="mt-2 flex h-5 items-center justify-between gap-2">
          {/* focusout rather than a full-screen scrim: the card lifts on hover, and a
              transform would anchor a fixed overlay to the card instead of the page */}
          <div
            className="relative"
            onBlur={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
            }}
          >
            <button
              ref={trigger}
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={`${item.title}: ${label}. Change status`}
              onClick={() => setOpen(o => !o)}
              className={`relative z-20 flex cursor-pointer items-center gap-1.5 rounded-control px-2 py-[3px] text-micro font-semibold transition-shadow hover:shadow-ring ${
                lead ? 'border border-white/16 bg-white/6' : ''
              }`}
              style={lead ? undefined : STATUS_META[status].pill}
            >
              {lead && (
                <span className="h-2 w-2 shrink-0 rounded-control" style={{ background: STATUS_META[status].dot }} />
              )}
              {label}
            </button>

            {open && (
              <div
                ref={menu}
                role="menu"
                aria-label="Set status"
                onKeyDown={onKeyDown}
                className="absolute bottom-8 left-0 z-50 flex w-57 flex-col gap-0.5 rounded-control border border-white/12 bg-raised p-1 shadow-panel"
              >
                {STATUS_ORDER.map(s => {
                  const on = s === status;
                  return (
                    <button
                      key={s}
                      type="button"
                      role="menuitemradio"
                      data-current={on}
                      aria-checked={on}
                      onClick={() => pick(s)}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-control px-2.5 py-2 text-left text-meta font-semibold hover:bg-white/8 ${
                        on ? 'bg-white/8' : ''
                      }`}
                    >
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-control" style={{ background: STATUS_META[s].dot }} />
                      <span className="mr-auto">
                        {statusLabel(s, item.type)}
                        <span className="block text-micro font-normal text-ink-faint">{STATUS_META[s].help}</span>
                      </span>
                      {on && <Check className="mt-1 shrink-0 text-coral" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <CardRating item={item} fail={setErr} />
        </div>
      </div>

      {/* Sits over the footer row rather than below it, so the card never changes
          height. Only a failure shows: a success is visible in the chip itself. */}
      {err && (
        <div className="absolute inset-x-3 bottom-3 z-40 flex h-5 items-center rounded-control bg-raised">
          <span role="status" className="truncate text-micro text-coral-soft">{err}</span>
        </div>
      )}

      {/* The whole card opens the game, but as a sibling of the status control rather
          than its parent — nesting one button inside another is invalid. */}
      {openable && (
        <button
          type="button"
          aria-labelledby={`card-${item.mediaId}`}
          onClick={() => navigate(`/games/${item.mediaId}`)}
          className="absolute inset-0 z-10 cursor-pointer rounded-card"
        />
      )}
    </article>
  );
}

export function Shelf({ title, items }: { title: string; items: LibraryItem[] }) {
  if (!items.length) return null;
  return (
    <section>
      <SectionHeading title={title} />
      <div className="flex gap-5 overflow-x-auto pb-2 [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
        {items.map(i => <ShelfCard key={i.mediaId} item={i} />)}
      </div>
    </section>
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
