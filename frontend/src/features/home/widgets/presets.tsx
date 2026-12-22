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
  continue: '#FF7171', year: '#B57BFF', friends: '#8FD9B6', taste: '#D2AEFF', ratings: '#F5C451',
  streak: '#FF8A3D', favs: '#FF9AA2', otd: '#9CC3FF', nudge: '#E3C7A0', spin: '#5B9BFF',
  hot: '#FF9A9A', because: '#BFF0D2', twin: '#A8E6FF', qrate: '#F5C451',
  tvport: '#5a463d', bingo: '#7BDCA0'
};

/** The layout at a glance: one coloured block per widget on a twelve-column grid. */
function Thumb({ rows }: { rows: Rows }) {
  const tall = rows.reduce((m, [, , y, , h]) => Math.max(m, y + h), 0);
  return (
    <span
      aria-hidden="true"
      className="grid h-16 w-full gap-[3px]"
      style={{
        gridTemplateColumns: 'repeat(12, 1fr)',
        // the preset's own height, so a two-row layout shows as two fat bands and a
        // four-row one as four thin ones. A fixed row count would make them all alike.
        gridTemplateRows: `repeat(${tall}, 1fr)`
      }}
    >
      {rows.map(([kind, x, y, w, h]) => (
        <span
          key={kind}
          // the colour mixed well down into the surface: recognisable, never loud;
          // it comes up on hover and on the preset you are on
          className="rounded-[2px] opacity-55 transition-opacity group-hover:opacity-80 group-aria-pressed:opacity-90"
          style={{
            gridColumn: `${x + 1} / span ${w}`,
            gridRow: `${y + 1} / span ${h}`,
            background: `color-mix(in oklab, ${KCOLOR[kind]} 55%, var(--color-raised))`
          }}
        />
      ))}
    </span>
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
    <div
      role="group"
      aria-label="Layout presets"
      // no-drag: the row sits inside edit mode, where a press on anything that is not
      // a tile would otherwise be read as the start of a drag
      className="no-drag mb-6"
    >
      <h3 className="mb-2.5 text-meta font-bold text-white/70">Start from a preset</h3>
      <div className="grid grid-cols-5 gap-3">
        {LAYOUTS.map(([name, desc, rows]) => {
          const next = presetLayout(rows);
          const on = samePlaces(layout, next);
          return (
            <button
              key={name}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(name, next)}
              className={`group flex min-w-0 cursor-pointer flex-col gap-2.5 rounded-card border p-2.5 text-left transition-colors ${
                on ? 'border-coral/60 bg-white/4' : 'border-transparent bg-white/3 hover:bg-white/6'
              }`}
            >
              <Thumb rows={rows} />
              <span className="flex flex-col gap-1">
                <span className="text-meta font-bold">
                  {name}
                  {/* the tick is the only thing that says "this is what you are on" to
                      someone who cannot tell the coral border from the white one */}
                  {on && <span className="text-coral"> ✓</span>}
                </span>
                <span className="text-micro leading-snug text-white/65">{desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
