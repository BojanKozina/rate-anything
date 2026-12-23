/**
 * The strip over the bottom while the connection is gone: it counts down to its own
 * next retry, backing off 2, 4, 8, 16, then 30 seconds, and says so when it's back.
 */
import { SMALL } from '@/components/controls';
import { useEffect, useRef, useState } from 'react';
import { backoff, useNet } from '@/lib/netStatus';
import { reachable } from '@/lib/supabaseClient';

// hidden, but still retrying, while the whole page already says there is no connection;
// high enough to clear the toasts and a library's search bar, which sit at the bottom too
const BANNER = 'group-has-[[data-k=offline]]/main:hidden absolute bottom-23 left-1/2 z-50 flex h-13 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-panel pl-5 pr-3 text-[15px] motion-safe:animate-[skIn_.25s_ease-out]';

export default function OfflineBanner() {
  const { offline } = useNet();
  const [attempt, setAttempt] = useState(1);
  const [left, setLeft] = useState(() => backoff(1));
  const [trying, setTrying] = useState(false);
  const [back, setBack] = useState(false);
  const was = useRef(offline);

  // the mint "back online" note, for a moment after the connection returns
  useEffect(() => {
    if (was.current && !offline) {
      setBack(true);
      const t = setTimeout(() => setBack(false), 2600);
      was.current = offline;
      return () => clearTimeout(t);
    }
    if (offline && !was.current) {
      setAttempt(1);
      setLeft(backoff(1));
      setBack(false);
    }
    was.current = offline;
  }, [offline]);

  const retry = async () => {
    setTrying(true);
    const ok = await reachable();
    setTrying(false);
    if (ok) return; // reachable() marked us online; the banner goes on its own
    setAttempt(attempt + 1);
    setLeft(backoff(attempt + 1));
  };

  useEffect(() => {
    if (!offline || trying) return;
    if (left <= 0) {
      void retry();
      return;
    }
    const t = setTimeout(() => setLeft(l => l - 1), 1000);
    return () => clearTimeout(t);
    // retry is stable enough here: it only reads setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, left, trying]);

  if (back) {
    return (
      <div role="status" className={`${BANNER} bg-[#13201a] text-[#bff0d2]`}>
        <i aria-hidden className="h-2.25 w-2.25 rounded-full bg-mint" />
        <b>Back online. Your changes save again.</b>
      </div>
    );
  }
  if (!offline) return null;
  return (
    <div role="status" className={`${BANNER} bg-[#2a2117] text-[#f5d9a0]`} data-attempt={attempt}>
      <i aria-hidden className="h-2.25 w-2.25 shrink-0 rounded-full bg-gold" />
      <b>You’re offline. Changes won’t save.</b>
      <span className="ml-auto tabular-nums">{trying ? 'Trying again…' : `Trying again in ${left}s`}</span>
      {!trying && <button type="button" onClick={() => void retry()} className={`${SMALL} border-[#f5d9a0]/40`}>Try again</button>}
    </div>
  );
}
