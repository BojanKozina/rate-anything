import { useEffect, useRef } from 'react';

/** Both hooks keep the close callback in a ref: callers pass inline arrows, and
 *  depending on one would re-run the effect — and re-steal focus — every render. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/**
 * Where a key press should land. Split out from the hook so the wrap-around is
 * testable without a DOM: `close` ends the menu, a number is the index to focus,
 * null means the key is not ours.
 */
export function menuTarget(key: string, i: number, n: number): number | 'close' | null {
  if (n === 0) return null;
  const wrap = (x: number) => (x + n) % n;
  switch (key) {
    case 'Escape':
    case 'Tab':
      return 'close';
    case 'ArrowDown':
      return wrap(i + 1);
    case 'ArrowUp':
      return wrap(i - 1);
    case 'Home':
      return 0;
    case 'End':
      return n - 1;
    default:
      return null;
  }
}

/**
 * Keyboard contract for a menu of buttons. Opening moves focus to the current
 * item, arrows walk the list, and closing hands focus back to the trigger — the
 * part that was missing, so Escape used to drop the user on <body>.
 */
export function useMenu(open: boolean, close: () => void) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const latest = useLatest(close);

  const items = () =>
    Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  useEffect(() => {
    if (!open) return;
    const list = items();
    (list.find(el => el.dataset.current === 'true') ?? list[0])?.focus();
    // Only reclaim focus when it was orphaned by the menu unmounting. Clicking a
    // *different* trigger also closes this one, and stealing focus back would
    // immediately close the menu the user just opened.
    return () => {
      if (document.activeElement === document.body) trigger.current?.focus();
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = items();
    const target = menuTarget(e.key, list.indexOf(document.activeElement as HTMLElement), list.length);
    if (target === null) return;
    e.preventDefault();
    if (target === 'close') latest.current(); // Tab closes rather than escaping into the page
    else list[target]?.focus();
  };

  return { trigger, menu, onKeyDown };
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

/**
 * Focus containment for a modal. Moves focus in on open, cycles Tab inside the
 * panel, closes on Escape, and returns focus to whatever opened it.
 */
export function useDialog(open: boolean, close: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  const latest = useLatest(close);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const focusable = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    (focusable()[0] ?? panel.current)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        latest.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusable();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    // capture, so a child's own key handling cannot swallow the trap
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      opener?.focus();
    };
  }, [open]);

  return panel;
}
