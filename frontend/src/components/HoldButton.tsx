/**
 * Has to be held down until it is full, for what can't be taken back. Adapted from React Bits
 * (Hold Button), Copyright (c) 2026 David Haz, under its own licence: see THIRD-PARTY.md.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import './HoldButton.css';

const HOLD_MS = 1500;
const BACK_MS = 200;
/** How far the pointer may stray before it counts as letting go. */
const PAD = 10;

export function HoldButton({ label, busyLabel, busy, disabled, onHold }: {
  label: string;
  busyLabel: string;
  busy: boolean;
  disabled: boolean;
  onHold: () => void;
}) {
  const [phase, setPhase] = useState<'idle' | 'holding' | 'done'>('idle');
  const at = useRef(phase);
  const button = useRef<HTMLButtonElement>(null);
  const run = useRef({ raf: 0, p: 0 });
  const hint = useId();

  const go = (next: typeof phase) => {
    at.current = next;
    setPhase(next);
  };
  const drive = (to: 0 | 1, ms: number) => {
    const m = run.current;
    cancelAnimationFrame(m.raf);
    const from = m.p;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - start) / ms);
      m.p = from + (to - from) * (to ? t : 1 - (1 - t) ** 3);
      button.current?.style.setProperty('--hb-p', m.p.toFixed(4));
      if (t < 1) m.raf = requestAnimationFrame(step);
      else if (to) {
        go('done');
        onHold();
      }
    };
    m.raf = requestAnimationFrame(step);
  };
  const begin = () => {
    if (disabled || busy || at.current !== 'idle') return;
    go('holding');
    drive(1, HOLD_MS);
  };
  const release = () => {
    if (at.current !== 'holding') return;
    go('idle');
    drive(0, BACK_MS);
  };

  const latest = useRef({ release, drive, go });
  useEffect(() => { latest.current = { release, drive, go }; });
  // it did not work: it can be held again
  useEffect(() => {
    if (phase !== 'done' || busy) return;
    latest.current.go('idle');
    latest.current.drive(0, BACK_MS);
  }, [phase, busy]);
  useEffect(() => {
    if (disabled) latest.current.release();
  }, [disabled]);
  useEffect(() => {
    if (phase !== 'holding') return;
    const stop = () => latest.current.release();
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    return () => {
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
    };
  }, [phase]);
  useLayoutEffect(() => {
    const m = run.current;
    button.current?.style.setProperty('--hb-w', `${button.current.offsetWidth}px`);
    button.current?.style.setProperty('--hb-h', `${button.current.offsetHeight}px`);
    return () => cancelAnimationFrame(m.raf);
  }, []);

  const text = busy ? busyLabel : label;
  return (
    <button
      ref={button}
      type="button"
      aria-disabled={disabled || busy}
      aria-describedby={hint}
      className={`hb relative isolate inline-grid h-10 shrink-0 touch-none select-none place-items-center overflow-hidden rounded-control bg-overlay px-[18px] text-[14px] font-bold whitespace-nowrap text-ink ring-1 ring-inset ring-coral/60 transition-[scale] ${disabled ? 'cursor-default opacity-45' : 'cursor-pointer'} ${phase === 'holding' ? 'motion-safe:scale-97' : ''}`}
      onPointerDown={e => {
        if (e.button || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        begin();
      }}
      onPointerMove={e => {
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left - PAD || e.clientX > r.right + PAD || e.clientY < r.top - PAD || e.clientY > r.bottom + PAD) release();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onBlur={release}
      onKeyDown={e => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) begin();
      }}
      onKeyUp={e => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        release();
      }}
      // no pointer and no key: a screen reader or voice control, which cannot hold
      onClick={e => {
        if (e.detail || disabled || busy || at.current !== 'idle') return;
        go('done');
        onHold();
      }}
      onContextMenu={e => e.preventDefault()}
    >
      <span>{text}</span>
      <span aria-hidden className="hb-fill absolute inset-0 grid place-items-center bg-coral text-ink-inverse">{text}</span>
      <span aria-hidden className="hb-crest absolute inset-0 grid place-items-center bg-coral text-ink-inverse">{text}</span>
      <span id={hint} className="sr-only">Press and hold to confirm</span>
    </button>
  );
}
