import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from '@/components/icons';
import { STATUS, STATUS_META, STATUS_ORDER, canFinishOn, finishBounds, noon, statusLabel, ymd } from './api';
import type { Finish, MediaType, Precision, Status } from './api';

const ROW =
  'flex cursor-pointer items-start gap-2.5 rounded-control px-2.5 py-2 text-left text-meta font-semibold hover:bg-white/8';

/**
 * The rows every status menu shows: a colour dot, the word this media type uses, and
 * the line explaining what it means. The shelf card and the details page each had
 * their own copy, and the copies had already drifted — one told a screen reader the
 * list was a set of radio buttons, the other called them plain items.
 *
 * The panel around them stays at the call site: the card's opens upward out of a small
 * pill, the details page's downward under a wide button, and that is a real difference.
 */
export function StatusOptions({
  value,
  type,
  onPick,
  options = STATUS_ORDER,
  askFinish,
  finished,
  releasedOn
}: {
  value: Status | null;
  type: MediaType;
  /** Closing the menu is the caller's: only it knows whether it has one. */
  onPick: (s: Status, finish?: Finish) => void;
  /** Which statuses this menu offers — a review cannot be "not started". */
  options?: Status[];
  /** Ask when they finished instead of stamping the clock. Only for menus that write
   *  a shelf row: the review draft sets a status on an unsaved form, and a date
   *  question there would be answering for a row that may never be written. */
  askFinish?: boolean;
  /** The finish already saved, so the panel can show what was chosen last time.
   *  Null when this is not finished, which is what tells "no date" from "not asked". */
  finished?: Finish | null;
  /** When it came out, so the picker cannot offer a day before it existed. */
  releasedOn?: string | null;
}) {
  const [asking, setAsking] = useState(false);

  if (asking) {
    return (
      <FinishPanel
        type={type}
        saved={finished ?? null}
        releasedOn={releasedOn ?? null}
        onBack={() => setAsking(false)}
        onPick={f => onPick(STATUS.finished, f)}
      />
    );
  }

  return (
    <>
      {options.map(s => {
        const on = s === value;
        const drills = askFinish && s === STATUS.finished;
        return (
          <button
            key={s}
            type="button"
            role="menuitemradio"
            // data-current is what useMenu focuses on open; aria-checked is what a
            // screen reader reads for one-of-many
            data-current={on}
            aria-checked={on}
            // the finished row opens a second question rather than committing, so it
            // must not claim to close the menu
            aria-haspopup={drills ? 'menu' : undefined}
            onClick={() => (drills ? setAsking(true) : onPick(s))}
            className={`${ROW} ${on ? 'bg-white/8' : ''}`}
          >
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-control" style={{ background: STATUS_META[s].dot }} />
            <span className="mr-auto">
              {statusLabel(s, type)}
              <span className="block text-micro font-normal text-ink-faint">{STATUS_META[s].help}</span>
            </span>
            {on && <Check className="mt-1 shrink-0 text-coral" />}
            {drills && !on && <ChevronRight size={14} className="mt-1 shrink-0 text-ink-faint" />}
          </button>
        );
      })}
    </>
  );
}

const WHEN: Record<MediaType, string> = {
  game: 'When did the credits roll?',
  movie: 'When did you watch it?',
  book: 'When did you turn the last page?'
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** The 90% green the mock fills a chosen day with, and ink dark enough to read on it. */
const PICKED = 'color-mix(in oklab, var(--color-status-finished) 90%, transparent)';
const ON_PICKED = '#0e2a18';

type Bounds = { min: string | null; max: string };

const ROUND_BTN =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/6 text-ink ' +
  'not-disabled:cursor-pointer not-disabled:hover:bg-white/14 disabled:opacity-30';
const PILL =
  'flex h-8.5 items-center justify-center rounded-control border text-micro font-bold tabular-nums ' +
  'not-disabled:cursor-pointer disabled:cursor-default';

/**
 * The second panel: finished is not one fact but two, and the date is the one the app
 * used to guess. Three quick answers cover almost every case in a single click; the
 * tabs underneath are for the rest, and each one is only ever as precise as the person
 * actually is — a month or a year is a real answer here, not a half-filled day.
 *
 * Nothing in it can reach into the future, in any of the three tabs: you cannot have
 * finished something you have not got to yet.
 */
function FinishPanel({
  type,
  saved,
  releasedOn,
  onBack,
  onPick
}: {
  type: MediaType;
  saved: Finish | null;
  releasedOn: string | null;
  onBack: () => void;
  onPick: (f: Finish) => void;
}) {
  // Read once when the panel opens: "today" must not move under the person mid-pick,
  // and a clock read in the render body is a fresh value on every keystroke.
  const [now] = useState(() => new Date());
  const bounds = finishBounds(releasedOn, now);
  const savedDate = saved?.at ? new Date(saved.at) : null;
  const savedDay = savedDate ? ymd(savedDate) : null;

  const [tab, setTab] = useState<Precision>(
    saved?.precision === 'month' ? 'month' : saved?.precision === 'year' ? 'year' : 'day'
  );

  const pick = (d: Date, precision: Precision) => onPick({ at: noon(ymd(d)), precision });

  return (
    <div className="flex w-75 flex-col gap-3 p-0.5">
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Back to statuses" onClick={onBack} className={ROUND_BTN}>
          <ChevronLeft size={13} />
        </button>
        <span
          className="h-2 w-2 shrink-0 rounded-control"
          style={{ background: STATUS_META[STATUS.finished].dot }}
        />
        <h3 className="text-body font-extrabold">{WHEN[type]}</h3>
      </div>

      <QuickPicks now={now} bounds={bounds} saved={saved} savedDay={savedDay} onPick={onPick} />

      <div className="flex items-center gap-2.5">
        <span className="h-px flex-1 bg-white/8" />
        <span className="text-micro font-bold tracking-[.1em] text-ink-faint">OR PICK</span>
        <span className="h-px flex-1 bg-white/8" />
      </div>

      <div role="tablist" aria-label="How precise" className="flex gap-4 border-b border-white/8">
        {([['day', 'Exact day'], ['month', 'Month'], ['year', 'Year']] as [Precision, string][]).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`h-7.5 cursor-pointer border-b-2 text-meta font-bold ${
              tab === k ? 'border-status-finished text-ink' : 'border-transparent text-ink-faint'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* openOn is every precision, savedDay only a day: "March 2024" should open the
          calendar on March 2024, but no single square in it is the answer. */}
      {tab === 'day' && (
        <DayGrid
          now={now}
          bounds={bounds}
          openOn={savedDay}
          savedDay={saved?.precision === 'day' ? savedDay : null}
          onPick={d => pick(d, 'day')}
        />
      )}
      {tab === 'month' && <MonthGrid bounds={bounds} saved={saved?.precision === 'month' ? savedDate : null} onPick={d => pick(d, 'month')} />}
      {tab === 'year' && <YearGrid bounds={bounds} saved={saved?.precision === 'year' ? savedDate : null} onPick={d => pick(d, 'year')} />}
    </div>
  );
}

/** The three answers that need no calendar at all. */
function QuickPicks({
  now,
  bounds,
  saved,
  savedDay,
  onPick
}: {
  now: Date;
  bounds: Bounds;
  saved: Finish | null;
  savedDay: string | null;
  onPick: (f: Finish) => void;
}) {
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isDay = (d: Date) => saved?.precision === 'day' && savedDay === ymd(d);

  // Yesterday is the one that can fall outside: something released today was not
  // finished the day before it existed.
  const chips: [string, boolean, boolean, () => void][] = [
    ['Today', isDay(now), !canFinishOn(ymd(now), bounds), () => onPick({ at: noon(ymd(now)), precision: 'day' })],
    [
      'Yesterday',
      isDay(yesterday),
      !canFinishOn(ymd(yesterday), bounds),
      () => onPick({ at: noon(ymd(yesterday)), precision: 'day' })
    ],
    // finished with no date at all — only on if this is already finished, so it reads
    // as a choice that was made rather than a question nobody answered
    ['Can’t remember', !!saved && saved.at === null, false, () => onPick({ at: null, precision: null })]
  ];

  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.filter(([, , off]) => !off).map(([label, on, , go]) => (
        <button
          key={label}
          type="button"
          aria-pressed={on}
          onClick={go}
          className={`h-7.5 cursor-pointer rounded-full border px-3 text-micro font-bold ${
            on ? '' : 'border-white/16 hover:border-status-finished'
          }`}
          style={on ? { background: PICKED, borderColor: PICKED, color: ON_PICKED } : undefined}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Round prev/next with a title between them, shared by all three tabs. */
function Pager({
  title,
  onPrev,
  onNext,
  prevOff,
  nextOff,
  label,
  onTitle,
  titleLabel
}: {
  title: string;
  onPrev: () => void;
  onNext: () => void;
  prevOff: boolean;
  nextOff: boolean;
  label: string;
  /** Given, the title zooms out instead of just naming the page — one click to the
   *  month list beats twelve on the arrow to reach last year. */
  onTitle?: () => void;
  titleLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between">
      <button
        type="button"
        aria-label={`Previous ${label}`}
        onClick={onPrev}
        disabled={prevOff}
        className={ROUND_BTN}
      >
        <ChevronLeft size={13} />
      </button>
      {onTitle ? (
        <button
          type="button"
          onClick={onTitle}
          aria-label={titleLabel}
          className="flex cursor-pointer items-center gap-1 rounded-control px-2 py-0.5 text-meta font-extrabold tabular-nums hover:bg-white/8"
        >
          {title}
          <ChevronDown size={12} className="text-ink-faint" />
        </button>
      ) : (
        <span className="text-meta font-extrabold tabular-nums">{title}</span>
      )}
      <button
        type="button"
        aria-label={`Next ${label}`}
        onClick={onNext}
        disabled={nextOff}
        className={ROUND_BTN}
      >
        <ChevronRight size={13} />
      </button>
    </div>
  );
}

function DayGrid({
  now,
  bounds,
  openOn,
  savedDay,
  onPick
}: {
  now: Date;
  bounds: Bounds;
  /** Which month to show first. The saved date whatever its precision, so a year-only
   *  finish still lands you near it instead of in this month. */
  openOn: string | null;
  /** Which square to fill green. Only a day-precision save has one. */
  savedDay: string | null;
  onPick: (d: Date) => void;
}) {
  const today = ymd(now);
  /** Into the pickable window. A row finished before its own release date predates
   *  this rule and would otherwise park the cursor on a square that cannot be focused,
   *  which takes Tab access to the grid with it. */
  const clamp = (day: string) =>
    day > bounds.max ? bounds.max : bounds.min && day < bounds.min ? bounds.min : day;

  const start = new Date(`${clamp(openOn ?? today)}T12:00:00`);
  const [view, setView] = useState({ y: start.getFullYear(), m: start.getMonth() });
  /** The one cell arrow keys are on. Roving tabindex: every other cell is -1, so Tab
   *  leaves the grid in one press instead of walking forty-two days. */
  const [cursor, setCursor] = useState(clamp(openOn ?? today));
  /** Zoomed out to pick a month or a year. Paging twelve times to reach last year is
   *  the thing people give up on, so the title is a way out of this level. */
  const [zoom, setZoom] = useState<'day' | 'month' | 'year'>('day');
  const grid = useRef<HTMLDivElement>(null);

  // Only steal focus when the grid already had it: moving the cursor with the arrows
  // must follow it, but opening the tab must not drag focus off the tab button.
  useEffect(() => {
    if (!grid.current?.contains(document.activeElement)) return;
    grid.current.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]`)?.focus();
  }, [cursor, view]);

  const first = new Date(view.y, view.m, 1);
  const cells = Array.from({ length: 42 }, (_, i) => new Date(view.y, view.m, 1 - first.getDay() + i));
  // a month is reachable while any day in it is, so compare months, not days
  const month = `${view.y}-${String(view.m + 1).padStart(2, '0')}`;
  const atLatestMonth = month >= bounds.max.slice(0, 7);
  const atEarliestMonth = !!bounds.min && month <= bounds.min.slice(0, 7);

  const move = (days: number, months = 0) => {
    const from = new Date(`${cursor}T12:00:00`);
    const to = months ? new Date(from.getFullYear(), from.getMonth() + months, from.getDate()) : from;
    to.setDate(to.getDate() + days);
    // neither the future nor the time before it came out is somewhere you finished it
    if (!canFinishOn(ymd(to), bounds)) return;
    setCursor(ymd(to));
    setView({ y: to.getFullYear(), m: to.getMonth() });
  };

  // Jumping months has to move the cursor too: it is the only cell with tabIndex 0,
  // and left behind in a month that is no longer drawn it takes Tab access with it.
  const landOn = (y: number, m: number) => setCursor(clamp(ymd(new Date(y, m, 1))));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const by: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [-7, 0], ArrowDown: [7, 0],
      PageUp: [0, -1], PageDown: [0, 1]
    };
    const step = by[e.key];
    if (!step) return;
    e.preventDefault();
    move(step[0], step[1]);
  };

  // Same two grids the Month and Year tabs use, driven to navigate rather than to
  // save: `saved` marks where you are, and picking steps down a level.
  if (zoom === 'month') {
    return (
      <MonthGrid
        bounds={bounds}
        saved={new Date(view.y, view.m, 1)}
        onTitle={() => setZoom('year')}
        onPick={d => {
          setView({ y: d.getFullYear(), m: d.getMonth() });
          landOn(d.getFullYear(), d.getMonth());
          setZoom('day');
        }}
      />
    );
  }

  if (zoom === 'year') {
    return (
      <YearGrid
        bounds={bounds}
        saved={new Date(view.y, 0, 1)}
        onPick={d => {
          setView(v => ({ ...v, y: d.getFullYear() }));
          setZoom('month');
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Pager
        label="month"
        title={`${FULL_MONTHS[view.m]} ${view.y}`}
        onTitle={() => setZoom('month')}
        titleLabel="Choose a month or year"
        onPrev={() => setView(v => (v.m === 0 ? { y: v.y - 1, m: 11 } : { ...v, m: v.m - 1 }))}
        onNext={() => setView(v => (v.m === 11 ? { y: v.y + 1, m: 0 } : { ...v, m: v.m + 1 }))}
        prevOff={atEarliestMonth}
        nextOff={atLatestMonth}
      />

      <div aria-hidden className="grid grid-cols-7 gap-[3px] text-center text-micro font-bold text-ink-faint">
        {DOW.map(d => <span key={d}>{d}</span>)}
      </div>

      <div
        ref={grid}
        role="grid"
        aria-label="Pick a day"
        onKeyDown={onKeyDown}
        className="grid grid-cols-7 gap-[3px]"
      >
        {cells.map(d => {
          const key = ymd(d);
          const outside = d.getMonth() !== view.m;
          const barred = !canFinishOn(key, bounds);
          const picked = key === savedDay;
          return (
            <button
              key={key}
              type="button"
              role="gridcell"
              data-day={key}
              aria-label={d.toDateString()}
              aria-selected={picked}
              aria-current={key === today ? 'date' : undefined}
              // hidden rather than greyed: a greyed neighbouring month reads as a day
              // you could pick and cannot, which is worse than an empty square
              style={{
                visibility: outside ? 'hidden' : 'visible',
                background: picked ? PICKED : undefined,
                color: picked ? ON_PICKED : barred ? 'rgba(255,255,255,.18)' : undefined,
                borderColor: !picked && key === today ? 'color-mix(in oklab, var(--color-status-finished) 70%, transparent)' : 'transparent'
              }}
              disabled={outside || barred}
              tabIndex={key === cursor ? 0 : -1}
              onFocus={() => setCursor(key)}
              onClick={() => onPick(d)}
              className={`aspect-square rounded-full border text-micro tabular-nums ${
                picked || key === today ? 'font-extrabold' : 'font-semibold'
              } ${!picked && !barred && !outside ? 'cursor-pointer hover:bg-[color-mix(in_oklab,var(--color-status-finished)_22%,transparent)]' : ''}`}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MonthGrid({
  bounds,
  saved,
  onPick,
  onTitle
}: {
  bounds: Bounds;
  saved: Date | null;
  onPick: (d: Date) => void;
  onTitle?: () => void;
}) {
  const maxYear = Number(bounds.max.slice(0, 4));
  const minYear = bounds.min ? Number(bounds.min.slice(0, 4)) : null;
  const [year, setYear] = useState(saved ? saved.getFullYear() : maxYear);

  return (
    <div className="flex flex-col gap-2">
      <Pager
        label="year"
        title={String(year)}
        onPrev={() => setYear(y => y - 1)}
        onNext={() => setYear(y => y + 1)}
        prevOff={minYear !== null && year <= minYear}
        nextOff={year >= maxYear}
        onTitle={onTitle}
        titleLabel="Choose a year"
      />
      <div className="grid grid-cols-4 gap-[3px]">
        {MONTHS.map((m, i) => {
          // a month is pickable while any day of it is, and the day it writes is the
          // 1st — so the month it came out stays available even mid-month
          const month = `${year}-${String(i + 1).padStart(2, '0')}`;
          const barred = month > bounds.max.slice(0, 7) || (!!bounds.min && month < bounds.min.slice(0, 7));
          const picked = !!saved && saved.getFullYear() === year && saved.getMonth() === i;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={picked}
              disabled={barred}
              onClick={() => onPick(new Date(year, i, 1))}
              style={{
                background: picked ? PICKED : 'rgba(255,255,255,.04)',
                borderColor: picked ? PICKED : 'rgba(255,255,255,.08)',
                color: picked ? ON_PICKED : barred ? 'rgba(255,255,255,.2)' : undefined
              }}
              className={`${PILL} ${!picked && !barred ? 'hover:border-status-finished' : ''}`}
            >
              {m}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function YearGrid({ bounds, saved, onPick }: { bounds: Bounds; saved: Date | null; onPick: (d: Date) => void }) {
  const maxYear = Number(bounds.max.slice(0, 4));
  const minYear = bounds.min ? Number(bounds.min.slice(0, 4)) : null;
  // the page ends on the current year, so the first thing shown is the decade you are
  // most likely to mean rather than a window the saved year sits outside
  // a saved year outside the last twelve would otherwise open on a page it is not on
  const [end, setEnd] = useState(() => (saved ? Math.min(maxYear, saved.getFullYear() + 5) : maxYear));
  const start = end - 11;

  return (
    <div className="flex flex-col gap-2">
      <Pager
        label="years"
        title={`${start}–${end}`}
        onPrev={() => setEnd(end - 12)}
        onNext={() => setEnd(Math.min(maxYear, end + 12))}
        prevOff={minYear !== null && start <= minYear}
        nextOff={end >= maxYear}
      />
      <div className="grid grid-cols-4 gap-[3px]">
        {Array.from({ length: 12 }, (_, i) => start + i).map(y => {
          const barred = y > maxYear || (minYear !== null && y < minYear);
          const picked = !!saved && saved.getFullYear() === y;
          return (
            <button
              key={y}
              type="button"
              aria-pressed={picked}
              disabled={barred}
              onClick={() => onPick(new Date(y, 0, 1))}
              style={{
                background: picked ? PICKED : 'rgba(255,255,255,.04)',
                borderColor: picked ? PICKED : 'rgba(255,255,255,.08)',
                color: picked ? ON_PICKED : barred ? 'rgba(255,255,255,.2)' : undefined
              }}
              className={`${PILL} ${!picked && !barred ? 'hover:border-status-finished' : ''}`}
            >
              {y}
            </button>
          );
        })}
      </div>
    </div>
  );
}
