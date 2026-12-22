import { useEffect, useMemo, useRef, useState } from 'react';
import Grainient from '@/components/Grainient';
import Scanner from '@/components/Scanner';
import { Skeleton } from '@/components/Skeleton';
import { CATEGORIES, typeOf } from './homeData';
import type { CategoryKey } from './homeData';
import { EmptyShelf, ShelfCard } from './cards';
import { ChevronLeft, ChevronRight, Close, Heart } from '@/components/icons';
import { DASHED, PILL, Picker, Spinner } from '@/components/controls';
import type { Option } from '@/components/controls';
import { STATUS, matches, statusLabel } from '@/features/library/api';
import type { LibraryItem, MediaType, Status } from '@/features/library/api';

const PAGE = 4; // cards visible in a paged row
/** Backlog filters, kept at module scope: the page wipe and a trip to a game both
 *  unmount this tree, and rebuilding a filter from memory on every item is the
 *  browse loop's worst tax. */
const kept: Partial<Record<MediaType, { status: string; stars: string; sort: Sort; q: string; favOnly: boolean }>> = {};
const GRID = 'grid gap-5 grid-cols-3 min-[1180px]:grid-cols-4';

const STATUS_FILTERS: Status[] = [
  STATUS.notStarted,
  STATUS.shelved,
  STATUS.inProgress,
  STATUS.finished,
  STATUS.gaveUp
];
const SORTS = [
  'Recently added',
  'Recently finished',
  'Highest rated',
  'Lowest rated'
] as const;
type Sort = (typeof SORTS)[number];

const newest = (a: LibraryItem, b: LibraryItem) => b.addedAt.localeCompare(a.addedAt);

const Arrow = ({ dir, onClick, off, className = '' }: { dir: -1 | 1; onClick: () => void; off: boolean; className?: string }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={off}
    aria-label={dir < 0 ? 'Previous' : 'Next'}
    className={`${className} flex h-9 w-9 xl:h-11 xl:w-11 shrink-0 items-center justify-center rounded-full border border-white/20 bg-raised/60 text-title leading-none ${
      off ? 'cursor-default opacity-30' : 'cursor-pointer hover:bg-white/12'
    }`}
  >
    {dir < 0 ? <ChevronLeft /> : <ChevronRight />}
  </button>
);

/** Animated backgrounds only run on the visible page. */
function Background({ category, live }: { category: CategoryKey; live: boolean }) {
  if (category === 'games') {
    // speed and sweep both at 0 let Scanner's loop go quiet while the page is hidden
    return (
      <div className="h-full w-full bg-ground">
        {/* literal hex: Scanner parses colours straight to GL floats, so a var() reads NaN */}
        <Scanner
          color1="#5b9bff"
          color2="#9cc3ff"
          color3="#ffffff"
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
          clickEffect="none"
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
    <div className="h-full w-full bg-ground">
      <div aria-hidden className="absolute left-1/2 top-1/2 h-[70%] w-[120%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-[34px] border-books opacity-70 blur-[26px]" style={{ rotate: '-7deg' }} />
      <div aria-hidden className="absolute left-1/2 top-1/2 h-[52%] w-[96%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-books opacity-50 blur-[2px]" style={{ rotate: '-7deg' }} />
    </div>
  );
}

/** A row of 4 that pages with arrows, or the whole set once "See all" is on. */
function PagedRow({
  title,
  items,
  lead,
  compact,
  empty
}: {
  title: string;
  /** small posters, five to a row (six squeezes the stars off the card) — favourites are for recognising, not reading */
  compact?: boolean;
  items: LibraryItem[];
  /** the row that answers "what now" — fewer, bigger cards and a heavier heading */
  lead?: boolean;
  empty: string;
}) {
  const [first, setFirst] = useState(0);
  const [all, setAll] = useState(false);
  const per = lead ? 3 : compact ? 5 : PAGE;
  const pageable = items.length > per;
  const last = Math.max(0, items.length - per);
  const start = Math.min(first, last);
  const arrows = pageable && !all;
  const cardWidth = `calc((100% - ${(per - 1) * 20}px) / ${per})`;

  return (
    // no panel: a hairline under the heading and the spacing between rows do the
    // separating, so covers are the only objects on the page
    <section>
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-white/10 pb-3">
        <div className="min-w-0">
          <h2 className={`whitespace-nowrap font-bold ${lead ? 'text-section' : 'text-title'}`}>
            {title}
          </h2>
        </div>
        {pageable && (
          <button type="button" onClick={() => setAll(a => !a)} className={PILL}>
            {all ? 'Show less' : 'See all'}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className={DASHED}>{empty}</p>
      ) : (
        /* The arrows sit in the page's own side padding rather than in a reserved
           gutter, so every card on the page — row and grid — shares one left edge. */
        <div className="relative flex items-center">
          {arrows && (
            <Arrow dir={-1} off={start === 0} onClick={() => setFirst(Math.max(0, start - per))}
                   className="absolute -left-9 xl:-left-15 top-1/2 -translate-y-1/2" />
          )}
          {/* a short row starts under its heading, as a band reads left to right; the
              width keeps each card exactly as wide as it would be in a full row */}
          <div className="flex min-w-0 flex-1 flex-wrap gap-5">
            {(all ? items : items.slice(start, start + per)).map(i => (
              <div key={i.mediaId} style={{ width: cardWidth }}>
                <ShelfCard item={i} fill lead={lead} />
              </div>
            ))}
          </div>
          {arrows && (
            <Arrow dir={1} off={start >= last} onClick={() => setFirst(Math.min(last, start + per))}
                   className="absolute -right-9 xl:-right-15 top-1/2 -translate-y-1/2" />
          )}
        </div>
      )}
    </section>
  );
}


function Backlog({ items, type, live, scroller }: { items: LibraryItem[]; type: MediaType; live: boolean; scroller: React.RefObject<HTMLDivElement | null> }) {
  const saved = kept[type];
  const [status, setStatus] = useState(saved?.status ?? 'all');
  const [stars, setStars] = useState(saved?.stars ?? 'any');
  const [sort, setSort] = useState<Sort>(saved?.sort ?? 'Recently added');
  const [q, setQ] = useState(saved?.q ?? '');
  const [favOnly, setFavOnly] = useState(saved?.favOnly ?? false);
  const [applied, setApplied] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(24);
  const sentinel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    kept[type] = { status, stars, sort, q, favOnly };
  }, [type, status, stars, sort, q, favOnly]);

  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== '/' || e.ctrlKey || e.metaKey) return;
      if (el?.closest('input,textarea,[contenteditable]')) return;
      e.preventDefault();
      search.current?.focus();
      search.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [live]);

  // Debounced even though the filter is in-memory: re-filtering and re-rendering
  // the grid on every keystroke is the cost here, not a request.
  useEffect(() => {
    const t = setTimeout(() => setApplied(q.trim().toLowerCase()), 200);
    return () => clearTimeout(t); // a newer keystroke retires the pending one
  }, [q]);

  const needle = applied;
  const filtering = q.trim().toLowerCase() !== applied;
  // the search narrows the pool the filters and their counts work from
  // favourites narrow the pool alongside the search, so the facet counts stay true
  // Matched against title, makers and series rather than the title alone — "howey"
  // finds the Silo books, and so does "silo", which is in none of their titles.
  const searched = needle ? items.filter(i => matches(i.search, needle)) : items;
  const pool = favOnly ? searched.filter(i => i.favourited) : searched;
  const byStatus = (l: LibraryItem[]) => (status === 'all' ? l : l.filter(i => i.status === status));
  const byStars = (l: LibraryItem[]) =>
    stars === 'any'
      ? l
      : stars === '0'
        ? l.filter(i => !i.rating)
        : l.filter(i => Math.round(i.rating) === Number(stars));

  const filtered = useMemo(() => {
    const list = byStars(byStatus(pool));
    if (sort === 'Recently added') return [...list].sort(newest);
    if (sort === 'Recently finished')
      // unfinished sinks to the bottom
      return [...list].sort((a, b) =>
        !a.finishedAt !== !b.finishedAt ? (a.finishedAt ? -1 : 1) : (b.finishedAt ?? '').localeCompare(a.finishedAt ?? '') || newest(a, b));
    // unrated always sinks to the bottom, whichever direction is chosen
    const dir = sort === 'Highest rated' ? -1 : 1;
    return [...list].sort((a, b) => {
      if (!a.rating !== !b.rating) return a.rating ? -1 : 1;
      return (a.rating - b.rating) * dir || newest(a, b);
    });
  }, [items, needle, status, stars, sort, favOnly]);

  // changing what is being shown starts the list over
  useEffect(() => {
    setExpanded(false);
    setLimit(24);
  }, [needle, status, stars, sort, favOnly]);

  const shown = expanded ? filtered.slice(0, limit) : filtered.slice(0, 12);
  const narrowed = status !== 'all' || stars !== 'any' || favOnly || !!needle;
  const faceted = status !== 'all' || stars !== 'any' || favOnly;
  const clearFacets = () => {
    setStatus('all');
    setStars('any');
    setFavOnly(false);
  };
  const clear = () => {
    clearFacets();
    setQ('');
  };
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
      label: `${n} star${n > 1 ? 's' : ''}`,
      count: byStatus(pool).filter(i => Math.round(i.rating) === n).length
    })),
    { value: '0', label: 'Unrated', count: byStatus(pool).filter(i => !i.rating).length }
  ];
  const noun = CATEGORIES[`${type}s` as CategoryKey].name.toLowerCase();

  return (
    <section className="border-t border-white/10 pt-7">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="whitespace-nowrap text-title font-bold">
          Everything in here
          {/* only when the filters hide something: then the number is news */}
          {narrowed && (
            <span className="ml-2 text-body font-normal text-white/55">
              {filtered.length} of {items.length} {noun}
            </span>
          )}
        </h2>
      </div>

      {/* search and the order on top; status as one-click chips below, because
          "show me what I'm playing" should be one click, not open-pick-close */}
      <div className="sticky top-0 z-40 -mx-4 mb-6 flex flex-col gap-3 border-b border-white/8 bg-ground/92 px-4 pb-3 pt-2.5 backdrop-blur-[10px]">
        <div className="flex items-center gap-2.5">
          <div className="relative min-w-0 flex-1">
            <input
              ref={search}
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={`Search your ${noun}`}
              aria-label={`Search your ${noun}`}
              className="h-10 w-full rounded-control border border-white/14 bg-panel/85 pl-3.5 pr-16 text-meta text-white outline-none transition-colors placeholder:text-ink-faint focus:border-coral focus:shadow-ring"
            />
            <div className="absolute inset-y-0 right-3 flex items-center gap-2">
              {filtering && <Spinner label="Filtering" />}
              {q ? (
                <button
                  type="button"
                  onClick={() => setQ('')}
                  aria-label="Clear search"
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-body text-white/45 hover:bg-white/10 hover:text-white"
                >
                  <Close size={14} />
                </button>
              ) : (
                <kbd className="rounded-[3px] border border-white/16 px-1.5 text-micro text-white/45">/</kbd>
              )}
            </div>
          </div>
          <Picker wide name="Rating" value={stars} options={starOptions} active={stars !== 'any'}
                  openId={openId} setOpenId={setOpenId} onPick={setStars} />
          <Picker wide name="Sort" value={sort} options={SORTS.map(s => ({ value: s, label: s }))}
                  active={sort !== SORTS[0]}
                  openId={openId} setOpenId={setOpenId} onPick={v => setSort(v as Sort)} />
        </div>

        <div role="radiogroup" aria-label="Status" className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {statusOptions.map(o => {
            const on = status === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!on && o.count === 0}
                onClick={() => setStatus(o.value)}
                // plain text with an underline for the one you are on: no pills
                className={`flex h-8 cursor-pointer items-center gap-1.5 border-b-2 text-meta font-semibold transition-colors disabled:cursor-default disabled:opacity-35 ${
                  on ? 'border-coral text-white' : 'border-transparent text-white/60 hover:text-white'
                }`}
              >
                {o.label}
                <span className="tabular-nums text-white/40">{o.count}</span>
              </button>
            );
          })}
          <span className="h-4 w-px bg-white/12" aria-hidden />
          <button
            type="button"
            aria-pressed={favOnly}
            onClick={() => setFavOnly(f => !f)}
            className={`flex h-8 cursor-pointer items-center gap-1.5 border-b-2 text-meta font-semibold transition-colors ${
              favOnly ? 'border-coral text-coral-soft' : 'border-transparent text-white/60 hover:text-white'
            }`}
          >
            <Heart size={13} on={favOnly} />
            Favourites
            <span className="tabular-nums text-white/40">{searched.filter(i => i.favourited).length}</span>
          </button>
          {narrowed && (
            <button
              type="button"
              onClick={clear}
              className="ml-auto cursor-pointer px-2 text-meta font-semibold text-white/60 transition-colors hover:text-white"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      <p aria-live="polite" className="sr-only">
        {filtering ? 'Filtering' : `${filtered.length} of ${items.length} shown`}
      </p>

      {shown.length === 0 ? (
        <div className={`${DASHED} flex min-h-105 flex-col items-center justify-center gap-4`}>
          {applied ? `No ${noun} match \u201c${applied}\u201d.` : `No ${noun} with those filters.`}
          <div className="flex flex-wrap justify-center gap-2.5">
            {applied && (
              <button type="button" onClick={() => setQ('')} className={PILL}>
                Clear search
              </button>
            )}
            {faceted && (
              <button type="button" onClick={clearFacets} className={PILL}>
                Clear filters
              </button>
            )}
          </div>
        </div>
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
                className="h-[46px] cursor-pointer rounded-control border border-white/20 bg-white/6 px-7 text-body font-bold hover:bg-white/12"
              >
                Show all {filtered.length}
              </button>
            </div>
          )}

          {expanded && (
            <div ref={sentinel} className="mt-6 text-center text-meta text-white/50">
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
  /** The shelves have answered; until then no items is "not known", not empty. */
  ready?: boolean;
  loadError?: string;
  onRetry?: () => void | Promise<void>;
  onAdd: () => void;
};

export default function CategoryPage({ category, live, items, ready = true, loadError, onRetry, onAdd }: Props) {
  const [retrying, setRetrying] = useState(false);
  const cat = CATEGORIES[category];
  const type = typeOf(category);
  const scroller = useRef<HTMLDivElement>(null);
  const mine = items.filter(i => i.type === type);
  const playing = mine.filter(i => i.status === STATUS.inProgress);
  const favourites = mine.filter(i => i.favourited);
  // rows finished before finished_at existed have none, so they fall back to added
  const done = (i: LibraryItem) => i.finishedAt ?? i.addedAt;
  const finished = mine
    .filter(i => i.status === STATUS.finished)
    .sort((a, b) => done(b).localeCompare(done(a)))
    .slice(0, 12);

  return (
    <>
      <div className="absolute inset-0 overflow-hidden">
        <Background category={category} live={live} />
      </div>
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: 'linear-gradient(180deg, rgba(13,11,12,.7) 0%, rgba(13,11,12,.84) 40%, rgba(13,11,12,.96) 75%)' }}
      />

      <div ref={scroller} className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-14 px-10 xl:px-30 pb-20 pt-11">

          <h1 className="text-display font-bold">{cat.name}</h1>

          {loadError ? (
            <div className="flex flex-col items-start gap-3 rounded-panel border border-coral-soft/35 bg-coral-soft/8 p-5">
              <p className="text-body font-bold">Could not load your {cat.name.toLowerCase()}</p>
              {/* never claim the shelf is empty when the truth is that we do not know */}
              <p className="text-body text-white/70">{loadError}</p>
              {onRetry && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={async () => {
                    setRetrying(true);
                    try {
                      await onRetry();
                    } finally {
                      setRetrying(false);
                    }
                  }}
                  className={`${PILL} disabled:cursor-default disabled:opacity-50`}
                >
                  {retrying ? 'Retrying…' : 'Try again'}
                </button>
              )}
            </div>
          ) : !ready && items.length === 0 ? (
            <div aria-busy="true" aria-label="Loading shelf" className="flex flex-col gap-10">
              <div className="flex gap-5">
                {[0, 1, 2].map(i => <Skeleton key={i} h={180} className="flex-1" delay={i * 0.04} />)}
              </div>
              <div className={GRID}>
                {[0, 1, 2, 3].map(i => <Skeleton key={i} variant="cover" delay={0.12 + i * 0.04} />)}
              </div>
            </div>
          ) : mine.length === 0 ? (
            <EmptyShelf category={category} onAdd={onAdd} />
          ) : (
            <>
              <PagedRow
                title="Pick up where you left off"
                items={playing}
                lead
                empty={`Nothing in progress yet.`}
              />
              {favourites.length > 0 && (
                <PagedRow title="Your favourites" items={favourites} compact empty="" />
              )}
              <PagedRow
                title={`Recently ${statusLabel(STATUS.finished, type).toLowerCase()}`}
                items={finished}
                empty={`Nothing ${statusLabel(STATUS.finished, type).toLowerCase()} yet.`}
              />
              <Backlog items={mine} type={type} live={live} scroller={scroller} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
