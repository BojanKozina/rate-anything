import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from '@/components/icons';
import { useDialog } from '@/components/overlay';
import { ymd } from '@/features/library/api';
import { EDGE } from '@/features/media/parts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const [FIRST, LAST] = [1900, 2199];
const [WIDTH, HEIGHT] = [324, 396];
const ROUND = 'flex size-9 cursor-pointer items-center justify-center rounded-control transition-colors hover:bg-ink/10 disabled:cursor-default disabled:opacity-25 disabled:hover:bg-transparent';
const CELL = 'cursor-pointer rounded-control text-[15px] font-bold tabular-nums transition-colors';
const QUICK = 'h-8 cursor-pointer rounded-control border border-ink/20 px-3 text-[13px] font-bold transition-colors hover:border-ink/50';

const long = (day: string) => { const [y, m, d] = day.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };

/** A date, or none: the calendar the rest of the app has, opening from a button. */
export function DayPicker({ value, onPick }: { value: string | null; onPick: (v: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const start = () => {
    // it opens to whichever side has room; the title bar and the top bar take the first 100 pixels
    const at = trigger.current!.getBoundingClientRect();
    const up = at.bottom + HEIGHT > window.innerHeight && at.top - HEIGHT > 100;
    setSide(`${at.left + WIDTH + 24 > window.innerWidth ? 'right-0' : 'left-0'} ${up ? 'bottom-12' : 'top-12'}`);
    setOpen(o => !o);
  };
  return (
    <div className="relative">
      <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={start} className={EDGE}>
        <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3.500" y="5" width="17" height="15.500" rx="3" /><path d="M3.500 10h17M8 2.800v4M16 2.800v4" /></svg>
        {value ? long(value) : 'Add a date'}
      </button>
      {open && <Calendar value={value} side={side} trigger={trigger} onClose={() => setOpen(false)} onPick={v => { setOpen(false); if (v !== value) onPick(v); }} />}
    </div>
  );
}

function Calendar({ value, side, trigger, onClose, onPick }: { value: string | null; side: string; trigger: React.RefObject<HTMLButtonElement | null>; onClose: () => void; onPick: (v: string | null) => void }) {
  const [now] = useState(() => new Date());
  const today = ymd(now);
  const yesterday = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12));
  /** The day the arrow keys are on, and with it the month on show. */
  const [at, setAt] = useState(value ?? today);
  const [months, setMonths] = useState(false);
  const [y, m, d] = at.split('-').map(Number);
  const panel = useDialog(true, onClose);
  const byKey = useRef(false);
  // braces: scrollIntoView can give back a promise, which React would take for a clean-up
  useEffect(() => { panel.current?.scrollIntoView?.({ block: 'nearest' }); }, [panel]);

  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !trigger.current?.contains(t)) onClose();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  });
  useEffect(() => {
    if (byKey.current) panel.current?.querySelector<HTMLElement>(`[data-day="${at}"]`)?.focus();
    byKey.current = false;
  }, [at, panel]);

  const show = (year: number, month: number, day = d) => {
    const first = new Date(year, month - 1, 1);
    const [yy, mm] = [first.getFullYear(), first.getMonth() + 1];
    if (yy < FIRST || yy > LAST) return;
    setAt(ymd(new Date(yy, mm - 1, Math.min(day, new Date(yy, mm, 0).getDate()), 12)));
  };
  const page = (by: number) => (months ? show(y + by, m) : show(y, m + by));
  const onKeyDown = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (months || !by) return;
    e.preventDefault();
    const to = new Date(y, m - 1, d + by, 12);
    if (to.getFullYear() < FIRST || to.getFullYear() > LAST) return;
    byKey.current = true;
    setAt(ymd(to));
  };

  // Monday first
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const days = new Date(y, m, 0).getDate();
  return (
    <div ref={panel} role="dialog" aria-label="Pick a date" tabIndex={-1} onKeyDown={onKeyDown} style={{ width: WIDTH }}
         className={`absolute z-50 rounded-panel border border-ink/12 bg-raised p-4 text-ink shadow-panel outline-none! motion-safe:animate-[pop_.18s_ease-out] ${side}`}>
      <div className="mb-2.5 flex items-center justify-between">
        <button type="button" onClick={() => setMonths(v => !v)} aria-expanded={months} className="-ml-1 flex h-9 cursor-pointer items-center gap-2 rounded-control px-2 text-[17px] font-bold tracking-[-0.01em] transition-colors hover:bg-ink/10">
          <span aria-live="polite">{months ? y : `${MONTHS[m - 1]} ${y}`}</span><ChevronDown size={13} className={months ? 'rotate-180' : ''} />
        </button>
        <span className="flex">
          <button type="button" aria-label={months ? 'Previous year' : 'Previous month'} disabled={y === FIRST && (months || m === 1)} onClick={() => page(-1)} className={ROUND}><ChevronLeft size={15} /></button>
          <button type="button" aria-label={months ? 'Next year' : 'Next month'} disabled={y === LAST && (months || m === 12)} onClick={() => page(1)} className={ROUND}><ChevronRight size={15} /></button>
        </span>
      </div>
      {/* six weeks tall whatever is on show, so nothing jumps under the mouse */}
      <div className="h-[262px]">
        {months ? (
          <div className="grid h-full grid-cols-3 gap-1.5">
            {MONTHS.map((name, i) => (
              <button key={name} type="button" aria-pressed={i + 1 === m} onClick={() => { show(y, i + 1); setMonths(false); }}
                      className={`${CELL} ${i + 1 === m ? 'bg-ink/14' : 'text-ink/82 hover:bg-ink/10 hover:text-ink'}`}>{name.slice(0, 3)}</button>
            ))}
          </div>
        ) : (
          <>
            <div aria-hidden className="mb-1 grid grid-cols-7 text-center text-[13px] font-bold text-ink/55">
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(n => <span key={n}>{n}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-0.5">
              {Array.from({ length: days }, (_, i) => {
                const key = `${at.slice(0, 8)}${String(i + 1).padStart(2, '0')}`;
                return (
                  <button key={key} type="button" data-day={key} aria-label={long(key)} aria-pressed={key === value} tabIndex={key === at ? 0 : -1} onClick={() => onPick(key)}
                          style={i ? undefined : { gridColumnStart: lead + 1 }}
                          className={`${CELL} h-9.5 ${key === value ? 'bg-coral text-ink-inverse' : `hover:bg-ink/10 ${key === today ? 'ring-1 ring-ink/40 ring-inset' : 'text-ink/85'}`}`}>{i + 1}</button>
                );
              })}
            </div>
          </>
        )}
      </div>
      <div className="mt-2.5 flex gap-2">
        <button type="button" onClick={() => onPick(today)} className={QUICK}>Today</button>
        <button type="button" onClick={() => onPick(yesterday)} className={QUICK}>Yesterday</button>
        {value && <button type="button" onClick={() => onPick(null)} className="ml-auto h-8 cursor-pointer px-1 text-[13px] font-bold text-ink/72 hover:text-ink">No date</button>}
      </div>
    </div>
  );
}
