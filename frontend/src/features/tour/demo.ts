import { GAP, ROW_H, resolve } from '@/features/home/widgets/layout';
import { stage } from './steps';

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
export type Box = { x: number; y: number; w: number; h: number };

/**
 * A made-up hand holds a widget until edit mode opens, then carries it to the top while the
 * others make room. Only a drawing: the grid is lent an arrangement and gives it back.
 * `live` turning false stops it anywhere.
 */
export async function moveDemo({ live, page, box, ring, cursor, overlay, reduced }: {
  live: () => boolean;
  /** What scrolls. */
  page: HTMLElement;
  box: (el: Element) => Box;
  ring: (b: Box | null) => void;
  cursor: HTMLElement;
  overlay: HTMLElement;
  reduced: boolean;
}): Promise<boolean> {
  const at = { x: 0, y: 0 };
  const put = () => { cursor.style.transform = `translate(${at.x}px,${at.y}px)`; };
  const glide = (x: number, y: number, ms: number, each?: () => void) =>
    new Promise<void>(done => {
      const from = { ...at };
      const t0 = performance.now();
      const step = (now: number) => {
        if (!live()) return done();
        const k = reduced ? 1 : Math.min(1, (now - t0) / ms);
        const e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
        at.x = from.x + (x - from.x) * e;
        at.y = from.y + (y - from.y) * e;
        put();
        each?.();
        if (k < 1) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
    });
  const press = (on: boolean) => { cursor.dataset.down = on ? '1' : '0'; };
  const pause = async (ms: number) => {
    await wait(ms);
    return live();
  };

  const button = document.querySelector('[data-tour="edit-home"]');
  const grid = document.querySelector('[data-tour="widgets"]');
  const layout = stage.current?.layout;
  // the first one that isn't at the top already
  const item = layout && [...layout].filter(w => w.y > 0).sort((a, b) => a.y - b.y || b.w - a.w)[0];
  if (!button || !grid || !item) return live();
  const tile = () => document.querySelector<HTMLElement>(`[data-tile="${item.kind}"]`);

  page.scrollTo({ top: page.scrollTop + button.getBoundingClientRect().top - page.getBoundingClientRect().top - 24, behavior: reduced ? 'auto' : 'smooth' });
  if (!(await pause(600))) return false;
  const b = box(button);
  ring({ x: b.x - 5, y: b.y - 5, w: b.w + 10, h: b.h + 10 });
  at.x = b.x - 90;
  at.y = b.y + 150;
  put();
  cursor.style.opacity = '1';
  if (!(await pause(1500))) return false;
  ring(null);

  const grab = (r: Box) => [r.x + Math.min(r.w * 0.5, 330), r.y + r.h * 0.5] as const;
  let el = tile();
  if (!el) return live();
  await glide(...grab(box(el)), 800);
  if (!live()) return false;
  press(true);
  if (!(await pause(750))) return false;
  stage.current?.edit(true);
  press(false);
  if (!(await pause(700))) return false;
  el = tile();
  if (!el) return live();
  let r = box(el);
  await glide(...grab(r), 300);
  if (!live()) return false;
  press(true);
  r = box(el);

  // the widget itself goes under the hand; the grid keeps a dashed place for it
  const ghost = el.firstElementChild!.cloneNode(true) as HTMLElement;
  ghost.classList.remove('ra-wiggle');
  ghost.classList.add('shadow-lifted');
  const off = { x: at.x - r.x, y: at.y - r.y };
  const carry = () => { ghost.style.transform = `translate(${at.x - off.x}px,${at.y - off.y}px)`; };
  Object.assign(ghost.style, { position: 'absolute', left: '0', top: '0', width: `${r.w}px`, height: `${r.h}px` });
  carry();
  overlay.insertBefore(ghost, cursor);
  try {
    let row = item.y;
    const lend = (held: boolean) =>
      stage.current?.show({ layout: resolve(layout.map(w => (w === item ? { ...w, y: row } : w)), item.kind), held: held ? item.kind : null });
    lend(true);
    if (!(await pause(260))) return false;
    await glide(at.x, at.y - (r.y - box(grid).y), 1300, () => {
      carry();
      const now = Math.max(0, Math.min(item.y, Math.round((at.y - off.y - box(grid).y) / (ROW_H + GAP))));
      if (now === row) return;
      row = now;
      lend(true);
    });
    if (!(await pause(250))) return false;
    lend(false);
  } finally {
    ghost.remove();
  }
  press(false);
  if (!(await pause(1300))) return false;
  cursor.style.opacity = '0';
  stage.current?.show(null);
  return true;
}
