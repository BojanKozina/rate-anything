/**
 * A widget's contents, as a picture of a widget rather than a widget.
 *
 * Its own file because three places draw one: the grid draws the real thing, the add
 * sheet draws a half-scale preview of each widget not yet placed, and the drag ghost
 * draws the one in your hand. Keeping the memo in one place is what stops a drag from
 * rebuilding all of them.
 */
import { memo } from 'react';
import { Tile } from './shell';
import { WidgetBody } from './widgets';
import { NAMES } from './layout';
import type { Kind, Media, Age, Patch } from './layout';
import { WidgetBoundary } from './boundary';

/**
 * One widget's contents, left alone unless something it actually shows has changed.
 *
 * Every time a dragged widget crosses into a new cell the whole grid re-renders, and
 * without this that rebuilt the body of every tile on the page plus all ten previews
 * in the open sheet — Activity alone is a year of squares. The callbacks take the
 * kind as an argument so the caller can hand down the same two functions every time
 * rather than a fresh pair of closures that defeat the comparison.
 */
export const Body = memo(function Body({
  kind,
  ctx,
  media,
  age,
  w,
  h,
  seed,
  dials,
  addon,
  onMedia,
  onAge,
  onPatch
}: {
  kind: Kind;
  ctx: React.ComponentProps<typeof WidgetBody>['ctx'];
  media: Media;
  age: Age;
  w: number;
  h: number;
  seed?: number;
  dials?: number[];
  addon?: string;
  onMedia: (kind: Kind, media: Media) => void;
  onAge: (kind: Kind, age: Age) => void;
  onPatch?: (kind: Kind, patch: Patch) => void;
}) {
  return (
    <Tile>
      <WidgetBoundary title={NAMES[kind]}>
      <WidgetBody
        kind={kind}
        ctx={ctx}
        media={media}
        onMedia={m => onMedia(kind, m)}
        age={age}
        onAge={a => onAge(kind, a)}
        w={w}
        h={h}
        savedSeed={seed}
        savedDials={dials}
        addon={addon}
        onPatch={onPatch ? p => onPatch(kind, p) : undefined}
      />
      </WidgetBoundary>
    </Tile>
  );
});

/** The ghost and the sheet's previews are pictures of a widget, not the widget. */
export const IGNORE = () => {};
