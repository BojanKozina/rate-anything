import { Cover } from '@/components/controls';
import { DISCOVER_AT } from '@/features/home/homeData';
import type { LibraryItem } from '@/features/library/api';
import { titled } from '@/features/library/menuTag';
import { canUnlove, unlove } from '@/features/library/love';

/** The three places to fill. Only a title loved from the search can be taken out here:
 *  anything rated earlier is the person's own entry, and not one click's to undo. */
export function LovedPlaces({ items, small }: { items: LibraryItem[]; small?: boolean }) {
  const size = small ? 'h-14 w-10.5 rounded-[5px]' : 'h-28 w-21 rounded-control';
  return (
    <span className={`flex shrink-0 ${small ? 'gap-2' : 'gap-3'}`} role="group" aria-label={`${Math.min(items.length, DISCOVER_AT)} of ${DISCOVER_AT} picked`}>
      {Array.from({ length: DISCOVER_AT }, (_, i) => {
        const item = items[i];
        if (!item) return <i key={`empty${i}`} className={`${size} border-dashed border-ink/22 ${small ? 'border-[1.5px]' : 'border-2'}`} />;
        const cover = <Cover src={item.cover} alt={item.title} className={`${size} motion-safe:animate-[pop_.35s_ease-out]`} />;
        return canUnlove(item.mediaId) ? (
          <button key={item.mediaId} {...titled(item)} type="button" aria-label={`Take out ${item.title}`} title={`Take out ${item.title}`}
            onClick={() => void unlove(item.mediaId).catch(e => console.error('[RateAnything] could not take out', item.title, e))}
            className="cursor-pointer transition-opacity hover:opacity-55">
            {cover}
          </button>
        ) : <span key={item.mediaId} {...titled(item)}>{cover}</span>;
      })}
    </span>
  );
}

/** Discover before there is anything to draw a map from. */
export function LovedStart({ items, onOpen }: { items: LibraryItem[]; onOpen: () => void }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center px-10 py-10 text-center">
      <LovedPlaces items={items} />
      <h1 className="mt-7 max-w-140 text-[min(54px,6vw)] font-bold leading-none tracking-[-0.035em]">Discover starts with three things you love</h1>
      <p className="mt-4 text-[18px] text-ink/62">Add them in search, and it draws your map from what they share.</p>
      <div className="relative mt-6 flex items-center gap-4.5">
        <button type="button" onClick={onOpen} className="h-12 min-w-55 cursor-pointer rounded-card bg-coral px-7 text-[16px] font-bold text-ink-inverse hover:bg-coral-hover">
          Open search
        </button>
        {items.length > 0 && <b className="text-ink/62">{DISCOVER_AT - items.length} to go</b>}
      </div>
    </div>
  );
}
