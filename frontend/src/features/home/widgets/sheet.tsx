/**
 * Where widgets come from: the coral plus, the peek it opens, and the sheet of every
 * widget not on the home yet.
 *
 * Split out of WidgetGrid because none of it is the grid. It knows two things about
 * the grid — which widgets are missing, and that a press on a card may become a drag —
 * and says both through props.
 */
import { useDialog } from '@/components/overlay';
import { Close } from '@/components/icons';
import { Body, IGNORE } from './body';
import { AGE_DEFAULT, DEF_SIZE, DESC, NAMES, sizeOptions } from './layout';
import type { Kind } from './layout';
import type { WidgetBody } from './widgets';

type Ctx = React.ComponentProps<typeof WidgetBody>['ctx'];

// =========================================================== the add button + peek

/**
 * The coral plus, and the panel it opens.
 *
 * Click, not hover: a panel that appeared whenever the pointer crossed the bottom of
 * the screen kept ambushing people on the way to the dock. The plus toggles the peek;
 * the peek itself opens the full sheet.
 */
export function AddButton({
  peek,
  onPeek,
  missing,
  onOpen
}: {
  peek: boolean;
  onPeek: (v: boolean) => void;
  missing: Kind[];
  onOpen: () => void;
}) {
  return (
    <div
      data-edit-chrome
      className="pointer-events-none fixed bottom-0 left-1/2 z-40 flex h-60 w-105 max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col items-center justify-end">
      <button
        type="button"
        tabIndex={peek ? 0 : -1}
        inert={!peek}
        onClick={onOpen}
        className="pointer-events-auto absolute inset-x-0 bottom-0 flex h-37.5 cursor-pointer flex-col gap-3 rounded-t-[22px] border border-b-0 border-white/14 bg-raised px-5 pb-5 pt-4.5 text-left shadow-[0_-20px_50px_rgba(0,0,0,.55)] transition-transform duration-[320ms] ease-[cubic-bezier(.2,.8,.2,1)]"
        style={{ transform: `translateY(${peek ? '0' : '101%'})` }}
      >
        <span className="flex items-baseline gap-2.5">
          <span className="text-lead font-extrabold">Add more widgets</span>
          <span className="text-[12px] text-white/55">{missing.length} not on your home</span>
          <span className="flex-1" />
          <span className="whitespace-nowrap text-[12px] font-bold text-coral-soft">Browse all ↑</span>
        </span>
        <span className="flex flex-wrap gap-1.5">
          {missing.slice(0, 4).map(k => (
            <span
              key={k}
              className="flex h-6.5 items-center whitespace-nowrap rounded-control border border-white/10 bg-white/7 px-2.5 text-[12px] font-bold"
            >
              {NAMES[k]}
            </span>
          ))}
          {missing.length > 4 && (
            <span className="flex h-6.5 items-center rounded-control border border-white/10 bg-white/7 px-2.5 text-[12px] font-bold">
              +{missing.length - 4} more
            </span>
          )}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onPeek(!peek)}
        aria-expanded={peek}
        aria-label={peek ? 'Hide widget list' : 'Add widgets'}
        title="Add widgets"
        className="pointer-events-auto absolute left-[calc(50%-30px)] flex h-15 w-15 cursor-pointer items-center justify-center rounded-full bg-coral text-ink-inverse shadow-[0_14px_34px_rgba(255,113,113,.35)] transition-[bottom,transform] duration-[320ms] ease-[cubic-bezier(.2,.8,.2,1)]"
        /* Clear of the panel, not sunk into it: the panel is 150px tall, so the plus
           has to start above that or the two overlap. */
        style={{ bottom: peek ? 164 : 28, transform: `rotate(${peek ? 45 : 0}deg)` }}
      >
        {/* an SVG, not a "+" glyph: text plus signs do not sit on the optical centre */}
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden>
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </div>
  );
}

// ================================================================= the add sheet

/** The six-dot grip that marks a thing you can pick up. */
const GripIcon = () => (
  <svg width="9" height="13" viewBox="0 0 9 13" fill="currentColor" aria-hidden>
    {[0, 1, 2].map(r =>
      [0, 1].map(c => <circle key={`${r}${c}`} cx={1.5 + c * 6} cy={1.5 + r * 5} r="1.5" />)
    )}
  </svg>
);

export function AddSheet({
  open,
  missing,
  picks,
  onPick,
  onAdd,
  onLift,
  dragging,
  onClose,
  ctx
}: {
  open: boolean;
  missing: Kind[];
  picks: Partial<Record<Kind, [number, number]>>;
  onPick: (kind: Kind, size: [number, number]) => void;
  onAdd: (kind: Kind) => void;
  onLift: (kind: Kind, size: [number, number], e: React.PointerEvent, box: DOMRect) => void;
  dragging: Kind | null;
  onClose: () => void;
  ctx: Ctx;
}) {
  const panel = useDialog(open, onClose);
  // out of the way while a card is being dragged out of it, but still open: a cancel
  // puts it straight back rather than making the user reopen it
  const down = !open || !!dragging;

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Add widgets"
      // inert rather than aria-hidden: the panel stays mounted so it can slide, and a
      // focusable ✕ inside an aria-hidden subtree is both an ARIA violation and a
      // place the keyboard can land with nothing on screen. inert covers both.
      inert={down}
      className="fixed inset-x-0 bottom-0 z-50 min-h-100 max-h-[85vh] rounded-t-[24px] border-t border-white/12 bg-[#161214] shadow-[0_-30px_60px_rgba(0,0,0,.55)] transition-transform duration-[340ms] ease-[cubic-bezier(.2,.8,.2,1)]"
      style={{ transform: `translateY(${!open ? '100%' : dragging ? '105%' : '0'})` }}
    >
      <div className="mx-auto flex h-full max-w-[1320px] flex-col gap-3.5 px-[clamp(20px,4vw,48px)] pb-6 pt-2.5">
        <span aria-hidden className="h-1.25 w-11 self-center rounded-full bg-white/20" />
        <div className="flex items-center gap-3.5">
          <span className="text-title font-extrabold">Add widgets</span>
          <span className="text-meta text-white/55">{missing.length} not on your home</span>
          <span className="flex-1" />
          {!!missing.length && (
            <span className="flex items-center gap-2 text-meta text-white/60">
              <GripIcon />
              Drag a widget onto your home
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/8 hover:bg-white/16"
          >
            <Close size={14} />
          </button>
        </div>

        {!open ? null : !missing.length ? (
          <div className="flex flex-1 items-center justify-center text-body text-white/60">
            Every widget is already on your home. Remove one to bring it back here.
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 gap-4.5 overflow-x-auto overflow-y-hidden pb-2.5 scrollbar-thin">
            {missing.map(kind => {
              const sizes = sizeOptions(kind);
              const [pw, ph] = picks[kind] ?? DEF_SIZE[kind];
              return (
                <div
                  key={kind}
                  role="button"
                  tabIndex={0}
                  aria-label={`${NAMES[kind]}, ${pw} by ${ph}. Drag onto your home, or press Enter to add it`}
                  // the whole card is the handle — there is no Add button any more
                  onPointerDown={e => {
                    const box = e.currentTarget.querySelector('[data-preview]')?.getBoundingClientRect();
                    if (box) onLift(kind, [pw, ph], e, box);
                  }}
                  onKeyDown={e => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    onAdd(kind);
                  }}
                  style={{ opacity: dragging === kind ? 0.3 : 1 }}
                  className="flex w-75 shrink-0 cursor-grab touch-none select-none flex-col gap-2.5 rounded-panel outline-offset-4 transition-transform duration-[220ms] hover:-translate-y-[5px] focus-visible:-translate-y-[5px]"
                >
                  {/* the real widget at half scale, so the card cannot drift from it */}
                  <div
                    data-preview
                    className="relative h-44 shrink-0 overflow-hidden rounded-panel shadow-[0_14px_30px_rgba(0,0,0,.35)] ring-1 ring-white/8"
                  >
                    <div
                      aria-hidden
                      className="pointer-events-none absolute left-0 top-0 h-88 w-150 origin-top-left scale-50"
                    >
                      <Body
                        kind={kind}
                        ctx={ctx}
                        media="all"
                        age={AGE_DEFAULT}
                        w={8}
                        h={2}
                        onMedia={IGNORE}
                        onAge={IGNORE}
                      />
                    </div>
                    <span className="absolute bottom-2 right-2 flex h-6 items-center gap-1.5 rounded-control border border-white/14 bg-[rgba(10,8,10,.78)] px-2 text-micro font-bold">
                      <GripIcon />
                      Drag
                    </span>
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-body font-extrabold">{NAMES[kind]}</span>
                    <span className="shrink-0 text-[12px] font-semibold tabular-nums text-white/50">
                      {pw}×{ph}
                    </span>
                  </div>

                  <div role="radiogroup" aria-label={`${NAMES[kind]} size`} className="flex gap-1">
                    {sizes.map(([sw, sh, label]) => {
                      const on = sw === pw && sh === ph;
                      return (
                        <button
                          key={`${sw}x${sh}`}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          title={label}
                          // picking a size is not the start of a drag
                          onPointerDown={e => e.stopPropagation()}
                          onClick={() => onPick(kind, [sw, sh])}
                          className={`h-7 flex-1 cursor-pointer rounded-control text-micro font-extrabold tabular-nums ${
                            on ? 'bg-white text-[#111]' : 'bg-white/8 hover:bg-white/14'
                          }`}
                        >
                          {sw}×{sh}
                        </button>
                      );
                    })}
                  </div>

                  <span className="text-pretty text-[12px] leading-snug text-white/70">{DESC[kind]}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
