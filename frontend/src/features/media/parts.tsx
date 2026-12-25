import { useEffect, useRef, useState } from 'react';
import { CoverTint } from '@/components/coverTint';
import { ChevronDown } from '@/components/icons';

const BTN =
  'inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control border px-[18px] text-[14px] font-bold transition-[background-color,border-color,color,scale] active:scale-97 disabled:cursor-not-allowed disabled:opacity-45';
export const EDGE = `${BTN} border-ink/20 not-disabled:hover:border-ink/50`;
export const CORAL = `${BTN} border-coral bg-coral text-ink-inverse not-disabled:hover:border-coral-hover not-disabled:hover:bg-coral-hover`;
export const HEAD = 'text-[26px] font-bold leading-[1.25] tracking-[-0.015em]';
export const DROP =
  'absolute top-[46px] z-50 flex min-w-52.5 flex-col rounded-card bg-overlay p-[5px] shadow-panel motion-safe:animate-[pop_.18s_ease-out]';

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

/** Long titles step down so four lines always fit beside the cover. */
export const titleSize = (n: number) => (n > 90 ? 32 : n > 44 ? 42 : n > 22 ? 62 : n > 14 ? 78 : 96);

export const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <dt className="capitalize text-ink/62">{label}</dt>
    <dd className="font-bold">{children}</dd>
  </>
);

export function Shell({ cover, onBack, dot, to, tint, className = '', children }: {
  cover?: string | null;
  onBack: () => void;
  /** The colour of the rail's accent dot. */
  dot: string;
  /** The band's colour when there is no cover to take one from. */
  tint?: string;
  className?: string;
  /** Where the rail actually goes, so it cannot promise a page it will not open. */
  to: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`md relative min-h-full bg-ground text-ink ${className}`}>
      <div aria-hidden className="absolute inset-x-0 top-0 h-[var(--band)] overflow-hidden">
        {tint && !cover ? <span className="absolute inset-0" style={{ background: tint }} /> : cover !== undefined && <CoverTint src={cover} />}
      </div>

      {/* The rail is pinned to the scroll viewport, which starts under the title bar and
          the top bar. A zero-height sticky wrapper keeps it out of the layout flow. */}
      <div className="sticky top-0 z-30 h-0">
        <button
          type="button"
          onClick={onBack}
          aria-label={`Back to ${to}`}
          className="group flex h-[calc(100vh-28px-var(--bar-h))] w-[var(--rail)] cursor-pointer flex-col items-center justify-between border-r border-ink/9 bg-[#171314] py-5.5 text-ink/80 transition-colors hover:bg-[#221c1d] hover:text-white"
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="transition-transform duration-300 motion-safe:group-hover:-translate-x-1">
            <path d="M20 12H5M11 5.5L4.5 12l6.500 6.500" />
          </svg>
          <b className="max-h-[calc(100%-64px)] rotate-180 truncate text-[14px] tracking-[.03em] [writing-mode:vertical-rl]">Back to {to}</b>
          <span className="h-2 w-2 rounded-[2px]" style={{ background: dot }} />
        </button>
      </div>

      <div className="relative ml-[var(--rail)]">
        <div className="mx-auto max-w-[1720px] px-[var(--px)] pb-22 pt-[var(--top)]">{children}</div>
      </div>
    </div>
  );
}
