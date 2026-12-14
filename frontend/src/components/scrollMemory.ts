import { useLayoutEffect, useRef } from 'react';

/**
 * Where each scrolling box was left, by whatever the caller calls it.
 *
 * Module scope, not a ref: the component holding the box is unmounted and rebuilt
 * when you navigate away and back, which is the whole reason the position is gone.
 * Keyed by name rather than by history entry — the back arrow on a details page
 * navigates rather than popping, so the entry it lands on is a brand new one.
 */
const tops = new Map<string, number>();

/**
 * How many positions to keep.
 *
 * Keyed by path, so every title opened adds one and nothing ever takes it away. The
 * oldest goes first: Map keeps insertion order, and a position from two hundred pages
 * ago is not one anybody is going back to.
 */
const KEEP = 100;

const remember = (key: string, top: number) => {
  tops.delete(key); // re-insert, so touching a key makes it the newest again
  tops.set(key, top);
  if (tops.size > KEEP) tops.delete(tops.keys().next().value as string);
};

/** How long to keep trying to land on the old position. */
const SETTLE_MS = 600;

/**
 * Put a scroll container back where the user left it.
 *
 * Setting scrollTop once is not enough: a page that is still measuring itself — the
 * grid has not been handed its width yet, covers have not loaded — is a screen tall,
 * and the browser clamps whatever it is given to the height it has so far. So it
 * keeps asking until the page is long enough to answer, and gives up the moment the
 * user touches the wheel, because then they have said where they want to be.
 */
export function useScrollMemory<T extends HTMLElement>(key: string) {
  const box = useRef<T>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const to = tops.get(key) ?? 0;

    let frame = 0;
    let theirs = false;
    let settling = true;
    const give = () => {
      theirs = true;
      settling = false;
    };

    // Always set, 0 included: the box outlives the route, so a page with nothing
    // saved would otherwise open wherever the last page was left.
    el.scrollTop = to;
    const until = performance.now() + SETTLE_MS;
    const tick = () => {
      // Landed means equal, not "at least": a box still scrolled down from the
      // previous page is already past a smaller target.
      if (theirs || Math.abs(el.scrollTop - to) <= 1 || performance.now() > until) {
        settling = false;
        return;
      }
      el.scrollTop = to;
      frame = requestAnimationFrame(tick);
    };
    tick();
    el.addEventListener('wheel', give, { passive: true, once: true });
    el.addEventListener('pointerdown', give, { once: true });

    // Not while settling: a page still too short clamps the position, and saving
    // that clamp would overwrite the place being restored.
    const save = () => !settling && remember(key, el.scrollTop);
    el.addEventListener('scroll', save, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('wheel', give);
      el.removeEventListener('pointerdown', give);
      el.removeEventListener('scroll', save);
    };
  }, [key]);

  return box;
}
