/**
 * The back rail, folded away: an 18px edge with a small tab until it is hovered or
 * focused, then 62px wide over the page (never pushing it). The label is written in
 * normal case and capitalised by CSS, so screen readers read words, not letters.
 */
export function HiddenRail({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      aria-label={label}
      className="group fixed bottom-0 left-0 top-[calc(28px+var(--bar-h))] z-50 w-4.5 cursor-pointer overflow-hidden border-r border-transparent text-white transition-[width,background-color,border-color] duration-360 ease-[cubic-bezier(.22,1,.36,1)] hover:w-15.5 hover:border-white/8 hover:bg-[#141012] focus-visible:w-15.5 focus-visible:border-white/8 focus-visible:bg-[#141012] focus-visible:shadow-[inset_-2px_0_0_#fff] focus-visible:outline-none motion-reduce:transition-none"
    >
      {/* folded: the tab and a tiny BACK */}
      <span aria-hidden className="absolute left-0 top-1/2 flex -translate-y-1/2 flex-col items-start gap-3 transition-opacity duration-160 ease-out group-hover:opacity-0 group-focus-visible:opacity-0">
        <span className="block h-14 w-0.75 rounded-r-[3px] bg-white/22" />
        <span className="ml-0.5 text-micro font-bold tracking-[.12em] text-white/55 [writing-mode:vertical-rl] [transform:rotate(180deg)]">BACK</span>
      </span>
      {/* open: arrow on top, the label down the middle */}
      <span aria-hidden className="absolute inset-y-0 left-0 flex w-15.5 -translate-x-3 flex-col items-center pt-5.5 opacity-0 transition-[opacity,transform] duration-360 ease-[cubic-bezier(.22,1,.36,1)] group-hover:delay-60 group-focus-visible:delay-60 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 motion-reduce:translate-x-0 motion-reduce:transition-none">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12H5M11 18l-6-6 6-6" />
        </svg>
        {/* the arrow sits at the top; the label is centred in the rail's full height */}
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="whitespace-nowrap text-[12px] font-extrabold uppercase tracking-[.1em] [writing-mode:vertical-rl] [transform:rotate(180deg)]">
            {label}
          </span>
        </span>
      </span>
    </button>
  );
}
