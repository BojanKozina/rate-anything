import { useEffect, useRef, useState } from 'react';
import coral from '@/assets/loader/logo-mark-coral.svg';
import dark from '@/assets/loader/logo-mark-dark.svg';

const END = 3.9;
const HOLD = 1.7; // end of the grow phase: where the counter reaches 100%
const REVEAL = 3.45; // the app mounts here and fades in behind the dying loader

const seg = (t: number, a: number, b: number) => Math.min(Math.max((t - a) / (b - a), 0), 1);
const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

/** Every value the loader draws at time t, straight off the handoff's timeline. */
function frame(t: number) {
  const g = easeOut(seg(t, 0.25, 1.7));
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
    pct: Math.round(100 * Math.min(seg(t, 0.25, 1.7) * 1.02, 1)),
    pctOpacity: t < 0.25 ? 0 : 1 - seg(t, 1.85, 2.1),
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
  ready
}: {
  onDone: () => void;
  onReveal: () => void;
  ready: boolean;
}) {
  const [f, setF] = useState(() => frame(0));
  // everything the loop reads goes through refs so the effect can run exactly once.
  // Depending on the callbacks restarts the animation on every parent re-render —
  // which is what made the boot flash.
  const live = useRef({ ready, onDone, onReveal });
  live.current = { ready, onDone, onReveal };

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      live.current.onReveal();
      live.current.onDone();
      return;
    }
    let raf = 0;
    let stall = 0; // time spent parked at HOLD waiting for the shelves to arrive
    let revealed = false;
    const start = performance.now();
    const tick = (now: number) => {
      const raw = (now - start) / 1000;
      if (!live.current.ready && raw > HOLD) stall = raw - HOLD;
      const t = raw - stall;
      // mounting the pages any earlier puts three WebGL canvases on the GPU while
      // the animation is running, which is what makes the boot flash
      if (!revealed && t >= REVEAL) {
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
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden bg-black font-['Segoe_UI',system-ui,sans-serif]"
      style={{ opacity: f.loaderOpacity }}
    >
      <div
        className="absolute overflow-hidden bg-[#FF7171]"
        style={{ left: `${f.left}%`, top: `${f.top}%`, width: `${f.width}%`, height: `${f.height}%` }}
      >
        <div className="absolute inset-x-0 bottom-0 bg-[#0B0909]" style={{ height: `${f.panel}%` }} />
        <div
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[14px] font-semibold text-[#1A0B0B] tabular-nums"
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
