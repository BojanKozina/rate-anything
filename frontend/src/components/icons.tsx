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

/** The empty-state marks for the four newest widgets. Stroked, to match the set. */
export const Flame = ({ size = 15, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <g transform="translate(0 3.25)">
    <path d="M12 2c1 3.5 4.5 5 4.5 9a4.5 4.5 0 0 1-9 0c0-1.5.5-2.5 1-3.5.5 1 1 1.5 2 1.5 0-3-.5-5 1.5-7Z" />
    </g>
  </svg>
);

export const People = ({ size = 15, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <g transform="translate(0 .5)">
    <path d="M16 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 17.5V19" />
    <circle cx="10" cy="7.5" r="3.5" />
    <path d="M20 19v-1.5a3.5 3.5 0 0 0-2.6-3.4M15.5 4.2a3.5 3.5 0 0 1 0 6.6" />
    </g>
  </svg>
);

export const Lock = ({ size = 13, className }: P) => (
  <svg {...stroke(size, className)}>
    <rect x="4" y="10.5" width="16" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </svg>
);

export const Plus = ({ size = 16, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.4}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const UserPlus = ({ size = 17, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <g transform="translate(-.5 -.5)">
    <circle cx="10" cy="8" r="4" />
    <path d="M3 21c1.2-3.6 3.8-5.5 7-5.5s5.8 1.9 7 5.5M19 8v6M16 11h6" />
    </g>
  </svg>
);

export const Share = ({ size = 17, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <path d="M12 15V3M7 8l5-5 5 5" />
    <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </svg>
);

/** The three-dot share graph, for a hand-off to the system share sheet. */
export const ShareVia = ({ size = 15, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <circle cx="18" cy="5" r="2.5" />
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="18" cy="19" r="2.5" />
    <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
  </svg>
);

export const Camera = ({ size = 16, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3.5" />
  </svg>
);

export const Upload = ({ size = 16, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
  </svg>
);

export const Trash = ({ size = 16, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
  </svg>
);

/** A request still waiting on the other person. */
export const Clock = ({ size = 15, className }: P) => (
  <svg {...stroke(size, className)} strokeWidth={2.2}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l4 2" />
  </svg>
);

export const Pen = ({ size = 22, className }: P) => (
  <svg {...stroke(size, className)}>
    <g transform="translate(.5 -.5)">
    <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />
    </g>
  </svg>
);

/** Three shelves, for the shelves tab's empty state. */
export const Shelves = ({ size = 22, className }: P) => (
  <svg {...stroke(size, className)}>
    <path d="M4 5h16M4 12h16M4 19h16" />
  </svg>
);

export const Gear = ({ size = 16, className }: P) => (
  <svg {...stroke(size, className)}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.2 14.4a1.6 1.6 0 0 0 .32 1.76l.06.06a1.9 1.9 0 1 1-2.7 2.7l-.05-.06a1.6 1.6 0 0 0-2.72 1.13v.17a1.9 1.9 0 1 1-3.8 0v-.09a1.6 1.6 0 0 0-2.78-1.07l-.06.06a1.9 1.9 0 1 1-2.7-2.7l.06-.06a1.6 1.6 0 0 0-1.13-2.72h-.17a1.9 1.9 0 1 1 0-3.8h.09a1.6 1.6 0 0 0 1.07-2.78l-.06-.06a1.9 1.9 0 1 1 2.7-2.7l.06.06a1.6 1.6 0 0 0 2.72-1.13V3.1a1.9 1.9 0 1 1 3.8 0v.09a1.6 1.6 0 0 0 2.78 1.07l.06-.06a1.9 1.9 0 1 1 2.7 2.7l-.06.06a1.6 1.6 0 0 0 1.13 2.72h.17a1.9 1.9 0 1 1 0 3.8h-.09a1.6 1.6 0 0 0-1.47.92Z" />
  </svg>
);

export const Tv = ({ size = 16, className, style }: P) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinejoin="round"
    strokeLinecap="round"
    aria-hidden
    className={className}
    style={style}
  >
    <rect x="1.5" y="4.5" width="13" height="9" rx="2" />
    <path d="M5.5 1.5 8 4.5l2.5-3" />
  </svg>
);
