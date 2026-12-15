/**
 * Loading, shaped like the page. <Skeleton> is one flat block; <PageLoader> shows a
 * page's skeleton while it loads, crossfades to the page, says "Still loading…"
 * after 3s and gives up (onTimeout) after 8s.
 */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

type Variant = 'block' | 'text' | 'circle' | 'cover';

export function Skeleton({ variant = 'block', w, h, r, delay = 0, className = '', style }: {
  variant?: Variant;
  w?: number | string;
  h?: number | string;
  r?: number;
  /** Seconds; stagger top to bottom (~.02–.08 per block) so the pulse rolls down. */
  delay?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const shape: CSSProperties =
    variant === 'text' ? { height: 12, borderRadius: 4 }
    : variant === 'circle' ? { borderRadius: '50%', aspectRatio: '1' }
    : variant === 'cover' ? { aspectRatio: '3 / 4', borderRadius: 6 }
    : { borderRadius: 6 };
  return (
    <span
      aria-hidden
      className={`sk block shrink-0 ${className}`}
      style={{ ...shape, width: w, ...(h !== undefined && { height: h }), ...(r !== undefined && { borderRadius: r }), animationDelay: `${delay}s`, ...style }}
    />
  );
}

const SLOW_MS = 3000;
const GIVE_UP_MS = 8000;

export function PageLoader({ loading, skeleton, onTimeout, cell = '', children }: {
  loading: boolean;
  skeleton: ReactNode;
  /** Still loading after 8s: the page shows its timeout / error state. */
  onTimeout?: () => void;
  /** Layout classes for what the page and skeleton sit in (e.g. the parent's flex column). */
  cell?: string;
  children?: ReactNode;
}) {
  const [slow, setSlow] = useState(false);
  // was the skeleton on screen? then the page arriving crossfades over it
  const [fading, setFading] = useState(false);
  const wasLoading = useRef(loading);
  const timeout = useRef(onTimeout);
  timeout.current = onTimeout;

  useEffect(() => {
    if (!loading) return;
    const a = setTimeout(() => setSlow(true), SLOW_MS);
    const b = setTimeout(() => timeout.current?.(), GIVE_UP_MS);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
      setSlow(false);
    };
  }, [loading]);

  useEffect(() => {
    if (loading) {
      wasLoading.current = true;
      return;
    }
    if (!wasLoading.current) return;
    wasLoading.current = false;
    setFading(true);
    const t = setTimeout(() => setFading(false), 350);
    return () => clearTimeout(t);
  }, [loading]);

  // skeleton and page share one grid cell, so the crossfade happens in place
  const CELL = `col-start-1 row-start-1 min-w-0 ${cell}`;
  return (
    <div className="grid min-h-full" aria-busy={loading || undefined} aria-label={loading ? 'Loading' : undefined}>
      {!loading && <div className={`${CELL} ${fading ? 'sk-in' : ''}`}>{children}</div>}
      {(loading || fading) && (
        <div aria-hidden={!loading || undefined} className={`${CELL} ${loading ? '' : 'sk-out pointer-events-none'}`}>{skeleton}</div>
      )}
      {loading && slow && (
        <div role="status" className="fixed left-1/2 top-4 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/12 bg-[#1A1416] px-3.5 py-2 text-[13px] text-white/85">
          <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/25 border-t-white motion-reduce:animate-none" />
          Still loading…
        </div>
      )}
    </div>
  );
}
