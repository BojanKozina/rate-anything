/**
 * The profile's main column, above the shelves: favourites, the diary and the
 * reviews. Covers are the real ones; the type dot says what each thing is.
 */
import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Close, Plus, Star } from '@/components/icons';
import { Cover, MENU } from '@/components/controls';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import type { LibraryItem, MediaType } from '@/features/library/api';
import { bestOf, diary, UNDATED } from './data';
import type { OwnReview } from './data';
import type { Fav } from './api';

export const TYPE_COLOUR: Record<MediaType, string> = { game: '#5B9BFF', movie: '#FF8A3D', book: '#B57BFF' };
export const TYPE_NAME: Record<MediaType, string> = { game: 'Game', movie: 'Movie', book: 'Book' };

export const Dot = ({ type }: { type: MediaType }) => (
  <span aria-label={TYPE_NAME[type]} role="img" className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: TYPE_COLOUR[type] }} />
);

export const StarsOf = ({ n, size = 12 }: { n: number; size?: number }) =>
  n > 0 ? (
    <span role="img" aria-label={`${n} out of 5 stars`} className="inline-flex items-center gap-1 text-[13px] font-bold text-gold">
      <Star size={size} on /> {n}
    </span>
  ) : null;

/** A month with more than this many shows MONTH_CAP - 1 covers and a "+N more" tile. */
const MONTH_CAP = 12;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Empty states settle in; the handoff's 0.35s rise. */
const EMPTY_IN = 'animate-[stIn_.35s_ease-out_both] motion-reduce:animate-none';
const LOG_BTN = 'inline-flex h-11 cursor-pointer items-center gap-2.5 rounded-[10px] border border-white/16 px-4 text-[15px] font-bold hover:border-white/30 hover:bg-white/6 focus-visible:outline-2 focus-visible:outline-white';
const Sq = ({ type }: { type: MediaType }) => <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: TYPE_COLOUR[type] }} />;
const PLURAL: Record<MediaType, string> = { game: 'games', movie: 'movies', book: 'books' };

const short = (iso: string) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });

// ------------------------------------------------------------------ favourites

export function Favourites({ favs, editing, mine, onOpen, onRemove, onPick }: {
  favs: Fav[];
  editing: boolean;
  mine: boolean;
  onOpen: (type: MediaType, id: number) => void;
  onRemove: (slot: number) => void;
  onPick: () => void;
}) {
  if (!favs.length && !editing) {
    if (!mine) return null;
    // a new profile shows the row anyway: four numbered slots, each one opens the picker
    return (
      <section aria-labelledby="fav-h" className={`flex max-w-155 flex-col gap-3 ${EMPTY_IN}`}>
        <div className="flex items-baseline gap-2.5">
          <h2 id="fav-h" className="m-0 text-[13px] font-extrabold uppercase tracking-[.06em] text-white/55">Favourites</h2>
          <span className="text-[13px] text-white/55">Your top 4 games, movies or books. It’s the first thing people see.</span>
        </div>
        <div className="grid grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(n => (
            <button key={n} type="button" onClick={onPick} aria-label={`Pick favourite ${n}`}
                    className="flex aspect-3/4 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-dashed border-white/25 text-[13px] font-bold text-white/60 hover:border-white/50 hover:text-white focus-visible:outline-2 focus-visible:outline-white">
              <Plus size={16} /> {n}
            </button>
          ))}
        </div>
      </section>
    );
  }
  const empty = editing ? 4 - favs.length : 0;
  return (
    <section aria-label="Favourites" className="grid max-w-155 grid-cols-4 gap-4">
      {favs.map(f => (
        <div key={f.mediaId} className="fav-tile relative flex min-w-0 flex-col gap-2">
          <button type="button" onClick={() => onOpen(f.kind, f.mediaId)} title={f.title}
                  className="fav-open fav-cover cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-white">
            <Cover src={f.cover} alt={f.title} className="aspect-3/4 w-full rounded-lg" />
          </button>
          {editing && (
            <button type="button" aria-label={`Remove ${f.title} from favourites`} onClick={() => onRemove(f.slot)}
                    className="absolute right-1.5 top-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-scrim/75 hover:bg-scrim">
              <Close size={12} />
            </button>
          )}
          <button type="button" onClick={() => onOpen(f.kind, f.mediaId)} title={f.title}
                  className="fav-open fav-title flex min-w-0 cursor-pointer items-center gap-1.5 rounded-control text-left text-[13px] font-bold text-white/90 transition-colors focus-visible:outline-2 focus-visible:outline-white">
            <Dot type={f.kind} /><span className="truncate">{f.title}</span>
          </button>
        </div>
      ))}
      {Array.from({ length: empty }, (_, i) => (
        <button key={`pick${i}`} type="button" onClick={onPick}
                className="flex aspect-3/4 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-dashed border-white/20 text-[13px] font-bold text-white/60 hover:border-white/40 hover:text-white">
          <Plus size={16} /> Pick
        </button>
      ))}
    </section>
  );
}

// ------------------------------------------------------------------------ diary

const FILTERS: [MediaType | 'all', string][] = [['all', 'All'], ['game', 'Games'], ['movie', 'Movies'], ['book', 'Books']];

export function Diary({ items, reviews, year, years, onYear, onOpen, mine, username, onLog }: {
  items: LibraryItem[];
  reviews: OwnReview[];
  year: number;
  /** Years with entries, newest first. */
  years: number[];
  onYear: (y: number) => void;
  onOpen: (type: MediaType, id: number) => void;
  mine: boolean;
  username: string;
  /** Opens the + add flow, already set to a type. */
  onLog: (type: MediaType) => void;
}) {
  const [type, setType] = useState<MediaType | 'all'>('all');
  const d = useMemo(() => diary(items, year, type), [items, year, type]);
  const best = useMemo(() => bestOf(items, reviews, year), [items, reviews, year]);
  // months opened past their first 11; a new year or filter starts them closed again
  const view = `${year}|${type}`;
  const [opened, setOpened] = useState<{ view: string; months: ReadonlySet<number> }>({ view, months: new Set() });
  const isOpen = (m: number) => opened.view === view && opened.months.has(m);
  const flip = (m: number, on: boolean) =>
    setOpened(o => {
      const months = new Set(o.view === view ? o.months : []);
      if (on) months.add(m);
      else months.delete(m);
      return { view, months };
    });

  return (
    <div className="flex flex-col gap-7">
      <div className="flex items-center justify-between gap-4">
        <YearPicker year={year} years={years} onYear={onYear} />
        <div role="group" aria-label="Show" className="flex gap-1">
          {FILTERS.map(([v, label]) => (
            <button key={v} type="button" aria-pressed={type === v} onClick={() => setType(v)}
                    className={`h-8 cursor-pointer rounded-md px-2.5 text-[13px] font-bold ${type === v ? 'text-white' : 'text-white/50 hover:text-white/80'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {best.length > 0 && <BestOf key={year} slides={best} year={year} onOpen={onOpen} />}

      {!d.total ? (
        <DiaryEmpty items={items} year={year} type={type} fresh={!items.some(i => i.finishedAt)} mine={mine} username={username} onLog={onLog} />
      ) : (
        d.months.map(m => {
          const long = m.items.length > MONTH_CAP;
          const open = isOpen(m.month);
          const shown = long && !open ? m.items.slice(0, MONTH_CAP - 1) : m.items;
          const rest = m.items.length - shown.length;
          return (
          <section key={m.month} className="diary-month flex flex-col border-t border-white/7">
            <div className="flex items-baseline justify-between gap-4">
              <div className="flex items-baseline gap-2.5">
                <h3 className="m-0 text-[17px] font-extrabold">{(m.month === UNDATED ? 'Date unknown' : MONTHS[m.month])}</h3>
                <span className="text-micro font-semibold text-white/45 tabular-nums">{m.items.length}</span>
              </div>
              {long && (
                <button
                  type="button"
                  onClick={() => flip(m.month, !open)}
                  className="cursor-pointer text-micro font-bold text-white/60 underline-offset-4 hover:text-white hover:underline"
                >
                  {open ? 'Show less' : `Show all ${m.items.length}`}
                </button>
              )}
            </div>
            <div className="diary-month-grid">
              {shown.map(i => (
                <button
                  key={i.mediaId}
                  type="button"
                  onClick={() => onOpen(i.type, i.mediaId)}
                  title={i.title}
                  className="flex cursor-pointer flex-col items-center gap-1.5 text-center transition-transform hover:-translate-y-0.75 focus-visible:outline-2 focus-visible:outline-white motion-reduce:transition-none"
                >
                  <Cover src={i.cover} alt={i.title} className="aspect-3/4 w-full rounded-md" />
                  <span className="flex w-full items-center justify-center gap-1.5">
                    <Dot type={i.type} />
                    <StarsOf n={i.rating} size={11} />
                  </span>
                </button>
              ))}
              {rest > 0 && (
                <button
                  type="button"
                  onClick={() => flip(m.month, true)}
                  aria-label={`Show ${rest} more from ${(m.month === UNDATED ? 'Date unknown' : MONTHS[m.month])}`}
                  className="flex aspect-3/4 w-full cursor-pointer flex-col items-center justify-center rounded-md border-[1.5px] border-dashed border-white/20 bg-white/2 hover:border-white/45"
                >
                  <span className="text-[20px] font-extrabold">+{rest}</span>
                  <span className="text-[12px] text-white/55">more</span>
                </button>
              )}
            </div>
          </section>
          );
        })
      )}
    </div>
  );
}

const SLIDE_MS = 6000;

/** Best of the year as a slideshow: advances every 6s, stops while hovered or focused. */
function BestOf({ slides, year, onOpen }: { slides: ReturnType<typeof bestOf>; year: number; onOpen: (type: MediaType, id: number) => void }) {
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const n = slides.length;
  const i = at % n;
  useEffect(() => {
    if (n < 2 || held || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setTimeout(() => setAt(a => a + 1), SLIDE_MS);
    return () => clearTimeout(t);
  }, [at, n, held]);
  const { item, quote } = slides[i];
  return (
    <section aria-roledescription="carousel" aria-label={`Best of ${year}`}
             onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
             onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
             className="relative rounded-[14px] bg-[#141012]">
      <button key={item.mediaId} type="button" onClick={() => onOpen(item.type, item.mediaId)}
              aria-roledescription="slide" aria-label={`${i + 1} of ${n}: ${item.title}`}
              className={`flex w-full cursor-pointer items-center gap-5 rounded-[14px] py-4.5 text-left animate-[stIn_.35s_ease-out_both] focus-visible:outline-2 focus-visible:outline-white motion-reduce:animate-none ${n > 1 ? 'pl-13 pr-13' : 'px-4.5'}`}>
        <Cover src={item.cover} alt={item.title} className="aspect-3/4 w-24 shrink-0 rounded-lg" />
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[11px] font-extrabold tracking-[0.12em] text-white/50">BEST OF {year}</span>
          <span className="text-[24px] font-extrabold leading-tight">{item.title}</span>
          <span className="flex items-center gap-2 text-[13px] text-white/60">
            <StarsOf n={item.rating} /> <Dot type={item.type} /> {TYPE_NAME[item.type]} · {short(item.finishedAt)}
          </span>
          {quote && <span className="text-[15px] italic text-white/75">“{quote}”</span>}
        </span>
      </button>
      {n > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous highlight"
            onClick={() => setAt(k => (k - 1 + n) % n)}
            className="absolute left-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-control border border-white/14 bg-raised/80 text-white/75 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            aria-label="Next highlight"
            onClick={() => setAt(k => (k + 1) % n)}
            className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-control border border-white/14 bg-raised/80 text-white/75 transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
          >
            <ChevronRight size={14} />
          </button>
          <div className="absolute bottom-2.5 right-3.5 flex items-center">
            {slides.map((s, k) => (
              <button key={s.item.mediaId} type="button" onClick={() => setAt(k)} aria-label={`Show ${s.item.title}`} aria-current={k === i}
                      className="group flex h-6 cursor-pointer items-center justify-center px-1 focus-visible:outline-2 focus-visible:outline-white">
                <span className={`h-2 rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none ${k === i ? 'w-6 bg-white' : 'w-2 bg-white/35 group-hover:bg-white/75'}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

const MONTH_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Nothing in this view of the diary. A brand-new diary gets the ghost year; the rest one line. */
function DiaryEmpty({ items, year, type, fresh, mine, username, onLog }: {
  items: LibraryItem[]; year: number; type: MediaType | 'all'; fresh: boolean; mine: boolean; username: string; onLog: (t: MediaType) => void;
}) {
  if (fresh && mine && type === 'all') {
    const now = new Date();
    return (
      <div className={`flex flex-col items-start gap-3.5 pt-2 ${EMPTY_IN}`}>
        <div aria-hidden className="grid w-full grid-cols-12 gap-2">
          {MONTH_SHORT.map((m, i) => {
            const cur = year === now.getFullYear() && i === now.getMonth();
            const box = `h-10.5 w-full rounded-[5px] border-[1.5px] border-dashed ${cur ? 'border-[rgba(255,113,113,.55)]' : 'border-white/12'}`;
            return (
              <div key={m} className="flex flex-col items-center gap-1.5">
                <b className={`text-[11px] font-extrabold tracking-[.06em] ${cur ? 'text-coral' : 'text-white/40'}`}>{m}</b>
                <i className={`${box} ${cur ? 'animate-[psNow_2.4s_ease-in-out_infinite] motion-reduce:animate-none' : ''}`} />
                <i className={box} />
              </div>
            );
          })}
        </div>
        <span className="mt-2.5 text-[12px] font-extrabold tracking-[.08em] text-white/45">YOUR {year} DIARY</span>
        <h3 className="m-0 text-[22px] font-extrabold tracking-[-0.01em]">Everything you finish shows up here</h3>
        <p className="m-0 max-w-150 text-[15px] leading-[1.6] text-white/70">
          Beat a game, watch a film or finish a book, then rate it. It lands under the month you finished it, and your best one of the year goes up top. Finished something a while ago? Pick the date when you rate it.
        </p>
        <div className="flex flex-wrap gap-2.5">
          {(['game', 'movie', 'book'] as const).map(t => (
            <button key={t} type="button" onClick={() => onLog(t)} className={LOG_BTN}><Sq type={t} /> Log a {TYPE_NAME[t].toLowerCase()}</button>
          ))}
        </div>
      </div>
    );
  }
  const what = type === 'all' ? null : PLURAL[type];
  const others = type === 'all' ? 0 : diary(items, year, 'all').total;
  const title = `${what ? `No ${what}` : 'Nothing'} in ${year}${mine ? ' yet' : ''}`;
  const sub = !mine ? `${username} hasn’t logged ${what ? `any ${what}` : 'anything'} for ${year}.`
    : others ? `You’ve finished ${others} other ${others === 1 ? 'thing' : 'things'} this year. Switch to All to see them.`
    : fresh ? 'When you finish one, rate it and it shows up here.'
    : `Try another year, or log one you finished in ${year}.`;
  return (
    <div className={`flex flex-wrap items-center justify-between gap-4 pt-2 ${EMPTY_IN}`}>
      <div className="flex flex-col gap-1">
        <span className="text-[17px] font-extrabold">{title}</span>
        <span className="text-[14px] text-white/60">{sub}</span>
      </div>
      {mine && type !== 'all' && <button type="button" onClick={() => onLog(type)} className={LOG_BTN}><Sq type={type} /> Log a {TYPE_NAME[type].toLowerCase()}</button>}
    </div>
  );
}

/** ‹ 2026 ⌄ ›: the arrows step through years that have entries. */
function YearPicker({ year, years, onYear }: { year: number; years: number[]; onYear: (y: number) => void }) {
  const list = years.includes(year) ? years : [year, ...years].sort((a, b) => b - a);
  const i = list.indexOf(year);
  const [open, setOpen] = useState(false);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpen(false));
  const ARROW = 'flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[18px] text-white/70 hover:bg-white/6 hover:text-white disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent';
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Earlier year" disabled={i >= list.length - 1} onClick={() => onYear(list[i + 1])} className={ARROW}>‹</button>
      <div className="relative flex items-center" onBlur={closeOnFocusOut(() => open && setOpen(false))}>
        <button
          ref={trigger}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Year: ${year}`}
          onClick={() => setOpen(o => !o)}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-control px-2.5 text-title font-extrabold tabular-nums text-white transition-colors hover:bg-white/6"
        >
          <span>{year}</span>
          <ChevronDown size={13} className={`shrink-0 text-white/60 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div ref={menu} role="menu" aria-label="Year" onKeyDown={onKeyDown} className={`${MENU} left-1/2 top-9.5 min-w-28 -translate-x-1/2`}>
            {list.map(y => {
              const on = y === year;
              return (
                <button
                  key={y}
                  type="button"
                  role="menuitemradio"
                  data-current={on}
                  aria-checked={on}
                  onClick={() => { onYear(y); setOpen(false); }}
                  className="flex h-9 w-full cursor-pointer items-center gap-2.5 px-3 text-left text-meta transition-colors hover:bg-white/6"
                >
                  <span className={`font-bold tabular-nums ${on ? 'text-white' : 'text-white/75'}`}>{y}</span>
                  {on && <Check size={14} className="ml-auto text-coral" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <button type="button" aria-label="Later year" disabled={i <= 0} onClick={() => onYear(list[i - 1])} className={ARROW}>›</button>
    </div>
  );
}

// ---------------------------------------------------------------------- reviews

export function ReviewList({ reviews, onOpen, mine, onRate }: {
  reviews: OwnReview[];
  onOpen: (type: MediaType, id: number) => void;
  mine: boolean;
  onRate: () => void;
}) {
  if (!reviews.length && !mine) return <p className="py-10 text-center text-[15px] text-white/55">No reviews yet.</p>;
  if (!reviews.length) {
    const bar = 'block h-2.5 rounded-[3px] bg-white/7';
    return (
      <div className={`flex flex-col items-start gap-3.5 pt-2 ${EMPTY_IN}`}>
        <div aria-hidden className="grid w-full max-w-140 grid-cols-[64px_1fr] gap-4.5 rounded-xl border-[1.5px] border-dashed border-white/12 p-4">
          <span className="aspect-3/4 rounded-md bg-white/6" />
          <span className="flex flex-col gap-2.5 pt-0.5">
            <span className="flex items-center gap-3"><span className={`${bar} h-3.5 w-[38%]`} /><span className="text-[14px] tracking-[2px] text-[rgba(245,196,81,.45)]">★★★★☆</span></span>
            <span className={`${bar} w-[22%]`} /><span className={`${bar} w-[92%]`} /><span className={`${bar} w-[70%]`} />
          </span>
        </div>
        <h3 className="m-0 mt-1.5 text-[22px] font-extrabold tracking-[-0.01em]">No reviews yet</h3>
        <p className="m-0 max-w-150 text-[15px] leading-[1.6] text-white/70">
          A review is a rating plus a few words about why. Write one when you rate something, or add it later from its page. Friends see your reviews in their feed, and you can hide spoilers behind a tap.
        </p>
        <button type="button" onClick={onRate} className="inline-flex h-11 cursor-pointer items-center rounded-[10px] bg-coral px-4 text-[14px] font-bold text-ink-inverse hover:bg-coral-hover focus-visible:outline-2 focus-visible:outline-white">
          Rate and review something
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      {reviews.map(r => (
        <article key={r.mediaId} aria-label={`Review of ${r.title}`} className="flex gap-4.5 border-b border-white/7 py-5 last:border-b-0">
          <button type="button" onClick={() => onOpen(r.type, r.mediaId)} className="shrink-0 cursor-pointer self-start">
            <Cover src={r.cover} alt={r.title} className="aspect-3/4 w-18 rounded-md" />
          </button>
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <button type="button" onClick={() => onOpen(r.type, r.mediaId)} className="cursor-pointer text-left text-[18px] font-extrabold hover:text-coral">{r.title}</button>
              <StarsOf n={r.rating} />
            </div>
            <span className="flex items-center gap-1.5 text-[13px] text-white/55"><Dot type={r.type} /> {TYPE_NAME[r.type]} · {short(r.createdAt)}</span>
            {r.body && <p className="m-0 max-w-160 whitespace-pre-line text-[15px] leading-[1.6] text-white/85">{r.body}</p>}
          </div>
        </article>
      ))}
    </div>
  );
}
