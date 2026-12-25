import { useLayoutEffect, useRef } from 'react';

/** A row of choices with one block that slides to the picked one. */
export function Seg<T extends string>({ label, value, options, onPick }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onPick: (v: T) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!thumb.current) return;
    if (!on) { thumb.current.style.width = '0'; return; }
    thumb.current.style.width = `${on.offsetWidth}px`;
    thumb.current.style.transform = `translateX(${on.offsetLeft}px)`;
  }, [value, options]);

  return (
    <div ref={row} role="group" aria-label={label} className="relative flex shrink-0 rounded-card bg-sunk p-1">
      <span
        ref={thumb}
        aria-hidden
        className="absolute left-0 top-1 h-[34px] rounded-md bg-[#332c2e] motion-safe:transition-[transform,width] motion-safe:duration-[420ms] motion-safe:ease-[cubic-bezier(.22,.9,.24,1)]"
      />
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onPick(v)}
          className={`relative h-[34px] cursor-pointer whitespace-nowrap rounded-md px-4 text-[14px] font-bold transition-colors ${
            v === value ? 'text-ink' : 'text-ink/60 hover:text-ink'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
