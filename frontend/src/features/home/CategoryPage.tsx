import Grainient from '@/components/Grainient';
import PatternWaves from '@/components/PatternWaves';
import { CATEGORIES, typeOf } from './homeData';
import type { CategoryKey } from './homeData';
import { EmptyShelf, Shelf, ShelfCard } from './cards';
import { STATUS } from '@/features/library/api';
import type { LibraryItem } from '@/features/library/api';

/** Animated backgrounds only run on the visible page. */
function Background({ category, live }: { category: CategoryKey; live: boolean }) {
  if (category === 'games') {
    return <PatternWaves color="#5A96D7" backgroundColor="#0A0A10" markSize={0.55} speed={0.3} cursorStrength={0.02} paused={!live} />;
  }
  if (category === 'movies') {
    return <Grainient className="h-full w-full" speed={live ? 0.4 : 0} />;
  }
  return (
    <div className="h-full w-full bg-[#0B0A10]">
      <div aria-hidden className="absolute left-1/2 top-1/2 h-[70%] w-[120%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-[34px] border-[#8E44E0] opacity-70 blur-[26px]" style={{ rotate: '-7deg' }} />
      <div aria-hidden className="absolute left-1/2 top-1/2 h-[52%] w-[96%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-[#C08CFF] opacity-50 blur-[2px]" style={{ rotate: '-7deg' }} />
    </div>
  );
}

type Props = {
  category: CategoryKey;
  live: boolean;
  items: LibraryItem[];
  onAdd: () => void;
};

export default function CategoryPage({ category, live, items, onAdd }: Props) {
  const cat = CATEGORIES[category];
  const mine = items.filter(i => i.type === typeOf(category));
  const rated = mine.filter(i => i.rating > 0);
  const backlog = mine.filter(i => i.status === STATUS.notStarted);

  return (
    <>
      <div className="absolute inset-0 overflow-hidden">
        <Background category={category} live={live} />
      </div>
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, rgba(8,8,11,0) 0%, rgba(8,8,11,.35) 45%, rgba(8,8,11,.92) 80%)' }}
      />

      <div className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-14 px-30 pb-40 pt-33">

          <header className="text-center">
            <h1 className="text-[84px] font-extrabold leading-none tracking-[-0.02em]" style={{ textShadow: '0 6px 30px rgba(0,0,0,.45)' }}>
              {cat.name}
            </h1>
            <p className="mt-4 text-[17px] text-white/86">{cat.tagline}</p>
          </header>

          {mine.length === 0 ? (
            <EmptyShelf category={category} onAdd={onAdd} />
          ) : (
            <>
              <section>
                <div className="mb-4 flex items-baseline justify-between">
                  <h2 className="text-[22px] font-bold">Your {cat.name.toLowerCase()}</h2>
                  <button type="button" onClick={onAdd} className="cursor-pointer text-[14px] text-white/70 hover:text-white">
                    + Add more
                  </button>
                </div>
                <div className="flex gap-5 overflow-x-auto pb-2 [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
                  {mine.map(i => <ShelfCard key={i.mediaId} item={i} />)}
                </div>
              </section>

              <Shelf title={cat.shelves[0]} items={rated} action="See all" />
              <Shelf title={cat.shelves[1]} items={backlog} action="See all" />
            </>
          )}
        </div>
      </div>
    </>
  );
}
