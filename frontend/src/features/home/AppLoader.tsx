import { useEffect, useRef, useState } from 'react';
import coral from '@/assets/loader/logo-mark-coral.svg';
import dark from '@/assets/loader/logo-mark-dark.svg';
import { grow } from './settled';

const END = 3.9;
const GROW = 0.25; // from here to GROWN the box follows the loading, not the clock
const GROWN = 1.7;
const LONGEST = 7.5; // seconds it waits at most; what is still missing then loads in view

const seg = (t: number, a: number, b: number) => Math.min(Math.max((t - a) / (b - a), 0), 1);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

/** Every value the loader draws at time t. */
function frame(t: number) {
  const g = seg(t, GROW, GROWN);
  const w = easeInOut(seg(t, 2.1, 2.9));
  const e = easeInOut(seg(t, 2.9, 3.5));
  const fade = seg(t, 3.5, END);

  const left = lerp(lerp(22, 19.5, g), 0, e);
  const width = lerp(lerp(0, 61, g), 100, e);
  const height = lerp(lerp(48, 53, g), 100, e);
  const top = (100 - height) / 2;

  return {
    left, top, width, height,
    panel: w * 100,
    pct: Math.round(100 * g),
    pctOpacity: t < GROW ? 0 : 1 - seg(t, 1.85, 2.1),
    logoTop: lerp(50, 36, w),
    logoOpacity: 1 - seg(t, 2.45, 2.9),
    appOpacity: fade,
    loaderOpacity: 1 - fade,
    // the dark logo shows only through the still-coral part of the box
    clip: `inset(${top}% ${Math.max(0, 100 - left - width)}% ${top + height * w}% ${left}%)`
  };
}

export default function AppLoader({
  onDone,
  onReveal,
  ready,
  settled
}: {
  onDone: () => void;
  /** Mount the page: it loads behind the loader. */
  onReveal: () => void;
  /** The shelves have answered. */
  ready: boolean;
  /** The mounted page has everything it asked for. Never goes back to false. */
  settled: boolean;
}) {
  const [f, setF] = useState(() => frame(0));
  // everything the loop reads goes through refs so the effect can run exactly once.
  // Depending on the callbacks restarts the animation on every parent re-render —
  // which is what made the boot flash.
  const live = useRef({ ready, settled, onDone, onReveal });
  useEffect(() => {
    live.current = { ready, settled, onDone, onReveal };
  }, [ready, settled, onDone, onReveal]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      live.current.onReveal();
      live.current.onDone();
      return;
    }
    let raf = 0;
    let revealed = false;
    let t = 0;
    let box = { at: 0, speed: 0 };
    const start = performance.now();
    let last = start;
    const tick = (now: number) => {
      const waited = now - start > LONGEST * 1000;
      // mounting the page can hold up a frame: the box carries on from where it was, it doesn't jump
      const dt = Math.min(Math.max(now - last, 0), 34) / 1000;
      last = now;
      if (t < GROW) t = Math.min(t + dt, GROW);
      else if (box.at === 1) t += dt;
      else {
        box = grow(box, dt, live.current.settled || waited);
        t = GROW + (GROWN - GROW) * box.at;
      }
      if (!revealed && (live.current.ready || waited)) {
        revealed = true;
        live.current.onReveal();
      }
      setF(frame(t));
      if (t >= END) return live.current.onDone();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []); // once: the loop is driven by refs, not props

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden bg-black"
      style={{ opacity: f.loaderOpacity }}
    >
      <div
        className="absolute overflow-hidden bg-coral"
        style={{ left: `${f.left}%`, top: `${f.top}%`, width: `${f.width}%`, height: `${f.height}%` }}
      >
        <div className="absolute inset-x-0 bottom-0 bg-ground" style={{ height: `${f.panel}%` }} />
        <div
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-body font-semibold text-ink-inverse tabular-nums"
          style={{ opacity: f.pctOpacity }}
        >
          {f.pct}%
        </div>
      </div>

      <img
        src={coral}
        alt=""
        className="absolute left-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2"
        style={{ top: `${f.logoTop}%`, opacity: f.logoOpacity }}
      />
      <div className="pointer-events-none absolute inset-0" style={{ clipPath: f.clip }}>
        <img
          src={dark}
          alt=""
          className="absolute left-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2"
          style={{ top: `${f.logoTop}%`, opacity: f.logoOpacity }}
        />
      </div>
    </div>
  );
}
