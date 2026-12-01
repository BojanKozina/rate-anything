import { useNavigate } from 'react-router';
import { CATEGORIES } from './homeData';
import type { CategoryKey } from './homeData';
import { STATUS_META, statusLabel } from '@/features/library/api';
import type { LibraryItem } from '@/features/library/api';

export const log = (name: string) => () => console.log(name);

function Cover({ src, alt, className = '' }: { src: string | null; alt: string; className?: string }) {
  return src ? (
    <img src={src} alt="" className={`aspect-3/4 w-full object-cover ${className}`} />
  ) : (
    <div className={`flex aspect-3/4 w-full items-end bg-white/6 p-2 ${className}`}>
      <span className="line-clamp-2 text-[11px] font-semibold text-white/55">{alt}</span>
    </div>
  );
}

export function Stars({ n }: { n: number }) {
  return (
    <span className="text-[13px] leading-none" aria-label={`${n} out of 5`}>
      {[1, 2, 3, 4, 5].map(i => (
        <span key={i} style={{ color: i <= n ? '#F5C451' : 'rgba(255,255,255,.28)' }}>★</span>
      ))}
    </span>
  );
}

export function SectionHeading({ title, action }: { title: string; action?: string }) {
  return (
    <div className="mb-4 flex items-baseline justify-between">
      <h2 className="text-[22px] font-bold">{title}</h2>
      {action && (
        <button type="button" onClick={log(`${action} — ${title}`)} className="cursor-pointer text-[14px] text-white/70 hover:text-white">
          {action}
        </button>
      )}
    </div>
  );
}

/** `fill` lets the card stretch to a grid column; without it it keeps the fixed
 *  width the horizontal shelves need. */
export function ShelfCard({ item, fill }: { item: LibraryItem; fill?: boolean }) {
  const navigate = useNavigate();
  const meta = STATUS_META[item.status];
  return (
    <button
      type="button"
      onClick={() => navigate(`/games/${item.mediaId}`)}
      className={`${fill ? 'w-full' : 'w-49 shrink-0'} cursor-pointer overflow-hidden rounded-[10px] bg-[#1A1416]/78 text-left shadow-[0_10px_30px_rgba(0,0,0,.35)] transition-transform duration-200 hover:-translate-y-1`}
    >
      <Cover src={item.cover} alt={item.title} />
      <div className="px-3 pb-3 pt-2.5">
        <p className="truncate text-[15px] font-bold">{item.title}</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span
            className="rounded-[4px] px-2 py-[3px] text-[11px] font-semibold"
            style={meta?.pill}
          >
            {statusLabel(item.status, item.type)}
          </span>
          <Stars n={item.rating} />
        </div>
      </div>
    </button>
  );
}

export function Shelf({ title, items, action }: { title: string; items: LibraryItem[]; action?: string }) {
  if (!items.length) return null;
  return (
    <section>
      <SectionHeading title={title} action={action} />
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
          className="absolute left-1/2 top-1 h-24 w-18 rounded-[10px] border border-dashed border-white/30"
          style={{ transform: at(x, deg) }}
        />
      ))}
      <span
        className="absolute left-1/2 top-0 z-10 flex h-26 w-20 items-center justify-center rounded-xl border-2 text-[30px] font-bold"
        style={{ transform: at(0, 0), borderColor: accent, background: `${accent}1A`, color: accent }}
      >
        +
      </span>
    </div>
  );
}

export function EmptyShelf({ category, onAdd }: { category: CategoryKey; onAdd: () => void }) {
  const cat = CATEGORIES[category];
  return (
    <div className="rounded-[18px] border border-dashed border-white/16 bg-[#0A080C]/50 px-6 pb-10 pt-11 text-center">
      <GhostFan accent={cat.accent} />
      <h3 className="text-[28px] font-extrabold">{cat.emptyTitle}</h3>
      <p className="mx-auto mt-3 max-w-120 text-[15px] leading-relaxed text-white/70">{cat.emptyBody}</p>
      <button
        type="button"
        onClick={onAdd}
        className="mt-6 cursor-pointer rounded-[4px] bg-[#FF7171] px-6 py-3 text-[15px] font-bold text-[#1A0B0B] transition-colors hover:bg-[#FF8585]"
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
      className="flex cursor-pointer flex-col items-start gap-3 rounded-[14px] border border-dashed border-white/16 p-5 text-left transition-colors hover:border-white/28 hover:bg-white/3"
    >
      <span
        className="flex h-12 w-12 items-center justify-center rounded-xl text-[24px] font-bold"
        style={{ background: `${cat.accent}1F`, color: cat.accent }}
      >
        +
      </span>
      <span className="text-[17px] font-bold">Add a {cat.singular}</span>
      <span className="text-[13px] leading-snug text-white/60">{cat.emptyBody}</span>
    </button>
  );
}
