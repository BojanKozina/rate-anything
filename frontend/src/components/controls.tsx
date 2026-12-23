import { useState } from 'react';
import { closeOnFocusOut, useMenu } from '@/components/overlay';
import { Check, ChevronDown } from '@/components/icons';

export type Option = { value: string; label: string; count?: number };

export const PILL =
  'cursor-pointer rounded-control border border-white/20 bg-white/6 px-4 py-1.5  text-meta font-semibold text-white/80 hover:bg-white/12 hover:text-white';
/** One decision, three call sites: a filter control shows it is narrowing the list by
 *  taking a coral edge. Coral comes off the token so a palette change reaches it. */
export const activeEdge = (on: boolean) => ({
  borderColor: on ? 'color-mix(in oklab, var(--color-coral) 70%, transparent)' : 'rgba(255,255,255,.16)'
});

/**
 * The pill every action in the app is made of: one height, one radius, one weight.
 *
 * Here rather than beside the widgets because the home tiles, the rating step and
 * the profile all wear the same buttons, and a second set of nearly-identical
 * values is how two of them end up disagreeing.
 */
export const BTN =
  'h-9 shrink-0 cursor-pointer rounded-control px-4 text-meta font-bold whitespace-nowrap transition-colors';
/** The one real action in view. */
export const SOLID = `${BTN} bg-white text-[#111] hover:bg-[#FFE3E3]`;
/** The one real action when it is also a commitment: adding a friend, saving. */
export const CORAL = `${BTN} bg-coral text-ink-inverse hover:bg-coral-hover`;
/** Everything beside it. */
export const GHOST = `${BTN} border border-white/20 hover:border-coral`;
/** A way out that should not look like a choice: no border until you reach for it. */
export const QUIET = `${BTN} text-white/70 hover:bg-white/8 hover:text-white`;
/** A round button that holds only an icon: settings, carousel arrows, close. */
export const ICON =
  'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/20 text-white/75 transition-colors hover:border-coral hover:text-white';
/** The Undo inside a toast: the same size everywhere, coral so it reads as the way back. */
export const UNDO =
  'shrink-0 cursor-pointer font-bold underline underline-offset-4 decoration-ground/40 hover:decoration-ground';
/** Every toast in the app: a light slab, centred at the bottom where nothing else lives. */
export const TOAST =
  'fixed inset-x-0 bottom-7 z-[150] mx-auto flex w-fit max-w-[min(560px,calc(100vw-48px))] items-center gap-[18px] rounded-[9px] bg-ink px-5 py-3 text-[15px] font-bold text-[#151213] shadow-lifted motion-safe:animate-[toast_.4s_cubic-bezier(.22,.9,.24,1)_both]';
/** Offered but not yet possible, and saying so rather than failing quietly. */
export const DEAD = `${BTN} cursor-not-allowed bg-white/10 text-white/45`;

/**
 * A cover, or the title in its place.
 *
 * Every list of things in the app is a list of covers, and a catalog row can reach
 * the client without one — so the fallback is part of the component rather than
 * something each caller remembers to write.
 */
const GR_SMALL_RE = /(\/books\/\d+)m\//i;

function upgradeCoverSrc(src: string | null): string | null {
  if (!src || /nophoto/i.test(src)) return src;
  return GR_SMALL_RE.test(src) ? src.replace(GR_SMALL_RE, '$1l/') : src;
}

export function Cover({
  src,
  alt,
  className = '',
  style
}: {
  src: string | null;
  alt: string;
  className?: string;
  /** For sizes a class cannot express, such as the bloom's `min(46cqh, 176px)`. */
  style?: React.CSSProperties;
}) {
  // a cover that fails to load (a dead link, a slow image host) falls back to the title
  // card instead of the browser's broken-image icon
  const [fallbackFor, setFallbackFor] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const upgraded = upgradeCoverSrc(src);
  const activeSrc = upgraded && fallbackFor !== upgraded ? upgraded : src;

  const handleError = () => {
    if (upgraded && upgraded !== src && activeSrc === upgraded) {
      setFallbackFor(upgraded);
      return;
    }
    setFailed(activeSrc);
  };

  return activeSrc && failed !== activeSrc ? (
    <img
      src={activeSrc}
      alt=""
      loading="lazy"
      onError={handleError}
      // dead Goodreads links answer with a 1px placeholder instead of an error
      onLoad={e => { if (e.currentTarget.naturalWidth < 10) handleError(); }}
      style={style}
      className={`bg-white/8 object-cover ${className}`}
    />
  ) : (
    <span style={style} className={`flex items-end bg-white/8 p-1.5 ${className}`}>
      <span className="line-clamp-3 text-[9px] font-bold leading-tight text-white/60">{alt}</span>
    </span>
  );
}

export const DASHED =
  'rounded-panel border-[1.5px] border-dashed border-white/14 px-5 py-[22px] text-center text-body text-white/55';

/** The panel every dropdown drops. Position and width stay at the call site, because
 *  they are the only parts that genuinely differ: the shelf card opens upward in a
 *  pill, the filters and the status button downward under a wide trigger. */
export const MENU =
  'absolute z-50 flex flex-col gap-0.5 rounded-control border border-white/12 bg-raised p-1 shadow-panel';
const ROW =
  'flex h-9 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 text-meta font-semibold hover:bg-white/8';

/** The one busy indicator. `label` is what a screen reader hears, so it names what is
 *  actually busy rather than saying "loading" everywhere. */
export const Spinner = ({ label }: { label: string }) => (
  <span
    role="status"
    aria-label={label}
    className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-white/20 border-t-coral"
  />
);

/**
 * The blocky filter dropdown: a muted name, the current value, a chevron, and a
 * menu that carries counts. Shared by the library backlog and the review filters
 * so the two can never drift apart.
 *
 * `openId` keeps one menu open at a time across a row of these. Closing on
 * focusout rather than a full-screen catcher means moving between two triggers
 * costs one click, not two.
 */
export function Picker({
  name,
  value,
  options,
  active,
  openId,
  setOpenId,
  onPick,
  wide
}: {
  name: string;
  value: string;
  options: Option[];
  /** a longer trigger, for a row where the picker shares space with a search */
  wide?: boolean;
  active: boolean;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  onPick: (v: string) => void;
}) {
  const open = openId === name;
  const current = options.find(o => o.value === value);
  const { trigger, menu, onKeyDown } = useMenu(open, () => setOpenId(null));

  return (
    <div
      className="relative"
      onBlur={closeOnFocusOut(() => open && setOpenId(null))}
    >
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpenId(open ? null : name)}
        className={`flex h-10 ${wide ? 'w-full' : 'min-w-45'} cursor-pointer items-center gap-2 rounded-control border bg-panel/85 px-3.5 text-meta transition-colors hover:bg-raised`}
        style={activeEdge(active)}
      >
        <span className="font-semibold text-white/55">{name}</span>
        <span className="mr-auto font-bold">{current?.label ?? value}</span>
        <ChevronDown className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div ref={menu} role="menu" aria-label={name} onKeyDown={onKeyDown} className={`${MENU} left-0 top-11 min-w-full`}>
          {options.map(o => {
            const on = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="menuitemradio"
                data-current={on}
                aria-checked={on}
                onClick={() => {
                  onPick(o.value);
                  setOpenId(null);
                }}
                className={`${ROW} ${on ? 'bg-white/8' : ''}`}
              >
                <span className="mr-auto">{o.label}</span>
                {o.count !== undefined && <span className="text-ink-faint">{o.count}</span>}
                {on && <Check className="text-coral" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** The small outlined buttons on rows and covers. */
export const SMALL = 'h-8.5 cursor-pointer rounded-control border border-ink/20 px-3.5 text-[13px] font-bold whitespace-nowrap transition-colors hover:border-ink/50';

export const LINK = 'cursor-pointer text-[14px] font-bold text-ink/72 transition-colors hover:text-ink';
