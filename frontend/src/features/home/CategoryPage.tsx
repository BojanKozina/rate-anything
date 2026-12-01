import { useEffect, useMemo, useRef, useState } from 'react';
import Grainient from '@/components/Grainient';
import Scanner from '@/components/Scanner';
import { CATEGORIES, typeOf } from './homeData';
import type { CategoryKey } from './homeData';
import { EmptyShelf, ShelfCard } from './cards';
import { STATUS, statusLabel } from '@/features/library/api';
import type { LibraryItem, MediaType, Status } from '@/features/library/api';

const PAGE = 4; // cards visible in a paged row
const GRID = 'grid gap-5 [grid-template-columns:repeat(4,minmax(0,1fr))]';
const DASHED =
  'rounded-xl border-[1.5px] border-dashed border-white/14 px-5 py-[22px] text-center text-[14px] text-white/55';
const MENU =
  'absolute left-0 top-11 z-50 flex min-w-full flex-col gap-0.5 rounded-md border border-white/12 bg-[#1A1416] p-1 shadow-[0_16px_40px_rgba(0,0,0,.55)]';
const ROW =
  'flex h-9 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-[4px] px-2.5 text-[13px] font-semibold hover:bg-white/8';
const PILL =
  'cursor-pointer rounded-[4px] border border-white/20 bg-white/6 px-4 py-1.5 text-[13px] font-semibold text-white/80 hover:bg-white/12 hover:text-white';

const STATUS_FILTERS: Status[] = [
  STATUS.notStarted,
  STATUS.inProgress,
  STATUS.finished,
  STATUS.shelved,
  STATUS.gaveUp
];
const SORTS = ['Recently added', 'Highest rated', 'Lowest rated'] as const;
type Sort = (typeof SORTS)[number];

const newest = (a: LibraryItem, b: LibraryItem) => b.addedAt.localeCompare(a.addedAt);

const Spinner = () => (
  <span
    aria-label="Filtering"
    className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-white/20 border-t-[#FF7171]"
  />
);

const Chevron = ({ open }: { open: boolean }) => (
  <svg
    width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
    className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
  >
    <path d="M6 9l6 6 6-6" />
  </svg>
);

const Arrow = ({ dir, onClick, off }: { dir: -1 | 1; onClick: () => void; off: boolean }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={off}
    aria-label={dir < 0 ? 'Previous' : 'Next'}
    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/18 bg-[#0A080A]/60 text-[20px] leading-none ${
      off ? 'cursor-default opacity-30' : 'cursor-pointer hover:bg-white/12'
    }`}
  >
    {dir < 0 ? '‹' : '›'}
  </button>
);

/** Animated backgrounds only run on the visible page. */
function Background({ category, live }: { category: CategoryKey; live: boolean }) {
  if (category === 'games') {
    // speed and sweep both at 0 let Scanner's loop go quiet while the page is hidden
    return (
      <div className="h-full w-full bg-[#0A0A10]">
        <Scanner
          color1="#84cc16"
          color2="#3b82f6"
          color3="#FFFFFF"
          speed={live ? 0.5 : 0}
          sweepSpeed={live ? 0.08 : 0}
          sweepWidth={1.6}
          trail={0.49}
          ripple={0.39}
          bandDensity={9.5}
          glow={0.6}
          scanDirection="vertical"
          colorSpread={0.35}
          scanline={false}
          scanlineIntensity={0.5}
          mouseInteraction={live}
          clickEffect="ping"
          reverse
          scale={1.5}
          frequency={1.85}
          lineWidth={1.2}
          brightness={1}
          vignette={0.3}
          grain
          grainIntensity={0.04}
          opacity={1}
          mouseMode="repel"
          mouseRadius={0.5}
          mouseStrength={0.05}
          intro
          lightMode={false}
        />
      </div>
    );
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

/** A row of 4 that pages with arrows, or the whole set once "See all" is on. */
function PagedRow({
  title,
  items,
  count,
  empty
}: {
  title: string;
  items: LibraryItem[];
  count?: boolean;
  empty: string;
}) {
  const [first, setFirst] = useState(0);
  const [all, setAll] = useState(false);
  const pageable = items.length > PAGE;
  const last = Math.max(0, items.length - PAGE);
  const start = Math.min(first, last);
  const arrows = pageable && !all;

  return (
    <section>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="whitespace-nowrap text-[22px] font-bold">
          {title}
          {count && items.length > 0 && <span className="ml-2 text-[14px] font-normal text-white/55">{items.length}</span>}
        </h2>
        {pageable && (
          <button type="button" onClick={() => setAll(a => !a)} className={PILL}>
            {all ? 'Show less' : 'See all'}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className={DASHED}>{empty}</p>
      ) : (
        /* The arrow gutters are always reserved, so the cards keep one size whether
           the arrows are there or not — otherwise "See all" widens every card. */
        <div className="flex items-center gap-4">
          {arrows
            ? <Arrow dir={-1} off={start === 0} onClick={() => setFirst(Math.max(0, start - PAGE))} />
            : <div className="h-11 w-11 shrink-0" />}
          {/* flex + justify-center centres a short row; the width keeps each card
              exactly as wide as it would be in a full row of four */}
          <div className="flex min-w-0 flex-1 flex-wrap justify-center gap-5">
            {(all ? items : items.slice(start, start + PAGE)).map(i => (
              <div key={i.mediaId} className="w-[calc((100%-60px)/4)]">
                <ShelfCard item={i} fill />
              </div>
            ))}
          </div>
          {arrows
            ? <Arrow dir={1} off={start >= last} onClick={() => setFirst(Math.min(last, start + PAGE))} />
            : <div className="h-11 w-11 shrink-0" />}
        </div>
      )}
    </section>
  );
}

type Option = { value: string; label: string; count?: number };

function Picker({
  name,
  value,
  options,
  active,
  openId,
  setOpenId,
  onPick
}: {
  name: string;
  value: string;
  options: Option[];
  active: boolean;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  onPick: (v: string) => void;
}) {
  const open = openId === name;
  const current = options.find(o => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenId(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpenId]);

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpenId(open ? null : name)}
        className="flex h-10 min-w-45 cursor-pointer items-center gap-2 rounded-[4px] border bg-[#120E10]/85 px-3.5 text-[13px] transition-colors hover:bg-[#1A1416]"
        style={{ borderColor: active ? 'rgba(255,113,113,.7)' : 'rgba(255,255,255,.16)' }}
      >
        <span className="font-semibold text-white/55">{name}</span>
        <span className="mr-auto font-bold">{current?.label ?? value}</span>
        <Chevron open={open} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpenId(null)} />
          <div role="listbox" className={MENU}>
            {options.map(o => (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={o.value === value}
                onClick={() => {
                  onPick(o.value);
                  setOpenId(null);
                }}
                className={`${ROW} ${o.value === value ? 'bg-white/8' : ''}`}
              >
                <span className="mr-auto">{o.label}</span>
                {o.count !== undefined && <span className="text-white/40">{o.count}</span>}
                {o.value === value && <span className="text-[#FF7171]">✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Backlog({ items, type, scroller }: { items: LibraryItem[]; type: MediaType; scroller: React.RefObject<HTMLDivElement | null> }) {
  const [status, setStatus] = useState('all');
  const [stars, setStars] = useState('any');
  const [sort, setSort] = useState<Sort>('Recently added');
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(24);
  const sentinel = useRef<HTMLDivElement>(null);

  // Debounced even though the filter is in-memory: re-filtering and re-rendering
  // the grid on every keystroke is the cost here, not a request.
  useEffect(() => {
    const t = setTimeout(() => setApplied(q.trim().toLowerCase()), 200);
    return () => clearTimeout(t); // a newer keystroke retires the pending one
  }, [q]);

  const needle = applied;
  const filtering = q.trim().toLowerCase() !== applied;
  // the search narrows the pool the filters and their counts work from
  const pool = needle ? items.filter(i => i.title.toLowerCase().includes(needle)) : items;
  const byStatus = (l: LibraryItem[]) => (status === 'all' ? l : l.filter(i => i.status === status));
  const byStars = (l: LibraryItem[]) =>
    stars === 'any' ? l : l.filter(i => i.rating === Number(stars));

  const filtered = useMemo(() => {
    const list = byStars(byStatus(pool));
    if (sort === 'Recently added') return [...list].sort(newest);
    // unrated always sinks to the bottom, whichever direction is chosen
    const dir = sort === 'Highest rated' ? -1 : 1;
    return [...list].sort((a, b) => {
      if (!a.rating !== !b.rating) return a.rating ? -1 : 1;
      return (a.rating - b.rating) * dir || newest(a, b);
    });
  }, [items, needle, status, stars, sort]);

  // changing what is being shown starts the list over
  useEffect(() => {
    setExpanded(false);
    setLimit(24);
  }, [needle, status, stars, sort]);

  const shown = expanded ? filtered.slice(0, limit) : filtered.slice(0, 12);
  const more = expanded && limit < filtered.length;

  // The page scrolls inside its own container, so the observer needs that as root —
  // the viewport default never fires here. Re-created on every `limit` change, which
  // is also the re-check the mockup needed when one batch did not fill the screen.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    const io = new IntersectionObserver(
      entries => entries[0].isIntersecting && setLimit(l => l + 12),
      { root: scroller.current, rootMargin: '0px 0px 300px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [more, limit, scroller]);

  const statusOptions: Option[] = [
    { value: 'all', label: 'All', count: byStars(pool).length },
    ...STATUS_FILTERS.map(s => ({
      value: s,
      label: statusLabel(s, type),
      count: byStars(pool).filter(i => i.status === s).length
    }))
  ];
  const starOptions: Option[] = [
    { value: 'any', label: 'Any', count: byStatus(pool).length },
    ...[5, 4, 3, 2, 1].map(n => ({
      value: String(n),
      label: '★'.repeat(n),
      count: byStatus(pool).filter(i => i.rating === n).length
    })),
    { value: '0', label: 'Unrated', count: byStatus(pool).filter(i => i.rating === 0).length }
  ];
  const noun = CATEGORIES[`${type}s` as CategoryKey].name.toLowerCase();

  return (
    <section className="border-t border-white/10 pt-7">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="whitespace-nowrap text-[22px] font-bold">
          Your whole backlog
          <span className="ml-2 text-[14px] font-normal text-white/55">
            {items.length} {noun}
          </span>
        </h2>
        <div className="relative">
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder={`Search your ${noun}`}
            aria-label={`Search your ${noun}`}
            className="h-10 w-62 rounded-[4px] border border-white/16 bg-[#120E10]/85 pl-3.5 pr-16 text-[13px] text-white outline-none transition-colors placeholder:text-white/40 focus:border-[#FF7171]"
          />
          <div className="absolute inset-y-0 right-2.5 flex items-center gap-2">
            {filtering && <Spinner />}
            {q && (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label="Clear search"
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[14px] text-white/45 hover:bg-white/10 hover:text-white"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap gap-2.5">
        <Picker name="Status" value={status} options={statusOptions} active={status !== 'all'}
                openId={openId} setOpenId={setOpenId} onPick={setStatus} />
        <Picker name="Rating" value={stars} options={starOptions} active={stars !== 'any'}
                openId={openId} setOpenId={setOpenId} onPick={setStars} />
        <Picker name="Sort" value={sort} options={SORTS.map(s => ({ value: s, label: s }))} active={false}
                openId={openId} setOpenId={setOpenId} onPick={v => setSort(v as Sort)} />
      </div>

      {shown.length === 0 ? (
        <p className={`${DASHED} flex min-h-105 items-center justify-center`}>
          Nothing here with that filter.
        </p>
      ) : (
        <>
          <div className={GRID}>
            {shown.map(i => <ShelfCard key={i.mediaId} item={i} fill />)}
          </div>

          {!expanded && filtered.length > 12 && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="h-[46px] cursor-pointer rounded-[4px] border border-white/20 bg-white/6 px-7 text-[15px] font-bold hover:bg-white/12"
              >
                Show all {filtered.length}
              </button>
            </div>
          )}

          {expanded && (
            <div ref={sentinel} className="mt-6 text-center text-[13px] text-white/50">
              {more ? 'Loading more…' : `That's everything · ${filtered.length} ${noun}`}
            </div>
          )}
        </>
      )}
    </section>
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
  const type = typeOf(category);
  const scroller = useRef<HTMLDivElement>(null);
  const mine = items.filter(i => i.type === type);
  const playing = mine.filter(i => i.status === STATUS.inProgress);
  // no finished_at on user_media, so "recently" falls back to when it was added
  const finished = mine.filter(i => i.status === STATUS.finished).sort(newest).slice(0, 12);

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

      <div ref={scroller} className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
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
              <PagedRow
                title={statusLabel(STATUS.inProgress, type) + ' now'}
                items={playing}
                count
                empty={`Nothing ${statusLabel(STATUS.inProgress, type).toLowerCase()} yet.`}
              />
              <PagedRow
                title={`Recently ${statusLabel(STATUS.finished, type).toLowerCase()}`}
                items={finished}
                empty="Nothing finished yet."
              />
              <Backlog items={mine} type={type} scroller={scroller} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
