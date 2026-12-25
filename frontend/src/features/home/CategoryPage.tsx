import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import Grainient from '@/components/Grainient';
import Scanner from '@/components/Scanner';
import { Skeleton } from '@/components/Skeleton';
import { CATEGORIES, typeOf } from './homeData';
import type { CategoryKey } from './homeData';
import { EmptyShelf, NowPanel, ShelfCard } from './cards';
import { cachedThemes, fetchThemes } from './widgets/data';
import { openAdd } from '@/app/layout/openAdd';
import { ChevronLeft, ChevronRight, Heart } from '@/components/icons';
import { DASHED, PILL, Picker } from '@/components/controls';
import type { Option } from '@/components/controls';
import { STATUS, matches, statusLabel } from '@/features/library/api';
import type { LibraryItem, MediaType, Status } from '@/features/library/api';
import { NextCard, useNext } from '@/features/library/NextPart';
import { useLooseEnds } from '@/features/library/useLooseEnds';

const PER = 6; // posters on one line, at every window size
/** Backlog filters, kept at module scope: the page wipe and a trip to a game both
 *  unmount this tree, and rebuilding a filter from memory on every item is the
 *  browse loop's worst tax. */
const kept: Partial<Record<MediaType, { status: string; stars: string; sort: Sort; q: string; favOnly: boolean }>> = {};
const GRID = 'grid grid-cols-6 gap-x-4 gap-y-7 min-[1180px]:gap-x-6 min-[1180px]:gap-y-8.5';
const BOX =
  'flex h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-control border border-white/20 px-4.5 text-meta font-bold transition-colors hover:border-white/50 disabled:cursor-default disabled:opacity-35 disabled:hover:border-white/20';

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

const TAB =
  '-mb-px flex h-10.5 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 text-meta font-bold transition-colors disabled:cursor-default disabled:opacity-45';
const TAB_ON = 'border-coral text-white';
const TAB_OFF = 'border-transparent text-white/72 enabled:hover:text-white';

const newest = (a: LibraryItem, b: LibraryItem) => b.addedAt.localeCompare(a.addedAt);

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
    return <Grainient className="h-full w-full" speed={live ? 0.4 : 0} grainAnimated={live} />;
  }
  return (
    <div className="h-full w-full bg-ground">
      <div aria-hidden className="absolute left-1/2 top-1/2 h-[70%] w-[120%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-[34px] border-books opacity-70 blur-[26px]" style={{ rotate: '-7deg' }} />
      <div aria-hidden className="absolute left-1/2 top-1/2 h-[52%] w-[96%] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-books opacity-50 blur-[2px]" style={{ rotate: '-7deg' }} />
    </div>
  );
}

/** A shelf's heading: its name, and whatever moves the shelf, over a hairline. */
const Heading = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div className="mb-5 flex min-h-10 items-center justify-between gap-5 border-b border-white/10 pb-3.5">
    <h2 className="whitespace-nowrap text-[26px] font-bold tracking-[-0.015em]">{title}</h2>
    {children && <div className="flex gap-2">{children}</div>}
  </div>
);

/** One line of posters that pages with arrows, or the whole set once "See all" is on. */
function PagedRow({ title, items, empty }: { title: string; items: LibraryItem[]; empty: string }) {
  const [first, setFirst] = useState(0);
  const [all, setAll] = useState(false);
  const last = Math.max(0, items.length - PER);
  const start = Math.min(first, last);

  return (
    <section>
      <Heading title={title}>
        {items.length > PER && (
          <>
            <button type="button" onClick={() => setAll(a => !a)} className={BOX}>
              {all ? 'Show less' : 'See all'}
            </button>
            {!all &&
              ([-1, 1] as const).map(d => (
                <button
                  key={d}
                  type="button"
                  aria-label={d < 0 ? 'Previous' : 'Next'}
                  disabled={d < 0 ? start === 0 : start >= last}
                  onClick={() => setFirst(Math.max(0, Math.min(last, start + d * PER)))}
                  className={`${BOX} w-10 !px-0`}
                >
                  {d < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
                </button>
              ))}
          </>
        )}
      </Heading>
      {items.length === 0 ? (
        <p className={DASHED}>{empty}</p>
      ) : (
        <div className={GRID}>
          {(all ? items : items.slice(start, start + PER)).map(i => <ShelfCard key={i.mediaId} item={i} />)}
        </div>
      )}
    </section>
  );
}

/** What is on the go, two at a time: the row that answers "what now". */
function NowRow({ items }: { items: LibraryItem[] }) {
  const [all, setAll] = useState(false);
  return (
    <section>
      <Heading title="Pick up where you left off" />
      <div className="grid grid-cols-2 gap-5">
        {(all ? items : items.slice(0, 2)).map(i => <NowPanel key={i.mediaId} item={i} />)}
      </div>
      {items.length > 2 && (
        <button type="button" onClick={() => setAll(a => !a)} className={`${BOX} mt-5`}>
          {all ? 'Show less' : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}

/** The next part of up to three series of this type you started and left. */
function LooseRow({ type }: { type: MediaType }) {
  const navigate = useNavigate();
  const { ends } = useLooseEnds();
  const next = useNext();
  const mine = (ends ?? []).filter(z => z.type === type);
  if (!mine.length) return next.toast;
  return (
    <section>
      <Heading title="Loose ends">
        <button type="button" onClick={() => navigate('/loose', { state: { kind: type } })} className={BOX}>
          {mine.length > 3 ? `See all ${mine.length}` : 'See all'}
        </button>
      </Heading>
      <div className="grid grid-cols-2 gap-x-5.5 gap-y-3.5 min-[1180px]:grid-cols-3 max-[1179px]:[&>:nth-child(3)]:hidden">
        {mine.slice(0, 3).map(z => <NextCard key={z.id} z={z} next={next} big />)}
      </div>
      {next.toast}
    </section>
  );
}

function Backlog({ items, type, scroller }: { items: LibraryItem[]; type: MediaType; scroller: React.RefObject<HTMLDivElement | null> }) {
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

  useEffect(() => {
    kept[type] = { status, stars, sort, q, favOnly };
  }, [type, status, stars, sort, q, favOnly]);

  // Debounced even though the filter is in-memory: re-filtering and re-rendering
  // the grid on every keystroke is the cost here, not a request.
  useEffect(() => {
    const t = setTimeout(() => setApplied(q.trim().toLowerCase()), 200);
    return () => clearTimeout(t); // a newer keystroke retires the pending one
  }, [q]);

  // Themes are only worth a request once somebody is searching. Without them the
  // search still works on titles and makers, so a failure needs no message.
  const [themes, setThemes] = useState<ReadonlyMap<number, readonly string[]>>(() => cachedThemes(items.map(i => i.mediaId)) ?? new Map());
  const wantThemes = applied.length >= 4;
  useEffect(() => {
    if (!wantThemes) return;
    let alive = true;
    fetchThemes(items.map(i => i.mediaId)).then(t => alive && setThemes(t)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [wantThemes, items]);

  const needle = applied;
  const filtering = q.trim().toLowerCase() !== applied;
  // Matched against title, makers and series rather than the title alone — "howey"
  // finds the Silo books, and so does "silo", which is in none of their titles. Theme
  // names join in from four letters: "war" would otherwise bring half the shelf.
  const searched = needle
    ? items.filter(i => matches(i.search, needle) || (wantThemes && themes.get(i.mediaId)?.some(t => t.toLowerCase().includes(needle))))
    : items;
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
  }, [items, needle, status, stars, sort, favOnly, themes]);

  // changing what is being shown starts the list over
  useEffect(() => {
    setExpanded(false);
    setLimit(24);
  }, [needle, status, stars, sort, favOnly]);

  const shown = expanded ? filtered.slice(0, limit) : filtered.slice(0, 12);
  const clear = () => {
    setStatus('all');
    setStars('any');
    setFavOnly(false);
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

  // counted over the whole shelf, so typing never makes the tabs jump about
  const statusOptions: Option[] = [
    { value: 'all', label: 'All', count: items.length },
    ...STATUS_FILTERS.map(s => ({
      value: s,
      label: statusLabel(s, type),
      count: items.filter(i => i.status === s).length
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
    // tall enough that filtering down to nothing does not throw the page upwards
    <section data-backlog className="min-h-[calc(100vh-150px)]">
      <h2 className="mb-1.5 text-[26px] font-bold tracking-[-0.015em]">Everything in here</h2>

      {/* solid, not see-through: covers slide under it. On a short window it would eat
          a third of the page, so there it scrolls away with the rest. */}
      <div className="sticky top-0 z-40 -mx-4 mb-6.5 border-b border-white/12 bg-ground px-4 pt-4 [@media(max-height:700px)]:static">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2.5">
          <div className="flex h-10 items-center rounded-control border border-white/20 transition-colors focus-within:border-coral focus-within:shadow-ring hover:border-white/50">
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              onKeyDown={e => {
                if (e.key !== 'Escape' || !q) return;
                e.stopPropagation();
                setQ('');
              }}
              placeholder={`Search your ${noun}`}
              aria-label={`Search your ${noun}`}
              className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-body font-semibold text-white outline-none! placeholder:font-medium placeholder:text-white/58"
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ('')}
                aria-label="Clear search"
                className="h-full cursor-pointer px-3.5 text-meta font-bold text-white/62 hover:text-white"
              >
                Clear
              </button>
            )}
          </div>
          <Picker wide name="Rating" value={stars} options={starOptions} active={stars !== 'any'}
                  openId={openId} setOpenId={setOpenId} onPick={setStars} />
          <Picker wide name="Sort" value={sort} options={SORTS.map(s => ({ value: s, label: s }))}
                  active={sort !== SORTS[0]}
                  openId={openId} setOpenId={setOpenId} onPick={v => setSort(v as Sort)} />
        </div>

        <div className="mt-2 flex items-center gap-4 min-[1180px]:gap-5.5">
          <div role="radiogroup" aria-label="Status" className="flex items-center gap-4 min-[1180px]:gap-5.5">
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
                  className={`${TAB} ${on ? TAB_ON : TAB_OFF}`}
                >
                  {o.label}
                  <span className="font-semibold tabular-nums text-white/55">{o.count}</span>
                </button>
              );
            })}
          </div>
          <span className="h-4 w-px bg-white/22" aria-hidden />
          <button
            type="button"
            aria-pressed={favOnly}
            onClick={() => setFavOnly(f => !f)}
            className={`${TAB} ${favOnly ? TAB_ON : TAB_OFF}`}
          >
            <Heart size={15} on={favOnly} className={favOnly ? 'text-coral' : ''} />
            Favourites
          </button>
        </div>
      </div>

      <p aria-live="polite" className="sr-only">
        {filtering ? 'Filtering' : `${filtered.length} of ${items.length} shown`}
      </p>

      {shown.length === 0 ? (
        <div className="flex flex-col items-start gap-5 py-10">
          <p className="text-title font-bold">
            {applied ? `No ${noun} here match “${applied}”` : `No ${noun} with those filters`}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={clear} className={BOX}>Clear</button>
            {applied && (
              <button type="button" onClick={() => openAdd(null, q.trim())} className={BOX}>
                Search everything instead
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className={GRID}>
            {shown.map(i => <ShelfCard key={i.mediaId} item={i} />)}
          </div>

          {!expanded && filtered.length > 12 && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className={BOX}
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
      <div className="absolute inset-0 overflow-hidden"><Background category={category} live={live} /></div>
      <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(13,11,12,.7) 0%, rgba(13,11,12,.84) 40%, rgba(13,11,12,.96) 75%)' }} />
      <div ref={scroller} className="relative h-full overflow-y-auto [scrollbar-color:rgba(255,255,255,0.18)_transparent] scrollbar-thin">
        <div className="mx-auto flex max-w-[1320px] flex-col gap-14 px-8 pb-24 pt-9 min-[1180px]:px-10">

          <h1 className="text-[68px] font-bold leading-[0.98] tracking-[-0.035em]">
            {cat.name}
            {(mine.length > 0 || (ready && !loadError)) && <span className="text-ink/50"> {mine.length}</span>}
          </h1>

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
                {[0, 1].map(i => <Skeleton key={i} h={250} className="flex-1" delay={i * 0.04} />)}
              </div>
              <div className={GRID}>
                {[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} variant="cover" delay={0.12 + i * 0.04} />)}
              </div>
            </div>
          ) : mine.length === 0 ? (
            <EmptyShelf category={category} onAdd={onAdd} />
          ) : (
            <>
              {playing.length > 0 && <NowRow items={playing} />}
              {favourites.length > 0 && (
                <PagedRow title="Your favourites" items={favourites} empty="" />
              )}
              <LooseRow type={type} />
              <PagedRow
                title={`Recently ${statusLabel(STATUS.finished, type).toLowerCase()}`}
                items={finished}
                empty={`Nothing ${statusLabel(STATUS.finished, type).toLowerCase()} yet.`}
              />
              <Backlog items={mine} type={type} scroller={scroller} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
