import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cover } from '@/components/controls';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { useDialog } from '@/components/overlay';
import { StarPicker } from '@/components/stars';
import { STATUS, canFinishOn, finishBounds, noon, statusLabel, ymd } from './api';
import type { Finish, MediaType } from './api';

const WHEN: Record<MediaType, string> = {
  game: 'When did the credits roll?',
  movie: 'When did you watch it?',
  book: 'When did you turn the last page?'
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TABS = [['day', 'Exact date'], ['month', 'Month and year'], ['none', 'Can’t remember']] as const;
type Tab = (typeof TABS)[number][0];

const BTN = 'inline-flex cursor-pointer items-center justify-center border font-bold whitespace-nowrap transition-colors disabled:cursor-default disabled:opacity-25';
const SMALL = `${BTN} h-8 rounded-control px-[13px] text-[13px]`;
const BIG = `${BTN} h-10 rounded-control px-[18px] text-[14px]`;
const EDGE = 'border-ink/20 not-disabled:hover:border-ink/50';
const CELL = 'cursor-pointer rounded-control text-center text-[15px] font-bold tabular-nums disabled:cursor-default disabled:opacity-25';
const ON = 'bg-coral text-ink-inverse';

const two = (n: number) => String(n).padStart(2, '0');

/**
 * "When did you finish?" Every answer is only as precise as the person is: a day, a
 * month, a year, or no date at all. Nothing can land in the future or before the
 * release, whichever tab it was picked in.
 */
export function FinishDialog({
  item,
  saved = null,
  rating,
  onClose,
  onPick
}: {
  item: { title: string; type: MediaType; releaseDate: string | null; cover?: string | null };
  /** The finish already on the shelf row; null when it is not finished yet. */
  saved?: Finish | null;
  /** The stars it has now, 0 for none. Left out, the dialog doesn't ask for any. */
  rating?: number;
  onClose: () => void;
  /** `stars` only when they were changed here; null when they were taken off. */
  onPick: (f: Finish, stars?: number | null) => void;
}) {
  // read once: "today" must not move under the person mid-pick
  const [now] = useState(() => new Date());
  const bounds = finishBounds(item.releaseDate, now);
  const clamp = (day: string) => (day > bounds.max ? bounds.max : bounds.min && day < bounds.min ? bounds.min : day);
  const at = clamp(ymd(saved?.at ? new Date(saved.at) : now));

  const [tab, setTab] = useState<Tab>(
    !saved ? 'day' : !saved.at ? 'none' : saved.precision === 'day' ? 'day' : 'month'
  );
  /** The chosen day; the month tab reads only its month, or only its year. */
  const [sel, setSel] = useState(at);
  const [yearOnly, setYearOnly] = useState(saved?.precision === 'year');
  /** The month on show, as yyyy-mm. */
  const [view, setView] = useState(at.slice(0, 7));
  const [y, m] = view.split('-').map(Number);

  const [stars, setStars] = useState(rating ?? 0);

  const panel = useDialog(true, onClose);
  const save = useRef<HTMLButtonElement>(null);
  useEffect(() => save.current?.focus({ preventScroll: true }), []);

  const choose = (day: string) => {
    setSel(day);
    setView(day.slice(0, 7));
  };
  const page = (by: number) => {
    if (tab === 'day') setView(ymd(new Date(y, m - 1 + by, 1)).slice(0, 7));
    else choose(clamp(`${y + by}-${view.slice(5)}-01`));
  };
  const edge = tab === 'day' ? 7 : 4;
  const prevOff = !!bounds.min && view.slice(0, edge) <= bounds.min.slice(0, edge);
  const nextOff = view.slice(0, edge) >= bounds.max.slice(0, edge);

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const quick = ([['Today', ymd(now)], ['Yesterday', ymd(yesterday)]] as const).filter(([, d]) => canFinishOn(d, bounds));

  const done = statusLabel(STATUS.finished, item.type);
  const [sy, sm, sd] = sel.split('-').map(Number);
  const summary =
    tab === 'none' ? `${done}, no date`
    : tab === 'day' ? `${done} ${sd} ${MONTHS[sm - 1]} ${sy}`
    : yearOnly ? `${done} ${sy}`
    : `${done} ${MONTHS[sm - 1]} ${sy}`;
  const answer = (): Finish =>
    tab === 'none' ? { at: null, precision: null }
    : tab === 'day' ? { at: noon(sel), precision: 'day' }
    : yearOnly ? { at: noon(`${sy}-01-01`), precision: 'year' }
    : { at: noon(`${sel.slice(0, 7)}-01`), precision: 'month' };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    // the stars use the arrows too, and have had theirs
    if (tab !== 'day' || !by || e.defaultPrevented) return;
    e.preventDefault();
    const to = ymd(new Date(sy, sm - 1, sd + by, 12));
    if (canFinishOn(to, bounds)) choose(to);
  };

  // Monday first
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={WHEN[item.type]}
      onKeyDown={onKeyDown}
      className="flex max-h-full w-130 flex-col gap-5 overflow-y-auto rounded-panel border border-ink/12 bg-raised px-7 pb-6 pt-6.5 text-ink [@media(max-height:700px)]:gap-3 [@media(max-height:700px)]:py-4 motion-safe:animate-[finishIn_.32s_cubic-bezier(.2,.8,.2,1)_both]"
    >
      <div className="flex items-center gap-[18px]">
        <Cover src={item.cover ?? null} alt={item.title} className="h-20 w-15 shrink-0 rounded-[5px]" />
        <div className="min-w-0">
          <span className="block truncate text-[15px] font-bold text-ink/62">{item.title}</span>
          <h2 className="mt-1 text-[26px] font-bold leading-[1.1] tracking-[-0.015em]">{WHEN[item.type]}</h2>
          {rating !== undefined && (
            <div className="mt-2 flex items-center gap-2.5 text-[14px] text-ink/62">
              <StarPicker label="Your rating, optional" value={stars} onPick={n => setStars(n === stars ? 0 : n)} size={22} gap={4} />
              {stars ? <b className="tabular-nums text-gold">{stars}</b> : 'Optional'}
            </div>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="How precise" className="flex shrink-0 gap-6.5 border-b border-ink/12">
        {TABS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k);
              setView(sel.slice(0, 7));
            }}
            className={`-mb-px h-10.5 cursor-pointer border-b-[3px] text-[15px] font-bold ${
              tab === k ? 'border-coral' : 'border-transparent text-ink/62 hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="h-[326px] shrink-0">
        {tab === 'none' ? (
          <div className="flex flex-col gap-1.5 py-5">
            <b className="text-[20px]">That’s fine</b>
            <span className="text-[15px] leading-normal text-ink/62">
              It still counts as finished and keeps its rating. On your profile it goes under Date unknown, and you can add a date any time.
            </span>
          </div>
        ) : (
          <>
            <div className="mb-3.5 flex items-center gap-2">
              <button type="button" aria-label="Previous" disabled={prevOff} onClick={() => page(-1)} className={`${SMALL} ${EDGE} w-8 !px-0`}>
                <ChevronLeft size={12} />
              </button>
              <b aria-live="polite" className="min-w-[142px] text-center text-[16px]">{tab === 'day' ? `${MONTHS[m - 1]} ${y}` : y}</b>
              <button type="button" aria-label="Next" disabled={nextOff} onClick={() => page(1)} className={`${SMALL} ${EDGE} w-8 !px-0`}>
                <ChevronRight size={12} />
              </button>
              {tab === 'day' && (
                <span className="ml-auto flex gap-2">
                  {quick.map(([label, d]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={sel === d}
                      onClick={() => choose(d)}
                      className={`${SMALL} ${sel === d ? 'border-ink bg-ink text-ground' : EDGE}`}
                    >
                      {label}
                    </button>
                  ))}
                </span>
              )}
            </div>

            {tab === 'day' ? (
              <>
                <div aria-hidden className="grid grid-cols-7 gap-[3px] text-center text-[13px] font-bold text-ink/55">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d} className="h-6.5">{d}</span>)}
                </div>
                <div className="grid grid-cols-7 gap-[3px]">
                  {Array.from({ length: days }, (_, i) => {
                    const key = `${view}-${two(i + 1)}`;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-label={`${i + 1} ${MONTHS[m - 1]} ${y}`}
                        aria-pressed={key === sel}
                        disabled={!canFinishOn(key, bounds)}
                        // one stop for Tab; the arrows do the walking
                        tabIndex={key === sel ? 0 : -1}
                        style={i ? undefined : { gridColumnStart: lead + 1 }}
                        onClick={() => setSel(key)}
                        className={`${CELL} h-9.5 ${key === sel ? ON : 'not-disabled:hover:bg-ink/10'}`}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-2">
                  {MONTHS.map((name, i) => {
                    // pickable while any day of it is, so the release month stays open
                    const key = `${y}-${two(i + 1)}`;
                    const on = !yearOnly && sel.startsWith(key);
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-label={`${name} ${y}`}
                        aria-pressed={on}
                        disabled={key > bounds.max.slice(0, 7) || (!!bounds.min && key < bounds.min.slice(0, 7))}
                        onClick={() => {
                          setYearOnly(false);
                          choose(clamp(`${key}-01`));
                        }}
                        className={`${CELL} h-14 ${on ? ON : 'bg-ink/5 not-disabled:hover:bg-ink/10'}`}
                      >
                        {name.slice(0, 3)}
                      </button>
                    );
                  })}
                </div>
                <label className="mt-[18px] flex w-fit cursor-pointer items-center gap-2.5 text-[14px] font-bold">
                  <input type="checkbox" checked={yearOnly} onChange={e => setYearOnly(e.target.checked)} className="ckb" />
                  Only sure it was {y}
                </label>
              </>
            )}
          </>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        <b aria-live="polite" className="min-w-0 flex-1 truncate text-[15px]">{summary}</b>
        <button type="button" onClick={onClose} className={`${BIG} ${EDGE}`}>Cancel</button>
        <button
          ref={save}
          type="button"
          onClick={() => (stars === (rating ?? 0) ? onPick(answer()) : onPick(answer(), stars || null))}
          className={`${BIG} border-coral bg-coral text-ink-inverse hover:border-coral-hover hover:bg-coral-hover`}
        >
          {saved ? 'Save date' : `Mark ${done.toLowerCase()}`}
        </button>
      </div>
    </div>
  );
}

/** The same question over the whole window, for anything that is not already an overlay. */
export function FinishPopup(props: Parameters<typeof FinishDialog>[0]) {
  return createPortal(
    <div
      className="fixed inset-x-0 bottom-0 top-7 z-90 flex items-center justify-center bg-[rgba(9,7,8,.78)] p-6"
      onPointerDown={e => e.target === e.currentTarget && props.onClose()}
    >
      <FinishDialog {...props} />
    </div>,
    document.body
  );
}
