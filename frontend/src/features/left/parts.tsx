import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@/features/notifications/parts';
import { initialOf, swatchOf } from '@/features/profile/data';
import type { Friend, Say } from './data';

/** One message at the bottom, gone by itself. `toast` has to be drawn. */
export function useSay() {
  const [note, setNote] = useState<Parameters<Say>[0]>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const hold = useCallback((on: boolean) => {
    clearTimeout(timer.current);
    if (!on) timer.current = setTimeout(() => setNote(null), 5000);
  }, []);
  const say: Say = useCallback(n => {
    setNote(n);
    hold(!n);
  }, [hold]);
  return { say, toast: note && createPortal(<Toast text={note.text} onUndo={note.undo} onClose={() => say(null)} onHold={hold} />, document.body) };
}

export function Face({ p, size }: { p: Pick<Friend, 'username' | 'photo' | 'colour'>; size: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-[#151213]"
      style={{
        width: size, height: size, fontSize: Math.round(size * 0.42),
        background: p.photo ? `url(${p.photo}) center/cover no-repeat, var(--color-raised)` : swatchOf(p.username, p.colour)[2]
      }}
    >
      {p.photo ? '' : initialOf(p.username)}
    </span>
  );
}

/** The friend's note, on a slip of paper. Without a note there is no paper, only who and when. */
export function Paper({ note, children }: { note: string | null; children: React.ReactNode }) {
  if (!note) return <p className="flex items-center gap-[9px] text-[15px] font-bold text-ink/72">{children}</p>;
  return (
    <div data-paper className="inline-block max-w-120 -rotate-[1.4deg] rounded-[4px] bg-ink px-5.5 py-4.5 text-[#1c1716]">
      <p className="handwritten text-[20px] leading-[1.35] [@media(max-height:700px)]:text-[17px] [overflow-wrap:anywhere]">{note}</p>
      <span className="mt-3 flex items-center gap-[9px] text-[14px] font-bold text-[#1c1716]/70">{children}</span>
    </div>
  );
}
