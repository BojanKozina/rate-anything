import { useEffect, useRef } from 'react';

/**
 * The line along a message that burns down while Undo can still be reached, after React Bits'
 * Fuse Button. It only shows the time: whoever runs the clock passes the same `ms`.
 */
export function Fuse({ ms, of, held }: { ms: number; /** A new one starts it over. */ of: unknown; /** The clock stands still, and starts over after. */ held?: boolean }) {
  const line = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (held) return;
    const burn = line.current?.animate?.([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: ms, fill: 'forwards' });
    return () => burn?.cancel();
  }, [ms, of, held]);
  return <span ref={line} aria-hidden className="pointer-events-none absolute inset-x-2.5 bottom-0 h-[3px] origin-left rounded-full bg-coral motion-reduce:hidden" />;
}
