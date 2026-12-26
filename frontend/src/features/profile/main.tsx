/**
 * The profile's main column, above the shelves: favourites, the diary (as spines on a
 * shelf, or as covers) and the reviews.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from '@/components/icons';
import { Cover, LINK, SMALL } from '@/components/controls';
import { CoverTint } from '@/components/coverTint';
import { Seg } from '@/components/Seg';
import { Stars } from '@/components/stars';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { useLikes } from '@/features/media/likes';
import { DROP } from '@/features/media/parts';
import { MENU_ROW } from '@/features/library/StatusOptions';
import { STATUS } from '@/features/library/shelf';
import type { LibraryItem, MediaType } from '@/features/library/api';
import { UNDATED, YEAR_ONLY, bestOf, dayText, diary, monthName, shelfRows } from './data';
import type { OwnReview, Spine } from './data';
import type { Fav } from './api';
import type { Logged } from '@/features/home/widgets/stats';
import { titled } from '@/features/library/menuTag';

export const TYPE_COLOUR: Record<MediaType, string> = { game: '#5B9BFF', movie: '#FF8A3D', book: '#B57BFF' };
export const TYPE_NAME: Record<MediaType, string> = { game: 'Game', movie: 'Movie', book: 'Book' };
const PLURAL: Record<MediaType, string> = { game: 'games', movie: 'movies', book: 'books' };

export const Dot = ({ type }: { type: MediaType }) => (
  <span aria-label={TYPE_NAME[type]} role="img" className="inline-block h-2 w-2 shrink-0 rounded-[2px]" style={{ background: TYPE_COLOUR[type] }} />
);

const DIM = 'text-ink/62';
const COVER = 'aspect-3/4 w-full rounded-md ring-1 ring-ink/13';
const OVER = 'h-8.5 min-w-0 flex-1 cursor-pointer rounded-control bg-ink text-[13px] font-bold text-[#151213] hover:bg-white';
/** The six-across grid of covers with a title and a line under each. */
export const ROW6 = 'grid grid-cols-6 gap-x-6 gap-y-8.5 max-[1180px]:grid-cols-4 max-[1180px]:gap-x-4 max-[1180px]:gap-y-7';

/** Said in place of a list that has nothing in it. */
export const Nothing = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="flex flex-col items-start gap-2 py-12 motion-safe:animate-[stIn_.35s_ease-out_both]">
    <b className="text-[22px] tracking-[-0.015em]">{title}</b>
    <span className={`max-w-130 text-[16px] leading-normal ${DIM}`}>{children}</span>
  </div>
);

/** Cover, title and one line: the plain tile of a grid. */
export function Tile({ item, sub, onOpen }: {
  item: { mediaId: number; title: string; type: MediaType; cover: string | null };
  sub: string;
  onOpen: (type: MediaType, id: number) => void;
}) {
  return (
    <button {...titled(item)} type="button" onClick={() => onOpen(item.type, item.mediaId)} className="group/t block w-full min-w-0 cursor-pointer text-left">
      <Cover src={item.cover} alt={item.title} className={`${COVER} transition-transform duration-300 motion-safe:group-hover/t:-translate-y-1.5`} />
      <span className="mt-2.5 block truncate text-[15px] font-bold" title={item.title}>{item.title}</span>
      <span className={`mt-0.5 block truncate text-[13px] ${DIM}`}>{sub}</span>
    </button>
  );
}

// ------------------------------------------------------------------ favourites

export function Favourites({ favs, mine, onOpen, onRemove, onPick }: {
  favs: Fav[];
  mine: boolean;
  onOpen: (type: MediaType, id: number) => void;
  onRemove: (slot: number) => void;
  /** Fills a slot, or puts something else in it. */
  onPick: (slot: number) => void;
}) {
  if (!favs.length && !mine) return null;
  return (
    <section aria-labelledby="fav-h" className="mb-10">
      <div className="mb-4 flex items-baseline gap-3.5">
        <h2 id="fav-h" className="shrink-0 text-[22px] font-bold tracking-[-0.015em]">Favourites</h2>
        <span className={`text-[15px] ${DIM}`}>{mine ? 'Your top 4 games, movies or books. It’s the first thing people see.' : 'Their top 4'}</span>
      </div>
      <div className="grid grid-cols-[repeat(4,minmax(0,186px))] gap-5 max-[1180px]:gap-3.5">
        {favs.map((f, i) => (
          <div key={f.mediaId} {...titled({ ...f, type: f.kind })} className="group relative">
            <button type="button" onClick={() => onOpen(f.kind, f.mediaId)} aria-label={f.title} title={f.title} className="block w-full cursor-pointer rounded-md">
              <Cover src={f.cover} alt={f.title} className={COVER} />
            </button>
            {mine && (
              <span className="absolute inset-x-2 bottom-2 flex gap-1.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                <button type="button" aria-label={`Change ${f.title}`} onClick={() => onPick(i)} className={OVER}>Change</button>
                <button type="button" aria-label={`Remove ${f.title} from favourites`} onClick={() => onRemove(f.slot)} className={OVER}>Remove</button>
              </span>
            )}
          </div>
        ))}
        {mine && Array.from({ length: 4 - favs.length }, (_, i) => (
          <button
            key={`pick${i}`}
            type="button"
            onClick={() => onPick(favs.length + i)}
            className="flex aspect-3/4 w-full cursor-pointer flex-col items-start rounded-card border-2 border-dashed border-ink/20 p-4 text-left text-[18px] font-bold transition-colors hover:border-ink/45 max-[1180px]:text-[16px]"
          >
            <span aria-hidden className="mb-auto text-[44px] font-light leading-none">+</span>
            Pick one
          </button>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------ diary

const FILTERS: [MediaType | 'all', string][] = [['all', 'All'], ['game', 'Games'], ['movie', 'Movies'], ['book', 'Books']];
const LOOKS = [['spines', 'Spines'], ['covers', 'Covers']] as const;
type Look = (typeof LOOKS)[number][0];
const LOOK_KEY = 'ra:diary-look';
/** A month with more than this many shows MONTH_CAP - 1 covers and a "+N more" tile. */
const MONTH_CAP = 12;

export function Diary({ items, reviews, year, years, onYear, onOpen, mine, username }: {
  items: LibraryItem[];
  reviews: OwnReview[];
  year: number;
  /** Years with entries, newest first. */
  years: number[];
  onYear: (y: number) => void;
  onOpen: (type: MediaType, id: number) => void;
  mine: boolean;
  username: string;
}) {
  const [type, setType] = useState<MediaType | 'all'>('all');
  const [look, setLook] = useState<Look>(() => (localStorage.getItem(LOOK_KEY) === 'covers' ? 'covers' : 'spines'));
  const d = useMemo(() => diary(items, year, type), [items, year, type]);
  const best = useMemo(() => bestOf(items, reviews, year), [items, reviews, year]);
  const undated = d.months.find(m => m.month === UNDATED)?.items ?? [];
  const dated = useMemo(() => d.months.filter(m => m.month !== UNDATED).flatMap(m => m.items), [d]);

  // whatever was finished, in any year or on none: a first diary explains itself
  const fresh = !items.some(i => i.status === STATUS.finished);
  const what = type === 'all' ? null : PLURAL[type];
  const title = fresh && mine ? 'Your diary starts with the first thing you finish' : `${what ? `No ${what}` : 'Nothing'} finished in ${year}`;
  const why = !mine ? `${username} hasn’t finished ${what ? `any ${what}` : 'anything'} in ${year}.`
    : fresh ? 'Mark something finished and it goes on this shelf as a spine, in the order you finished it.'
    : 'Try another year, or change the date on something you finished.';

  return (
    <div>
      <div className="my-5.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <span className="flex items-center">
          <YearPicker items={items} year={year} years={years} onYear={onYear} />
          <span className={`ml-2.5 text-[15px] ${DIM}`}>{dated.length} finished</span>
        </span>
        <span className="flex items-center gap-6.5">
          <span role="group" aria-label="Show" className="flex gap-5.5">
            {FILTERS.map(([v, label]) => (
              <button key={v} type="button" aria-pressed={type === v} onClick={() => setType(v)}
                      className={`min-w-6 cursor-pointer py-1 text-[15px] font-bold transition-colors ${type === v ? 'text-ink' : 'text-ink/58 hover:text-ink'}`}>
                {label}
              </button>
            ))}
          </span>
          <Seg label="Show the diary as" value={look} options={LOOKS} onPick={v => { setLook(v); localStorage.setItem(LOOK_KEY, v); }} />
        </span>
      </div>

      {best.length > 0 && <BestOf key={year} slides={best} label={`${mine ? 'Best of' : 'Their best of'} ${year}`} onOpen={onOpen} />}

      {look === 'spines' ? (
        <Shelf key={`${year}|${type}`} dated={dated} undated={undated} mine={mine} onOpen={onOpen}>
          {!dated.length && (
            <>
              {[[34, 240], [27, 246], [42, 262], [29, 236]].map(([w, h]) => (
                <span key={w} aria-hidden className="mr-1 shrink-0 rounded-t-[3px] border-2 border-b-0 border-dashed border-ink/20" style={{ width: w, height: h }} />
              ))}
              <span className="pb-6.5 pl-8.5">
                <b className="block text-[26px] leading-[1.15] tracking-[-0.02em]">{title}</b>
                <span className={`mt-2 block max-w-130 text-[16px] leading-normal ${DIM}`}>{why}</span>
              </span>
            </>
          )}
        </Shelf>
      ) : d.total ? (
        <Months key={`${year}|${type}`} months={d.months} year={year} onOpen={onOpen} />
      ) : (
        <Nothing title={title}>{why}</Nothing>
      )}
    </div>
  );
}

const SHELF = 'flex h-[276px] items-end border-b-[7px] border-[#2c2627]';

/** The diary as a bookshelf: one spine a title, in the order they were finished. */
function Shelf({ dated, undated, mine, onOpen, children }: {
  dated: Logged[];
  undated: Logged[];
  mine: boolean;
  onOpen: (type: MediaType, id: number) => void;
  /** What stands on the shelf while it is empty. */
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  const [tip, setTip] = useState<{ item: Spine['item']; left: number; top: number; at: number; below: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => el.clientWidth && setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = useMemo(() => shelfRows(dated, width, true), [dated, width]);
  const lost = useMemo(() => shelfRows(undated, width, false), [undated, width]);

  const point = (item: Spine['item'], el: HTMLElement) => {
    const b = el.getBoundingClientRect();
    const p = box.current!.getBoundingClientRect();
    const mid = b.left - p.left + b.width / 2;
    const left = Math.min(Math.max(mid - 60, 0), p.width - 330);
    const below = b.top < 250; // no room above it, under the top bar
    setTip({ item, left, at: mid - left, below, top: below ? b.bottom - p.top + 16 : b.top - p.top - 128 });
  };
  let n = 0;
  const row = (r: Spine[], i: number) => (
    <div key={i} className={`${SHELF} mb-12`}>
      {r.map(({ item, w, h, gap, label }) => (
        <button
          key={item.mediaId}
          {...titled(item)}
          type="button"
          data-kind={item.type}
          aria-label={`${item.title}, ${TYPE_NAME[item.type].toLowerCase()}, ${dayText(item.finishedAt, item.finishedPrecision)}`}
          onPointerEnter={e => point(item, e.currentTarget)}
          onFocus={e => point(item, e.currentTarget)}
          onBlur={() => setTip(null)}
          onClick={() => onOpen(item.type, item.mediaId)}
          className="spn"
          style={{ width: w, height: h, marginLeft: gap, animationDelay: `${Math.min(n++, 30) * 14}ms` }}
        >
          <CoverTint src={item.cover} />
          <span className="spt" style={{ fontSize: w < 30 ? 13 : 15, lineHeight: `${w}px` }}>{item.title}</span>
          {label && <em>{label}</em>}
        </button>
      ))}
    </div>
  );

  return (
    <div ref={box} className="relative" onPointerLeave={() => setTip(null)}>
      {rows.map(row)}
      {!rows.length && <div className={`${SHELF} mb-12`}>{children}</div>}
      {lost.length > 0 && (
        <>
          <h3 className="mt-8.5 text-[22px] font-bold tracking-[-0.015em]">Date unknown <span className={DIM}>{undated.length}</span></h3>
          <p className={`mb-6.5 mt-1.5 text-[15px] ${DIM}`}>{mine ? 'You couldn’t remember when. Open one to add a date.' : 'Finished some time before now.'}</p>
          {lost.map(row)}
        </>
      )}
      {tip && (
        <div
          key={tip.item.mediaId}
          aria-hidden
          data-below={tip.below}
          className="stip"
          style={{ left: tip.left, top: tip.top, '--a': `${tip.at}px` } as React.CSSProperties}
        >
          <Cover src={tip.item.cover} alt={tip.item.title} className="h-23 w-[69px] shrink-0 rounded-[4px]" />
          <span className="min-w-0 text-[14px] leading-[1.4]">
            <b className="mb-1 line-clamp-2 text-[17px] leading-[1.15] tracking-[-0.01em]">{tip.item.title}</b>
            <span className="flex items-center gap-[7px]"><Dot type={tip.item.type} />{TYPE_NAME[tip.item.type]}{tip.item.releaseDate && `, ${tip.item.releaseDate.slice(0, 4)}`}</span>
            <span className="block">{tip.item.finishedAt ? `Finished ${dayText(tip.item.finishedAt, tip.item.finishedPrecision)}` : 'No date'}</span>
            {tip.item.rating > 0 && <span className="block font-bold text-[#8a5a00]">★ {tip.item.rating}</span>}
          </span>
        </div>
      )}
    </div>
  );
}

/** The diary as covers, a month at a time. */
function Months({ months, year, onOpen }: { months: ReturnType<typeof diary>['months']; year: number; onOpen: (type: MediaType, id: number) => void }) {
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const flip = (m: number) => setOpened(o => new Set(o.has(m) ? [...o].filter(x => x !== m) : [...o, m]));
  return months.map(({ month, items }) => {
    const name = month === UNDATED ? 'Date unknown' : month === YEAR_ONLY ? `Some time in ${year}` : monthName(month);
    const long = items.length > MONTH_CAP;
    const open = opened.has(month);
    const shown = long && !open ? items.slice(0, MONTH_CAP - 1) : items;
    const rest = items.length - shown.length;
    return (
      <section key={month} aria-label={name} className="mb-3 border-b border-ink/9 pb-5.5 pt-1.5 last:border-b-0">
        <div className="mb-3 flex min-h-10 items-center justify-between gap-4">
          <h3 className="text-[20px] font-bold tracking-[-0.015em]">{name} <span className={`text-[15px] font-semibold ${DIM}`}>{items.length}</span></h3>
          {long && <button type="button" onClick={() => flip(month)} className={LINK}>{open ? 'Show less' : `Show all ${items.length}`}</button>}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,96px)] gap-x-4 gap-y-5">
          {shown.map(i => (
            <button key={i.mediaId} {...titled(i)} type="button" onClick={() => onOpen(i.type, i.mediaId)} title={i.title} aria-label={i.title} className="group/t cursor-pointer">
              <Cover src={i.cover} alt={i.title} className={`${COVER} transition-transform duration-300 motion-safe:group-hover/t:-translate-y-1`} />
              <span className="mt-2 flex h-4.5 items-center justify-center gap-[7px] text-[14px] font-bold text-gold">
                <Dot type={i.type} />{i.rating > 0 && `★ ${i.rating}`}
              </span>
            </button>
          ))}
          {rest > 0 && (
            <button type="button" onClick={() => flip(month)} aria-label={`Show ${rest} more from ${name}`}
                    className="flex h-32 cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-ink/20 text-[14px] text-ink/70 transition-colors hover:border-ink/45">
              <b className="text-[18px] text-ink">+{rest}</b>more
            </button>
          )}
        </div>
      </section>
    );
  });
}

const BEST_MAX = 7;

/** The year's five-star titles: one up front, the rest to pick from. */
function BestOf({ slides, label, onOpen }: { slides: ReturnType<typeof bestOf>; label: string; onOpen: (type: MediaType, id: number) => void }) {
  const [at, setAt] = useState(0);
  const list = slides.slice(0, BEST_MAX);
  const { item, quote } = list[Math.min(at, list.length - 1)];
  const slide = (i: number) => ({ className: 'best-in', style: { animationDelay: `${i * 35}ms` } });
  return (
    <section aria-label={label} {...titled(item)} className="mb-7.5 flex h-41 items-center gap-6 rounded-panel bg-panel py-4.5 pl-4.5 pr-6">
      <button type="button" aria-label={`Open ${item.title}`} onClick={() => onOpen(item.type, item.mediaId)} className="group/b h-32 w-24 shrink-0 cursor-pointer">
        <span key={item.mediaId} {...slide(0)}>
          <Cover src={item.cover} alt={item.title} className={`${COVER} transition-transform duration-300 motion-safe:group-hover/b:scale-105`} />
        </span>
      </button>
      <div key={item.mediaId} aria-live="polite" className="flex min-w-0 flex-1 flex-col gap-1.5 text-[15px]">
        <span {...slide(1)}><span className={DIM}>{label}</span></span>
        <span {...slide(2)}><b className="line-clamp-2 pb-[.06em] text-[32px] leading-[1.08] tracking-[-0.03em] max-[1180px]:text-[22px]">{item.title}</b></span>
        <span {...slide(3)}>
          <span className="flex items-center gap-2 whitespace-nowrap text-ink/75">
            <Dot type={item.type} />{TYPE_NAME[item.type]}, {dayText(item.finishedAt, item.finishedPrecision)} <Stars n={item.rating} size={15} />
          </span>
        </span>
        {quote && <span {...slide(4)}><span className={`block truncate ${DIM}`}>“{quote}”</span></span>}
      </div>
      {list.length > 1 && (
        <div className="flex shrink-0 gap-2.5 max-[1180px]:hidden">
          {list.map((s, i) => (
            <button key={s.item.mediaId} {...titled(s.item)} type="button" aria-label={`Show ${s.item.title}`} aria-pressed={s.item === item} onClick={() => setAt(i)}
                    className={`h-18 w-13.5 cursor-pointer overflow-hidden rounded-[5px] transition-opacity hover:opacity-100 ${s.item === item ? 'outline-2 outline-offset-2 outline-ink' : 'opacity-50'}`}>
              <Cover src={s.item.cover} alt={s.item.title} className="h-full w-full" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** ‹ 2026 ⌄ ›: the arrows step through years that have entries. */
function YearPicker({ items, year, years, onYear }: { items: LibraryItem[]; year: number; years: number[]; onYear: (y: number) => void }) {
  const list = years.includes(year) ? years : [year, ...years].sort((a, b) => b - a);
  const i = list.indexOf(year);
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));
  const count = (y: number) => items.filter(x => x.status === STATUS.finished && x.finishedAt && new Date(x.finishedAt).getFullYear() === y).length;
  const ARROW = 'h-10 w-8.5 cursor-pointer rounded-control text-[20px] font-bold transition-colors hover:bg-ink/8 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent';
  return (
    <span className="flex items-center gap-1">
      <button type="button" aria-label="Previous year" disabled={i >= list.length - 1} onClick={() => onYear(list[i + 1])} className={ARROW}>‹</button>
      <span className="relative" onBlur={closeOnFocusOut(() => open && setOpen(false))}>
        <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Year: ${year}`} onClick={() => setOpen(o => !o)}
                className="flex h-10 cursor-pointer items-center gap-2 rounded-control px-2 text-[26px] font-bold tracking-[-0.02em] tabular-nums transition-colors hover:bg-ink/7">
          {year}
          <ChevronDown size={12} />
        </button>
        {open && (
          <span ref={menu} role="menu" aria-label="Year" onKeyDown={onKeyDown} className={`${DROP} left-0`}>
            {list.map(y => (
              <button key={y} type="button" role="menuitemradio" data-current={y === year} aria-checked={y === year}
                      onClick={() => { onYear(y); setOpen(false); }} className={`${MENU_ROW} ${y === year ? 'bg-ink/10' : ''}`}>
                {y}<span className="ml-auto text-ink/55 tabular-nums">{count(y)}</span>
              </button>
            ))}
          </span>
        )}
      </span>
      <button type="button" aria-label="Next year" disabled={i <= 0} onClick={() => onYear(list[i - 1])} className={ARROW}>›</button>
    </span>
  );
}

// ---------------------------------------------------------------------- reviews

export function ReviewList({ reviews, onOpen, mine, username, onEdit, onDelete }: {
  reviews: OwnReview[];
  onOpen: (type: MediaType, id: number) => void;
  mine: boolean;
  username: string;
  onEdit: (r: OwnReview) => void;
  onDelete: (r: OwnReview) => void;
}) {
  const like = useLikes(reviews.map(r => r.id));
  if (!reviews.length) {
    return (
      <Nothing title="No reviews yet">
        {mine ? 'A review is a star rating plus a few words about why. Open anything you’ve finished and press Write a review.' : `${username} hasn’t reviewed anything.`}
      </Nothing>
    );
  }
  return (
    <div className="pt-3.5">
      {reviews.map(r => (
        <article key={r.mediaId} {...titled(r)} aria-label={`Review of ${r.title}`} className="grid grid-cols-[92px_minmax(0,1fr)_auto] items-start gap-6 border-b border-ink/10 py-6.5">
          <button type="button" aria-label={`Open ${r.title}`} onClick={() => onOpen(r.type, r.mediaId)} className="cursor-pointer">
            <Cover src={r.cover} alt={r.title} className={COVER} />
          </button>
          <div className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-3.5"><b className="text-[20px]">{r.title}</b><Stars n={r.rating} size={15} /></span>
            <span className={`text-[14px] ${DIM}`}>{TYPE_NAME[r.type]}, {dayText(r.createdAt)}</span>
            {(r.body || r.headline) && <Words r={r} hide={r.spoiler && !mine} />}
            {like(r.id, mine)}
          </div>
          {mine && (
            <span className="flex gap-2">
              <button type="button" aria-label={`Edit your review of ${r.title}`} onClick={() => onEdit(r)} className={SMALL}>Edit</button>
              <button type="button" aria-label={`Delete your review of ${r.title}`} onClick={() => onDelete(r)} className={SMALL}>Delete</button>
            </span>
          )}
        </article>
      ))}
    </div>
  );
}

function Words({ r, hide }: { r: OwnReview; hide: boolean }) {
  const [shown, setShown] = useState(!hide);
  if (!shown) {
    return <p className="mt-2.5 text-[16px] text-ink/80">This one has spoilers. <button type="button" onClick={() => setShown(true)} className={`${LINK} underline underline-offset-4`}>Show it</button></p>;
  }
  return (
    <p className="mt-2.5 max-w-190 whitespace-pre-line text-[16px] leading-[1.6] text-ink/80 [overflow-wrap:anywhere]">
      {r.headline && <b className="text-ink">{r.headline} </b>}{r.body}
    </p>
  );
}
