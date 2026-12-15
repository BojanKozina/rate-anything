/**
 * The "living books" every error page stands on: four books, a gap, three books, a
 * shelf bar. Each page decides what goes in the gap and how the books behave.
 */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

export type Side = 'L' | 'R';
/** One book as drawn. `i` counts out from the far end on the left (L3 sits by the gap)
 *  and out from the gap on the right (R0 sits by it). */
export type Base = { key: string; side: Side; i: number; w: number; h: number; bg: string };
export type Face = 'open' | 'half' | 'x' | 'shut' | 'blind' | null;
export type Pose = {
  face?: Face;
  sweat?: boolean;
  zzz?: boolean;
  /** For the z's, so the books don't snore in unison. */
  zDelay?: number;
  style?: CSSProperties;
};

const HUE = [220, 24, 275]; // games, movies, books
const rnd = (n: number) => Math.floor(Math.random() * n);
const colour = () => `hsl(${HUE[rnd(3)] + rnd(30)} ${26 + rnd(16)}% ${24 + rnd(12)}%)`;
const make = (side: Side, n: number): Base[] =>
  Array.from({ length: n }, (_, i) => ({ key: side + i, side, i, w: 22 + rnd(13), h: 140 + rnd(35), bg: colour() }));

/** The books with faces. */
export const EYED: Record<string, boolean> = { L1: true, L3: true, R0: true, R2: true };
/** Distance from the gap: 0 for the two books either side of it. */
export const near = (b: Base) => (b.side === 'L' ? 3 - b.i : b.i);

/** Pupils follow the pointer across the whole window, at most ±2px by ±1.6px. Written
 *  to CSS variables on the shelf, so moving the mouse re-renders nothing. */
function useGaze() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const x = (e.clientX / innerWidth) * 2 - 1;
        const y = (e.clientY / innerHeight) * 2 - 1;
        el.style.setProperty('--px', `${Math.max(-2, Math.min(2, x * 2.4))}px`);
        el.style.setProperty('--py', `${Math.max(-1.6, Math.min(1.6, y * 1.8))}px`);
      });
    };
    addEventListener('pointermove', move);
    return () => {
      removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
    };
  }, []);
  return ref;
}

export function Eyes({ face, h = 8, blink = 0 }: { face: Face; h?: number; blink?: number }) {
  if (!face) return null;
  if (face === 'blind') return <span className="es-blind" />;
  if (face === 'x') return <span className="es-eyes es-xx"><span>×</span><span>×</span></span>;
  if (face === 'shut') return <span className="es-eyes"><span className="es-shut" /><span className="es-shut" /></span>;
  const eye = (
    <span className="es-eye" style={{ height: face === 'half' ? 3 : h, animationDelay: `${blink}s` }}>
      <span className="es-pupil" />
    </span>
  );
  return <span className="es-eyes">{eye}{eye}</span>;
}

function Book({ b, pose }: { b: Base; pose: Pose }) {
  return (
    <span className="es-book" style={{ width: b.w, height: b.h, background: b.bg, transformOrigin: 'bottom center', ...pose.style }}>
      {/* a per-book delay, fixed for the life of the page */}
      <Eyes face={pose.face ?? null} blink={((b.key.charCodeAt(1) * 7 + b.w) % 40) / 10} />
      {pose.sweat && <span className="es-sweat" />}
      {pose.zzz && (
        <>
          <span className="es-z" style={{ animationDelay: `${pose.zDelay ?? 0}s` }}>z</span>
          <span className="es-z es-z2" style={{ animationDelay: `${(pose.zDelay ?? 0) + 1.3}s` }}>z</span>
        </>
      )}
    </span>
  );
}

export function Shelf({ gap, pose, spacing = 9, after, className = '' }: {
  gap: ReactNode;
  pose: (b: Base, eyed: boolean) => Pose;
  spacing?: number;
  /** Something standing right of the gap, before the books (the bouncer). */
  after?: ReactNode;
  className?: string;
}) {
  // new colours on every visit, picked once per mount
  const [books] = useState(() => ({ left: make('L', 4), right: make('R', 3) }));
  const ref = useGaze();
  const draw = (b: Base) => <Book key={b.key} b={b} pose={pose(b, !!EYED[b.key])} />;
  return (
    <div ref={ref} aria-hidden="true" className={`es-shelf relative flex flex-col items-center ${className}`}>
      <div className="flex items-end px-4" style={{ gap: spacing }}>
        {books.left.map(draw)}
        {gap}
        {after}
        {books.right.map(draw)}
      </div>
      <span className="block h-2.25 w-[calc(100%+24px)] rounded-[3px] bg-[#221B1D]" />
    </div>
  );
}

/** The near-black doorman of the 403. */
export function Bouncer({ aside }: { aside: boolean }) {
  return (
    <span
      className="es-book es-bouncer"
      style={{
        width: 58, height: 176, background: '#171314', zIndex: 3, transformOrigin: 'bottom center',
        transform: aside ? 'translateX(12px) rotate(6deg)' : 'none',
        transition: 'transform .5s cubic-bezier(.34,1.3,.64,1)'
      }}
    >
      <span className="es-brows"><span style={{ transform: 'rotate(22deg)' }} /><span style={{ transform: 'rotate(-22deg)' }} /></span>
      <Eyes face="open" h={7} blink={1.7} />
    </span>
  );
}

/** Red velvet rope between two brass posts, across the bottom of the gap. */
export function Rope({ open }: { open: boolean }) {
  return (
    <svg width="92" height="44" viewBox="0 0 92 44" aria-hidden="true" className="absolute -left-[1.5px] bottom-0.5 overflow-visible">
      <g style={{ transformBox: 'view-box', transformOrigin: '8px 12px', transform: `rotate(${open ? 62 : 0}deg)`, transition: 'transform .45s cubic-bezier(.34,1.4,.64,1)' }}>
        <path d="M8 12 Q46 34 84 12" fill="none" stroke="#C94A4A" strokeWidth="3.5" strokeLinecap="round" />
      </g>
      <rect x="5" y="10" width="5" height="34" rx="1.5" fill="#C9A26B" />
      <circle cx="7.5" cy="9" r="4" fill="#E2C48A" />
      <rect x="82" y="10" width="5" height="34" rx="1.5" fill="#C9A26B" />
      <circle cx="84.5" cy="9" r="4" fill="#E2C48A" />
    </svg>
  );
}
