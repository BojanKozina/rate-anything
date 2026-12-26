/**
 * The row of starting layouts in edit mode.
 *
 * Its own file for the same reason the add sheet is: it is a self-contained thing that
 * only edit mode shows, and the grid has enough to read already.
 */
import { LAYOUTS, presetLayout, samePlaces } from './layout';
import type { Kind, Rows, Widget } from './layout';

/** One colour per widget, so a kind stays recognisable from preset to preset. */
const KCOLOR: Record<Kind, string> = {
  continue: 'coral', tvport: 'mint', streak: 'coral', year: 'games', taste: 'books', friends: 'mint',
  hot: 'movies', qrate: 'gold', spin: 'games', twin: 'mint', favs: 'coral', ratings: 'gold',
  because: 'movies', bingo: 'books', otd: 'books', nudge: 'movies', loose: 'coral', left: 'ink',
  soon: 'games', addsh: 'gold'
};

/** The layout at a glance: one coloured block per widget on a twelve-column grid. */
function Thumb({ rows }: { rows: Rows }) {
  const u = Math.min(9, 50 / Math.max(...rows.map(([, , y, , h]) => y + h)));
  return (
    <svg viewBox="0 0 74 50" aria-hidden className="h-11.25 w-16.5">
      {rows.map(([kind, x, y, w, h]) => (
        <rect key={kind} x={x * 6.2} y={y * u} width={w * 6.2 - 1.4} height={h * u - 1} rx={1.5} fill={`var(--color-${KCOLOR[kind]})`} />
      ))}
    </svg>
  );
}

export function Presets({
  layout,
  onPick
}: {
  layout: Widget[];
  onPick: (name: string, next: Widget[]) => void;
}) {
  return (
    <div role="group" aria-label="Layout presets" className="-ml-2 mr-3 flex gap-1">
      {LAYOUTS.map(([name, rows]) => {
        const next = presetLayout(rows);
        return (
          <button
            key={name}
            type="button"
            aria-pressed={samePlaces(layout, next)}
            onClick={() => onPick(name, next)}
            className="flex cursor-pointer flex-col items-center gap-1.75 rounded-card p-2 text-[13px] font-bold text-ink/70 transition-colors hover:bg-ink/5 hover:text-ink aria-pressed:bg-coral/20 aria-pressed:text-ink"
          >
            <Thumb rows={rows} />
            {name}
          </button>
        );
      })}
    </div>
  );
}
