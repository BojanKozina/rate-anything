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
  onPick
}: {
  name: string;
  value: string;
  options: Option[];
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
        className="flex h-10 min-w-45 cursor-pointer items-center gap-2 rounded-control border bg-panel/85 px-3.5 text-meta transition-colors hover:bg-raised"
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
