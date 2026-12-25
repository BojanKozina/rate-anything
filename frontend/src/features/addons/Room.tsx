import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Heart } from '@/components/icons';
import { Stars } from '@/components/stars';
import type { Addon, Group, Item } from './contract';
import { Foil } from './Foil';
import { beside, count, under } from './home';
import type { Room as RoomOf } from './home';
import { Picture } from './pictures';

/** A longer room ends in a button to its own tab, which shows everything. */
const ROW_MAX = 30;
/** What moves behind the page shows through, a step less in each room further down. */
export const roomShade = (at: number) => ({ background: `color-mix(in srgb, var(--color-ground) ${Math.min(80, 38 + at * 14)}%, transparent)` });
const NAME = 'text-[28px] font-extrabold leading-[1.02] tracking-[-0.025em] min-[1101px]:text-[44px]';
const ARROW = 'flex size-11 cursor-pointer items-center justify-center rounded-full border border-ink/24 transition-colors hover:bg-ink/12';

export function Rated({ item, className = '' }: { item: Item; className?: string }) {
  return (
    <span className={`flex min-h-4 items-center gap-2 text-meta text-ink/72 ${className}`}>
      {item.rating ? <Stars n={item.rating} size={15} /> : 'Not rated'}
      {item.fav && <span role="img" aria-label="Favourite"><Heart size={14} on className="text-ink" /></span>}
    </span>
  );
}

export function Tile({ addon, item, side, onOpen }: { addon: Addon; item: Item; side?: boolean; onOpen: (i: Item) => void }) {
  const line = under(item);
  return (
    <button type="button" onClick={() => onOpen(item)} title={item.title}
            className={`group w-full min-w-0 cursor-pointer text-left ${side ? 'grid grid-cols-[var(--w)_minmax(0,1fr)] items-center gap-3.5 min-[1101px]:gap-5' : 'block'}`}>
      <span className="block transition-transform duration-200 motion-safe:group-hover:-translate-y-1"><Foil addon={addon} picture={item.picture} shine={item.version?.shine}><Picture addon={addon} src={item.picture} name={item.title} /></Foil></span>
      <span className="block min-w-0">
        <b className={side ? 'line-clamp-3 text-[18px] leading-[1.15] tracking-[-0.015em] [overflow-wrap:anywhere] min-[1101px]:text-[22px]' : 'mt-2.5 block truncate text-body leading-[1.3]'}>{item.title}</b>
        {line && <span className={`text-meta text-ink/72 ${side ? 'mt-1.5 line-clamp-3' : 'block truncate'}`}>{line}</span>}
        {side && item.note && <span className="mt-2 line-clamp-3 text-[15px] leading-[1.4] [overflow-wrap:anywhere] min-[1101px]:text-[16px]">{item.note}</span>}
        <Rated item={item} className={side ? 'mt-2.5' : 'mt-1.5'} />
      </span>
    </button>
  );
}

/** A row that moves sideways, and whether there is anything to move to. */
function useRow(n: number) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    // the margin after the last one is not something to scroll to
    const look = () => setMore(el.scrollWidth - parseFloat(getComputedStyle(el).paddingRight) > el.clientWidth + 1);
    look();
    const seen = new ResizeObserver(look);
    seen.observe(el);
    return () => seen.disconnect();
  }, [n]);
  const roll = (by: number) => row.current?.scrollBy({ left: by * row.current.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return { row, more, roll };
}
const Arrows = ({ name, roll, className = '' }: { name: string; roll: (by: number) => void; className?: string }) => (
  <div className={`flex gap-2 ${className}`}>
    <button type="button" onClick={() => roll(-1)} aria-label={`Scroll back in ${name}`} className={ARROW}><ChevronLeft /></button>
    <button type="button" onClick={() => roll(1)} aria-label={`Scroll on in ${name}`} className={ARROW}><ChevronRight /></button>
  </div>
);

/** The author's groups as pictures to walk into. */
export function Browse({ addon, onPick }: { addon: Addon; onPick: (g: Group) => void }) {
  const { row, more, roll } = useRow(addon.groups.length);
  const shape = addon.shape === 'wide' ? 'wide' : 'square';
  return (
    <section aria-label="Browse" className="py-6 min-[1101px]:py-8">
      <div className="mb-4 flex min-h-11 items-center justify-between px-(--x)">
        <h2 className="text-[22px] font-bold leading-[1.1] tracking-[-0.02em] min-[1101px]:text-[28px]">Browse</h2>
        {more && <Arrows name="Browse" roll={roll} />}
      </div>
      <div ref={row} className="flex gap-3.5 overflow-x-auto px-(--x) pb-1 pt-1.5 [scrollbar-width:none]! min-[1101px]:gap-4.5">
        {addon.groups.map(g => (
          <button key={g.name} type="button" onClick={() => onPick(g)}
                  className={`group shrink-0 cursor-pointer text-left ${shape === 'wide' ? 'w-[186px] min-[1101px]:w-[236px]' : 'w-[132px] min-[1101px]:w-[168px]'}`}>
            <Picture addon={addon} src={g.picture} name={g.name} shape={shape} className="transition-transform duration-200 motion-safe:group-hover:-translate-y-1" />
            <b className="mt-2.5 block text-[16px] leading-[1.25] tracking-[-0.01em] min-[1101px]:text-[17px]">{g.name}</b>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Everything with one status, across the whole width. */
export function Room({ addon, room, at, empty, onOpen, onAll }: {
  addon: Addon; room: RoomOf; at: number;
  /** Nothing on the whole shelf yet: the room shows where titles will stand. */
  empty: boolean;
  onOpen: (i: Item) => void;
  onAll: () => void;
}) {
  const n = room.items.length;
  const { row, more, roll } = useRow(n);

  const words = count(addon, room.all) + (n === room.all ? '' : n ? ', newest shown above' : ', shown above');
  if (!n && !empty) {
    return (
      <section aria-label={room.name} style={roomShade(at)} className="flex items-baseline gap-3.5 px-(--x) py-4 last:grow">
        <h2 className="text-[22px] font-bold tracking-[-0.015em] text-ink/80">{room.name}</h2>
        <p className="text-body text-ink/72">{words}</p>
      </section>
    );
  }
  const grid = n <= 2 ? 'grid grid-cols-2 gap-5 pr-(--x) min-[1101px]:gap-7 [--w:var(--two)]'
    : addon.shape === 'portrait' && n === 3 ? 'grid grid-cols-3 gap-4 pr-(--x) min-[1101px]:gap-5.5 max-[1100px]:[--w:100px]' : null;
  return (
    <section aria-label={room.name} style={roomShade(at)}
             className={`grid grid-cols-[150px_minmax(0,1fr)] gap-6 pl-(--x) pt-6 last:grow last:content-start min-[1101px]:grid-cols-[200px_minmax(0,1fr)] min-[1101px]:gap-9 min-[1101px]:pt-7 ${empty ? '' : 'pb-6 min-[1101px]:pb-7'}`}>
      <div className={empty ? 'pb-5.5' : ''}>
        <h2 className={`${NAME} [overflow-wrap:anywhere]`}>{room.name}</h2>
        <p className="mt-2 text-body text-ink/80 min-[1101px]:text-[17px]">{words}</p>
        {more && <Arrows name={room.name} roll={roll} className="mt-4" />}
      </div>
      {empty ? (
        <div aria-hidden className="flex items-end gap-(--gap) overflow-hidden">
          {[0, 1, 2, 3, 4, 5, 6].map(i => <i key={i} className="h-30 w-(--w) shrink-0 rounded-t-control border border-b-0 border-dashed border-ink/28" />)}
        </div>
      ) : grid ? (
        <div className={grid}>
          {room.items.map(i => <Tile key={i.id} addon={addon} item={i} side onOpen={onOpen} />)}
        </div>
      ) : (
        // the padding leaves room for a lifted picture and the focus ring
        <div ref={row} className="-ml-1 -mt-1.5 flex items-start gap-(--gap) overflow-x-auto pb-1 pl-1 pr-(--x) pt-1.5 [scrollbar-width:none]!">
          {room.items.slice(0, ROW_MAX).map((i, k) => {
            const side = beside(addon.shape, n, k);
            return (
              <div key={i.id} className={`shrink-0 ${side ? 'w-[calc(var(--w)+170px)] min-[1101px]:w-[calc(var(--w)+220px)]' : 'w-(--w)'}`}>
                <Tile addon={addon} item={i} side={side} onOpen={onOpen} />
              </div>
            );
          })}
          {n > ROW_MAX && <button type="button" onClick={onAll} className={`${ARROW} my-auto w-auto! shrink-0 px-5 font-bold`}>Show all {room.all}</button>}
        </div>
      )}
    </section>
  );
}
