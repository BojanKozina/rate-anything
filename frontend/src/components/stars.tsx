import { useState } from 'react';
import { Star } from './icons';

/** Ratings move in halves. A star is drawn empty, then the gold one is laid over it
 *  and clipped to however much of it was earned — 0, half or whole. */
export function StarFill({ fraction, size, solid }: { fraction: number; size: number; solid?: boolean }) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <Star size={size} on={solid} className={solid ? 'text-ink/20' : 'text-white/40'} />
      {fraction > 0 && (
        <span
          className="absolute inset-y-0 left-0 overflow-hidden"
          style={{ width: `${fraction * 100}%` }}
        >
          <Star size={size} on className="text-gold" />
        </span>
      )}
    </span>
  );
}

/** How much of star `i` (1-based) a rating of `value` fills: 1, 0.5 or 0. */
export const starFill = (value: number, i: number) => Math.min(Math.max(value - i + 1, 0), 1);

/** Read-only. `n` of 0 means nobody has rated it, which is not the same as a 0.5. */
export function Stars({ n, size = 13, none, plain }: { n: number; size?: number; none?: string; /** In the colour of the words around it, earned stars only. */ plain?: boolean }) {
  if (!n) return none ? <span className="text-micro text-white/55">{none}</span> : null;
  return (
    <span role="img" className="flex items-center gap-px" aria-label={`${n} out of 5`}>
      {plain
        ? `${'★'.repeat(Math.floor(n))}${n % 1 ? '½' : ''}`
        : [1, 2, 3, 4, 5].map(i => <StarFill key={i} fraction={starFill(n, i)} size={size} />)}
    </span>
  );
}

/** Each star is two buttons, its left half and its right half, so 3.5 can be reached
 *  with a mouse and with a keyboard alike. Picking the value already set clears it.
 *
 *  shortcut: a half target is narrower than the 24px of SC 2.5.8 — unavoidable for a
 *  half-star control at these sizes, and the same exception the card rating already
 *  took. Upgrade by offering a number input alongside if anyone asks for one. */
export function StarPicker({
  value,
  onPick,
  onHover,
  size = 20,
  gap = 2,
  box,
  disabled,
  label = 'Rating'
}: {
  value: number;
  onPick: (n: number) => void;
  /** What the pointer or the keyboard is currently over, 0 for nothing. */
  onHover?: (n: number) => void;
  gap?: number;
  size?: number;
  /** Extra height/padding for the hit area; the width always follows `size`. */
  box?: string;
  disabled?: boolean;
  label?: string;
}) {
  const [hover, setHover] = useState(0);
  const lit = disabled ? value : hover || value;
  const peek = (n: number) => {
    setHover(n);
    onHover?.(n);
  };

  // one tab stop for the whole row; arrows move within it, as a radio group does
  const active = value || 1;
  const onKey = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    const cur = Number((e.target as HTMLElement).dataset.n) || active;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp' ? Math.min(5, cur + 0.5)
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? Math.max(0.5, cur - 0.5)
      : e.key === 'Home' ? 0.5
      : e.key === 'End' ? 5
      : null;
    if (next === null) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-n="${next}"]`)?.focus();
    peek(next);
  };

  return (
    <span role="radiogroup" aria-label={label} className="flex items-center" style={{ gap }} onMouseLeave={() => peek(0)} onKeyDown={onKey}>
      {[1, 2, 3, 4, 5].map(i => (
        <span
          key={i}
          className="group/star relative inline-flex"
          style={{ width: size, height: size }}
        >
          <span className="flex transition-transform duration-100 motion-safe:group-hover/star:scale-115">
            <StarFill fraction={starFill(lit, i)} size={size} solid />
          </span>
          {[i - 0.5, i].map(n => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={n === value}
              aria-description={n === value ? 'Press again to clear' : undefined}
              disabled={disabled}
              aria-label={`Rate ${n} of 5`}
              data-n={n}
              tabIndex={n === active ? 0 : -1}
              onMouseEnter={() => peek(n)}
              onClick={() => onPick(n)}
              className={`absolute top-1/2 w-1/2 min-w-[12px] -translate-y-1/2 not-disabled:cursor-pointer disabled:cursor-not-allowed ${
                n === i ? 'right-0' : 'left-0'
              } ${box ?? 'min-h-6 h-full'}`}
            />
          ))}
        </span>
      ))}
    </span>
  );
}
