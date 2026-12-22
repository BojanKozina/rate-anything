import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from '@/components/icons';

const BTN =
  'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control border px-[18px] text-[14px] font-bold transition-[background-color,border-color,color,scale] active:scale-97 disabled:cursor-not-allowed disabled:opacity-45';
export const EDGE = `${BTN} border-ink/20 not-disabled:hover:border-ink/50`;
export const CORAL = `${BTN} border-coral bg-coral text-ink-inverse not-disabled:hover:border-coral-hover not-disabled:hover:bg-coral-hover`;
export const HEAD = 'text-[26px] font-bold leading-[1.25] tracking-[-0.015em]';
export const DROP =
  'absolute top-[46px] z-50 flex min-w-52.5 flex-col rounded-card bg-[#272122] p-[5px] shadow-panel motion-safe:animate-[pop_.18s_ease-out]';

/** Clamps text and offers to open it where it stands. Measured rather than counted:
 *  only the element knows whether it overflowed at this width. */
export function Expandable({
  lines,
  className,
  children
}: {
  lines: number;
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Sticky: open, the clamp is gone and the element fits by definition, and a plain
    // reading would take away the control that closes it again.
    const check = () => setOver(was => was || el.scrollHeight > el.clientHeight + 1);
    check();
    // A narrower column turns four lines into nine, so re-measure when the width moves
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <>
      <div
        ref={box}
        className={className}
        // Inline rather than line-clamp-N: the count is a prop, and Tailwind only
        // emits the classes it can read as literals in the source.
        style={
          open
            ? undefined
            : {
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: String(lines),
                overflow: 'hidden'
              }
        }
      >
        {children}
      </div>

      {over && (
        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          aria-expanded={open}
          className="flex cursor-pointer items-center justify-center gap-1 pt-1.5 text-[14px] font-bold text-ink/62 hover:text-ink"
        >
          {open ? 'Show less' : 'Show more'}
          <ChevronDown size={13} className={open ? 'rotate-180' : ''} />
        </button>
      )}
    </>
  );
}

