/**
 * The step that asks how it was, after you mark something finished on the Continue tile.
 *
 * Its own file because it is an overlay with its own focus handling and entrance, and
 * because the tile underneath it has no business knowing about either — only that a
 * rating came back, or that the user backed out.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft } from '@/components/icons';
import { useReducedMotion } from '@/components/motion';
import { StarPicker } from '@/components/stars';
import { STATUS } from '@/features/library/shelf';
import { statusLabel } from '@/features/library/labels';
import { Cover, GHOST, QUIET } from './shell';
import type { Logged } from './stats';

/** What each star means, so a number is not the only thing the user is given. */
const HINT = ['Tap to rate', 'Not for me', 'It was ok', 'Liked it', 'Really liked it', 'Loved it'];

export function FinishRate({
  item,
  onBack,
  onDone
}: {
  item: Logged;
  /** Backed out: nothing was written and the item is still in progress. */
  onBack: () => void;
  /** Finished, with a rating or `null` for skipped. */
  onDone: (stars: number | null) => void;
}) {
  const [peek, setPeek] = useState(0);
  const [shown, setShown] = useState(false);
  const reduced = useReducedMotion();
  const stars = useRef<HTMLDivElement>(null);
  const verb = statusLabel(STATUS.finished, item.type).toLowerCase();

  // one frame closed so the entrance has something to transition from
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // The stars are the point of the step, so that is where the keyboard starts — on
  // the whole star it is already rated, or the first one. Not querySelector('button'),
  // which is the left half of star one and would have the keyboard offering 0.5.
  useEffect(() => {
    const whole = `[aria-label="Rate ${item.rating || 1} of 5"]`;
    stars.current?.querySelector<HTMLElement>(whole)?.focus();
  }, [item.rating]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // backing out of the step is not leaving edit mode
      onBack();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onBack]);

  const enter = (i: number) =>
    reduced
      ? undefined
      : {
          opacity: shown ? 1 : 0,
          transform: shown ? 'translateY(0)' : 'translateY(10px)',
          transition: `opacity .4s ${0.06 * i}s cubic-bezier(.2,.8,.2,1), transform .4s ${0.06 * i}s cubic-bezier(.2,.8,.2,1)`
        };

  return (
    <div
      role="dialog"
      aria-label={`Rate ${item.title}`}
      className="absolute inset-0 z-[4] flex items-center justify-center px-[clamp(20px,5cqw,56px)] py-[clamp(14px,4cqh,26px)] backdrop-blur-[8px]"
      style={{
        background:
          'radial-gradient(80% 90% at 30% 50%, rgba(255,113,113,.16), transparent 70%), rgba(12,9,11,.86)',
        ...(reduced
          ? {}
          : {
              opacity: shown ? 1 : 0,
              transform: shown ? 'scale(1)' : 'scale(1.03)',
              transition: 'opacity .28s cubic-bezier(.2,.8,.2,1), transform .28s cubic-bezier(.2,.8,.2,1)'
            })
      }}
    >
      <div className="flex w-full max-w-[680px] items-center gap-[clamp(16px,4cqw,36px)]">
        <Cover
          src={item.cover}
          alt=""
          aria-hidden
          className="aspect-3/4 shrink-0 overflow-hidden rounded-card shadow-[0_18px_40px_rgba(0,0,0,.55)]"
          style={{ height: 'min(72cqh, 220px)' }}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-[clamp(6px,2cqh,12px)]">
          <span
            className="flex items-center gap-1.5 text-meta font-extrabold text-mint"
            style={enter(0)}
          >
            <Check size={13} />
            {verb}
          </span>

          <span
            className="truncate text-[clamp(18px,4cqw,30px)] font-extrabold leading-[1.1]"
            style={enter(1)}
          >
            How was {item.title}?
          </span>

          <div className="flex items-center gap-3" style={enter(2)}>
            <div ref={stars} role="group" aria-label={`Rate ${item.title}`}>
              <StarPicker
                value={item.rating}
                onHover={setPeek}
                onPick={onDone}
                size={34}
                box="h-11"
              />
            </div>
            <span aria-live="polite" className="min-w-[90px] text-meta font-bold text-white/75">
              {/* a half star means the same as the whole one above it */}
              {HINT[Math.ceil(peek || item.rating)] ?? HINT[0]}
            </span>
          </div>

          <div className="mt-[clamp(2px,1.4cqh,8px)] flex flex-wrap items-center gap-2" style={enter(3)}>
            <button
              type="button"
              onClick={onBack}
              title="Keep it in progress"
              className={`no-drag ${GHOST} flex items-center gap-1 pl-3`}
            >
              <ChevronLeft size={14} />
              Back
            </button>
            <button type="button" onClick={() => onDone(null)} className={`no-drag ${QUIET}`}>
              Skip rating
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
