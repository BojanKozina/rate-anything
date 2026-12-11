/**
 * Dragging a widget out of the add sheet and onto the grid.
 *
 * react-grid-layout owns every other drag on this page. It cannot own this one: the
 * widget does not exist yet, and v2's own drop pipeline is HTML5 drag-and-drop, whose
 * drag image is a static bitmap the browser hands you. So this is the one gesture
 * written by hand — and everything in it is aimed at being indistinguishable from the
 * grid's own: translate only, no tilt, no shrink, the same shadow and outline.
 *
 * Its own file because it is a self-contained gesture with four window listeners, a
 * measurement cache and three ways to cancel, and reading the grid's save debounce
 * around it is what made both hard to follow.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { bottom, dropCell, ghostSize, overGrid } from './layout';
import type { Kind, Widget } from './layout';

/** How far a press has to travel before it is a drag and not a click. */
const LIFT_SLOP = 6;

/**
 * The rail along the bottom that throws a dragged widget away.
 *
 * Measured from the resting height, never the open one: if the hit test grew with the
 * rail, the pointer sitting in the extra 20px would turn it on, which would turn it
 * off, forever.
 */
export const BIN_H = 64;

/**
 * The thing that actually scrolls.
 *
 * Not the window: the app puts its pages inside an overflow-y div, so scrolling the
 * window moves nothing at all. Walk up for the real scroller and fall back to the
 * window, in case that ever changes.
 */
export function scroller(from: HTMLElement | null): HTMLElement | null {
  for (let el = from; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

type Options = {
  /** The committed arrangement. Null while it loads, which is also "not draggable". */
  layout: Widget[] | null;
  width: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** The rail is shared with the grid's own drag, so the caller holds that flag. */
  onBinned: (over: boolean) => void;
  /** Released over a cell. The caller decides what placing one means. */
  onDrop: (kind: Kind, at: { x: number; y: number }, w: number, h: number) => void;
};

export function useDragIn({ layout, width, containerRef, onBinned, onDrop }: Options) {
  const [drag, setDrag] = useState<{ kind: Kind; w: number; h: number } | null>(null);
  const [slot, setSlot] = useState<{ x: number; y: number } | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  /**
   * The grid's box, measured only when it can have moved.
   *
   * Reading it on every pointermove forced a layout flush immediately after the
   * ghost's transform had been written — write, read, stall, sixty times a second.
   * It only moves when the grid's own height changes, which is when the incoming
   * tile lands in a new cell, or when the wheel scrolls the page.
   */
  const gridBox = useRef<DOMRect | null>(null);
  const measure = useCallback(() => {
    gridBox.current = containerRef.current?.getBoundingClientRect() ?? null;
  }, [containerRef]);
  // The live drag lives in a ref, not in state: it changes on every pointermove, and
  // the only things that have to re-render are the target cell and the bin.
  const arm = useRef<{
    kind: Kind; w: number; h: number;
    x0: number; y0: number;       // where the press landed, for the slop test
    rx: number; ry: number;       // grab point, as a fraction of the card's preview
    px: number; py: number;       // where the pointer is now
    lifted: boolean;
  } | null>(null);
  const cell = useRef<{ x: number; y: number } | null>(null);
  // The ghost only exists after React commits, which is a frame after the move that
  // lifted it. Without this it paints once at the window's top-left corner before the
  // next move puts it under the pointer.
  const reposition = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (drag) measure();
  }, [drag, slot, measure]);
  useLayoutEffect(() => {
    if (drag) reposition.current?.();
  }, [drag]);
  // A drag holds window listeners. Leaving the page mid-drag has to drop them, or they
  // outlive the grid and keep answering Escape for a drag that no longer exists.
  const endDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => endDrag.current?.(), []);

  const scrollBy = (by: number) => {
    const el = scroller(containerRef.current);
    if (el) el.scrollTop += by;
    else window.scrollBy(0, by);
  };

  const start = (kind: Kind, size: [number, number], e: React.PointerEvent, box: DOMRect) => {
    if (e.button !== 0 || !layout) return;
    // Two fingers on two cards call this twice. Without ending the first, its six
    // window listeners are unreachable for ever — `stop` only knows its own — and
    // while both run they share `arm` and scroll the page twice per wheel tick.
    endDrag.current?.();
    const [w, h] = size;
    arm.current = {
      kind, w, h,
      x0: e.clientX, y0: e.clientY,
      // proportional, so the ghost stays under the finger even though it is much
      // bigger than the half-scale preview the drag started from
      rx: (e.clientX - box.left) / box.width,
      ry: (e.clientY - box.top) / box.height,
      px: e.clientX, py: e.clientY,
      lifted: false
    };
    measure();
    reposition.current = () => {
      const a = arm.current;
      if (a) place(a.px, a.py);
    };

    const place = (px: number, py: number) => {
      const a = arm.current;
      if (!a?.lifted) return;
      const size = ghostSize(width, a.w, a.h);
      const left = px - a.rx * size.width;
      const top = py - a.ry * size.height;

      // Translate and nothing else. A tile being moved does not tilt and does not
      // shrink over the rail, and this is meant to be indistinguishable from one.
      if (ghost.current) ghost.current.style.transform = `translate(${left}px, ${top}px)`;

      const over = py > window.innerHeight - BIN_H;
      onBinned(over);

      // The container, not the grid element inside it. The grid is only as tall as the
      // tiles it holds, so aiming at the spare rows below the last one — which are the
      // container's padding — read as aiming at nothing. And on an empty home there is
      // no grid element to measure at all, which left nowhere to drop the first widget.
      const box = gridBox.current;
      const next =
        over || !box || !overGrid(px, py, box)
          ? null
          // bottom(layout) is the row just past the last tile, so "after everything"
          // is still a cell you can aim at — from the lower half of the bottom tile,
          // since there is no empty stretch under it any more.
          : dropCell(left - box.left, top - box.top, width, a.w, bottom(layout));

      // only when the cell actually changes: every change reflows the whole grid
      if ((next?.x ?? -1) !== (cell.current?.x ?? -1) || (next?.y ?? -1) !== (cell.current?.y ?? -1)) {
        cell.current = next;
        setSlot(next);
      }
    };

    const move = (ev: PointerEvent) => {
      const a = arm.current;
      if (!a) return;
      if (!a.lifted) {
        if (Math.hypot(ev.clientX - a.x0, ev.clientY - a.y0) < LIFT_SLOP) return;
        a.lifted = true;
        setDrag({ kind: a.kind, w: a.w, h: a.h });
      }
      a.px = ev.clientX;
      a.py = ev.clientY;
      place(ev.clientX, ev.clientY);
    };

    // The wheel is the only way the page moves during a drag. Dragging towards an edge
    // used to scroll by itself, which made the bottom of the page retreat from the
    // pointer; the spare rows are open the whole time instead, so there is nothing to
    // reach for that a wheel cannot get to.
    const wheel = (ev: WheelEvent) => {
      const a = arm.current;
      if (!a?.lifted) return;
      ev.preventDefault();
      scrollBy(ev.deltaY);
      measure();
      place(a.px, a.py);
    };

    const stop = () => {
      endDrag.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key, true);
      arm.current = null;
      cell.current = null;
      setDrag(null);
      setSlot(null);
      onBinned(false);
    };

    const up = (ev: PointerEvent) => {
      const a = arm.current;
      // Read the release itself rather than trusting the last move to describe it.
      // A quick flick onto the rail arrives as a pointerup with no pointermove in
      // the band — the browser does not have to send one, and does not when the
      // pointer crosses the bottom of the window — so the widget was placed at the
      // slot the pointer had already left and the rail never got its say.
      if (a?.lifted) place(ev.clientX, ev.clientY);
      const to = cell.current;
      if (a?.lifted && to) onDrop(a.kind, to, a.w, a.h);
      stop();
    };

    /** Put it back: the drag ended without a release anyone can place a widget on. */
    const cancel = () => {
      cell.current = null;
      stop();
    };

    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      // the drag owns Escape while it runs, or it would also close the sheet
      ev.stopImmediatePropagation();
      cancel();
    };

    endDrag.current = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key, true);
  };
  return { drag, slot, ghost, start };
}
