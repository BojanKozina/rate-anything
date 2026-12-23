/** The way back, on the left edge halfway down: a bar that grows when the pointer nears it. */
export function HiddenRail({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      aria-label={label}
      title={label}
      className="group fixed left-0 top-[calc(50%+14px+var(--bar-h)/2)] z-30 -mt-18.75 flex h-37.5 w-7.5 cursor-pointer items-center gap-[5px] text-ink/55 hover:text-ink"
    >
      <i aria-hidden className="h-15.5 w-0.75 rounded-r-[3px] bg-ink/30 transition-[height,background-color] duration-300 ease-out group-hover:h-30 group-hover:bg-coral motion-reduce:transition-none" />
      <b aria-hidden className="rotate-180 text-[13px] tracking-[.04em] [writing-mode:vertical-rl]">Back</b>
    </button>
  );
}
