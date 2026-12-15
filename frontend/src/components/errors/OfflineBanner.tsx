/**
 * The strip across the top while the connection is gone: it counts down to its own
 * next retry, backing off 2, 4, 8, 16, then 30 seconds, and says so when it's back.
 */
import { useEffect, useRef, useState } from 'react';
import { backoff, useNet } from '@/lib/netStatus';
import { reachable } from '@/lib/supabaseClient';
import { Spin } from './pages';

const BANNER = 'es-drop absolute inset-x-6 top-4 z-50 flex items-center gap-3 rounded-[10px] border px-4 py-3 text-[14px]';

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
      <div role="status" className={`${BANNER} border-mint/30 bg-[#16231C] text-mint`}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12l5 5 9-10" />
        </svg>
        <span className="font-bold">Back online. Your changes are saving.</span>
      </div>
    );
  }
  if (!offline) return null;
  return (
    <div role="status" className={`${BANNER} border-white/14 bg-[#1F191B] text-white`} data-attempt={attempt}>
      <span aria-hidden className="h-2 w-2 shrink-0 bg-coral" />
      <span className="flex-1 font-bold">You’re offline — changes won’t save.</span>
      {trying ? (
        <span className="flex items-center gap-2 text-white/70"><Spin /> Retrying…</span>
      ) : (
        <>
          <span className="tabular-nums text-white/60">Retrying in {left}s</span>
          <button type="button" onClick={() => void retry()} className="cursor-pointer text-[13px] font-bold underline underline-offset-4">
            Retry now
          </button>
        </>
      )}
    </div>
  );
}
