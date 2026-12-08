/** One drawn set at a single 2px stroke, replacing the ‹ › ✕ ✓ ★ glyphs the UI was
 *  borrowing from the system font — those shift with every font change and never
 *  match each other's weight. */

type P = { size?: number; className?: string; style?: React.CSSProperties };

const stroke = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true
});

export const ChevronLeft = ({ size = 18, className }: P) => (
  <svg {...stroke(size, className)}>
    <path d="M15 18l-6-6 6-6" />
  </svg>
);

export const ChevronRight = ({ size = 18, className }: P) => (
  <svg {...stroke(size, className)}>
    <path d="M9 18l6-6-6-6" />
  </svg>
);

export const ChevronDown = ({ size = 14, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.4}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

/** Filled, not stroked: the play badge is a solid triangle on a solid disc. Takes its
 *  colour from the text colour, so a caller sets it with a class like the rest. */
export const Play = ({ size = 14, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
    <path d="M8 5v14l11-7z" />
  </svg>
);

export const Check = ({ size = 14, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.6}>
    <path d="M4 12.5l5 5L20 6.5" />
  </svg>
);

export const Close = ({ size = 16, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

/** Rating marks. Filled and empty share one outline so a half-lit row keeps a
 *  single silhouette instead of two different stars. */
export const Heart = ({ size = 20, className, style, on }: P & { on?: boolean }) => (
  <svg
    width={size}
    height={size}
    style={style}
    viewBox="0 0 24 24"
    fill={on ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={2}
    strokeLinejoin="round"
    className={className}
    aria-hidden
  >
    <path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.6 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.6 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4z" />
  </svg>
);

export const Star = ({ size = 13, className, on }: P & { on?: boolean }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={on ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={on ? 0 : 1.6}
    className={className}
    aria-hidden
  >
    <path d="M12 2.6l2.9 5.88 6.49.95-4.7 4.58 1.11 6.46L12 17.42 6.2 20.47l1.11-6.46-4.7-4.58 6.49-.95L12 2.6z" />
  </svg>
);

/** Window controls for the custom title bar. Drawn so they share the stroke of
 *  everything else instead of borrowing an em-dash and a white square. */
export const WindowMinimise = ({ size = 12, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={1.6}>
    <path d="M5 12h14" />
  </svg>
);

export const WindowMaximise = ({ size = 12, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={1.6}>
    <rect x="5" y="5" width="14" height="14" rx="1.5" />
  </svg>
);

/** The maximise button's other half: the front pane plus the two edges of the one
 *  behind it, so at 12px the pair still reads as two windows rather than a smudge. */
export const WindowRestore = ({ size = 12, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={1.6}>
    <rect x="4" y="8" width="12" height="12" rx="1.5" />
    <path d="M8 8V5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H16" />
  </svg>
);

export const Lock = ({ size = 13, className }: P) => (
  <svg {...stroke(size, className)}>
    <rect x="4" y="10.5" width="16" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </svg>
);
